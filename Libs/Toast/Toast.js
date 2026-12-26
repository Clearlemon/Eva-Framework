/** Eva 轻提示。默认由宿主控制，设置 duration 后到时请求宿主关闭。 */
(function (window) {
  'use strict';
  var icons = {
    info: 'ri-loader-4-line',
    success: 'ri-checkbox-circle-fill',
    warning: 'ri-error-warning-fill',
    error: 'ri-close-circle-fill'
  };

  window.EvaUI = window.EvaUI || {};
  window.EvaUI.Toast = {
    props: {
      type: { type: String, default: 'info' },
      message: { type: String, default: '' },
      heading: String,
      symbol: String,
      action: String,
      busy: Boolean,
      placement: String,
      duration: Number
    },
    emits: ['dismiss', 'action'],
    mounted: function () { this.scheduleDismiss(); },
    beforeUnmount: function () { this.pauseDismiss(); },
    watch: { message: 'scheduleDismiss' },
    methods: {
      pauseDismiss: function () {
        clearTimeout(this._dismissTimer);
      },
      scheduleDismiss: function () {
        this.pauseDismiss();
        if (!this.message || !this.duration) return;
        this._dismissTimer = setTimeout(() => {
          if (!this.$el.matches(':hover, :focus-within')) this.$emit('dismiss');
        }, this.duration);
      }
    },
    computed: {
      icon: function () { return this.symbol || icons[this.type] || icons.info; }
    },
    template: [
      '<div class="eva-toast-region" :data-placement="placement" role="status" :aria-live="type === \'error\' ? \'assertive\' : \'polite\'" aria-atomic="true">',
      '  <transition name="eva-toast" mode="out-in" :appear="!!placement">',
      '    <div v-if="message" class="eva-toast" :key="placement ? message : undefined" :data-tone="type"',
      '         @mouseenter="pauseDismiss" @mouseleave="scheduleDismiss" @focusin="pauseDismiss" @focusout="scheduleDismiss">',
      '      <i :key="type" class="eva-toast-icon" :class="icon" aria-hidden="true"></i>',
      '      <span class="eva-toast-copy"><strong v-if="heading">{{ heading }}</strong>{{ message }}</span>',
      '      <button v-if="action" class="eva-toast-action" type="button" :disabled="busy" @click="$emit(\'action\')">{{ busy ? \'重试中…\' : action }}</button>',
      '      <button v-if="type !== \'info\'" type="button" aria-label="关闭提示" @click="$emit(\'dismiss\')"><i class="ri-close-line" aria-hidden="true"></i></button>',
      '    </div>',
      '  </transition>',
      '</div>'
    ].join('')
  };
})(window);
