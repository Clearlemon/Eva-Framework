/** 布局预设、分栏 Slot 与框架的移动和复制。 */
(function (runtime) {
  'use strict';

  const areaId = (uid, index) => 'eva_layout_' + String(uid).toLowerCase().replace(/[^a-z0-9_-]/g, '') + '_' + (index + 1);
  const itemsIn = (slots, id) => Array.isArray(slots[id]) ? slots[id] : [];

  runtime.layout = {
    layoutDefinition(type) {
      const module = this.registry()[type];
      return module?.layout || null;
    },

    layoutPresets(axis = this.layoutAxis) {
      return Object.entries(this.registry())
        .filter(([, module]) => module.layout && (axis === null || ['full', 'tabs', axis].includes(module.layout.axis)))
        .map(([type, module]) => ({ type, ...module.layout }));
    },

    layoutTracks(preset) {
      return preset.tracks.map(weight => 'minmax(0,' + weight + 'fr)').join(' ');
    },

    layoutSlotOptions() {
      return this.slots().map(slot => ({ value: slot.id, label: this.tv(slot.label) }));
    },

    toggleLayoutPicker() {
      if (this.layoutPickerOpen) {
        this.closeLayoutPicker();
        return;
      }
      this.pageMenuOpen = false;
      this.layoutSlot = this.currentSlotId();
      this.layoutPickerOpen = true;
    },

    closeLayoutPicker(restoreFocus = false) {
      this.layoutPickerOpen = false;
      if (restoreFocus) this.$refs.layoutTrigger?.focus();
    },

    insertLayout(type) {
      if (!this.canPlaceLayout(type, '', this.layoutSlot)) return;
      this.activeSlot = this.layoutSlot;
      this.rightTab = 'page';
      this.addModule(type);
      this.closeLayoutPicker(true);
    },

    layoutDragEnd() {
      this.onModuleDragEnd();
      this.closeLayoutPicker();
    },

    /** 从当前页面的根 Slot 追踪分栏；组件和栏位仍使用原有的平铺保存结构。 */
    layoutSlots(roots, values) {
      const result = [];
      const seen = new Set();
      const visit = (slot, owners) => {
        if (seen.has(slot.id)) return;
        seen.add(slot.id);
        result.push({ ...slot, owners });

        for (const item of itemsIn(values, slot.id)) {
          const layout = this.layoutDefinition(item.type);
          if (!layout || !item.uid || owners.length >= layout.maxDepth || owners.includes(item.uid)) continue;
          const frame = this.tv(this.moduleLabel(item.type));
          const parents = owners.concat(item.uid);
          layout.tracks.forEach((_, index) => {
            const tab = item.values?.['tab_' + (index + 1)];
            const area = layout.axis === 'tabs' ? tab || '标签 ' + (index + 1) : '区域 ' + (index + 1);
            const region = { id: areaId(item.uid, index), label: frame + ' · ' + area };
            if (index === 0) region.layoutOwner = { uid: item.uid, type: item.type, slotId: slot.id };
            visit(region, parents);
          });
        }
      };
      roots.forEach(slot => visit(slot, []));
      return result;
    },

    layoutHeight(type, uid, slots, remaining) {
      const layout = this.layoutDefinition(type);
      if (!layout) return 0;
      if (!uid || remaining <= 1) return 1;

      let height = 0;
      layout.tracks.forEach((_, index) => {
        for (const child of itemsIn(slots, areaId(uid, index))) {
          height = Math.max(height, this.layoutHeight(child.type, child.uid, slots, remaining - 1));
        }
      });
      return height + 1;
    },

    canPlaceLayout(type, uid, slotId, slots) {
      const layout = this.layoutDefinition(type);
      if (!layout) return true;
      if (this.canvasMode !== 'edit' || !this.usesSlots()) return false;
      const slot = (slots || this.slots()).find(entry => entry.id === slotId);
      if (!slot || slot.owners.includes(uid)) return false;
      const height = this.layoutHeight(type, uid, this.modelValue?.slots || {}, layout.maxDepth);
      return slot.owners.length + height <= layout.maxDepth;
    },

    removeLayoutAreas(item, slots) {
      const layout = this.layoutDefinition(item.type);
      if (!layout) return;
      layout.tracks.forEach((_, index) => {
        const id = areaId(item.uid, index);
        const children = itemsIn(slots, id);
        delete slots[id];
        children.forEach(child => this.removeLayoutAreas(child, slots));
      });
    },

    copyLayoutAreas(item, copy, slots, depth = 0) {
      const layout = this.layoutDefinition(item.type);
      if (!layout || depth >= layout.maxDepth) return;
      layout.tracks.forEach((_, index) => {
        slots[areaId(copy.uid, index)] = itemsIn(slots, areaId(item.uid, index)).map(child => {
          const nested = runtime.clone(child);
          nested.uid = runtime.genUid();
          this.copyLayoutAreas(child, nested, slots, depth + 1);
          return nested;
        });
      });
    }
  };
})(window.EvaBuilder);
