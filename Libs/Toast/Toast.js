/** Eva 轻提示。宿主统一控制消息的生命周期，保持在当前配色作用域内。 */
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
      message: { type: String, default: '' }
    },
    emits: ['dismiss'],
    computed: {
      icon: function () { return icons[this.type] || icons.info; }
    },
    template: [
      '<div class="eva-toast-region" role="status" :aria-live="type === \'error\' ? \'assertive\' : \'polite\'" aria-atomic="true">',
      '  <transition name="eva-toast">',
      '    <div v-if="message" class="eva-toast" :data-tone="type">',
      '      <i :key="type" class="eva-toast-icon" :class="icon" aria-hidden="true"></i>',
      '      <span>{{ message }}</span>',
      '      <button v-if="type !== \'info\'" type="button" aria-label="关闭提示" @click="$emit(\'dismiss\')"><i class="ri-close-line" aria-hidden="true"></i></button>',
      '    </div>',
      '  </transition>',
      '</div>'
    ].join('')
  };
})(window);
