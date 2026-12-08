import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { ElMessage } from 'element-plus';

const { currentView } = vi.hoisted(() => ({ currentView: { value: 'inst-a' } }));

vi.mock('../src/stores/instances.js', () => ({
  useInstancesStore: () => ({ currentId: currentView.value }),
}));

vi.mock('../src/api/torrents.js', () => ({
  getTorrents: vi.fn(),
  getAllTorrents: vi.fn(),
  actionTorrents: vi.fn(),
  addTorrent: vi.fn(),
  getAllIncremental: vi.fn(),
  getByHashes: vi.fn(),
  getInstanceIncremental: vi.fn(),
  getAggregateSummary: vi.fn(),
  getAggregateCrossSeed: vi.fn(),
}));

import * as api from '../src/api/torrents.js';
import { useTorrentsStore } from '../src/stores/torrents.js';

const H1 = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
// 列表/增量请求现在都带 AbortSignal config
const SIGNAL_CONFIG = expect.objectContaining({ signal: expect.anything() });

function torrent(overrides = {}) {
  return {
    instanceId: 'inst-a',
    hash: H1,
    uniqueKey: `inst-a:${H1}`,
    name: 'Alpha',
    status: 'downloading',
    progress: 0.5,
    size: 1000,
    downloadSpeed: 100,
    uploadSpeed: 0,
    tracker: 'http://tracker-a.example/announce',
    category: 'cat1',
    tags: ['tag1'],
    downloadDir: '/downloads/a',
    contentPath: '/downloads/a/Alpha',
    error: 0,
    errorString: '',
    ...overrides,
  };
}

function resetApi() {
  vi.clearAllMocks();
  vi.mocked(api.getTorrents).mockResolvedValue([]);
  vi.mocked(api.getAllTorrents).mockResolvedValue({ torrents: [], errors: [] });
  vi.mocked(api.actionTorrents).mockResolvedValue({ ok: true });
  vi.mocked(api.addTorrent).mockResolvedValue({ ok: true });
  vi.mocked(api.getAllIncremental).mockResolvedValue({ fullSync: false, torrents: [], removed: [], errors: [] });
  vi.mocked(api.getInstanceIncremental).mockResolvedValue({ fullSync: false, torrents: [], removed: [] });
  vi.mocked(api.getByHashes).mockResolvedValue([]);
  vi.mocked(api.getAggregateSummary).mockResolvedValue({ instances: [], trackers: [] });
  vi.mocked(api.getAggregateCrossSeed).mockResolvedValue({ items: [], total: 0 });
  currentView.value = 'inst-a';
}

beforeEach(() => {
  setActivePinia(createPinia());
  resetApi();
  vi.spyOn(ElMessage, 'success').mockImplementation(() => {});
  vi.spyOn(ElMessage, 'warning').mockImplementation(() => {});
});

describe('torrents store: 筛选、排序与分页', () => {
  it('搜索覆盖名称、哈希、Tracker、分类、标签与目录', () => {
    const store = useTorrentsStore();
    store.list = [
      torrent(),
      torrent({ hash: H2, uniqueKey: `inst-b:${H2}`, instanceId: 'inst-b', name: 'Beta', tags: ['特殊'], tracker: 'http://other.example/announce', downloadDir: '/downloads/b' }),
    ];

    store.setSearchQuery('beta');
    expect(store.filteredList).toHaveLength(1);
    expect(store.filteredList[0].name).toBe('Beta');
    expect(store.currentPage).toBe(1);

    store.setSearchQuery(H2.toUpperCase());
    expect(store.filteredList).toHaveLength(1);

    store.setSearchQuery('tracker-a.example');
    expect(store.filteredList).toHaveLength(1);
    expect(store.filteredList[0].name).toBe('Alpha');

    store.setSearchQuery('特殊');
    expect(store.filteredList[0].name).toBe('Beta');

    store.setSearchQuery('/downloads/b');
    expect(store.filteredList[0].name).toBe('Beta');
  });

  it('状态筛选区分 active/error/warning 与普通状态', () => {
    const store = useTorrentsStore();
    store.list = [
      torrent(),
      torrent({ hash: H2, uniqueKey: `inst-b:${H2}`, status: 'error', error: 1, errorString: 'Unknown Error', downloadSpeed: 0, uploadSpeed: 0 }),
      torrent({ hash: 'c'.repeat(40), uniqueKey: `inst-c:${'c'.repeat(40)}`, status: 'unknown', error: 1, errorString: '自定义错误', downloadSpeed: 0, uploadSpeed: 0 }),
    ];

    store.setFilter('status', 'active');
    expect(store.filteredList).toHaveLength(1);
    store.setFilter('status', 'error');
    expect(store.filteredList).toHaveLength(2, 'error 分支同时匹配 status=error 与非零 error 码');
    store.setFilter('status', 'warning');
    expect(store.filteredList).toHaveLength(1);
    store.setFilter('status', 'downloading');
    expect(store.filteredList).toHaveLength(1);
    store.clearFilter();
    expect(store.filteredList).toHaveLength(3);
  });

  it('Tracker/目录/标签/分类/通知筛选', () => {
    const store = useTorrentsStore();
    store.list = [
      torrent(),
      torrent({ hash: H2, uniqueKey: `inst-b:${H2}`, name: 'Beta', tracker: 'http://other.example/announce', category: 'cat2', tags: ['tag2'], downloadDir: '/downloads/b' }),
      torrent({ hash: 'c'.repeat(40), uniqueKey: `inst-c:${'c'.repeat(40)}`, name: 'Gamma', tracker: 'http://third.example/announce', downloadDir: '/other/c', error: 1, errorString: 'Bad Gateway' }),
    ];

    store.setFilter('server', 'tracker-a.example');
    expect(store.filteredList).toHaveLength(1);
    store.setFilter('directory', '/downloads');
    expect(store.filteredList).toHaveLength(2);
    store.setFilter('directory', '/');
    expect(store.filteredList).toHaveLength(3);
    store.setFilter('tag', 'tag2');
    expect(store.filteredList[0].name).toBe('Beta');
    store.setFilter('category', 'cat2');
    expect(store.filteredList[0].name).toBe('Beta');
    store.setFilter('notification', '网关错误');
    expect(store.filteredList[0].name).toBe('Gamma');
  });

  it('排序、分页与选中项真实 hash 转换', () => {
    const store = useTorrentsStore();
    store.list = [
      torrent(),
      torrent({ hash: H2, uniqueKey: `inst-b:${H2}`, name: 'Beta', progress: 0.8 }),
      torrent({ hash: 'c'.repeat(40), uniqueKey: `inst-c:${'c'.repeat(40)}`, name: 'Gamma', progress: 0.2 }),
    ];

    store.setSort('progress', 'ascending');
    expect(store.filteredList.map(t => t.name)).toEqual(['Gamma', 'Alpha', 'Beta']);
    store.setSort('name', 'descending');
    expect(store.filteredList[0].name).toBe('Gamma');

    store.setPageSize(2);
    expect(store.pagedList).toHaveLength(2);
    expect(store.total).toBe(3);
    store.currentPage = 2;
    expect(store.pagedList.map(t => t.name)).toEqual(['Alpha']);

    store.setSelectedKeys([`inst-a:${H1}`, `inst-b:${H2}`, `inst-a:${H1}`]);
    expect(store.selectedHashes.sort()).toEqual([H1, H2].sort());
  });
});

describe('torrents store: 拉取与增量合并', () => {
  it('首次全量拉取后写入缓存，后续复用缓存并走增量', async () => {
    const store = useTorrentsStore();
    vi.mocked(api.getTorrents).mockResolvedValue([torrent()]);

    await store.fetchTorrents('inst-a');
    expect(store.list).toHaveLength(1);
    expect(api.getTorrents).toHaveBeenCalledTimes(1);
    expect(store.cache['inst-a']).toBeDefined();
    expect(store.fullSyncTimestamps['inst-a']).toBeGreaterThan(0);

    await store.fetchTorrents('inst-a');
    expect(api.getTorrents).toHaveBeenCalledTimes(1);
    expect(api.getInstanceIncremental).toHaveBeenCalledWith('inst-a', SIGNAL_CONFIG);
  });

  it('同一实例的并发请求合并为一次', async () => {
    const store = useTorrentsStore();
    let resolve;
    vi.mocked(api.getTorrents).mockReturnValue(new Promise(r => { resolve = r; }));

    const first = store.fetchTorrents('inst-a');
    const second = store.fetchTorrents('inst-a');
    await Promise.resolve();
    expect(api.getTorrents).toHaveBeenCalledTimes(1);
    resolve([torrent()]);
    await Promise.all([first, second]);
    expect(store.list).toHaveLength(1);
  });

  it('增量数据移除旧项并更新/新增种子', async () => {
    const store = useTorrentsStore();
    vi.mocked(api.getTorrents).mockResolvedValue([torrent()]);
    await store.fetchTorrents('inst-a');

    const updated = torrent({ hash: H2, uniqueKey: `inst-a:${H2}`, name: 'Beta', progress: 1 });
    vi.mocked(api.getInstanceIncremental).mockResolvedValue({
      fullSync: false,
      removed: [{ instanceId: 'inst-a', hash: H1 }],
      torrents: [{ instanceId: 'inst-a', hash: H2 }],
    });
    vi.mocked(api.getByHashes).mockResolvedValue([updated]);

    await store.fetchTorrents('inst-a');
    expect(store.list).toEqual([updated]);
    expect(api.getByHashes).toHaveBeenCalledWith({ items: [{ instanceId: 'inst-a', hashes: [H2] }] }, SIGNAL_CONFIG);
  });

  it('全量同步标志强制重新拉取', async () => {
    const store = useTorrentsStore();
    vi.mocked(api.getTorrents).mockResolvedValue([torrent()]);
    await store.fetchTorrents('inst-a');
    vi.mocked(api.getInstanceIncremental).mockResolvedValue({ fullSync: true, torrents: [], removed: [] });

    await store.fetchTorrents('inst-a');
    expect(api.getTorrents).toHaveBeenCalledTimes(2);
  });

  it('聚合视图展示全部种子并对失败实例提示', async () => {
    const store = useTorrentsStore();
    vi.mocked(api.getAllTorrents).mockResolvedValue({
      torrents: [torrent(), torrent({ hash: H2, uniqueKey: `inst-b:${H2}`, instanceId: 'inst-b' })],
      errors: [{ instanceName: 'qb-bad', message: 'offline' }],
    });

    await store.fetchTorrents('__all__');
    expect(store.list).toHaveLength(2);
    expect(ElMessage.warning).toHaveBeenCalledWith(expect.stringContaining('qb-bad'));
  });

  it('切换无缓存实例时先清空列表，避免串台', async () => {
    const store = useTorrentsStore();
    store.list = [torrent()];
    store.selectedKeys = [`inst-a:${H1}`];
    vi.mocked(api.getTorrents).mockResolvedValue([]);

    await store.fetchTorrents('inst-b');
    expect(api.getTorrents).toHaveBeenCalledWith('inst-b', SIGNAL_CONFIG);
    expect(store.list).toEqual([]);
    expect(store.selectedKeys).toEqual([]);
  });
});

describe('torrents store: 批量动作', () => {
  it('聚合视图按实例分组下发并更新进度', async () => {
    const store = useTorrentsStore();
    currentView.value = '__all__';
    store.list = [
      torrent(),
      torrent({ hash: H2, uniqueKey: `inst-b:${H2}`, instanceId: 'inst-b' }),
    ];
    vi.mocked(api.getAllTorrents).mockImplementation(async () => ({ torrents: store.list, errors: [] }));

    await store.executeAction('stop', [`inst-a:${H1}`, `inst-b:${H2}`]);

    expect(api.actionTorrents).toHaveBeenCalledWith('inst-a', {
      action: 'stop', hashes: [H1], deleteData: false,
    });
    expect(api.actionTorrents).toHaveBeenCalledWith('inst-b', {
      action: 'stop', hashes: [H2], deleteData: false,
    });
    expect(store.list.every(t => t.status === 'stopped')).toBe(true);
    expect(ElMessage.success).toHaveBeenCalledWith('暂停成功');
    expect(store.actionLoading).toBe(false);
  });

  it('动作全部失败时抛出带汇总的错误并恢复 loading 状态', async () => {
    const store = useTorrentsStore();
    store.list = [torrent()];
    vi.mocked(api.actionTorrents).mockRejectedValueOnce(new Error('failed'));

    let caught;
    try {
      await store.executeAction('start', [`inst-a:${H1}`]);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeTruthy();
    expect(caught.actionSummary).toMatchObject({ total: 1, succeeded: 0, failed: 1 });
    expect(store.actionLoading).toBe(false);
    expect(api.getTorrents).toHaveBeenCalled();
  });

  it('批量动作要求先选中任务，执行后清空选中', async () => {
    const store = useTorrentsStore();
    await expect(store.executeBatchAction('stop')).rejects.toThrow('请先选择任务');

    store.list = [torrent()];
    store.selectedKeys = [`inst-a:${H1}`];
    await store.executeBatchAction('remove', true);
    expect(api.actionTorrents).toHaveBeenCalledWith('inst-a', {
      action: 'remove', hashes: [H1], deleteData: true,
    });
    expect(store.selectedKeys).toEqual([]);
  });

  it('添加种子后按当前视图刷新', async () => {
    const store = useTorrentsStore();
    const form = new FormData();
    await store.addTorrentToInstance('inst-a', form);
    expect(api.addTorrent).toHaveBeenCalledWith('inst-a', form);
    expect(api.getTorrents).toHaveBeenCalledWith('inst-a', SIGNAL_CONFIG);

    currentView.value = '__all__';
    vi.mocked(api.getAllTorrents).mockResolvedValue({ torrents: [], errors: [] });
    await store.addTorrentToInstance('inst-b', form);
    expect(api.getAllTorrents).toHaveBeenCalled();
  });
});

describe('torrents store: 聚合统计与辅种', () => {
  it('summary 10 秒内复用缓存，force 时重新拉取，并发请求合并', async () => {
    const store = useTorrentsStore();
    const data = { instances: [{ id: 'inst-a', downloadSpeed: 10 }], trackers: [], updateTime: 1 };
    vi.mocked(api.getAggregateSummary).mockResolvedValue(data);

    const [a, b] = await Promise.all([store.fetchSummary(), store.fetchSummary()]);
    expect(a).toEqual(data);
    expect(b).toEqual(data);
    expect(api.getAggregateSummary).toHaveBeenCalledTimes(1);

    await store.fetchSummary();
    expect(api.getAggregateSummary).toHaveBeenCalledTimes(1);
    await store.fetchSummary(true);
    expect(api.getAggregateSummary).toHaveBeenCalledTimes(2);
  });

  it('summary 失败时吞掉 rejection，不污染缓存', async () => {
    const store = useTorrentsStore();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      vi.mocked(api.getAggregateSummary).mockRejectedValueOnce(new Error('offline'));
      await expect(store.fetchSummary()).resolves.toBeUndefined();
      expect(store.summary).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });

  it('cross-seed 按参数去重并更新分页状态', async () => {
    const store = useTorrentsStore();
    vi.mocked(api.getAggregateCrossSeed).mockResolvedValue({
      items: [{ name: 'shared', instanceCount: 2 }], total: 1,
    });

    const [a, b] = await Promise.all([
      store.fetchCrossSeed({ page: 1, size: 10, search: 'shared', onlyMulti: true }),
      store.fetchCrossSeed({ page: 1, size: 10, search: 'shared', onlyMulti: true }),
    ]);
    expect(a.total).toBe(1);
    expect(b.total).toBe(1);
    expect(api.getAggregateCrossSeed).toHaveBeenCalledTimes(1);
    expect(store.crossSeedList).toHaveLength(1);
    expect(store.crossSeedTotal).toBe(1);
    expect(store.crossSeedPage).toBe(1);
    expect(store.crossSeedPageSize).toBe(10);

    await store.fetchCrossSeed({ page: 2, size: 10 });
    expect(api.getAggregateCrossSeed).toHaveBeenCalledTimes(2);
    expect(store.crossSeedPage).toBe(2);
  });
});

describe('torrents store: 切换视图竞态与批量部分失败（P1 回归）', () => {
  it('切换实例后迟到的旧响应不覆盖新视图，但保留该实例缓存', async () => {
    const store = useTorrentsStore();
    const staleA = torrent({ name: 'Stale-A' });
    const freshB = torrent({ instanceId: 'inst-b', hash: H2, uniqueKey: `inst-b:${H2}`, name: 'Beta' });
    let resolveA;
    vi.mocked(api.getTorrents).mockImplementation((id) => {
      if (id === 'inst-a') return new Promise(r => { resolveA = r; });
      return Promise.resolve([freshB]);
    });

    const first = store.fetchTorrents('inst-a');
    await Promise.resolve();
    await Promise.resolve();
    await store.fetchTorrents('inst-b');

    // 切换视图必须取消旧实例的在途请求
    expect(vi.mocked(api.getTorrents).mock.calls[0][1].signal.aborted).toBe(true);

    // A 的响应迟到：只能进 A 自己的缓存，绝不能写回当前列表
    resolveA([staleA]);
    await first;

    expect(store.currentViewKey).toBe('inst-b');
    expect(store.list).toEqual([freshB]);
    expect(store.list.some(t => t.name === 'Stale-A')).toBe(false);
    expect(store.cache['inst-a']).toBeDefined();
    expect(store.refreshing).toBe(false);
  });

  it('by-hashes 返回 errors 时提示失败并保留旧数据', async () => {
    const store = useTorrentsStore();
    const original = torrent();
    vi.mocked(api.getTorrents).mockResolvedValue([original]);
    await store.fetchTorrents('inst-a');

    vi.mocked(api.getInstanceIncremental).mockResolvedValue({
      fullSync: false, removed: [], torrents: [{ instanceId: 'inst-a', hash: H2 }],
    });
    vi.mocked(api.getByHashes).mockResolvedValue({
      torrents: [], errors: [{ instanceId: 'inst-a', instanceName: 'qb-bad', message: 'offline' }],
    });

    await store.fetchTorrents('inst-a');
    expect(ElMessage.warning).toHaveBeenCalledWith(expect.stringContaining('按哈希查询失败'));
    expect(store.list).toEqual([original]);
  });

  it('批量动作部分失败时汇总提示、保留失败项选中并刷新权威状态', async () => {
    const store = useTorrentsStore();
    // 101 个种子 = 2 批，让第二批失败
    const items = Array.from({ length: 101 }, (_, i) => {
      const hash = i.toString(16).padStart(40, '0');
      return torrent({ hash, uniqueKey: `inst-a:${hash}`, name: `T${i}` });
    });
    store.list = items;
    store.selectedKeys = items.map(t => t.uniqueKey);
    const firstBatch = new Set(items.slice(0, 100).map(t => t.hash));
    vi.mocked(api.actionTorrents).mockImplementation(async (_id, data) => {
      if (data.hashes.some(h => !firstBatch.has(h))) throw new Error('second batch failed');
      return { ok: true };
    });
    vi.mocked(api.getTorrents).mockResolvedValue(items);

    let caught;
    try {
      await store.executeBatchAction('remove', true);
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeTruthy();
    expect(caught.actionSummary).toMatchObject({ total: 2, succeeded: 1, failed: 1 });
    expect(ElMessage.warning).toHaveBeenCalledWith(expect.stringContaining('成功 1 批，失败 1 批'));
    expect(store.selectedKeys).toEqual([items[100].uniqueKey], '只保留失败项选中以便针对性重试');
    expect(api.getTorrents).toHaveBeenCalled();
    expect(store.actionLoading).toBe(false);
  });
});
