/** 小工具只在真实 WordPress 区域之间移动，组件和小工具不共用存储。 */
(function (runtime) {
  'use strict';

  function contains(box, x, y) {
    return box.width > 0 && box.height > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }

  function nearest(nodes, y) {
    let best = null, distance = Infinity;
    for (const node of nodes) {
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const gap = Math.max(box.top - y, y - box.bottom, 0);
      if (gap < distance) { best = node; distance = gap; }
    }
    return best;
  }

  // 提示、占位和松手共用一个插入点。移动到自身前后都不会改变顺序。
  function describeTarget(area, target, drag, readValues) {
    if (!area) return null;
    const index = target.before ? area.items.findIndex(item => item.id === target.before) : area.items.length;
    if (index < 0) return null;
    const next = area.items[index];
    const previous = area.items[index - 1];
    const unchanged = drag.operation === 'move' && (next?.id === drag.id || previous?.id === drag.id);
    let label = area.name;
    if (unchanged) {
      label = '位置不变';
    } else if (next || previous) {
      const item = next || previous;
      const title = String(readValues(item).title || item.title || item.name).trim();
      const short = Array.from(title);
      const name = short.length > 12 ? short.slice(0, 11).join('') + '…' : title;
      label += ' · 「' + name + '」' + (next ? '之前' : '之后');
    } else {
      label = (drag.operation === 'move' ? '移动到 ' : '添加到 ') + area.name;
    }
    return { ...target, label, unchanged };
  }

  // 先命中卡片或空栏，再把中栏其他位置映射到最近的已注册内容区域。
  function canvasTarget(frame, x, y) {
    const box = frame.getBoundingClientRect();
    if (!contains(box, x, y)) return null;
    x = (x - box.left) * frame.clientWidth / box.width;
    y = (y - box.top) * frame.clientHeight / box.height;
    const hit = frame.contentDocument.elementFromPoint(x, y);
    let zone = hit?.closest('[data-eva-widget-area]');
    if (!zone) {
      const main = hit?.closest('main');
      if (main) zone = nearest(main.querySelectorAll('[data-eva-widget-slot]'), y);
    }
    if (!zone) return null;
    // 占位本身就是有效落点，进入后保持原来的参照卡片，避免网格换行时反复跳位。
    const marker = hit.closest('[data-eva-widget-insert]');
    if (marker) return { area: zone.dataset.evaWidgetArea, before: marker.dataset.evaWidgetInsert };
    const cards = Array.from(zone.querySelectorAll('[data-eva-widget-id]')).filter(node =>
      node.closest('[data-eva-widget-area]') === zone && node.offsetHeight);
    const grid = zone.hasAttribute('data-eva-widget-slot');
    const before = cards.find(node => {
      const rect = node.getBoundingClientRect();
      if (grid) return y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2);
      return y < rect.top + rect.height / 2;
    });
    return { area: zone.dataset.evaWidgetArea, before: before?.dataset.evaWidgetId || '' };
  }

  function panelTarget(panel, area, x, y) {
    const list = panel.querySelector('.eva-pb-widget-area');
    if (!list || !contains(list.getBoundingClientRect(), x, y)) return null;
    const before = Array.from(list.querySelectorAll('[data-widget-row]')).find(node => {
      const rect = node.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    return { area, before: before?.dataset.widgetRow || '', list: true };
  }

  runtime.widgetDrag = {
    startWidgetPointer(event, operation, id) {
      if (!event.isPrimary || event.button !== 0 || this.widgetsLoading || this.widgetsSaving ||
          this.canvasMode !== 'edit' || this._widgetPointer) return;
      this.hideLibraryPreview();
      this._skipWidgetClick = false;
      const handle = event.currentTarget;
      this._widgetPointer = { handle, operation, id, pointer: event.pointerId, x: event.clientX, y: event.clientY };
      handle.setPointerCapture(event.pointerId);
      window.addEventListener('blur', this.onWidgetDragEnd);
      document.addEventListener('keydown', this.cancelWidgetOnEscape, true);
    },

    cancelWidgetOnEscape(event) {
      if (event.key === 'Escape') this.onWidgetDragEnd();
    },

    widgetTap(event, operation, id) {
      this.hideLibraryPreview();
      if (event.detail && this._skipWidgetClick) return;
      if (operation === 'move') this.selectWidget(id);
      else this.changeWidget('add', id, this.widgetArea);
    },

    moveWidgetPointer(event) {
      const drag = this._widgetPointer;
      if (!drag || event.pointerId !== drag.pointer) return;
      if (!this.draggingWidget) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
        this._skipWidgetClick = true;
        this.draggingWidget = { id: drag.id, operation: drag.operation };
        this.sendPreviewDragState(true);
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (!drag.frame) drag.frame = requestAnimationFrame(this.paintWidgetDrag);
    },

    widgetTarget(x, y) {
      const panel = this.$refs.leftPanel;
      let target;
      if (contains(panel.getBoundingClientRect(), x, y)) {
        target = panelTarget(panel, this.widgetArea, x, y);
      } else {
        const frame = this.currentPreviewFrame();
        if (!frame || !document.elementFromPoint(x, y)?.closest('.eva-pb-iframe-shell')) return null;
        target = canvasTarget(frame, x, y);
      }
      const area = target && this.pageWidgetAreas.find(entry => entry.id === target.area);
      return describeTarget(area, target, this._widgetPointer, this.widgetValues);
    },

    paintWidgetDrag() {
      const drag = this._widgetPointer;
      if (!drag) return;
      drag.frame = 0;
      const { x, y } = drag;
      const target = this.widgetTarget(x, y);
      const valid = target && !target.unchanged;
      const id = valid && !target.list ? target.area : '';
      const before = id ? target.before : '';
      if (id !== this.draggingWidgetArea || before !== this.widgetDropBefore) {
        this.draggingWidgetArea = id;
        this.widgetDropBefore = before;
        this.sendPreviewDragState(true);
      }
      this.widgetListDrop = valid && target.list ? target.before : null;
      this.showDropHint({ clientX: x, clientY: y }, target?.label || '拖到小工具区域', valid);
      // 即使指针停在边缘，也能继续滚动到长页面末尾。
      const panel = this.$refs.leftPanel;
      const inPanel = contains(panel.getBoundingClientRect(), x, y);
      const viewport = inPanel ? panel : this.currentPreviewFrame();
      if (!inPanel && !this.canvasPointerAt({ clientX: x, clientY: y })) return;
      if (this.scrollDragEdge(viewport, y)) drag.frame = requestAnimationFrame(this.paintWidgetDrag);
    },

    finishWidgetPointer(event) {
      const drag = this._widgetPointer;
      if (!drag || event.pointerId !== drag.pointer) return;
      const target = this.draggingWidget && this.widgetTarget(event.clientX, event.clientY);
      this.onWidgetDragEnd();
      if (!target || target.unchanged) return;
      this.changeWidget(drag.operation, drag.id, target.area, target.before);
    },

    onWidgetDragEnd() {
      const drag = this._widgetPointer;
      if (!drag) return;
      this._widgetPointer = null;
      this._dragScroll = null;
      cancelAnimationFrame(drag.frame);
      window.removeEventListener('blur', this.onWidgetDragEnd);
      document.removeEventListener('keydown', this.cancelWidgetOnEscape, true);
      if (drag.handle.hasPointerCapture(drag.pointer)) drag.handle.releasePointerCapture(drag.pointer);
      this.draggingWidget = null;
      this.showDropHint(null, '');
      this.draggingWidgetArea = this.widgetDropBefore = '';
      this.widgetListDrop = null;
      this.sendPreviewDragState(false);
    }
  };
})(window.EvaBuilder);
