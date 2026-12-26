/* Shared Axios + REST transport. Existing field models retain their internal result shape. */
(function () {
  'use strict';
  var client = window.axios.create({ timeout: 20000 });
  function cfg() { return window.EvaFW && window.EvaFW.config || {}; }
  function restUrl(path) {
    var url = new URL(cfg().restUrl || '/wp-json/', location.href);
    if (url.searchParams.has('rest_route')) url.searchParams.set('rest_route', url.searchParams.get('rest_route').replace(/\/$/, '') + '/' + path);
    else url.pathname = url.pathname.replace(/\/$/, '') + '/' + path;
    return url.href;
  }
  function request(options) {
    options = Object.assign({}, options);
    var url = new URL(options.url, location.href);
    // Nonces are only attached to this site's REST requests, never external assets/services.
    if (url.origin === location.origin && options.rest !== false) {
      options.headers = Object.assign({ 'X-WP-Nonce': cfg().restNonce || '' }, options.headers || {});
    }
    delete options.rest;
    return client.request(options).catch(function (error) {
      if (window.axios.isCancel(error)) { error.name = 'AbortError'; }
      else if (error.response && error.response.data && error.response.data.message) error.message = error.response.data.message;
      throw error;
    });
  }
  function action(fields, options) {
    var data = {};
    if (typeof fields === 'string') fields = new URLSearchParams(fields);
    if (fields && typeof fields.forEach === 'function') fields.forEach(function (value, key) { data[key] = value; });
    else data = Object.assign({}, fields || {});
    var name = data.action, route = (cfg().restActions || {})[name];
    if (!route) return Promise.reject(new Error('Unknown REST action: ' + name));
    delete data.action; delete data.nonce;
    if (name === 'eva_fw_search_posts') data.resource = 'posts';
    ['values', 'value', 'structure_values', 'queries', 'items', 'removed_ids', 'assigned_locations', 'urls'].forEach(function (key) {
      if (typeof data[key] === 'string') {
        try { data[key] = JSON.parse(data[key]); } catch (_) { /* Server schema reports malformed data. */ }
      }
    });
    if (data.include_resources !== undefined) data.include_resources = data.include_resources === true || data.include_resources === '1';
    var config = Object.assign({}, options || {}, { url: route.url, method: route.method });
    config[route.method === 'GET' ? 'params' : 'data'] = data;
    return request(config).then(function (response) { return { success: true, data: response.data }; });
  }
  // 每个账号的界面偏好和每个设置页独立排队。仅发送改动项，失败时保留待同步操作。
  const streams = new Map();
  function stream(option = '') {
    const scope = cfg().preferenceScope;
    const name = 'eva.outbox.v1:' + scope + ':' + option + ':';
    if (streams.has(name)) return streams.get(name);
    let sending = false, timer, attempts = 0, batchSize = 80, pending = new Map(), refresh = false;
    // 单条校验失败的改动退出自动队列，仅为当前页面的手动重试保留一份。
    let rejected = null;
    const subscribers = new Set();
    const notify = (data, error) => subscribers.forEach(fn => fn(data, error));
    function restore() {
      try {
        Object.keys(localStorage).filter(k => k.startsWith(name)).forEach(k => {
          const row = JSON.parse(localStorage.getItem(k));
          if (!row || row.time < Date.now() - 604800000) { localStorage.removeItem(k); return; }
          if (!pending.has(k)) pending.set(k, row);
        });
      } catch (_) {}
    }
    function enqueue(change) {
      const id = name + JSON.stringify([change.op, change.id || (['star','recent','colors','recentColors'].includes(change.op) ? change.value : '')]);
      if (rejected?.[0] === id) rejected = null;
      const row = { change, time: Date.now(), tag: Math.random().toString(36).slice(2) };
      pending.delete(id);
      pending.set(id, row);
      try { localStorage.setItem(id, JSON.stringify(row)); } catch (_) {}
      schedule();
    }
    function schedule(delay = 110) {
      if (!timer) timer = setTimeout(send, delay);
    }
    async function send() {
      clearTimeout(timer); timer = null;
      if (sending || (!pending.size && !refresh) || !scope || scope !== cfg().preferenceScope) return;
      sending = true;
      refresh = false;
      const batch = [...pending.entries()].slice(0, batchSize);
      try {
        const { data } = await action({ action: 'eva_fw_preferences', option_id: option, scope,
          changes: batch.map(([,entry]) => entry.change) });
        for (const [id, entry] of batch) {
          if (pending.get(id) === entry) pending.delete(id);
          try {
            if (JSON.parse(localStorage.getItem(id))?.tag === entry.tag) localStorage.removeItem(id);
          } catch (_) {}
        }
        attempts = 0;
        if (!pending.size) {
          rejected = null;
          notify(data, '');
        }
        if (pending.size || refresh) schedule(0);
      } catch (error) {
        const status = error.response?.status;
        if (status === 400 || status === 413) {
          if (batch.length > 1) { batchSize = 1; schedule(0); return; }
          // 不自动重复提交无效数据，也不拿旧请求覆盖用户刚刚修改的值。
          if (batch.length && pending.get(batch[0][0]) === batch[0][1]) rejected = batch[0];
          for (const [id, entry] of batch) {
            if (pending.get(id) === entry) pending.delete(id);
            try { if (JSON.parse(localStorage.getItem(id))?.tag === entry.tag) localStorage.removeItem(id); } catch (_) {}
          }
          notify(null, error.message);
          if (pending.size) schedule();
        } else {
          refresh = true;
          notify(null, '账号同步暂时失败，联网后将重试。');
          if (++attempts <= 3) schedule(1000 * 2 ** attempts);
        }
      } finally { sending = false; }
    }
    const channel = {
      enqueue, subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
      pull() { refresh = true; schedule(0); },
      retry() {
        if (rejected) {
          const [id, entry] = rejected;
          rejected = null;
          if (!pending.has(id)) pending.set(id, entry);
        }
        clearTimeout(timer);
        timer = null;
        refresh = true;
        schedule(0);
      },
      flush: send
    };
    if (scope && cfg().restActions?.eva_fw_preferences) {
      restore();
      if (pending.size) schedule();
      window.addEventListener('online', channel.pull);
      window.addEventListener('pagehide', send);
    }
    streams.set(name, channel);
    return channel;
  }

  let ui, state;
  function personal() {
    if (!ui) {
      ui = stream();
      state = { ...cfg().preferences };
      ui.subscribe((data, error) => {
        if (data) state = { ...data };
        window.dispatchEvent(new CustomEvent('eva:account', { detail: { data, error } }));
      });
    }
    return ui;
  }
  // 老版本的全局浏览器键无法证明归属，必须主动导入。只补充账号尚未设置的项目。
  function localImport() {
    const rows = [];
    try {
      const legacy = {
        language: 'eva_i18n_lang', font: 'eva_fw_ui_font', role: 'eva_fw_builder_preview_role',
        opacity: 'eva_fw_panel_opacity'
      };
      for (const [op, key] of Object.entries(legacy)) {
        const value = localStorage.getItem(key);
        if (value && state[op] === undefined) rows.push({ op, value });
      }
      const icons = (localStorage.getItem('eva_fw_iconfont_svg_url') || '').split(/[\n,]+/)
        .map(url => url.trim().replace(/^(?:http:)?\/\//, 'https://')).filter(officialIcon);
      if (icons.length && state.icons === undefined) rows.push({ op: 'icons', value: icons.slice(0,20) });
      const palette = JSON.parse(localStorage.getItem('eva.colors.v1:' + String(cfg().restUrl || location.origin).split('?')[0] + ':'));
      for (const [op, key] of [['colors','favorites'],['recentColors','recent']]) {
        if (state[op] === undefined && Array.isArray(palette?.[key])) {
          for (const value of palette[key].slice(0,12).reverse()) rows.push({ op, value });
        }
      }
    } catch (_) {}
    return rows;
  }
  function officialIcon(url) { return /^https:\/\/at\.alicdn\.com\/t\/(?:c\/)?font_[a-zA-Z0-9_-]+\.js$/.test(url); }
  window.EvaAccount = {
    officialIcon,
    hasLocal() { personal(); return localImport().length > 0; },
    importLocal() {
      const rows = localImport();
      if (!rows.length || !window.confirm('将旧浏览器中的颜色、图标库及界面偏好补充到当前账号？请确认这些记录属于你。已有设置保留，刷新后生效。')) return;
      rows.forEach(row => window.EvaAccount.save(row.op, row.value));
    },
    stream,
    read(key, fallback) {
      personal();
      return state[key] ?? fallback;
    },
    save(op, value, opts = {}) {
      const channel = personal();
      if (op === 'colors' || op === 'recentColors') {
        const rows = (state[op] || []).filter(color => color !== value);
        if (!opts.remove) rows.unshift(value);
        state[op] = rows.slice(0, op === 'colors' ? 12 : 8);
      } else state[op] = value;
      channel.enqueue({ op, value, ...opts });
    },
    retry() { personal().retry(); }
  };

  window.EvaApi = { action: action, request: request, rest: function (path, options) { return request(Object.assign({}, options || {}, { url: restUrl(path) })); } };
})();
