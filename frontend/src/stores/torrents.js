import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import {
  getTorrents,
  getAllTorrents,
  actionTorrents,
  addTorrent,
  getAllIncremental,
  getByHashes,
  getInstanceIncremental,
  getAggregateSummary,
  getAggregateCrossSeed,
} from '../api/torrents';
import { useInstancesStore } from './instances';
import { ElMessage } from 'element-plus';
import { loadJSON, saveJSON } from '../utils/storage';
import { clearCacheByPredicate } from '../composables/useAsyncLoad';
import { DEFAULT_SETTINGS } from '../constants/config';
import {
  extractTrackerHost,
  normalizePath,
  getErrorCategory,
} from '../utils/torrent-helpers';  // 新增导入

const ACTION_BATCH_SIZE = 100; // 新增常量

export const useTorrentsStore = defineStore('torrents', {
  state: () => ({
    list: [],
    currentPage: 1,
    pageSize: loadJSON('torrentPageSize', DEFAULT_SETTINGS.pageSize),
    sortField: '',
    sortOrder: '',
    filterType: 'all',
    filterValue: null,
    searchQuery: '',
    selectedTorrent: null,
    // 选中项统一存 uniqueKey（instanceId:hash），避免辅种场景同名种子互相覆盖
    selectedKeys: [],
    initialLoading: false,
    refreshing: false,
    actionLoading: false,
    actionProgress: { current: 0, total: 0 },
    connectionError: null,
    _pendingRequests: new Map(),
    cache: {},
    fullSyncTimestamps: {},
    incrementalEnabled: true,
    autoRefreshTimer: null,
    autoRefreshEnabled: false,
    _lastInstanceStatusRefresh: 0,
    summary: null,
    summaryLastUpdate: 0,
    crossSeedList: [],
    crossSeedTotal: 0,
    crossSeedPage: 1,
    crossSeedPageSize: 50,
    currentViewKey: null,
    // 可配置参数
    cacheTtl: loadJSON('torrentCacheTtl', DEFAULT_SETTINGS.cacheTtl),
    fullSyncInterval: loadJSON('torrentFullSyncInterval', DEFAULT_SETTINGS.fullSyncInterval),
    autoRefreshInterval: loadJSON('torrentAutoRefreshInterval', DEFAULT_SETTINGS.autoRefreshInterval),
    instanceStatusRefreshInterval: loadJSON('instanceStatusRefreshInterval', DEFAULT_SETTINGS.instanceStatusRefreshInterval),
  }),

  getters: {
    filteredList: (state) => {
      let result = [...state.list];

      if (state.searchQuery && state.searchQuery.trim()) {
        const query = state.searchQuery.trim().toLowerCase();
        result = result.filter(t => {
          const fields = [
            t.name,
            t.hash,
            t.tracker,
            t.category,
            ...(t.tags || []),
            t.downloadDir,
            t.contentPath,
          ].filter(Boolean);
          return fields.some(field => field.toLowerCase().includes(query));
        });
      }

      if (state.filterType !== 'all' && state.filterValue != null) {
        const value = state.filterValue;
        switch (state.filterType) {
          case 'status':
            if (value === 'active') {
              result = result.filter(t => (t.downloadSpeed > 0 || t.uploadSpeed > 0));
            } else if (value === 'error') {
              result = result.filter(t => t.status === 'error' || (t.error !== 0 && t.error != null));
            } else if (value === 'warning') {
              result = result.filter(t => t.status === 'unknown' || (t.error !== 0 && t.error != null && t.status !== 'error'));
            } else {
              result = result.filter(t => t.status === value);
            }
            break;
          case 'server':
            result = result.filter(t => extractTrackerHost(t.tracker) === value);
            break;
          case 'directory': {
            const normalizedValue = normalizePath(value);
            result = result.filter(t => {
              const dir = normalizePath(t.downloadDir);
              if (!dir) return false;
              return dir === normalizedValue || dir.startsWith(normalizedValue + '/');
            });
            break;
          }
          case 'tag':
            result = result.filter(t => t.tags?.includes(value));
            break;
          case 'category':
            result = result.filter(t => t.category === value);
            break;
          case 'notification':
            result = result.filter(t => getErrorCategory(t) === value);
            break;
          default:
            break;
        }
      }

      if (state.sortField && state.sortOrder) {
        const order = state.sortOrder === 'ascending' ? 1 : -1;
        result.sort((a, b) => {
          const va = a[state.sortField];
          const vb = b[state.sortField];
          if (va == null && vb == null) return 0;
          if (va == null) return 1;
          if (vb == null) return -1;
          if (typeof va === 'number' && typeof vb === 'number') {
            return (va - vb) * order;
          }
          return String(va).localeCompare(String(vb)) * order;
        });
      }
      return result;
    },

    pagedList: (state) => {
      const start = (state.currentPage - 1) * state.pageSize;
      return state.filteredList.slice(start, start + state.pageSize);
    },

    total: (state) => state.filteredList.length,

    // 「替换 Tracker / 移动种子」等对话框需要的是真实 hash（去重后），
    // 而选中状态存的是 uniqueKey，这里做一层转换
    selectedHashes: (state) => {
      const keys = new Set(state.selectedKeys);
      const hashes = state.list
        .filter(t => keys.has(t.uniqueKey || `${t.instanceId}:${t.hash}`))
        .map(t => t.hash);
      return [...new Set(hashes)];
    },
  },

  actions: {
    async fetchTorrents(instanceId, force = false, silent = false) {
      const requestKey = `${instanceId}:${force ? 'full' : 'incremental'}:${silent ? 'silent' : 'normal'}`;
      if (this._pendingRequests.has(requestKey)) {
        return this._pendingRequests.get(requestKey);
      }
      const requestPromise = this._fetchTorrentsInternal(instanceId, force, silent)
        .finally(() => {
          this._pendingRequests.delete(requestKey);
        });
      this._pendingRequests.set(requestKey, requestPromise);
      return requestPromise;
    },

    async _fetchTorrentsInternal(instanceId, force = false, silent = false) {
      const cacheKey = instanceId;
      const now = Date.now();
      const cacheTtl = this.cacheTtl;
      const fullSyncInterval = this.fullSyncInterval;

      if (this.currentViewKey !== instanceId) {
        this.currentViewKey = instanceId;
        const cached = this.cache[cacheKey];
        const isCacheFresh = cached && (now - cached.timestamp < cacheTtl);
        if (!force && isCacheFresh) {
          this.list = cached.data;
          this._adjustPage();
          this._syncSelected();
        } else {
          force = true;
        }
      }

      const cached = this.cache[cacheKey];
      const needFull = force || !cached || (now - cached.timestamp > cacheTtl) ||
        (now - (this.fullSyncTimestamps[cacheKey] || 0) > fullSyncInterval);

      if (needFull) {
        await this._doFetchTorrents(instanceId, silent);
        this.fullSyncTimestamps[cacheKey] = Date.now();
        this.currentViewKey = instanceId;
        return;
      }

      if (!silent) {
        this.refreshing = true;
      }
      try {
        if (instanceId === '__all__') {
          if (this.incrementalEnabled) {
            const incData = await getAllIncremental();
            if (incData.fullSync) {
              await this._doFetchTorrents(instanceId, true);
              this.fullSyncTimestamps[cacheKey] = Date.now();
            } else {
              await this._mergeIncremental(incData);
              this.cache[cacheKey] = { data: this.list, timestamp: Date.now() };
            }
          } else {
            await this._doFetchTorrents(instanceId, true);
            this.fullSyncTimestamps[cacheKey] = Date.now();
          }
        } else {
          if (this.incrementalEnabled) {
            const incData = await getInstanceIncremental(instanceId);
            if (incData.fullSync) {
              await this._doFetchTorrents(instanceId, true);
              this.fullSyncTimestamps[cacheKey] = Date.now();
            } else {
              await this._mergeIncremental(incData);
              this.cache[cacheKey] = { data: this.list, timestamp: Date.now() };
            }
          } else {
            await this._doFetchTorrents(instanceId, true);
            this.fullSyncTimestamps[cacheKey] = Date.now();
          }
        }
      } catch (e) {
        console.warn('增量更新失败，回退全量', e);
        await this._doFetchTorrents(instanceId, true);
        this.fullSyncTimestamps[cacheKey] = Date.now();
      } finally {
        this.refreshing = false;
        this.initialLoading = false;
      }
    },

    async _doFetchTorrents(instanceId, silent = false) {
      const hasData = this.list.length > 0;
      if (!silent) {
        if (hasData) {
          this.refreshing = true;
        } else {
          this.initialLoading = true;
        }
      }

      try {
        let newList;
        if (instanceId === '__all__') {
          const result = await getAllTorrents();
          newList = result.torrents || [];
          if (result.errors && result.errors.length > 0) {
            const names = result.errors.map(e => e.instanceName).join('、');
            ElMessage.warning(`以下实例连接失败：${names}`);
          }
        } else {
          newList = await getTorrents(instanceId);
        }

        this.list = newList.map(t => markRaw(t));
        this.cache[instanceId] = {
          data: this.list,
          timestamp: Date.now(),
        };
        this.connectionError = null;
        this.currentViewKey = instanceId;
        this._adjustPage();
        this._syncSelected();
      } catch (e) {
        this.connectionError = e.response?.data?.error || e.message || '无法连接到下载客户端';
        if (!silent) {
          console.warn(`获取种子数据失败（${instanceId}）:`, e);
        }
      } finally {
        this.initialLoading = false;
        this.refreshing = false;
      }
    },

    async _mergeIncremental(incData) {
      if (incData.removed && incData.removed.length) {
        const removedSet = new Set(incData.removed.map(r => `${r.instanceId}:${r.hash}`));
        this.list = this.list.filter(t => !removedSet.has(t.uniqueKey));
      }

      if (incData.torrents && incData.torrents.length) {
        const groupMap = new Map();
        incData.torrents.forEach(item => {
          if (!groupMap.has(item.instanceId)) groupMap.set(item.instanceId, []);
          groupMap.get(item.instanceId).push(item.hash);
        });

        const items = [];
        for (const [instanceId, hashes] of groupMap.entries()) {
          items.push({ instanceId, hashes });
        }

        const fullTorrents = await getByHashes({ items });

        const newList = [...this.list];
        fullTorrents.forEach(t => {
          const idx = newList.findIndex(exist => exist.uniqueKey === t.uniqueKey);
          if (idx !== -1) {
            newList[idx] = markRaw(t);
          } else {
            newList.push(markRaw(t));
          }
        });
        this.list = newList;
      }

      this._adjustPage();
      this._syncSelected();
    },

    clearConnectionError() {
      this.connectionError = null;
    },

    _adjustPage() {
      const maxPage = Math.max(1, Math.ceil(this.total / this.pageSize));
      if (this.currentPage > maxPage) {
        this.currentPage = maxPage;
      }
    },

    _syncSelected() {
      if (this.selectedTorrent &&
          !this.list.some(t => t.uniqueKey === this.selectedTorrent.uniqueKey)) {
        this.selectedTorrent = null;
      }
      // 列表刷新后剔除已不存在的选中项，避免脏 key 累积
      if (this.selectedKeys.length) {
        const alive = new Set(this.list.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`));
        this.selectedKeys = this.selectedKeys.filter(k => alive.has(k));
      }
    },

    selectAllFilteredKeys() {
      this.selectedKeys = this.filteredList.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`);
    },

    // 把选中标识（uniqueKey，兼容裸 hash）解析成种子对象。
    // 必须基于传入的快照解析：调用方会在乐观更新前取一份 backupList。
    _resolveTargets(keys, sourceList) {
      const byKey = new Map();
      const byHash = new Map();
      sourceList.forEach(t => {
        const key = t.uniqueKey || `${t.instanceId}:${t.hash}`;
        byKey.set(key, t);
        if (!byHash.has(t.hash)) byHash.set(t.hash, t);
      });
      return [...new Set(keys)].map(k => byKey.get(k) || byHash.get(k)).filter(Boolean);
    },

    setSearchQuery(query) {
      this.searchQuery = query;
      this.currentPage = 1;
    },

    _applyLocalAction(action, targets) {
      const keySet = new Set(targets.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`));
      const isTarget = (t) => keySet.has(t.uniqueKey || `${t.instanceId}:${t.hash}`);

      if (action === 'remove') {
        this.list = this.list.filter(t => !isTarget(t));
        if (this.selectedTorrent && isTarget(this.selectedTorrent)) {
          this.selectedTorrent = null;
        }
        return;
      }

      const newList = this.list.map(t => {
        if (!isTarget(t)) return t;
        const updated = { ...t };
        switch (action) {
          case 'start':
            updated.status = updated.progress >= 1 ? 'seeding' : 'downloading';
            updated.downloadSpeed = 0;
            updated.uploadSpeed = 0;
            break;
          case 'stop':
            updated.status = 'stopped';
            updated.downloadSpeed = 0;
            updated.uploadSpeed = 0;
            break;
          case 'verify':
            updated.status = 'checking';
            break;
        }
        return markRaw(updated);
      });

      this.list = newList;

      if (this.selectedTorrent && isTarget(this.selectedTorrent)) {
        const updatedSelected = newList.find(t => t.uniqueKey === this.selectedTorrent.uniqueKey);
        if (updatedSelected) this.selectedTorrent = updatedSelected;
      }
    },

    setFilter(type, value) {
      this.filterType = type;
      this.filterValue = value;
      this.currentPage = 1;
    },

    clearFilter() {
      this.filterType = 'all';
      this.filterValue = null;
      this.currentPage = 1;
    },

    setSort(field, order) {
      this.sortField = field || '';
      this.sortOrder = order || '';
      this.currentPage = 1;
    },

    setSelectedTorrent(torrent) {
      this.selectedTorrent = torrent;
    },

    clearSelectedTorrent() {
      this.selectedTorrent = null;
    },

    setSelectedKeys(keys) {
      this.selectedKeys = keys;
    },

    clearSelectedKeys() {
      this.selectedKeys = [];
    },

    async executeAction(action, keys, deleteData = false) {
      this.actionLoading = true;
      this.actionProgress = { current: 0, total: 0 };
      const instStore = useInstancesStore();
      const currentId = instStore.currentId;

      const backupList = this.list.slice();
      const targets = this._resolveTargets(keys, backupList);
      if (!targets.length) {
        this.actionLoading = false;
        throw new Error('没有可操作的任务');
      }
      this._applyLocalAction(action, targets);

      try {
        if (currentId === '__all__') {
          // 按「实例 + hash」分组：同一 infohash 在多个实例做种时每个实例都要收到操作。
          // 旧实现以 hash 为 Map 键，会被最后一个实例覆盖，导致辅种场景漏操作。
          const groups = new Map();
          targets.forEach(t => {
            if (!t.instanceId) return;
            if (!groups.has(t.instanceId)) groups.set(t.instanceId, []);
            groups.get(t.instanceId).push(t.hash);
          });

          let totalBatches = 0;
          for (const instHashes of groups.values()) {
            totalBatches += Math.ceil(instHashes.length / ACTION_BATCH_SIZE);
          }
          this.actionProgress.total = totalBatches;

          let completed = 0;
          for (const [instId, instHashes] of groups.entries()) {
            await this._executeActionInBatches(instId, action, instHashes, deleteData, () => {
              completed++;
              this.actionProgress.current = completed;
            });
          }
        } else {
          const hashes = targets.map(t => t.hash);
          const totalBatches = Math.ceil(hashes.length / ACTION_BATCH_SIZE);
          this.actionProgress.total = totalBatches;
          await this._executeActionInBatches(currentId, action, hashes, deleteData, () => {
            this.actionProgress.current++;
          });
        }

        const actionTextMap = { start: '开始', stop: '暂停', remove: '删除', reannounce: '重新汇报', verify: '校验' };
        ElMessage.success(`${actionTextMap[action] || '操作'}成功`);

        await this.fetchTorrents(currentId, true, true);
        clearCacheByPredicate(() => true); // 操作后清除所有详情缓存
      } catch (e) {
        this.list = backupList;
        this._adjustPage();
        this._syncSelected();
        throw e;
      } finally {
        this.actionLoading = false;
        this.actionProgress = { current: 0, total: 0 };
      }
    },

    async _executeActionInBatches(instanceId, action, hashes, deleteData, onProgress) {
      for (let i = 0; i < hashes.length; i += ACTION_BATCH_SIZE) {
        const batch = hashes.slice(i, i + ACTION_BATCH_SIZE);
        await actionTorrents(instanceId, { action, hashes: batch, deleteData });
        if (onProgress) onProgress();
      }
    },

    async executeBatchAction(action, deleteData = false) {
      if (!this.selectedKeys.length) throw new Error('请先选择任务');
      await this.executeAction(action, this.selectedKeys, deleteData);
      this.clearSelectedKeys();
    },

    async addTorrentToInstance(instanceId, formData) {
      await addTorrent(instanceId, formData);
      const instStore = useInstancesStore();
      if (instStore.currentId === '__all__' || instStore.currentId === instanceId) {
        await this.fetchTorrents(instStore.currentId, true, true);
      }
    },

    clearCache(instanceId) {
      if (instanceId) {
        delete this.cache[instanceId];
        delete this.fullSyncTimestamps[instanceId];
        clearCacheByPredicate((params) => params[0] === instanceId);
      } else {
        this.cache = {};
        this.fullSyncTimestamps = {};
        clearCacheByPredicate(() => true);
      }
      this.currentViewKey = null;
    },

    async fetchSummary(force = false) {
      const now = Date.now();
      if (!force && this.summary && now - this.summaryLastUpdate < 10000) {
        return this.summary;
      }
      if (this._summaryRequestPromise) {
        return this._summaryRequestPromise;
      }
      this._summaryRequestPromise = getAggregateSummary()
        .then(data => {
          this.summary = data;
          this.summaryLastUpdate = Date.now();
          return data;
        })
        .finally(() => {
          this._summaryRequestPromise = null;
        });
      return this._summaryRequestPromise;
    },

    async fetchCrossSeed({ page = 1, size = 50, search = '', onlyMulti = false } = {}) {
      const cacheKey = `crossSeed:${page}:${size}:${search}:${onlyMulti}`;
      if (this._crossSeedRequestMap && this._crossSeedRequestMap.has(cacheKey)) {
        return this._crossSeedRequestMap.get(cacheKey);
      }
      const requestPromise = getAggregateCrossSeed({ page, size, search, onlyMulti })
        .then(data => {
          this.crossSeedList = data.items;
          this.crossSeedTotal = data.total;
          this.crossSeedPage = page;
          this.crossSeedPageSize = size;
          return data;
        })
        .finally(() => {
          this._crossSeedRequestMap?.delete(cacheKey);
        });
      if (!this._crossSeedRequestMap) {
        this._crossSeedRequestMap = new Map();
      }
      this._crossSeedRequestMap.set(cacheKey, requestPromise);
      return requestPromise;
    },

    startAutoRefresh(interval = this.autoRefreshInterval) {
      this.stopAutoRefresh();
      const instStore = useInstancesStore();
      this.autoRefreshTimer = setInterval(() => {
        if (instStore.currentId) {
          this.fetchTorrents(instStore.currentId, false, true);
          const now = Date.now();
          if (!this._lastInstanceStatusRefresh || now - this._lastInstanceStatusRefresh > this.instanceStatusRefreshInterval) {
            instStore.refreshInstancesStatus();
            this._lastInstanceStatusRefresh = now;
          }
        }
        if (this.summary) {
          this.fetchSummary(true);
        }
      }, interval);
      this.autoRefreshEnabled = true;
    },

    stopAutoRefresh() {
      if (this.autoRefreshTimer) {
        clearInterval(this.autoRefreshTimer);
        this.autoRefreshTimer = null;
      }
      this.autoRefreshEnabled = false;
    },

    toggleAutoRefresh() {
      if (this.autoRefreshEnabled) {
        this.stopAutoRefresh();
      } else {
        this.startAutoRefresh();
      }
    },

    setAutoRefreshInterval(ms) {
      this.autoRefreshInterval = ms;
      if (this.autoRefreshTimer) {
        this.startAutoRefresh(ms);
      }
    },

    async updateCacheSettings({ cacheTtl, fullSyncInterval, autoRefreshInterval, instanceStatusRefreshInterval }) {
      this.cacheTtl = cacheTtl;
      this.fullSyncInterval = fullSyncInterval;
      this.autoRefreshInterval = autoRefreshInterval;
      this.instanceStatusRefreshInterval = instanceStatusRefreshInterval;

      saveJSON('torrentCacheTtl', cacheTtl);
      saveJSON('torrentFullSyncInterval', fullSyncInterval);
      saveJSON('torrentAutoRefreshInterval', autoRefreshInterval);
      saveJSON('instanceStatusRefreshInterval', instanceStatusRefreshInterval);

      if (this.autoRefreshEnabled) {
        this.startAutoRefresh(autoRefreshInterval);
      }
      this.clearCache(); // 清除所有缓存使新参数立即生效
    },

    setPageSize(size) {
      this.pageSize = size;
      this.currentPage = 1;
      saveJSON('torrentPageSize', size);
    },
  },
});