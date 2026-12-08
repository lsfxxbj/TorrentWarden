import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rot13, encodeField, decodeField } from '../src/utils/rot13.js';
import { mapWithConcurrency, mapWithConcurrencySettled } from '../src/utils/concurrency.js';
import {
  isPrivateAddress, isValidUrlBase, validateTorrentLinks,
  validateTorrentLinksAsync, validateTrackerUrl,
} from '../src/utils/url-guard.js';

// crypto.js 在模块顶层读取 APP_SECRET，必须在动态 import 前设置，避免碰项目里的真实密钥文件
process.env.APP_SECRET = 'c'.repeat(64);
let encrypt;
let decrypt;

before(async () => {
  ({ encrypt, decrypt } = await import('../src/utils/crypto.js'));
});

test('rot13：只替换字母、自反、带前缀幂等且兼容明文', () => {
  assert.equal(rot13('Hello, https://a.com/123'), 'Uryyb, uggcf://n.pbz/123');
  assert.equal(rot13(rot13('Az09')), 'Az09');

  const encoded = encodeField('https://example.com/');
  assert.ok(encoded.startsWith('rot13:'));
  assert.equal(decodeField(encoded), 'https://example.com/');
  assert.equal(encodeField(encoded), encoded, '重复编码不应叠加');
  assert.equal(decodeField('https://plain.com/'), 'https://plain.com/', '历史明文原样返回');

  const list = ['https://a.com/', 'https://b.com/'];
  assert.deepEqual(decodeField(encodeField(list)), list);
  assert.equal(encodeField(''), '');
});

test('mapWithConcurrency：保持顺序且不超过并发上限', async () => {
  const items = Array.from({ length: 24 }, (_, i) => i);
  let active = 0;
  let maxActive = 0;

  const result = await mapWithConcurrency(items, async item => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return item * 2;
  }, 4);

  assert.deepEqual(result, items.map(i => i * 2));
  assert.ok(maxActive <= 4, `最大并发 ${maxActive} 超过上限 4`);
  assert.ok(maxActive > 1, '应当真正并发执行');
  assert.deepEqual(await mapWithConcurrency([], async x => x, 4), []);
});

test('mapWithConcurrency：首个失败后停止派发新任务', async () => {
  let started = 0;
  await assert.rejects(
    mapWithConcurrency(Array.from({ length: 60 }, (_, i) => i), async i => {
      started++;
      if (i === 0) throw new Error('boom');
      await new Promise(resolve => setTimeout(resolve, 25));
      return i;
    }, 2),
    /boom/
  );
  assert.ok(started < 60, `失败后不应继续派发全部任务（实际启动 ${started} 个）`);
});

test('crypto：GCM 往返、篡改检测、明文透传与旧 CBC 解密', () => {
  const enc = encrypt('hunter2');
  assert.match(enc, /^enc2:/, '新写入必须使用 GCM 格式');
  assert.equal(decrypt(enc), 'hunter2');
  assert.notEqual(encrypt('hunter2'), enc, '随机 IV 应使两次加密结果不同');

  const tampered = enc.slice(0, -1) + (enc.endsWith('0') ? '1' : '0');
  assert.throws(() => decrypt(tampered), /解密失败/, 'GCM 认证标签必须能发现篡改');

  assert.equal(decrypt('plaintext'), 'plaintext');
  assert.equal(decrypt(''), '');
  assert.equal(encrypt(''), '');

  // 历史 CBC 密文仍要可读，保证升级不必重置全部实例密码
  const key = crypto.createHash('sha256').update(process.env.APP_SECRET).digest();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const ciphertext = Buffer.concat([cipher.update('legacy', 'utf8'), cipher.final()]);
  const legacy = `enc:${iv.toString('hex')}:${ciphertext.toString('hex')}`;
  assert.equal(decrypt(legacy), 'legacy');
});

test('url-guard：私有地址、urlBase 与种子链接校验', () => {
  assert.equal(isPrivateAddress('127.0.0.1'), true);
  assert.equal(isPrivateAddress('192.168.1.9'), true);
  assert.equal(isPrivateAddress('169.254.169.254'), true);
  assert.equal(isPrivateAddress('::1'), true);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('not-an-ip'), true, '无法识别的地址一律按不安全处理');

  assert.equal(isValidUrlBase(''), true);
  assert.equal(isValidUrlBase('/transmission/rpc'), true);
  assert.equal(isValidUrlBase('transmission/rpc'), false);
  assert.equal(isValidUrlBase('https://evil.com/'), false);
  assert.equal(isValidUrlBase('/path\nwith-newline'), false);

  assert.equal(validateTorrentLinks('magnet:?xt=urn:btih:abc\nhttps://a.com/x.torrent'),
    'magnet:?xt=urn:btih:abc\nhttps://a.com/x.torrent');
  assert.throws(() => validateTorrentLinks('ftp://a.com/x'), /仅支持 http\/https\/magnet/);
  assert.throws(() => validateTorrentLinks('https://u:p@a.com/x'), /不允许包含用户名密码/);
});

test('mapWithConcurrencySettled：等待在途任务收尾并返回成功/失败明细', async () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  const { results, succeeded, failed } = await mapWithConcurrencySettled(items, async i => {
    // 让所有任务先进入在途状态，验证「失败后其余写仍会收尾」而不是被丢弃
    await new Promise(r => setTimeout(r, 2));
    if (i === 2 || i === 5) throw new Error(`fail-${i}`);
    return i * 10;
  }, 10);

  assert.deepEqual(failed.map(f => f.index), [2, 5], '每个失败都要定位到输入索引');
  assert.deepEqual(succeeded.map(s => s.index), [0, 1, 3, 4, 6, 7, 8, 9]);
  assert.equal(results[0], 0);
  assert.equal(results[9], 90);
  assert.equal(results[2], undefined, '失败项不写入结果数组');
  assert.deepEqual(await mapWithConcurrencySettled([], async x => x), { results: [], succeeded: [], failed: [] });
});

test('mapWithConcurrency：失败时错误对象携带部分成功明细', async () => {
  let err;
  try {
    await mapWithConcurrency([1, 2, 3, 4], async i => {
      await new Promise(r => setTimeout(r, 1));
      if (i === 3) throw new Error('boom');
      return i * 2;
    }, 4);
  } catch (e) {
    err = e;
  }
  assert.match(err.message, /boom/);
  assert.equal(err.failed.length, 1);
  assert.equal(err.failed[0].error.message, 'boom');
  assert.ok(err.succeeded.length >= 1, '应记录已生效的任务，避免上层盲目整批重试');
  assert.deepEqual(err.partialResults[0], 2);
});

test('crypto：旧 enc 格式损坏时明确抛错，不再把密文当明文返回', () => {
  assert.throws(() => decrypt('enc:only-two-fields'), /格式损坏/);
  assert.throws(() => decrypt('enc:'), /格式损坏/);
  assert.throws(() => decrypt('enc2:bad'), /字段数不正确/);
});

test('url-guard：字面量内网地址被拒绝，allowPrivate 开关可放行', () => {
  for (const url of ['http://127.0.0.1/x', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/x']) {
    assert.throws(() => validateTorrentLinks(url), /内网或保留地址/);
  }
  assert.equal(
    validateTorrentLinks('http://127.0.0.1/x', { allowPrivate: true }),
    'http://127.0.0.1/x',
    '内网部署可通过开关放行',
  );
  assert.equal(validateTorrentLinks('https://a.com/x.torrent'), 'https://a.com/x.torrent', '域名不应在同步阶段被误拒');
  assert.throws(() => validateTorrentLinks('https://a.com/x\rInjected: 1'), /非法控制字符/);
});

test('url-guard：严格异步校验接入 assertPublicTarget，allowPrivate 跳过 DNS', async () => {
  // allowPrivate=true 时不触发 DNS 解析，适合纯内网 / 离线部署
  assert.equal(
    await validateTorrentLinksAsync('magnet:?xt=urn:btih:abc\nhttp://127.0.0.1/x', { allowPrivate: true }),
    'magnet:?xt=urn:btih:abc\nhttp://127.0.0.1/x',
  );
  await assert.rejects(
    () => validateTorrentLinksAsync('http://127.0.0.1/x'),
    /不允许为内网或保留地址/,
  );
});

test('url-guard：tracker 地址协议白名单与 CRLF 注入防护', () => {
  assert.equal(validateTrackerUrl('http://t/announce'), 'http://t/announce');
  assert.equal(validateTrackerUrl('udp://tracker.example.com:80/announce'), 'udp://tracker.example.com:80/announce');
  assert.equal(validateTrackerUrl('  https://t/announce  '), 'https://t/announce');
  for (const bad of [
    'file:///etc/passwd',
    'http://t/announce\r\nhttp://evil/announce',
    'http://u:p@t/announce',
    'http://',
    '',
  ]) {
    assert.throws(() => validateTrackerUrl(bad), /tracker 地址/);
  }
});
