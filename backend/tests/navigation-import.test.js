import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 隔离运行时数据：navigation.model.js 在 import 时即加载配置并同步图标
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-nav-import-'));
process.env.NAVIGATION_FILE = path.join(TMP, 'navigation.json');
process.env.ICON_DIR = path.join(TMP, 'icons');
process.env.APP_SECRET = 'c'.repeat(64);
process.env.ALLOW_PRIVATE_ICON_HOSTS = 'true';
// controller 会连带加载 instance.model / settings，全部隔离到临时目录
process.env.DATA_FILE = path.join(TMP, 'clients.json');
process.env.CONFIG_FILE = path.join(TMP, 'settings.json');

const BASE = 'http://127.0.0.1:1'; // 连接会被立即拒绝，避免测试依赖真实站点

let controller;

before(async () => {
  controller = await import('../src/controllers/navigation.controller.js');
});

after(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

async function freshModel(navigation) {
  fs.writeFileSync(process.env.NAVIGATION_FILE, JSON.stringify(navigation, null, 2));
  const modelPath = new URL('../src/models/navigation.model.js', import.meta.url).href;
  const mod = await import(`${modelPath}?t=${Date.now()}-${Math.random()}`);
  return mod.default;
}

test('导入合并：名称匹配覆盖标量、域名/tracker 去重合并、id 保留', async () => {
  const model = await freshModel([{
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'alpha',
    nickname: '老昵称',
    domains: [`${BASE}/a`],
    trackers: [`${BASE}/ta`],
    openDate: '2020-01-01',
    closeDate: '',
    online: false,
    owned: false,
    sortOrder: 1,
  }]);

  const result = await model.importItems([{
    name: 'alpha',
    nickname: '新昵称',
    domains: [`${BASE}/a`, `${BASE}/a2`, `${BASE}/a2`],
    trackers: [`${BASE}/ta`, `${BASE}/tb`],
    openDate: '2021-02-03',
  }]);

  assert.equal(result.matched, 1);
  assert.equal(result.added, 0);
  assert.equal(result.total, 1);
  const item = result.items[0];
  assert.equal(item.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '匹配项保留原 id');
  assert.equal(item.nickname, '新昵称');
  assert.equal(item.openDate, '2021-02-03');
  assert.equal(item.closeDate, '', '未提供 closeDate 时保留原值');
  assert.deepEqual(item.domains, [`${BASE}/a`, `${BASE}/a2`]);
  assert.deepEqual(item.trackers, [`${BASE}/ta`, `${BASE}/tb`]);

  const persisted = JSON.parse(fs.readFileSync(process.env.NAVIGATION_FILE, 'utf8'));
  assert.equal(persisted[0].nickname, '新昵称', '合并结果应落盘');
  assert.ok(!('_provided' in persisted[0]), '内部字段不应写入配置');
});

test('导入合并：昵称/域名/tracker 任一匹配，未匹配项追加', async () => {
  const model = await freshModel([
    { id: 'id-a', name: 'a', nickname: 'nick-a', domains: [`${BASE}/a`], trackers: [], sortOrder: 1 },
    { id: 'id-b', name: 'b', nickname: 'nick-b', domains: [], trackers: [`${BASE}/tb`], sortOrder: 2 },
    { id: 'id-c', name: 'c', nickname: 'nick-c', domains: [`${BASE}/c`], trackers: [], sortOrder: 3 },
    { id: 'id-d', name: 'd', nickname: 'nick-d', domains: [], trackers: [], sortOrder: 4 },
  ]);

  const result = await model.importItems([
    { name: 'a2', nickname: 'nick-a', domains: [`${BASE}/a2`], trackers: [] },
    { name: 'b2', nickname: 'nick-b2', domains: [], trackers: [`${BASE}/tb`] },
    { name: 'c2', nickname: 'nick-c2', domains: [`${BASE}/c/`], trackers: [] },
    { name: 'new', nickname: 'nick-new', domains: [`${BASE}/new`], trackers: [] },
  ]);

  assert.equal(result.matched, 3);
  assert.equal(result.added, 1);
  assert.equal(result.total, 5, '3 项合并 + 1 项未匹配的原有站点 + 1 项新增');
  const byName = Object.fromEntries(result.items.map(item => [item.name, item]));
  assert.equal(byName.a2.id, 'id-a', '按昵称匹配');
  assert.deepEqual(byName.a2.domains, [`${BASE}/a`, `${BASE}/a2`]);
  assert.equal(byName.b2.id, 'id-b', '按 tracker 匹配');
  assert.equal(byName.c2.id, 'id-c', '按域名匹配（忽略末尾斜杠）');
  assert.deepEqual(byName.c2.domains, [`${BASE}/c`], '末尾斜杠差异视为同一域名，去重后保留原写法');
  assert.equal(byName.new.nickname, 'nick-new', '未匹配项新增');
});

test('导入支持导出数据包装对象与 rot13 编码的原始配置', async () => {
  const model = await freshModel([{
    id: 'id-old',
    name: 'old',
    nickname: 'old',
    domains: [`${BASE}/old`],
    trackers: [],
    sortOrder: 1,
  }]);

  const result = await model.importItems({
    type: 'navigation-data',
    exportedAt: '2026-11-30T00:00:00.000Z',
    config: [{
      name: 'old',
      nickname: '新',
      // rot13 只编码字母：uggc://127.0.0.1:1/byq -> http://127.0.0.1:1/old
      // gbyq -> told
      domains: ['rot13:uggc://127.0.0.1:1/byq'],
      trackers: ['rot13:uggc://127.0.0.1:1/gbyq'],
      seedCount: 99, // 统计字段应被忽略
    }],
  }.config);

  assert.equal(result.matched, 1);
  const item = result.items[0];
  assert.deepEqual(item.domains, [`${BASE}/old`]);
  assert.deepEqual(item.trackers, [`${BASE}/told`]);
  assert.ok(!('seedCount' in item), '统计字段不应写入配置');
});

test('导入内容提取与校验', () => {
  assert.deepEqual(controller.extractImportItems([{ name: 'x' }]), [{ name: 'x' }]);
  assert.deepEqual(controller.extractImportItems({ config: [{ name: 'x' }] }), [{ name: 'x' }]);
  assert.deepEqual(controller.extractImportItems({ data: [{ name: 'x' }] }), [{ name: 'x' }]);
  assert.equal(controller.extractImportItems({ foo: [] }), null);
  assert.equal(controller.validateImportItems([]), '导入内容必须是非空 JSON 数组或包含 config/items/data 的对象');
  assert.match(controller.validateImportItems([{ nickname: 'x' }]), /缺少名称/);
  assert.match(controller.validateImportItems([{ name: 'x', domains: 'not-array' }]), /domains 必须是字符串数组/);
  assert.match(controller.validateImportItems([{ name: 'x', online: 'yes' }]), /online 必须是布尔值/);
  assert.equal(controller.validateImportItems([{ name: 'x', domains: [`${BASE}/x`] }]), null);
});
