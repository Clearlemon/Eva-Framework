(function () {
  var browsing = new URLSearchParams(window.location.search).get('eva_builder_mode') === 'preview';
  document.body.classList.add('eva-builder-preview');
  document.body.classList.toggle('eva-builder-editing', !browsing);

  var menuState = { active: false, location: '', dragging: false, target: '' };
  var selectedStructure = '';
  var widgetState = { active: false, area: '', dragging: false, target: '' };
  var widgetMarker = null;
  var slotState = { active: '', dragging: false, target: '', index: -1, uid: '', labels: {} };
  var insertMarker = null;
  var slotMotions = new Map();
  var moduleExits = new Set();
  var slotMotion = { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' };
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // 组件和小工具共用插入占位。只在参照节点改变时移动它，避免重复触发进场效果。
  function placeInsertSpace(marker, parent, anchor) {
    if (!parent) {
      if (marker) marker.remove();
      return null;
    }
    if (!marker) {
      marker = document.createElement('div');
      marker.className = 'eva-builder-insert-space';
      marker.setAttribute('aria-hidden', 'true');
      marker.textContent = '松开插入';
    }
    if (marker.parentElement !== parent || marker.nextElementSibling !== anchor) {
      parent.insertBefore(marker, anchor);
    }
    return marker;
  }

  function updateInsertMarker() {
    var slot = slotState.dragging && slotState.index >= 0 && slotState.target && ensureSlot(slotState.target);
    var anchor = slot && slotState.before ? slotModule(slot, slotState.before) : null;
    if (slot && slotState.before && !anchor) slot = null;
    insertMarker = placeInsertSpace(insertMarker, slot, anchor);
    if (insertMarker) insertMarker.dataset.evaModuleInsert = String(slotState.index);
  }

  window.addEventListener('pagehide', function () {
    slotState.dragging = false;
    updateInsertMarker();
    updateWidgetMarker(null);
    clearPreviewMotion();
  });
  var appliedSlotHtml = new WeakMap();
  var modulePointer = null;
  var suppressModuleClickUntil = 0;
  var previewLinkSelector = 'a[href], area[href], a[xlink\\:href]';

  function postModulePointer(phase, pointer) {
    window.parent.postMessage({ type: 'eva-builder-module-drag', phase: phase, uid: pointer.uid, x: pointer.x, y: pointer.y }, window.location.origin);
  }

  function finishModulePointer(phase, notify) {
    var pointer = modulePointer;
    if (!pointer) { return; }
    modulePointer = null;
    if (pointer.active) { suppressModuleClickUntil = Date.now() + 500; }
    if (pointer.handle.hasPointerCapture(pointer.id)) { pointer.handle.releasePointerCapture(pointer.id); }
    if (notify && pointer.active) { postModulePointer(phase, pointer); }
  }

  // 指针捕获期间部分浏览器仍把滚轮送到 iframe，交给外层与组件库共用同一套滚动逻辑。
  function forwardModuleWheel(event) {
    if (!modulePointer?.active || event.ctrlKey || event.metaKey || !event.deltaY) return;
    event.preventDefault();
    window.parent.postMessage({
      type: 'eva-builder-module-drag', phase: 'wheel', uid: modulePointer.uid,
      x: modulePointer.x, y: modulePointer.y, deltaMode: event.deltaMode, deltaY: event.deltaY
    }, window.location.origin);
  }

  document.addEventListener('pointerdown', function (event) {
    if (browsing) { return; }
    var handle = event.target.closest('[data-eva-builder-drag-handle]');
    var module = handle && handle.closest('[data-eva-builder-module]');
    if (!module || event.button !== 0 || !event.isPrimary) { return; }
    event.preventDefault();
    event.stopPropagation();
    finishModulePointer('cancel', true);
    handle.focus({ preventScroll: true });
    modulePointer = { id: event.pointerId, handle: handle, uid: module.getAttribute('data-eva-builder-module'), startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false };
    handle.setPointerCapture(event.pointerId);
  }, true);

  document.addEventListener('pointermove', function (event) {
    var pointer = modulePointer;
    if (!pointer || event.pointerId !== pointer.id) { return; }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    // 轻点手柄仍然只选中组件，移动超过 6px 才进入跨插槽拖动。
    if (!pointer.active && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) < 6) { return; }
    event.preventDefault();
    event.stopPropagation();
    var phase = pointer.active ? 'move' : 'start';
    pointer.active = true;
    postModulePointer(phase, pointer);
  }, true);

  document.addEventListener('pointerup', function (event) {
    if (!modulePointer || event.pointerId !== modulePointer.id) { return; }
    modulePointer.x = event.clientX;
    modulePointer.y = event.clientY;
    if (modulePointer.active) { event.preventDefault(); event.stopPropagation(); }
    finishModulePointer('drop', true);
  }, true);

  function cancelModulePointer(event) {
    if (modulePointer && (event.pointerId === undefined || event.pointerId === modulePointer.id)) { finishModulePointer('cancel', true); }
  }
  document.addEventListener('pointercancel', cancelModulePointer, true);
  document.addEventListener('lostpointercapture', cancelModulePointer, true);
  window.addEventListener('blur', cancelModulePointer);
  window.addEventListener('pagehide', cancelModulePointer);
  document.addEventListener('dragstart', function (event) {
    if (!browsing && event.target.closest('[data-eva-builder-module]')) { event.preventDefault(); }
  }, true);

  // 空区域始终显示名称；当前命中区域与真正投放使用同一套坐标判定。
  function updateSlots() {
    var showSlotSelection = !slotState.dragging && !widgetState.dragging && !selectedStructure && !document.querySelector('.eva-builder-preview-module.is-selected');
    document.body.classList.toggle('eva-builder-module-dragging', slotState.dragging);
    document.querySelectorAll('[data-eva-builder-slot]').forEach(function (node) {
      var id = node.getAttribute('data-eva-builder-slot');
      node.setAttribute('data-eva-builder-slot-title', slotState.labels[id] || id);
      node.classList.toggle('eva-builder-slot-selected', showSlotSelection && id === slotState.active);
      node.classList.toggle('eva-builder-slot-drop-target', slotState.dragging && id === slotState.target);
    });
    document.querySelectorAll('[data-eva-builder-module]').forEach(function (node) {
      node.classList.toggle('eva-builder-module-moving', slotState.dragging && node.getAttribute('data-eva-builder-module') === slotState.uid);
    });
    updateInsertMarker();
  }

  var observedMenuLabels = new WeakSet();
  var menuLabelObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(function (entries) {
    entries.forEach(function (entry) {
      var node = entry.target.closest('[data-eva-menu-empty]');
      if (node) { updateMenuLabel(node); }
    });
  }) : null;

  function updateMenuLabel(node) {
    var label = node.querySelector('.eva-builder-menu-empty-label');
    var text = label && label.firstElementChild;
    if (!text) { return; }
    var distance = Math.max(0, text.scrollWidth - label.clientWidth);
    node.classList.toggle('eva-builder-menu-label-overflow', distance > 1);
    node.style.setProperty('--eva-menu-marquee-distance', -distance + 'px');
    node.style.setProperty('--eva-menu-marquee-duration', Math.max(3, distance / 30 + 1) + 's');
    if (menuLabelObserver && !observedMenuLabels.has(label)) {
      observedMenuLabels.add(label);
      menuLabelObserver.observe(label);
    }
  }

  window.addEventListener('resize', function () {
    document.querySelectorAll('[data-eva-menu-empty]').forEach(updateMenuLabel);
  });

  // 在实际插入处为新卡片留出空间，不改动现有卡片的边框、阴影或实例数据。
  function updateWidgetMarker(zone) {
    var before = widgetState.before || '';
    var anchor = zone && before ? zone.querySelector('[data-eva-widget-id="' + CSS.escape(before) + '"]') : null;
    while (anchor && anchor.parentElement !== zone) anchor = anchor.parentElement;
    if (before && !anchor) zone = null;
    widgetMarker = placeInsertSpace(widgetMarker, zone, anchor);
    if (widgetMarker) widgetMarker.dataset.evaWidgetInsert = before;
  }

  function updateWidgetAreas() {
    document.body.classList.toggle('eva-builder-widget-mode', widgetState.active);
    document.body.classList.toggle('eva-builder-widget-dragging', widgetState.dragging);
    var destination = null;
    document.querySelectorAll('[data-eva-widget-area]').forEach(function (node) {
      var id = node.getAttribute('data-eva-widget-area');
      var active = widgetState.active && id === widgetState.area;
      node.classList.toggle('eva-builder-widget-selected', active && !widgetState.dragging && !widgetState.widget);
      var dropping = widgetState.dragging && id === widgetState.target;
      if (dropping && !destination) destination = node;
      node.classList.toggle('eva-builder-widget-drop-target', dropping);
      node.setAttribute('tabindex', widgetState.active ? '0' : '-1');
      node.querySelectorAll('[data-eva-widget-id]').forEach(function (item) {
        item.classList.toggle('eva-builder-widget-current', active && !widgetState.dragging && item.dataset.evaWidgetId === widgetState.widget);
        item.tabIndex = widgetState.active ? 0 : -1;
      });
    });
    updateWidgetMarker(destination);
  }

  function selectWidget(event, area) {
    cancelPreviewNavigation(event);
    var item = event.target.closest('[data-eva-widget-id]');
    widgetState.area = area.dataset.evaWidgetArea;
    widgetState.widget = item ? item.dataset.evaWidgetId : '';
    updateWidgetAreas();
    window.parent.postMessage({ type: 'eva-builder-widget-area-select', area: widgetState.area, widget: widgetState.widget }, window.location.origin);
  }

  function updateStructures() {
    document.querySelectorAll('[data-eva-builder-structure]').forEach(function (node) {
      node.classList.toggle('eva-builder-structure-selected', node.getAttribute('data-eva-builder-structure') === selectedStructure);
      node.setAttribute('tabindex', '0');
    });
  }

  function selectStructure(node) {
    selectedStructure = node.getAttribute('data-eva-builder-structure') || '';
    setSelected('');
    updateStructures();
    window.parent.postMessage({ type: 'eva-builder-structure-select', id: selectedStructure }, window.location.origin);
  }

  function updateMenuLocations() {
    document.body.classList.toggle('eva-builder-menu-mode', menuState.active);
    document.body.classList.toggle('eva-builder-menu-dragging', menuState.dragging);
    document.querySelectorAll('[data-eva-menu-location]').forEach(function (node) {
      var id = node.getAttribute('data-eva-menu-location');
      node.classList.toggle('eva-builder-menu-selected', menuState.active && id === menuState.location);
      node.classList.toggle('eva-builder-menu-drop-target', menuState.dragging && id === menuState.target);
      if (node.hasAttribute('data-eva-menu-empty')) {
        updateMenuLabel(node);
        node.setAttribute('role', 'button');
        node.setAttribute('aria-label', '选择菜单位置：' + node.getAttribute('data-eva-menu-label'));
        node.setAttribute('tabindex', menuState.active ? '0' : '-1');
      }
    });
  }

  function selectMenuLocation(node) {
    var id = node.getAttribute('data-eva-menu-location') || '';
    if (!id) { return; }
    menuState.location = id;
    updateMenuLocations();
    window.parent.postMessage({ type: 'eva-builder-menu-location-select', location: id }, window.location.origin);
  }

  function ensureSlot(id) {
    var el = document.querySelector('[data-eva-builder-slot="' + id + '"]');
    return el;
  }

  function slotModule(target, uid) {
    return Array.from(target.children).find(function (node) {
      return node.getAttribute('data-eva-builder-module') === uid;
    });
  }

  function clearSlotMotion(slot) {
    var state = slotMotions.get(slot);
    if (!state) { return; }
    slotMotions.delete(slot);
    if (state.target) { state.target.classList.remove('eva-builder-slot-resizing'); }
    state.animations.forEach(function (animation) { animation.cancel(); });
  }

  function clearModuleExit(state) {
    moduleExits.delete(state);
    state.layer.remove();
    state.animation.cancel();
  }

  function clearPreviewMotion() {
    slotMotions.forEach(function (_, slot) { clearSlotMotion(slot); });
    moduleExits.forEach(clearModuleExit);
  }

  if (reducedMotion.addEventListener) {
    reducedMotion.addEventListener('change', function (event) { if (event.matches) { clearPreviewMotion(); } });
  }

  function applySlotHtml(slot, html, requestedUid, transitions) {
    var target = ensureSlot(slot);
    if (!target) {
      if (requestedUid) {
        clearSlotMotion(slot);
        slotMotions.set(slot, { insertionUid: requestedUid, target: null, animations: [] });
      }
      return;
    }
    // Vue/Flickity 会增强已渲染 DOM；相同服务端内容不能因此重复重建。
    if (target.innerHTML === html || appliedSlotHtml.get(target) === html) { return; }
    var state = slotMotions.get(slot);
    var uid = requestedUid === undefined ? state && state.insertionUid : requestedUid;
    if (uid) {
      var previous = slotModule(target, uid);
      transitions.push({
        slot: slot,
        uid: uid,
        height: target.getBoundingClientRect().height,
        opacity: previous ? Number(getComputedStyle(previous).opacity) : 0
      });
      clearSlotMotion(slot);
    }
    target.innerHTML = html;
    appliedSlotHtml.set(target, html);
  }

  function animateSlotHeight(target, previousHeight) {
    var difference = previousHeight - target.getBoundingClientRect().height;
    var height = parseFloat(getComputedStyle(target).height);
    if (Math.abs(difference) <= 1 || !Number.isFinite(height)) { return null; }
    target.classList.add('eva-builder-slot-resizing');
    var animation = target.animate([{ height: Math.max(0, height + difference) + 'px' }, { height: height + 'px' }], slotMotion);
    animation.onfinish = function () { target.classList.remove('eva-builder-slot-resizing'); };
    return animation;
  }

  function trackSlotMotion(slot, target, animations, insertionUid, pending) {
    if (!pending && !animations.length) { return; }
    var state = { insertionUid: insertionUid, target: target, animations: animations };
    slotMotions.set(slot, state);
    if (!pending) {
      Promise.allSettled(animations.map(function (animation) { return animation.finished; })).then(function () {
        if (slotMotions.get(slot) === state) { clearSlotMotion(slot); }
      });
    }
  }

  function animateSlotInsertion(change) {
    var target = ensureSlot(change.slot);
    var module = target && slotModule(target, change.uid);
    if (!module || !target.getClientRects().length) { return; }

    var animations = [];
    var resize = animateSlotHeight(target, change.height);
    if (resize) { animations.push(resize); }
    if (change.opacity < 1) {
      animations.push(module.animate([{ opacity: change.opacity }, { opacity: 1 }], slotMotion));
    }
    // 即时预览期间保留插入记录，正式 HTML 替换时从当前高度和透明度接续。
    trackSlotMotion(change.slot, target, animations, change.uid, module.classList.contains('is-pending'));
  }

  function measureRemovalLayout(slot, removedUid) {
    var target = ensureSlot(slot);
    if (!target || !target.getClientRects().length) { return null; }
    var bounds = target.getBoundingClientRect();
    var positions = new Map();
    var leaving = null;
    Array.from(target.children).forEach(function (module) {
      var uid = module.getAttribute('data-eva-builder-module');
      if (!uid) { return; }
      var rect = module.getBoundingClientRect();
      if (uid === removedUid) {
        leaving = { node: module, bounds: rect, opacity: Number(getComputedStyle(module).opacity) };
      } else {
        positions.set(uid, rect.top - bounds.top);
      }
    });
    return { slot: slot, target: target, first: target.firstElementChild, height: bounds.height, positions: positions, leaving: leaving };
  }

  // 旧组件脱离布局后再淡出，后台返回的新 HTML 可以照常更新。
  function fadeRemovedModule(leaving) {
    if (leaving.node.isConnected || !leaving.opacity || leaving.bounds.bottom <= 0 || leaving.bounds.top >= window.innerHeight) { return; }
    var layer = document.createElement('div');
    layer.className = 'eva-builder-preview-exit';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    layer.style.top = leaving.bounds.top + 'px';
    layer.style.left = leaving.bounds.left + 'px';
    layer.style.width = leaving.bounds.width + 'px';

    // 退场元素移除标识，定位和选中继续使用最新画布。
    var selectors = '[data-eva-builder-module], [data-eva-builder-slot], [id]';
    [leaving.node].concat(Array.from(leaving.node.querySelectorAll(selectors))).forEach(function (node) {
      node.removeAttribute('data-eva-builder-module');
      node.removeAttribute('data-eva-builder-slot');
      node.removeAttribute('id');
      node.classList.remove('is-selected');
    });
    layer.appendChild(leaving.node);
    document.body.appendChild(layer);

    var animation = layer.animate([{ opacity: leaving.opacity }, { opacity: 0, transform: 'translateY(-4px)' }], {
      duration: 175, easing: 'ease-out', fill: 'both'
    });
    var state = { layer: layer, animation: animation };
    moduleExits.add(state);
    animation.onfinish = function () { clearModuleExit(state); };
  }

  function animateSlotRemoval(change) {
    var target = ensureSlot(change.slot);
    if (target === change.target && target.firstElementChild === change.first) { return; }
    clearSlotMotion(change.slot);
    if (change.leaving) { fadeRemovedModule(change.leaving); }
    if (!target || !target.getClientRects().length) { return; }

    var animations = [];
    var top = target.getBoundingClientRect().top;
    Array.from(target.children).forEach(function (module) {
      var previousTop = change.positions.get(module.getAttribute('data-eva-builder-module'));
      if (previousTop === undefined) { return; }
      var distance = previousTop - (module.getBoundingClientRect().top - top);
      if (Math.abs(distance) > 1) {
        animations.push(module.animate([{ translate: '0 ' + distance + 'px' }, { translate: '0 0px' }], slotMotion));
      }
    });
    var resize = animateSlotHeight(target, change.height);
    if (resize) { animations.push(resize); }
    trackSlotMotion(change.slot, target, animations);
  }

  // 定位到标签内部的区域时，同时打开它所在的标签。
  function revealLayoutArea(target) {
    var area = target && target.closest('[data-eva-layout-tab]');
    while (area) {
      var control = document.getElementById(area.getAttribute('data-eva-layout-tab'));
      if (control) { control.checked = true; }
      area = area.parentElement.closest('[data-eva-layout-tab]');
    }
  }

  function findStructure(id) {
    return Array.from(document.querySelectorAll('[data-eva-builder-structure]')).find(function (node) {
      return node.getAttribute('data-eva-builder-structure') === id;
    });
  }

  function locatePreviewTarget(target) {
    if (!target) { return; }
    var anchor = target;
    // 预览模式中的空 Slot 没有可滚动的盒子，使用同一位置之后的内容作锚点。
    while (anchor && !anchor.getClientRects().length) {
      anchor = anchor.nextElementSibling;
    }
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    (anchor || target.parentElement).scrollIntoView({
      block: anchor ? 'start' : 'end',
      inline: 'nearest',
      behavior: reduceMotion ? 'instant' : 'smooth'
    });
  }

  function setSelected(uid) {
    document.querySelectorAll('.eva-builder-preview-module.is-selected').forEach(function (el) {
      el.classList.remove('is-selected');
    });
    var active = uid ? document.querySelector('[data-eva-builder-module="' + uid + '"]') : null;
    if (active) { active.classList.add('is-selected'); }
    updateSlots();
  }

  function quickButton(action, field) {
    var button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-eva-builder-action', action);
    button.setAttribute('data-eva-builder-quick-type', field.type);
    if (field.id) { button.setAttribute('data-eva-builder-quick-field', field.id); }
    if (field.glyph) { button.setAttribute('data-eva-builder-quick-glyph', field.glyph); }
    button.setAttribute('aria-label', field.label);
    button.setAttribute('aria-haspopup', 'dialog');
    button.title = field.label;
    return button;
  }

  var observedQuickTools = new Set();
  var quickToolsObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.target.isConnected) fitQuickTools(entry.target, entry.contentRect.width);
      else unobserveQuickTools(entry.target);
    });
  }) : null;

  function fitQuickTools(group, width) {
    var direct = group.firstElementChild;
    var more = group.lastElementChild;
    if (!direct || direct === more || !group.isConnected) return;
    var style = getComputedStyle(group);
    var size = parseFloat(style.getPropertyValue('--eva-builder-tool-size')) || 26;
    var gap = parseFloat(style.columnGap) || 0;
    var count = direct.children.length;
    var capacity = Math.floor((width + gap) / (size + gap));
    var hasOverflow = capacity < count;
    var visible = hasOverflow ? Math.max(0, capacity - 1) : count;
    if (group._evaVisibleFields === visible) return;
    group._evaVisibleFields = visible;
    direct.hidden = visible === 0;
    more.hidden = !hasOverflow;
    Array.from(direct.children).forEach(function (button, index) {
      button.hidden = index >= visible;
    });
  }

  function unobserveQuickTools(group) {
    if (observedQuickTools.delete(group)) quickToolsObserver.unobserve(group);
  }

  function renderQuickTools(toolbar, fields, open) {
    var group = toolbar.querySelector(':scope > .eva-builder-preview-shortcuts');
    if (!fields || !fields.length) {
      if (group) {
        unobserveQuickTools(group);
        group.remove();
      }
      return;
    }
    if (!group) {
      group = document.createElement('div');
      group.className = 'eva-builder-preview-shortcuts';
      toolbar.insertBefore(group, toolbar.querySelector('.eva-builder-preview-tools'));
    }
    if (quickToolsObserver && !observedQuickTools.has(group)) {
      observedQuickTools.add(group);
      quickToolsObserver.observe(group);
    }
    var signature = JSON.stringify(fields);
    if (group._evaFields !== signature) {
      var direct = document.createElement('div');
      direct.className = 'eva-builder-preview-quick-fields';
      direct.hidden = true;
      fields.forEach(function (field) {
        direct.appendChild(quickButton('quick-field', field));
      });
      group.replaceChildren(direct, quickButton('quick-settings', { label: '更多快捷设置', type: 'settings' }));
      group._evaFields = signature;
      group._evaVisibleFields = null;
      if (quickToolsObserver) fitQuickTools(group, group.clientWidth);
    }
    group.querySelectorAll('button').forEach(function (button) {
      var compact = button.getAttribute('data-eva-builder-action') === 'quick-settings';
      var expanded = open && open.compact === compact && (compact || open.field === button.getAttribute('data-eva-builder-quick-field'));
      var value = expanded ? 'true' : 'false';
      if (button.getAttribute('aria-expanded') !== value) { button.setAttribute('aria-expanded', value); }
    });
  }

  // 可用入口随各组件的工具栏显示，打开状态只归属触发字段编辑的组件。
  function syncQuickTools(fieldsByUid, open) {
    observedQuickTools.forEach(function (group) {
      if (!group.isConnected) unobserveQuickTools(group);
    });
    document.querySelectorAll('[data-eva-builder-module] > .eva-builder-preview-toolbar').forEach(function (toolbar) {
      var uid = toolbar.parentElement.getAttribute('data-eva-builder-module');
      var fields = Object.prototype.hasOwnProperty.call(fieldsByUid, uid) ? fieldsByUid[uid] : null;
      renderQuickTools(toolbar, fields, open && open.uid === uid ? open : null);
    });
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== window.location.origin || event.source !== window.parent || !event.data) { return; }
    if (event.data.type === 'eva-builder-preview-locate') {
      if (event.data.kind === 'widget') {
        var widget = document.querySelector('[data-eva-widget-id="' + CSS.escape(event.data.id) + '"]');
        if (widget) {
          revealLayoutArea(widget);
          widget.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
        }
        return;
      }
      var target = event.data.kind === 'slot' ? ensureSlot(event.data.id) : findStructure(event.data.id);
      revealLayoutArea(target);
      locatePreviewTarget(target);
      return;
    }
    if (event.data.type === 'eva-builder-widget-html') {
      var data = event.data;
      document.querySelectorAll('[data-eva-widget-id]').forEach(function (item) {
        var area = item.closest('[data-eva-widget-area]');
        if (!area || area.dataset.evaWidgetArea !== data.area || item.dataset.evaWidgetId !== data.widget) { return; }
        item.innerHTML = data.html;
        item.dispatchEvent(new CustomEvent('eva-builder-widget-updated', { bubbles: true }));
      });
      return;
    }
    if (browsing && event.data.type !== 'eva-builder-preview-html') { return; }
    if (event.data.type === 'eva-builder-module-move') {
      var destination = ensureSlot(event.data.slot);
      var module = Array.from(document.querySelectorAll('[data-eva-builder-module]')).find(function (node) { return node.getAttribute('data-eva-builder-module') === event.data.uid; });
      if (!destination || !module) { return; }
      var source = module.closest('[data-eva-builder-slot]');
      var siblings = Array.from(destination.children).filter(function (node) { return node !== module && node.hasAttribute('data-eva-builder-module'); });
      destination.insertBefore(module, siblings[event.data.index] || null);
      if (source) { appliedSlotHtml.delete(source); }
      appliedSlotHtml.delete(destination);
      updateSlots();
      return;
    }
    if (event.data.type === 'eva-builder-drag-state') {
      document.body.classList.toggle('eva-builder-is-dragging', !!event.data.active);
      slotState.dragging = !!event.data.active && !!event.data.moduleType && !event.data.widgetDragging;
      if (slotState.dragging) { clearPreviewMotion(); }
      slotState.target = slotState.dragging ? String(event.data.slot || '') : '';
      slotState.index = slotState.dragging && Number.isInteger(event.data.index) ? event.data.index : -1;
      slotState.before = slotState.dragging ? String(event.data.moduleBefore || '') : '';
      slotState.uid = slotState.dragging ? String(event.data.uid || '') : '';
      if (!slotState.dragging && modulePointer && modulePointer.active) { finishModulePointer('cancel', false); }
      widgetState.dragging = !!event.data.widgetDragging;
      updateSlots();
      menuState.dragging = !!event.data.active && event.data.moduleType === 'wp_menu' && !event.data.uid;
      menuState.target = menuState.dragging ? String(event.data.menuLocation || '') : '';
      updateMenuLocations();
      widgetState.target = widgetState.dragging ? String(event.data.widgetArea || '') : '';
      widgetState.before = widgetState.dragging ? String(event.data.widgetBefore || '') : '';
      updateWidgetAreas();
      return;
    }
    if (event.data.type === 'eva-builder-widget-state') {
      widgetState.active = !!event.data.active;
      widgetState.area = String(event.data.area || '');
      widgetState.widget = String(event.data.widget || '');
      updateWidgetAreas();
      return;
    }
    if (event.data.type === 'eva-builder-menu-state') {
      menuState.active = !!event.data.active;
      menuState.location = String(event.data.location || '');
      updateMenuLocations();
      return;
    }
    if (event.data.type !== 'eva-builder-preview-html') { return; }
    slotState.labels = event.data.slotLabels || {};
    var slots = event.data.slots || {};
    var canAnimate = !browsing && !slotState.dragging && !reducedMotion.matches && typeof Element.prototype.animate === 'function';
    var insertion = canAnimate ? event.data.insertion : null;
    var removal = canAnimate ? event.data.removal : null;
    // 先记录还在退场的区域。服务端替换外层布局时，嵌套区域也能继续原来的位移。
    var removals = new Map();
    if (canAnimate) {
      slotMotions.forEach(function (state, slot) {
        if (state.insertionUid || (insertion && insertion.slot === slot)) { return; }
        var change = measureRemovalLayout(slot);
        if (change) { removals.set(slot, change); }
      });
    }
    if (removal && Object.prototype.hasOwnProperty.call(slots, removal.slot)) {
      var change = measureRemovalLayout(removal.slot, removal.uid);
      if (change && change.leaving) { removals.set(removal.slot, change); }
    }
    var transitions = [];
    Object.keys(slots).forEach(function (slot) {
      var uid;
      if (insertion && insertion.slot === slot) { uid = insertion.uid; }
      if (removal && removal.slot === slot) { uid = ''; }
      applySlotHtml(slot, slots[slot] || '', uid, transitions);
    });
    var structures = event.data.structures || {};
    Object.keys(structures).forEach(function (id) {
      var target = findStructure(id);
      if (target && typeof structures[id] === 'string' && structures[id] && target.outerHTML !== structures[id]) {
        target.outerHTML = structures[id];
      }
    });
    if (!browsing) {
      slotState.active = event.data.activeSlot || '';
      if (slotState.active) { revealLayoutArea(ensureSlot(slotState.active)); }
      selectedStructure = event.data.selectedStructure || '';
      setSelected(event.data.selectedUid || '');
      syncQuickTools(event.data.quickFieldsByUid || {}, event.data.quickOpen);
      updateStructures();
      updateMenuLocations();
      updateWidgetAreas();
      slotMotions.forEach(function (state, slot) {
        if (state.target && !state.target.isConnected) { clearSlotMotion(slot); }
      });
      transitions.forEach(animateSlotInsertion);
      removals.forEach(animateSlotRemoval);
    }
  });

  function cancelPreviewNavigation(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // 在预览窗口先拦截跳转，链接所在的组件仍可选中。
  function handlePreviewClick(event) {
    if (Date.now() < suppressModuleClickUntil) { cancelPreviewNavigation(event); return; }
    var target = event.target;
    if (!target.closest) { return; }
    var link = target.closest(previewLinkSelector);
    if (link) { cancelPreviewNavigation(event); }
    var widgetArea = target.closest('[data-eva-widget-area]');
    if (widgetArea && (widgetState.active || target.closest('[data-eva-widget-id]'))) {
      selectWidget(event, widgetArea);
      return;
    }
    var structure = target.closest('[data-eva-builder-structure]');
    if (structure) {
      event.preventDefault();
      event.stopPropagation();
      selectStructure(structure);
      return;
    }
    var menu = target.closest('[data-eva-menu-location]');
    if (menu && menuState.active) {
      event.preventDefault();
      event.stopPropagation();
      selectMenuLocation(menu);
      return;
    }
    var actionButton = target.closest('[data-eva-builder-action]');
    var module = target.closest('[data-eva-builder-module]');
    if (!module) { return; }
    if (!link && !actionButton && !target.closest('[data-eva-builder-drag-handle]') && target.closest('button, input, select, textarea, .eva-builder-layout-tab-label, [role="button"], [contenteditable="true"]')) { return; }
    var area = target.closest('.eva-builder-layout-area[data-eva-builder-slot]');
    if (!actionButton && area && module.contains(area)) {
      event.preventDefault();
      event.stopPropagation();
      window.parent.postMessage({ type: 'eva-builder-slot-select', slot: area.getAttribute('data-eva-builder-slot') }, window.location.origin);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    var uid = module.getAttribute('data-eva-builder-module') || '';
    setSelected(uid);
    window.parent && window.parent.postMessage({
      type: 'eva-builder-module-action',
      uid: uid,
      action: actionButton ? actionButton.getAttribute('data-eva-builder-action') : 'select',
      field: actionButton ? actionButton.getAttribute('data-eva-builder-quick-field') : ''
    }, window.location.origin);
  }

  function handlePreviewAuxClick(event) {
    if (event.target.closest && event.target.closest(previewLinkSelector)) { cancelPreviewNavigation(event); }
  }

  function handlePreviewKeyDown(event) {
    if (event.key === 'Escape' && modulePointer) {
      event.preventDefault();
      event.stopPropagation();
      finishModulePointer('cancel', true);
      return;
    }
    var widgetArea = event.target.closest('[data-eva-widget-area]');
    if (widgetArea && widgetState.active && (event.key === 'Enter' || event.key === ' ')) {
      selectWidget(event, widgetArea);
      return;
    }
    var structure = event.target.closest('[data-eva-builder-structure]');
    if (structure && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectStructure(structure);
      return;
    }
    var menu = event.target.closest('[data-eva-menu-empty]');
    if (menu && menuState.active && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectMenuLocation(menu);
    }
  }

  if (!browsing) {
    window.addEventListener('wheel', forwardModuleWheel, { passive: false, capture: true });
    window.addEventListener('click', handlePreviewClick, true);
    window.addEventListener('auxclick', handlePreviewAuxClick, true);
    window.addEventListener('submit', cancelPreviewNavigation, true);
    document.addEventListener('keydown', handlePreviewKeyDown);
    updateSlots();
    updateStructures();
  }
  window.parent && window.parent.postMessage({ type: 'eva-builder-preview-ready', mode: browsing ? 'preview' : 'edit' }, window.location.origin);
}());
