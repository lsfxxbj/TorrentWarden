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
let iconRequests = [];

before(async () => {
  // mock 站点：提供 /favicon.ico 与自定义图标路径 /assets/images/512.png（PNG 内容）
  iconServer = http.createServer((req, res) => {
    iconHits++;
    iconRequests.push(req.url);
    if (req.url === '/favicon.ico' || req.url === '/assets/images/512.png') {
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
  assert.equal(item.iconUrl, null, '任意完整 URL 都会被清空');
  assert.equal(item.iconFile, 'oldsite.png', '仍按域名 + /favicon.ico 下载，文件名 name+扩展');
});

test('iconUrl 为站内路径时按 domains[0] + iconUrl 下载，删除后可重下', async () => {
  const domain = `http://127.0.0.1:${iconPort}`;
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const site = {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'zhuque',
    nickname: '朱雀',
    iconUrl: '/assets/images/512.png',
    domains: [domain],
    trackers: [],
    sortOrder: 1,
  };

  const before = iconRequests.length;
  const model1 = await freshModel([site]);
  const first = model1.getAll()[0];
  assert.equal(first.iconUrl, '/assets/images/512.png', '合法的站内路径应保留');
  assert.equal(first.iconFile, 'zhuque.png', '文件名仍为 name + 实际扩展名');
  assert.ok(fs.existsSync(path.join(process.env.ICON_DIR, 'zhuque.png')));
  const requests1 = iconRequests.slice(before);
  assert.ok(requests1.includes('/assets/images/512.png'), '应从 iconUrl 指定路径下载');
  assert.ok(!requests1.includes('/favicon.ico'), '有 iconUrl 时不应再请求默认 favicon');

  const persisted = JSON.parse(fs.readFileSync(process.env.NAVIGATION_FILE, 'utf8'));
  assert.equal(persisted[0].iconUrl, '/assets/images/512.png', '配置应保留站内路径');

  // 删除本地图标后重启，仍按同一路径重下
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const before2 = iconRequests.length;
  const model2 = await freshModel([site]);
  assert.equal(model2.getAll()[0].iconFile, 'zhuque.png');
  assert.ok(fs.existsSync(path.join(process.env.ICON_DIR, 'zhuque.png')));
  assert.ok(iconRequests.slice(before2).includes('/assets/images/512.png'));
});

test('协议相对或反斜杠形式的 iconUrl 会被拒绝并回退到 favicon.ico', async () => {
  const domain = `http://127.0.0.1:${iconPort}`;
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const site = {
    id: '44444444-4444-4444-8444-444444444444',
    name: 'badpath',
    iconUrl: '//evil.example.com/icon.png',
    domains: [domain],
    trackers: [],
    sortOrder: 1,
  };
  const before = iconRequests.length;
  const model = await freshModel([site]);
  assert.equal(model.getAll()[0].iconUrl, null);
  assert.equal(model.getAll()[0].iconFile, 'badpath.png');
  const requests = iconRequests.slice(before);
  assert.ok(requests.includes('/favicon.ico'));
  assert.ok(!requests.some(url => url.includes('evil.example.com')));
});

test('data URI 图标直接解码落盘，删除后可重建', async () => {
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const dataUri = `data:image/PNG;base64,${PNG_1x1.toString('base64')}`;
  const site = {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'yemapt',
    iconUrl: dataUri,
    domains: [],
    trackers: [],
    sortOrder: 1,
  };

  const before = iconRequests.length;
  const model1 = await freshModel([site]);
  const first = model1.getAll()[0];
  assert.equal(first.iconUrl, `data:image/png;base64,${PNG_1x1.toString('base64')}`, 'MIME 应规范化为小写并保留 data URI');
  assert.equal(first.iconFile, 'yemapt.png');
  const file = path.join(process.env.ICON_DIR, 'yemapt.png');
  assert.ok(fs.readFileSync(file).equals(PNG_1x1), '落盘内容应为解码后的图片');
  assert.equal(iconRequests.length, before, '内嵌图标不应发起 HTTP 下载');

  // 删除后重建：data URI 仍在配置里，重启应重新落盘
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const model2 = await freshModel([site]);
  assert.equal(model2.getAll()[0].iconFile, 'yemapt.png');
  assert.ok(fs.readFileSync(file).equals(PNG_1x1));
});

test('非位图 data URI 会被拒绝并回退到 favicon.ico', async () => {
  const domain = `http://127.0.0.1:${iconPort}`;
  fs.rmSync(process.env.ICON_DIR, { recursive: true, force: true });
  const site = {
    id: '66666666-6666-4666-8666-666666666666',
    name: 'badsvg',
    iconUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
    domains: [domain],
    trackers: [],
    sortOrder: 1,
  };
  const before = iconRequests.length;
  const model = await freshModel([site]);
  assert.equal(model.getAll()[0].iconUrl, null, 'SVG 等可执行脚本的格式必须拒绝');
  assert.equal(model.getAll()[0].iconFile, 'badsvg.png');
  assert.ok(iconRequests.slice(before).includes('/favicon.ico'));
});
