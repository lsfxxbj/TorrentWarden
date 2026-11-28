import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 主密钥与实例凭据同属运行时数据，统一放在 data/（整个目录不入库）
const SECRET_FILE = path.join(__dirname, '..', '..', 'data', 'secret.key');

// 新数据用 AES-256-GCM（自带认证标签，可检测密文篡改）；
// 旧格式 AES-256-CBC 仅保留解密能力，保证升级后历史密码仍可读取。
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const LEGACY_ALGORITHM = 'aes-256-cbc';

let SECRET;

function getSecret() {
  // 1. 优先使用环境变量
  if (process.env.APP_SECRET) {
    return process.env.APP_SECRET;
  }

  // 2. 尝试读取本地文件
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const fileSecret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (fileSecret) {
        // 检查密钥长度（至少 32 字符 hex 或 64 字符 hex）
        if (/^[a-f0-9]{32,64}$/i.test(fileSecret)) {
          return fileSecret;
        } else {
          console.warn('密钥文件内容格式无效，将生成新密钥');
        }
      }
    }
  } catch (e) {
    console.warn('读取密钥文件失败，将生成新密钥');
  }

  // 3. 生成随机密钥并保存
  const newSecret = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    fs.writeFileSync(SECRET_FILE, newSecret, { mode: 0o600 });
    console.log('已生成新的密钥文件:', SECRET_FILE);
    console.log('请妥善保管该文件，泄露将导致所有密码可被解密。');
  } catch (e) {
    console.warn('无法写入密钥文件，使用临时随机密钥（重启后密码将无法解密）');
    console.warn('建议设置环境变量 APP_SECRET 以避免密钥丢失。');
  }
  return newSecret;
}

SECRET = getSecret();

// 通过 SHA-256 派生 32 字节密钥
function getKey() {
  return crypto.createHash('sha256').update(SECRET).digest();
}

function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc2:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decrypt(text) {
  if (!text || typeof text !== 'string') return text;
  if (!text.startsWith('enc:') && !text.startsWith('enc2:')) return text;

  // 新格式：GCM，认证标签不匹配（篡改 / 密钥轮换）会直接抛错
  if (text.startsWith('enc2:')) {
    const parts = text.split(':');
    if (parts.length !== 4) throw new Error('凭据格式损坏（enc2 字段数不正确）');
    try {
      const iv = Buffer.from(parts[1], 'hex');
      const tag = Buffer.from(parts[2], 'hex');
      const encrypted = Buffer.from(parts[3], 'hex');
      if (iv.length !== IV_LENGTH || tag.length !== 16) {
        throw new Error('无效的 IV 或认证标签长度');
      }
      const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    } catch (e) {
      throw new Error(`凭据解密失败（密钥可能已轮换或数据被篡改）: ${e.message}`, { cause: e });
    }
  }

  // 旧格式：CBC，仅用于读取历史数据；新写入一律走 encrypt() 的 GCM 分支
  const parts = text.split(':');
  if (parts.length !== 3) return text;
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const decipher = crypto.createDecipheriv(LEGACY_ALGORITHM, getKey(), iv);
    let decrypted = decipher.update(parts[2], 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (e) {
    throw new Error(`历史凭据解密失败（密钥可能已轮换或数据被篡改）: ${e.message}`, { cause: e });
  }
}

export { encrypt, decrypt };