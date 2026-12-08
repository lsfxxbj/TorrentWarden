import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/http.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

import http from '../src/api/http.js';
import * as api from '../src/api/torrents.js';

const instanceId = 'inst-1';
const hash = 'a'.repeat(40);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('api/torrents 单个实例接口', () => {
  it('种子列表、统计、动作与添加使用正确路径', async () => {
    await api.getTorrents(instanceId);
    await api.getInstanceStats(instanceId);
    await api.actionTorrents(instanceId, { action: 'start', hashes: [hash] });
    const form = new FormData();
    form.append('file', new Blob(['d']), 'x.torrent');
    await api.addTorrent(instanceId, form);

    expect(http.get).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/torrents`);
    expect(http.get).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/stats`);
    expect(http.post).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/torrents/action`, {
      action: 'start', hashes: [hash],
    });
    expect(http.post).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/torrents/add`, form);
  });

  it('详情与文件操作携带 hash', async () => {
    await api.getTorrentFiles(instanceId, hash);
    await api.getTorrentTrackers(instanceId, hash);
    await api.getTorrentPeers(instanceId, hash);
    await api.setFilePriority(instanceId, hash, { fileIndices: [0], priority: 'high' });
    await api.setFileWanted(instanceId, hash, { fileIndices: [0], wanted: false });
    await api.setFilesOptions(instanceId, hash, { fileChanges: [{ index: 0, priority: 'normal' }] });

    expect(http.get.mock.calls.map(c => c[0])).toEqual([
      `/instances/${instanceId}/torrents/${hash}/files`,
      `/instances/${instanceId}/torrents/${hash}/trackers`,
      `/instances/${instanceId}/torrents/${hash}/peers`,
    ]);
    expect(http.post.mock.calls.map(c => c[0])).toEqual([
      `/instances/${instanceId}/torrents/${hash}/files/priority`,
      `/instances/${instanceId}/torrents/${hash}/files/wanted`,
      `/instances/${instanceId}/torrents/${hash}/files/options`,
    ]);
  });

  it('标签、限速、移动与替换 Tracker 参数透传', async () => {
    await api.setTorrentTags(instanceId, hash, ['a', 'b']);
    await api.setTorrentLimits(instanceId, hash, { downloadLimit: 100 });
    await api.moveTorrents(instanceId, { hashes: [hash], savePath: '/downloads' });
    await api.replaceTrackers(instanceId, { hashes: [hash], newTracker: 'http://new/announce' });

    expect(http.post).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/torrents/${hash}/tags`, { tags: ['a', 'b'] });
    expect(http.post).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/torrents/${hash}/limits`, { downloadLimit: 100 });
    expect(http.post).toHaveBeenNthCalledWith(3, `/instances/${instanceId}/torrents/move`, {
      hashes: [hash], savePath: '/downloads',
    });
    expect(http.post).toHaveBeenNthCalledWith(4, `/instances/${instanceId}/torrents/replace-tracker`, {
      hashes: [hash], newTracker: 'http://new/announce',
    });
  });

  it('分类与标签名经过 URL 编码', async () => {
    await api.getCategories(instanceId);
    await api.createCategory(instanceId, { name: 'a/b' });
    await api.renameCategory(instanceId, 'a/b', 'c?d');
    await api.deleteCategory(instanceId, 'a/b');
    await api.getTags(instanceId);
    await api.createTag(instanceId, { name: 'x y' });
    await api.renameTag(instanceId, 'x y', 'z#1');
    await api.deleteTag(instanceId, 'x y');

    expect(http.get).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/categories`);
    expect(http.post).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/categories`, { name: 'a/b' });
    expect(http.put).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/categories/a%2Fb`, { newName: 'c?d' });
    expect(http.delete).toHaveBeenNthCalledWith(1, `/instances/${instanceId}/categories/a%2Fb`);
    expect(http.get).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/tags`);
    expect(http.post).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/tags`, { name: 'x y' });
    expect(http.put).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/tags/x%20y`, { newName: 'z#1' });
    expect(http.delete).toHaveBeenNthCalledWith(2, `/instances/${instanceId}/tags/x%20y`);
  });
});

describe('api/torrents 聚合接口', () => {
  it('全量、增量、按哈希与统计接口走 /torrents/all 与 /aggregate', async () => {
    await api.getAllTorrents();
    await api.getAllIncremental();
    await api.getInstanceIncremental(instanceId);
    const items = [{ instanceId, hashes: [hash] }];
    await api.getByHashes({ items });
    const params = { page: 1, size: 10, search: 'x', onlyMulti: true };
    await api.getAggregateCrossSeed(params);
    await api.getAggregateSummary();

    expect(http.get.mock.calls.map(c => c[0])).toEqual([
      '/torrents/all',
      '/torrents/all/incremental',
      `/instances/${instanceId}/torrents/incremental`,
      '/aggregate/cross-seed',
      '/aggregate/summary',
    ]);
    expect(http.post).toHaveBeenCalledWith('/torrents/all/by-hashes', { items });
    expect(http.get).toHaveBeenCalledWith('/aggregate/cross-seed', { params });
  });
});

describe('api 路径段统一编码', () => {
  it('特殊字符 instanceId / hash / 名称都经过 encodeURIComponent', async () => {
    const weird = 'inst/a?b#c';
    const weirdHash = 'hash/with?special#chars';
    await api.getTorrents(weird);
    await api.getTorrentFiles(weird, weirdHash);
    await api.renameCategory(weird, 'a/b', 'c d');

    expect(http.get).toHaveBeenNthCalledWith(1, `/instances/${encodeURIComponent(weird)}/torrents`);
    expect(http.get).toHaveBeenNthCalledWith(
      2,
      `/instances/${encodeURIComponent(weird)}/torrents/${encodeURIComponent(weirdHash)}/files`,
    );
    expect(http.put).toHaveBeenNthCalledWith(
      1,
      `/instances/${encodeURIComponent(weird)}/categories/a%2Fb`,
      { newName: 'c d' },
    );
  });
});
