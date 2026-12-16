/** 构建器响应式状态、计算属性、监听与统一挂载/卸载。 */
(function (runtime) {
  'use strict';

  var cfg = runtime.config;
  var stopMenuMotion = runtime.stopMenuMotion;
  var storedPanelOpacity = runtime.storedPanelOpacity;
  var previewRoleOptions = runtime.previewRoleOptions;
  var storedPreviewRole = runtime.storedPreviewRole;
  var genMenuAddId = runtime.genMenuAddId;
  var compactPanelViewport = window.matchMedia('(max-width: 782px), (max-width: 1024px) and (pointer: coarse)');
  runtime.state = {
    components: {
      'eva-confirm': window.EvaUI.Confirm
    },
    inject: {
      menuSaveRegistry: {
        from: 'evaManualSaves',
        default: null
      },
      shellControls: {
        from: 'evaShellControls',
        default: null
      },
      formContext: {
        from: 'evaFormContext',
        default: null
      }
    },
    props: ['field', 'modelValue'],
    emits: ['update:modelValue'],

    data: function () {
      return {
        historyOpen: false,
        historyLoading: false,
        historyDetailLoading: false,
        historyEntries: [],
        historySelectedId: '',
        historyDetail: null,
        historyError: '',
        historyNotice: '',
        historyRestoreConfirm: false,
        selectedUid: '',
        selectedStructureId: '',
        quickSettings: null,
        libraryPreview: null,
        leftTab: 'components',
        rightTab: 'page',
        device: 'desktop',
        fullScreen: false,
        siteHomeUrl: cfg.builderHomeUrl || '',
        wordpressAdminUrl: (window.EvaFW || {}).adminUrl || '',
        activeSlot: '',
        activePage: '',
        slotCollapsed: false,
        slotItemDrag: null,
        pageMenuOpen: false,
        toolbarTargetsReady: false,
        toolbarMoreOpen: false,
        layoutPickerOpen: false,
        layoutAxis: 'row',
        layoutSlot: '',
        draggingModule: '',
        draggingUid: '',
        draggingMenuLocation: '',
        draggingSlot: '',
        draggingIndex: -1,
        previewTimer: null,
        containerPreviewTimer: null,
        previewFrameName: 'eva-builder-preview-' + runtime.genUid(),
        previewFrameKey: 0,
        canvasMode: 'edit',
        previewReady: false,
        previewSeq: 0,
        leftCollapsed: false,
        rightCollapsed: false,
        compactPanels: compactPanelViewport.matches,
        compactPanel: '',
        pageBlocksCollapsed: true,
        panelOpacity: storedPanelOpacity(),
        panelOpacityOptions: [{
          value: 40,
          label: '40%'
        }, {
          value: 50,
          label: '50%'
        }, {
          value: 60,
          label: '60%'
        }, {
          value: 70,
          label: '70%'
        }, {
          value: 80,
          label: '80%'
        }, {
          value: 88,
          label: '88%'
        }, {
          value: 90,
          label: '90%'
        }, {
          value: 100,
          label: '100%'
        }],
        moduleTab: 'components',
        moduleTabDirection: 1,
        moduleTabAnimating: false,
        widgetAreas: [],
        canvasWidgetAreas: null,
        availableWidgets: [],
        widgetArea: '',
        selectedWidgetId: '',
        widgetSchemas: {},
        widgetDrafts: {},
        widgetFieldError: '',
        widgetFieldStatus: '',
        widgetsEditorUrl: '',
        widgetsLoading: false,
        widgetsLoaded: false,
        widgetsError: '',
        widgetsSaving: false,
        widgetsStatus: '',
        draggingWidget: null,
        draggingWidgetArea: '',
        widgetDropBefore: '',
        widgetListDrop: null,
        menuLocation: '',
        menuLocationDataOverride: null,
        menuEditor: null,
        menuEditorLoading: false,
        menuEditorError: '',
        menuEditorStatus: '',
        menuCreateName: '',
        menuCreateError: '',
        menuCreating: false,
        menuExistingId: '',
        menuAssigning: false,
        menuAssignError: '',
        menuEditorSaving: false,
        menuEditorDrafts: {},
        menuEditorLoadSeq: 0,
        menuEditorSelectedItem: '',
        menuEditorScopeKey: '',
        menuSubmenuOpen: false,
        menuSubmenuPath: [],
        menuSubmenuAnchorKey: '',
        menuSubmenuQuery: '',
        menuSubmenuPosition: {
          left: 0,
          top: 0,
          width: 260,
          height: 480,
          arrow: 72,
          gap: 24,
          side: 'right',
          ready: false
        },
        menuEditorRemovedIds: [],
        menuDeleteRequest: null,
        menuActionKey: '',
        menuSubmenuReturn: null,
        menuActionStatus: '',
        menuEditOpen: false,
        menuEditSetting: 'title',
        menuEditPosition: {
          left: 0,
          top: 0,
          width: 320,
          height: 520,
          ready: false
        },
        menuActionPosition: {
          left: 0,
          top: 0,
          width: 232,
          height: 380,
          ready: false
        },
        menuEditorDraggingKey: '',
        menuEditorDropKey: '',
        menuEditorDropSide: '',
        menuLocationsOpen: false,
        menuLocationsPosition: {
          left: 0,
          top: 0,
          width: 360,
          height: 540,
          arrow: 72,
          gap: 8,
          side: 'right',
          ready: false
        },
        menuAddOpen: false,
        menuAddParentKey: '',
        menuAddId: genMenuAddId(),
        menuAddType: 'custom',
        menuAddTypeSearch: '',
        menuAddPosition: {
          left: 0,
          top: 0,
          width: 427,
          height: 373,
          arrow: 72,
          gap: 24,
          side: 'right',
          ready: false
        },
        menuAddSearch: '',
        menuAddQueries: {},
        menuAddExpanded: {
          custom: true
        },
        menuAddItems: {},
        menuAddSelected: {},
        menuAddLoading: {},
        menuAddErrors: {},
        menuAddCustom: {
          url: '',
          text: '',
          target: '_self',
          rel: ''
        },
        containerTab: '',
        previewRole: storedPreviewRole(),
        previewRoleOptions: previewRoleOptions(),
        leftWidth: 320,
        rightWidth: 360,
        resizingPanel: '',
        resizeSource: '',
        resizeMoved: false,
        suppressToggleClick: false,
        resizeStartX: 0,
        resizeStartWidth: 0,
        collapsedGroups: {}
      };
    },
    computed: {

      leftPanelCollapsed: function () {
        return this.compactPanels ? this.canvasMode === 'preview' || this.compactPanel !== 'left' : this.leftCollapsed;
      },

      rightPanelCollapsed: function () {
        return this.compactPanels ? this.canvasMode === 'preview' || this.compactPanel !== 'right' : this.rightCollapsed;
      },

      slotAddOptions: function () {
        return this.slotModuleOptions(this.currentSlotId());
      },

      pageBlockGroups: function () {
        return this.slotGroups().map(function (group) {
          var items = group.items.filter(function (item) {
            return !this.layoutDefinition(item.type);
          }, this);
          return { id: group.id, label: group.label, items: items };
        }, this).filter(function (group) {
          return group.items.length > 0;
        });
      },

      historyOptionId: function () {
        var group = (cfg.saveGroups || []).find(function (entry) {
          return (entry.fieldIds || []).indexOf(this.field.id) !== -1;
        }.bind(this));
        return group ? group.optionId : this.formContext && this.formContext.optionId || cfg.optionId || '';
      },

      containerPreviewRequest: function () {
        if (!this.field || this.field.container_preview !== true || !this.usesSlots() ||
            !cfg.nonce || !this.historyOptionId || !this.field.id) {
          return '';
        }

        var url;
        try {
          url = new URL(this.previewUrl(), window.location.origin);
        } catch (e) {
          return '';
        }
        if (url.origin !== window.location.origin || url.searchParams.get('eva_builder_preview') !== '1') {
          return '';
        }

        var values = Object.create(null);
        this.containerFields().forEach(function (field) {
          if (field && field.id) {
            values[field.id] = this.containerValue(field);
          }
        }, this);

        return JSON.stringify({
          url: url.href,
          optionId: this.historyOptionId,
          fieldId: this.field.id,
          values: values
        });
      },

      menuLocationsSelectedCount: function () {
        return (this.menuEditor && this.menuEditor.locations || []).filter(function (location) {
          return location.checked;
        }).length;
      },

      pageWidgetAreas: function () {
        if (this.canvasWidgetAreas) {
          return this.widgetAreas.filter(area => this.canvasWidgetAreas.includes(area.id));
        }
        var slots = this.rootSlots().map(function (slot) { return slot.id; });
        return this.widgetAreas.filter(function (area) { return !area.slot || slots.includes(area.slot); });
      },

      widgetPanelActive: function () {
        return this.moduleTab === 'widgets' && !this.selectedUid && !this.selectedStructureId;
      },

      menuSaveKey: function () {
        return 'builder-menu:' + (this.field.id || 'default');
      },

      menuEditorDirty: function () {
        return Object.keys(this.menuEditorDrafts).length > 0;
      },

      moduleTabMotionProps: function () {
        return {
          css: false,
          onBeforeEnter: this.menuBeforeEnter,
          onEnter: this.enterModuleTab,
          onLeave: this.leaveModuleTab,
          onEnterCancelled: this.menuCancelMotion,
          onLeaveCancelled: this.menuCancelMotion
        };
      },

      menuListMotionProps: function () {
        return {
          name: 'eva-pb-menu-stack',
          onEnter: this.measureMenuRow,
          onBeforeLeave: this.measureMenuRow,
          onAfterEnter: this.clearMenuRowHeight,
          onAfterLeave: this.clearMenuRowHeight,
          onEnterCancelled: this.clearMenuRowHeight,
          onLeaveCancelled: this.clearMenuRowHeight
        };
      },

      menuDropdownMotionProps: function () {
        return {
          name: 'eva-pb-menu-dropdown',
          onEnter: this.measureMenuDropdown,
          onBeforeLeave: this.measureMenuDropdown,
          onAfterEnter: this.clearMenuDropdownHeight,
          onAfterLeave: this.clearMenuDropdownHeight,
          onEnterCancelled: this.clearMenuDropdownHeight,
          onLeaveCancelled: this.clearMenuDropdownHeight
        };
      },

      menuPopoverMotionProps: function () {
        return {
          name: 'eva-pb-menu-pullout',
          onEnter: this.menuAfterEnter,
          onAfterEnter: this.menuAfterEnter
        };
      },

      menuMotionProps: function () {
        return {
          css: false,
          onAfterEnter: this.menuAfterEnter
        };
      },

      menuActionItem: function () {
        return this.menuEditorFind(this.menuActionKey);
      },

      menuEditorScopeParent: function () {
        return this.menuEditorFind(this.menuEditorScopeKey);
      },

      menuEditorVisibleItems: function () {
        var parent = this.menuEditorFind(this.menuEditorScopeKey),
          parentId = parent ? Number(parent.id) : 0;
        return this.menuEditorChildren(parentId);
      },

      menuSubmenuParent: function () {
        return this.menuEditorFind(this.menuSubmenuPath[this.menuSubmenuPath.length - 1]);
      },

      menuSubmenuItems: function () {
        var parent = this.menuSubmenuParent,
          query = this.menuSubmenuQuery.trim().toLowerCase();
        return parent ? this.menuEditorChildren(parent.id).filter(function (item) {
          return !query || String(item.title || '').toLowerCase().indexOf(query) !== -1;
        }) : [];
      },

      menuAddParent: function () {
        return this.menuEditorFind(this.menuAddParentKey);
      },

      menuAddActiveGroup: function () {
        var groups = this.menuAddGroups();
        return groups.find(function (group) {
          return group.id === this.menuAddType;
        }.bind(this)) || groups[0];
      },

      menuAddFilteredGroups: function () {
        var query = this.menuAddTypeSearch.trim().toLowerCase();
        return this.menuAddGroups().filter(function (group) {
          return !query || (group.label + ' ' + group.id).toLowerCase().indexOf(query) !== -1;
        });
      },

      menuEditorActiveItem: function () {
        var items = this.menuEditor && Array.isArray(this.menuEditor.items) ? this.menuEditor.items : [];
        for (var i = 0; i < items.length; i += 1) {
          if (this.menuEditorItemKey(items[i], i) === this.menuEditorSelectedItem && !this.menuEditorItemIsRemoved(items[i])) {
            return items[i];
          }
        }
        return null;
      }
    },

    mounted: function () {
      // 手机工具浮层的目标节点要先挂载，桌面和手机才能共用同一套控件。
      this.toolbarTargetsReady = true;
      this.registerMenuSave();
      this.registerWidgetSave();
      compactPanelViewport.addEventListener('change', this.syncCompactPanels);
      this.initPointerHandlers();
      this.bindPointerEvents();
      this.bindPreviewEvents();
      this.observeModuleTabLayout();
      if (this.containerPreviewRequest) {
        this.queueContainerPreview(0);
      } else {
        this.queuePreview();
      }
    },

    beforeUnmount: function () {
      this.onWidgetDragEnd();
      this.hideLibraryPreview();
      compactPanelViewport.removeEventListener('change', this.syncCompactPanels);
      if (this.shellControls) {
        this.shellControls.setSettingsHost(this.$refs.pbRoot, false);
      }
      this.closeSaveHistory(false);
      this.closeMenuLocations(false);
      this.unregisterMenuSave();
      this.destroyModuleTabMotion();
      this.closeMenuActions(false);
      this.finishSlotItemDrag();
      this._widgetsDisposed = true;
      this.disposeWidgetEditor();
      this.unbindPointerEvents();
      this.cancelMenuRequests();
      this.unbindMouseEvents();
      this.unbindPreviewEvents();
      this.cancelPreviewRequests();
      if (this._widgetsController) {
        this._widgetsController.abort();
      }
      this.previewSeq += 1;
    },
    watch: {

      fullScreen: function (value) {
        if (this.shellControls) {
          this.shellControls.setSettingsHost(this.$refs.pbRoot, value);
        }
      },
      moduleTab: "onModuleTabChanged",

      widgetArea: function () {
        if (this.moduleTab === 'widgets' && !this.selectedWidget()) {
          this.selectWidget('', false);
        }
        this.sendPreviewWidgetState();
      },

      selectedWidgetId: function () {
        this.widgetFieldError = '';
        this.widgetFieldStatus = '';
        this.sendPreviewWidgetState();
      },

      menuLocation: function () {
        this.sendPreviewMenuState();
      },

      menuActionItem: function (item) {
        if (this.menuActionKey && (!item || this.menuEditorItemIsRemoved(item))) {
          this.closeMenuActions(false);
        }
      },

      menuEditorActiveItem: function (item) {
        if (this.menuEditOpen && !item) {
          this.closeMenuItemEditor(false);
        }
      },

      leftPanelCollapsed: function (value) {
        if (value) {
          this.hideLibraryPreview();
          this.closeMenuLocations(false);
          this.closeMenuActions(false);
          this.closeMenuAddPanel(false);
          this.closeMenuSubmenu(false);
        }
      },

      menuSubmenuParent: function (parent) {
        if (this.menuSubmenuOpen) {
          if (!parent) {
            this.closeMenuSubmenu(false);
          } else {
            this.queueMenuAddPosition();
          }
        }
      },

      menuSubmenuItems: function () {
        if (this.menuSubmenuOpen) {
          this.queueMenuAddPosition();
        }
      },
      modelValue: {
        deep: true,

        handler: function () {
          this.finishSlotItemDrag();
          this.validateQuickSettings();
          this.queuePreview();
        }
      },
      'field.structure_values': {
        deep: true,

        handler: function () {
          this.queuePreview();
        }
      },

      containerPreviewRequest: function (request) {
        if (request) {
          this.queueContainerPreview();
        }
      },

      rightTab: function () {
        this.finishSlotItemDrag();
      },

      selectedUid: function () {
        if (this.selectedUid) { this.selectedWidgetId = ''; }
        this.validateQuickSettings();
      },

      activePage: function () {
        this.onWidgetDragEnd();
        this.hideLibraryPreview();
        if (this.usesSlots()) { this.canvasWidgetAreas = []; }
        this._pendingWidget = null;
        this.widgetsStatus = '';
        if (this.moduleTab === 'widgets' && this.widgetsLoaded) { this.rightTab = 'component'; }
        this.slotCollapsed = false;
      },

      activeSlot: function () {
        this.slotCollapsed = false;
        this.finishSlotItemDrag();
        this.validateQuickSettings();
        // 区域选择只更新画布标记，滚动过程中保留原来的组件 DOM。
        this.postPreviewHtml({});
      },

      draggingModule: function (value) {
        this.sendPreviewDragState(!!value);
      }
    }
  };
})(window.EvaBuilder);
