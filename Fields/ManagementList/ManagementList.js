/**
 * 公共管理列表。业务脚本在 EvaManagementLists 注册提供方，字段通过 provider 选择。
 */
(function (window) {
  'use strict';

  window.EvaManagementLists = window.EvaManagementLists || {};
  window.EvaFields = window.EvaFields || {};

  function initialFilter(group) {
    return group.default ?? group.options[0]?.value ?? '';
  }

  // 本地数据源返回经过搜索的完整集合。空值排在有值的记录之后。
  function localPage(records, query) {
    const { filters, sort, order, pageSize } = query;
    const rows = select(records, filters);
    if (sort) rows.sort((a, b) => {
      const x = a[sort], y = b[sort];
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return (x === y ? 0 : x > y ? 1 : -1) * (order === 'asc' ? 1 : -1);
    });
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const page = Math.min(pages, query.page);
    const offset = (page - 1) * pageSize;
    return { items: rows.slice(offset, offset + pageSize), total: rows.length, pages, page };
  }

  // 同组取并集，组间取交集。计算选项数量时只排除正在查看的这一组。
  function select(rows, filters, except) {
    const criteria = Object.entries(filters).filter(([key, values]) => key !== except && values.length);
    return rows.filter(item => criteria.every(([key, values]) => {
      const field = item[key];
      return Array.isArray(field) ? field.some(value => values.includes(value)) : values.includes(field);
    }));
  }

  function counts(rows, filters, key) {
    const candidates = select(rows, filters, key);
    const totals = new Map();
    for (const item of candidates) {
      const values = Array.isArray(item[key]) ? item[key] : [item[key]];
      for (const value of values) totals.set(value, (totals.get(value) || 0) + 1);
    }
    return { total: candidates.length, values: totals };
  }

  // 面板只负责选择分类。工具栏与表头共用列表的筛选值，不维护另一份草稿。
  function changeGroup(filters, group, values) {
    const next = { ...filters };
    if (values.length) next[group.key] = values;
    else delete next[group.key];
    for (const key of group.resetFilters || []) delete next[key];
    return next;
  }

  const filterBar = {
    props: ['filters', 'groups', 'active', 'records', 'totals', 'search', 'placeholder', 'loading', 'saving'],
    emits: ['apply', 'expand', 'search', 'reload'],
    data() {
      return { menuOpen: false, needle: '', scrollable: false, atStart: true, atEnd: false };
    },
    computed: {
      category() {
        return this.groups.find(group => group.key === this.active);
      },
      selected() {
        return this.filters[this.active] || [];
      },
      count() {
        return Object.keys(this.filters).length;
      },
      searchable() {
        return this.category?.searchable || this.category?.options.length > 6;
      },
      choices() {
        const group = this.category;
        if (!group) return [];
        const totals = this.records ? counts(this.records, this.filters, group.key) : null;
        const remote = this.totals[group.key] || {};
        const keyword = this.needle.trim().toLowerCase();
        const options = group.options
          .filter(option => String(option.label).toLowerCase().includes(keyword))
          .map(option => ({
            ...option,
            count: totals ? totals.values.get(option.value) || 0 : remote[option.value]
          }));
        if (!keyword) options.unshift({
          all: true, label: group.all?.label || '不限',
          count: totals ? totals.total : remote[group.all?.value]
        });
        return options;
      }
    },
    watch: {
      active() {
        this.needle = '';
        this.scrollable = false;
        this.$nextTick(this.observeOptions);
      },
      needle() {
        this.$nextTick(() => {
          if (this.$refs.track) this.$refs.track.scrollLeft = 0;
          this.measure();
        });
      }
    },
    mounted() {
      this._observer = new ResizeObserver(this.measure);
      this.observeOptions();
      window.addEventListener('resize', this.position);
    },
    beforeUnmount() {
      this._observer.disconnect();
      window.removeEventListener('resize', this.position);
    },
    methods: {
      observeOptions() {
        this._observer.disconnect();
        for (const el of [this.$el, this.$refs.track, this.$refs.options]) {
          if (el) this._observer.observe(el);
        }
        this.measure();
      },
      measure() {
        if (!this.$el.offsetWidth) {
          this.$refs.picker?.close();
          return;
        }
        this.position();
        const { track, options } = this.$refs;
        if (!track || !options) return;
        // 以外层可用宽度判断，箭头出现后不再压缩下一次测量的基准。
        this.scrollable = options.scrollWidth > track.parentElement.clientWidth + 1;
        this.syncScroll();
      },
      syncScroll() {
        const track = this.$refs.track;
        if (!track) return;
        this.atStart = track.scrollLeft < 1;
        this.atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 1;
      },
      scroll(direction) {
        const track = this.$refs.track;
        track.scrollBy({ left: direction * Math.max(80, track.clientWidth * .72) });
      },
      open() {
        const picker = this.$refs.picker;
        if (picker.open || this.saving) return;
        picker.showModal();
        this.menuOpen = true;
        this.position();
        picker.querySelector('[aria-current=true]')?.focus({ preventScroll: true });
      },
      position() {
        const picker = this.$refs.picker;
        if (!picker?.open) return;
        const anchor = this.$refs.trigger.getBoundingClientRect();
        const top = anchor.bottom + 6;
        const above = anchor.top - picker.offsetHeight - 6;
        picker.style.left = Math.max(8, Math.min(anchor.left, window.innerWidth - picker.offsetWidth - 8)) + 'px';
        const limit = window.innerHeight - picker.offsetHeight - 8;
        picker.style.top = Math.max(8, top > limit && above >= 8 ? above : Math.min(top, limit)) + 'px';
      },
      navigate(event) {
        const buttons = [...this.$refs.picker.querySelectorAll('button')];
        const offset = event.key === 'ArrowDown' ? 1 : -1;
        const index = (buttons.indexOf(document.activeElement) + offset + buttons.length) % buttons.length;
        buttons[index]?.focus();
      },
      expand(key) {
        this.$refs.picker?.close();
        // 原生 close 事件异步派发，切换分类后立即按 Esc 也应能收起选项。
        this.menuOpen = false;
        this.$emit('expand', key);
        this.$nextTick(() => {
          const track = this.$refs.track;
          const button = track?.querySelector('[aria-pressed=true]') || track?.querySelector('button');
          if (button) {
            button.focus({ preventScroll: true });
            track.scrollLeft = button.offsetLeft - 5;
          } else this.$refs.trigger?.focus({ preventScroll: true });
        });
      },
      choose(option) {
        const group = this.category;
        if (!group || this.saving) return;
        const current = this.selected;
        let values = [];
        if (!option.all) {
          if (current.includes(option.value)) values = current.filter(value => value !== option.value);
          else values = group.single ? [option.value] : [...current, option.value];
        }
        // 全选等同不限。部分分组还可声明一组互补选项，如有反馈和暂无反馈。
        if (!group.single && values.length && (
          (group.options.length > 1 && group.options.every(item => values.includes(item.value))) ||
          (group.allWhen?.length && group.allWhen.every(value => values.includes(value)))
        )) values = [];
        this.$emit('apply', changeGroup(this.filters, group, values));
      }
    },
    template: `
      <div class="eva-list-filters" @keydown.esc="category && !menuOpen && expand(null)">
        <div class="eva-list-tools">
          <button v-if="groups.length" type="button" ref="trigger" class="eva-list-more" aria-haspopup="dialog"
            :aria-expanded="menuOpen" :class="{ 'is-used': category || menuOpen }" :disabled="saving" @click="open">
            <i :class="category?.icon || 'ri-equalizer-line'" aria-hidden="true"></i>
            <span>{{ category?.label || '筛选' }}</span><b v-if="!category && count">{{ count }}</b>
            <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
          </button>
          <button v-if="count && !category" type="button" class="eva-list-clear" aria-label="清空筛选" title="清空筛选"
            :disabled="saving" @click="$emit('apply', {}); $refs.trigger.focus()"><i class="ri-filter-off-line" aria-hidden="true"></i></button>

          <div v-if="category" :key="active" class="eva-list-strip" role="group" :aria-label="category.label">
            <label v-if="searchable" class="eva-management-list-search">
              <i class="ri-search-line" aria-hidden="true"></i>
              <input type="search" v-model="needle" :placeholder="'找' + category.label" :aria-label="'查找' + category.label">
            </label>
            <div class="eva-list-rail">
              <button v-if="scrollable" type="button" aria-label="上一组选项" :disabled="atStart" @click="scroll(-1)">
                <i class="ri-arrow-left-s-line" aria-hidden="true"></i>
              </button>
              <div class="eva-list-track" ref="track" @scroll.passive="syncScroll">
                <div class="eva-list-values" ref="options">
                  <button v-for="option in choices" :key="option.all ? 'all' : 'option-' + option.value"
                    type="button" :disabled="saving" :title="option.label" @click="choose(option)"
                    :aria-pressed="option.all ? !selected.length : selected.includes(option.value)">
                    <i v-if="!option.all && selected.includes(option.value)" class="ri-check-line" aria-hidden="true"></i>
                    <span>{{ option.label }}</span><small v-if="option.count != null">{{ option.count }}</small>
                  </button>
                  <span v-if="!choices.length">没有匹配选项</span>
                </div>
              </div>
              <button v-if="scrollable" type="button" aria-label="下一组选项" :disabled="atEnd" @click="scroll(1)">
                <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
              </button>
            </div>
            <button type="button" class="eva-list-fold" title="收起并保留筛选" @click="expand(null)">
              <i class="ri-check-line" aria-hidden="true"></i>收起
            </button>
          </div>
          <div class="eva-list-search-tools">
            <label v-if="placeholder" class="eva-management-list-search">
              <i class="ri-search-line" aria-hidden="true"></i>
              <input ref="search" type="search" :aria-label="placeholder" :placeholder="placeholder" :value="search"
                maxlength="100" autocomplete="off" :disabled="saving" @keydown.enter.prevent="$emit('reload')"
                @input="$emit('search', $event)" @compositionend="$emit('search', $event)">
            </label>
            <button ref="refresh" type="button" class="eva-list-reload" title="刷新列表" aria-label="刷新列表" :disabled="loading || saving" @click="$emit('reload')">
              <i class="ri-refresh-line" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        <dialog ref="picker" class="eva-list-picker" aria-label="筛选分类" @click.self="$refs.picker.close()" @close="menuOpen = $event.target.open"
          @keydown.down.prevent="navigate" @keydown.up.prevent="navigate">
          <div>
            <button v-for="group in groups" :key="group.key" type="button" :aria-current="active === group.key ? 'true' : undefined"
              @click="expand(group.key)" :title="group.label">
              <i :class="group.icon || 'ri-filter-3-line'" aria-hidden="true"></i>
              <span>{{ group.label }}</span>
              <b v-if="filters[group.key]?.length">{{ filters[group.key].length }}</b>
              <i v-else-if="active === group.key" class="ri-check-line" aria-hidden="true"></i>
            </button>
          </div>
        </dialog>
      </div>`
  };

  window.EvaFields.management_list = {
    components: { EvaFilterBar: filterBar },
    props: ['field', 'modelValue'],
    inject: { evaFormContext: { default: null } },

    data() {
      const provider = window.EvaManagementLists[this.field.provider];
      const config = typeof provider === 'function' ? provider(this.field, this.evaFormContext?.model) : null;
      const filters = Object.fromEntries((config?.filters || []).map(group => [group.key, initialFilter(group)]));
      return {
        config,
        filters,
        search: '',
        sort: config?.sort?.key || '',
        order: config?.sort?.order || 'desc',
        page: 1,
        pages: 1,
        total: 0,
        counts: {},
        meta: {},
        records: null,
        groups: [],
        activeFilter: null,
        resultKey: '',
        items: [],
        checkedIds: [],
        batchValue: '',
        detailItem: null,
        loading: false,
        saving: false,
        loadError: '',
        detailError: '',
        notice: null
      };
    },

    computed: {
      // 既有服务端接口继续收发单值。仅在展示时转为数组，保留各组默认值。
      filterGroups() {
        if (this.records) return this.groups;
        return (this.config.filters || []).map(group => {
          const value = initialFilter(group);
          return {
            ...group, single: true,
            all: group.options.find(option => option.value === value),
            options: group.options.filter(option => option.value !== value)
          };
        });
      },
      selection() {
        if (this.records) return this.filters;
        const selected = {};
        for (const group of this.config.filters || []) {
          const value = this.filters[group.key];
          if (value !== initialFilter(group)) selected[group.key] = [value];
        }
        return selected;
      },
      pageSize() {
        return this.config.pageSize || 12;
      },
      query() {
        return { filters: { ...this.filters }, search: this.search.trim(), sort: this.sort, order: this.order, page: this.page, pageSize: this.pageSize };
      },
      columns() {
        const definitions = typeof this.config.columns === 'function' ? this.config.columns(this.filters) : this.config.columns;
        return definitions.map(column => ({
          ...column,
          label: typeof column.label === 'function' ? column.label(this.filters) : column.label
        }));
      },
      // 没有独立列的分组可指定归属列。列被设置隐藏时，筛选仍能从首列访问。
      headers() {
        const columns = this.columns;
        const keys = new Set(columns.map(column => column.key));
        const groups = this.filterGroups.map(group => {
          const column = group.column ?? group.key;
          const values = this.selection[group.key] || [];
          const labels = values.map(value => group.options.find(item => item.value === value)?.label ?? value);
          return {
            key: group.key, label: group.label, column: keys.has(column) ? column : columns[0]?.key,
            text: labels.length > 1 ? labels[0] + ' +' + (labels.length - 1) : labels[0],
            description: group.label + ' · ' + labels.join('、'), selected: values.length > 0
          };
        });
        return columns.map(column => {
          const assigned = groups.filter(group => group.column === column.key);
          const selected = assigned.filter(group => group.selected && group.key !== this.activeFilter);
          return {
            ...column,
            active: assigned.some(group => group.key === this.activeFilter),
            primary: assigned[0], chip: selected[0], extra: selected.slice(1)
          };
        });
      },
      rows() {
        return this.items.map(item => ({
          item,
          label: this.config.rowLabel?.(item) || item.title || String(item.id),
          actionLabel: this.config.rowActionLabel?.(item) || '查看',
          cells: this.columns.map(column => ({
            column,
            value: column.value ? column.value(item, this.filters) : item[column.key]
          }))
        }));
      },
      tableLabel() {
        const label = this.config.tableLabel;
        return typeof label === 'function' ? label(this.filters) : (label || '管理列表');
      },
      itemName() {
        return this.config.itemName || '记录';
      },
      canBatch() {
        return Boolean(this.config.batchActions && this.config.applyBatch);
      },
      hasDetails() {
        return Boolean(this.config.details);
      },
      columnCount() {
        return this.columns.length + Number(this.canBatch) + Number(this.hasDetails);
      },
      detail() {
        return this.detailItem ? this.config.details(this.detailItem) : null;
      },
      selectedItems() {
        return this.items.filter(item => this.checkedIds.includes(item.id));
      },
      allChecked() {
        return this.items.length > 0 && this.selectedItems.length === this.items.length;
      },
      partlyChecked() {
        return this.selectedItems.length > 0 && !this.allChecked;
      },
      batchOptions() {
        const actions = this.canBatch ? this.config.batchActions(this.selectedItems) : [];
        return [{ value: '', label: '批量操作' }, ...actions];
      },
      selectedBatchAction() {
        return this.batchOptions.find(action => action.value && action.value === this.batchValue && !action.disabled);
      },
      wideBatch() {
        return this.batchOptions.some(action => action.label.length > 5);
      },
      visiblePages() {
        const start = Math.max(1, Math.min(this.page - 1, this.pages - 2));
        const length = Math.min(3, this.pages - start + 1);
        return Array.from({ length }, (_, index) => start + index);
      },
      pageSummary() {
        if (!this.items.length) return '共 ' + this.total + ' 条';
        const start = (this.page - 1) * this.pageSize + 1;
        return '第 ' + start + '–' + (start + this.items.length - 1) + ' 条，共 ' + this.total + ' 条';
      },
      emptyMessage() {
        return this.config.emptyMessage?.(this.query) || '暂无符合条件的记录。';
      }
    },

    mounted() {
      if (this.config) this.load();
    },

    beforeUnmount() {
      clearTimeout(this._searchTimer);
      this._listRequest?.abort();
      this._actionRequest?.abort();
      this._listRequest = null;
      this._actionRequest = null;
      this._drawerTrigger = null;
    },

    methods: {
      resetSelection() {
        this.checkedIds = [];
        this.batchValue = '';
      },

      removeGroup(key) {
        const group = this.filterGroups.find(item => item.key === key);
        if (!group || this.saving) return;
        this.applyFilters(changeGroup(this.selection, group, []));
        this.$refs.bar.$refs.trigger?.focus({ preventScroll: true });
      },

      applyFilters(next) {
        if (this.saving) return;
        if (this.records) {
          this.filters = next;
        } else {
          for (const group of this.config.filters || []) {
            const value = next[group.key]?.[0] ?? initialFilter(group);
            if (group.resetSearch && value !== this.filters[group.key]) this.search = '';
            this.filters[group.key] = value;
          }
        }
        this.changePage(1);
      },

      reload() {
        if (this.saving) return;
        this.config.invalidate?.();
        this.load();
      },

      clearAll() {
        this.search = '';
        this.applyFilters({});
      },

      changePage(page) {
        if (this.saving) return;
        this.page = page;
        this.notice = null;
        this.load();
      },

      changeSort(key) {
        if (this.saving) return;
        this.order = this.sort === key && this.order === 'desc' ? 'asc' : 'desc';
        this.sort = key;
        this.changePage(1);
      },

      sortState(column) {
        if (!column.sortable) return undefined;
        if (this.sort !== column.key) return 'none';
        return this.order === 'desc' ? 'descending' : 'ascending';
      },

      queueSearch(event) {
        if (event.isComposing || this.saving) return;
        this.search = event.target.value;
        this.page = 1;
        this.notice = null;
        this.resetSelection();
        this._listRequest?.abort();
        this._listRequest = null;
        this.loading = true;
        clearTimeout(this._searchTimer);
        this._searchTimer = setTimeout(() => this.load(), 240);
      },

      async load() {
        clearTimeout(this._searchTimer);
        this._listRequest?.abort();
        this.resetSelection();
        const request = new AbortController();
        this._listRequest = request;
        this.loading = true;
        this.loadError = '';
        try {
          const query = this.query;
          const data = await this.config.load(query, request.signal);
          if (this._listRequest !== request) return;
          this.records = data.records || null;
          this.groups = data.groups || [];
          const result = this.records ? localPage(this.records, query) : data;
          this.resultKey = JSON.stringify(query);
          this.items = result.items;
          this.page = result.page ?? this.page;
          this.pages = result.pages ?? 1;
          this.total = result.total ?? result.items.length;
          this.counts = data.counts || {};
          this.meta = data.meta || {};
        } catch (error) {
          if (this._listRequest === request) {
            this.items = [];
            this.total = 0;
            this.pages = 1;
            this.meta = {};
            this.loadError = error.message || '读取列表失败，请重试。';
          }
        } finally {
          if (this._listRequest === request) {
            this._listRequest = null;
            this.loading = false;
          }
        }
      },

      toggleSelection(id, checked) {
        this.checkedIds = checked ? [...this.checkedIds, id] : this.checkedIds.filter(value => value !== id);
        if (!this.selectedBatchAction) this.batchValue = '';
      },

      selectPage(checked) {
        this.checkedIds = checked ? this.items.map(item => item.id) : [];
        if (!this.selectedBatchAction) this.batchValue = '';
      },

      openDetail(item, event) {
        this.detailItem = item;
        this.detailError = '';
        this._drawerTrigger = event.currentTarget;
        this.$nextTick(() => {
          const dialog = this.$refs.detailPanel;
          if (dialog && !dialog.open) dialog.showModal();
        });
      },

      closeDetail() {
        this.$refs.detailPanel?.close();
      },

      afterDetailClose() {
        if (this.$refs.detailPanel?.open) return;
        const trigger = this._drawerTrigger;
        this.detailItem = null;
        this.detailError = '';
        this._drawerTrigger = null;
        this.$nextTick(() => {
          const target = trigger?.isConnected ? trigger : (this.$refs.bar?.$refs.search || this.$refs.bar?.$refs.refresh);
          target?.focus({ preventScroll: true });
        });
      },

      applyBatch() {
        const action = this.selectedBatchAction;
        if (!action) return;
        const items = this.selectedItems;
        this.save(signal => this.config.applyBatch(action, items, signal));
      },

      applyDetail(action) {
        const item = this.detailItem;
        if (item && this.config.applyDetail) {
          this.save(signal => this.config.applyDetail(action, item, signal));
        }
      },

      async save(send) {
        if (this.saving || this.loading) return;
        const request = new AbortController();
        this._actionRequest = request;
        this.saving = true;
        this.notice = null;
        this.detailError = '';
        let refresh = false;
        try {
          const result = await send(request.signal);
          if (this._actionRequest !== request) return;
          if (result?.message) this.notice = { message: result.message, error: Boolean(result.error) };
          refresh = true;
        } catch (error) {
          if (this._actionRequest !== request) return;
          const message = error.message || '操作未完成，请重试。';
          refresh = error.response?.status === 409;
          if (refresh || !this.$refs.detailPanel?.open) {
            this.notice = { message, error: true };
          } else {
            this.detailError = message;
          }
        }
        if (refresh) await this.load();
        if (this._actionRequest !== request) return;
        this._actionRequest = null;
        this.saving = false;
        if (refresh) this.closeDetail();
      }
    },

    template: `
      <section class="eva-management-list" :aria-busy="loading || saving">
        <p v-if="!config" class="eva-management-list-notice is-error" role="alert">未配置列表数据源。</p>
        <template v-else>
          <eva-filter-bar ref="bar" :active="activeFilter" :groups="filterGroups" :filters="selection" :records="records" :totals="counts"
            @expand="activeFilter = $event" :placeholder="config.search" :search="search" :loading="loading" :saving="saving"
            @search="queueSearch" @apply="applyFilters" @reload="reload"></eva-filter-bar>
          <slot name="header" :meta="meta" :busy="loading || saving" :save="save"></slot>
          <div v-if="canBatch && selectedItems.length" class="eva-management-list-batch">
            <span v-if="selectedItems.length" class="eva-management-list-checked" role="status">已选 {{ selectedItems.length }} 项</span>
            <eva-select class="eva-management-list-batch-select" :class="{ 'is-wide': wideBatch }" panel-class="eva-management-list-batch-options" role="group" aria-label="批量操作" v-model="batchValue" placeholder="批量操作" :options="batchOptions" :searchable="false" :disabled="!selectedItems.length || saving || loading"></eva-select>
            <button type="button" class="eva-btn eva-management-list-apply" :class="{ 'eva-btn-ghost': !selectedBatchAction }" :disabled="!selectedBatchAction || saving || loading" @click="applyBatch">应用</button>
          </div>
          <p v-if="notice" class="eva-management-list-notice" :class="{ 'is-error': notice.error }" :role="notice.error ? 'alert' : 'status'">{{ notice.message }}</p>
          <table class="eva-management-list-table" :aria-label="tableLabel">
            <colgroup>
              <col v-if="canBatch" class="eva-management-list-col-check">
              <col v-for="column in columns" :key="column.key" :style="{ width: column.width }">
              <col v-if="hasDetails" class="eva-management-list-col-action">
            </colgroup>
            <thead>
              <tr>
                <th v-if="canBatch" scope="col" class="eva-management-list-check-cell">
                  <label class="eva-management-list-check"><input type="checkbox" :aria-label="'选择本页所有' + itemName" :checked="allChecked" :indeterminate.prop="partlyChecked" :disabled="!items.length || loading || saving" @change="selectPage($event.target.checked)"></label>
                </th>
                <th v-for="column in headers" :key="column.key" :data-col="column.key" scope="col"
                  :class="{ 'is-sortable': column.sortable, 'is-filtering': column.active }" :aria-sort="sortState(column)">
                  <div class="eva-list-heading">
                    <button v-if="column.sortable" type="button" class="eva-management-list-sort" :disabled="saving" @click="changeSort(column.key)">
                      {{ column.label }}<i v-if="sort === column.key" :class="order === 'desc' ? 'ri-arrow-down-line' : 'ri-arrow-up-line'" aria-hidden="true"></i>
                    </button>
                    <span v-else>{{ column.label }}</span>
                    <div v-if="column.chip" class="eva-list-applied">
                      <button type="button" :title="column.chip.description" :aria-label="column.chip.description" :disabled="saving"
                        @click="$refs.bar.expand(column.chip.key)">
                        <span>{{ column.chip.text }}</span><i class="ri-filter-3-fill" aria-hidden="true"></i>
                      </button>
                      <button type="button" :aria-label="'移除' + column.chip.label" :disabled="saving" @click="removeGroup(column.chip.key)">
                        <i class="ri-close-line" aria-hidden="true"></i>
                      </button>
                    </div>
                    <button v-if="column.extra.length" type="button" class="eva-list-extra" :disabled="saving"
                      :title="column.extra.map(item => item.description).join('，')" :aria-label="'还有 ' + column.extra.length + ' 组条件'"
                      @click="$refs.bar.open()">+{{ column.extra.length }}</button>
                    <button v-if="column.primary && !column.chip && !column.active" type="button" class="eva-list-head-filter"
                      :disabled="saving" :aria-label="'按' + column.primary.label + '筛选'" :title="'按' + column.primary.label + '筛选'"
                      @click="$refs.bar.expand(column.primary.key)"><i class="ri-filter-3-line" aria-hidden="true"></i></button>
                  </div>
                </th>
                <th v-if="hasDetails" scope="col" class="eva-management-list-end">操作</th>
              </tr>
            </thead>
            <tbody :key="resultKey">
              <tr v-if="loading && !items.length" class="eva-management-list-placeholder"><td :colspan="columnCount"><p role="status">正在读取…</p></td></tr>
              <tr v-else-if="loadError" class="eva-management-list-placeholder"><td :colspan="columnCount"><p role="alert">{{ loadError }}</p><button type="button" @click="load">重试</button></td></tr>
              <tr v-else-if="!items.length" class="eva-management-list-placeholder"><td :colspan="columnCount">
                {{ emptyMessage }}
                <button v-if="query.search || Object.keys(selection).length" type="button" @click="clearAll">查看全部</button>
              </td></tr>
              <template v-else>
                <tr v-for="row in rows" :key="row.item.id" :class="{ 'is-checked': checkedIds.includes(row.item.id) }">
                  <td v-if="canBatch" class="eva-management-list-check-cell"><label class="eva-management-list-check"><input type="checkbox" :aria-label="'选择 ' + row.label" :checked="checkedIds.includes(row.item.id)" :disabled="saving || loading" @change="toggleSelection(row.item.id, $event.target.checked)"></label></td>
                  <td v-for="cell in row.cells" :key="cell.column.key" class="eva-management-list-cell" :data-col="cell.column.key" :class="'is-' + (cell.column.type || 'text')" :data-label="cell.column.label">
                    <slot :name="'cell-' + cell.column.key" :item="row.item" :value="cell.value" :open="openDetail">
                      <template v-if="cell.column.type === 'title'"><strong>{{ cell.value?.text }}</strong><small v-if="cell.value?.note">{{ cell.value.note }}</small></template>
                      <span v-else-if="cell.column.type === 'status'" class="eva-management-list-status" :class="'is-' + (cell.value?.tone || 'neutral')">{{ cell.value?.text }}</span>
                      <time v-else-if="cell.column.type === 'time'" :datetime="cell.value?.dateTime">{{ cell.value?.text }}</time>
                      <span v-else>{{ cell.value }}</span>
                    </slot>
                  </td>
                  <td v-if="hasDetails" class="eva-management-list-end">
                    <slot name="row-actions" :item="row.item" :busy="loading || saving" :save="save"></slot>
                    <button type="button" class="eva-management-list-open" :aria-label="row.actionLabel + ' ' + row.label" :disabled="saving || loading" @click="openDetail(row.item, $event)">{{ row.actionLabel }}<i class="ri-arrow-right-s-line" aria-hidden="true"></i></button>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
          <footer class="eva-management-list-pagebar">
            <span>{{ pageSummary }}</span>
            <nav v-if="pages > 1" class="eva-management-list-pagination" :aria-label="itemName + '分页'">
              <button type="button" aria-label="上一页" :disabled="page <= 1 || saving || loading" @click="changePage(page - 1)"><i class="ri-arrow-left-s-line" aria-hidden="true"></i></button>
              <button v-for="number in visiblePages" :key="number" type="button" :aria-label="'第 ' + number + ' 页'" :aria-current="number === page ? 'page' : undefined" :disabled="saving || loading" @click="number !== page && changePage(number)">{{ number }}</button>
              <button type="button" aria-label="下一页" :disabled="page >= pages || saving || loading" @click="changePage(page + 1)"><i class="ri-arrow-right-s-line" aria-hidden="true"></i></button>
            </nav>
          </footer>
          <dialog v-if="hasDetails" ref="detailPanel" class="eva-management-list-drawer" :aria-label="detail?.heading || '详情'" @click.self="closeDetail" @close="afterDetailClose">
            <template v-if="detail">
              <header class="eva-management-list-drawer-head"><h2>{{ detail.heading || '详情' }}</h2><button type="button" aria-label="关闭详情" @click="closeDetail"><i class="ri-close-line" aria-hidden="true"></i></button></header>
              <div class="eva-management-list-detail">
                <div class="eva-management-list-detail-heading"><strong>{{ detail.title }}</strong><span v-if="detail.status" class="eva-management-list-status" :class="'is-' + (detail.status.tone || 'neutral')">{{ detail.status.text }}</span></div>
                <a v-if="detail.link?.url" class="eva-management-list-detail-link" :href="detail.link.url" target="_blank" rel="noopener noreferrer">{{ detail.link.label }} <i class="ri-external-link-line" aria-hidden="true"></i></a>
                <p v-else-if="detail.link?.fallback" class="eva-management-list-muted">{{ detail.link.fallback }}</p>
                <slot name="detail" :item="detailItem" :meta="meta"></slot>
                <dl v-if="detail.fields?.length" class="eva-management-list-meta">
                  <div v-for="field in detail.fields" :key="field.label"><dt>{{ field.label }}</dt><dd><a v-if="field.url" :href="field.url">{{ field.text }}</a><template v-else>{{ field.text }}</template></dd></div>
                </dl>
                <template v-if="detail.description"><h3>{{ detail.description.label }}</h3><p class="eva-management-list-message">{{ detail.description.text }}</p></template>
                <p v-if="detailError" class="eva-management-list-detail-error" role="alert">{{ detailError }}</p>
              </div>
              <footer v-if="detail.actions?.length && config.applyDetail" class="eva-management-list-actions" :aria-busy="saving">
                <button v-for="action in detail.actions" :key="action.value" type="button" :class="{ 'eva-management-list-primary': action.primary }" :disabled="saving || action.disabled" @click="applyDetail(action)">{{ action.label }}</button>
              </footer>
            </template>
          </dialog>
        </template>
      </section>`
  };
})(window);
