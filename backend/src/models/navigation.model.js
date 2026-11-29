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

// 图标下载地址 = domains[0] + iconUrl；iconUrl 留空时用默认值 /favicon.ico。
// 也允许内嵌 data:image/...;base64 图标（站点没有可用图标 URL 时）。
// 本地文件名另有固定规则（name + 扩展名），与 iconUrl 无关。
const DEFAULT_ICON_PATH = '/favicon.ico';

// 只接受位图 data URI；SVG 等可作为独立文档执行脚本，不能落入公开静态目录。
const DATA_ICON_RE = /^data:(image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|bmp));base64,([A-Za-z0-9+/=\s]+)$/i;

function normalizeIconUrl(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  // 内嵌图片：规范化 MIME 大小写并去掉空白，后续直接解码落盘
  const data = DATA_ICON_RE.exec(trimmed);
  if (data) {
    const base64 = data[2].replace(/\s/g, '');
    return `data:${data[1].toLowerCase()};base64,${base64}`;
  }
  // 普通路径只允许以单个 / 开头，避免历史文件名或完整 URL 拼出错误地址，
  // 也避免 //evil.com 这类协议相对 URL 跳到外部主机。
  if (!/^\/(?!\/)/.test(trimmed) || trimmed.includes('\\')) return null;
  return trimmed;
}

function isDataIconUrl(value) {
  return typeof value === 'string' && value.startsWith('data:');
}

// 解析内嵌图标，返回 buffer 与扩展名；非法内容返回 null
function decodeDataIcon(url) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/i.exec(url);
  if (!match) return null;
  const ext = ICON_MIME_TO_EXT[match[1].toLowerCase()];
  if (!ext) return null;
  const base64 = match[2].replace(/\s/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_ICON_BYTES) return null;
  return { buffer, ext };
}

// 把域名 + 图标路径拼成完整图标 URL。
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

// 导入合并用的归一化 key：去首尾空白、忽略大小写与末尾斜杠
function compareKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\/+$/, '');
}

function mergeUnique(existing, incoming) {
  const result = Array.isArray(existing) ? [...existing] : [];
  const seen = new Set(result.map(compareKey).filter(Boolean));
  for (const value of Array.isArray(incoming) ? incoming : []) {
    const key = compareKey(value);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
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
    // iconUrl 是以 / 开头的站内路径（拼 domains[0]）或位图 data URI；
    // 留空则默认 /favicon.ico。文件名、完整 URL 等历史值一律丢弃。
    iconUrl: normalizeIconUrl(item.iconUrl),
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

// 统一落盘：filenameBase 已由 normalizeName 过滤，再用 basename 兜底防止路径分隔符
async function writeIconFile(buffer, ext, filenameBase) {
  await fs.mkdir(ICON_DIR, { recursive: true });
  const fileName = `${path.basename(filenameBase)}.${ext}`;
  await fs.writeFile(path.join(ICON_DIR, fileName), buffer);
  return fileName;
}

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

    return await writeIconFile(buffer, ext, filenameBase);
  } catch (e) {
    console.warn(`图标下载失败: ${url} - ${e.message}`);
    return null;
  }
}

// 本地图标固定文件名：name + 下载内容决定的扩展名。
// 与 iconUrl 彻底解耦：删掉 icons 目录后，只要按 name 找不到已下载文件，
// 就用 domains[0] + iconUrl（留空则 /favicon.ico）重新下载。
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

// 同步单个图标：本地已有则记录文件名；data URI 直接解码，否则按 domains[0] + iconUrl 下载。
async function syncIcon(item, existingFiles) {
  const local = findLocalIcon(item, existingFiles);
  if (local) {
    iconFiles.set(item.id, local);
    return false;
  }
  if (isDataIconUrl(item.iconUrl)) {
    const decoded = decodeDataIcon(item.iconUrl);
    if (!decoded) {
      console.warn(`内嵌图标解码失败: ${item.name}`);
      return false;
    }
    const fileName = await writeIconFile(decoded.buffer, decoded.ext, iconBase(item));
    iconFiles.set(item.id, fileName);
    return true;
  }
  // iconUrl 为站内路径（如 /assets/images/512.png），留空时用 /favicon.ico
  const url = toAbsoluteUrl(item.domains?.[0], item.iconUrl || DEFAULT_ICON_PATH);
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
  // 只处理有域名或内嵌图标的项；并行避免每个 5 秒超时串行拖慢启动
  const items = navigationItems.filter(it => it.domains?.length > 0 || isDataIconUrl(it.iconUrl));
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
  // iconUrl 迁移：历史配置里保存了文件名/完整 URL，需回写为 null（一次性）
  const iconUrlMigrated = source.some((item, i) => (item.iconUrl ?? null) !== normalized[i].iconUrl);
  navigationItems = normalized;

  const iconsChanged = await syncRemoteIcons();
  // 仅在确实发生迁移/图标本地化时回写，避免每次启动都改写被 git 追踪的配置文件
  if (structureChanged || iconsChanged || iconUrlMigrated) {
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
// iconUrl 仅作为下载路径保存在配置里，前端展示依赖 iconFile（本地文件名）。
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
    // 仅接受站内路径或位图 data URI；留空则使用 /favicon.ico
    item.iconUrl = normalizeIconUrl(data.iconUrl);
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
    // iconUrl 只接受站内路径或位图 data URI；文件名/完整 URL 等非法值会被规范化为 null
    updated.iconUrl = normalizeIconUrl(patch.iconUrl !== undefined ? patch.iconUrl : old.iconUrl);
    navigationItems[index] = updated;
    await saveNavigation();
    // 名称/域名/图标路径变化时删除旧文件并重新下载（用更新前的 name 定位旧文件）
    if (patch.name !== undefined || patch.domains !== undefined || patch.iconUrl !== undefined) {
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
  // 批量导入：按「名称/昵称/域名/tracker 任一匹配」识别同一站点；
  // 匹配项覆盖标量字段，域名与 tracker 去重合并；未匹配项作为新站点追加。
  async importItems(rawItems) {
    const incoming = (Array.isArray(rawItems) ? rawItems : [])
      .map((item, index) => ({
        ...decodeItem(item, index),
        // decodeItem 会给缺失字段补默认值，这里记录原始输入是否真的提供了该字段
        _provided: {
          nickname: item.nickname !== undefined,
          openDate: item.openDate !== undefined,
          closeDate: item.closeDate !== undefined,
          online: item.online !== undefined,
          owned: item.owned !== undefined,
          iconUrl: item.iconUrl !== undefined,
        },
      }))
      .filter(item => item.name);
    const existing = [...navigationItems];
    const usedIds = new Set();
    const merged = [];
    let matched = 0;
    let added = 0;
    let maxSortOrder = existing.reduce((max, item) => Math.max(max, item.sortOrder || 0), 0);

    for (const inc of incoming) {
      const index = existing.findIndex((item, i) => {
        if (usedIds.has(item.id)) return false;
        if (inc.name && item.name === inc.name) return true;
        if (inc.nickname && item.nickname && item.nickname === inc.nickname) return true;
        if (inc.domains.some(d => item.domains.some(x => compareKey(x) === compareKey(d)))) return true;
        return inc.trackers.some(t => item.trackers.some(x => compareKey(x) === compareKey(t)));
      });

      if (index === -1) {
        maxSortOrder += 1;
        const newItem = { ...inc };
        delete newItem._provided;
        merged.push({
          ...newItem,
          id: crypto.randomUUID(),
          sortOrder: maxSortOrder,
          createdAt: newItem.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19),
        });
        added += 1;
        continue;
      }

      matched += 1;
      const old = existing[index];
      usedIds.add(old.id);
      merged.push({
        ...old,
        name: inc.name || old.name,
        nickname: inc._provided.nickname ? inc.nickname : old.nickname,
        domains: mergeUnique(old.domains, inc.domains),
        trackers: mergeUnique(old.trackers, inc.trackers),
        openDate: inc._provided.openDate ? inc.openDate : old.openDate,
        closeDate: inc._provided.closeDate ? inc.closeDate : old.closeDate,
        online: inc._provided.online ? inc.online : old.online,
        owned: inc._provided.owned ? inc.owned : old.owned,
        iconUrl: inc._provided.iconUrl ? inc.iconUrl : old.iconUrl,
      });
    }

    // 未被匹配到的原有站点保持不变
    for (const item of existing) {
      if (!usedIds.has(item.id)) merged.push(item);
    }

    navigationItems = merged;
    await saveNavigation();
    // 新增/改名/改图标路径的项会自动按新配置下载图标，本地已有的不会重复下载
    await syncRemoteIcons();
    return {
      items: [...navigationItems]
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
        .map(withIconFile),
      matched,
      added,
      total: navigationItems.length,
    };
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
