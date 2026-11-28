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
} from '../utils/torrent-helpers';

const ACTION_BATCH_SIZE = 100;
const ACTION_CONCURRENCY = 4;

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
    _pendingRequests: new Map(),
    cache: {},
    fullSyncTimestamps: {},
    incrementalEnabled: true,
    autoRefreshTimer: null,
    autoRefreshEnabled: false,
    _lastInstanceStatusRefresh: 0,
    summary: null,
    summaryLastUpdate: 0,
    _summaryRequestPromise: null,
    crossSeedList: [],
    crossSeedTotal: 0,
    crossSeedPage: 1,
    crossSeedPageSize: 50,
    _crossSeedRequestMap: new Map(),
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
            // 根目录 '/' 不能拼成 '//' 前缀，否则筛选结果永远为空
            const prefix = normalizedValue === '/' ? '/' : `${normalizedValue}/`;
            result = result.filter(t => {
              const dir = normalizePath(t.downloadDir);
              if (!dir) return false;
              return dir === normalizedValue || dir.startsWith(prefix);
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
      const pending = this._pendingRequests.get(instanceId);
      if (pending) {
        // 同一实例只允许一个在途请求：非强制请求复用结果，强制请求排队等待，
        // 避免自动刷新与操作后刷新并发写 list 造成数据错乱
        if (!force) return pending.promise;
        await pending.promise.catch(() => {});
      }
      let requestPromise;
      requestPromise = this._fetchTorrentsInternal(instanceId, force, silent)
        .finally(() => {
          if (this._pendingRequests.get(instanceId)?.promise === requestPromise) {
            this._pendingRequests.delete(instanceId);
          }
        });
      this._pendingRequests.set(instanceId, { promise: requestPromise, force });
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
        // 切换视图时先摆正列表归属，避免请求失败后残留上一个实例的种子
        if (cached) {
          // 有该实例自己的缓存（新鲜或过期）就先展示，过期则强制刷新
          this.list = cached.data;
          this._adjustPage();
          this._syncSelected();
          if (!isCacheFresh) force = true;
        } else {
          // 完全无缓存：立即清空，防止离线实例拉取失败时串台显示旧数据
          this.list = [];
          this.selectedTorrent = null;
          this.selectedKeys = [];
          this.currentPage = 1;
          force = true;
        }
      }

      const cached = this.cache[cacheKey];
      const needFull = force || !cached || (now - cached.timestamp > cacheTtl) ||
        (now - (this.fullSyncTimestamps[cacheKey] || 0) > fullSyncInterval);

      if (needFull) {
        await this._doFetchTorrents(instanceId, silent);
        this.currentViewKey = instanceId;
        return;
      }

      if (!silent) this.refreshing = true;
      try {
        const incData = this.incrementalEnabled
          ? (instanceId === '__all__'
              ? await getAllIncremental()
              : await getInstanceIncremental(instanceId))
          : null;

        if (!incData || incData.fullSync) {
          await this._doFetchTorrents(instanceId, true);
        } else {
          if (incData.errors?.length) {
            ElMessage.warning(`${incData.errors.length} 个实例增量同步失败，已保留旧数据`);
          }
          await this._mergeIncremental(incData);
          this.cache[cacheKey] = { data: this.list, timestamp: Date.now() };
        }
      } catch (e) {
        console.warn('增量更新失败，回退全量', e);
        await this._doFetchTorrents(instanceId, true);
      } finally {
        this.refreshing = false;
        this.initialLoading = false;
      }
    },

    async _doFetchTorrents(instanceId, silent = false) {
      const hasData = this.list.length > 0;
      if (!silent) {
        if (hasData) this.refreshing = true;
        else this.initialLoading = true;
      }

      try {
        let newList;
        if (instanceId === '__all__') {
          const result = await getAllTorrents();
          newList = result.torrents || [];
          if (result.errors?.length) {
            ElMessage.warning(`以下实例连接失败：${result.errors.map(e => e.instanceName).join('、')}`);
          }
        } else {
          newList = await getTorrents(instanceId);
        }

        this.list = newList.map(t => markRaw(t));
        this.cache[instanceId] = { data: this.list, timestamp: Date.now() };
        this.currentViewKey = instanceId;
        // 仅在真正拿到数据后记录全量时间：失败时下次刷新仍会重试
        this.fullSyncTimestamps[instanceId] = Date.now();
        this._adjustPage();
        this._syncSelected();
        return true;
      } catch (e) {
        // 错误由全局 toast 统一提示；页面不再维护连接错误横幅
        if (!silent) console.warn(`获取种子数据失败（${instanceId}）:`, e);
        return false;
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
        // 一次性建立 uniqueKey -> 下标索引，避免对每个增量种子线性扫描整个列表
        // （原 findIndex 在大列表 + 大增量下是 O(已加载数 × 增量数)，会阻塞主线程）
        const indexByKey = new Map();
        newList.forEach((t, index) => {
          indexByKey.set(t.uniqueKey || `${t.instanceId}:${t.hash}`, index);
        });
        fullTorrents.forEach(t => {
          const key = t.uniqueKey || `${t.instanceId}:${t.hash}`;
          const idx = indexByKey.get(key);
          if (idx !== undefined) {
            newList[idx] = markRaw(t);
          } else {
            indexByKey.set(key, newList.length);
            newList.push(markRaw(t));
          }
        });
        this.list = newList;
      }

      this._adjustPage();
      this._syncSelected();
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
      if (this.selectedKeys.length) {
        const alive = new Set(this.list.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`));
        this.selectedKeys = this.selectedKeys.filter(k => alive.has(k));
      }
    },

    selectAllFilteredKeys() {
      this.selectedKeys = this.filteredList.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`);
    },

    // 解析选中标识（uniqueKey，兼容裸 hash），基于调用方传入的快照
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

      const snapshot = this.list.slice();
      const targets = this._resolveTargets(keys, snapshot);
      if (!targets.length) {
        this.actionLoading = false;
        throw new Error('没有可操作的任务');
      }
      this._applyLocalAction(action, targets);

      try {
        if (currentId === '__all__') {
          // 按「实例 + hash」分组：同一 infohash 在多个实例做种时每个实例都要收到操作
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
          this.actionProgress.total = Math.ceil(hashes.length / ACTION_BATCH_SIZE);
          await this._executeActionInBatches(currentId, action, hashes, deleteData, () => {
            this.actionProgress.current++;
          });
        }

        const actionTextMap = { start: '开始', stop: '暂停', remove: '删除', reannounce: '重新汇报', verify: '校验' };
        ElMessage.success(`${actionTextMap[action] || '操作'}成功`);

        await this.fetchTorrents(currentId, true, true);
        clearCacheByPredicate(() => true);
      } catch (e) {
        // 重新拉取权威状态，避免回滚备份覆盖操作期间的其他更新
        await this.fetchTorrents(currentId, true, true).catch(() => {});
        throw e;
      } finally {
        this.actionLoading = false;
        this.actionProgress = { current: 0, total: 0 };
      }
    },

    async _executeActionInBatches(instanceId, action, hashes, deleteData, onProgress) {
      const batches = [];
      for (let i = 0; i < hashes.length; i += ACTION_BATCH_SIZE) {
        batches.push(hashes.slice(i, i + ACTION_BATCH_SIZE));
      }
      if (batches.length === 0) return;

      let nextIndex = 0;
      let aborted = false;
      const worker = async () => {
        while (!aborted && nextIndex < batches.length) {
          const batch = batches[nextIndex++];
          try {
            await actionTorrents(instanceId, { action, hashes: batch, deleteData });
          } catch (e) {
            // 首个失败即停止派发新批次；已在途的请求自然收尾
            aborted = true;
            throw e;
          }
          if (onProgress) onProgress();
        }
      };

      // 比完全串行快，又不会把上千个种子的请求一次性全压给下载器
      await Promise.all(
        Array.from({ length: Math.min(ACTION_CONCURRENCY, batches.length) }, () => worker())
      );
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
        .catch(e => {
          // 自动刷新回调不 await，必须在这里吞掉 rejection
          console.warn('获取聚合统计失败', e);
        })
        .finally(() => {
          this._summaryRequestPromise = null;
        });
      return this._summaryRequestPromise;
    },

    async fetchCrossSeed({ page = 1, size = 50, search = '', onlyMulti = false } = {}) {
      const cacheKey = `crossSeed:${page}:${size}:${search}:${onlyMulti}`;
      if (this._crossSeedRequestMap.has(cacheKey)) {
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
          this._crossSeedRequestMap.delete(cacheKey);
        });
      this._crossSeedRequestMap.set(cacheKey, requestPromise);
      return requestPromise;
    },

    startAutoRefresh(interval = this.autoRefreshInterval) {
      this.stopAutoRefresh();
      const instStore = useInstancesStore();
      this.autoRefreshTimer = setInterval(() => {
        if (instStore.currentId) {
          this.fetchTorrents(instStore.currentId, false, true).catch(() => {});
          const now = Date.now();
          if (!this._lastInstanceStatusRefresh || now - this._lastInstanceStatusRefresh > this.instanceStatusRefreshInterval) {
            // 后台轮询走缓存版本，不强制重连所有下载器实例
            instStore.refreshInstancesStatus(false);
            this._lastInstanceStatusRefresh = now;
          }
        }
        if (this.summary) {
          this.fetchSummary(true).catch(() => {});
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
      this.clearCache();
    },

    setPageSize(size) {
      this.pageSize = size;
      this.currentPage = 1;
      saveJSON('torrentPageSize', size);
    },
  },
});
