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
