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

  window.EvaFields.management_list = {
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

      changeFilter(group, value) {
        if (this.filters[group.key] === value || this.saving) return;
        this.filters[group.key] = value;
        for (const key of group.resetFilters || []) {
          const other = this.config.filters.find(entry => entry.key === key);
          if (other) this.filters[key] = initialFilter(other);
        }
        if (group.resetSearch) this.search = '';
        this.changePage(1);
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
          const data = await this.config.load(this.query, request.signal);
          if (this._listRequest !== request) return;
          this.items = data.items;
          this.page = data.page ?? this.page;
          this.pages = data.pages ?? 1;
          this.total = data.total ?? data.items.length;
          this.counts = data.counts || {};
        } catch (error) {
          if (this._listRequest === request) {
            this.items = [];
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
          const target = trigger?.isConnected ? trigger : (this.$refs.search || this.$refs.refresh);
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
          <div class="eva-management-list-toolbar">
            <div class="eva-management-list-filter-groups">
              <nav v-for="group in config.filters" :key="group.key" class="eva-management-list-filters" :aria-label="group.label">
                <button v-for="option in group.options" :key="option.value" type="button" :aria-pressed="filters[group.key] === option.value" :disabled="saving" @click="changeFilter(group, option.value)">
                  <span>{{ option.label }}</span><sup v-if="counts[group.key]?.[option.value] !== undefined">{{ counts[group.key][option.value] }}</sup>
                </button>
              </nav>
            </div>
            <div class="eva-management-list-tools">
              <form class="eva-management-list-search-tools" :role="config.search ? 'search' : undefined" @submit.prevent="load">
                <label v-if="config.search" class="eva-management-list-search">
                  <i class="ri-search-line" aria-hidden="true"></i>
                  <input ref="search" v-model="search" type="search" :aria-label="config.search" :placeholder="config.search" maxlength="100" autocomplete="off" :disabled="saving" @input="queueSearch">
                </label>
                <button ref="refresh" type="button" class="eva-management-list-refresh" :aria-label="'刷新' + itemName" :title="'刷新' + itemName" :disabled="loading || saving" @click="load"><i class="ri-refresh-line" aria-hidden="true"></i></button>
              </form>
              <div v-if="canBatch" class="eva-management-list-batch">
                <span v-if="selectedItems.length" class="eva-management-list-checked" role="status">已选 {{ selectedItems.length }} 项</span>
                <eva-select class="eva-management-list-batch-select" :class="{ 'is-wide': wideBatch }" panel-class="eva-management-list-batch-options" role="group" aria-label="批量操作" v-model="batchValue" placeholder="批量操作" :options="batchOptions" :searchable="false" :disabled="!selectedItems.length || saving || loading"></eva-select>
                <button type="button" class="eva-btn eva-management-list-apply" :class="{ 'eva-btn-ghost': !selectedBatchAction }" :disabled="!selectedBatchAction || saving || loading" @click="applyBatch">应用</button>
              </div>
            </div>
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
                <th v-for="column in columns" :key="column.key" scope="col" :class="{ 'is-sortable': column.sortable }" :aria-sort="sortState(column)">
                  <button v-if="column.sortable" type="button" class="eva-management-list-sort" :disabled="saving" @click="changeSort(column.key)">
                    {{ column.label }}<i v-if="sort === column.key" :class="order === 'desc' ? 'ri-arrow-down-line' : 'ri-arrow-up-line'" aria-hidden="true"></i>
                  </button>
                  <template v-else>{{ column.label }}</template>
                </th>
                <th v-if="hasDetails" scope="col" class="eva-management-list-end">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="loading" class="eva-management-list-placeholder"><td :colspan="columnCount"><p role="status">正在读取…</p></td></tr>
              <tr v-else-if="loadError" class="eva-management-list-placeholder"><td :colspan="columnCount"><p role="alert">{{ loadError }}</p><button type="button" @click="load">重试</button></td></tr>
              <tr v-else-if="!items.length" class="eva-management-list-placeholder"><td :colspan="columnCount">{{ emptyMessage }}</td></tr>
              <template v-else>
                <tr v-for="row in rows" :key="row.item.id" :class="{ 'is-checked': checkedIds.includes(row.item.id) }">
                  <td v-if="canBatch" class="eva-management-list-check-cell"><label class="eva-management-list-check"><input type="checkbox" :aria-label="'选择 ' + row.label" :checked="checkedIds.includes(row.item.id)" :disabled="saving" @change="toggleSelection(row.item.id, $event.target.checked)"></label></td>
                  <td v-for="cell in row.cells" :key="cell.column.key" class="eva-management-list-cell" :class="'is-' + (cell.column.type || 'text')" :data-label="cell.column.label">
                    <template v-if="cell.column.type === 'title'"><strong>{{ cell.value?.text }}</strong><small v-if="cell.value?.note">{{ cell.value.note }}</small></template>
                    <span v-else-if="cell.column.type === 'status'" class="eva-management-list-status" :class="'is-' + (cell.value?.tone || 'neutral')">{{ cell.value?.text }}</span>
                    <time v-else-if="cell.column.type === 'time'" :datetime="cell.value?.dateTime">{{ cell.value?.text }}</time>
                    <span v-else>{{ cell.value }}</span>
                  </td>
                  <td v-if="hasDetails" class="eva-management-list-end"><button type="button" class="eva-management-list-open" :aria-label="row.actionLabel + ' ' + row.label" :disabled="saving" @click="openDetail(row.item, $event)">{{ row.actionLabel }}<i class="ri-arrow-right-s-line" aria-hidden="true"></i></button></td>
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
