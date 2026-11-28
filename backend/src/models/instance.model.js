import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import { encrypt, decrypt } from '../utils/crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 获取项目根目录（backend 目录），允许通过环境变量覆盖数据文件路径
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DATA_FILE = process.env.DATA_FILE || path.join(PROJECT_ROOT, 'data', 'clients.json');

let instances = [];
// 串行写队列：并发请求按调用顺序落盘，避免后写覆盖先写与未处理的 rejection
let writeQueue = Promise.resolve();

async function loadInstances() {
  let raw;
  try {
    raw = await fs.readFile(DATA_FILE, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') {
      // 文件不存在：内存中使用空列表，首次写入时再创建文件
      instances = [];
      return;
    }
    // 文件存在但读不出来：绝不以空列表覆盖，否则一次权限/磁盘故障就会清空全部实例
    throw new Error(`读取实例数据文件失败，已拒绝以空列表覆盖: ${DATA_FILE} - ${e.message}`, { cause: e });
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    // JSON 损坏：绝不回写
    throw new Error(`实例数据文件解析失败，已拒绝覆盖原文件: ${DATA_FILE} - ${e.message}`, { cause: e });
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`实例数据文件格式错误（应为数组），已拒绝覆盖原文件: ${DATA_FILE}`);
  }

  try {
    instances = parsed.map(inst => ({
      ...inst,
      password: decrypt(inst.password || ''), // 解密密码
      enabled: inst.enabled !== undefined ? inst.enabled : true,
    }));
  } catch (e) {
    // 密钥轮换 / 密文损坏时明确失败，避免上层误判为「空数据」后清空配置
    throw new Error(`实例数据解密失败（密钥可能已轮换），已拒绝覆盖: ${DATA_FILE} - ${e.message}`, { cause: e });
  }
}

function queueWrite(snapshot) {
  // 入队时立刻序列化快照，避免并发写入互相交错
  const content = JSON.stringify(snapshot.map(inst => ({
    ...inst,
    password: encrypt(inst.password || ''), // 加密密码
  })), null, 2);

  const result = writeQueue.then(async () => {
    await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
    await fs.writeFile(DATA_FILE, content);
  });
  // 队列自身吞掉错误以免后续写入被永久阻塞；调用方 await 的 result 仍会抛出写失败
  writeQueue = result.catch(() => {});
  return result;
}

async function saveInstances() {
  return queueWrite(instances);
}

// 启动时加载；加载失败直接抛错，阻止服务带着空配置启动并覆盖数据文件
await loadInstances();

const instanceModel = {
  getAll() {
    return [...instances];
  },
  findById(id) {
    return instances.find(i => i.id === id);
  },
  async create(data) {
    const instance = {
      id: crypto.randomUUID(),
      ...data,
      enabled: data.enabled !== undefined ? data.enabled : true,
    };
    if (instance.isDefault) {
      instances.forEach(i => i.isDefault = false);
    } else if (instances.length === 0) {
      instance.isDefault = true;
    }
    instances.push(instance);
    await saveInstances();
    return instance;
  },
  async update(id, patch) {
    const idx = instances.findIndex(i => i.id === id);
    if (idx === -1) throw new Error('实例不存在');
    const old = instances[idx];
    const updated = { ...old, ...patch };
    
    if ('isDefault' in patch && patch.isDefault === true) {
      instances.forEach((inst, i) => {
        if (i !== idx) inst.isDefault = false;
      });
    }
    if ('isDefault' in patch && patch.isDefault === false && old.isDefault === true) {
      const hasOtherDefault = instances.some((inst, i) => i !== idx && inst.isDefault);
      if (!hasOtherDefault) {
        updated.isDefault = true;
      }
    }
    
    if ('enabled' in updated) {
      updated.enabled = updated.enabled === true || updated.enabled === 'true' || updated.enabled === 1 || updated.enabled === '1';
    } else {
      updated.enabled = old.enabled !== undefined ? old.enabled : true;
    }

    instances[idx] = updated;
    await saveInstances();
    return updated;
  },
  async delete(id) {
    const idx = instances.findIndex(i => i.id === id);
    if (idx !== -1) {
      const wasDefault = instances[idx].isDefault;
      instances.splice(idx, 1);
      if (wasDefault && instances.length > 0) {
        // 优先从启用实例中选择新默认
        const nextDefault = instances.find(i => i.enabled !== false);
        instances.forEach(i => i.isDefault = false);
        if (nextDefault) {
          nextDefault.isDefault = true;
        }
        // 若无启用实例，则所有实例均不设为默认
      }
      await saveInstances();
    }
  },
  count() {
    return instances.length;
  },
};

export default instanceModel;
