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
// 导航项 ID -> 实际落盘图标文件名（name + 扩展名）。扩展名以下载内容为准，
// 所以只在下载成功后才知道，用内存 Map 记录；启动时由 syncRemoteIcons 填充。
const iconFiles = new Map();

function normalizeName(name) {
  if (!name) return '';
  const normalized = name.toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized || /^[\u4e00-\u9fa5]+$/.test(normalized)) return '';
  return normalized;
}

// 图标下载地址固定由域名 + /favicon.ico 拼接；本地文件名另有固定规则（name + 扩展名）。
// iconUrl 字段留空即可（历史数据里保存的文件名一律丢弃，避免拼错地址）。
const DEFAULT_ICON_PATH = '/favicon.ico';

// 把域名 + 默认路径拼成完整图标 URL。
// 兼容完整 URL 与裸域名，避免 new URL() 抛错导致新增/编辑导航项 500。
function toAbsoluteUrl(domain, iconPath = DEFAULT_ICON_PATH) {
  const trimmed = String(domain || '').trim();
  if (!trimmed) return null;
  const base = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(iconPath, base).href;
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
    // iconUrl 留空：下载地址由域名 + /favicon.ico 固定拼接，不依赖此字段
    iconUrl: null,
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

// 本地图标固定文件名：name + 下载内容决定的扩展名。
// 与 iconUrl 彻底解耦：删掉 icons 目录后，只要按 name 找不到已下载文件，
// 就用 domains[0] + /favicon.ico 重新下载。
function iconBase(item) {
  return normalizeName(item.name) || getHostname(item.domains?.[0]) || 'icon';
}

// 在已下载文件列表里找该站点的图标文件名（name + 任意图片扩展名）
function findLocalIcon(item, existingFiles) {
  const base = iconBase(item);
  return Object.values(ICON_MIME_TO_EXT)
    .map(ext => `${base}.${ext}`)
    .find(fileName => existingFiles.includes(fileName)) || null;
}

// 同步单个图标：本地已有则记录文件名；否则按 domains[0] + /favicon.ico 下载到固定文件名。
async function syncIcon(item, existingFiles) {
  const local = findLocalIcon(item, existingFiles);
  if (local) {
    iconFiles.set(item.id, local);
    return false;
  }
  const url = toAbsoluteUrl(item.domains?.[0]);
  if (!url) {
    console.warn(`无法拼接图标下载地址（缺少域名）: ${item.name}`);
    return false;
  }
  const downloaded = await downloadIconFromUrl(url, iconBase(item));
  if (downloaded) {
    iconFiles.set(item.id, downloaded);
    return true;
  }
  console.warn(`无法同步图标: ${item.name} <- ${url}`);
  return false;
}

async function syncRemoteIcons() {
  await fs.mkdir(ICON_DIR, { recursive: true });
  const existingFiles = await fs.readdir(ICON_DIR).catch(() => []);
  // 只处理有域名的项（图标下载地址依赖域名）；并行避免每个 5 秒超时串行拖慢启动
  const items = navigationItems.filter(it => it.domains?.length > 0);
  if (items.length === 0) return false;
  const results = await Promise.all(items.map(it => syncIcon(it, existingFiles)));
  return results.some(Boolean);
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
  // iconUrl 迁移：历史配置里保存了文件名/路径，需回写为留空（一次性）
  const legacyIconUrl = source.some(item => item.iconUrl !== null && item.iconUrl !== undefined && item.iconUrl !== '');
  navigationItems = normalized;

  const iconsChanged = await syncRemoteIcons();
  // 仅在确实发生迁移/图标本地化时回写，避免每次启动都改写被 git 追踪的配置文件
  if (structureChanged || iconsChanged || legacyIconUrl) {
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

// 对外返回时附加 iconFile（实际落盘文件名），前端据此请求 /icons/<iconFile>。
// iconUrl 恒为 null（下载地址由域名固定拼接），前端展示完全依赖 iconFile。
function withIconFile(item) {
  if (!item) return item;
  return { ...item, iconFile: iconFiles.get(item.id) || null };
}

const navigationModel = {
  getAll() {
    return [...navigationItems]
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      .map(withIconFile);
  },
  findById(id) {
    return withIconFile(navigationItems.find(item => item.id === id) || null);
  },
  async create(data) {
    const item = {
      id: crypto.randomUUID(),
      ...data,
      sortOrder: data.sortOrder || (navigationItems.length + 1),
      createdAt: data.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19),
    };
    // iconUrl 留空：下载地址由域名 + /favicon.ico 固定拼接
    item.iconUrl = null;
    navigationItems.push(item);
    // 立即尝试下载一次（失败不影响创建，启动时还会重试）
    if (item.domains?.length > 0) {
      await fs.mkdir(ICON_DIR, { recursive: true });
      const existingFiles = await fs.readdir(ICON_DIR).catch(() => []);
      await syncIcon(item, existingFiles);
    }
    await saveNavigation();
    return withIconFile(item);
  },
  async update(id, patch) {
    const index = navigationItems.findIndex(item => item.id === id);
    if (index === -1) return null;
    const old = navigationItems[index];
    const updated = { ...old, ...patch, id };
    // iconUrl 字段保留留空，不接受外部传入值（下载地址由域名固定拼接）
    updated.iconUrl = null;
    navigationItems[index] = updated;
    await saveNavigation();
    // 名称/域名变化时删除旧文件名并重新下载（用更新前的 name 定位旧文件）
    if (patch.name !== undefined || patch.domains !== undefined) {
      if (iconFiles.has(id)) {
        await fs.unlink(path.join(ICON_DIR, iconFiles.get(id))).catch(() => {});
        iconFiles.delete(id);
      }
      if (updated.domains?.length > 0) {
        await fs.mkdir(ICON_DIR, { recursive: true });
        await syncIcon(updated, await fs.readdir(ICON_DIR).catch(() => []));
      }
    }
    return withIconFile(updated);
  },
  async delete(id) {
    const index = navigationItems.findIndex(item => item.id === id);
    if (index === -1) return false;
    navigationItems.splice(index, 1);
    iconFiles.delete(id);
    await saveNavigation();
    return true;
  },
};

export default navigationModel;
