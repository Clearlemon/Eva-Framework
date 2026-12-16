/** 原生小工具读取、分配与预览拖放。 */
(function (runtime) {
  'use strict';
  var cfg = runtime.config;

  runtime.widgets = {

    // 小工具页签只管理实际区域与内容，不提供原生区域的插入卡片。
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
