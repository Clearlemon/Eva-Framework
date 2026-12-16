/** 组件库拖入、已放置组件跨插槽移动与落点判断。 */
(function (runtime) {
  'use strict';


  runtime.drag = {

    // 组件、分栏和小工具共用指针提示。直接更新位置，避免每次移动都重绘构建器。
    showDropHint: function (event, text, valid) {
      const hint = this.$refs.dropHint;
      if (!hint) return;
      if (hint.textContent !== text) hint.textContent = text;
      if (!text || !hint.offsetParent) return;
      hint.classList.toggle('is-valid', !!valid);
      const box = hint.offsetParent.getBoundingClientRect();
      const left = Math.max(6, Math.min(event.clientX - box.left + 14, box.width - hint.offsetWidth - 6));
      const above = event.clientY - box.top - hint.offsetHeight - 30;
      const top = above < 6 ? event.clientY - box.top + 30 : above;
      hint.style.transform = 'translate3d(' + left + 'px,' + top + 'px,0)';
    },

    // 插入参照使用移动前的顺序，真正提交移动时再扣除被拖动项。
    moduleDropTarget: function (items, index, uid, slot) {
      if (!Number.isInteger(index) || index < 0 || index > items.length) return null;
      const next = items[index];
      const previous = items[index - 1];
      const unchanged = !!uid && (next?.uid === uid || previous?.uid === uid);
      const area = slot ? this.tv(slot.label || slot.id) : '页面内容';
      let label = area;
      if (unchanged) {
        label = '位置不变';
      } else if (next || previous) {
        const name = this.tv(this.moduleLabel((next || previous).type));
        label += ' · 「' + name + '」' + (next ? '之前' : '之后');
      } else {
        label = (uid ? '移动到 ' : '添加到 ') + area;
      }
      return { slot: slot?.id || '', index, label, unchanged };
    },

    startSlotItemDrag: function (event, uid, slot, visibleItems) {
      if (this.slotItemDrag || !event.isPrimary || event.button !== 0) { return; }
      var handle = event.currentTarget;
      var layout = !!handle.closest('.eva-pb-slot-layout-item');
      var list = handle.closest(layout ? '.eva-pb-slot-tree' : '.eva-pb-slot-list');
      if (!list) return;
      this.slotItemDrag = {
        uid: uid,
        slot: slot,
        layout: layout,
        visibleItems: layout ? this.items(slot) : (visibleItems || this.items(slot)),
        area: this.slots().find(entry => entry.id === slot),
        handle: handle,
        list: list,
        pointerId: event.pointerId,
        y: event.clientY,
        active: false,
        target: null
      };
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
    },

    // 以目标实例定位落点，布局可落在同一父栏位的布局入口或组件行。
    slotItemDropTarget: function (drag, event) {
      if (!drag.list.isConnected || (!drag.layout && drag.slot !== this.currentSlotId())) { return null; }
      var panel = drag.list.closest('.eva-pb-right');
      var viewport = panel.getBoundingClientRect();
      if (event.clientX < viewport.left || event.clientX > viewport.right ||
          event.clientY < viewport.top || event.clientY > viewport.bottom) { return null; }
      var bounds = drag.list.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top - 4 || event.clientY > bounds.bottom + 4) { return null; }

      var rows = Array.from(drag.list.querySelectorAll('.eva-pb-slot-item'));
      // 分栏行必须命中同级。新出现的占位本身也是可释放区域。
      if (drag.target && !drag.target.unchanged) {
        const anchor = rows.find(row => row.dataset.evaSlotItem === drag.target.uid && row.dataset.evaSlotId === drag.slot);
        if (anchor) {
          const rect = anchor.getBoundingClientRect();
          const gap = drag.target.after ? event.clientY - rect.bottom : rect.top - event.clientY;
          if (gap >= 0 && gap <= 36) return drag.target;
        }
      }
      if (drag.layout) {
        var hit = rows.find(function (row) {
          if (row.dataset.evaSlotId !== drag.slot || row.closest('[inert]')) return false;
          var rect = row.getBoundingClientRect();
          return rect.height > 0 && event.clientY >= rect.top - 4 && event.clientY <= rect.bottom + 4;
        });
        if (!hit) return null;
        var hitRect = hit.getBoundingClientRect();
        const after = event.clientY >= hitRect.top + hitRect.height / 2;
        const at = drag.visibleItems.findIndex(item => item.uid === hit.dataset.evaSlotItem);
        if (at < 0) return null;
        return { ...this.moduleDropTarget(drag.visibleItems, at + Number(after), drag.uid, drag.area), uid: hit.dataset.evaSlotItem, after };
      }

      var from = rows.indexOf(drag.handle.closest('.eva-pb-slot-item'));
      var index = rows.findIndex(function (row) {
        var rect = row.getBoundingClientRect();
        return event.clientY < rect.top + rect.height / 2;
      });
      if (index < 0) { index = rows.length; }
      if (from < 0) return null;
      var after = index === rows.length;
      return { ...this.moduleDropTarget(drag.visibleItems, index, drag.uid, drag.area), uid: rows[after ? index - 1 : index].dataset.evaSlotItem, after };
    },

    slotItemDragClasses: function (uid, slot) {
      var drag = this.slotItemDrag;
      var sameSlot = drag && drag.active && drag.slot === slot;
      var target = sameSlot && drag.target && !drag.target.unchanged && drag.target.uid === uid;
      return {
        'is-dragging': sameSlot && drag.uid === uid,
        'is-drop-before': target && !drag.target.after,
        'is-drop-after': target && drag.target.after
      };
    },

    onSlotItemDragMove: function (event) {
      var drag = this.slotItemDrag;
      if (!drag || event.pointerId !== drag.pointerId ||
          (!drag.active && Math.abs(event.clientY - drag.y) < 5)) { return; }
      drag.active = true;
      this._slotDragPoint = { clientX: event.clientX, clientY: event.clientY };
      if (!this._slotDragFrame) this._slotDragFrame = requestAnimationFrame(this.paintSlotItemDrag);
    },

    paintSlotItemDrag: function () {
      this._slotDragFrame = 0;
      const drag = this.slotItemDrag, event = this._slotDragPoint;
      if (!drag || !event || !drag.list.isConnected) return;
      const panel = this.$refs.rightPanel;
      const box = panel.getBoundingClientRect();
      if (event.clientX >= box.left && event.clientX <= box.right && this.scrollDragEdge(panel, event.clientY)) {
        this._slotDragFrame = requestAnimationFrame(this.paintSlotItemDrag);
      }
      drag.target = this.slotItemDropTarget(drag, event);
      this.showDropHint(event, drag.target?.label || '', !drag.target?.unchanged);
    },

    finishSlotItemDrag: function (event, drop) {
      var drag = this.slotItemDrag;
      if (!drag || (event && event.pointerId !== undefined && event.pointerId !== drag.pointerId)) { return; }
      var target = drop && drag.active ? this.slotItemDropTarget(drag, event) : null;
      cancelAnimationFrame(this._slotDragFrame);
      this._slotDragFrame = 0;
      this._slotDragPoint = this._dragScroll = null;
      this.slotItemDrag = null;
      this.showDropHint(null, '');
      if (drag.handle.hasPointerCapture(drag.pointerId)) { drag.handle.releasePointerCapture(drag.pointerId); }
      if (event && event.key === 'Escape') { event.preventDefault(); }
      if (!target || target.unchanged) { return; }

      var items = drag.layout ? this.items(drag.slot) : drag.visibleItems;
      var from = items.findIndex(function (item) { return item.uid === drag.uid; });
      var to = items.findIndex(function (item) { return item.uid === target.uid; });
      if (from < 0 || to < 0) return;
      var index = to + (target.after ? 1 : 0);
      this.moveItem(drag.uid, index - from - (index > from ? 1 : 0), drag.layout ? null : items, drag.slot);
    },

    moveSlotItem: function (event, uid, offset, visibleItems, slotId) {
      if (this.slotItemDrag || !this.moveItem(uid, offset, visibleItems, slotId)) { return; }
      var button = event.currentTarget;
      this.$nextTick(function () {
        if (!button.isConnected) { return; }
        var target = button.disabled ? button.closest('.eva-pb-slot-item')?.querySelector('.eva-pb-slot-grip:enabled') : button;
        if (target) { target.focus({ preventScroll: true }); }
      });
    },

    // 原生 HTML 拖放会吞掉滚轮事件。指针捕获让组件库和布局预设跨 iframe 时仍可滚动。
    startLibraryPointer: function (event, type, layout) {
      if (!event.isPrimary || event.button !== 0 || this.canvasMode !== 'edit' ||
          this._libraryPointer || this.draggingModule || this.draggingWidget || this.slotItemDrag) return;
      this.hideLibraryPreview();
      this._skipLibraryClick = false;
      const handle = event.currentTarget;
      this._libraryPointer = { handle, type, layout, id: event.pointerId, x: event.clientX, y: event.clientY };
      handle.addEventListener('pointermove', this.moveLibraryPointer);
      handle.addEventListener('pointerup', this.finishLibraryPointer);
      handle.addEventListener('pointercancel', this.onModuleDragEnd);
      handle.addEventListener('lostpointercapture', this.onModuleDragEnd);
      handle.setPointerCapture(event.pointerId);
    },

    libraryTap: function (event, type, layout) {
      if (event.detail && this._skipLibraryClick) return;
      this.hideLibraryPreview();
      if (layout) this.insertLayout(type);
      else this.addModule(type, true);
    },

    moveLibraryPointer: function (event) {
      const pointer = this._libraryPointer;
      if (!pointer || pointer.id !== event.pointerId) return;
      if (!this.draggingModule) {
        if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 6) return;
        this._skipLibraryClick = true;
        this.draggingModule = pointer.type;
        this.hideLibraryPreview();
      }
      this.queueModulePointer(event);
    },

    finishLibraryPointer: function (event) {
      const pointer = this._libraryPointer;
      if (!pointer || pointer.id !== event.pointerId) return;
      const point = this.draggingModule && this.canvasPointerAt(event);
      if (point) this.onCanvasDrop(point);
      else this.onModuleDragEnd();
    },

    // 功能：拖拽结束后清理拖拽状态。
    onModuleDragEnd: function () {
      const pointer = this._libraryPointer;
      if (pointer) {
        const { handle, id, layout } = pointer;
        this._libraryPointer = null;
        handle.removeEventListener('pointermove', this.moveLibraryPointer);
        handle.removeEventListener('pointerup', this.finishLibraryPointer);
        handle.removeEventListener('pointercancel', this.onModuleDragEnd);
        handle.removeEventListener('lostpointercapture', this.onModuleDragEnd);
        if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
        if (layout && this.draggingModule) this.closeLayoutPicker();
        if (!this.draggingModule) return;
      }
      cancelAnimationFrame(this._moduleDragFrame);
      this._moduleDragFrame = 0;
      this._modulePoint = this._dragScroll = null;
      this.showDropHint(null, '');
      this._lastModulePoint = null;
      this.draggingIndex = -1;
      this.draggingUid = '';
      this.draggingMenuLocation = '';
      this.draggingSlot = '';
      this.draggingModule = '';
      this.sendPreviewDragState(false);
    },

    canvasPointerAt: function (event) {
      const { clientX, clientY } = event;
      const canvas = this.$refs.canvas;
      const target = document.elementFromPoint(clientX, clientY);
      if (!target || !canvas?.contains(target)) return null;
      return { clientX, clientY, target, currentTarget: canvas };
    },

    // 页面滚动由画布外统一驱动。强制即时滚动，避免前台的 smooth 让落点滞后。
    scrollDragBy: function (viewport, delta) {
      const scroller = viewport === this.$refs.previewFrame ? viewport.contentDocument?.scrollingElement : viewport;
      if (!scroller || !delta) return false;
      const before = scroller.scrollTop;
      scroller.scrollTo({ top: before + delta, behavior: 'instant' });
      return before !== scroller.scrollTop;
    },

    // 停在上下边缘也连续滚动，速度随距离变化，并按帧间隔补偿不同刷新率。
    scrollDragEdge: function (viewport, y) {
      if (!viewport) return false;
      const rect = viewport.getBoundingClientRect();
      const top = Math.max(rect.top, 0);
      let bottom = Math.min(rect.bottom, window.innerHeight);
      if (this.compactPanels && this.compactPanel && (viewport === this.$refs.previewFrame || viewport === this.$refs.canvas)) {
        const drawer = this.$refs[this.compactPanel + 'Panel'];
        if (drawer) bottom = Math.min(bottom, drawer.getBoundingClientRect().top);
      }
      const edge = Math.min(76, (bottom - top) / 4);
      if (edge <= 0 || y < top || y > bottom) return false;
      const amount = (Math.max(0, y - bottom + edge) - Math.max(0, top + edge - y)) / edge;
      if (!amount) return false;
      const now = performance.now();
      const last = this._dragScroll;
      const elapsed = last?.viewport === viewport ? Math.min(32, now - last.time) : 16;
      if (last?.manualUntil > now && last.viewport === viewport) return true;
      this._dragScroll = { viewport, time: now };
      const speed = 90 + 950 * Math.abs(amount) ** 1.5;
      return this.scrollDragBy(viewport, Math.sign(amount) * Math.max(1, Math.round(speed * elapsed / 1000)));
    },

    // iframe 上层的透明拖放层会挡住滚轮，转给实际画布，保留 Ctrl/Command 缩放。
    onCanvasDragWheel: function (event) {
      if ((!this.draggingModule && !this.draggingWidget) || event.ctrlKey || event.metaKey || !event.deltaY) return;
      const point = this.canvasPointerAt(event);
      const viewport = this.usesSlots() ? this.currentPreviewFrame() : this.$refs.canvas;
      if (!point || !viewport) return;
      event.preventDefault?.();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      this._dragScroll = { viewport, time: performance.now(), manualUntil: performance.now() + 220 };
      this.scrollDragBy(viewport, event.deltaY * unit);
      if (this.draggingModule) this.queueModulePointer(point);
      else if (this._widgetPointer && !this._widgetPointer.frame) {
        this._widgetPointer.frame = requestAnimationFrame(this.paintWidgetDrag);
      }
    },

    queueModulePointer: function (event) {
      this._modulePoint = { clientX: event.clientX, clientY: event.clientY };
      if (!this._moduleDragFrame) this._moduleDragFrame = requestAnimationFrame(this.paintModulePointer);
    },

    paintModulePointer: function () {
      this._moduleDragFrame = 0;
      if (!this._modulePoint || !this.draggingModule) return;
      const tile = this.$refs.dragTile;
      if (tile?.offsetParent) {
        const box = tile.offsetParent.getBoundingClientRect();
        tile.style.transform = 'translate3d(' + (this._modulePoint.clientX - box.left + 12) + 'px,' +
          (this._modulePoint.clientY - box.top + 12) + 'px,0)';
      }
      const point = this.canvasPointerAt(this._modulePoint);
      if (!point) {
        if (this._lastModulePoint || this.draggingMenuLocation) this.onCanvasDragLeave();
        return;
      }
      const viewport = this.usesSlots() ? this.currentPreviewFrame() : this.$refs.canvas;
      const scrolling = this.scrollDragEdge(viewport, point.clientY);
      this.onCanvasDragOver(point);
      if (scrolling) this._moduleDragFrame = requestAnimationFrame(this.paintModulePointer);
    },

    // 占位让出空间时，浏览器可能在原坐标重复发送 dragover；滚动或移动后才重新判定。
    canvasModuleTarget: function (event) {
      const framed = this.usesSlots();
      const frame = framed && this.currentPreviewFrame();
      const viewport = framed ? frame : event.currentTarget;
      if (!viewport) return null;
      const scroller = framed ? frame.contentDocument.scrollingElement : viewport;
      const bounds = viewport.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      const top = scroller?.scrollTop || 0;
      const last = this._lastModulePoint;
      if (last && last.viewport === viewport && last.top === top && last.x === x && last.y === y) return last.target;
      let target;
      if (framed) {
        target = this.previewModuleTargetAt(event);
      } else {
        const items = this.items();
        const insert = event.target.closest('[data-eva-insert-index]');
        const item = event.target.closest('[data-eva-item-index]');
        let index = items.length;
        if (insert) {
          index = Number(insert.dataset.evaInsertIndex);
        } else if (item) {
          const rect = item.getBoundingClientRect();
          index = Number(item.dataset.evaItemIndex) + Number(event.clientY >= rect.top + rect.height / 2);
        }
        target = this.moduleDropTarget(items, index, '');
      }
      this._lastModulePoint = { viewport, x, y, top, target };
      return target;
    },

    onCanvasDragOver: function (event) {
      if (this.canvasMode === 'preview') { return; }
      var location = !this.draggingUid && this.draggingModule === 'wp_menu' ? this.previewMenuLocationAt(event) : '';
      var target = this.draggingModule && !location ? this.canvasModuleTarget(event) : null;
      var valid = target && !target.unchanged;
      this.showDropHint(event, target?.label || '', valid);
      var slot = valid ? target.slot : '';
      var index = valid ? target.index : -1;
      if (location !== this.draggingMenuLocation || slot !== this.draggingSlot || index !== this.draggingIndex) {
        this.draggingMenuLocation = location;
        this.draggingSlot = slot;
        this.draggingIndex = index;
        this.sendPreviewDragState(!!this.draggingModule);
      }
    },

    // 离开画布时立即清除投放高亮，避免取消或跨面板拖动残留目标。
    onCanvasDragLeave: function () {
      this.showDropHint(null, '');
      this._lastModulePoint = null;
      this.draggingIndex = -1;
      this.draggingSlot = '';
      this.draggingMenuLocation = '';
      this.sendPreviewDragState(!!this.draggingModule);
    },

    // 预览中的独立手柄使用指针捕获，跨 iframe 拖动也不会落到组件按钮上。
    handleModulePointerDrag: function (data) {
      if (data.phase === 'start') {
        this._lastModulePoint = null;
        var value = this.builderValue();
        var item;
        this.slots().some(function (slot) {
          item = (value.slots[slot.id] || []).find(function (entry) { return entry.uid === data.uid; });
          return !!item;
        });
        if (!item || this.draggingWidget) { return; }
        // 手柄捕获期间不替换源节点；结束后再恢复未完成的实时预览。
        this.previewSeq += 1;
        if (this._previewController) { this._previewController.abort(); }
        if (this.previewTimer) { clearTimeout(this.previewTimer); this.previewTimer = null; }
        this.draggingUid = item.uid;
        this.draggingModule = item.type;
        this.draggingMenuLocation = '';
        this.sendPreviewDragState(true);
      }
      if (!this.draggingUid || data.uid !== this.draggingUid) { return; }
      var frame = this.$refs.previewFrame;
      var point = null;
      if (frame && Number.isFinite(data.x) && Number.isFinite(data.y) && frame.clientWidth && frame.clientHeight) {
        var rect = frame.getBoundingClientRect();
        point = { clientX: rect.left + data.x * rect.width / frame.clientWidth, clientY: rect.top + data.y * rect.height / frame.clientHeight };
      }
      if (data.phase === 'start' || data.phase === 'move') {
        if (point) { this.queueModulePointer(point); }
        return;
      }
      if (data.phase === 'wheel') {
        if (point) this.onCanvasDragWheel({ ...point, deltaY: data.deltaY, deltaMode: data.deltaMode });
        return;
      }
      var uid = this.draggingUid;
      var target = data.phase === 'drop' && point && this.canvasPointerAt(point) ? this.canvasModuleTarget(point) : null;
      this._previewDragClickUntil = Date.now() + 500;
      this.onModuleDragEnd();
      var moved = target && !target.unchanged && this.moveModuleToSlot(uid, target);
      if (!moved) { this.queuePreview(); }
    },

    cancelPreviewModuleDrag: function (event) {
      if ((!this.draggingUid && !this._libraryPointer) || (event.type === 'keydown' && event.key !== 'Escape')) { return; }
      if (event.type === 'keydown') { event.preventDefault(); }
      if (this._libraryPointer) { this.onModuleDragEnd(); return; }
      this._previewDragClickUntil = Date.now() + 500;
      this.onModuleDragEnd();
      this.queuePreview();
    },

    suppressPreviewDragClick: function (event) {
      if (Date.now() < (this._previewDragClickUntil || 0)) { event.preventDefault(); event.stopPropagation(); }
    },

    // 一次性更新源区域和目标区域；移动保留原 uid、类型及全部配置。
    moveModuleToSlot: function (uid, target) {
      if (!target || !this.slots().some(function (slot) { return slot.id === target.slot; })) { return; }
      var value = this.builderValue();
      var source = this.slots().find(function (slot) { return (value.slots[slot.id] || []).some(function (item) { return item.uid === uid; }); });
      if (!source) { return; }
      var from = value.slots[source.id].slice();
      var index = from.findIndex(function (item) { return item.uid === uid; });
      if (!this.canPlaceLayout(from[index].type, uid, target.slot)) { return; }
      var into = source.id === target.slot ? from : (value.slots[target.slot] || []).slice();
      var at = Math.max(0, Math.min(target.index, into.length));
      if (!Number.isFinite(at)) { return; }
      var item = from.splice(index, 1)[0];
      if (source.id === target.slot && index < at) { at -= 1; }
      if (source.id === target.slot && index === at) { return; }
      into.splice(at, 0, item);
      value.slots[source.id] = from;
      value.slots[target.slot] = into;
      this.activeSlot = target.slot;
      this.selectedUid = uid;
      this.selectedStructureId = '';
      this.rightTab = 'component';
      this.previewSeq += 1;
      var frame = this.$refs.previewFrame;
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: 'eva-builder-module-move', uid: uid, slot: target.slot, index: at }, window.location.origin);
      }
      this.$emit('update:modelValue', value);
      return true;
    },

    // 功能：拖入实际命中的区域；无 iframe 的画布仍加入当前列表。
    onCanvasDrop: function (event) {
      if (this.canvasMode === 'preview') { return; }
      var type = this.draggingModule;
      if (!type) { return; }
      var location = type === 'wp_menu' ? this.previewMenuLocationAt(event) : '';
      if (location) {
        this.selectPreviewMenuLocation(location);
        this.onModuleDragEnd();
        return;
      }
      var target = this.canvasModuleTarget(event);
      this.onModuleDragEnd();
      if (!target || target.unchanged) return;
      if (this.usesSlots()) this.activeSlot = target.slot;
      this.addModuleAt(type, target.index, true);
    }
  };
})(window.EvaBuilder);
