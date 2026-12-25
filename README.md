# Eva-Framework
一个现代化、模块化且易扩展的 WordPress 设置框架，用于快速构建插件和主题的后台配置界面。

独立安装并启用插件后，可在插件列表点击「设置」进入框架内置演示页，也可使用顶部工具栏的「Eva Framework」入口。主题实际设置页与演示页分别注册、分别保存。主题内嵌框架不自动加载演示。可通过 `eva_fw_demo_enabled` 过滤器关闭内置演示及其「设置」入口。

## JavaScript 目录与职责

框架使用 Vue 3 全局构建，不需要打包工具。入口文件负责组合功能和挂载，不继续承载完整业务与大段模板：

- `Fields/Builder/Builder.js`：构建器入口；`assets/builder/` 按预览、组件拖放、字段编辑、小工具、历史和菜单职责拆分。
- `assets/eva-app.js`：后台外壳状态与挂载；`assets/app/` 管理外观、图标项目、指南、字段依赖、代码预览及设置保存。
- 各入口的 `template.js`：集中维护 Vue 模板，业务方法放在对应功能文件。
- `Eva::script_modules()`：统一声明功能文件及顺序；普通后台、嵌入表单和独立页共用清单，WordPress 入口通过 handle 依赖加载。

新增逻辑放进对应职责模块；模块通过参数显式接收配置与响应式对象，共享 Vue 状态使用原有 ref/reactive 引用，不复制快照代替响应式数据。事件、动画、请求和计时器由所属实例统一清理。保持已保存字段键、组件名、入口 handle 和预览消息协议兼容。

文件内部同样按职责组织具名函数：初始化和保存入口只编排流程，事件入口只分发操作，请求、响应处理、状态同步与清理各有独立方法，并用中文说明用途。回调只保留简短转发或映射，避免将完整业务塞进长 `setup`、事件函数或多层 Promise 回调。

函数体展开为多行，方法之间保留空行；Vue 字段继续按 `data / computed / mounted / beforeUnmount / watch / methods` 分组。较长模板按标签片段逐行排列并使用 `join('')` 连接，不额外改变模板的空白字符。构建器的生命周期入口调用各职责模块的注册、绑定、取消与释放方法；资源选择器的参数组装、网络请求、结果应用和多选操作各自独立。

## 异步请求规范

框架内置 Vue 字段统一复用本地 Axios 1.20.0 和 `window.EvaApi`；新调用使用 WordPress REST API，不直接请求 `admin-ajax.php`。接口地址由 `rest_url()` 生成，兼容子目录和普通固定链接。后台、独立设置页与嵌入式容器加载同一份 `eva-api` 依赖。

- `eva/v1/resources`：文章、分类、标签、用户、菜单和侧栏查询。
- `eva/v1/options`：按注册 schema 清洗并保存设置。
- `eva/v1/builder/history`、`builder/preview`：保存历史与未保存预览。
- `eva/v1/menus`、`menus/resources`、`menus/items`、`menus/assignment`：原生菜单读写。
- `eva/v1/widgets`、`widgets/assignment`：原生小工具读取与分配。
- `eva/v1/preferences/*`：个人外观及全站开关。
- `eva/v1/development/stamp`：仅开发模式注册的指纹接口。

同源 REST 请求统一携带 `X-WP-Nonce`。接口通过 schema 校验参数，按资源或设置容器的 capability 授权，成功直接返回数据，失败使用带 HTTP 状态码的 `WP_Error`。响应中的字段校验错误继续沿用保存层的逐字段回滚逻辑。客户端适配器保留旧组件内部的 `success/data` 结果形状，网络接口不增加 AJAX 包装。

媒体上传和编辑通过 `wp/v2/media`。Lentasy `theme_backup` 字段的写入使用 `eva/v1/integrations/lentasy/backups`，保留原主题的备份记录和自动任务；只有提供 `LF\Modules\Settings\Backups` 的主题可使用。备份文件恢复限定写入该主题自己的设置，不允许文件指定任意 option。地图第三方 REST 与图标 CSS 资源不携带本站 nonce。

旧 `wp_ajax_eva_fw_*` 入口作为第三方兼容层保留，与 REST 复用相同业务方法；内置字段已全部切到 REST。新增业务请直接注册 REST 接口，并复用 `EvaApi.action()` 或 `EvaApi.rest()`。

## 本地附件上传

Media、Gallery 和 Upload 共用紧凑上传队列，最多同时传输 3 个文件。每个文件显示名称、缩略图、大小和真实传输百分比，字节进度来自 Axios XHR 上传事件；无法计算总字节时显示不定进度。传输到 100% 后显示“服务器处理中”，只有接口返回有效附件才标记完成并逐个加入字段，处理阶段不模拟百分比。

单个失败不会丢失其他成功项，可单独重试；清除记录不会删除附件。队列在字段内和媒体库弹窗内复用，最多约 4 行后滚动。上传时仍可查看、删除和排序已有附件，单图保留原附件直至替换成功。字段卸载会取消未完成请求并释放本地缩略图 URL。

回归检查：从站点根目录执行 `node output/tests/media-upload/verify.cjs`。

## 管理 / 设置菜单切换

设置容器配置 `management_menu` 后，Logo 右侧显示切换按钮。切换只替换侧栏菜单，当前内容、设置草稿和页签保持原样，并在当前标签页中记住所选模式。

```php
'management_menu' => [
    ['id' => 'cards', 'label' => '卡密管理', 'icon' => 'ri-key-2-line', 'url' => admin_url('admin.php?page=lf_card_manage')],
    ['id' => 'records', 'label' => '记录管理', 'icon' => 'ri-file-list-3-line', 'section' => 'records'],
],
```

`url` 入口在新标签页打开；`section` 在当前 Eva 容器中打开已注册分区。`capability` 可设置单项权限，默认继承容器权限；`management_menu` 也可传入 callable，在输出页面时读取当前启用扩展等信息。没有可用管理菜单时隐藏按钮。

## 公共管理列表

在管理分区中注册 `management_list` 字段。需要「设置 / 列表」时，把设置字段和列表字段放入一个 `tabbed` 字段的两个标签，给该字段设置 `class => 'eva-management-pages'`。

```php
['id' => 'records', 'type' => 'management_list', 'provider' => 'my_records', 'width' => 'full', 'save' => false]
```

主题或插件在 Eva 启动前注册同名数据提供方。工厂接收字段配置和当前 Eva 表单模型，可用后者读取设置值。

```js
window.EvaManagementLists = window.EvaManagementLists || {};
window.EvaManagementLists.my_records = () => ({
  tableLabel: '站点列表',
  columns: [{ key: 'domain', label: '域名' }],
  load: () => ({ items: [{ id: 1, domain: 'site.example' }] })
});
```

- `filters` 是筛选组列表，每组包含 `key`、`label` 和 `options: [{ value, label }]`。`load(query, signal)` 接收 `filters`、`search`、`sort`、`order`、`page` 和 `pageSize`。返回 `items`，服务端分页时同时返回 `page`、`pages`、`total`，角标数量放在 `counts[筛选组键][选项值]`。
- `columns` 可用数组或接收当前筛选值的函数。每列声明 `key`、`label`，也可设置 `width`、`sortable` 或 `value(item, filters)`。`title` 类型接收 `{ text, note }`，`status` 接收 `{ text, tone }`，`time` 接收 `{ text, dateTime }`。设置 `search` 文案即可显示搜索框。
- `batchActions(items)` 提供 `{ value, label, disabled }` 选项，`applyBatch(action, items, signal)` 执行业务操作。`details(item)` 提供详情标题、字段和动作，`applyDetail(action, item, signal)` 处理动作。操作可返回 `{ message, error }`。数据访问及权限校验由业务接口负责。

### 分组筛选和本地分页

「筛选」只列出分类。选择分类后，工具栏原位展开该组的选项，选择后立即更新列表。点「收起」或按 Esc 可保留筛选结果，选择「不限」可移除当前组。表头显示已选条件，点击可重新展开或移除，同列多组时用「+N」查看其余组。勾选记录后显示批量操作。

分组的 `column` 指定显示条件的列键，默认匹配同名列。找不到列时回退到首列。可用 `icon` 指定图标类名。选项全部选中时多选组自动恢复「不限」。当一部分选项已覆盖全部情况时，使用 `allWhen` 列出这些选项值，如 `['any', 'none']`。

服务端分页继续使用上面的 `filters` 和 `items`。每组默认单选，`default` 或首个选项作为重置值。切换分组时可用 `resetFilters` 指定要重置的组键，并用 `resetSearch` 清空搜索词。列表按接口返回的 `counts` 显示数量。

小型本地清单可让 `load` 返回搜索后的完整 `records` 和 `groups`，无需再声明服务端 `filters`，也不要提前分页。每条记录需要稳定的 `id`。筛选组的 `key` 对应记录中的同名属性，可以是单值或数组。

```js
window.EvaManagementLists.documents = () => ({
  itemName: '文档',
  search: '搜索文档标题',
  columns: [{ key: 'title', label: '标题' }],
  load({ search }) {
    const records = [{ id: 1, title: '快速开始', tags: ['guide'] }];
    return {
      records: records.filter(item => item.title.includes(search)),
      groups: [{
        key: 'tags', column: 'title', label: '分类', searchable: true,
        options: [{ value: 'guide', label: '指南' }, { value: 'reference', label: '参考' }]
      }]
    };
  }
});
```

同组任一值匹配即可，跨组条件需同时满足。工具栏根据完整集合实时计算匹配条数。组设置 `single: true` 可限制单选，`searchable: true` 可开启选项搜索。超过六项时自动显示搜索框。数据源可实现 `invalidate()` 在点击刷新时清除缓存。

封装 Vue 字段时，可通过 `header`、`row-actions` 和 `detail` 插槽扩展工具栏下方、行操作与详情。使用 `#cell-title="{ item, value, open }"` 自定义 `title` 列，其他列将后缀换成列键。详情按钮调用 `open(item, $event)`。未提供插槽的列沿用默认渲染。

Eva 演示容器的「管理菜单 → 默认示例」使用虚构的文档清单演示文本搜索、状态、分类与维护小组筛选以及批量归档。

## 菜单分组样式

在原设置文件的父分区配置中使用 `menu_style`：`default`（默认）沿用原菜单；`heading` 将父分区显示为小号灰色标题，下方排列子菜单，不带父菜单图标和树状连接线。标题右侧箭头提示展开状态，点击或使用 Enter / 空格可折叠、展开。各分组可以混用，未填写时保持原样式。

默认样式统一排列在上方，标题分组统一排列在下方；同一样式内部保留原有排序和子菜单关系，显式菜单和合并展示的容器也遵守此顺序。

```php
\Eva::createSection('Leantasy', [
    'id' => 'Cms',
    'title' => 'Cms模块',
    'menu_style' => 'heading', // 改成 default 即恢复原样式。
]);
```

使用 `createOptions` 的显式 `menu` 数组时，也可在对应菜单项上设置 `menu_style`。标题分组首次默认展开，随后在当前标签页中记住各组的折叠状态；折叠侧栏时用父图标和悬浮子菜单，窄屏下按分组横向排列。

## 手风琴字段

「字段 → 手风琴折叠」按功能提供 10 个独立示例，每个示例只开启对应功能，并附有操作说明。配置集中在 `includes/demo-accordion.php`，由 `demo-options.php` 加载。

字段的 `remember`、`toolbar`、`searchable`、`resettable`、`summary`、`dirty_mark` 默认开启，可分别设为 `false`。工具栏内的 `mode_switch` 和 `bulk_actions` 可分别关闭模式切换和批量展开按钮；设置 `default_open => false` 可从全部折叠开始。`multiple` 决定初始模式，工具栏允许用户切换；展开全部自动进入多开模式。搜索命中多个分组或多个分组校验失败时可临时多开，不覆盖浏览器保存的展开偏好。偏好按页面、设置容器和字段路径隔离；`storage_key` 可覆盖字段部分。

分组可增加以下配置：

```php
[
    'id'             => 'advanced',
    'title'          => '高级配置',
    'help'           => '通知邮箱在保存时校验，隐藏时保留已有值。',
    'visible_if'     => ['basic.advanced_mode', '==', true],
    'summary_fields' => ['notification_email'],
    'fields'         => [
        ['id' => 'notification_email', 'type' => 'text', 'title' => '通知邮箱',
         'input_type' => 'email', 'required' => true, 'default' => 'admin@example.com'],
    ],
]
```

`summary_switch` 可指定本组开关字段，在摘要中显示「已启用 / 未启用」；`summary_fields` 显示本组字段当前值及选项文案。帮助支持鼠标悬停和键盘焦点。分组恢复默认前显示范围说明，只重置当前组可编辑字段（含隐藏项），需要保存才会持久化。

保存时递归校验可见且可编辑的子字段，错误以 `accordion_id/panel_id/child_id` 返回。出错叶子回滚到原值，其它修改及排序正常保存；分组标题显示错误数并自动展开，优先定位当前设置页的错误。全局搜索和手风琴内搜索均可打开命中分组并高亮字段。

独立回归与预览位于主题目录外的 `work/accordion-check.php`、`work/accordion-check.js`，依次运行 `php work/accordion-check.php`、`node work/accordion-check.js`。预览复用实际演示 schema、组件及校验逻辑，不读取或写入 WordPress 数据库。

设置容器可通过 `embedded_options => ['other_option_id']` 将另一个容器的菜单、字段和已存值展示在同一外壳中。字段 ID 必须互不冲突，各容器沿用自己的权限与保存 schema；只向有修改的容器提交保存。Len 使用此配置将「字段展示」放在主题设置内，演示值继续保存在 `eva_demo`，不混入 `len_options`。旧展示页地址会跳转到主题设置。运行 `php work/showcase-check.php`、`node work/showcase-check.js` 可验证集成和保存隔离。
