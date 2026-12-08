import { defineStore } from 'pinia';
import {
  getInstances,
  getInstancesFresh,
  createInstance,
  updateInstance,
  deleteInstance,
  setDefaultInstance,
} from '../api/instances';
import { loadJSON, saveJSON } from '../utils/storage';
import { useTorrentsStore } from './torrents';

const DEFAULT_VIEW_KEY = 'torrentDefaultView';
// 当前查看的视图单独持久化：侧栏切换只改这里，不污染「默认实例」（星标）的语义
const CURRENT_VIEW_KEY = 'torrentCurrentView';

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
    setCurrentView(viewId) {
      this.currentId = viewId;
      saveJSON(CURRENT_VIEW_KEY, viewId);
    },

    async fetchInstances() {
      this.loading = true;
      try {
        this.instances = await getInstances();
        if (!this.instances.length) {
          this.setCurrentView(null);
          this.defaultView = null;
          return;
        }

        const enabledInstances = this.instances.filter(i => i.enabled !== false);
        if (enabledInstances.length === 0) {
          this.setCurrentView(null);
          this.defaultView = null;
          saveJSON(DEFAULT_VIEW_KEY, null);
          return;
        }

        // 优先恢复上次查看的视图；失效时再回退到默认实例
        let targetView = loadJSON(CURRENT_VIEW_KEY, null) || this.defaultView;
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

        this.setCurrentView(targetView);
      } finally {
        this.loading = false;
      }
    },

    async selectInstance(id) {
      const inst = this.instances.find(i => i.id === id);
      if (inst && inst.enabled === false) {
        throw new Error('实例已禁用');
      }
      this.setCurrentView(id);
    },

    async selectAllInstances() {
      this.setCurrentView('__all__');
    },

    async createInstance(data) {
      const inst = await createInstance(data);
      this.instances.push(inst);
      this.setCurrentView(inst.id);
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
          this.setCurrentView(firstEnabled.id);
          this.defaultView = firstEnabled.id;
          saveJSON(DEFAULT_VIEW_KEY, firstEnabled.id);
          await torrentsStore.fetchTorrents(this.currentId, true, true);
        } else {
          this.setCurrentView(null);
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

      const next = this.instances.find(i => i.enabled !== false) || this.instances[0];
      if (this.currentId === id) {
        // 优先切到启用实例，且不保留已删除实例的 id
        this.setCurrentView(next ? next.id : null);
        if (this.currentId) {
          await torrentsStore.fetchTorrents(this.currentId, true, true);
        } else {
          torrentsStore.clearCache();
        }
      }
      if (this.defaultView === id) {
        this.defaultView = next ? next.id : null;
        saveJSON(DEFAULT_VIEW_KEY, this.defaultView);
      }
    },

    async setDefaultView(viewId) {
      this.defaultView = viewId;
      saveJSON(DEFAULT_VIEW_KEY, viewId);
      // 显式设置默认视图时，也让它成为下次启动的视图
      this.setCurrentView(viewId);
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

    // force=true 用于用户主动点「刷新状态」：绕过后端 60s 版本缓存，实例刚恢复也能立刻显示在线。
    // 后台自动轮询必须传 false，否则会周期性重连所有实例，把之前修过的请求放大问题带回来。
    async refreshInstancesStatus(force = true) {
      try {
        const updatedInstances = force ? await getInstancesFresh() : await getInstances();
        this.instances = updatedInstances;
        return { ok: true, instances: updatedInstances };
      } catch (e) {
        console.warn('刷新实例状态失败', e);
        // 返回结构化结果而不是吞成 undefined：调用方才能避免误报「状态已更新」
        return { ok: false, error: e.message || '未知错误' };
      }
    },
  },
});