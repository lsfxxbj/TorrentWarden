import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import QBittorrentClient from '../src/clients/QBittorrentClient.js';
import TransmissionClient from '../src/clients/TransmissionClient.js';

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
