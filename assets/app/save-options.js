/** 设置和菜单共享一次保存进度。每个设置容器拥有独立版本、错误和重试状态。 */
(function (app) {
  'use strict';
  app.saveOptions = function (cfg, optionId, model, savedSnapshot, manualSaves, fieldErrors, clearErrors, focusError, isDirty) {
    var saving = Vue.ref(false);
    var saveMsg = Vue.ref('');
    var saveType = Vue.ref('info');
    var jobs = Vue.ref([]);
    var conflicts = Vue.reactive({});
    var timer, disposed = false;
    var definitions = cfg.saveGroups && cfg.saveGroups.length ? cfg.saveGroups : [{ optionId: optionId, fieldIds: Object.keys(model) }];
    var groups = definitions.map(function (group) {
      return Object.assign({}, group, { fieldIds: definitions.length === 1 ? Object.keys(model) : group.fieldIds });
    });
    var done = Vue.computed(function () { return jobs.value.filter(function (j) { return j.state !== 'pending'; }).length; });
    var failed = Vue.computed(function () { return jobs.value.filter(function (j) { return j.state === 'failed'; }); });

    function equal(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
    function dismissSave() {
      window.clearTimeout(timer);
      saveMsg.value = '';
    }
    function notify(type, message, duration) {
      if (disposed) return;
      dismissSave();
      saveType.value = type;
      saveMsg.value = message;
      if (duration) timer = window.setTimeout(dismissSave, duration);
    }

    function receive(group, data, submitted, snapshot, job) {
      var errors = data.errors || {};
      var invalid = new Set(Object.keys(errors).map(function (path) { return path.split('/')[0]; }));
      Object.keys(fieldErrors).forEach(function (path) {
        if (group.fieldIds.includes(path.split('/')[0])) delete fieldErrors[path];
      });
      group.fieldIds.forEach(function (id) {
        var present = Object.prototype.hasOwnProperty.call(data.values, id);
        if (invalid.has(id)) {
          // 错误项不覆盖编辑稿。没有历史值时也不能把提交失败的输入标记为已保存。
          if (present) snapshot[id] = data.values[id];
          return;
        }
        var saved = present ? data.values[id] : submitted[id];
        snapshot[id] = saved;
        if (equal(model[id], submitted[id])) model[id] = saved;
      });
      Object.keys(errors).forEach(function (path) {
        var id = path.split('/')[0];
        if (equal(model[id], submitted[id])) fieldErrors[path] = errors[path];
      });
      if (data.revision) group.revision = data.revision;
      job.invalid = Array.from(invalid);
      job.state = invalid.size ? 'invalid' : 'saved';
      job.message = invalid.size ? invalid.size + ' 项未通过校验，输入已保留' : '已保存';
    }

    async function run(job, group, participant, submitted, snapshot) {
      try {
        if (participant) {
          await participant.save();
          job.state = 'saved';
          job.message = '已保存';
          return;
        }
        var values = Object.create(null);
        group.fieldIds.forEach(function (id) { values[id] = submitted[id]; });
        var params = { action: 'eva_fw_save_options', nonce: cfg.nonce || '', option_id: group.optionId, values: values };
        if (group.revision) params.revision = group.revision;
        var response = await window.EvaApi.action(params);
        if (disposed) return;
        if (!response?.success || !response.data?.values || typeof response.data.values !== 'object') {
          throw new Error(response?.data?.msg || '未收到有效响应');
        }
        receive(group, response.data, submitted, snapshot, job);
      } catch (error) {
        if (disposed) return;
        var status = error?.response?.status;
        var details = error?.response?.data?.data?.details;
        if (status === 409 && group && details?.revision && details.values) {
          conflicts[group.optionId] = { revision: details.revision, values: details.values };
          job.state = 'conflict';
          job.message = '其他窗口已更新，请核对差异';
          return;
        }
        job.state = 'failed';
        job.message = status === 401 || status === 403 ? '请检查登录状态和保存权限' :
          error?.response?.data?.message || error?.message || '网络异常，请重试';
      }
    }

    async function saveOptions(retry) {
      if (saving.value || disposed) return;
      var submitted = JSON.parse(JSON.stringify(model));
      if (retry === true && !failed.value.length) return;
      var snapshot = JSON.parse(savedSnapshot.value);
      var only = retry === true ? new Set(failed.value.map(function (job) { return job.key; })) : null;
      var tasks = [];
      function enqueue(key, group, participant, ids) {
        if (only && !only.has(key)) return;
        // 重试范围限于失败的容器，不重发已经成功的分组。
        var job = Vue.reactive({ key: key, optionId: group?.optionId, ids: ids, invalid: [], state: 'pending', message: '正在保存' });
        tasks.push({ job: job, group: group, participant: participant });
      }
      groups.forEach(function (group) {
        var ids = group.fieldIds.filter(function (id) { return !equal(submitted[id], snapshot[id]); });
        if (ids.length && !conflicts[group.optionId]) enqueue('options:' + group.optionId, group, null, ids);
      });
      manualSaves.forEach(function (participant, key) {
        if (participant.isDirty()) enqueue('manual:' + key, null, participant, []);
      });
      if (!tasks.length) {
        if (Object.keys(conflicts).length) notify('warning', '请先在设置管理中核对版本冲突', 5000);
        return;
      }
      saving.value = true;
      var next = tasks.map(function (task) { return task.job; });
      jobs.value = only ? jobs.value.filter(function (j) { return !only.has(j.key); }).concat(next) : next;
      notify('info', '正在保存…');
      try {
        await Promise.all(tasks.map(function (task) { return run(task.job, task.group, task.participant, submitted, snapshot); }));
        if (disposed) return;
        savedSnapshot.value = JSON.stringify(snapshot);
        var errors = Object.keys(fieldErrors);
        if (errors.length) focusError(fieldErrors);
        if (Object.keys(conflicts).length) notify('warning', '检测到新版设置，请核对差异后保存', 6500);
        else if (failed.value.length) notify('error', failed.value.length + ' 组保存失败，可在设置管理中重试', 6500);
        else if (errors.length) notify('warning', errors.length + ' 项校验失败，输入已保留', 6000);
        else if (isDirty?.value) notify('warning', '已保存本次提交，仍有后续修改', 4500);
        else notify('success', '设置已保存', 3000);
      } finally {
        saving.value = false;
      }
    }

    Vue.onBeforeUnmount(function () { disposed = true; window.clearTimeout(timer); });
    Vue.watch(isDirty, function (dirty) {
      if (dirty && saveType.value === 'success') dismissSave();
    });
    return { saving: saving, saveMsg: saveMsg, saveType: saveType, dismissSave: dismissSave, saveOptions: saveOptions,
      notify: notify, jobs: jobs, done: done, failed: failed, conflicts: conflicts, groups: groups };
  };
})(window.EvaApp = window.EvaApp || {});
