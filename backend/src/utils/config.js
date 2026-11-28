import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = process.env.CONFIG_FILE || path.join(__dirname, '..', '..', 'config', 'settings.json');

const DEFAULT_TTL = {
  fullTorrents: 30000,
  summaryInstances: 10000,
  summaryTracker: 60000,
  crossSeed: 30000,
};

// 补齐缺失的 TTL 键，避免用户手工编辑配置后 getConfig().cache.ttl.xxx 抛 TypeError
function withDefaults(parsed) {
  const source = parsed && typeof parsed === 'object' ? parsed : {};
  return {
    ...source,
    cache: {
      ...(source.cache || {}),
      ttl: { ...DEFAULT_TTL, ...(source.cache?.ttl || {}) },
    },
  };
}

let config = null;

function loadConfig() {
  let raw;
  try {
    raw = fs.readFileSync(CONFIG_FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') {
      config = withDefaults({});
      try {
        fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
        console.log('已创建默认配置文件:', CONFIG_FILE);
      } catch (writeErr) {
        console.warn('无法创建默认配置文件，使用内存默认配置:', writeErr.message);
      }
      return config;
    }
    throw new Error(`读取配置文件失败，已拒绝以默认配置覆盖: ${CONFIG_FILE} - ${e.message}`, { cause: e });
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(`配置文件解析失败，已拒绝覆盖原文件: ${CONFIG_FILE} - ${e.message}`, { cause: e });
  }
  config = withDefaults(parsed);
  return config;
}

export function getConfig() {
  if (!config) loadConfig();
  return config;
}

export function updateConfig(patch) {
  const current = getConfig();
  const ttl = { ...(current.cache?.ttl || {}), ...(patch.cache?.ttl || {}) };
  const next = {
    ...current,
    ...patch,
    cache: { ...(current.cache || {}), ...(patch.cache || {}), ttl },
  };
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2));
  } catch (e) {
    // 写盘失败必须让请求失败，否则前端会显示「已保存」但重启后配置丢失
    throw new Error(`写入配置文件失败: ${CONFIG_FILE} - ${e.message}`, { cause: e });
  }
  config = next;
  return config;
}
