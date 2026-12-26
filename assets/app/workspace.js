/* 主设置页的变更、草稿、版本、收藏和字段定位。 */
(function (app) {
  'use strict';
  var copy = function (v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); };
  var equal = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var safeId = function (id) { return id && !['__proto__', 'prototype', 'constructor'].includes(id); };
  var text = function (v) { return String(window.EvaI18n.tv(v) || '').replace(/<[^>]*>/g, ' ').trim(); };
  var encode = function (v) { return encodeURIComponent(String(v)).replace(/[!'()*]/g, function (ch) { return '%' + ch.charCodeAt(0).toString(16).toUpperCase(); }); };
  var inertTypes = ['html', 'content', 'callback', 'notice', 'submessage', 'heading', 'subheading', 'management_list', 'management_list_demo', 'theme_backup'];

  app.workspace = function (ctx) {
    var { cfg, model, sections, snapshot, errors, saves, target, page, navigate, active, visible, dependency, dirty, clear } = ctx;
    var key = 'eva.workspace.v2:' + cfg.workspaceOwner + ':' + cfg.optionId + ':';
    var draftKey = key + 'draft:' + Date.now() + '-' + Math.random().toString(36).slice(2);
    var allowed = new Set(saves.groups.flatMap(function (g) { return g.recoverable || []; }));
    var roots = new Map(), order = [];
    sections.forEach(function (section) {
      (section.fields || []).forEach(function (field) {
        if (!safeId(field.id) || field.save === false || inertTypes.includes(field.type) || roots.has(field.id)) return;
        roots.set(field.id, { field: field, section: section });
        order.push(field.id);
      });
    });
    var base = ctx.baseline || Vue.computed(function () { return JSON.parse(snapshot.value); });
    var changes = Vue.computed(function () {
      if (!ctx.changedIds) return order.filter(function (id) { return !equal(model[id], base.value[id]); });
      var ids = new Set(ctx.changedIds.value);
      return order.filter(function (id) { return ids.has(id); });
    });
    function label(id) { return text(roots.get(id)?.field.title) || id; }
    function sectionName(id) { return text(roots.get(id)?.section.title); }
    function fieldDefault(id) {
      var field = roots.get(id)?.field;
      return field && field.default !== undefined ? copy(field.default) : '';
    }
    function canReset(id) {
      var field = roots.get(id)?.field;
      return !!field && !field.readonly && !field.disabled && field.type !== 'hidden';
    }
    function writable(id) { return canReset(id) && allowed.has(id); }
    function print(id, value) {
      if (!writable(id)) return '受保护的内容';
      if (value == null || value === '') return '（空）';
      if (typeof value === 'boolean') return value ? '开启' : '关闭';
      return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
    }
    function groupName(group) {
      var names = Array.from(new Set(group.fieldIds.map(sectionName).filter(Boolean)));
      return names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '') || group.optionId;
    }

    var panel = Vue.ref(null), tab = Vue.ref('changes'), preview = Vue.ref(null), undo = Vue.ref(null);
    var issue = Vue.ref(''), drafts = Vue.ref([]), entries = Vue.ref([]), loading = Vue.ref(false);
    var historyFirst = Vue.ref(null), focused = Vue.ref(''), selectedGroup = Vue.ref('');
    var storageIssue = Vue.ref(''), timer, focusTimer, fieldTimer, pending, disposed = false;
    var conflictIds = Vue.computed(function () { return Object.keys(saves.conflicts); });
    var alertCount = Vue.computed(function () {
      return Object.keys(errors).length + conflictIds.value.length + saves.failed.value.length;
    });

    // 本地只记录经过服务端筛选的字段。每次打开窗口独立写入，避免两个窗口相互覆盖。
    function read(name, fallback) {
      try { return JSON.parse(localStorage.getItem(name)) || fallback; }
      catch (e) { return fallback; }
    }
    function store(name, value) {
      try {
        if (value == null) localStorage.removeItem(name);
        else localStorage.setItem(name, JSON.stringify(value));
        storageIssue.value = '';
        return true;
      } catch (error) {
        storageIssue.value = '浏览器存储不可用，请在离开前保存。';
        return false;
      }
    }
    function readList(name) {
      var ids = read(key + name, []);
      return Array.isArray(ids) ? ids.filter(function (id) { return roots.has(id); }) : [];
    }
    var stars = Vue.ref(readList('stars')), recent = Vue.ref(readList('recent'));
    const sync = cfg.optionId && cfg.workspaceOwner && window.EvaAccount?.stream(cfg.optionId);
    const syncError = Vue.ref(''), uiError = Vue.ref(''), retrying = Vue.ref('');
    let cloud = new Map(), uploaded = false, lastDraft;
    function sendDraft(name, draft) {
      if (!sync) return;
      const id = name.slice((key + 'draft:').length);
      sync.enqueue(draft ? { op: 'draft', id, time: draft.time, value: copy(draft.values) } :
        { op: 'draft', id, remove: true });
    }
    function receive(data, error) {
      if (retrying.value === 'workspace') retrying.value = '';
      syncError.value = error || '';
      if (!data || disposed) return;
      if (!read(key + 'migrated', false)) {
        // 旧键已经包含账号和主题。只补齐缺失项，不覆盖另一台设备的新顺序。
        for (const id of stars.value) if (!data.stars.includes(id)) {
          sync.enqueue({ op: 'star', value: id, append: true });
          data.stars.push(id);
        }
        for (const id of recent.value) if (!data.recent.includes(id) && data.recent.length < 12) {
          sync.enqueue({ op: 'recent', value: id, append: true });
          data.recent.push(id);
        }
        store(key + 'migrated', true);
      }
      stars.value = data.stars; recent.value = data.recent;
      store(key + 'stars', stars.value); store(key + 'recent', recent.value);
      cloud = new Map(Object.entries(data.drafts || {}).map(([id, draft]) => [key + 'draft:' + id, draft]));
      try {
        for (const name of Object.keys(localStorage).filter(k => k.startsWith(key + 'draft:'))) {
          const local = read(name);
          if (!local?.values) continue;
          if (cloud.get(name)?.time >= local.time) {
            if (!local.synced) store(name, { ...local, synced: true });
          } else if (name !== draftKey && local.synced && !cloud.has(name)) {
            store(name, null);
          } else if (!local.synced && !local.queued && name !== draftKey && local.time > Date.now() - 604800000) {
            const values = Object.fromEntries(Object.entries(local.values).filter(([id]) => writable(id)));
            if (Object.keys(values).length) {
              sendDraft(name, { time: local.time, values });
              store(name, { ...local, queued: true });
            }
          }
        }
      } catch (_) {}
      collectDrafts();
    }
    function uiSync(event) {
      if (retrying.value === 'ui') retrying.value = '';
      uiError.value = event.detail.error || '';
    }
    const stopSync = sync && sync.subscribe(receive);
    function retrySync() {
      if (retrying.value) return;
      if (syncError.value && sync) {
        retrying.value = 'workspace';
        sync.retry();
      } else if (uiError.value && window.EvaAccount) {
        retrying.value = 'ui';
        window.EvaAccount.retry();
      }
    }
    // 每种状态只在内容变化时提醒一次，关闭气泡不清除草稿或同步错误。
    const notices = Vue.reactive({});
    const notice = Vue.computed(() => notices.sync || notices.storage || notices.status || notices.drafts);
    function dismissNotice() {
      if (notice.value) delete notices[notice.value.kind];
    }
    function watchNotice(kind, source, describe) {
      Vue.watch(source, value => {
        if (value) notices[kind] = { kind, ...describe(value) };
        else delete notices[kind];
      }, { immediate: true });
    }
    watchNotice('sync', () => syncError.value || uiError.value, message => ({
      heading: message.includes('草稿') ? '草稿未同步' : '账号同步未完成',
      message, symbol: 'ri-cloud-off-line', action: '重试', onAction: retrySync
    }));
    watchNotice('storage', storageIssue, message => ({
      heading: '本地保存异常', message, symbol: 'ri-hard-drive-2-line'
    }));
    watchNotice('status', alertCount, count => ({
      message: '有 ' + count + ' 项需要处理', action: '查看', onAction: () => show('status')
    }));
    watchNotice('drafts', () => drafts.value.length, count => ({
      message: '发现 ' + count + ' 份可恢复草稿', symbol: 'ri-draft-line',
      action: '查看', onAction: () => show('drafts')
    }));

    function star(id) {
      if (!roots.has(id)) return;
      stars.value = stars.value.includes(id) ? stars.value.filter(function (v) { return v !== id; }) : [id].concat(stars.value);
      store(key + 'stars', stars.value);
      if (sync) sync.enqueue({ op: 'star', value: id, remove: !stars.value.includes(id) });
    }
    function visit(id) {
      if (!roots.has(id) || recent.value[0] === id) return;
      recent.value = [id].concat(recent.value.filter(function (v) { return v !== id; })).slice(0, 12);
      store(key + 'recent', recent.value);
      if (sync) sync.enqueue({ op: 'recent', value: id });
    }
    function collectDrafts() {
      const list = [], combined = new Map(cloud);
      try {
        for (const name of Object.keys(localStorage).filter(k => k.startsWith(key + 'draft:'))) {
          const draft = read(name, null);
          if (!draft?.values || !(draft.time > Date.now() - 604800000)) { store(name, null); continue; }
          if (!combined.has(name) || draft.time > combined.get(name).time) combined.set(name, draft);
        }
      } catch (_) { storageIssue.value = '本地存储不可用，离开前请保存。'; }
      combined.forEach((draft, name) => {
        if (name === draftKey) return;
        const ids = Object.keys(draft.values).filter(id => writable(id) && !equal(draft.values[id], base.value[id]));
        if (ids.length) list.push({ key: name, time: draft.time, ids, remote: cloud.get(name) === draft });
      });
      drafts.value = list.sort(function (a, b) { return b.time - a.time; });
    }
    function saveDraft() {
      clearTimeout(timer);
      if (!cfg.workspaceOwner) return;
      var ids = changes.value.filter(writable);
      if (!ids.length) {
        if (uploaded) sendDraft(draftKey, null);
        uploaded = false; lastDraft = null;
        store(draftKey, null); return;
      }
      var values = Object.create(null);
      ids.forEach(function (id) { values[id] = model[id]; });
      if (equal(values, lastDraft)) return;
      lastDraft = copy(values);
      const draft = { time: Date.now(), values: lastDraft };
      store(draftKey, draft);
      sendDraft(draftKey, draft);
      uploaded = true;
    }
    function beforeLeave(event) {
      if (!dirty.value && !saves.saving.value) return;
      saveDraft();
      event.preventDefault();
      event.returnValue = '';
    }
    function discardDraft(name) {
      if (!drafts.value.some(function (d) { return d.key === name; })) return;
      if (!preview.value && !window.confirm('丢弃这份草稿？已保存的设置不会改变。')) return;
      cloud.delete(name);
      store(name, null);
      sendDraft(name, null);
      collectDrafts();
    }
    function restoreDraft(name) {
      const local = read(name, null);
      const draft = cloud.has(name) && !(local?.time > cloud.get(name).time) ? cloud.get(name) : local;
      if (!draft?.values) { collectDrafts(); return; }
      compare('恢复设置草稿', draft.values, 'draft', name);
    }
    function storageChanged(e) {
      if (e.key === key + 'stars') stars.value = readList('stars');
      if (e.key === key + 'recent') recent.value = readList('recent');
      if (e.key && e.key.startsWith(key + 'draft:') && !e.newValue) collectDrafts();
    }
    Vue.watch([changes, snapshot], function () {
      clearTimeout(timer);
      if (!changes.value.length) saveDraft();
      else timer = setTimeout(saveDraft, 450);
    }, { flush: 'post' });
    Vue.onMounted(function () {
      collectDrafts();
      if (sync) sync.pull();
      window.addEventListener('eva:account', uiSync);
      window.addEventListener('beforeunload', beforeLeave);
      window.addEventListener('pagehide', saveDraft);
      window.addEventListener('storage', storageChanged);
    });
    Vue.onBeforeUnmount(function () {
      disposed = true;
      if (stopSync) stopSync();
      window.removeEventListener('eva:account', uiSync);
      saveDraft();
      clearTimeout(focusTimer);
      clearTimeout(fieldTimer);
      if (pending) pending.abort();
      window.removeEventListener('beforeunload', beforeLeave);
      window.removeEventListener('pagehide', saveDraft);
      window.removeEventListener('storage', storageChanged);
    });

    function show(name) {
      // 设置管理里也能查看所有状态，打开后无需再逐条提醒。
      Object.keys(notices).forEach(key => { delete notices[key]; });
      if (pending) pending.abort();
      tab.value = name || (alertCount.value ? 'status' : drafts.value.length ? 'drafts' : 'changes');
      preview.value = null;
      issue.value = '';
      historyFirst.value = null;
      if (tab.value === 'history') loadHistory();
      if (tab.value === 'drafts') collectDrafts();
      if (sync && ['drafts','favorites'].includes(tab.value)) sync.pull();
      if (panel.value && !panel.value.open) panel.value.showModal();
      if (panel.value) panel.value.scrollTop = 0;
    }
    function close() {
      if (pending) pending.abort();
      if (panel.value?.open) panel.value.close();
      preview.value = null;
    }
    function compare(title, next, kind, name, from) {
      var ids = Object.keys(next).filter(function (id) {
        return (kind === 'reset' ? canReset(id) : writable(id)) && !equal((from || model)[id], next[id]);
      });
      preview.value = { title: title, ids: ids, values: next, kind: kind, key: name || '', from: from || null };
    }
    function reset(all) {
      if (saves.saving.value || (all ? cfg.ui?.resetAll === false : cfg.ui?.resetSection === false)) return;
      var values = Object.create(null);
      order.forEach(function (id) {
        if (canReset(id) && (all || roots.get(id).section.id === active.value)) values[id] = fieldDefault(id);
      });
      show('changes');
      compare(all ? '恢复全部默认值' : '恢复当前分区默认值', values, 'reset');
    }
    function assign(values, ids, title) {
      var previous = Object.create(null);
      ids.forEach(function (id) {
        if (!roots.has(id)) return;
        previous[id] = copy(model[id]);
        model[id] = copy(values[id]);
        clear(id);
      });
      undo.value = { values: previous, title: title };
      saveDraft();
    }
    function applyPreview() {
      var action = preview.value;
      if (!action || !action.ids.length || action.from || saves.saving.value) return;
      assign(action.values, action.ids, action.title);
      if (action.kind === 'draft' && !storageIssue.value) discardDraft(action.key);
      preview.value = null;
      tab.value = 'changes';
    }
    function cancelEdit(id) {
      if (!saves.saving.value && roots.has(id)) assign(base.value, [id], '还原单项');
    }
    function undoLast() {
      if (!undo.value || saves.saving.value) return;
      var values = undo.value.values;
      assign(values, Object.keys(values), '');
      undo.value = null;
    }

    // 历史只读。跨版本比较与把某个版本加入当前编辑稿是两个独立操作。
    async function historyRequest(group, entry) {
      if (pending) pending.abort();
      var controller = pending = new AbortController();
      loading.value = true;
      issue.value = '';
      try {
        var res = await window.EvaApi.action({ action: 'eva_fw_option_history', option_id: group, history_id: entry || '' }, { signal: controller.signal });
        if (!controller.signal.aborted && !disposed) return res.data;
      } catch (error) {
        if (!controller.signal.aborted) issue.value = error?.response?.data?.message || '历史版本加载失败';
      } finally {
        if (controller === pending) loading.value = false;
      }
    }
    async function loadHistory(group) {
      selectedGroup.value = group || selectedGroup.value || saves.groups[0].optionId;
      historyFirst.value = null;
      entries.value = [];
      var data = await historyRequest(selectedGroup.value);
      if (data) entries.value = data.entries || [];
    }
    async function historyEntry(row, pair) {
      var data = await historyRequest(selectedGroup.value, row.id);
      if (!data) return;
      if (!pair) { compare('恢复 ' + when(row.time * 1000), data.values, 'history'); return; }
      if (!historyFirst.value) { historyFirst.value = { id: row.id, time: row.time, values: data.values }; return; }
      var first = historyFirst.value;
      historyFirst.value = null;
      if (first.id === row.id) return;
      compare(when(first.time * 1000) + ' → ' + when(row.time * 1000), data.values, 'pair', '', first.values);
    }
    function when(time) { return new Date(time).toLocaleString('zh-CN', { hour12: false }); }

    // 仅把服务器改动过的字段带入编辑器；双方都改过同一项时必须明确选择。
    function reviewConflict(id) {
      var data = saves.conflicts[id], group = saves.groups.find(function (g) { return g.optionId === id; });
      if (!data || !group) return;
      var server = Object.create(null);
      group.fieldIds.forEach(function (k) {
        if (safeId(k)) server[k] = own(data.values, k) ? data.values[k] : fieldDefault(k);
      });
      var ids = Object.keys(server).filter(function (k) { return !equal(base.value[k], server[k]); });
      var both = ids.filter(function (k) { return !equal(model[k], base.value[k]) && !equal(model[k], server[k]); });
      preview.value = { title: '核对其他窗口的修改', kind: 'conflict', ids: ids, key: id, values: server, both: both, choices: {} };
    }
    function mergeConflict() {
      var p = preview.value;
      if (!p || p.kind !== 'conflict' || saves.saving.value || p.both.some(function (id) { return !p.choices[id]; })) return;
      var data = saves.conflicts[p.key];
      var group = saves.groups.find(function (g) { return g.optionId === p.key; });
      var next = copy(base.value);
      p.ids.forEach(function (id) {
        next[id] = copy(p.values[id]);
        if (p.choices[id] !== 'local') { model[id] = copy(p.values[id]); clear(id); }
      });
      snapshot.value = JSON.stringify(next);
      group.revision = data.revision;
      delete saves.conflicts[p.key];
      saves.jobs.value = saves.jobs.value.filter(function (j) { return j.optionId !== p.key; });
      undo.value = null;
      preview.value = null;
      tab.value = 'changes';
      saveDraft();
    }
    function optionsText(options) {
      if (!options || typeof options !== 'object') return '';
      var parts = [];
      Object.keys(options).forEach(function (k) {
        var item = options[k];
        parts.push(k);
        if (item && typeof item === 'object') {
          parts.push(String(item.value ?? ''), text(item.title || item.label));
          if (!item.label && !item.title) parts.push(optionsText(item.options || item));
        } else parts.push(text(item));
      });
      return parts.join(' ');
    }

    // 路径与后端错误键一致。分组选项共用父对象，重复器按行，手风琴按面板。
    function indexFields() {
      var result = [];
      function walk(section, field, value, path, parent, level, rootId, shown) {
        if (level > 12 || !safeId(field.id) || field.type === 'hidden') return;
        var label = text(field.title || field.label || field.id);
        var desc = text(field.desc || field.subtitle || '');
        var current = writable(rootId) && ['string', 'number'].includes(typeof value) ? String(value) : '';
        var terms = [label, desc, parent, field.id, optionsText(field.options), current].join(' ').toLowerCase();
        result.push({ id: rootId, path: path, label: label, desc: desc, parent: parent, terms: terms,
          icon: field.icon || section.icon, sectionId: section.id, shown: shown });
        function children(list, data, prefix, title) {
          var fields = Array.isArray(list) ? list : [];
          var values = Object.assign({}, data || {});
          fields.forEach(function (child) { if (!own(values, child.id)) values[child.id] = child.default ?? ''; });
          fields.forEach(function (child) {
            if (!child.id || child.disabled || (child.eva_dependency && !dependency(child.eva_dependency.visible, values))) return;
            walk(section, child, values[child.id], prefix + '/' + encode(child.id), parent + ' / ' + label + title,
              level + 1, rootId, shown);
          });
        }
        var fields = field.fields || field.items;
        if (field.type === 'group' || field.type === 'fieldset') children(fields, value, path, '');
        if (field.type === 'repeater' && Array.isArray(value)) {
          value.forEach(function (row, i) { children(fields, row, path + '/' + i, ' · 第 ' + (i + 1) + ' 项'); });
        }
        if (field.type === 'tabbed') {
          (field.tabs || []).forEach(function (t) { if (!t.disabled) children(t.fields, value, path, ' / ' + text(t.title || t.label)); });
        }
        if (field.type === 'accordion') {
          (field.sections || []).forEach(function (p, i) {
            var k = String(p.id != null && p.id !== '' ? p.id : p.key ?? i);
            if (p.disabled || (p.eva_dependency && !dependency(p.eva_dependency.visible, value || {}))) return;
            children(p.fields, value?.[k], path + '/' + encode(k), ' / ' + text(p.title));
          });
        }
      }
      sections.forEach(function (section) {
        (section.fields || []).forEach(function (f) {
          if (inertTypes.includes(f.type) || !f.id) return;
          walk(section, f, model[f.id], f.id, text(section.title), 0, f.id, visible(f));
        });
      });
      return result;
    }
    var index = Vue.computed(indexFields);
    function search(query) {
      var q = query.trim().toLowerCase();
      if (!q) return [];
      var words = q.split(/\s+/);
      return index.value.filter(function (r) {
        return r.shown && words.every(function (word) { return r.terms.includes(word); });
      }).sort(function (a, b) {
        function rank(r) { return (r.label.toLowerCase().includes(q) ? 2 : 0) + Number(stars.value.includes(r.id)); }
        return rank(b) - rank(a);
      });
    }
    var issues = Vue.computed(function () {
      return Object.keys(errors).map(function (path) {
        var hit = index.value.find(function (item) { return item.path === path; });
        return { path: path, title: hit ? hit.parent + ' / ' + hit.label : path, message: errors[path] };
      });
    });

    function locate(path, reason) {
      var id = String(path).split('/')[0], meta = roots.get(id);
      var item = index.value.find(function (r) { return r.path === path; });
      var section = item?.sectionId || meta?.section.id;
      if (!section) return;
      close();
      visit(id);
      clearTimeout(focusTimer);
      clearTimeout(fieldTimer);
      Promise.resolve(navigate(section)).then(function (ok) {
        if (disposed || ok === false) return;
        target.value = { path: path, reason: reason || 'search', token: Date.now() };
        var request = target.value;
        var attempts = 0;
        function focus() {
          if (disposed || target.value !== request || !page.value) return;
          var root = Array.from(page.value.querySelectorAll('[data-eva-field-id]')).find(function (node) { return node.dataset.evaFieldId === id; });
          var el = path === id ? root : root && Array.from(root.querySelectorAll('[data-eva-field-path]')).find(function (node) { return node.dataset.evaFieldPath === path; });
          if ((!el || !el.getClientRects().length) && ++attempts < 18) {
            focusTimer = setTimeout(focus, 40);
            return;
          }
          if (!el || !el.getClientRects().length) {
            el = root;
            saves.notify('warning', '该项当前未显示，请检查上级开关或分组', 3500);
          }
          if (!el) return;
          focused.value = id;
          fieldTimer = setTimeout(function () { focused.value = ''; }, 2200);
          var control = Array.from(el.querySelectorAll('input:not([type=hidden]),textarea,select,button,[tabindex="0"]')).find(function (node) {
            return !node.disabled && !node.closest('.eva-field-tools,.eva-field-code') && node.getClientRects().length;
          });
          el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
          control?.focus({ preventScroll: true });
        }
        Vue.nextTick(focus);
      });
    }

    function requestSave(retry) {
      if (saves.saving.value) return;
      if (conflictIds.value.length && retry !== true) { show('status'); return; }
      if (document.activeElement?.matches('input[type=number]')) document.activeElement.blur();
      Vue.nextTick(async function () {
        await saves.saveOptions(retry === true);
        if (!disposed && (conflictIds.value.length || saves.failed.value.length)) show('status');
      });
    }
    function jobTitle(job) {
      return job.optionId ? (job.ids.map(label).slice(0, 3).join('、') + (job.ids.length > 3 ? ' 等 ' + job.ids.length + ' 项' : '') || job.optionId) : '导航菜单';
    }
    function previewTitle(id) { return sectionName(id) + ' / ' + label(id); }
    function jobStatus(job, id) {
      if (job.invalid.includes(id)) return '校验失败';
      if (job.state === 'invalid') return '已保存';
      return job.message;
    }
    return Vue.reactive({
      attach: function (el) { panel.value = el; }, tab: tab, show: show, close: close, preview: preview,
      label: label, print: print, previewTitle: previewTitle, changes: changes, base: base, canReset: canReset,
      reset: reset, cancelEdit: cancelEdit, undo: undo, undoLast: undoLast, applyPreview: applyPreview,
      notice, dismissNotice, retrying,
      discardDraft: discardDraft, restoreDraft: restoreDraft, drafts: drafts, storageIssue: storageIssue, syncError, uiError, retrySync,
      when: when, historyEntry: historyEntry, loadHistory: loadHistory, entries: entries, historyFirst: historyFirst,
      loading: loading, issue: issue, selectedGroup: selectedGroup, groupName: groupName, groups: saves.groups,
      stars: stars, recent: recent, star: star, visit: visit, search: search, locate: locate, focused: focused,
      issues: issues, alertCount: alertCount, failed: saves.failed, conflicts: conflictIds, reviewConflict: reviewConflict,
      mergeConflict: mergeConflict, jobs: saves.jobs, done: saves.done, jobTitle: jobTitle, jobStatus: jobStatus, requestSave: requestSave,
      tabs: { changes: '修改', favorites: '常用', drafts: '草稿', history: '历史', status: '保存结果' }
    });
  };
})(window.EvaApp = window.EvaApp || {});
