import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
// 导航项属于用户配置，保存在 config/ 下；data/ 只放运行时数据（实例凭据与图标缓存）
const DATA_FILE = process.env.NAVIGATION_FILE || path.join(PROJECT_ROOT, 'config', 'navigation.json');
const ICON_DIR = path.resolve(__dirname, '..', '..', '..', 'frontend', 'src', 'assets', 'siteicons');

let navigationItems = [];

async function loadNavigation() {
  let raw;
  try {
    raw = await fs.readFile(DATA_FILE, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') {
      // 文件存在但读不出来：绝不以空列表覆盖，否则一次权限/磁盘故障就会清空全部导航项
      throw new Error(`读取导航数据文件失败，已拒绝以空列表覆盖: ${DATA_FILE} - ${e.message}`);
    }
    // 文件不存在：创建空数据文件是安全的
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
    // JSON 损坏：绝不回写，避免把用户数据永久覆盖成 []
    throw new Error(`导航数据文件解析失败，已拒绝覆盖原文件: ${DATA_FILE} - ${e.message}`);
  }
  navigationItems = Array.isArray(parsed) ? parsed : [];

  navigationItems = navigationItems.map((item, index) => {
    let domains = item.domains;
    if (!Array.isArray(domains)) {
      domains = item.domain ? [item.domain] : [];
    }
    return {
      id: item.id || crypto.randomUUID(),
      name: item.name || '',
      nickname: item.nickname || '',
      iconUrl: item.iconUrl || null,
      domains,
      trackers: Array.isArray(item.trackers) ? item.trackers : [],
      openDate: item.openDate || item.openTime || '',
      closeDate: item.closeDate || item.closeTime || '',
      online: item.online !== undefined ? item.online : false,
      owned: item.owned !== undefined ? item.owned : false,
      sortOrder: item.sortOrder !== undefined ? item.sortOrder : index + 1,
      createdAt: item.createdAt || new Date().toISOString().replace('T', ' ').substring(0, 19),
    };
  });

  // 启动时同步远程图标（如果 iconUrl 以 http 开头）
  await syncRemoteIcons();

  await saveNavigation();
}

// 串行写队列：并发请求按调用顺序落盘，避免后写覆盖先写与未处理的 rejection
let writeQueue = Promise.resolve();

async function saveNavigation() {
  // 入队时立刻序列化快照，避免并发写入互相交错
  const content = JSON.stringify(navigationItems, null, 2);
  const result = writeQueue.then(async () => {
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    await fs.writeFile(DATA_FILE, content);
  });
  // 队列自身吞掉错误以免后续写入被永久阻塞；调用方 await 的 result 仍会抛出写失败
  writeQueue = result.catch(() => {});
  return result;
}

await loadNavigation();

function normalizeName(name) {
  if (!name) return '';
  let normalized = name.toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized || /^[\u4e00-\u9fa5]+$/.test(normalized)) {
    return '';
  }
  return normalized;
}

function getHostname(domain) {
  try {
    return new URL(domain).hostname.replace(/\./g, '_');
  } catch {
    return 'default';
  }
}

// 从指定 URL 下载图标，保存到前端 siteicons 目录，返回文件名
async function downloadIconFromUrl(url, filenameBase) {
  try {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 5000,
    });
    let ext = 'ico';
    const contentType = response.headers['content-type'] || '';
    if (contentType.includes('png')) ext = 'png';
    else if (contentType.includes('svg')) ext = 'svg';
    else if (contentType.includes('jpg') || contentType.includes('jpeg')) ext = 'jpg';
    else if (contentType.includes('gif')) ext = 'gif';

    await fs.mkdir(ICON_DIR, { recursive: true });
    const filePath = path.join(ICON_DIR, `${filenameBase}.${ext}`);
    await fs.writeFile(filePath, Buffer.from(response.data));
    return `${filenameBase}.${ext}`;
  } catch (e) {
    console.warn(`图标下载失败: ${url} - ${e.message}`);
    return null;
  }
}

// 同步远程图标：检查 iconUrl 是否以 http 开头，是则下载到 siteicons 并更新为文件名
async function syncRemoteIcons() {
  const itemsToUpdate = [];
  for (const item of navigationItems) {
    if (item.iconUrl && /^https?:\/\//i.test(item.iconUrl)) {
      const fileName = item.iconUrl.split('/').pop(); // 提取原始文件名
      const baseName = fileName ? fileName.replace(/\.[^.]+$/, '') : getHostname(item.domains?.[0]);
      const localFileName = `${normalizeName(baseName || item.name) || getHostname(item.domains?.[0])}.${fileName.split('.').pop() || 'ico'}`;
      // 检查本地是否已存在该文件
      const existingFiles = await fs.readdir(ICON_DIR).catch(() => []);
      const matched = existingFiles.find(f => f === localFileName);
      if (matched) {
        item.iconUrl = matched;
        itemsToUpdate.push(item);
      } else {
        const downloadedName = await downloadIconFromUrl(item.iconUrl, baseName || item.name);
        if (downloadedName) {
          item.iconUrl = downloadedName;
          itemsToUpdate.push(item);
        } else {
          // 下载失败，保留原 URL 或置空？此处保留原 URL（前端会回退占位符）
          console.warn(`无法同步图标: ${item.iconUrl}`);
        }
      }
    }
  }

  if (itemsToUpdate.length > 0) {
    // 保存更新后的数据（后续 loadNavigation 中的 saveNavigation 也会保存，这里重复保存无妨）
    await saveNavigation();
  }
}

// 原有的 downloadIcon 保留，用于新增/更新时从域名获取 favicon
async function downloadIcon(domains, name) {
  if (!Array.isArray(domains) || domains.length === 0) return null;
  const primaryDomain = domains[0];
  const filenameBase = normalizeName(name) || getHostname(primaryDomain);
  const faviconUrl = new URL('/favicon.ico', primaryDomain).href;
  return downloadIconFromUrl(faviconUrl, filenameBase);
}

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
    if (item.domains && item.domains.length > 0 && !item.iconUrl) {
      item.iconUrl = await downloadIcon(item.domains, item.name);
    }
    navigationItems.push(item);
    await saveNavigation();
    return item;
  },
  async update(id, patch) {
    const index = navigationItems.findIndex(item => item.id === id);
    if (index === -1) return null;
    const oldItem = navigationItems[index];
    const updated = { ...oldItem, ...patch, id };
    if ((patch.domains || patch.name) && !patch.iconUrl) {
      updated.iconUrl = await downloadIcon(updated.domains || [], updated.name);
    }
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