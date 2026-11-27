import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRET_FILE = path.join(__dirname, '..', '..', 'config', 'secret.key');

const ALGORITHM = 'aes-256-cbc';
const IV_LENGTH = 16;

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
  const key = getKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return `enc:${iv.toString('hex')}:${encrypted}`;
}

function decrypt(text) {
  if (!text || !text.startsWith('enc:')) return text;
  const parts = text.split(':');
  if (parts.length !== 3) return text;
  const iv = Buffer.from(parts[1], 'hex');
  const encryptedText = parts[2];
  const key = getKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

export { encrypt, decrypt };