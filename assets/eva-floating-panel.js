/* 选择面板共用的顶层挂载定位；不受字段祖先的 overflow / transform 裁切。 */
(function () {
  'use strict';

  window.EvaFloatingPanel = {
    data: function () {
      return { floatingStyle: { visibility: 'hidden' }, floatingTarget: 'body' };
    },
    watch: {
      open: function (open) {
        if (!open) {
          this.stopFloatingPanel();
          return;
        }
        var trigger = this.floatingTrigger();
        var doc = trigger ? trigger.ownerDocument : document;
        this.floatingTarget = doc.fullscreenElement || (doc === document ? 'body' : doc.body);
        this.$nextTick(this.startFloatingPanel);
      }
    },
    beforeUnmount: function () {
      this.stopFloatingPanel();
    },
    methods: {
      floatingTrigger: function () { return this.$refs.trigger; },
      floatingFocus: function () { return this.$refs.search; },
      containsFloatingTarget: function (target) {
        return !!((this.$el && this.$el.contains(target)) ||
          (this.$refs.floating && this.$refs.floating.contains(target)));
      },
      floatingKey: function (event) {
        if (event.key !== 'Escape') return;
        // 嵌套选择器只关闭最内层，不能同时关闭父链接面板。
        if (event.defaultPrevented) return;
        var owner = event.target.closest && event.target.closest('.eva-floating-panel');
        if (owner && owner !== this.$refs.floating) return;
        event.preventDefault();
        event.stopPropagation();
        this.close();
        if (this.$refs.trigger) this.$refs.trigger.focus({ preventScroll: true });
      },
      startFloatingPanel: function () {
        this.stopFloatingPanel();
        var trigger = this.floatingTrigger();
        if (!this.open || !trigger || !this.$refs.floating) return;
        // 区块画布可以在 iframe 中，浮层和触发器使用同一个文档坐标系。
        var doc = trigger.ownerDocument;
        var view = doc.defaultView;
        if (!view) return;
        this._floatingDocument = doc;
        this._floatingView = view;
        var computed = view.getComputedStyle(this.$el);
        var style = {};
        Array.from(computed).forEach(function (name) {
          if (name.indexOf('--eva-') === 0) style[name] = computed.getPropertyValue(name);
        });
        ['font-family', 'font-size', 'font-weight', 'line-height', 'direction', 'color'].forEach(function (name) {
          style[name] = computed.getPropertyValue(name);
        });
        this._floatingTheme = style;
        this._floatingActive = true;
        view.addEventListener('resize', this.scheduleFloatingPanel);
        doc.addEventListener('scroll', this.scheduleFloatingPanel, true);
        doc.addEventListener('keydown', this.floatingKey, true);
        doc.addEventListener('fullscreenchange', this.close);
        if (view.visualViewport) {
          view.visualViewport.addEventListener('resize', this.scheduleFloatingPanel);
          view.visualViewport.addEventListener('scroll', this.scheduleFloatingPanel);
        }
        if (view.ResizeObserver) {
          this._floatingObserver = new view.ResizeObserver(this.scheduleFloatingPanel);
          this._floatingObserver.observe(trigger);
          this._floatingObserver.observe(this.$refs.floating);
        }
        this.placeFloatingPanel();
        // Teleport 和可见位置提交后再聚焦，隐藏状态下 focus() 不会生效。
        var self = this;
        this.$nextTick(function () {
          var target = self._floatingActive && self.floatingFocus();
          if (target) { target.focus({ preventScroll: true }); }
        });
      },
      scheduleFloatingPanel: function () {
        if (!this._floatingActive || this._floatingFrame) return;
        var self = this;
        this._floatingFrame = this._floatingView.requestAnimationFrame(function () {
          self._floatingFrame = null;
          self.placeFloatingPanel();
        });
      },
      placeFloatingPanel: function () {
        if (!this.open || !this._floatingActive) return;
        var doc = this._floatingDocument;
        var view = this._floatingView;
        var trigger = this.floatingTrigger();
        if (!trigger || !trigger.isConnected || !trigger.getClientRects().length) {
          this.close();
          return;
        }
        var rect = trigger.getBoundingClientRect();
        var viewport = view.visualViewport;
        var left = viewport ? viewport.offsetLeft : 0;
        var top = viewport ? viewport.offsetTop : 0;
        var width = viewport ? viewport.width : doc.documentElement.clientWidth;
        var height = viewport ? viewport.height : view.innerHeight;
        // 触发器滚出任何裁切祖先后关闭，不能留下悬空的菜单。
        var visible = { left: left, top: top, right: left + width, bottom: top + height };
        for (var parent = trigger.parentElement; parent && parent !== doc.body; parent = parent.parentElement) {
          var css = view.getComputedStyle(parent);
          var bounds = parent.getBoundingClientRect();
          if (/(auto|scroll|hidden|clip)/.test(css.overflowY)) {
            visible.top = Math.max(visible.top, bounds.top);
            visible.bottom = Math.min(visible.bottom, bounds.bottom);
          }
          if (/(auto|scroll|hidden|clip)/.test(css.overflowX)) {
            visible.left = Math.max(visible.left, bounds.left);
            visible.right = Math.min(visible.right, bounds.right);
          }
        }
        if (rect.bottom <= visible.top || rect.top >= visible.bottom || rect.right <= visible.left || rect.left >= visible.right) {
          this.close();
          return;
        }
        var gap = 5;
        var margin = 8;
        var below = Math.max(0, top + height - margin - rect.bottom - gap);
        var above = Math.max(0, rect.top - top - margin - gap);
        // 使用正常列表高度决定方向，避免异步结果和展开动画导致反复翻转。
        var up = below < 320 && above > below;
        var preferredWidth = this.floatingWidth ? this.floatingWidth() : rect.width;
        var panelWidth = Math.max(0, Math.min(preferredWidth, width - margin * 2));
        this.floatingStyle = Object.assign({}, this._floatingTheme, {
          visibility: 'visible',
          left: Math.max(left + margin, Math.min(rect.left, left + width - margin - panelWidth)) + 'px',
          width: panelWidth + 'px',
          top: up ? 'auto' : rect.bottom + gap + 'px',
          bottom: up ? view.innerHeight - rect.top + gap + 'px' : 'auto',
          '--eva-floating-height': Math.max(0, up ? above : below) + 'px'
        });
      },
      stopFloatingPanel: function () {
        this._floatingActive = false;
        var doc = this._floatingDocument;
        var view = this._floatingView;
        if (doc && view) {
          view.removeEventListener('resize', this.scheduleFloatingPanel);
          doc.removeEventListener('scroll', this.scheduleFloatingPanel, true);
          doc.removeEventListener('keydown', this.floatingKey, true);
          doc.removeEventListener('fullscreenchange', this.close);
          if (view.visualViewport) {
            view.visualViewport.removeEventListener('resize', this.scheduleFloatingPanel);
            view.visualViewport.removeEventListener('scroll', this.scheduleFloatingPanel);
          }
          if (this._floatingFrame) view.cancelAnimationFrame(this._floatingFrame);
        }
        if (this._floatingObserver) this._floatingObserver.disconnect();
        this._floatingObserver = null;
        this._floatingFrame = null;
        this._floatingDocument = null;
        this._floatingView = null;
      }
    }
  };
})();
