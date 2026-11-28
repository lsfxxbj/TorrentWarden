import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// backend/ 根目录（src/utils 的上两级）
export const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

/**
 * 运行时图标目录。
 * 写入方（navigation.model.js）与静态服务方（app.js 的 /icons）必须共用同一个值，
 * 否则设置 ICON_DIR 后新下载的图标会全部 404。
 */
export const ICON_DIR = process.env.ICON_DIR || path.join(BACKEND_ROOT, 'data', 'icons');
