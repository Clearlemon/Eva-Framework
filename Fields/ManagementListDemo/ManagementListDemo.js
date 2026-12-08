/* 授权站点示例，展示业务如何定义公共列表的列、筛选项与操作。 */
(function (window) {
  'use strict';

  const samples = [
    { id: 'L-028', domain: 'coast.example', theme: 'Lentasy', owner: '林屿', date: '2026-12-07', status: 'review', note: '申请更换主域名，等待核对。' },
    { id: 'L-027', domain: 'atelier.example', theme: 'Len Pro', owner: '陈禾', date: '2026-12-05', status: 'active', note: '个人设计作品集的主站。' },
    { id: 'L-026', domain: 'journal.example', theme: 'Lentasy', owner: '许宁', date: '2026-12-03', status: 'paused', note: '站点迁移期间暂停授权。' },
    { id: 'L-025', domain: 'gallery.example', theme: 'Len Pro', owner: '周可', date: '2026-11-30', status: 'active', note: '摄影作品展示站。' },
    { id: 'L-024', domain: 'harbor.example', theme: 'Lentasy', owner: '宋夏', date: '2026-11-27', status: 'active', note: '旅行笔记站点，域名已核对。' },
    { id: 'L-023', domain: 'studio.example', theme: 'Len Pro', owner: '唐悦', date: '2026-11-24', status: 'review', note: '新站授权申请。' },
    { id: 'L-022', domain: 'morning.example', theme: 'Lentasy', owner: '顾青', date: '2026-11-21', status: 'paused', note: '站长申请暂时停用。' }
  ];
  const statuses = {
    review: { text: '待核对', tone: 'warning' },
    active: { text: '已启用', tone: 'success' },
    paused: { text: '已暂停', tone: 'neutral' }
  };
  const actions = [
    { value: 'confirm', label: '确认授权', verb: '确认', from: 'review', to: 'active', primary: true },
    { value: 'pause', label: '暂停授权', verb: '暂停', from: 'active', to: 'paused' },
    { value: 'restore', label: '恢复授权', verb: '恢复', from: 'paused', to: 'active', primary: true }
  ];
  const filters = [
    {
      key: 'status',
      label: '授权状态',
      options: [{ value: 'all', label: '全部' }, ...Object.entries(statuses).map(([value, status]) => ({ value, label: status.text }))]
    },
    {
      key: 'theme',
      label: '授权主题',
      options: [{ value: 'all', label: '全部' }, { value: 'Lentasy', label: 'Lentasy' }, { value: 'Len Pro', label: 'Len Pro' }]
    }
  ];

  function matches(record, key, value) {
    return value === 'all' || record[key] === value;
  }

  function apply(action, records) {
    const eligible = records.filter(record => record.status === action.from);
    for (const record of eligible) record.status = action.to;
    return { message: '已' + action.verb + ' ' + eligible.length + ' 个站点的授权。' };
  }

  window.EvaManagementLists = window.EvaManagementLists || {};
  window.EvaManagementLists.eva_management_demo = (field, model) => {
    const records = samples.map(record => ({ ...record }));
    const enabled = key => Number(model?.[field.settings_key]?.[key] ?? 1) === 1;
    return {
      itemName: '站点',
      tableLabel: '授权站点列表',
      search: '搜索域名或登记人',
      pageSize: field.page_size || 5,
      sort: { key: 'date', order: 'desc' },
      filters,
      columns() {
        const columns = [
          { key: 'domain', label: '授权域名', type: 'title', width: '25%', value: item => ({ text: item.domain, note: item.id }) },
          { key: 'note', label: '站点备注', type: 'summary' },
          { key: 'theme', label: '授权主题', width: '100px' }
        ];
        if (enabled('show_owner')) columns.push({ key: 'owner', label: '登记人', width: '86px' });
        return columns.concat([
          { key: 'date', label: '登记时间', type: 'time', width: '140px', sortable: true, value: item => ({ text: item.date, dateTime: item.date }) },
          { key: 'status', label: '状态', type: 'status', width: '84px', value: item => statuses[item.status] }
        ]);
      },
      rowLabel: item => item.domain,
      rowActionLabel: () => '处理',
      emptyMessage: () => '暂无符合条件的站点。',
      load(query) {
        const term = query.search.toLowerCase();
        const matched = records.filter(record => [record.domain, record.owner, record.id].some(value => value.toLowerCase().includes(term)));
        const counts = Object.fromEntries(filters.map(group => {
          const other = group.key === 'status' ? 'theme' : 'status';
          return [group.key, Object.fromEntries(group.options.map(option => [
            option.value,
            matched.filter(record => matches(record, group.key, option.value) && matches(record, other, query.filters[other])).length
          ]))];
        }));
        const filtered = matched.filter(record => matches(record, 'status', query.filters.status) && matches(record, 'theme', query.filters.theme));
        filtered.sort((a, b) => query.order === 'desc' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date));
        const pages = Math.max(1, Math.ceil(filtered.length / query.pageSize));
        const page = Math.min(query.page, pages);
        const offset = (page - 1) * query.pageSize;
        return { items: filtered.slice(offset, offset + query.pageSize), counts, page, pages, total: filtered.length };
      },
      batchActions(items) {
        return actions
          .filter(action => action.value !== 'pause' || enabled('allow_batch_pause'))
          .map(action => ({ ...action, disabled: !items.some(item => item.status === action.from) }));
      },
      applyBatch: apply,
      details(item) {
        return {
          heading: '授权详情',
          title: item.domain,
          status: statuses[item.status],
          fields: [
            { label: '授权编号', text: item.id },
            { label: '授权主题', text: item.theme },
            { label: '登记人', text: item.owner },
            { label: '登记时间', text: item.date }
          ],
          description: { label: '站点备注', text: item.note },
          actions: actions.filter(action => action.from === item.status)
        };
      },
      applyDetail: (action, item) => apply(action, [item])
    };
  };

  window.EvaFields = window.EvaFields || {};
  window.EvaFields.management_list_demo = {
    props: ['field', 'modelValue'],
    computed: {
      listField() {
        return { ...this.field, type: 'management_list', provider: 'eva_management_demo' };
      }
    },
    template: '<eva-field :field="listField" :model-value="modelValue"></eva-field>'
  };
})(window);
