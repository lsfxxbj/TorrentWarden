import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import axios from 'axios';
import { ICON_DIR } from '../utils/paths.js';
import { assertPublicTarget, assertRedirectTarget } from '../utils/url-guard.js';
import { encodeField, decodeField } from '../utils/rot13.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
// 导航项属于用户配置，保存在 config/ 下
const DATA_FILE = process.env.NAVIGATION_FILE || path.join(PROJECT_ROOT, 'config', 'navigation.json');
// ICON_DIR 由 utils/paths.js 统一提供，与 app.js 的 /icons 静态服务保持同源

let navigationItems = [];

function normalizeName(name) {
  if (!name) return '';
  const normalized = name.toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized || /^[\u4e00-\u9fa5]+$/.test(normalized)) return '';
  return normalized;
}

// 兼容完整 URL 与裸域名，避免 new URL() 抛错导致新增/编辑导航项 500
function toAbsoluteUrl(domain) {
  const trimmed = String(domain || '').trim();
  if (!trimmed) return null;
  const base = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL('/favicon.ico', base).href;
  } catch {
    return null;
  }
}

function getHostname(domain) {
  const url = toAbsoluteUrl(domain);
  if (!url) return 'default';
  try {
    return new URL(url).hostname.replace(/\./g, '_');
  } catch {
    return 'default';
  }
}

// 从配置读取时解码：应用内部（统计匹配、图标下载、前端展示）始终使用明文
function decodeItem(item, index) {
  let domains = decodeField(item.domains);
  if (!Array.isArray(domains)) {
    domains = item.domain ? [decodeField(item.domain)] : [];
  }
  return {
    id: item.id || crypto.randomUUID(),
    name: item.name || '',
    nickname: item.nickname || '',
    iconUrl: item.iconUrl || null,
    domains,
    trackers: Array.isArray(item.trackers) ? decodeField(item.trackers) : [],
    openDate: item.openDate || item.openTime || '',
    closeDate: item.closeDate || item.closeTime || '',
    online: item.online !== undefined ? item.online : false,
    owned: item.owned !== undefined ? item.owned : false,
    sortOrder: item.sortOrder !== undefined ? item.sortOrder : index + 1,
    createdAt: item.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19),
  };
}

// 位图白名单：SVG 作为独立文档被访问时可执行脚本，不能落入公开静态目录
const ICON_MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/bmp': 'bmp',
};
const MAX_ICON_BYTES = 512 * 1024;

// 下载图标到 ICON_DIR，返回实际落盘的文件名（扩展名以 Content-Type 为准）
async function downloadIconFromUrl(url, filenameBase) {
  try {
    // 默认拒绝内网 / 保留地址（含云元数据），需要访问内网图床时显式放开
    await assertPublicTarget(url, {
      allowPrivate: process.env.ALLOW_PRIVATE_ICON_HOSTS === 'true',
    });

    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 5000,
      maxContentLength: MAX_ICON_BYTES,
      maxBodyLength: MAX_ICON_BYTES,
      maxRedirects: 3,
      beforeRedirect: assertRedirectTarget,
    });

    const contentType = String(response.headers['content-type'] || '')
      .toLowerCase().split(';')[0].trim();
    const ext = ICON_MIME_TO_EXT[contentType];
    if (!ext) {
      console.warn(`图标下载被拒绝（不支持的内容类型 ${contentType || '未知'}）: ${url}`);
      return null;
    }

    const buffer = Buffer.from(response.data);
    if (buffer.length === 0 || buffer.length > MAX_ICON_BYTES) {
      console.warn(`图标下载被拒绝（内容大小 ${buffer.length}）: ${url}`);
      return null;
    }

    await fs.mkdir(ICON_DIR, { recursive: true });
    // filenameBase 已由 normalizeName 过滤，这里再用 basename 兜底防止路径分隔符
    const fileName = `${path.basename(filenameBase)}.${ext}`;
    await fs.writeFile(path.join(ICON_DIR, fileName), buffer);
    return fileName;
  } catch (e) {
    console.warn(`图标下载失败: ${url} - ${e.message}`);
    return null;
  }
}

// 把远程图标 URL 本地化；按「规范化前缀 + 任意扩展名」查找已下载文件，避免重复下载
async function localizeIcon(item) {
  if (!item.iconUrl || !/^https?:\/\//i.test(item.iconUrl)) return false;
  const existingFiles = await fs.readdir(ICON_DIR).catch(() => []);
  const rawName = item.iconUrl.split('/').pop().split('?')[0] || '';
  const base = rawName.replace(/\.[^.]+$/, '') || normalizeName(item.name) || getHostname(item.domains?.[0]);
  const safeBase = normalizeName(base) || getHostname(item.domains?.[0]);

  const matched = existingFiles.find(f => f.startsWith(`${safeBase}.`));
  if (matched) {
    item.iconUrl = matched;
    return true;
  }

  const downloaded = await downloadIconFromUrl(item.iconUrl, safeBase);
  if (downloaded) {
    item.iconUrl = downloaded;
    return true;
  }
  console.warn(`无法同步图标，保留原 URL: ${item.iconUrl}`);
  return false;
}

async function syncRemoteIcons() {
  const items = navigationItems.filter(it => it.iconUrl && /^https?:\/\//i.test(it.iconUrl));
  if (items.length === 0) return false;
  await fs.mkdir(ICON_DIR, { recursive: true });
  // 并行下载，避免多个远程图标串行时每个 5 秒超时拖慢启动
  const results = await Promise.all(items.map(localizeIcon));
  return results.some(Boolean);
}

// 从站点域名获取 favicon（新增导航项且未指定图标时使用）
async function downloadIcon(domains, name) {
  if (!Array.isArray(domains) || domains.length === 0) return null;
  const faviconUrl = toAbsoluteUrl(domains[0]);
  if (!faviconUrl) return null;
  const filenameBase = normalizeName(name) || getHostname(domains[0]);
  return downloadIconFromUrl(faviconUrl, filenameBase);
}

async function loadNavigation() {
  let raw;
  try {
    raw = await fs.readFile(DATA_FILE, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') {
      throw new Error(`读取导航数据文件失败，已拒绝以空列表覆盖: ${DATA_FILE} - ${e.message}`, { cause: e });
    }
    raw = '[]';
    try {
      await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
      await fs.writeFile(DATA_FILE, raw);
      console.log('已创建导航数据文件:', DATA_FILE);
    } catch (writeErr) {
      console.warn('无法创建导航数据文件:', writeErr.message);
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(`导航数据文件解析失败，已拒绝覆盖原文件: ${DATA_FILE} - ${e.message}`, { cause: e });
  }

  const source = Array.isArray(parsed) ? parsed : [];
  const normalized = source.map(decodeItem);
  // 与「解码后的原始项」比较，避免编码值 vs 明文永远不同导致每次启动都回写
  const decodedSource = source.map((item, i) => decodeItem(item, i));
  const structureChanged = JSON.stringify(normalized) !== JSON.stringify(decodedSource);
  navigationItems = normalized;

  const iconsChanged = await syncRemoteIcons();
  // 仅在确实发生迁移/图标本地化时回写，避免每次启动都改写被 git 追踪的配置文件
  if (structureChanged || iconsChanged) {
    await saveNavigation();
  }
}

// 串行写队列：并发请求按调用顺序落盘，避免后写覆盖先写与未处理的 rejection
let writeQueue = Promise.resolve();

async function saveNavigation() {
  // 落盘时编码 domains/trackers；内存中的 navigationItems 保持明文供应用使用
  const encodedItems = navigationItems.map(item => ({
    ...item,
    domains: encodeField(item.domains),
    trackers: encodeField(item.trackers),
  }));
  const content = JSON.stringify(encodedItems, null, 2);
  const result = writeQueue.then(async () => {
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    await fs.writeFile(DATA_FILE, content);
  });
  writeQueue = result.catch(() => {});
  return result;
}

await loadNavigation();

const navigationModel = {
  getAll() {
    return [...navigationItems].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  },
  findById(id) {
    return navigationItems.find(item => item.id === id) || null;
  },
  async create(data) {
    const item = {
      id: crypto.randomUUID(),
      ...data,
      sortOrder: data.sortOrder || (navigationItems.length + 1),
      createdAt: data.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19),
    };
    if (item.domains?.length > 0 && !item.iconUrl) {
      item.iconUrl = await downloadIcon(item.domains, item.name);
    } else {
      await localizeIcon(item);
    }
    navigationItems.push(item);
    await saveNavigation();
    return item;
  },
  async update(id, patch) {
    const index = navigationItems.findIndex(item => item.id === id);
    if (index === -1) return null;
    const updated = { ...navigationItems[index], ...patch, id };
    // 只有显式传入远程 URL 时才重新本地化；编辑名称/域名不再重置已有图标
    await localizeIcon(updated);
    navigationItems[index] = updated;
    await saveNavigation();
    return updated;
  },
  async delete(id) {
    const index = navigationItems.findIndex(item => item.id === id);
    if (index === -1) return false;
    navigationItems.splice(index, 1);
    await saveNavigation();
    return true;
  },
};

export default navigationModel;
