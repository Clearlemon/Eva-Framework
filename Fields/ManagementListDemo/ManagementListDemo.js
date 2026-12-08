/* 文档清单示例，展示业务如何定义公共列表的列、筛选项与操作。 */
(function (window) {
  'use strict';

  const samples = [
    { id: 'DOC-007', title: '快速开始', category: '使用指南', owner: '文档组', date: '2026-11-28', status: 'draft', note: '整理首次使用时需要完成的几个步骤。' },
    { id: 'DOC-006', title: '封面图片尺寸', category: '参考资料', owner: '设计组', date: '2026-11-26', status: 'ready', note: '汇总常用封面的比例和建议尺寸。' },
    { id: 'DOC-005', title: '旧版页面布局', category: '参考资料', owner: '设计组', date: '2026-11-22', status: 'archived', note: '保留旧版布局供回顾。' },
    { id: 'DOC-004', title: '段落与标题排版', category: '使用指南', owner: '内容组', date: '2026-11-18', status: 'ready', note: '整理标题层级、段落间距和引用示例。' },
    { id: 'DOC-003', title: '图片替代文字', category: '使用指南', owner: '内容组', date: '2026-11-14', status: 'ready', note: '说明如何为正文图片填写描述。' },
    { id: 'DOC-002', title: '文件命名规则', category: '参考资料', owner: '文档组', date: '2026-11-10', status: 'draft', note: '收集文件和文件夹的命名示例。' },
    { id: 'DOC-001', title: '旧版图标一览', category: '参考资料', owner: '设计组', date: '2026-11-06', status: 'archived', note: '收录已停用的界面图标。' }
  ];
  const statuses = {
    draft: { text: '待整理', tone: 'warning' },
    ready: { text: '已完成', tone: 'success' },
    archived: { text: '已归档', tone: 'neutral' }
  };
  const actions = [
    { value: 'complete', label: '标记完成', verb: '标记完成', from: 'draft', to: 'ready', primary: true },
    { value: 'archive', label: '归档', verb: '归档', from: 'ready', to: 'archived' },
    { value: 'restore', label: '取消归档', verb: '取消归档', from: 'archived', to: 'ready', primary: true }
  ];
  const filters = [
    {
      key: 'status',
      label: '文档状态',
      options: [{ value: 'all', label: '全部' }, ...Object.entries(statuses).map(([value, status]) => ({ value, label: status.text }))]
    },
    {
      key: 'category',
      label: '文档分类',
      options: [{ value: 'all', label: '全部' }, { value: '使用指南', label: '使用指南' }, { value: '参考资料', label: '参考资料' }]
    }
  ];

  function matches(record, key, value) {
    return value === 'all' || record[key] === value;
  }

  function apply(action, records) {
    const eligible = records.filter(record => record.status === action.from);
    for (const record of eligible) record.status = action.to;
    return { message: '已' + action.verb + ' ' + eligible.length + ' 份文档。' };
  }

  window.EvaManagementLists = window.EvaManagementLists || {};
  window.EvaManagementLists.eva_management_demo = (field, model) => {
    const records = samples.map(record => ({ ...record }));
    const setting = key => model?.[field.settings_key]?.[key];
    const enabled = key => Number(setting(key) ?? 1) === 1;
    return {
      itemName: '文档',
      tableLabel: '文档清单',
      get search() {
        return String(setting('search_placeholder') ?? '').trim() || '搜索文档标题或小组';
      },
      pageSize: field.page_size || 5,
      sort: { key: 'date', order: 'desc' },
      filters,
      columns() {
        const columns = [
          { key: 'title', label: '文档标题', type: 'title', width: '25%', value: item => ({ text: item.title, note: item.id }) }
        ];
        if (setting('list_view') !== 'compact') {
          columns.push({ key: 'note', label: '文档摘要', type: 'summary' });
        }
        columns.push({ key: 'category', label: '分类', width: '100px' });
        if (enabled('show_owner')) columns.push({ key: 'owner', label: '维护小组', width: '86px' });
        return columns.concat([
          { key: 'date', label: '更新日期', type: 'time', width: '140px', sortable: true, value: item => ({ text: item.date, dateTime: item.date }) },
          { key: 'status', label: '状态', type: 'status', width: '84px', value: item => statuses[item.status] }
        ]);
      },
      rowLabel: item => item.title,
      rowActionLabel: () => '处理',
      emptyMessage: () => String(setting('empty_message') ?? '').trim() || '暂无符合条件的文档。',
      load(query) {
        const term = query.search.toLowerCase();
        const matched = records.filter(record => [record.title, record.owner, record.id].some(value => value.toLowerCase().includes(term)));
        const counts = Object.fromEntries(filters.map(group => {
          const other = group.key === 'status' ? 'category' : 'status';
          return [group.key, Object.fromEntries(group.options.map(option => [
            option.value,
            matched.filter(record => matches(record, group.key, option.value) && matches(record, other, query.filters[other])).length
          ]))];
        }));
        const filtered = matched.filter(record => matches(record, 'status', query.filters.status) && matches(record, 'category', query.filters.category));
        filtered.sort((a, b) => query.order === 'desc' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date));
        const pages = Math.max(1, Math.ceil(filtered.length / query.pageSize));
        const page = Math.min(query.page, pages);
        const offset = (page - 1) * query.pageSize;
        return { items: filtered.slice(offset, offset + query.pageSize), counts, page, pages, total: filtered.length };
      },
      batchActions(items) {
        return actions
          .filter(action => action.value !== 'archive' || enabled('allow_batch_pause'))
          .map(action => ({ ...action, disabled: !items.some(item => item.status === action.from) }));
      },
      applyBatch: apply,
      details(item) {
        return {
          heading: '文档详情',
          title: item.title,
          status: statuses[item.status],
          fields: [
            { label: '文档编号', text: item.id },
            { label: '分类', text: item.category },
            { label: '维护小组', text: item.owner },
            { label: '更新日期', text: item.date }
          ],
          description: { label: '文档摘要', text: item.note },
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
