import fs from 'fs/promises';
import torrentService from '../services/torrent.service.js';
import asyncHandler from '../utils/asyncHandler.js';

export const getInstanceTorrents = asyncHandler(async (req, res) => {
  const torrents = await torrentService.getTorrentsForInstance(req.params.id);
  res.json(torrents);
});

// 直连实例的原生统计（不经过项目缓存）
export const getInstanceStats = asyncHandler(async (req, res) => {
  const stats = await torrentService.getInstanceRawStats(req.params.id);
  res.json(stats);
});

export const getAllTorrents = asyncHandler(async (req, res) => {
  const torrents = await torrentService.getAllTorrents();
  res.json(torrents);
});

export const torrentAction = asyncHandler(async (req, res) => {
  const { action, hashes, deleteData } = req.body;
  const result = await torrentService.performAction(req.params.id, action, hashes, deleteData);
  res.json(result);
});

export const addTorrent = asyncHandler(async (req, res) => {
  const { urls, savePath } = req.body;
  let fileBuffer;
  if (req.file?.path) {
    try {
      fileBuffer = await fs.readFile(req.file.path);
      // bencode 字典以 'd' 开头；挡掉改了扩展名的任意文件
      if (fileBuffer.length === 0 || fileBuffer[0] !== 0x64) {
        throw Object.assign(new Error('种子文件内容格式不正确'), { status: 400 });
      }
    } finally {
      // 无论后续处理是否成功，上传临时文件都要清理
      await fs.unlink(req.file.path).catch(() => {});
    }
  }
  const result = await torrentService.addTorrent(req.params.id, { urls, fileBuffer, savePath });
  res.json(result);
});

export const getTorrentFiles = asyncHandler(async (req, res) => {
  const files = await torrentService.getTorrentFiles(req.params.id, req.params.hash);
  res.json(files);
});

export const getTorrentTrackers = asyncHandler(async (req, res) => {
  const trackers = await torrentService.getTorrentTrackers(req.params.id, req.params.hash);
  res.json(trackers);
});

export const getTorrentPeers = asyncHandler(async (req, res) => {
  const peers = await torrentService.getTorrentPeers(req.params.id, req.params.hash);
  res.json(peers);
});

export const setFilePriority = asyncHandler(async (req, res) => {
  const { fileIndices, priority } = req.body;
  const result = await torrentService.setFilePriority(req.params.id, req.params.hash, fileIndices, priority);
  res.json(result);
});

export const setFileWanted = asyncHandler(async (req, res) => {
  const { fileIndices, wanted } = req.body;
  const result = await torrentService.setFileWanted(req.params.id, req.params.hash, fileIndices, wanted);
  res.json(result);
});

// 新增批量文件操作控制器
export const setFilesOptions = asyncHandler(async (req, res) => {
  const { fileChanges } = req.body;
  const result = await torrentService.setFilesOptions(req.params.id, req.params.hash, fileChanges);
  res.json(result);
});

export const setTorrentTags = asyncHandler(async (req, res) => {
  const { tags } = req.body;
  const result = await torrentService.setTorrentTags(req.params.id, req.params.hash, tags);
  res.json(result);
});

export const setTorrentLimits = asyncHandler(async (req, res) => {
  const { downloadLimit, uploadLimit } = req.body;
  const result = await torrentService.setTorrentLimits(req.params.id, req.params.hash, downloadLimit, uploadLimit);
  res.json(result);
});

export const moveTorrents = asyncHandler(async (req, res) => {
  const { hashes, savePath } = req.body;
  const result = await torrentService.moveTorrents(req.params.id, hashes, savePath);
  res.json(result);
});

export const replaceTrackers = asyncHandler(async (req, res) => {
  const { hashes, oldTracker, newTracker } = req.body;
  const result = await torrentService.replaceTrackers(req.params.id, hashes, oldTracker, newTracker);
  res.json(result);
});

export const getCategories = asyncHandler(async (req, res) => {
  const categories = await torrentService.getCategories(req.params.id);
  res.json(categories);
});

export const createCategory = asyncHandler(async (req, res) => {
  const { name, savePath } = req.body;
  const result = await torrentService.createCategory(req.params.id, name, savePath);
  res.json(result);
});

export const renameCategory = asyncHandler(async (req, res) => {
  const result = await torrentService.renameCategory(req.params.id, req.params.name, req.body.newName);
  res.json(result);
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const result = await torrentService.deleteCategory(req.params.id, req.params.name);
  res.json(result);
});

export const getTags = asyncHandler(async (req, res) => {
  const tags = await torrentService.getTags(req.params.id);
  res.json(tags);
});

export const createTag = asyncHandler(async (req, res) => {
  const result = await torrentService.createTag(req.params.id, req.body.name);
  res.json(result);
});

export const renameTag = asyncHandler(async (req, res) => {
  const result = await torrentService.renameTag(req.params.id, req.params.name, req.body.newName);
  res.json(result);
});

export const deleteTag = asyncHandler(async (req, res) => {
  const result = await torrentService.deleteTag(req.params.id, req.params.name);
  res.json(result);
});

export const getInstanceIncremental = asyncHandler(async (req, res) => {
  const result = await torrentService.getInstanceIncremental(req.params.id);
  res.json(result);
});