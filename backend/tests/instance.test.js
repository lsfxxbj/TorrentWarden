import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 实例模型在模块加载时就会读取 DATA_FILE，因此必须在动态 import 之前把路径指到临时目录
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-instance-test-'));
process.env.APP_SECRET = 'b'.repeat(64);
process.env.DATA_FILE = path.join(TMP, 'clients.json');
process.env.CONFIG_FILE = path.join(TMP, 'settings.json');
process.env.NAVIGATION_FILE = path.join(TMP, 'navigation.json');
process.env.ICON_DIR = path.join(TMP, 'icons');

const ID = '11111111-1111-4111-8111-111111111111';
let server;
let port;
let versionRequests = 0;
let loginRequests = 0;
let instanceModel;
let clientFactory;
let instanceService;

before(async () => {
  server = http.createServer(async (req, res) => {
    await new Promise(resolve => {
      req.resume();
      req.on('end', resolve);
    });
    if (req.url === '/api/v2/auth/login') {
      loginRequests++;
      res.writeHead(200, { 'Set-Cookie': 'SID=ok; path=/' });
      res.end('Ok.');
    } else if (req.url === '/api/v2/app/version') {
      versionRequests++;
      res.writeHead(200);
      res.end('4.6.0');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;

  const { encrypt } = await import('../src/utils/crypto.js');
  fs.writeFileSync(process.env.DATA_FILE, JSON.stringify([{
    id: ID, name: 'real', type: 'qbittorrent', host: '127.0.0.1', port,
    username: 'u', password: encrypt('pw'), useSSL: false, urlBase: '',
    timeout: 10000, enabled: true, isDefault: true,
  }], null, 2));

  ({ default: instanceModel } = await import('../src/models/instance.model.js'));
  ({ default: clientFactory } = await import('../src/services/client.factory.js'));
  ({ default: instanceService } = await import('../src/services/instance.service.js'));
});

after(() => {
  server?.close();
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // 临时目录清理失败不影响测试结果
  }
});

const formData = () => ({
  id: ID, name: 'real', type: 'qbittorrent', host: '127.0.0.1', port,
  username: 'u', password: 'pw', useSSL: false, urlBase: '',
});

test('测试连接不会踢掉真实实例的客户端缓存', async () => {
  const inst = instanceModel.findById(ID);
  assert.ok(inst, '隔离数据文件应能被加载');

  const before = clientFactory.getClient(inst);
  // 先让真实客户端完成一次登录，才能判断后续是否发生「重新登录」
  assert.equal(await before.getVersion(), '4.6.0');
  const loginBefore = loginRequests;
  assert.deepEqual(await instanceService.testConnection(formData()), { ok: true });

  const afterClient = clientFactory.getClient(inst);
  assert.equal(afterClient, before, '测试连接不能替换缓存中的真实 client');
  assert.equal(loginRequests - loginBefore, 1, '只有临时测试客户端应发起登录');

  // 真实客户端仍能正常工作，且无需重新登录
  const loginAfterTest = loginRequests;
  assert.equal(await before.getVersion(), '4.6.0');
  assert.equal(loginRequests, loginAfterTest, '不应因为测试连接而触发重新登录');
});

test('getInstancesWithVersion(force) 能绕过版本缓存', async () => {
  versionRequests = 0;
  await instanceService.getInstancesWithVersion(true);   // 主动刷新：探测一次
  assert.equal(versionRequests, 1);

  await instanceService.getInstancesWithVersion(false);  // 命中 60s TTL
  assert.equal(versionRequests, 1);

  await instanceService.getInstancesWithVersion(true);   // 强制刷新：再次探测
  assert.equal(versionRequests, 2);
});

test('IPv6 主机保存时自动补方括号，且幂等', async () => {
  const created = await instanceService.createInstance({
    name: 'v6', type: 'qbittorrent', host: '::1', port: 8080,
    username: 'u', password: 'pw', useSSL: false, urlBase: '',
  });
  assert.equal(created.host, '[::1]');

  const bracketed = await instanceService.createInstance({
    name: 'v6-bracket', type: 'qbittorrent', host: '[::1]', port: 8080,
    username: 'u', password: 'pw', useSSL: false, urlBase: '',
  });
  assert.equal(bracketed.host, '[::1]');

  const zone = instanceService.createInstance({
    name: 'v6-zone', type: 'qbittorrent', host: 'fe80::1%eth0', port: 8080,
    username: 'u', password: 'pw', useSSL: false, urlBase: '',
  });
  await assert.rejects(zone, /无效的主机地址/);

  assert.ok(!('password' in created) && created.hasPassword === true, '返回值不能泄露密码');
});

test('实例 CRUD：创建、更新保留密码、缓存失效、设默认与删除回退', async () => {
  const created = await instanceService.createInstance({
    name: 'crud', type: 'qbittorrent', host: '127.0.0.1', port,
    username: 'u', password: 'pw', useSSL: false, urlBase: '',
  });
  assert.equal(created.hasPassword, true);
  assert.ok(!('password' in created), '创建结果不能包含明文密码');

  const cachedBefore = clientFactory.getClient(instanceModel.findById(created.id));
  const updated = await instanceService.updateInstance(created.id, { name: 'crud-renamed', password: '' });
  assert.equal(updated.name, 'crud-renamed');
  assert.equal(instanceModel.findById(created.id).password, 'pw', '空密码不能覆盖原凭据');
  assert.notEqual(clientFactory.getClient(instanceModel.findById(created.id)), cachedBefore, '更新后客户端缓存应失效');

  const def = await instanceService.setDefaultInstance(created.id);
  assert.equal(def.isDefault, true);
  assert.equal(instanceModel.findById(ID).isDefault, false, '设置默认实例应取消其他实例的默认标记');

  await instanceService.deleteInstance(created.id);
  assert.equal(instanceModel.findById(created.id), undefined);
  assert.equal(instanceModel.findById(ID).isDefault, true, '删除默认实例后应回退到剩余实例');

  await assert.rejects(() => instanceService.updateInstance('bad-id', { name: 'x' }), /无效的实例 ID/);
  await assert.rejects(() => instanceService.deleteInstance('00000000-0000-0000-0000-000000000000'), /实例不存在/);
});

test('版本探测失败按 TTL 缓存，禁用实例不探测', async () => {
  let failVersionRequests = 0;
  const failServer = http.createServer(async (req, res) => {
    await new Promise(resolve => { req.resume(); req.on('end', resolve); });
    if (req.url === '/api/v2/auth/login') {
      res.writeHead(200, { 'Set-Cookie': 'SID=ok; path=/' });
      res.end('Ok.');
    } else if (req.url === '/api/v2/app/version') {
      failVersionRequests++;
      res.writeHead(500);
      res.end('offline');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(resolve => failServer.listen(0, '127.0.0.1', resolve));
  const failPort = failServer.address().port;

  const offline = await instanceService.createInstance({
    name: 'offline', type: 'qbittorrent', host: '127.0.0.1', port: failPort,
    username: 'u', password: 'pw', useSSL: false, urlBase: '',
  });
  const disabled = await instanceService.createInstance({
    name: 'disabled', type: 'qbittorrent', host: '127.0.0.1', port: failPort,
    username: 'u', password: 'pw', useSSL: false, urlBase: '', enabled: false,
  });

  try {
    const first = await instanceService.getInstancesWithVersion(false);
    assert.equal(first.find(i => i.id === offline.id).clientVersion, null);
    assert.equal(first.find(i => i.id === disabled.id).clientVersion, null);
    assert.equal(failVersionRequests, 1, '失败探测只应发生一次');

    await instanceService.getInstancesWithVersion(false);
    assert.equal(failVersionRequests, 1, 'TTL 内不应重复探测不可达实例');

    await instanceService.getInstancesWithVersion(true);
    assert.equal(failVersionRequests, 2, '强制刷新应绕过失败缓存');
  } finally {
    await instanceService.deleteInstance(offline.id);
    await instanceService.deleteInstance(disabled.id);
    failServer.close();
  }
});
