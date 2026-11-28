import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { rot13, encodeField, decodeField } from '../src/utils/rot13.js';
import { mapWithConcurrency } from '../src/utils/concurrency.js';
import { isPrivateAddress, isValidUrlBase, validateTorrentLinks } from '../src/utils/url-guard.js';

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
