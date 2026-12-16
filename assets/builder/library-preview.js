/** 组件库的只读缩略预览，与正在编辑的画布分开渲染。 */
(function (runtime) {
  'use strict';

  // 各种排版只需要布局和行数。没有指定样式的组件显示通用图文占位。
  const placeholderItems = new Map([
    ['carousel', 1], ['quote', 1], ['cards', 3], ['comments', 3],
    ['split', 2], ['spotlight', 5], ['ranking', 8], ['magazine', 3],
    ['calendar', 35], ['profile', 1], ['feature', 1], ['timeline', 3],
    ['metrics', 3], ['checklist', 5], ['notices', 4]
  ]);

  // 同类组件有多个实例时，较宽的实例更能展示完整布局。
  function canvasSample(doc, type) {
    const selector = '[data-eva-builder-type="' + CSS.escape(type) + '"]:not(.is-pending)';
    let source = null;
    for (const item of doc.querySelectorAll(selector)) {
      if (!item.offsetHeight || item.querySelector('[data-eva-preview-empty]')) continue;
      if (item.offsetWidth && (!source || item.offsetWidth > source.offsetWidth)) source = item;
    }
    return source ? { html: source.innerHTML, width: source.offsetWidth } : null;
  }

  // 已添加的卡片按实例取样，可用列表优先取当前区域中的同类卡片。
  function widgetSample(doc, widget, area) {
    const matches = Array.from(doc.querySelectorAll('[data-eva-widget-id]')).filter(node => {
      const id = node.dataset.evaWidgetId;
      if (widget.instance ? id !== widget.instance : id.replace(/-\d+$/, '') !== widget.base) return false;
      return node.offsetWidth && node.offsetHeight && !node.querySelector('[data-eva-preview-empty]');
    });
    const card = matches.find(node => node.closest('[data-eva-widget-area]')?.dataset.evaWidgetArea === area) || matches[0];
    if (!card) return null;
    const copy = card.cloneNode(true);
    copy.classList.remove('eva-builder-widget-current');
    copy.removeAttribute('tabindex');
    copy.removeAttribute('data-eva-widget-id');
    return { html: copy.outerHTML, width: card.offsetWidth };
  }

  function sampleDocument(doc, html, wrapperClass) {
    const sample = document.implementation.createHTMLDocument('');
    sample.documentElement.lang = doc.documentElement.lang;
    sample.documentElement.className = doc.documentElement.className;
    sample.documentElement.style.cssText = doc.documentElement.style.cssText;
    ['dir', 'data-theme', 'data-font'].forEach(name => {
      if (doc.documentElement.hasAttribute(name)) sample.documentElement.setAttribute(name, doc.documentElement.getAttribute(name));
    });
    sample.body.className = doc.body.className;
    sample.body.classList.remove('eva-builder-preview', 'eva-builder-editing');
    const policy = sample.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "script-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
    sample.head.appendChild(policy);
    doc.head.querySelectorAll('style, link[rel="stylesheet"]').forEach(node => {
      if (node.disabled || node.id === 'eva-builder-preview-css') return;
      const style = node.cloneNode(true);
      if (node.href) style.href = node.href;
      sample.head.appendChild(style);
    });
    const reset = sample.createElement('style');
    reset.textContent = [
      'html, body, #eva-sample { margin:0!important; padding:0!important; min-height:0!important; height:auto!important; overflow:hidden!important }',
      '#eva-sample { display:flow-root }',
      '* { animation:none!important; transition:none!important }'
    ].join('\n');
    sample.head.appendChild(reset);
    const content = sample.createElement('div');
    content.id = 'eva-sample';
    content.className = wrapperClass || '';
    content.innerHTML = html;
    content.querySelectorAll('script, iframe, object, embed, meta, base, .eva-builder-preview-toolbar').forEach(node => node.remove());
    if ((!content.childElementCount && !content.textContent.trim()) || content.querySelector('[data-eva-preview-empty]')) return '';
    content.querySelectorAll('img[loading="lazy"]').forEach(image => {
      if (!image.closest('[hidden]')) image.loading = 'eager';
    });
    sample.body.appendChild(content);
    return '<!doctype html>' + sample.documentElement.outerHTML;
  }

  runtime.libraryPreview = {
    queueWidgetSample(event, item, instance) {
      const base = item.base || item.id.replace(/-\d+$/, '');
      const definition = this.availableWidgets.find(entry => entry.id === base);
      this.queueLibraryPreview(event, {
        type: 'widget:' + item.id, base, instance: instance ? item.id : '', widget: true,
        label: item.title || item.name, icon: 'ri-layout-grid-line',
        preview_placeholder: definition?.preview_placeholder || 'media'
      });
    },

    queueLibraryPreview(event, module) {
      const trigger = event.currentTarget;
      if (event.pointerType === 'touch' || (event.type === 'focus' && !trigger.matches(':focus-visible'))) return;
      this.hideLibraryPreview();
      if (this.draggingModule || this.draggingWidget || this._widgetPointer || this.canvasMode !== 'edit') return;
      this._libraryPreviewTimer = setTimeout(() => this.showLibraryPreview(trigger, module), 160);
      window.addEventListener('blur', this.hideLibraryPreview);
      window.addEventListener('resize', this.hideLibraryPreview);
      document.addEventListener('keydown', this.onLibraryPreviewKey);
    },

    onLibraryPreviewKey(event) {
      if (event.key === 'Escape') this.hideLibraryPreview();
    },

    hideLibraryPreview() {
      clearTimeout(this._libraryPreviewTimer);
      this._libraryPreviewTimer = null;
      this._libraryPreviewRequest?.abort();
      this._libraryPreviewRequest = null;
      this._pendingWidgetSample = null;
      this.libraryPreview = null;
      window.removeEventListener('blur', this.hideLibraryPreview);
      window.removeEventListener('resize', this.hideLibraryPreview);
      document.removeEventListener('keydown', this.onLibraryPreviewKey);
    },

    async showLibraryPreview(trigger, module) {
      const position = this.menuFloatingPosition(trigger, module.widget ? 310 : 400, module.widget ? 390 : 340, 240);
      if (!position || !trigger.isConnected || this.leftPanelCollapsed || this.moduleTab !== (module.widget ? 'widgets' : 'components')) {
        this.hideLibraryPreview();
        return;
      }
      if (this.compactPanels) {
        const drawer = this.$refs.leftPanel;
        position.bottom = drawer.offsetHeight + 8;
        position.height = Math.min(position.height, drawer.offsetTop - 60);
        if (position.height < 100) {
          this.hideLibraryPreview();
          return;
        }
      }
      const definition = module.widget ? module : this.registry()[module.type];
      const placeholder = definition?.preview_placeholder || 'media';
      const ratio = module.widget ? 0.7 : (placeholder === 'quote' ? 0.32 : 0.4);
      this.libraryPreview = {
        type: module.type, label: this.tv(module.label), icon: module.icon, position,
        placeholder, items: placeholderItems.get(placeholder) || 1,
        height: Math.min(Math.round(position.width * ratio), position.height - 44),
        ready: false, html: ''
      };
      const preview = this.libraryPreview;
      const doc = this.currentPreviewFrame()?.contentDocument;
      if (module.widget && !doc) {
        this._pendingWidgetSample = { trigger, module };
        return;
      }
      try {
        const sample = doc && (module.widget ? widgetSample(doc, module, this.widgetArea) : canvasSample(doc, module.type));
        // 空站直接显示本地占位。仅显式注册了预览值或模板的模块需要额外渲染。
        if (!sample && !definition?.preview_values && !definition?.preview && typeof definition?.render !== 'function') return;
        const html = sample ? sample.html : await this.librarySampleHtml(module.type);
        if (this.libraryPreview !== preview || !html) return;
        preview.width = sample ? sample.width : 760;
        const styles = this.currentPreviewFrame()?.contentDocument || document;
        const wrapper = this.field.preview_wrapper_class || '';
        preview.html = sampleDocument(styles, html, module.widget ? wrapper + ' sidebar' : wrapper);
      } catch (error) {
        // 画布切换或预览请求失败时保留占位。
        if (this.libraryPreview === preview) preview.html = '';
      }
    },

    // 未加入页面的模块也能预览。只请求单个模块，不改动当前栏位和保存值。
    async librarySampleHtml(type) {
      const definition = this.registry()[type];
      const values = Object.assign(this.defaultsFor(type), definition.preview_values);
      const item = { type, uid: 'library_sample', values };
      const instant = this.renderInstantModule(item);
      if (instant || !definition.preview_values) return instant;
      const key = JSON.stringify([this.previewRole, this.activePage, type]);
      this._librarySamples = this._librarySamples || new Map();
      if (this._librarySamples.has(key)) return this._librarySamples.get(key);
      const request = new AbortController();
      this._libraryPreviewRequest = request;
      const form = new FormData();
      form.append('action', 'eva_fw_render_builder_preview');
      form.append('nonce', runtime.config.nonce || '');
      form.append('preview_role', this.previewRole || 'current');
      form.append('value', JSON.stringify({ slots: { sample: [item] } }));
      const result = await window.EvaApi.action(form, { signal: request.signal });
      const html = result?.data?.slots?.sample;
      if (!request.signal.aborted && html) this._librarySamples.set(key, html);
      return html;
    },

    libraryPreviewStyle() {
      const { left, top, bottom, width } = this.libraryPreview.position;
      const style = { left: left + 'px', width: width + 'px' };
      if (bottom) style.bottom = bottom + 'px';
      else style.top = top + 'px';
      return style;
    },

    fitLibraryPreview(event) {
      const frame = event.target;
      const preview = this.libraryPreview;
      if (!preview || frame !== this.$refs.libraryFrame) return;
      const content = frame.contentDocument?.getElementById('eva-sample');
      if (!content || !content.offsetHeight) {
        preview.html = '';
        return;
      }
      const width = frame.parentElement.clientWidth;
      const height = content.offsetHeight;
      const scale = Math.min(width / preview.width, (preview.position.height - 44) / height);
      preview.height = Math.ceil(height * scale);
      frame.style.height = height + 'px';
      frame.style.left = (width - preview.width * scale) / 2 + 'px';
      frame.style.transform = 'scale(' + scale + ')';
      frame.style.opacity = '1';
      preview.ready = true;
    }
  };
})(window.EvaBuilder);
