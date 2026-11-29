import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 隔离运行时数据：navigation.model.js 在 import 时即加载配置并同步图标
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-nav-icons-'));
process.env.NAVIGATION_FILE = path.join(TMP, 'navigation.json');
process.env.ICON_DIR = path.join(TMP, 'icons');
process.env.APP_SECRET = 'c'.repeat(64);
// 测试用本地 mock 服务器，需放开内网图标地址校验
process.env.ALLOW_PRIVATE_ICON_HOSTS = 'true';

const PNG_1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let iconServer;
let iconPort;
let iconHits = 0;

before(async () => {
  // mock 站点：提供 /favicon.ico（PNG 内容）
  iconServer = http.createServer((req, res) => {
    iconHits++;
    if (req.url === '/favicon.ico') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(PNG_1x1);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise(resolve => iconServer.listen(0, '127.0.0.1', resolve));
  iconPort = iconServer.address().port;
});

after(() => {
  iconServer?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

// 用查询串绕过 ESM 缓存，让每次 import 重新执行 loadNavigation
async function freshModel(navigation) {
  fs.writeFileSync(process.env.NAVIGATION_FILE, JSON.stringify(navigation, null, 2));
  const modelPath = new URL('../src/models/navigation.model.js', import.meta.url).href;
  const mod = await import(`${modelPath}?t=${Date.now()}-${Math.random()}`);
  return mod.default;
}

test('图标契约：iconUrl 留空、iconFile 为 name+扩展、删除后可重下', async () => {
  const domain = `http://127.0.0.1:${iconPort}`;
  const site = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'testsite',
    iconUrl: 'testsite.ico', // 历史遗留的文件名，应被丢弃
    domains: [domain],
    trackers: [],
    online: true,
    owned: false,
    sortOrder: 1,
  };

  // 第一次加载：自动下载图标，iconUrl 被清空
  const model1 = await freshModel([site]);
  const first = model1.getAll()[0];
  assert.equal(first.iconUrl, null, 'iconUrl 必须留空，不能保存文件名或路径');
  assert.equal(first.iconFile, 'testsite.png', 'iconFile 应为 name + 实际扩展名（mock 返回 PNG）');
  assert.ok(fs.existsSync(path.join(process.env.ICON_DIR, 'testsite.png')));
  assert.ok(iconHits > 0, '应发起过图标下载请求');

  // 配置也应回写为留空
  const persisted = JSON.parse(fs.readFileSync(process.env.NAVIGATION_FILE, 'utf8'));
  assert.equal(persisted[0].iconUrl, null, '落盘配置的 iconUrl 也应留空');

  // 删除图标目录，模拟用户清理
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  assert.equal(fs.existsSync(path.join(process.env.ICON_DIR, 'testsite.png')), false);

  // 第二次加载：配置里 iconUrl 仍为空，应重新下载
  const hitsBefore = iconHits;
  const model2 = await freshModel([site]);
  const second = model2.getAll()[0];
  assert.equal(second.iconFile, 'testsite.png', '重下后 iconFile 仍正确');
  assert.ok(fs.existsSync(path.join(process.env.ICON_DIR, 'testsite.png')), '删除后重启应重新下载图标');
  assert.ok(iconHits > hitsBefore, '应再次发起下载请求');
});

test('外部传入的 iconUrl 值会被忽略（一律留空）', async () => {
  const domain = `http://127.0.0.1:${iconPort}`;
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const site = {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'oldsite',
    iconUrl: 'https://example.com/weird.png', // 任意非空值都应被丢弃
    domains: [domain],
    trackers: [],
    sortOrder: 1,
  };
  const model = await freshModel([site]);
  const item = model.getAll()[0];
  assert.equal(item.iconUrl, null, '任意 iconUrl 都被清空');
  assert.equal(item.iconFile, 'oldsite.png', '仍按域名 + /favicon.ico 下载，文件名 name+扩展');
});
