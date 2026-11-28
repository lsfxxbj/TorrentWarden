import { Router } from 'express';
import multer from 'multer';
import os from 'os';
import crypto from 'crypto';
import fs from 'fs/promises';
import {
  getInstanceTorrents,
  getInstanceStats,
  torrentAction,
  addTorrent,
  getTorrentFiles,
  getTorrentTrackers,
  getTorrentPeers,
  setFilePriority,
  setFileWanted,
  setFilesOptions,
  setTorrentTags,
  setTorrentLimits,
  moveTorrents,
  replaceTrackers,
  getCategories,
  createCategory,
  renameCategory,
  deleteCategory,
  getTags,
  createTag,
  renameTag,
  deleteTag,
  getInstanceIncremental, 
} from '../controllers/torrent.controller.js';

const router = Router();

// 落盘而非内存：慢速/并发上传不再长时间占用进程内存，处理完即删除
const upload = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, cb) => cb(null, `torrentwarden-${crypto.randomUUID()}.torrent`),
  }),
  // 种子文件通常远小于 8MB；同时限制表单字段数，避免构造超大请求体
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 10, parts: 12 },
  fileFilter: (req, file, cb) => {
    const allowedExt = '.torrent';
    const ext = file.originalname.toLowerCase().slice(-allowedExt.length);
    if (ext !== allowedExt) {
      const err = new Error('仅允许上传 .torrent 种子文件');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

function handleMulterError(err, req, res, next) {
  // multer 通常自行清理失败上传，这里兜底防止临时文件残留
  if (req.file?.path) fs.unlink(req.file.path).catch(() => {});
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: `上传错误：${err.message}` });
  } else if (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }
  next();
}

router.get('/:id/stats', getInstanceStats);
router.get('/:id/torrents', getInstanceTorrents);
router.post('/:id/torrents/action', torrentAction);
router.post('/:id/torrents/add', upload.single('file'), handleMulterError, addTorrent);
router.get('/:id/torrents/:hash/files', getTorrentFiles);
router.get('/:id/torrents/:hash/trackers', getTorrentTrackers);
router.get('/:id/torrents/:hash/peers', getTorrentPeers);
router.post('/:id/torrents/:hash/files/priority', setFilePriority);
router.post('/:id/torrents/:hash/files/wanted', setFileWanted);
// 新增批量文件操作路由
router.post('/:id/torrents/:hash/files/options', setFilesOptions);
router.post('/:id/torrents/:hash/tags', setTorrentTags);
router.post('/:id/torrents/:hash/limits', setTorrentLimits);
// 新增路由
router.get('/:id/torrents/incremental', getInstanceIncremental);
router.post('/:id/torrents/move', moveTorrents);
router.post('/:id/torrents/replace-tracker', replaceTrackers);
router.get('/:id/categories', getCategories);
router.post('/:id/categories', createCategory);
router.put('/:id/categories/:name', renameCategory);
router.delete('/:id/categories/:name', deleteCategory);
router.get('/:id/tags', getTags);
router.post('/:id/tags', createTag);
router.put('/:id/tags/:name', renameTag);
router.delete('/:id/tags/:name', deleteTag);

export default router;