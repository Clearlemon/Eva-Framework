/** 原生小工具读取、分配与预览拖放。 */
(function (runtime) {
  'use strict';
  var cfg = runtime.config;

  // 主题可通过 widget_area_groups 声明页面和分支；叶子必须指向真实注册的区域。
  runtime.state.components['eva-widget-area-tree'] = {
    mixins: [window.EvaFloatingPanel],
    props: ['groups', 'areas', 'visibleAreas', 'page', 'modelValue', 'disabled'],
    emits: ['choose'],

    data() {
      return { open: false, expanded: '', folded: [] };
    },

    computed: {
      branches() {
        const registered = new Map(this.areas.map(area => [area.id, area]));
        const visible = new Set(this.visibleAreas.map(area => area.id));
        const assigned = new Set();
        const groups = [];
        for (const group of this.groups) {
          const current = !group.page || group.page === this.page;
          const children = [];
          const leaves = [];
          const collect = (node, parent) => {
            const area = registered.get(node.area);
            if (!area || (current && !visible.has(area.id))) return null;
            if (current) assigned.add(area.id);
            const leaf = {
              ...node, id: area.id, label: node.label || area.name,
              count: area.items.length, selected: current && area.id === this.modelValue,
              path: [group.label, parent, node.label || area.name].filter(Boolean).join(' / ')
            };
            leaves.push(leaf);
            return leaf;
          };
          for (const node of group.children || []) {
            if (Array.isArray(node.children)) {
              const entries = node.children.map(item => collect(item, node.label)).filter(Boolean);
              if (entries.length) children.push({ ...node, children: entries });
            } else {
              const leaf = collect(node);
              if (leaf) children.push(leaf);
            }
          }
          if (leaves.length) groups.push({ ...group, children, leaves, current: group.page === this.page });
        }
        // 未分组的第三方区域仍保留在当前画布中。
        const extra = this.visibleAreas.filter(area => !assigned.has(area.id)).map(area => ({
          id: area.id, label: area.name, path: area.name, selected: area.id === this.modelValue, count: area.items.length
        }));
        if (extra.length) groups.push({ label: '其他区域', icon: 'ri-layout-grid-line', children: extra, leaves: extra });
        return groups;
      },
      selected() {
        return this.branches.flatMap(group => group.leaves).find(item => item.selected);
      },
      rows() {
        const rows = [];
        for (const [index, group] of this.branches.entries()) {
          const key = String(index);
          const expanded = this.expanded === key;
          rows.push({ ...group, key, depth: 0, expanded, count: group.leaves.length });
          if (!expanded) continue;
          for (const [i, node] of group.children.entries()) {
            const branch = key + '-' + i;
            if (!node.children) {
              rows.push({ ...node, key: branch, page: group.page, depth: 1, parent: key });
              continue;
            }
            const show = !this.folded.includes(branch);
            rows.push({ ...node, key: branch, depth: 1, parent: key, expanded: show, count: node.children.length });
            if (show) node.children.forEach(item => rows.push({
              ...item, key: branch + '-' + item.id, page: group.page, depth: 2, parent: branch
            }));
          }
        }
        return rows;
      }
    },

    methods: {
      toggle() {
        if (this.open) return this.close();
        const active = this.branches.findIndex(group => group.leaves.some(item => item.selected));
        this.expanded = String(Math.max(0, active));
        this.folded = [];
        this.open = true;
        document.addEventListener('pointerdown', this.outside, true);
        document.addEventListener('focusin', this.outside, true);
        window.addEventListener('blur', this.close);
      },
      outside(event) {
        if (!this.containsFloatingTarget(event.target)) this.close();
      },
      close() {
        this.open = false;
        document.removeEventListener('pointerdown', this.outside, true);
        document.removeEventListener('focusin', this.outside, true);
        window.removeEventListener('blur', this.close);
      },
      floatingFocus() {
        const panel = this.$refs.panel;
        if (!panel) return null;
        const button = panel.querySelector('.is-selected') || panel.querySelector('button');
        if (button) button.scrollIntoView({ block: 'nearest' });
        return button;
      },
      pick(row) {
        if (!row.children) {
          this.close();
          this.$refs.trigger.focus({ preventScroll: true });
          this.$emit('choose', row.page, row.id);
          return;
        }
        if (!row.depth) {
          this.expanded = row.expanded ? '' : row.key;
          this.folded = [];
        } else if (row.expanded) {
          this.folded.push(row.key);
        } else {
          this.folded = this.folded.filter(key => key !== row.key);
        }
        this.$nextTick(() => {
          const button = this.$refs.panel?.querySelector('[data-row="' + row.key + '"]');
          if (button) button.scrollIntoView({ block: 'nearest' });
        });
      },
      navigate(event, row, index) {
        let target;
        switch (event.key) {
          case 'ArrowDown': target = index + 1; break;
          case 'ArrowUp': target = index - 1; break;
          case 'Home': target = 0; break;
          case 'End': target = this.rows.length - 1; break;
          case 'ArrowLeft':
            if (row.expanded) this.pick(row);
            else target = this.rows.findIndex(item => item.key === row.parent);
            break;
          case 'ArrowRight':
            if (row.children && !row.expanded) this.pick(row);
            else if (row.expanded) target = index + 1;
            break;
          default: return;
        }
        event.preventDefault();
        this.$refs.panel.querySelectorAll('button')[target]?.focus();
      }
    },
    beforeUnmount() { this.close(); },
    template: `
      <div class="eva-select eva-pb-area-picker" :class="{ 'is-open': open }">
        <button type="button" ref="trigger" class="eva-select-trigger" :disabled="disabled"
          :aria-expanded="open" aria-haspopup="dialog" @click="toggle" @keydown.down.prevent="!open && toggle()">
          <i class="ri-node-tree" aria-hidden="true"></i>
          <span class="eva-select-value">{{ selected?.path || '选择小工具区域' }}</span>
          <small v-if="selected?.hint" class="eva-pb-area-shared">{{ selected.hint }}</small>
          <i class="eva-select-arrow ri-arrow-down-s-line" aria-hidden="true"></i>
        </button>
        <teleport :to="floatingTarget">
          <div ref="floating" class="eva-floating-panel" :style="floatingStyle">
            <div v-show="open" ref="panel" class="eva-select-panel eva-pb-area-tree" role="dialog" aria-label="选择小工具区域">
              <div class="eva-pb-area-list">
                <button v-for="(row, index) in rows" :key="row.key" type="button" :data-row="row.key" :data-level="row.depth"
                  :class="{ 'is-selected': row.selected, 'is-page': row.current }"
                  :aria-expanded="row.expanded" :aria-current="row.selected || undefined"
                  @keydown="navigate($event, row, index)" @click="pick(row)">
                  <i :class="row.icon || 'ri-layout-line'" aria-hidden="true"></i>
                  <span>{{ row.label }}</span>
                  <small v-if="row.hint">{{ row.hint }}</small>
                  <small v-else-if="row.current">当前页</small>
                  <em :title="row.children ? '区域数' : '小工具数'">{{ row.count }}{{ row.children ? ' 个区域' : '' }}</em>
                  <i v-if="row.children" :class="row.expanded ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'" aria-hidden="true"></i>
                  <i v-else class="ri-check-line" :class="{ 'is-blank': !row.selected }" aria-hidden="true"></i>
                </button>
              </div>
            </div>
          </div>
        </teleport>
      </div>`
  };


  runtime.widgets = {
    chooseWidgetArea: function (page, id) {
      if (this.widgetsLoading || this.widgetsSaving) return;
      if (page && page !== this.currentPage()?.id) {
        if (!this.pages().some(item => item.id === page)) return;
        // 切页期间不向旧画布发送新区域的选中状态。
        this._widgetAreaTarget = { page, id };
        this.switchPage(page);
        return;
      }
      if (this.pageWidgetAreas.some(area => area.id === id)) this.widgetArea = id;
    },



    // 小工具页签只管理实际区域与内容，不提供原生区域的插入卡片。
    // 分组只改变工具库的展示次序，拖放、预览仍使用注册类型 ID。
    widgetLibraryGroups: function () {
      const remaining = new Map(this.availableWidgets.map(widget => [widget.id, widget]));
      const definitions = this.field.widget_groups;
      if (!Array.isArray(definitions) || !definitions.length) {
        return [{ id: 'all', items: this.availableWidgets }];
      }
      const page = this.currentPage()?.id;
      const groups = [];
      for (const [index, definition] of definitions.entries()) {
        const items = [];
        for (const id of definition.items || []) {
          if (!remaining.has(id)) continue;
          items.push(remaining.get(id));
          remaining.delete(id);
        }
        if (items.length) {
          groups.push({
            id: page + '-' + index, label: definition.label, icon: definition.icon,
            priority: !!page && page === definition.page, items
          });
        }
      }
      groups.sort((a, b) => Number(b.priority) - Number(a.priority));
      if (remaining.size) {
        groups.push({ id: 'other', label: '其他小工具', icon: 'ri-apps-line', items: Array.from(remaining.values()) });
      }
      return groups;
    },

    widgetLibraryLabel: function (widget) {
      const prefix = this.field.widget_name_prefix;
      return prefix && widget.name.startsWith(prefix) ? widget.name.slice(prefix.length).trim() : widget.name;
    },


    widgetAreaOptions: function () {
      return this.pageWidgetAreas.map(function (area) { return { value: area.id, label: area.name }; });
    },

    selectedWidgetArea: function () {
      return this.pageWidgetAreas.find(area => area.id === this.widgetArea) || null;
    },

    // 同一套侧栏可被多个模板复用，以本次实际输出的区域为准。
    syncCanvasWidgetAreas: function (doc) {
      const ids = Array.from(doc.querySelectorAll('[data-eva-widget-area]'), node => node.dataset.evaWidgetArea);
      this.canvasWidgetAreas = ids.length ? ids : null;
      if (!this.widgetsLoaded) return;
      const target = this._widgetAreaTarget;
      this._widgetAreaTarget = null;
      if (target && target.page === this.currentPage()?.id && ids.includes(target.id)) {
        this.widgetArea = target.id;
      }
      if (!this.selectedWidgetArea()) {
        this.widgetArea = this.pageWidgetAreas[0]?.id || '';
      } else if (this.moduleTab === 'widgets' && !this.selectedWidget() && !this.selectedUid && !this.selectedStructureId) {
        this.selectWidget('', false);
      }
    },

    selectedWidget: function () {
      var area = this.selectedWidgetArea();
      return area && area.items.find(function (item) { return item.id === this.selectedWidgetId; }, this);
    },

    selectCanvasWidget: function (area, id) {
      this.moduleTab = 'widgets';
      if (!this.widgetsLoaded) {
        this._pendingWidget = { area: area, id: id };
        this.loadWidgets();
        return;
      }
      if (!this.pageWidgetAreas.some(function (entry) { return entry.id === area; })) { return; }
      this.widgetArea = area;
      this.selectWidget(id, true, false);
    },

    selectWidget: function (id, open, locate) {
      var area = this.selectedWidgetArea();
      var item = area && (area.items.find(function (entry) { return entry.id === id; }) || area.items[0]);
      this.closeQuickSettings(false);
      this.selectedUid = '';
      this.selectedStructureId = '';
      this.selectedWidgetId = item ? item.id : '';
      this.rightTab = 'component';
      if (open !== false) { this.setPanelCollapsed('right', false); }
      this.postPreviewHtml({});
      this.sendPreviewWidgetState();
      this.$nextTick(function () {
        if (this.$refs.rightPanel) { this.$refs.rightPanel.scrollTop = 0; }
        if (item && open !== false && locate !== false) { this.locatePreviewTarget('widget', item.id); }
      });
    },

    widgetValues: function (item) {
      return (this.widgetDrafts[item.id] || item).values || {};
    },

    widgetFields: function (section) {
      return this.visibleFields(section.fields, this.widgetValues(this.selectedWidget())).filter(function (field) {
        return field.type !== 'hidden';
      });
    },

    updateWidgetField: function (item, field, value) {
      if (!item || !item.base || !field.id || this.widgetsSaving) { return; }
      var current = this.widgetDrafts[item.id] || item;
      var values = Object.assign({}, current.values);
      values[field.id] = value;
      this.widgetFieldStatus = this.widgetFieldError = '';
      if (JSON.stringify(values) === JSON.stringify(item.values)) {
        this.discardWidget(item);
        return;
      }
      this.widgetDrafts[item.id] = { area: this.widgetArea, revision: current.revision, values: values };
      this.queueWidgetPreview(item.id);
    },

    discardWidget: function (item) {
      delete this.widgetDrafts[item.id];
      this.widgetFieldStatus = this.widgetFieldError = '';
      this.queueWidgetPreview(item.id, { area: this.widgetArea, revision: item.revision, values: item.values });
    },

    widgetRequest: function (operation, id, draft, signal, postId) {
      return window.EvaApi.action({
        action: 'eva_fw_builder_widget_settings', operation: operation, area: draft.area,
        widget: id, revision: draft.revision, values: draft.values,
        preview_role: this.previewRole, preview_post: postId
      }, { signal: signal }).then(function (response) {
        if (!response || !response.success || !response.data) { throw new Error('小工具请求失败，请重试。'); }
        return response.data;
      });
    },

    // 每个实例各自防抖，快速切换时不会覆盖其他实例，也不刷新整张画布。
    cancelWidgetPreview: function (id) {
      var job = this._widgetPreviews && this._widgetPreviews.get(id);
      if (!job) { return; }
      clearTimeout(job.timer);
      job.controller.abort();
      this._widgetPreviews.delete(id);
    },

    queueWidgetPreview: function (id, restored) {
      this.cancelWidgetPreview(id);
      var frame = this.currentPreviewFrame();
      var node = frame && frame.contentDocument.querySelector('[data-eva-widget-id="' + CSS.escape(id) + '"]');
      if (!node) { return; }
      var area = node.closest('[data-eva-widget-area]');
      var draft = restored || this.widgetDrafts[id];
      var job = { controller: new AbortController() };
      this._widgetPreviews.set(id, job);
      job.timer = setTimeout(async function () {
        try {
          var data = await this.widgetRequest('preview', id, draft, job.controller.signal, Number(area && area.dataset.evaWidgetPost || 0));
          if (this._widgetPreviews.get(id) !== job || this.currentPreviewFrame() !== frame) { return; }
          frame.contentWindow.postMessage({ type: 'eva-builder-widget-html', area: draft.area, widget: id, html: data.html }, window.location.origin);
        } catch (error) {
          if (!job.controller.signal.aborted && this.selectedWidgetId === id) { this.widgetFieldError = error.message; }
        } finally {
          if (this._widgetPreviews.get(id) === job) { this._widgetPreviews.delete(id); }
        }
      }.bind(this), restored ? 0 : 260);
    },

    previewWidgetDrafts: function () {
      Object.keys(this.widgetDrafts).forEach(function (id) { this.queueWidgetPreview(id); }, this);
    },

    registerWidgetSave: function () {
      this._widgetPreviews = new Map();
      if (!this.menuSaveRegistry) { return; }
      var key = this.menuSaveKey + ':widgets';
      var previous = this.menuSaveRegistry.get(key);
      if (previous) { this.widgetDrafts = previous.drafts; }
      this._widgetParticipant = {
        drafts: this.widgetDrafts,
        isDirty: function () { return Object.keys(this.widgetDrafts).length > 0; }.bind(this),
        save: this.saveWidgetDrafts
      };
      this.menuSaveRegistry.set(key, this._widgetParticipant);
    },

    disposeWidgetEditor: function () {
      this._widgetPreviews.forEach(function (_, id) { this.cancelWidgetPreview(id); }, this);
      var key = this.menuSaveKey + ':widgets';
      if (this.menuSaveRegistry && !Object.keys(this.widgetDrafts).length && this.menuSaveRegistry.get(key) === this._widgetParticipant) {
        this.menuSaveRegistry.delete(key);
      }
    },

    // 独立嵌入时没有设置页的保存入口，沿用左下角的一个按钮。
    saveStandaloneDrafts: function () {
      if (this.menuEditorDirty) this.saveMenuEditor().catch(() => {});
      if (Object.keys(this.widgetDrafts).length) this.saveWidgetDrafts().catch(() => {});
    },

    // 统一保存时串行提交所有有修改的小工具实例。
    saveWidgetDrafts: async function () {
      if (this.widgetsSaving || this.widgetsLoading) { throw new Error('小工具正在更新，请稍后再试。'); }
      this.widgetsSaving = true;
      this.widgetFieldStatus = this.widgetFieldError = '';
      try {
        for (var id of Object.keys(this.widgetDrafts)) {
          var draft = this.widgetDrafts[id];
          if (!draft) { continue; }
          this.cancelWidgetPreview(id);
          var data = await this.widgetRequest('save', id, draft);
          var area = this.widgetAreas.find(function (entry) { return entry.id === draft.area; });
          var item = area && area.items.find(function (entry) { return entry.id === id; });
          if (item) {
            item.revision = data.revision;
            item.values = data.values;
            item.title = data.values.title || '';
          }
          delete this.widgetDrafts[id];
          if (!this._widgetsDisposed) {
            this.queueWidgetPreview(id, Object.assign({ area: draft.area }, data));
            if (this.selectedWidgetId === id) { this.widgetFieldStatus = '已保存'; }
          }
        }
      } catch (error) {
        this.widgetFieldError = error.message;
        throw error;
      } finally {
        this.widgetsSaving = false;
        if (this._widgetsDisposed) { this.disposeWidgetEditor(); }
      }
    },

    sendPreviewWidgetState: function () {
      var frame = this.$refs.previewFrame;
      if (!frame || !frame.contentWindow) { return; }
      frame.contentWindow.postMessage({ type: 'eva-builder-widget-state', active: this.moduleTab === 'widgets', area: this.widgetArea || '', widget: this.selectedWidgetId }, window.location.origin);
    },

    moveWidget: function (item, direction) {
      var area = this.selectedWidgetArea();
      if (!area) { return; }
      var at = area.items.findIndex(function (entry) { return entry.id === item.id; });
      if (at < 0 || at + direction < 0 || at + direction >= area.items.length) { return; }
      var before = direction < 0 ? area.items[at - 1].id : ((area.items[at + 2] || {}).id || '');
      return this.changeWidget('move', item.id, area.id, before);
    },

    // 已确认保存后直接移动原卡片。目标不在当前页、重复渲染或缺少参照卡片时再重载画布。
    movePreviewWidget: function (id, area, before) {
      const doc = this.currentPreviewFrame()?.contentDocument;
      if (!doc) return false;
      const targets = doc.querySelectorAll('[data-eva-widget-area="' + CSS.escape(area) + '"]');
      const cards = doc.querySelectorAll('[data-eva-widget-id="' + CSS.escape(id) + '"]');
      if (targets.length !== 1 || cards.length !== 1) return false;
      const target = targets[0], card = cards[0];
      const anchor = before ? target.querySelector('[data-eva-widget-id="' + CSS.escape(before) + '"]') : null;
      if ((before && anchor?.parentElement !== target) || card.contains(target) ||
          !card.parentElement.hasAttribute('data-eva-widget-area')) return false;
      target.insertBefore(card, anchor);
      if (this.widgetDrafts[id]) { this.queueWidgetPreview(id); }
      this.sendPreviewWidgetState();
      return true;
    },

    changeWidget: function (operation, id, area, before) {
      if (this.widgetsSaving || this.widgetsLoading || !cfg.restActions || !this.pageWidgetAreas.some(entry => entry.id === area)) { return Promise.resolve(); }
      this.hideLibraryPreview();
      this.widgetsSaving = true;
      this.widgetsError = '';
      this.widgetsStatus = '正在保存…';
      var fd = new FormData();
      fd.append('action', 'eva_fw_builder_widget_change');
      fd.append('nonce', cfg.nonce || '');
      fd.append('operation', operation);
      fd.append('widget', id);
      fd.append('area', area);
      fd.append('before', before || '');
      return window.EvaApi.action(fd).then(function (json) {
        if (this._widgetsDisposed) { return; }
        if (!json || !json.success || !json.data) { throw new Error((json && json.data && json.data.message) || '小工具保存失败'); }
        this.widgetAreas = Array.isArray(json.data.areas) ? json.data.areas : [];
        this.availableWidgets = Array.isArray(json.data.available) ? json.data.available : [];
        this.widgetSchemas = json.data.schemas || {};
        if (!this.pageWidgetAreas.some(entry => entry.id === area)) {
          if (this.widgetDrafts[id]) { this.widgetDrafts[id].area = area; }
          return;
        }
        this.widgetArea = json.data.area_id || area;
        if (operation === 'remove') {
          this.cancelWidgetPreview(id);
          delete this.widgetDrafts[id];
          if (this.selectedWidgetId === id) { this.selectWidget('', false); }
        } else {
          if (this.widgetDrafts[id]) { this.widgetDrafts[id].area = area; }
          this.selectWidget(json.data.widget_id, operation === 'add', false);
        }
        this.widgetsStatus = operation === 'add' ? '已添加，可在右侧设置。' : (operation === 'remove' ? '已移至未启用的小工具。' : '位置已保存。');
        if (operation !== 'move' || !this.movePreviewWidget(id, area, before)) { this.reloadPreviewFrame(); }
        if (operation !== 'remove') { this.locatePreviewTarget('widget', json.data.widget_id); }
      }.bind(this)).catch(function (error) {
        if (!this._widgetsDisposed) { this.widgetsError = error.message || '小工具保存失败，请重试。'; this.widgetsStatus = ''; }
      }.bind(this)).finally(function () { if (!this._widgetsDisposed) { this.widgetsSaving = false; } }.bind(this));
    },

    loadWidgets: function () {
      if (this.widgetsLoading || this.widgetsSaving) { return; }
      if (!cfg.restActions) { this.widgetsError = '小工具读取接口不可用。'; return; }
      var controller = new AbortController();
      this._widgetsController = controller;
      this.widgetsLoading = true;
      this.widgetsError = '';
      var fd = new FormData();
      fd.append('action', 'eva_fw_builder_widgets_get');
      fd.append('nonce', cfg.nonce || '');
      window.EvaApi.action(fd, { signal: controller.signal }).then(function (json) {
        if (!json || !json.success || !json.data) { throw new Error((json && json.data && json.data.message) || '小工具读取失败'); }
        this.widgetAreas = Array.isArray(json.data.areas) ? json.data.areas : [];
        this.availableWidgets = Array.isArray(json.data.available) ? json.data.available : [];
        this.widgetsEditorUrl = json.data.editor_url || '';
        this.widgetSchemas = json.data.schemas || {};
        if (!this.pageWidgetAreas.some(area => area.id === this.widgetArea)) {
          this.widgetArea = this.pageWidgetAreas[0]?.id || '';
        }
        this.widgetsLoaded = true;
        if (this.moduleTab === 'widgets') {
          if (this._pendingWidget) {
            this.selectCanvasWidget(this._pendingWidget.area, this._pendingWidget.id);
          } else {
            this.selectWidget(this.selectedWidgetId, false);
          }
        }
        this._pendingWidget = null;
        this.sendPreviewWidgetState();
      }.bind(this)).catch(function (error) {
        if (error.name !== 'AbortError') { this.widgetsError = error.message || '小工具读取失败，请重试。'; }
      }.bind(this)).finally(function () {
        this.widgetsLoading = false;
        this._widgetsController = null;
      }.bind(this));
    }
  };
})(window.EvaBuilder);
