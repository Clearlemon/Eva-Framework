/** Eva remote WordPress resource selector: posts, terms, users, menus and sidebars. */
(function () {
  'use strict';

  window.EvaFields = window.EvaFields || {};

  function cfg() {
    return window.EvaFW && window.EvaFW.config || {};
  }

  function text(value) {
    return window.EvaI18n && window.EvaI18n.tv ? window.EvaI18n.tv(value) : value || '';
  }

  function resourceOf(field) {
    var type = String(field.resource || field.source || field.type || 'post_selector').toLowerCase();
    if (type === 'taxonomy' || type === 'term') {
      return 'terms';
    }
    if (type === 'user') {
      return 'users';
    }
    if (type === 'menu' || type === 'nav') {
      return 'menus';
    }
    if (type === 'sidebars' || type === 'sidebar') {
      return 'sidebars';
    }
    return type === 'users' || type === 'terms' || type === 'menus' || type === 'sidebars' ? type : 'posts';
  }

  function listValue(value) {
    return Array.isArray(value) ? value.map(String) : value === '' || value === null || typeof value === 'undefined' ? [] : [String(value)];
  }

  function normalizeTypes(value) {
    if (Array.isArray(value)) {
      return value.join(',');
    }
    return value || 'post,page';
  }
  var ResourceSelect = {
    mixins: [window.EvaFloatingPanel],
    props: ['field', 'modelValue'],
    emits: ['update:modelValue'],

    data: function () {
      return {
        open: false,
        query: '',
        loading: false,
        items: [],
        selected: [],
        error: '',
        timer: null,
        dragIndex: null,
        collapsed: {}
      };
    },
    computed: {

      resource: function () {
        return resourceOf(this.field);
      },

      returnItem: function () {
        return this.field.return_item === true || this.field.returnItem === true || this.field.return_item === 'object' || this.field.returnItem === 'object';
      },

      isMultiple: function () {
        return this.field.multiple === true || this.field.multiple === 'true' || this.field.type === 'relationship';
      },

      allOption: function () {
        if (!this.field.all_option || this.returnItem || !['posts', 'terms'].includes(this.resource) ||
            this.field.type === 'relationship' || this.field.variant === 'relationship') { return null; }
        return { value: 'all', label: text(this.field.all_option), depth: 0 };
      },

      values: function () {
        if (this.returnItem && this.modelValue && typeof this.modelValue === 'object') {
          var value = this.modelValue.value !== undefined ? this.modelValue.value : this.modelValue.id;
          return value === undefined || value === null || value === '' ? [] : [String(value)];
        }
        var values = listValue(this.modelValue);
        if (!this.allOption) { return values; }
        return values.includes('all') ? ['all'] : values.filter(function (value) { return value !== '0'; });
      },

      allSelected: function () {
        return !!this.allOption && this.values[0] === 'all';
      },

      displayedSelection: function () {
        if (this.allSelected) { return [this.allOption]; }
        return this.allOption ? this.selected.filter(this.isSelected) : this.selected;
      },

      maxItems: function () {
        return Math.max(0, parseInt(this.field.max_items || this.field.max || 0, 10) || 0);
      },

      limitReached: function () {
        return this.isMultiple && !this.allSelected && this.maxItems > 0 && this.values.length >= this.maxItems;
      },

      minChars: function () {
        var fallback = this.resource === 'menus' || this.resource === 'sidebars' ? 0 : 2;
        var value = this.field.min_chars;
        if (value === undefined || value === null || value === '') {
          value = this.field.minChars;
        }
        var count = parseInt(value, 10);
        return Number.isFinite(count) ? Math.max(0, count) : fallback;
      },

      canSort: function () {
        return this.isMultiple && !this.allSelected && this.field.sortable !== false;
      },

      isTree: function () {
        return this.resource === 'terms' && this.items.some(function (item) { return item.hierarchical; });
      },

      visibleItems: function () {
        var items = this.items;
        if (this.isTree) {
          var hiddenDepth = null;
          var self = this;
          items = items.filter(function (item) {
            if (hiddenDepth !== null && item.depth > hiddenDepth) { return false; }
            hiddenDepth = self.collapsed[String(item.value)] ? item.depth : null;
            return true;
          });
        }
        return this.allOption && !this.query.trim() ? [this.allOption].concat(items) : items;
      },

      triggerLabel: function () {
        var selected = this.displayedSelection;
        if (this.isMultiple) {
          return selected.length ? '' : text(this.field.placeholder || '请选择');
        }
        return selected[0] ? selected[0].label : this.values.length ? '#' + this.values[0] : text(this.field.placeholder || '请选择');
      }
    },

    mounted: function () {
      document.addEventListener('mousedown', this.onDocDown, true);
      if (this.values.length && !this.allSelected) {
        this.fetchItems('', this.values.join(','));
      }
    },

    beforeUnmount: function () {
      document.removeEventListener('mousedown', this.onDocDown, true);
      this.cancelSearch();
    },
    methods: {
      text: text,

      toggleBranch: function (item) {
        var key = String(item.value);
        this.collapsed = Object.assign({}, this.collapsed, { [key]: !this.collapsed[key] });
      },

      branchKey: function (event, item) {
        if (!this.isTree || !item.has_children || !['ArrowLeft', 'ArrowRight'].includes(event.key)) { return; }
        event.preventDefault();
        this.collapsed = Object.assign({}, this.collapsed, { [String(item.value)]: event.key === 'ArrowLeft' });
      },

      onDocDown: function (event) {
        if (this.open && !this.containsFloatingTarget(event.target)) {
          this.close();
        }
      },

      openMenu: function () {
        if (this.field.disabled) {
          return;
        }
        this.open = true;
        this.error = '';
        this.$nextTick(this.focusSearch);
        return this.loadInitialItems();
      },

      /** 打开后把焦点交给搜索框。 */
      focusSearch: function () {
        if (this.$refs.search && this.$refs.search.focus) {
          this.$refs.search.focus();
        }
      },

      /** 先补齐已选项名称，再按零字符配置显示初始选项。 */
      loadInitialItems: async function () {
        var include = this.allSelected ? '' : this.values.join(',');
        if (this.minChars === 0 && (!include || this.displayedSelection.length)) {
          return this.fetchItems('', '');
        }
        var lookup = this.fetchItems('', include);
        var sequence = this._searchSeq;
        if (!lookup || this.minChars !== 0) {
          return lookup;
        }
        await lookup;
        if (sequence === this._searchSeq && this.open && !this.query) {
          return this.fetchItems('', '');
        }
      },

      cancelSearch: function () {
        if (this.timer) {
          clearTimeout(this.timer);
          this.timer = null;
        }
        this._searchSeq = (this._searchSeq || 0) + 1;
        if (this._searchController) {
          this._searchController.abort();
          this._searchController = null;
        }
        this.loading = false;
      },

      close: function () {
        this.cancelSearch();
        this.open = false;
        this.query = '';
        this.items = [];
        this.error = '';
        this.collapsed = {};
      },

      clear: function () {
        if (this.field.disabled) {
          return;
        }
        this.selected = [];
        this.$emit('update:modelValue', this.returnItem ? null : this.isMultiple ? [] : '');
      },

      /** 输入只负责取消旧任务和安排防抖查询。 */
      onInput: function () {
        this.cancelSearch();
        this.items = [];
        this.error = '';
        this.collapsed = {};
        this.timer = setTimeout(this.runSearch, 220);
      },

      runSearch: function () {
        this.timer = null;
        return this.fetchItems(this.query, '');
      },

      /** 根据字段配置组装请求，不在网络回调里拼参数。 */
      searchParams: function (query, include) {
        var params = new URLSearchParams();
        params.set('action', 'eva_fw_search_data');
        params.set('nonce', cfg().nonce || '');
        params.set('resource', this.resource);
        params.set('limit', this.field.limit || 20);
        if (this.resource === 'terms' && this.field.hierarchical !== false) {
          params.set('hierarchical', '1');
        }
        if (this.field.post_type || this.field.postType) {
          params.set('post_type', normalizeTypes(this.field.post_type || this.field.postType));
        }
        if (this.field.taxonomy) {
          params.set('taxonomy', normalizeTypes(this.field.taxonomy));
        }
        if (this.field.role) {
          params.set('role', Array.isArray(this.field.role) ? this.field.role.join(',') : this.field.role);
        }
        if (include) {
          params.set('include', include);
        } else {
          params.set('q', query);
        }
        return params;
      },

      /** 校验并应用查询结果，已选项回填与搜索列表分别更新。 */
      applySearchResult: function (result, include) {
        if (!result || !result.success || !result.data || !Array.isArray(result.data.items)) {
          throw new Error('search_failed');
        }
        if (include) {
          this.selected = this.sortItems(result.data.items, this.values);
        } else {
          this.items = result.data.items;
        }
      },

      /** 查询入口只组织取消、请求、结果和清理四个步骤。 */
      fetchItems: function (query, include) {
        this.cancelSearch();
        var q = String(query || '').trim();
        if (!include && q.length < this.minChars) {
          this.items = [];
          return;
        }
        return this.requestItems(this.searchParams(q, include), include, this._searchSeq);
      },

      requestItems: async function (params, include, sequence) {
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        this._searchController = controller;
        this.loading = true;
        this.error = '';
        try {
          var result = await window.EvaApi.action(params, {
            signal: controller ? controller.signal : undefined
          });
          if (sequence === this._searchSeq) {
            this.applySearchResult(result, include);
          }
        } catch (error) {
          if (sequence === this._searchSeq && error.name !== 'AbortError') {
            this.error = '搜索失败，请重试';
          }
        } finally {
          if (sequence === this._searchSeq) {
            this.loading = false;
            this._searchController = null;
          }
        }
      },

      sortItems: function (items, values) {
        return values.map(function (value) {
          return items.filter(function (item) {
            return String(item.value) === String(value);
          })[0] || null;
        }).filter(Boolean);
      },

      isSelected: function (item) {
        return this.values.indexOf(String(item.value)) !== -1;
      },

      pick: function (item) {
        if (this.allOption && item.value === 'all') {
          this.selected = [];
          this.$emit('update:modelValue', this.isMultiple ? [item.value] : item.value);
          this.close();
          return;
        }
        if (this.isMultiple) {
          this.toggleValue(item);
          return;
        }
        this.selected = [item];
        this.$emit('update:modelValue', this.returnItem ? item : item.value);
        this.close();
      },

      /** 多选项的添加和移除独立处理，继续遵守最大数量限制。 */
      toggleValue: function (item) {
        var values = this.allSelected ? [] : this.values.slice();
        var value = String(item.value);
        var index = values.indexOf(value);
        if (index === -1) {
          if (this.limitReached) {
            return;
          }
          values.push(value);
          this.selected = this.allSelected ? [item] : this.displayedSelection.concat(item);
        } else {
          values.splice(index, 1);
          this.selected = this.selected.filter(function (entry) {
            return String(entry.value) !== value;
          });
        }
        this.$emit('update:modelValue', values);
      },

      removeValue: function (value) {
        var target = String(value);
        this.selected = this.selected.filter(function (item) {
          return String(item.value) !== target;
        });
        this.$emit('update:modelValue', this.values.filter(function (item) {
          return item !== target;
        }));
      },

      dragStart: function (index) {
        if (this.canSort) {
          this.dragIndex = index;
        }
      },

      dropValue: function (index) {
        if (!this.canSort || this.dragIndex === null || this.dragIndex === index) {
          this.dragIndex = null;
          return;
        }
        var values = this.values.slice();
        var selected = this.selected.slice();
        var value = values.splice(this.dragIndex, 1)[0];
        var item = selected.splice(this.dragIndex, 1)[0];
        values.splice(index, 0, value);
        selected.splice(index, 0, item);
        this.dragIndex = null;
        this.selected = selected;
        this.$emit('update:modelValue', values);
      }
    },
    template: [
      "<div class=\"eva-resource-select\" :class=\"{'is-open':open,'is-disabled':field.disabled,'is-multiple':isMultiple}\">",
      "<div class=\"eva-resource-trigger-wrap\">",
      "<button type=\"button\" ref=\"trigger\" class=\"eva-resource-trigger\" :aria-expanded=\"open\" :disabled=\"field.disabled\" @click=\"open ? close() : openMenu()\">",
      "<span v-if=\"!isMultiple\" :class=\"{'is-placeholder':!displayedSelection.length && !values.length}\">{{triggerLabel}}</span>",
      "<span v-else-if=\"!displayedSelection.length\" class=\"is-placeholder\">{{triggerLabel}}</span>",
      "<span v-else class=\"eva-resource-tags\">",
      "<span v-for=\"(item,index) in displayedSelection\" :key=\"item.value\" class=\"eva-resource-tag\" :draggable=\"canSort\" @dragstart=\"dragStart(index)\" @dragover.prevent @drop.stop=\"dropValue(index)\">",
      "<span>{{item.label}}</span>",
      "<i class=\"ri-close-line\" @click.stop=\"removeValue(item.value)\">",
      "</i>",
      "</span>",
      "</span>",
      "<i class=\"ri-search-line\">",
      "</i>",
      "</button>",
      "<button v-if=\"values.length && !field.disabled\" type=\"button\" class=\"eva-resource-clear\" aria-label=\"清空\" @click=\"clear\">",
      "<i class=\"ri-close-line\">",
      "</i>",
      "</button>",
      "</div>",
      "<teleport :to=\"floatingTarget\"><div ref=\"floating\" class=\"eva-floating-panel\" :style=\"floatingStyle\">",
      "<transition v-bind=\"field.motion || { css: false }\">",
      "<div v-show=\"open\" ref=\"panel\" class=\"eva-resource-panel\">",
      "<div class=\"eva-resource-search\">",
      "<i class=\"ri-search-line\">",
      "</i>",
      "<input ref=\"search\" type=\"text\" v-model=\"query\" :placeholder=\"text(field.search_placeholder || field.searchPlaceholder || '输入关键词搜索…')\" @input=\"onInput\">",
      "</div>",
      "<transition v-bind=\"field.motion || { css: false }\">",
      "<div key=\"hint\" v-if=\"query.trim().length < minChars && !visibleItems.length\" class=\"eva-resource-empty\">至少输入 {{minChars}} 个字符</div>",
      "<div key=\"loading\" v-else-if=\"loading\" class=\"eva-resource-empty\">搜索中…</div>",
      "<div key=\"error\" v-else-if=\"error\" class=\"eva-resource-empty\">{{error}}</div>",
      "<ul key=\"results\" v-else-if=\"visibleItems.length\" class=\"eva-resource-list\" :class=\"{'is-tree':isTree}\" :role=\"isTree ? 'tree' : 'listbox'\" :aria-multiselectable=\"isMultiple\">",
      "<transition-group v-bind=\"field.motion || { css: false }\" :appear=\"!!field.motion\">",
      "<li data-menu-motion-row v-for=\"item in visibleItems\" :key=\"item.value\" :class=\"{'is-selected':isSelected(item)}\" :style=\"isTree ? {paddingInlineStart:(8 + item.depth * 16)+'px'} : null\" :role=\"isTree ? 'treeitem' : 'option'\" :aria-level=\"isTree ? item.depth + 1 : undefined\" :aria-selected=\"isSelected(item)\" :aria-expanded=\"isTree && item.has_children ? !collapsed[String(item.value)] : undefined\" tabindex=\"0\" @click=\"pick(item)\" @keydown.enter.self.prevent=\"pick(item)\" @keydown.space.self.prevent=\"pick(item)\" @keydown.self=\"branchKey($event,item)\">",
      "<button v-if=\"isTree && item.has_children\" type=\"button\" class=\"eva-resource-branch\" :aria-label=\"(collapsed[String(item.value)] ? '展开' : '折叠') + item.label\" :aria-expanded=\"!collapsed[String(item.value)]\" @click.stop=\"toggleBranch(item)\"><i :class=\"collapsed[String(item.value)] ? 'ri-arrow-right-s-line' : 'ri-arrow-down-s-line'\" aria-hidden=\"true\"></i></button>",
      "<i v-else-if=\"isTree\" class=\"eva-resource-leaf\" aria-hidden=\"true\"></i>",
      "<strong>{{item.label}}</strong>",
      "<span v-if=\"!allOption || item.value !== allOption.value\">{{item.meta || item.type || resource}}</span>",
      "</li>",
      "</transition-group>",
      "</ul>",
      "<div key=\"empty\" v-else class=\"eva-resource-empty\">没有匹配结果</div>",
      "</transition>",
      "</div>",
      "</transition>",
      "</div></teleport>",
      "</div>"
    ].join("")
  };
  window.EvaFields.resource_select = ResourceSelect;
  window.EvaFields.post_selector = ResourceSelect;
  window.EvaFields.post = ResourceSelect;
  window.EvaFields.term_selector = ResourceSelect;
  window.EvaFields.term = ResourceSelect;
  window.EvaFields.taxonomy = ResourceSelect;
  window.EvaFields.user_selector = ResourceSelect;
  window.EvaFields.user = ResourceSelect;
  window.EvaFields.nav_menu = ResourceSelect;
  window.EvaFields.menu = ResourceSelect;
  window.EvaFields.sidebar = ResourceSelect;
  window.EvaFields.sidebars = ResourceSelect;
})();
