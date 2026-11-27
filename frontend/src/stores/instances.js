import { defineStore } from 'pinia';
import {
  getInstances,
  createInstance,
  updateInstance,
  deleteInstance,
  setDefaultInstance,
} from '../api/instances';
import { loadJSON, saveJSON } from '../utils/storage';
import { useTorrentsStore } from './torrents';

const DEFAULT_VIEW_KEY = 'torrentDefaultView';

export const useInstancesStore = defineStore('instances', {
  state: () => ({
    instances: [],
    currentId: null,
    defaultView: loadJSON(DEFAULT_VIEW_KEY, null),
    loading: false,
  }),

  getters: {
    currentInstance: (state) => state.instances.find(i => i.id === state.currentId) || null,
    isAllView: (state) => state.currentId === '__all__',
    defaultInstance: (state) => state.instances.find(i => i.isDefault) || null,
    firstEnabledInstance: (state) => state.instances.find(i => i.enabled !== false) || null,
  },

  actions: {
    async fetchInstances() {
      this.loading = true;
      try {
        this.instances = await getInstances();
        if (!this.instances.length) {
          this.currentId = null;
          this.defaultView = null;
          return;
        }

        const enabledInstances = this.instances.filter(i => i.enabled !== false);
        if (enabledInstances.length === 0) {
          this.currentId = null;
          this.defaultView = null;
          saveJSON(DEFAULT_VIEW_KEY, null);
          return;
        }

        let targetView = this.defaultView;
        let isValidTarget = false;

        if (targetView) {
          if (targetView === '__all__') {
            isValidTarget = true;
          } else {
            const target = enabledInstances.find(i => i.id === targetView);
            if (target) isValidTarget = true;
          }
        }

        if (!isValidTarget) {
          const firstEnabled = enabledInstances[0];
          targetView = firstEnabled.id;
          this.defaultView = targetView;
          saveJSON(DEFAULT_VIEW_KEY, targetView);
        }

        this.currentId = targetView;
      } finally {
        this.loading = false;
      }
    },

    async selectInstance(id) {
      const inst = this.instances.find(i => i.id === id);
      if (inst && inst.enabled === false) {
        throw new Error('实例已禁用');
      }
      this.currentId = id;
    },

    async selectAllInstances() {
      this.currentId = '__all__';
    },

    async createInstance(data) {
      const inst = await createInstance(data);
      this.instances.push(inst);
      this.currentId = inst.id;
      const torrentsStore = useTorrentsStore();
      await torrentsStore.fetchTorrents(this.currentId, true, true);
    },

    async updateInstance(id, data) {
      const inst = await updateInstance(id, data);
      const idx = this.instances.findIndex(i => i.id === id);
      if (idx !== -1) this.instances[idx] = inst;

      const torrentsStore = useTorrentsStore();
      torrentsStore.clearCache(id); // 内部会精确清除详情缓存

      if (this.currentId === id || this.currentId === '__all__') {
        await torrentsStore.fetchTorrents(this.currentId, true, true);
      }

      if (this.currentId === id && inst.enabled === false) {
        const firstEnabled = this.instances.find(i => i.enabled !== false && i.id !== id);
        if (firstEnabled) {
          this.currentId = firstEnabled.id;
          this.defaultView = firstEnabled.id;
          saveJSON(DEFAULT_VIEW_KEY, firstEnabled.id);
          await torrentsStore.fetchTorrents(this.currentId, true, true);
        } else {
          this.currentId = null;
          this.defaultView = null;
          saveJSON(DEFAULT_VIEW_KEY, null);
          torrentsStore.clearCache(); // 清除所有缓存
        }
      }
    },

    async deleteInstance(id) {
      await deleteInstance(id);
      this.instances = this.instances.filter(i => i.id !== id);

      const torrentsStore = useTorrentsStore();
      torrentsStore.clearCache(id);

      if (this.currentId === id) {
        this.currentId = this.instances.length ? this.instances[0].id : null;
        if (this.currentId) {
          await torrentsStore.fetchTorrents(this.currentId, true, true);
        } else {
          torrentsStore.clearCache(); // 没有实例了，清除所有缓存
        }
      }
      if (this.defaultView === id) {
        this.defaultView = this.instances.length ? this.instances[0].id : null;
        saveJSON(DEFAULT_VIEW_KEY, this.defaultView);
        if (this.currentId === id) {
          this.currentId = this.defaultView;
        }
      }
    },

    async setDefaultView(viewId) {
      this.defaultView = viewId;
      saveJSON(DEFAULT_VIEW_KEY, viewId);
      if (viewId !== '__all__') {
        try {
          const inst = await setDefaultInstance(viewId);
          this.instances.forEach(i => (i.isDefault = false));
          const idx = this.instances.findIndex(i => i.id === viewId);
          if (idx !== -1) this.instances[idx] = inst;
        } catch (e) {
          // 忽略后端错误
        }
      }
    },

    async setDefault(id) {
      await this.setDefaultView(id);
    },

    async refreshInstancesStatus() {
      try {
        const updatedInstances = await getInstances();
        this.instances = updatedInstances;
      } catch (e) {
        console.warn('刷新实例状态失败', e);
      }
    },
  },
});