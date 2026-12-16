/** 选中模块、固定结构、容器与全局参数。 */
(function (runtime) {
  'use strict';
  var clone = runtime.clone;
  var hasOwn = runtime.hasOwn;
  var dependencyVisible = runtime.dependencyVisible;
  var quickFieldControls = {
    icon: { icon: 'ri-grid-line', picker: true },
    spinner: { icon: 'ri-list-ordered' },
    link: { icon: 'ri-links-line', picker: true },
    text: { icon: 'ri-text', width: 208 },
    button_set: { icon: 'ri-menu-2-line', width: 208 },
    select: { icon: 'ri-list-settings-line' },
    image_select: { icon: 'ri-slideshow-line', width: 272, height: 208 },
    media: { icon: 'ri-image-line', width: 256, height: 96 },
    switcher: { icon: 'ri-toggle-line' },
    group: { icon: 'ri-article-line', width: 310, height: 186 },
    repeater: { icon: 'ri-play-list-2-line', width: 344, height: 232 },
    upload: { icon: 'ri-folder-upload-line', width: 300, height: 178 }
  };
  // toolbar_icon 可为同类型的快捷字段指定更贴合用途的 Remix 图标。
  var quickFieldGlyphs = {
    'ri-expand-height-line': '\uf49c',
    'ri-timer-line': '\uf215',
    'ri-layout-row-line': '\uee9d',
    'ri-calendar-line': '\ueb27',
    'ri-play-circle-line': '\uf009',
    'ri-arrow-left-right-line': '\uea62',
    'ri-record-circle-line': '\uf05a',
    'ri-text-spacing': '\uf1ff',
    'ri-trophy-line': '\uf22f',
    'ri-link-m': '\ueeaf',
    'ri-code-s-slash-line': '\uebad',
    'ri-user-voice-line': '\uf27a'
  };

  runtime.fields = {

    // 功能：选中某实例。
    select: function (uid) {
      this.selectedStructureId = '';
      this.selectedUid = uid;
      this.postPreviewHtml({});
    },

    toggleSlot: function (id) {
      if (this.currentSlotId() === id && !this.slotCollapsed) {
        this.slotCollapsed = true;
        return;
      }
      this.selectSlot(id);
    },

    selectSlot: function (id) {
      this.selectedWidgetId = '';
      this.selectedUid = '';
      this.selectedStructureId = '';
      this.slotCollapsed = false;
      this.activeSlot = id;
      this.postPreviewHtml({});
      this.locatePreviewTarget('slot', id);
    },

    // 固定结构来自字段配置，不是模块实例；只允许选中和修改设置。
    fixedStructures: function () {
      var page = this.currentPage();
      var nodes = Array.isArray(this.field.fixed_structure) ? this.field.fixed_structure : [];
      return nodes.filter(function (node) { return node && node.id && (!node.page || (page && page.id === node.page)); });
    },

    selectedStructure: function () {
      return this.fixedStructures().filter(function (node) { return node.id === this.selectedStructureId; }, this)[0] || null;
    },

    selectStructure: function (id, locate) {
      this.selectedWidgetId = '';
      if (!this.fixedStructures().some(function (node) { return node.id === id; })) { return; }
      this.selectedUid = '';
      this.selectedStructureId = id;
      this.rightTab = 'component';
      this.postPreviewHtml({});
      if (locate) {
        this.locatePreviewTarget('structure', id);
      }
    },

    structureFields: function () {
      var node = this.selectedStructure();
      return node && Array.isArray(node.fields) ? this.visibleFields(node.fields, this.field.structure_values || {}) : [];
    },

    structureValue: function (field) {
      var values = this.field.structure_values || {};
      return Object.prototype.hasOwnProperty.call(values, field.id) ? values[field.id] : (field.default !== undefined ? field.default : '');
    },

    structureValues: function () {
      var values = {};
      this.fixedStructures().forEach(function (node) {
        (node.fields || []).forEach(function (field) { if (field.id) { values[field.id] = this.structureValue(field); } }, this);
      }, this);
      return values;
    },

    updateStructure: function (field, value) {
      if (!this.structureFields().some(function (entry) { return entry.id === field.id; })) { return; }
      this.updateGlobal(field, value);
    },

    // 功能：选中实例对象。
    selectedItem: function () {
      var uid = this.selectedUid;
      return this.items().filter(function (it) { return it.uid === uid; })[0] || null;
    },

    // 功能：按 slot 汇总当前页面上的模块，供右侧面板展示。
    slotGroups: function () {
      var value = this.usesSlots() ? this.builderValue() : { slots: { main: this.items() } };
      var expandedSlot = this.slotCollapsed ? '' : this.currentSlotId();
      var slots = this.slots();
      // 已有独立可展开栏位的布局，不在父栏位里重复列为一条组件。
      var representedLayouts = new Set(slots.flatMap(function (slot) { return slot.owners; }));
      return slots.map(function (slot) {
        var items = Array.isArray(value.slots[slot.id]) ? value.slots[slot.id] : [];
        var owner = slot.layoutOwner;
        var siblings = owner && value.slots[owner.slotId];
        var ownerIndex = Array.isArray(siblings) ? siblings.findIndex(function (item) { return item.uid === owner.uid; }) : -1;
        return {
          id: slot.id,
          label: slot.label,
          depth: slot.owners.length,
          active: slot.id === expandedSlot,
          items: items,
          visibleItems: items.filter(function (item) { return !representedLayouts.has(item.uid); }),
          layout: ownerIndex < 0 ? null : Object.assign({ index: ownerIndex, count: siblings.length }, owner)
        };
      });
    },

    // 功能：选中实例的字段定义。
    selectedFields: function () {
      var it = this.selectedItem();
      if (!it) { return []; }
      var reg = this.registry();
      var fields = (reg[it.type] && Array.isArray(reg[it.type].fields)) ? reg[it.type].fields : [];
      return this.visibleFields(fields, it.values || {});
    },

    // 功能：读取当前模块声明的扩展 Tab。
    selectedModuleTabs: function () {
      var it = this.selectedItem();
      if (!it) { return []; }
      var reg = this.registry();
      var tabs = reg[it.type] && Array.isArray(reg[it.type].tabs) ? reg[it.type].tabs : [];
      return tabs.filter(function (tab) { return tab && tab.id && Array.isArray(tab.fields); });
    },

    // 功能：将自定义 Tab 映射成不会和前两个固定 Tab 冲突的 key。
    customTabKey: function (tab) {
      return 'custom:' + String(tab && tab.id ? tab.id : '');
    },

    selectedCustomTab: function () {
      var key = String(this.rightTab || '');
      if (key.indexOf('custom:') !== 0) { return null; }
      var id = key.slice(7);
      return this.selectedModuleTabs().filter(function (tab) { return String(tab.id) === id; })[0] || null;
    },

    customTabFields: function () {
      var tab = this.selectedCustomTab();
      var it = this.selectedItem();
      return tab && it ? this.visibleFields(tab.fields, it.values || {}) : [];
    },

    globalFields: function () {
      return Array.isArray(this.field && this.field.global_fields) ? this.field.global_fields : [];
    },

    globalValue: function (field) {
      var values = this.field && this.field.global_values;
      if (values && Object.prototype.hasOwnProperty.call(values, field.id)) { return values[field.id]; }
      return field && field.default !== undefined ? field.default : '';
    },

    updateGlobal: function (field, value) {
      if (!field || !field.id) { return; }
      this.$emit('update:global', { id: field.id, value: value });
    },

    containerFields: function () {
      return Array.isArray(this.field && this.field.container_fields) ? this.field.container_fields : [];
    },

    containerTabs: function () {
      var tabs = Array.isArray(this.field && this.field.container_tabs) ? this.field.container_tabs : [];
      if (!tabs.length && this.containerFields().length) {
        tabs = [{ id: 'default', label: this.field.container_label || '容器设置', fields: this.containerFields() }];
      }
      return tabs.filter(function (tab) { return tab && tab.id && Array.isArray(tab.fields); });
    },

    containerTabFields: function () {
      var tabs = this.containerTabs();
      var active = this.containerTab || (tabs[0] && tabs[0].id) || '';
      var tab = tabs.filter(function (item) { return String(item.id) === String(active); })[0] || tabs[0];
      return tab && Array.isArray(tab.fields) ? tab.fields : [];
    },

    containerTabLabel: function () {
      var tabs = this.containerTabs();
      var active = this.containerTab || (tabs[0] && tabs[0].id) || '';
      var tab = tabs.filter(function (item) { return String(item.id) === String(active); })[0] || tabs[0];
      return tab ? (tab.label || tab.title || tab.id) : '容器设置';
    },

    containerTabActive: function (tab) {
      var tabs = this.containerTabs();
      var active = this.containerTab || (tabs[0] && tabs[0].id) || '';
      return tab && String(tab.id) === String(active);
    },

    containerValues: function () {
      return this.field && this.field.container_values ? this.field.container_values : {};
    },

    containerValue: function (field) {
      var values = this.containerValues();
      if (field && field.id && Object.prototype.hasOwnProperty.call(values, field.id)) {
        return values[field.id];
      }
      return field && field.default !== undefined ? field.default : '';
    },

    containerVisibleFields: function () {
      var device = this.device === 'mobile' ? 'mobile' : 'desktop';
      return this.visibleFields(this.containerTabFields(), this.containerValues()).filter(function (field) {
        return !field.container_device || field.container_device === device;
      });
    },

    updateContainer: function (field, value) {
      if (!field || !field.id) { return; }
      this.$emit('update:container', { id: field.id, value: value });
    },

    visibleFields: function (fields, values) {
      return (Array.isArray(fields) ? fields : []).filter(function (field) {
        return dependencyVisible(field, values || {});
      });
    },

    quickToolbarModule: function (item) {
      var module = item && this.registry()[item.type];
      return module && Array.isArray(module.toolbar_fields) && module.toolbar_fields.length ? module : null;
    },

    quickFieldsEnabled: function (item) {
      var module = this.quickToolbarModule(item);
      if (!module) { return false; }
      var enabled = item.toolbar_fields_enabled ?? module.toolbar_fields_enabled ?? true;
      return enabled === true || enabled === 1 || enabled === '1';
    },

    setQuickFieldsEnabled: function (enabled) {
      var item = this.selectedItem();
      if (!this.quickToolbarModule(item)) { return; }
      var next = this.items().map(function (entry) {
        return entry.uid === item.uid ? Object.assign({}, entry, { toolbar_fields_enabled: !!enabled }) : entry;
      });
      this.emitItems(next);
    },

    quickFields: function (item) {
      item = item || this.selectedItem();
      if (!this.quickFieldsEnabled(item)) { return []; }
      var module = this.quickToolbarModule(item);
      var fields = this.visibleFields(module.fields, item.values || {});
      return Array.from(new Set(module.toolbar_fields)).map(function (id) {
        return fields.find(function (field) { return field.id === id; });
      }).filter(function (field) {
        if (!field || field.disabled || field.readonly || !hasOwn(quickFieldControls, field.type)) return false;
        return field.type !== 'link' || field.internal_picker === true || field.internal_picker === 'true' || field.internalPicker === true;
      });
    },

    previewQuickFields: function (slots, value) {
      var values = (value || this.builderValue()).slots;
      var result = Object.create(null);
      slots.forEach(function (slot) {
        (values[slot.id] || []).forEach(function (item) {
          if (!item || !item.uid) { return; }
          var fields = this.quickFields(item);
          if (fields.length) {
            result[item.uid] = fields.map(function (field) {
              return {
                id: field.id,
                type: field.type,
                label: this.tv(field.title || field.id),
                glyph: quickFieldGlyphs[this.quickFieldIcon(field)] || ''
              };
            }, this);
          }
        }, this);
      }, this);
      return result;
    },

    quickActiveField: function () {
      var selection = this.quickSettings;
      if (!selection || selection.uid !== this.selectedUid || selection.slot !== this.currentSlotId()) { return null; }
      return this.quickFields().find(function (field) { return field.id === selection.field; }) || null;
    },

    quickFieldIcon: function (field) {
      return hasOwn(quickFieldGlyphs, field.toolbar_icon) ? field.toolbar_icon : quickFieldControls[field.type].icon;
    },

    quickPickerField: function () {
      var field = this.quickActiveField();
      return field && quickFieldControls[field.type].picker ? field : null;
    },

    quickInlineField: function () {
      var field = this.quickActiveField();
      if (!field || quickFieldControls[field.type].picker) return null;
      if (field.type === 'spinner') return Object.assign({}, field, { size: 'small' });
      if (field.type === 'media' || field.type === 'upload') return Object.assign({}, field, { show_drop: false });
      if (field.type === 'image_select') return Object.assign({}, field, { columns: 2 });
      return field;
    },

    quickCanvasTrigger: function (selection) {
      var frame = this.currentPreviewFrame();
      if (!frame) { return null; }
      var module = frame.contentDocument.querySelector('[data-eva-builder-module="' + CSS.escape(selection.uid) + '"]');
      var selector = selection.compact ? '[data-eva-builder-action="quick-settings"]' :
        '[data-eva-builder-quick-field="' + CSS.escape(selection.field) + '"]';
      var button = module && module.querySelector(':scope > .eva-builder-preview-toolbar ' + selector);
      return button && button.getClientRects().length ? button : null;
    },

    openQuickSettings: function (fieldId) {
      var fields = this.quickFields();
      if (!fields.length || (fieldId && !fields.some(function (field) { return field.id === fieldId; }))) { return; }
      var selection = { uid: this.selectedUid, slot: this.currentSlotId(), field: fieldId, compact: !fieldId };
      if (this.quickSettings && this.quickSettings.uid === selection.uid &&
          this.quickSettings.compact === selection.compact &&
          (selection.compact || this.quickSettings.field === fieldId)) {
        this.closeQuickSettings(true);
        return;
      }
      var frame = this.currentPreviewFrame();
      var trigger = frame && this.quickCanvasTrigger(selection);
      if (!trigger || !frame.clientWidth || !frame.clientHeight) { return; }
      var bounds = frame.getBoundingClientRect();
      var rect = trigger.getBoundingClientRect();
      var scaleX = bounds.width / frame.clientWidth, scaleY = bounds.height / frame.clientHeight;
      selection.rect = {
        left: bounds.left + rect.left * scaleX, top: bounds.top + rect.top * scaleY,
        width: rect.width * scaleX, height: rect.height * scaleY
      };
      this.stopQuickSettingsTracking();
      this.quickSettings = selection;
      this.startQuickSettingsTracking(frame.contentDocument);
      this.postPreviewHtml({});
      this.focusQuickPanel();
    },

    selectQuickField: function (id) {
      if (!this.quickSettings || !this.quickSettings.compact) { return; }
      if (!this.quickFields().some(function (field) { return field.id === id; })) { return; }
      this.quickSettings.field = id;
      this.focusQuickPanel();
    },

    updateQuickField: function (field, value) {
      if (field && this.quickActiveField() === field) { this.updateChild(field, value); }
    },

    validateQuickSettings: function () {
      var selection = this.quickSettings;
      if (selection && (selection.uid !== this.selectedUid || selection.slot !== this.currentSlotId() ||
          (selection.field ? !this.quickActiveField() : !this.quickFields().length))) {
        this.closeQuickSettings(false);
      }
    },

    quickPickerAnchor: function () { return this.$refs.quickAnchor; },

    quickAnchorStyle: function () {
      var rect = this.quickSettings.rect;
      return { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' };
    },

    quickPanelStyle: function () {
      var rect = this.quickSettings.rect;
      var menu = !this.quickSettings.field;
      var field = this.quickActiveField();
      var control = field && quickFieldControls[field.type];
      var width = Math.min(menu ? 132 : (control?.width || 174), window.innerWidth - 16);
      var below = window.innerHeight - rect.top - rect.height - 14;
      var above = rect.top - 14;
      var height = menu ? 10 + this.quickFields().length * 26 : (control?.height || 68);
      var upwards = below < height && above > below;
      return {
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + 'px',
        width: width + 'px',
        top: upwards ? 'auto' : rect.top + rect.height + 6 + 'px',
        bottom: upwards ? window.innerHeight - rect.top + 6 + 'px' : 'auto',
        maxHeight: Math.max(0, upwards ? above : below) + 'px',
        transformOrigin: upwards ? 'bottom left' : 'top left',
        '--eva-pb-popover-slide': upwards ? '8px' : '-8px'
      };
    },

    focusQuickPanel: function () {
      this.$nextTick(function () {
        var panel = this.$refs.quickPanel;
        var target = panel && (panel.querySelector('input:not([type="file"]):not([type="hidden"]):not(:disabled)') ||
          panel.querySelector('[role="radio"][tabindex="0"]') || panel.querySelector('button:not(:disabled)'));
        if (target) { target.focus({ preventScroll: true }); }
      });
    },

    startQuickSettingsTracking: function (doc) {
      this._quickSettingsDocument = doc;
      doc.addEventListener('pointerdown', this.onQuickSettingsOutside, true);
      doc.addEventListener('keydown', this.onQuickSettingsKey);
      doc.addEventListener('scroll', this.onQuickCanvasMoved, true);
      document.addEventListener('pointerdown', this.onQuickSettingsOutside, true);
      document.addEventListener('keydown', this.onQuickSettingsKey);
      window.addEventListener('resize', this.onQuickCanvasMoved);
      window.addEventListener('scroll', this.onQuickCanvasMoved);
    },

    stopQuickSettingsTracking: function () {
      var doc = this._quickSettingsDocument;
      if (!doc) { return; }
      doc.removeEventListener('pointerdown', this.onQuickSettingsOutside, true);
      doc.removeEventListener('keydown', this.onQuickSettingsKey);
      doc.removeEventListener('scroll', this.onQuickCanvasMoved, true);
      document.removeEventListener('pointerdown', this.onQuickSettingsOutside, true);
      document.removeEventListener('keydown', this.onQuickSettingsKey);
      window.removeEventListener('resize', this.onQuickCanvasMoved);
      window.removeEventListener('scroll', this.onQuickCanvasMoved);
      this._quickSettingsDocument = null;
    },

    onQuickCanvasMoved: function () { this.closeQuickSettings(false); },

    onQuickSettingsOutside: function (event) {
      if (event.currentTarget === this._quickSettingsDocument) {
        if (event.target.closest('[data-eva-builder-action="quick-field"],[data-eva-builder-action="quick-settings"]')) { return; }
      } else if (!this.$refs.quickPanel || this.$refs.quickPanel.contains(event.target) ||
          event.target.closest('.eva-floating-panel, .eva-is-lightbox, .eva-media-browser, .eva-media-modal, .media-modal, .media-modal-backdrop')) {
        // 浮层由对应字段管理，操作下拉选项、图片和媒体库时保留快捷面板。
        return;
      }
      this.closeQuickSettings(false);
    },

    onQuickSettingsKey: function (event) {
      if (event.key === 'Escape' && !event.defaultPrevented &&
          (this.$refs.quickPanel || event.currentTarget === this._quickSettingsDocument)) {
        event.preventDefault();
        this.closeQuickSettings(true);
      }
    },

    closeQuickSettings: function (restoreFocus) {
      var selection = this.quickSettings;
      if (!selection) { return; }
      var active = document.activeElement;
      var focus = restoreFocus && (active === document.body || active === this.$refs.previewFrame ||
        (this.$refs.quickPanel && this.$refs.quickPanel.contains(active)));
      this.stopQuickSettingsTracking();
      this.quickSettings = null;
      this.postPreviewHtml({});
      if (focus) {
        this.$nextTick(function () {
          var trigger = this.quickCanvasTrigger(selection);
          if (trigger) { trigger.focus({ preventScroll: true }); }
        });
      }
    },

    // 功能：取选中实例某字段值。
    childValue: function (f) {
      var it = this.selectedItem();
      if (!it || !it.values) { return f.default !== undefined ? f.default : ''; }
      return hasOwn(it.values, f.id) ? it.values[f.id] : (f.default !== undefined ? f.default : '');
    },

    // 功能：更新选中实例某字段值。
    updateChild: function (f, value) {
      var uid = this.selectedUid;
      var next = clone(this.items());
      for (var i = 0; i < next.length; i++) {
        if (next[i].uid === uid) {
          next[i].values = next[i].values || {};
          next[i].values[f.id] = value;
          break;
        }
      }
      this.emitItems(next);
    }
  };
})(window.EvaBuilder);
