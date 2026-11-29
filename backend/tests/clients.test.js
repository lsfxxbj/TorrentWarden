import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import QBittorrentClient from '../src/clients/QBittorrentClient.js';
import TransmissionClient from '../src/clients/TransmissionClient.js';
import torrentService from '../src/services/torrent.service.js';

function startServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

const qbConfig = port => ({
  host: '127.0.0.1', port, username: 'u', password: 'p',
  useSSL: false, urlBase: '', timeout: 3000,
});
const trConfig = port => ({
  host: '127.0.0.1', port, username: 'u', password: 'p',
  useSSL: false, urlBase: '/transmission/rpc', timeout: 3000,
});

test('qBittorrent: 401 重试时 addTorrent 的请求体仍完整', async () => {
  let loginCount = 0;
  const addBodies = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    if (req.url === '/api/v2/auth/login') {
      loginCount++;
      res.writeHead(200, { 'Set-Cookie': `SID=${loginCount}; path=/` });
      res.end('Ok.');
    } else if (req.url === '/api/v2/torrents/add') {
      // 必须在读取完整请求体后再决定响应，否则无法证明重试体是否被发出来
      addBodies.push(body);
      if (addBodies.length === 1) {
        res.writeHead(401);
        res.end('Unauthorized');
      } else {
        res.writeHead(200);
        res.end('Ok.');
      }
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    await client.addTorrent({
      urls: 'magnet:?xt=urn:btih:abc',
      fileBuffer: Buffer.from('d8:announcee'),
      savePath: '/downloads',
    });
    assert.equal(loginCount, 2, '401 后应重新登录一次');
    assert.equal(addBodies.length, 2, '应发送两次 add 请求');
    assert.ok(addBodies[0].length > 0, '首次请求体非空');
    assert.deepEqual(addBodies[1], addBodies[0], '重试请求体必须与首次完全一致');
  } finally {
    server.close();
  }
});

test('qBittorrent: 并发请求只登录一次', async () => {
  let loginCount = 0;
  const { server, port } = await startServer(async (req, res) => {
    await readBody(req);
    if (req.url === '/api/v2/auth/login') {
      loginCount++;
      res.writeHead(200, { 'Set-Cookie': 'SID=shared; path=/' });
      res.end('Ok.');
    } else if (req.url === '/api/v2/app/version') {
      res.writeHead(200);
      res.end('4.6.0');
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    const versions = await Promise.all(Array.from({ length: 6 }, () => client.getVersion()));
    assert.equal(loginCount, 1, '并发登录必须由 loginPromise 合并');
    assert.ok(versions.every(v => v === '4.6.0'));
  } finally {
    server.close();
  }
});

test('Transmission: 并发 RPC 只做一次会话握手', async () => {
  let sessionGets = 0;
  let statGets = 0;
  const { server, port } = await startServer(async (req, res) => {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    if (body.method === 'session-get') {
      sessionGets++;
      res.writeHead(409, { 'X-Transmission-Session-Id': 'sid-1' });
      res.end('conflict');
    } else if (body.method === 'session-stats') {
      statGets++;
      res.writeHead(200);
      res.end(JSON.stringify({ result: 'success', arguments: { downloadSpeed: 1 } }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new TransmissionClient(trConfig(port));
    const results = await Promise.all(Array.from({ length: 6 }, () => client.getSessionStats()));
    assert.equal(sessionGets, 1, '握手必须由 initPromise 合并');
    assert.equal(statGets, 6);
    assert.equal(results.length, 6);
  } finally {
    server.close();
  }
});

test('Transmission: 限速写入设置 limited 开关且用 kB/s，回读结合开关', async () => {
  const setCalls = [];
  const getFields = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    if (body.method === 'session-get') {
      res.writeHead(409, { 'X-Transmission-Session-Id': 'sid-1' });
      res.end('conflict');
    } else if (body.method === 'torrent-set') {
      setCalls.push(body.arguments);
      res.writeHead(200);
      res.end(JSON.stringify({ result: 'success', arguments: {} }));
    } else if (body.method === 'torrent-get') {
      getFields.push(...(body.arguments.fields || []));
      res.writeHead(200);
      res.end(JSON.stringify({
        result: 'success',
        arguments: { torrents: [{
          hashString: 'h1', name: 't', downloadLimit: 1, downloadLimited: true,
          uploadLimit: 100, uploadLimited: false,
        }] },
      }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new TransmissionClient(trConfig(port));
    // 1500 B/s -> 2 kB/s（四舍五入，最小 1）；0 -> 不限速；512 B/s -> 至少 1 kB/s
    await client.setLimits('h1', 1500, 0);
    assert.equal(setCalls.length, 1);
    assert.equal(setCalls[0].downloadLimited, true);
    assert.equal(setCalls[0].downloadLimit, 2);
    assert.equal(setCalls[0].uploadLimited, false);
    assert.equal(setCalls[0].uploadLimit, 0);

    await client.setLimits('h1', 512, undefined);
    assert.equal(setCalls[1].downloadLimit, 1, '小限速不能 floor 成 0 变成不限速');
    assert.equal(setCalls[1].downloadLimited, true);
    assert.equal('uploadLimited' in setCalls[1], false, '未传的字段不应下发');

    const list = await client.getTorrents();
    assert.equal(list[0].downloadLimit, 1000, 'limited=true 时按 kB/s*1000 回读');
    assert.equal(list[0].uploadLimit, 0, 'limited=false 时应显示不限速（0）');
    assert.ok(getFields.includes('downloadLimited'));
    assert.ok(getFields.includes('uploadLimited'));
  } finally {
    server.close();
  }
});

test('Transmission: 替换 tracker 使用官方 tracker_list 而非废弃的 trackerReplace', async () => {
  const setCalls = [];
  const stats = [
    { tier: 0, announce: 'http://old-a/announce' },
    { tier: 1, announce: 'http://old-b/announce' },
  ];
  const { server, port } = await startServer(async (req, res) => {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    if (body.method === 'session-get') {
      res.writeHead(409, { 'X-Transmission-Session-Id': 'sid-1' });
      res.end('conflict');
    } else if (body.method === 'torrent-get') {
      res.writeHead(200);
      res.end(JSON.stringify({
        result: 'success',
        arguments: { torrents: [{ id: 1, hashString: 'h1', trackerStats: stats }] },
      }));
    } else if (body.method === 'torrent-set') {
      setCalls.push(body.arguments);
      res.writeHead(200);
      res.end(JSON.stringify({ result: 'success', arguments: {} }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new TransmissionClient(trConfig(port));
    await client.replaceTrackers(['h1'], 'http://old-a/announce', 'http://new/announce');
    assert.equal(setCalls.length, 1);
    assert.equal('tracker_list' in setCalls[0], true);
    assert.equal('trackerReplace' in setCalls[0], false, '不应使用已移除的 camelCase 参数');
    // tier 0 被清空后移除，tier 1 保留旧地址并追加新地址
    assert.equal(setCalls[0].tracker_list, 'http://old-b/announce\nhttp://new/announce');
  } finally {
    server.close();
  }
});

const TAG_TORRENTS = [
  { id: 1, hashString: 'h1', labels: ['old', 'keep'] },
  { id: 2, hashString: 'h2', labels: ['old'] },
  { id: 3, hashString: 'h3', labels: ['other'] },
  { id: 4, hashString: 'h4', labels: ['old', 'keep'] },
  { id: 5, hashString: 'h5', labels: ['old', 'new'] },
];

test('Transmission: 标签查询只读轻量字段，改名/删除按结果分组批量写', async () => {
  const getFields = [];
  const setCalls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    if (body.method === 'session-get') {
      res.writeHead(409, { 'X-Transmission-Session-Id': 'sid-1' });
      res.end('conflict');
    } else if (body.method === 'torrent-get') {
      getFields.push(body.arguments?.fields || []);
      res.writeHead(200);
      res.end(JSON.stringify({
        result: 'success',
        arguments: { torrents: TAG_TORRENTS },
      }));
    } else if (body.method === 'torrent-set') {
      setCalls.push({ ids: body.arguments?.ids, labels: body.arguments?.labels });
      res.writeHead(200);
      res.end(JSON.stringify({ result: 'success', arguments: {} }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new TransmissionClient(trConfig(port));

    const tags = await client.getTags();
    assert.deepEqual(new Set(tags), new Set(['old', 'keep', 'other', 'new']));
    assert.deepEqual(getFields[0], ['id', 'hashString', 'labels'], '不应拉取 fileStats/trackerStats 等重字段');

    const renameResult = await client.renameTag('old', 'new');
    assert.deepEqual(renameResult, { ok: true });
    assert.equal(setCalls.length, 2, '替换后标签相同的种子合并为一次 torrent-set');
    const renamedIds = setCalls.flatMap(c => c.ids).sort();
    assert.deepEqual(renamedIds, ['h1', 'h2', 'h4', 'h5'], '未含 old 的 h3 不应被改动');
    assert.ok(setCalls.some(c => c.ids.length === 2 && c.labels.includes('new') && c.labels.includes('keep')));
    assert.ok(setCalls.some(c => c.ids.length === 2 && c.labels.length === 1 && c.labels[0] === 'new'));

    setCalls.length = 0;
    const deleteResult = await client.deleteTag('keep');
    assert.deepEqual(deleteResult, { ok: true });
    assert.equal(setCalls.length, 1, '删除后结果相同的种子合并为一次写');
    assert.deepEqual(setCalls[0].ids.sort(), ['h1', 'h4']);
    assert.deepEqual(setCalls[0].labels, ['old']);

    setCalls.length = 0;
    await client.renameTag('same', 'same');
    await client.deleteTag('');
    assert.equal(setCalls.length, 0, '无意义改名/空标签不应发起写请求');
  } finally {
    server.close();
  }
});

test('qBittorrent: 204 空响应 + SID Cookie 也应判定登录成功', async () => {
  let loginCount = 0;
  const cookies = [];
  const { server, port } = await startServer(async (req, res) => {
    await readBody(req);
    if (req.url === '/api/v2/auth/login') {
      loginCount++;
      res.writeHead(204, { 'Set-Cookie': 'QBT_SID_8080=abc123; HttpOnly; path=/' });
      res.end();
    } else if (req.url === '/api/v2/app/version') {
      cookies.push(req.headers.cookie || '');
      res.writeHead(200);
      res.end('5.3.0');
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    assert.equal(await client.getVersion(), '5.3.0');
    assert.equal(loginCount, 1, '只需登录一次');
    assert.ok(cookies[0].includes('QBT_SID_8080=abc123'), '后续请求必须携带 SID Cookie');
  } finally {
    server.close();
  }
});

test('qBittorrent: 登录失败响应不应被误判为成功', async () => {
  const { server, port } = await startServer(async (req, res) => {
    await readBody(req);
    res.writeHead(200);
    res.end('Fails.');
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    await assert.rejects(() => client.getVersion(), /登录失败/);
  } finally {
    server.close();
  }
});

test('qBittorrent: 每次请求使用独立连接，避免同连接二次请求被拒', async () => {
  const sockets = [];
  const { server, port } = await startServer(async (req, res) => {
    await readBody(req);
    sockets.push(req.socket);
    if (req.url === '/api/v2/auth/login') {
      res.writeHead(204, { 'Set-Cookie': 'SID=abc; path=/' });
      res.end();
    } else {
      res.writeHead(200);
      res.end('5.3.0');
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    assert.equal(await client.getVersion(), '5.3.0'); // login + version
    assert.equal(await client.getVersion(), '5.3.0'); // 复用会话，只发 version
    assert.equal(sockets.length, 3);
    assert.notEqual(sockets[0], sockets[1], 'login 与后续请求不能复用同一 TCP 连接');
    assert.notEqual(sockets[1], sockets[2], '连续请求之间不能复用同一 TCP 连接');
  } finally {
    server.close();
  }
});

const TEST_HASH = 'a'.repeat(40);

function parseParams(body) {
  return new URLSearchParams(Buffer.isBuffer(body) ? body.toString() : body);
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function qbLogin(req, res) {
  if (req.url.split('?')[0] === '/api/v2/auth/login') {
    res.writeHead(204, { 'Set-Cookie': 'SID=abc; path=/' });
    res.end();
    return true;
  }
  return false;
}

test('qBittorrent 5.x：标签/限速/Tracker 参数名与优先级映射', async () => {
  const calls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    calls.push({ url: req.url, params: parseParams(body) });
    if (req.url === '/api/v2/auth/login') {
      res.writeHead(204, { 'Set-Cookie': 'SID=abc; path=/' });
      res.end();
    } else if (req.url === '/api/v2/app/version') {
      res.writeHead(200);
      res.end('5.3.0');
    } else if (req.url.split('?')[0] === '/api/v2/torrents/files') {
      res.writeHead(200);
      res.end(JSON.stringify([
        { index: 0, name: 'a', priority: 6, progress: 1 },
        { index: 1, name: 'b', priority: 0, progress: 0 },
      ]));
    } else {
      res.writeHead(200);
      res.end('{}');
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    await client.setTags(TEST_HASH, ['t']);
    await client.setLimits(TEST_HASH, 100, 200);
    await client.replaceTrackers([TEST_HASH], '', 'http://tracker/announce');

    const tags = calls.find(c => c.url === '/api/v2/torrents/addTags').params;
    assert.equal(tags.get('hashes'), TEST_HASH, '5.x 标签接口必须用 hashes');
    assert.equal(tags.has('hash'), false);

    const dl = calls.find(c => c.url === '/api/v2/torrents/setDownloadLimit').params;
    const ul = calls.find(c => c.url === '/api/v2/torrents/setUploadLimit').params;
    assert.equal(dl.get('hashes'), TEST_HASH);
    assert.equal(dl.get('limit'), '100');
    assert.equal(dl.has('dlLimit'), false);
    assert.equal(ul.get('limit'), '200');
    assert.equal(ul.has('upLimit'), false);

    const trackers = calls.find(c => c.url === '/api/v2/torrents/addTrackers').params;
    assert.equal(trackers.get('hash'), TEST_HASH, '5.x Tracker 接口必须用 hash');
    assert.equal(trackers.has('hashes'), false);

    const files = await client.getFiles(TEST_HASH);
    assert.equal(files[0].priority, 'normal', 'qB 5.x 的 6 对应 normal');
    assert.equal(files[1].priority, 'skip');

    await client.setFilePriority(TEST_HASH, [0], 'normal');
    const prio = calls.filter(c => c.url === '/api/v2/torrents/filePrio').at(-1).params;
    assert.equal(prio.get('priority'), '6', '5.x 的 normal 不能写成无效的 2');

    calls.length = 0;
    await client.setFilesOptions(TEST_HASH, [{ index: 1, wanted: true }]);
    const restored = calls.filter(c => c.url === '/api/v2/torrents/filePrio').at(-1).params;
    assert.equal(restored.get('priority'), '1', '从跳过恢复时应回到普通档位');
  } finally {
    server.close();
  }
});

test('qBittorrent 4.x：仍使用旧优先级数值', async () => {
  const calls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    calls.push({ url: req.url, params: parseParams(body) });
    if (req.url === '/api/v2/auth/login') {
      res.writeHead(204, { 'Set-Cookie': 'SID=abc; path=/' });
      res.end();
    } else if (req.url === '/api/v2/app/version') {
      res.writeHead(200);
      res.end('4.6.0');
    } else if (req.url.split('?')[0] === '/api/v2/torrents/files') {
      res.writeHead(200);
      res.end(JSON.stringify([{ index: 0, name: 'a', priority: 2, progress: 1 }]));
    } else {
      res.writeHead(200);
      res.end('{}');
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    const files = await client.getFiles(TEST_HASH);
    assert.equal(files[0].priority, 'normal', '4.x 的 2 对应 normal');
    await client.setFilePriority(TEST_HASH, [0], 'normal');
    const prio = calls.filter(c => c.url === '/api/v2/torrents/filePrio').at(-1).params;
    assert.equal(prio.get('priority'), '2');
  } finally {
    server.close();
  }
});

test('qBittorrent 5.x：分类改名与 stoppedUP 状态映射', async () => {
  const calls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    calls.push({ url: req.url, params: parseParams(body) });
    if (req.url === '/api/v2/auth/login') {
      res.writeHead(204, { 'Set-Cookie': 'SID=abc; path=/' });
      res.end();
    } else if (req.url === '/api/v2/app/version') {
      res.writeHead(200);
      res.end('5.3.0');
    } else if (req.url === '/api/v2/torrents/categories') {
      res.writeHead(200);
      res.end(JSON.stringify({ old: { savePath: '/downloads', ratioLimit: -1 } }));
    } else if (req.url === '/api/v2/torrents/info') {
      res.writeHead(200);
      res.end(JSON.stringify([{ hash: TEST_HASH, name: 't', category: 'old', state: 'stoppedUP', progress: 1 }]));
    } else if (req.url === '/api/v2/torrents/renameCategory') {
      res.writeHead(404);
      res.end('Not Found');
    } else {
      res.writeHead(200);
      res.end('{}');
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    await client.renameCategory('old', 'new');
    assert.equal(calls.some(c => c.url === '/api/v2/torrents/renameCategory'), false, '不能调用已移除的端点');
    assert.ok(calls.some(c => c.url === '/api/v2/torrents/createCategory'));
    assert.ok(calls.some(c => c.url === '/api/v2/torrents/editCategory'));
    const setCategory = calls.find(c => c.url === '/api/v2/torrents/setCategory').params;
    assert.equal(setCategory.get('hashes'), TEST_HASH);
    assert.equal(setCategory.get('category'), 'new');
    assert.ok(calls.some(c => c.url === '/api/v2/torrents/removeCategories'));

    const torrents = await client.getTorrents();
    assert.equal(torrents[0].status, 'stopped');
    assert.equal(torrents[0].stopped, true);
  } finally {
    server.close();
  }
});

test('参数校验失败应带 400 状态，而不是落到 500', async () => {
  await assert.rejects(
    () => torrentService.performAction('instance', 'explode', [TEST_HASH]),
    err => err.status === 400,
  );
  await assert.rejects(
    () => torrentService.performAction('instance', 'stop', ['bad-hash']),
    err => err.status === 400,
  );
  await assert.rejects(
    () => torrentService.addTorrent('instance', { urls: 'magnet:?xt=urn:btih:abc', savePath: '/downloads/../../etc' }),
    err => err.status === 400,
  );
  await assert.rejects(
    () => torrentService.setTorrentLimits('instance', TEST_HASH, -1, 0),
    err => err.status === 400,
  );
});

test('Transmission 不支持分类时应返回 400，而不是 500', async () => {
  const client = new TransmissionClient(trConfig(1));
  for (const fn of [
    () => client.createCategory('cat'),
    () => client.renameCategory('old', 'new'),
    () => client.deleteCategory('cat'),
  ]) {
    await assert.rejects(fn, err => err.status === 400 && /不支持分类/.test(err.message));
  }
});

test('qBittorrent: 增量同步推进 rid、上报 removed，失败后队列可恢复', async () => {
  const rids = [];
  let failedOnce = false;
  const { server, port } = await startServer(async (req, res) => {
    await readBody(req);
    if (qbLogin(req, res)) return;
    if (req.url.startsWith('/api/v2/sync/maindata')) {
      const rid = Number(new URL(req.url, 'http://localhost').searchParams.get('rid'));
      rids.push(rid);
      if (rid === 0) {
        sendJson(res, { rid: 5, full_update: true, torrents: { [TEST_HASH]: {} }, torrents_removed: ['old-1'] });
      } else if (rid === 5) {
        sendJson(res, { rid: 6, torrents: { ['b'.repeat(40)]: {} }, torrents_removed: [] });
      } else if (rid === 6 && !failedOnce) {
        failedOnce = true;
        res.writeHead(500);
        res.end('temporary failure');
      } else {
        sendJson(res, { rid: 7, torrents: {} });
      }
      return;
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    const first = await client.getSyncMainData();
    assert.equal(first.fullSync, true);
    assert.deepEqual(first.changedHashes, [TEST_HASH]);
    assert.deepEqual(first.removedHashes, ['old-1']);

    const second = await client.getSyncMainData();
    assert.equal(second.fullSync, false);
    assert.deepEqual(second.changedHashes, ['b'.repeat(40)]);
    assert.deepEqual(rids, [0, 5], '第二次请求必须带上服务端返回的 rid');

    await assert.rejects(() => client.getSyncMainData(), /500/);
    const fourth = await client.getSyncMainData();
    assert.deepEqual(fourth, { fullSync: false, changedHashes: [], removedHashes: [] });
    assert.deepEqual(rids, [0, 5, 6, 6], '失败不应推进 rid，下一次仍用旧游标');
  } finally {
    server.close();
  }
});

test('qBittorrent: Tracker/Peer 详情映射', async () => {
  const { server, port } = await startServer(async (req, res) => {
    await readBody(req);
    if (qbLogin(req, res)) return;
    if (req.url.startsWith('/api/v2/torrents/trackers')) {
      sendJson(res, [
        { tier: 0, url: 'http://t/announce', status: 1, num_seeds: 2, num_peers: 3, num_downloaded: 4 },
        { tier: 1, url: 'http://t2/announce', status: 2 },
        { tier: 2, url: 'http://t3/announce', status: 3 },
        { tier: 3, url: 'http://t4/announce', status: 4 },
        { tier: 4, url: 'http://t5/announce', status: 99 },
      ]);
    } else if (req.url.startsWith('/api/v2/sync/torrentPeers')) {
      sendJson(res, { peers: {
        '192.168.1.9:6881': { port: 6881, client: 'qBittorrent/5.3.0', progress: 0.5, dl_speed: 100, up_speed: 20, country: 'CN', country_code: 'cn', encrypted: true, connection: 'I', downloaded: 10, uploaded: 5 },
        '2001:db8::1:6882': { port: 0, client: 'T', connection: 'O' },
      } });
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    const trackers = await client.getTrackers(TEST_HASH);
    assert.deepEqual(trackers.map(t => t.status), ['未联系', '工作中', '更新中', '未工作', '未知']);
    assert.equal(trackers[0].seeds, 2);
    assert.equal(trackers[0].peers, 3);
    assert.equal(trackers[0].downloaded, 4);

    const peers = await client.getPeers(TEST_HASH);
    assert.equal(peers[0].ip, '192.168.1.9');
    assert.equal(peers[0].port, 6881);
    assert.equal(peers[0].isIncoming, true);
    assert.equal(peers[0].isEncrypted, true);
    assert.equal(peers[1].ip, '2001:db8::1', 'IPv6 peer 的端口应从最后一个冒号拆分');
    assert.equal(peers[1].port, 6882);
    assert.equal(peers[1].isIncoming, false);
  } finally {
    server.close();
  }
});

test('qBittorrent: 种子状态与错误码映射覆盖各分支', () => {
  const client = new QBittorrentClient(qbConfig(1));
  const mapped = state => client.mapTorrent({ hash: TEST_HASH, name: 't', state, progress: 0 });
  assert.equal(mapped('pausedUP').status, 'stopped');
  assert.equal(mapped('stoppedDL').status, 'stopped');
  assert.equal(mapped('stoppedUP').stopped, true);
  assert.equal(mapped('checkingDL').status, 'checking');
  assert.equal(mapped('checkingDL').checking, true);
  assert.equal(mapped('error').status, 'error');
  assert.equal(mapped('missingFiles').error, 1);
  assert.equal(mapped('missingFiles').errorString, 'Missing files');
  assert.equal(mapped('downloading').status, 'downloading');
  assert.equal(mapped('metadl').status, 'downloading');
  assert.equal(mapped('allocating').status, 'downloading');
  assert.equal(mapped('uploading').status, 'seeding');
  assert.equal(mapped('stalledUP').status, 'seeding');
  assert.equal(client.mapTorrent({ hash: TEST_HASH, name: 't', progress: 1 }).status, 'seeding');
  assert.equal(client.mapTorrent({ hash: TEST_HASH, name: 't', progress: 0 }).status, 'unknown');

  const fallback = client.mapTorrent({ hash: TEST_HASH, name: 't', content_path: '/downloads/sub/file.bin' });
  assert.equal(fallback.downloadDir, '/downloads/sub', '无 save_path 时应从 content_path 推断目录');
});

test('qBittorrent: 批量动作端点映射与 deleteFiles 参数', async () => {
  const calls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    calls.push({ url: req.url, params: parseParams(body) });
    if (qbLogin(req, res)) return;
    res.writeHead(200);
    res.end('Ok.');
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    for (const action of ['start', 'stop', 'remove', 'reannounce', 'verify']) {
      await client.action(action, [TEST_HASH], action === 'remove');
    }
    assert.deepEqual(calls.slice(1).map(c => c.url), [
      '/api/v2/torrents/start', '/api/v2/torrents/stop', '/api/v2/torrents/delete',
      '/api/v2/torrents/reannounce', '/api/v2/torrents/recheck',
    ]);
    assert.ok(calls.slice(1).every(c => c.params.get('hashes') === TEST_HASH));
    assert.equal(calls[3].params.get('deleteFiles'), 'true');
    assert.equal(calls[1].params.has('deleteFiles'), false);
    await assert.rejects(() => client.action('explode', [TEST_HASH]), /不支持的操作/);
  } finally {
    server.close();
  }
});

test('qBittorrent: 传输统计、移动与带旧 Tracker 的替换', async () => {
  const calls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    calls.push({ url: req.url, params: parseParams(body) });
    if (qbLogin(req, res)) return;
    if (req.url === '/api/v2/transfer/info') {
      sendJson(res, { dl_info_speed: 11, up_info_speed: 22, nb_torrents: 3, extra: 'raw' });
    } else if (req.url.startsWith('/api/v2/torrents/trackers')) {
      sendJson(res, [
        { url: 'http://old/announce', status: 2 },
        { url: 'http://keep/announce', status: 2 },
      ]);
    } else {
      res.writeHead(200);
      res.end('Ok.');
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    assert.deepEqual(await client.getTransferInfo(), { downloadSpeed: 11, uploadSpeed: 22, torrentCount: 3 });
    assert.equal((await client.getRawStats()).extra, 'raw', '原生统计不应做字段映射');

    await client.moveTorrents([TEST_HASH], '/downloads/moved');
    const move = calls.find(c => c.url === '/api/v2/torrents/setLocation').params;
    assert.equal(move.get('hashes'), TEST_HASH);
    assert.equal(move.get('location'), '/downloads/moved');

    await client.replaceTrackers([TEST_HASH], 'http://absent/announce', 'http://new/announce');
    assert.equal(calls.filter(c => c.url.startsWith('/api/v2/torrents/removeTrackers')).length, 0, '无命中不应写入');

    await client.replaceTrackers([TEST_HASH], 'http://old/announce', 'http://new/announce');
    const remove = calls.find(c => c.url === '/api/v2/torrents/removeTrackers').params;
    const add = calls.find(c => c.url === '/api/v2/torrents/addTrackers').params;
    assert.equal(remove.get('hash'), TEST_HASH);
    assert.equal(remove.get('urls'), 'http://old/announce');
    assert.equal(add.get('hash'), TEST_HASH);
    assert.equal(add.get('urls'), 'http://new/announce');
  } finally {
    server.close();
  }
});

test('qBittorrent: 标签查询与改名/删除', async () => {
  const calls = [];
  const { server, port } = await startServer(async (req, res) => {
    const body = await readBody(req);
    calls.push({ url: req.url, params: parseParams(body) });
    if (qbLogin(req, res)) return;
    if (req.url === '/api/v2/torrents/tags') {
      sendJson(res, ['old', 'keep']);
    } else if (req.url === '/api/v2/torrents/info') {
      sendJson(res, [
        { hash: TEST_HASH, name: 'a', tags: 'old,keep' },
        { hash: 'b'.repeat(40), name: 'b', tags: 'old,keep' },
      ]);
    } else {
      res.writeHead(200);
      res.end('Ok.');
    }
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    assert.deepEqual(await client.getTags(), ['old', 'keep']);
    await client.createTag('new');
    await client.renameTag('old', 'new');
    await client.deleteTag('new');

    assert.ok(calls.some(c => c.url === '/api/v2/torrents/createTags' && c.params.get('tags') === 'new'));
    const added = calls.filter(c => c.url === '/api/v2/torrents/addTags');
    assert.deepEqual(added.flatMap(c => c.params.get('hashes').split('|')).sort(), [TEST_HASH, 'b'.repeat(40)].sort());
    const removed = calls.filter(c => c.url === '/api/v2/torrents/removeTags');
    assert.deepEqual(removed.flatMap(c => c.params.get('hashes').split('|')).sort(), [TEST_HASH, 'b'.repeat(40)].sort());
    assert.ok(calls.some(c => c.url === '/api/v2/torrents/deleteTags' && c.params.get('tags') === 'new'));
    assert.ok(calls.some(c => c.url === '/api/v2/torrents/deleteTags' && c.params.get('tags') === 'old'));

    const before = calls.length;
    await client.renameTag('same', 'same');
    assert.equal(calls.length, before, '同名改名不应发请求');
  } finally {
    server.close();
  }
});

test('qBittorrent: 仅 URL 添加种子时携带 urls 与 savepath', async () => {
  let body = '';
  const { server, port } = await startServer(async (req, res) => {
    body += (await readBody(req)).toString();
    if (qbLogin(req, res)) return;
    res.writeHead(200);
    res.end('Ok.');
  });

  try {
    const client = new QBittorrentClient(qbConfig(port));
    const magnet = 'magnet:?xt=urn:btih:' + TEST_HASH;
    await client.addTorrent({ urls: magnet, savePath: '/downloads/incoming' });
    assert.ok(body.includes('urls'), 'multipart 请求应包含 urls 字段');
    assert.ok(body.includes(magnet));
    assert.ok(body.includes('savepath'));
    assert.ok(body.includes('/downloads/incoming'));
  } finally {
    server.close();
  }
});
