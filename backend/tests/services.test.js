import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 服务层模块在 import 时就读取环境变量，必须先隔离运行时数据
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-services-test-'));
process.env.APP_SECRET = 'c'.repeat(64);
process.env.DATA_FILE = path.join(TMP, 'clients.json');
process.env.CONFIG_FILE = path.join(TMP, 'settings.json');
process.env.NAVIGATION_FILE = path.join(TMP, 'navigation.json');
process.env.ICON_DIR = path.join(TMP, 'icons');
fs.writeFileSync(process.env.CONFIG_FILE, JSON.stringify({
  cache: { ttl: { fullTorrents: 20, summaryInstances: 20, summaryTracker: 20, crossSeed: 20 } },
}));

const H1 = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const H3 = 'c'.repeat(40);
const H4 = 'd'.repeat(40);
const H5 = 'e'.repeat(40);
const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_BAD = '33333333-3333-4333-8333-333333333333';
const ID_OFF = '44444444-4444-4444-8444-444444444444';

function torrent(hash, name, size, tracker, extra = {}) {
  return {
    hash, name, size, tracker, state: 'stalledUP', progress: 1,
    save_path: '/downloads', category: '', tags: '', num_files: 1,
    dlspeed: 0, upspeed: 0, ...extra,
  };
}

function makeState(torrents, transfer) {
  return {
    torrents,
    transfer,
    files: {},
    trackers: {},
    peers: {},
    categories: { cat: { savePath: '/downloads' } },
    tags: ['tag1'],
    rid: 0,
  };
}

const stateA = makeState(
  [torrent(H1, 'shared', 65536, 'http://tracker-a/announce'), torrent(H2, 'only-a', 1000, 'http://tracker-a/announce')],
  { dl_info_speed: 100, up_info_speed: 200, nb_torrents: 2, raw_marker: 'A' },
);
const stateB = makeState(
  [
    torrent(H1, 'shared', 65536, 'http://tracker-b/announce'),
    torrent(H4, 'only-a', 1000, 'http://tracker-b/announce'),
    torrent(H5, 'solo-b', 2000, 'http://tracker-b/announce'),
  ],
  { dl_info_speed: 10, up_info_speed: 20, nb_torrents: 3, raw_marker: 'B' },
);

const requestsA = [];
const requestsB = [];
let instanceModel;
let clientFactory;
let torrentService;
let aggregateService;

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function startQbServer(state, requests) {
  const server = http.createServer(async (req, res) => {
    const body = await readBody(req);
    requests.push({ url: req.url, method: req.method, body: body.toString() });
    const pathname = req.url.split('?')[0];
    if (pathname === '/api/v2/auth/login') {
      res.writeHead(204, { 'Set-Cookie': 'SID=ok; path=/' });
      res.end();
    } else if (pathname === '/api/v2/app/version') {
      res.writeHead(200);
      res.end('5.3.0');
    } else if (pathname === '/api/v2/transfer/info') {
      sendJson(res, state.transfer);
    } else if (pathname === '/api/v2/torrents/info') {
      sendJson(res, state.torrents);
    } else if (pathname === '/api/v2/sync/maindata') {
      const rid = Number(new URL(req.url, 'http://localhost').searchParams.get('rid'));
      if (rid === 0) sendJson(res, { rid: 3, full_update: true, torrents: { [H1]: {} }, torrents_removed: [H3] });
      else sendJson(res, { rid: 4, torrents: { [H2]: {} }, torrents_removed: [] });
    } else if (pathname === '/api/v2/torrents/files') {
      const hash = new URL(req.url, 'http://localhost').searchParams.get('hash');
      sendJson(res, state.files[hash] || [{ index: 0, name: 'f', size: 100, priority: 1, progress: 1 }]);
    } else if (pathname === '/api/v2/torrents/trackers') {
      const hash = new URL(req.url, 'http://localhost').searchParams.get('hash');
      sendJson(res, state.trackers[hash] || [{ url: 'http://tracker-a/announce', status: 2 }]);
    } else if (pathname === '/api/v2/sync/torrentPeers') {
      const hash = new URL(req.url, 'http://localhost').searchParams.get('hash');
      sendJson(res, { peers: state.peers[hash] || {} });
    } else if (pathname === '/api/v2/torrents/categories') {
      sendJson(res, state.categories);
    } else if (pathname === '/api/v2/torrents/tags') {
      sendJson(res, state.tags);
    } else {
      res.writeHead(200);
      res.end();
    }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

before(async () => {
  const serverA = await startQbServer(stateA, requestsA);
  const serverB = await startQbServer(stateB, requestsB);
  const badServer = http.createServer(async (req, res) => {
    await readBody(req);
    res.writeHead(500);
    res.end('down');
  });
  await new Promise(resolve => badServer.listen(0, '127.0.0.1', resolve));
  beforeServers = [serverA, serverB, badServer];

  const { encrypt } = await import('../src/utils/crypto.js');
  const instance = (id, name, port, enabled = true) => ({
    id, name, type: 'qbittorrent', host: '127.0.0.1', port,
    username: 'u', password: encrypt('pw'), useSSL: false, urlBase: '',
    timeout: 1500, enabled, isDefault: id === ID_A,
  });
  fs.writeFileSync(process.env.DATA_FILE, JSON.stringify([
    instance(ID_A, 'qb-a', serverA.address().port),
    instance(ID_B, 'qb-b', serverB.address().port),
    instance(ID_BAD, 'qb-bad', badServer.address().port),
    instance(ID_OFF, 'qb-off', serverA.address().port, false),
  ], null, 2));

  ({ default: instanceModel } = await import('../src/models/instance.model.js'));
  ({ default: clientFactory } = await import('../src/services/client.factory.js'));
  ({ default: torrentService } = await import('../src/services/torrent.service.js'));
  ({ aggregateService } = await import('../src/services/aggregate.service.js'));
});

let beforeServers = [];

after(() => {
  beforeServers.forEach(server => server?.close());
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // 临时目录清理失败不影响测试结果
  }
});

test('torrentService: 实例种子映射、原生统计与增量同步', async () => {
  const list = await torrentService.getTorrentsForInstance(ID_A);
  assert.equal(list.length, 2);
  assert.equal(list[0].instanceId, ID_A);
  assert.equal(list[0].instanceName, 'qb-a');
  assert.equal(list[0].clientType, 'qbittorrent');
  assert.equal(list[0].uniqueKey, `${ID_A}:${H1}`);

  await assert.rejects(() => torrentService.getTorrentsForInstance('bad'), err => err.status === 400);
  await assert.rejects(
    () => torrentService.getTorrentsForInstance('00000000-0000-0000-0000-000000000000'),
    err => err.status === 404,
  );
  await assert.rejects(() => torrentService.getTorrentsForInstance(ID_OFF), err => err.status === 403);

  const stats = await torrentService.getInstanceRawStats(ID_A);
  assert.equal(stats.raw_marker, 'A', '原生统计应透传客户端字段');

  const inc = await torrentService.getInstanceIncremental(ID_A);
  assert.equal(inc.fullSync, true);
  assert.deepEqual(inc.torrents, [{ instanceId: ID_A, hash: H1 }]);
  assert.deepEqual(inc.removed, [{ instanceId: ID_A, hash: H3 }]);
  const inc2 = await torrentService.getInstanceIncremental(ID_A);
  assert.equal(inc2.fullSync, false);
  assert.deepEqual(inc2.torrents, [{ instanceId: ID_A, hash: H2 }]);
});

test('torrentService: 全实例聚合在单个实例失败时返回 errors', async () => {
  const result = await torrentService.getAllTorrents();
  assert.equal(result.torrents.length, 5, '禁用实例应被跳过');
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].instanceId, ID_BAD);
  assert.ok(result.errors[0].message);
});

test('torrentService: 详情查询与哈希校验', async () => {
  assert.equal((await torrentService.getTorrentFiles(ID_A, H1)).length, 1);
  assert.equal((await torrentService.getTorrentTrackers(ID_A, H1))[0].status, '工作中');
  assert.deepEqual(await torrentService.getTorrentPeers(ID_A, H1), []);

  for (const fn of ['getTorrentFiles', 'getTorrentTrackers', 'getTorrentPeers']) {
    await assert.rejects(() => torrentService[fn](ID_A, 'not-a-hash'), err => err.status === 400);
  }
});

test('torrentService: 动作、添加种子与文件/标签/限速写操作', async () => {
  assert.deepEqual(await torrentService.performAction(ID_A, 'start', [H1]), { ok: true });
  const addResult = await torrentService.addTorrent(ID_A, { urls: 'magnet:?xt=urn:btih:' + H1, savePath: '/downloads/in' });
  assert.deepEqual(addResult, { ok: true });
  await assert.rejects(
    () => torrentService.addTorrent(ID_A, { urls: '', fileBuffer: null }),
    err => err.status === 400,
  );

  assert.deepEqual(await torrentService.setFilePriority(ID_A, H1, [0], 'high'), { ok: true });
  assert.deepEqual(await torrentService.setFileWanted(ID_A, H1, [0], false), { ok: true });
  assert.deepEqual(await torrentService.setFilesOptions(ID_A, H1, [{ index: 0, priority: 'normal' }]), { ok: true });
  await assert.rejects(() => torrentService.setFilePriority(ID_A, H1, [], 'high'), err => err.status === 400);
  await assert.rejects(() => torrentService.setFilePriority(ID_A, H1, [0], 'bogus'), err => err.status === 400);
  await assert.rejects(() => torrentService.setFilesOptions(ID_A, H1, [{ index: 0, wanted: 'yes' }]), err => err.status === 400);

  assert.deepEqual(await torrentService.setTorrentTags(ID_A, H1, ['tag1']), { ok: true });
  assert.deepEqual(await torrentService.setTorrentLimits(ID_A, H1, 100, 200), { ok: true });
  await assert.rejects(() => torrentService.setTorrentTags(ID_A, H1, 'tag1'), err => err.status === 400);
  await assert.rejects(() => torrentService.setTorrentLimits(ID_A, H1, 'x'), err => err.status === 400);

  assert.deepEqual(await torrentService.moveTorrents(ID_A, [H1], '/downloads/moved'), { ok: true });
  assert.deepEqual(await torrentService.replaceTrackers(ID_A, [H1], 'http://old/announce', 'http://new/announce'), { ok: true });
  await assert.rejects(() => torrentService.moveTorrents(ID_A, [], '/downloads'), err => err.status === 400);
  await assert.rejects(() => torrentService.replaceTrackers(ID_A, [H1], '', ''), err => err.status === 400);
});

test('torrentService: 分类与标签管理', async () => {
  assert.deepEqual(await torrentService.getCategories(ID_A), stateA.categories);
  assert.equal(await torrentService.createCategory(ID_A, 'new-cat', '/downloads/new'), '');
  assert.equal(await torrentService.renameCategory(ID_A, 'cat', 'cat2'), undefined);
  assert.equal(await torrentService.deleteCategory(ID_A, 'cat2'), '');
  assert.deepEqual(await torrentService.getTags(ID_A), stateA.tags);
  assert.equal(await torrentService.createTag(ID_A, 'new-tag'), '');
  assert.equal(await torrentService.renameTag(ID_A, 'old', 'new'), undefined);
  assert.equal(await torrentService.deleteTag(ID_A, 'new'), '');

  await assert.rejects(() => torrentService.createCategory(ID_A, ''), err => err.status === 400);
  await assert.rejects(() => torrentService.createTag(ID_A, ''), err => err.status === 400);
});

test('aggregateService: 增量聚合与按哈希查询', async () => {
  // 前面的用例已推进 rid，重建客户端以从全量同步开始
  [ID_A, ID_B, ID_BAD, ID_OFF].forEach(id => clientFactory.invalidateClient(id));
  const inc = await aggregateService.getAllIncremental();
  assert.equal(inc.fullSync, true);
  assert.ok(inc.torrents.some(t => t.instanceId === ID_A && t.hash === H1));
  assert.ok(inc.removed.some(t => t.instanceId === ID_A && t.hash === H3));
  assert.equal(inc.errors.length, 1, '失败实例应上报错误');
  assert.equal(inc.errors[0].instanceId, ID_BAD);

  const byHash = await aggregateService.getByHashes([
    { instanceId: ID_A, hashes: [H1, H5] },
    { instanceId: ID_OFF, hashes: [H1] },
    { instanceId: ID_A, hashes: [] },
  ]);
  assert.equal(byHash.length, 1);
  assert.equal(byHash[0].uniqueKey, `${ID_A}:${H1}`);
  assert.equal(byHash[0].instanceName, 'qb-a');
  await assert.rejects(
    () => aggregateService.getByHashes([{ instanceId: ID_BAD, hashes: [H1] }]),
    /status code 500/,
  );
});

test('aggregateService: getSummary 缓存与 Tracker 统计', async () => {
  aggregateService.invalidateAllCache();
  const summary = await aggregateService.getSummary();
  const active = summary.instances.filter(i => [ID_A, ID_B].includes(i.id));
  assert.equal(active.length, 2);
  assert.deepEqual(active.map(i => i.downloadSpeed).sort((a, b) => a - b), [10, 100]);
  assert.deepEqual(summary.trackers.map(t => t.host).sort(), ['tracker-a', 'tracker-b']);

  const reqCount = requestsA.filter(r => r.url === '/api/v2/transfer/info').length;
  await aggregateService.getSummary();
  assert.equal(requestsA.filter(r => r.url === '/api/v2/transfer/info').length, reqCount, 'TTL 内应复用缓存');

  try {
    stateA.transfer.dl_info_speed = 999;
    aggregateService.invalidateAllCache();
    const refreshed = await aggregateService.getSummary();
    assert.equal(refreshed.instances.find(i => i.id === ID_A).downloadSpeed, 999);
    assert.ok(requestsA.filter(r => r.url === '/api/v2/transfer/info').length > reqCount, '失效后应重新拉取');
  } finally {
    stateA.transfer.dl_info_speed = 100;
    aggregateService.invalidateAllCache();
  }
});

test('aggregateService: 辅种分组、搜索、分页与缓存失效', async () => {
  aggregateService.invalidateAllCache();
  const all = await aggregateService.getCrossSeed({ page: 1, size: 50 });
  assert.equal(all.total, 3);
  const shared = all.items.find(i => i.name === 'shared');
  assert.equal(shared.instanceCount, 2, '同一 hash 跨实例应合并');
  assert.equal(shared.seedCount, 1);
  const onlyA = all.items.find(i => i.name === 'only-a');
  assert.equal(onlyA.instanceCount, 2, '同名同大小不同 hash 应二次归并');
  assert.equal(onlyA.seedCount, 2);

  const multi = await aggregateService.getCrossSeed({ onlyMulti: true });
  assert.equal(multi.total, 2);
  const searched = await aggregateService.getCrossSeed({ search: 'SHARED' });
  assert.equal(searched.total, 1);
  assert.equal(searched.items[0].name, 'shared');
  const paged = await aggregateService.getCrossSeed({ page: 2, size: 1 });
  assert.equal(paged.total, 3);
  assert.equal(paged.items.length, 1);
  assert.equal(paged.page, 2);

  aggregateService.invalidateInstanceCache(ID_A);
  const afterInvalidate = await aggregateService.getCrossSeed({});
  assert.equal(afterInvalidate.total, 3, '失效后应立即重刷而不是返回旧数据');
  aggregateService.invalidateAllCache();
  const afterAll = await aggregateService.getCrossSeed({});
  assert.equal(afterAll.total, 3);
});

test('torrentService: Transmission 分类操作返回 400 而不是 500', async () => {
  const { encrypt } = await import('../src/utils/crypto.js');
  const created = await instanceModel.create({
    name: 'qb-tr-cat', type: 'transmission', host: '127.0.0.1', port: 1,
    username: 'u', password: encrypt('pw'), useSSL: false, urlBase: '/transmission/rpc',
    timeout: 1500, enabled: true,
  });
  try {
    for (const call of [
      () => torrentService.createCategory(created.id, 'cat'),
      () => torrentService.renameCategory(created.id, 'old', 'new'),
      () => torrentService.deleteCategory(created.id, 'cat'),
    ]) {
      await assert.rejects(call, err => err.status === 400 && /不支持分类/.test(err.message));
    }
  } finally {
    clientFactory.invalidateClient(created.id);
    await instanceModel.delete(created.id);
  }
});

test('aggregateService: 全部实例失败时返回 error 而不是空数据', async () => {
  aggregateService.invalidateAllCache();
  const original = instanceModel.getAll().map(i => ({ id: i.id, port: i.port }));
  try {
    for (const inst of original) {
      await instanceModel.update(inst.id, { port: 1 });
      clientFactory.invalidateClient(inst.id);
    }
    const result = await aggregateService.getCrossSeed({});
    assert.equal(result.total, 0);
    assert.match(result.error, /所有实例/);
  } finally {
    for (const inst of original) {
      await instanceModel.update(inst.id, { port: inst.port });
      clientFactory.invalidateClient(inst.id);
    }
    aggregateService.invalidateAllCache();
  }
});
