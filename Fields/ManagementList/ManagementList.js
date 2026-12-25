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

  // 面板中的改动只替换选中数组，确认时再一次性更新管理列表。
  function withValues(filters, key, values) {
    const next = { ...filters };
    if (values.length) next[key] = values;
    else delete next[key];
    return next;
  }

  const filterBar = {
    props: ['filters', 'groups', 'records', 'totals', 'search', 'placeholder', 'itemName', 'loading', 'saving'],
    emits: ['apply', 'search', 'reload'],
    data() {
      return { width: 0, draft: null, active: null, needle: '' };
    },
    computed: {
      primary() {
        return this.groups[0];
      },
      showQuick() {
        return this.width >= 950 && this.primary && this.primary.options.length <= 5;
      },
      quick() {
        const group = this.primary;
        const totals = this.records ? counts(this.records, this.filters, group.key) : null;
        const remote = this.totals[group.key] || {};
        return [
          { all: true, label: group.all?.label || '全部', count: totals ? totals.total : remote[group.all?.value] },
          ...group.options.map(option => ({
            ...option, count: totals ? totals.values.get(option.value) || 0 : remote[option.value]
          }))
        ];
      },
      count() {
        return Object.keys(this.filters).length;
      },
      chips() {
        const chips = [];
        for (const group of this.groups) {
          const values = this.filters[group.key];
          if (!values || (group === this.primary && values.length === 1 && this.showQuick)) continue;
          const labels = values.map(value => group.options.find(option => option.value === value)?.label || value);
          chips.push({ ...group, text: labels.join('、') });
        }
        return chips;
      },
      limit() {
        return this.width < 570 ? 1 : this.width < 1050 ? 2 : 3;
      },
      category() {
        return this.groups.find(group => group.key === this.active);
      },
      choices() {
        const totals = this.records ? counts(this.records, this.draft, this.active) : null;
        const keyword = this.needle.trim().toLowerCase();
        return this.category.options.filter(option => String(option.label).toLowerCase().includes(keyword))
          .map(option => ({ ...option, count: totals ? totals.values.get(option.value) || 0 : this.totals[this.active]?.[option.value] }));
      },
      matches() {
        return this.records ? select(this.records, this.draft).length : null;
      }
    },
    mounted() {
      this._observer = new ResizeObserver(([entry]) => {
        this.width = entry.contentRect.width;
        if (!this.width) this.close();
        else this.position();
      });
      this._observer.observe(this.$el);
      window.addEventListener('resize', this.position);
    },
    beforeUnmount() {
      this._observer.disconnect();
      window.removeEventListener('resize', this.position);
    },
    methods: {
      changeGroup(filters, group, values) {
        const next = withValues(filters, group.key, values);
        for (const key of group.resetFilters || []) delete next[key];
        return next;
      },
      choose(item) {
        this.$emit('apply', this.changeGroup(this.filters, this.primary, item.all ? [] : [item.value]));
      },
      remove(group) {
        this.commit(this.changeGroup(this.filters, group, []));
      },
      commit(next) {
        this.$emit('apply', next);
        this.$refs.trigger.focus({ preventScroll: true });
      },
      switchGroup(key) {
        this.active = key;
        this.needle = '';
      },
      async open(key) {
        this.draft = { ...this.filters };
        this.switchGroup(key ?? this.chips[0]?.key ?? this.primary.key);
        await this.$nextTick();
        this.$refs.picker.showModal();
        this.position();
        this.$refs.picker.querySelector('nav [aria-pressed=true]')?.focus({ preventScroll: true });
      },
      position() {
        const picker = this.$refs.picker;
        if (!picker?.open) return;
        const anchor = this.$refs.trigger.getBoundingClientRect();
        picker.style.left = Math.max(8, Math.min(anchor.right, window.innerWidth - 8) - picker.offsetWidth) + 'px';
        picker.style.top = Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - picker.offsetHeight - 8)) + 'px';
      },
      close() {
        this.$refs.picker?.close();
        this.draft = null;
      },
      toggle(value) {
        const current = this.draft[this.active] || [];
        const values = current.includes(value) ? current.filter(entry => entry !== value)
          : this.category.single ? [value] : [...current, value];
        this.draft = this.changeGroup(this.draft, this.category, values);
      },
      apply() {
        const next = this.draft;
        this.close();
        this.commit(next);
      }
    },
    template: `
      <div class="eva-list-filters">
        <div class="eva-list-tools">
          <div v-if="showQuick" class="eva-list-quick" role="group" :aria-label="primary.label">
            <button v-for="item in quick" :key="item.all ? 'all' : 'value-' + item.value" type="button" :disabled="saving" @click="choose(item)"
              :aria-pressed="item.all ? !filters[primary.key] : !!filters[primary.key]?.includes(item.value)">
              {{ item.label }}<b v-if="item.count != null">{{ item.count }}</b>
            </button>
          </div>
          <label v-if="placeholder" class="eva-management-list-search">
            <i class="ri-search-line" aria-hidden="true"></i>
            <input ref="search" type="search" :aria-label="placeholder" :placeholder="placeholder" :value="search"
              maxlength="100" autocomplete="off" :disabled="saving" @keydown.enter.prevent="$emit('reload')"
              @input="$emit('search', $event)" @compositionend="$emit('search', $event)">
          </label>
          <button v-if="groups.length" type="button" ref="trigger" class="eva-list-more" aria-haspopup="dialog" :aria-expanded="!!draft"
            :class="{ 'is-used': count || draft }" :disabled="saving" @click="open()">
            <i class="ri-equalizer-line" aria-hidden="true"></i>筛选<b v-if="count">{{ count }}</b>
            <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
          </button>
          <button ref="refresh" class="eva-list-reload" type="button" title="刷新列表" aria-label="刷新列表" :disabled="loading || saving" @click="$emit('reload')">
            <i class="ri-refresh-line" aria-hidden="true"></i>
          </button>
        </div>
        <div v-if="chips.length" class="eva-list-chosen" :inert="saving">
          <span v-for="chip in chips.slice(0, limit)" :key="chip.key" class="eva-list-chip">
            <button type="button" :title="chip.label + ' ' + chip.text" @click="open(chip.key)">
              <span>{{ chip.label }}</span><strong>{{ chip.text }}</strong>
            </button>
            <button type="button" :aria-label="'移除' + chip.label" @click="remove(chip)"><i class="ri-close-line" aria-hidden="true"></i></button>
          </span>
          <button type="button" v-if="chips.length > limit" class="eva-list-extra"
            :aria-label="'还有 ' + (chips.length - limit) + ' 组筛选'" @click="open(chips[limit].key)">+{{ chips.length - limit }}</button>
          <button type="button" @click="commit({})">清空筛选</button>
        </div>
        <dialog ref="picker" class="eva-list-picker" :aria-label="'筛选' + itemName" @click.self="close" @cancel.prevent="close">
          <div v-if="draft && category" class="eva-list-picker-inner">
            <header>
              <strong><i class="ri-equalizer-line" aria-hidden="true"></i>筛选{{ itemName }}</strong>
              <button type="button" aria-label="关闭筛选" @click="close"><i class="ri-close-line" aria-hidden="true"></i></button>
            </header>
            <div class="eva-list-pick-body">
              <nav aria-label="筛选分类">
                <button v-for="group in groups" :key="group.key" type="button" :aria-pressed="active === group.key"
                  @click="switchGroup(group.key)">
                  {{ group.label }}<b v-if="draft[group.key]">{{ draft[group.key].length }}</b>
                  <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
                </button>
              </nav>
              <div class="eva-list-choices" :key="active">
                <label v-if="category.searchable || category.options.length > 6" class="eva-management-list-search">
                  <i class="ri-search-line" aria-hidden="true"></i>
                  <input v-model="needle" type="search" :placeholder="'查找' + category.label" :aria-label="'查找' + category.label">
                </label>
                <div class="eva-list-options" role="group" :aria-label="category.label">
                  <button v-for="option in choices" :key="option.value" type="button" :title="option.label"
                    :aria-pressed="!!draft[active]?.includes(option.value)" @click="toggle(option.value)">
                    <i class="ri-check-line" aria-hidden="true"></i><span>{{ option.label }}</span><small v-if="option.count != null">{{ option.count }}</small>
                  </button>
                  <p v-if="!choices.length">没有匹配选项</p>
                </div>
              </div>
            </div>
            <footer>
              <button type="button" @click="draft = {}; needle = ''">重置</button>
              <button type="button" @click="close">取消</button>
              <button type="button" class="eva-list-apply" aria-live="polite" @click="apply">{{ matches === null ? '应用筛选' : '查看 ' + matches + ' 条结果' }}</button>
            </footer>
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
      // 既有服务端接口继续收发单值。仅在筛选面板内转为数组，保留各组默认值。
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
          <eva-filter-bar ref="bar" :groups="filterGroups" :filters="selection" :records="records" :totals="counts"
            :item-name="itemName" :placeholder="config.search" :search="search" :loading="loading" :saving="saving"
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
                <th v-for="column in columns" :key="column.key" :data-col="column.key" scope="col" :class="{ 'is-sortable': column.sortable }" :aria-sort="sortState(column)">
                  <button v-if="column.sortable" type="button" class="eva-management-list-sort" :disabled="saving" @click="changeSort(column.key)">
                    {{ column.label }}<i v-if="sort === column.key" :class="order === 'desc' ? 'ri-arrow-down-line' : 'ri-arrow-up-line'" aria-hidden="true"></i>
                  </button>
                  <template v-else>{{ column.label }}</template>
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
