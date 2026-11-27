import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_FILE = process.env.CONFIG_FILE || path.join(__dirname, '..', '..', 'config', 'settings.json');

const DEFAULT_CONFIG = {
  cache: {
    ttl: {
      fullTorrents: 30000,
      transmissionSnapshot: 600000,
      summaryInstances: 10000,
      summaryTracker: 60000,
      crossSeed: 30000,
    },
  },
};

let config = null;

function loadConfig() {
  let raw;
  try {
    raw = fs.readFileSync(CONFIG_FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') {
      // 文件不存在：创建默认配置是安全的
      config = { ...DEFAULT_CONFIG };
      try {
        fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
        console.log('已创建默认配置文件:', CONFIG_FILE);
      } catch (writeErr) {
        console.warn('无法创建默认配置文件，使用内存默认配置:', writeErr.message);
      }
      return config;
    }
    // 文件存在但读不出来：拒绝用默认配置覆盖，否则一次权限/磁盘故障就会清空用户配置
    throw new Error(`读取配置文件失败，已拒绝以默认配置覆盖: ${CONFIG_FILE} - ${e.message}`);
  }

  try {
    config = JSON.parse(raw);
  } catch (e) {
    // JSON 损坏：绝不回写，避免把用户配置永久覆盖成默认值
    throw new Error(`配置文件解析失败，已拒绝覆盖原文件: ${CONFIG_FILE} - ${e.message}`);
  }
  return config;
}

export function getConfig() {
  if (!config) {
    loadConfig();
  }
  return config;
}

export function updateConfig(patch) {
  const current = getConfig();
  // 深度合并（简单实现，只处理 cache.ttl 嵌套）
  if (patch.cache && patch.cache.ttl) {
    current.cache = current.cache || {};
    current.cache.ttl = { ...current.cache.ttl, ...patch.cache.ttl };
  } else {
    // 其他一级属性直接替换
    Object.assign(current, patch);
  }
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(current, null, 2));
  } catch (e) {
    console.warn('写入配置文件失败', e);
  }
  return current;
}