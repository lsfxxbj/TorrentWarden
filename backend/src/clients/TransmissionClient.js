import axios from 'axios';
import { mapWithConcurrencySettled } from '../utils/concurrency.js';

// 能力不支持属于请求层面的错误，必须带 400；无 status 的 Error 会被全局处理器
// 兜底成 500「服务器内部错误」，用户无从判断是客户端能力问题还是服务故障。
function notSupported(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// 超时重试只允许幂等的只读 RPC。写操作（尤其 torrent-add）若首请求已在服务端生效、
// 仅响应超时，重试会得到 duplicate torrent 或放大副作用，因此不重试：
// 让请求如实失败，前端刷新后看到的是下载器的真实状态。
const RETRYABLE_READ_METHODS = new Set([
  'session-get',
  'session-stats',
  'torrent-get',
  'free-space',
]);

// 会话失效（409）后的最大刷新重试次数：正常一次握手即可恢复，
// 留 2 次余量应对连续轮换，超过则明确报错，避免无限递归或握手风暴。
const MAX_SESSION_RETRIES = 2;

// 全量列表与按哈希实时查询共用同一组字段，保证两条路径的 mapTorrent 结果一致
const TORRENT_FIELDS = [
  'id', 'hashString', 'name', 'status', 'totalSize', 'sizeWhenDone',
  'leftUntilDone', 'percentDone', 'rateDownload', 'rateUpload',
  'uploadRatio', 'eta', 'addedDate', 'downloadDir', 'error',
  'errorString', 'peersConnected', 'peersSendingToUs', 'peersGettingFromUs',
  'uploadedEver', 'downloadedEver', 'doneDate', 'activityDate', 'secondsSeeding',
  'secondsDownloading', 'comment', 'creator', 'dateCreated', 'downloadLimit',
  'downloadLimited', 'uploadLimit', 'uploadLimited', 'peer-limit', 'fileStats',
  'trackerStats', 'labels', 'group', 'pieceCount', 'isPrivate'
];

export default class TransmissionClient {
  constructor(config) {
    this.config = config;
    this.sessionId = null;
    this.sessionVersion = 0; // 每次握手/换新 sid +1；用于识别「迟到的 409」（M6）
    this.initPromise = null; // 合并并发会话握手
    const scheme = config.useSSL ? 'https' : 'http';
    const baseURL = `${scheme}://${config.host}:${config.port}${config.urlBase || '/transmission/rpc'}`;
    this.http = axios.create({
      baseURL,
      auth: { username: config.username, password: config.password },
      // 默认超时改为 10 秒，避免大量种子时超时
      timeout: config.timeout || 10000,
      // 下载器通常是局域网地址，不能走系统 HTTP(S)_PROXY：
      // 代理会把 RPC 请求重定向到 WebUI 页面，导致会话握手后仍然失败。
      proxy: false,
    });
    // 重试次数
    this.maxRetries = 1;
  }

  async initSession() {
    if (this.sessionId) return;
    if (!this.initPromise) {
      // 与 qB 登录合并同理：并发 RPC 不能各自发送一次 session-get，
      // 否则每个调用都会先吃一个 409，握手请求数随并发线性增长。
      this.initPromise = (async () => {
        try {
          await this.http.post('', { method: 'session-get' });
        } catch (e) {
          if (e.response?.status === 409) {
            this.sessionId = e.response.headers['x-transmission-session-id'];
            this.sessionVersion++;
            return;
          }
          throw e;
        }
      })().finally(() => { this.initPromise = null; });
    }
    await this.initPromise;
  }

  /**
   * 发送 RPC。
   *
   * 会话（X-Transmission-Session-Id）轮换时，多个并发请求会同时收到 409。旧实现让
   * 每个 409 都无条件覆盖 sessionId，并用 retry=false 关掉后续自纠：迟到的 409 会把
   * 刚握手得到的新 sid 覆盖回旧值，重试再遇 409 就直接失败。这里用「发出请求时的
   * 会话代次」比对，仅当代次未变才采纳新 sid；同时保留有限次会话刷新重试。
   */
  async rpc(method, args = {}, attempt = 0, sessionAttempt = 0) {
    if (!this.sessionId) await this.initSession();
    const versionAtSend = this.sessionVersion;
    const sessionAtSend = this.sessionId;
    try {
      const res = await this.http.post(
        '',
        { method, arguments: args },
        { headers: { 'X-Transmission-Session-Id': sessionAtSend } }
      );
      if (res.data.result !== 'success') throw new Error(res.data.result || 'Transmission 请求失败');
      return res.data.arguments;
    } catch (e) {
      // 处理 409 会话过期
      if (e.response?.status === 409 && sessionAttempt < MAX_SESSION_RETRIES) {
        const newSid = e.response.headers['x-transmission-session-id'];
        if (versionAtSend === this.sessionVersion) {
          // 本次 409 仍针对当前会话，采纳服务端给出的新 sid
          if (newSid) {
            this.sessionId = newSid;
            this.sessionVersion++;
          } else {
            this.sessionId = null; // 服务端没给 sid，走一次标准握手
          }
        }
        // 代次已变：期间已有其它请求完成握手，直接用当前会话重试，不再覆盖
        if (!this.sessionId) await this.initSession();
        return this.rpc(method, args, attempt, sessionAttempt + 1);
      }
      if (e.response?.status === 409) {
        throw new Error('Transmission 会话反复失效（409），已停止重试', { cause: e });
      }

      // 处理超时：仅对幂等只读方法自动重试一次
      if (e.code === 'ECONNABORTED' && attempt < this.maxRetries && RETRYABLE_READ_METHODS.has(method)) {
        console.warn(`Transmission 请求超时，正在重试 (${attempt + 1}/${this.maxRetries})`);
        return this.rpc(method, args, attempt + 1, sessionAttempt);
      }

      throw e;
    }
  }

  /**
   * 获取最近活跃的种子哈希列表（轻量查询）
   * 注意：该方法返回自上次 RPC 调用以来有活动的种子，可能遗漏无活动但状态变化的种子。
   * 需配合定期全量同步保证最终一致。
   * @returns {Promise<string[]>}
   */
  async getRecentlyActiveHashes() {
    const data = await this.rpc('torrent-get', {
      fields: ['id', 'hashString'],
      ids: 'recently-active',
    });
    return (data.torrents || []).map(t => t.hashString);
  }

  async getTorrents() {
    const data = await this.rpc('torrent-get', { fields: TORRENT_FIELDS });
    return (data.torrents || []).map(t => this.mapTorrent(t));
  }

  /**
   * 按哈希实时查询种子（供聚合 by-hashes 使用，绕过 30s 全量快照缓存）。
   * Transmission 的 ids 接受 hashString 数组；不存在的 hash 会被忽略。
   * @param {string[]} hashes
   */
  async getTorrentsByHashes(hashes) {
    if (!Array.isArray(hashes) || hashes.length === 0) return [];
    const data = await this.rpc('torrent-get', { fields: TORRENT_FIELDS, ids: hashes });
    return (data.torrents || []).map(t => this.mapTorrent(t));
  }

  async getFiles(hash) {
    const data = await this.rpc('torrent-get', {
      fields: ['id', 'hashString', 'files', 'fileStats'],
      ids: [hash],
    });
    const torrent = data.torrents?.[0];
    if (!torrent) return [];
    const files = torrent.files || [];
    const stats = torrent.fileStats || [];
    return files.map((f, index) => {
      const stat = stats[index] || {};
      return {
        index,
        name: f.name,
        size: f.length || 0,
        downloaded: f.bytesCompleted || 0,
        priority: this.mapFilePriority(stat.priority),
        wanted: stat.wanted === true,
        progress: f.length > 0 ? (f.bytesCompleted / f.length) : 0,
        availability: 0,
      };
    });
  }

  mapFilePriority(priority) {
    if (priority === -1) return 'low';
    if (priority === 0) return 'normal';
    if (priority === 1) return 'high';
    return 'normal';
  }

  async getTrackers(hash) {
    const data = await this.rpc('torrent-get', {
      fields: ['id', 'hashString', 'trackerStats'],
      ids: [hash],
    });
    const torrent = data.torrents?.[0];
    if (!torrent || !torrent.trackerStats) return [];
    return torrent.trackerStats.map((t, index) => ({
      tier: t.tier ?? index,
      url: t.announce || t.host || '',
      status: t.lastAnnounceSucceeded ? '成功' : (t.lastAnnounceResult || '未知'),
      seeds: t.seederCount || 0,
      peers: t.leecherCount || 0,
      downloaded: t.downloadCount || 0,
      message: t.lastAnnounceResult || '',
    }));
  }

  async getPeers(hash) {
    const data = await this.rpc('torrent-get', {
      fields: ['id', 'hashString', 'peers'],
      ids: [hash],
    });
    const torrent = data.torrents?.[0];
    if (!torrent || !torrent.peers) return [];
    return torrent.peers.map(p => ({
      ip: p.address || '',
      port: p.port || 0,
      client: p.clientName || '',
      progress: Number(p.progress) || 0,
      downloadSpeed: p.rateToClient || 0,
      uploadSpeed: p.rateToPeer || 0,
      country: p.country || '',
      flag: '',
      isEncrypted: p.isEncrypted || false,
      isIncoming: p.isIncoming || false,
      downloaded: p.downloaded || 0,
      uploaded: p.uploaded || 0,
      files: [],
    }));
  }

  /**
   * 批量设置文件优先级和 wanted（一次 RPC）。
   *
   * Transmission 的 torrent-set 用「按目标值分组的文件索引数组」表达写入：
   * files-wanted / files-unwanted / priority-low / priority-normal / priority-high。
   * `files` 和 `fileStats` 只是 torrent-get 的只读字段，不能作为写入参数，
   * 否则请求会被客户端忽略、操作静默失效（旧实现的问题）。
   *
   * 两个必须注意的规范细节：
   * 1. 空数组表示「所有文件」，因此未使用的分组必须整个省略，不能下发 []；
   * 2. 4.0.x 旧协议用 kebab-case 键名，4.1+ 仍兼容该写法（本项目其余 RPC 参数也是旧协议）。
   *
   * @param {string} hash
   * @param {Object[]} fileChanges - [{ index, priority?, wanted? }, ...]
   */
  async setFilesOptions(hash, fileChanges) {
    if (!fileChanges || fileChanges.length === 0) return;
    const changesMap = new Map(fileChanges.map(c => [c.index, c]));
    const torrent = await this.rpc('torrent-get', {
      fields: ['id', 'hashString', 'files', 'fileStats'],
      ids: [hash],
    }).then(d => d.torrents?.[0]);
    if (!torrent || !torrent.files) return;

    const priorityMap = { low: -1, normal: 0, high: 1 };
    const args = { ids: [hash] };
    const groups = {
      'files-wanted': [],
      'files-unwanted': [],
      'priority-low': [],
      'priority-normal': [],
      'priority-high': [],
    };

    for (const [index, change] of changesMap) {
      // 越界索引交给 RPC 会被忽略或报错，直接跳过；同时避免把无效变更变成空组
      if (!Number.isInteger(index) || index < 0 || index >= torrent.files.length) continue;

      const stat = torrent.fileStats?.[index] || {};
      let priority = stat.priority ?? 0;
      let wanted = stat.wanted ?? true;
      let priorityChanged = false;

      if (change.priority !== undefined) {
        if (change.priority === 'skip') {
          wanted = false; // 保持原优先级，仅取消下载
        } else {
          priority = priorityMap[change.priority] ?? 0;
          wanted = true;  // 沿袭原有语义：重新选择优先级即恢复下载
          priorityChanged = true;
        }
      }
      if (change.wanted !== undefined) wanted = change.wanted;

      (wanted ? groups['files-wanted'] : groups['files-unwanted']).push(index);
      if (priorityChanged) {
        const key = priority === -1 ? 'priority-low'
          : priority === 1 ? 'priority-high' : 'priority-normal';
        groups[key].push(index);
      }
    }

    // 只下发非空分组：空数组在 Transmission 中代表「所有文件」
    for (const [key, indices] of Object.entries(groups)) {
      if (indices.length) args[key] = indices;
    }
    if (Object.keys(args).length === 1) return; // 没有有效变更，不发无意义的写请求
    return this.rpc('torrent-set', args);
  }

  /**
   * 设置文件优先级（基于 setFilesOptions 实现）
   */
  async setFilePriority(hash, fileIndices, priority) {
    const fileChanges = fileIndices.map(index => ({ index, priority }));
    return this.setFilesOptions(hash, fileChanges);
  }

  /**
   * 设置文件 wanted 状态（基于 setFilesOptions 实现）
   */
  async setFileWanted(hash, fileIndices, wanted) {
    const fileChanges = fileIndices.map(index => ({ index, wanted }));
    return this.setFilesOptions(hash, fileChanges);
  }

  mapTorrent(t) {
    const secondsDownloading = t.secondsDownloading || 0;
    const secondsSeeding = t.secondsSeeding || 0;
    const activeTime = secondsDownloading + secondsSeeding;

    let tracker = null;
    if (t.trackerStats && t.trackerStats.length > 0) {
      tracker = t.trackerStats[0].announce || t.trackerStats[0].host || null;
    }

    const numFiles = t.fileStats ? t.fileStats.length : 0;
    const downloadDir = t.downloadDir || '';
    const contentPath = downloadDir ? `${downloadDir}/${t.name}` : t.name;

    let tags = [];
    if (Array.isArray(t.labels)) {
      tags = t.labels.map(String);
    } else if (typeof t.labels === 'string' && t.labels.trim()) {
      tags = t.labels.split(',').map(s => s.trim()).filter(Boolean);
    } else if (Array.isArray(t.group)) {
      tags = t.group.map(String);
    } else if (typeof t.group === 'string' && t.group.trim()) {
      tags = [t.group];
    }
    tags = [...new Set(tags.filter(Boolean))];

    const rawStatus = t.status;
    const stopped = rawStatus === 0;
    const checking = rawStatus === 2;

    return {
      hash: t.hashString,
      name: t.name,
      status: this.mapStatus(t.status, t.error),
      progress: t.percentDone || 0,
      size: t.totalSize || 0,
      downloaded: t.downloadedEver || 0,
      uploaded: t.uploadedEver || 0,
      ratio: t.uploadRatio || 0,
      downloadSpeed: t.rateDownload || 0,
      uploadSpeed: t.rateUpload || 0,
      eta: t.eta > 0 ? t.eta : -1,
      addedOn: t.addedDate || 0,
      doneDate: t.doneDate || 0,
      lastActivity: t.activityDate || 0,
      seedingTime: secondsSeeding,
      activeTime: activeTime,
      tracker: tracker,
      numFiles: numFiles,
      contentPath: contentPath,
      downloadDir: downloadDir,
      category: null,
      comment: t.comment || null,
      creator: t.creator || null,
      dateCreated: t.dateCreated || 0,
      // 只在 limited 开关打开时才是真限速；单位 kB/s(1000) 转回 B/s，与 qB 一致
      downloadLimit: t.downloadLimited ? t.downloadLimit * 1000 : 0,
      uploadLimit: t.uploadLimited ? t.uploadLimit * 1000 : 0,
      maxConnections: t['peer-limit'] || 0,
      sequentialDownload: false,
      tags: tags,
      peersConnected: t.peersConnected || 0,
      error: t.error || 0,
      errorString: t.errorString || '',
      clientType: 'transmission',
      numPieces: t.pieceCount || 0,
      isPrivate: !!t.isPrivate,
      stopped,
      checking,
      rawStatus,
    };
  }

  mapStatus(status, error) {
    if (error) return 'error';
    const map = ['stopped', 'checking', 'checking', 'downloading', 'downloading', 'seeding', 'seeding'];
    return map[status] || 'unknown';
  }

  async action(action, hashes, deleteData = false) {
    const methodMap = {
      start: 'torrent-start-now',
      stop: 'torrent-stop',
      remove: 'torrent-remove',
      reannounce: 'torrent-reannounce',
      verify: 'torrent-verify',
    };
    const method = methodMap[action];
    if (!method) throw notSupported('不支持的操作');
    const args = { ids: hashes };
    if (action === 'remove') args['delete-local-data'] = deleteData;
    return this.rpc(method, args);
  }

  async addTorrent({ urls, fileBuffer, savePath }) {
    const args = {};
    if (urls) {
      const list = urls.split('\n').map(s => s.trim()).filter(Boolean);
      args.filename = list.length === 1 ? list[0] : list;
    }
    if (fileBuffer) args.metainfo = fileBuffer.toString('base64');
    if (savePath) args['download-dir'] = savePath;
    return this.rpc('torrent-add', args);
  }

  async getVersion() {
    const data = await this.rpc('session-get');
    return data.version || null;
  }

  async test() {
    await this.rpc('session-get');
  }

  async setTags(hash, tags) {
    return this.rpc('torrent-set', { ids: [hash], labels: tags });
  }

  async setLimits(hash, downloadLimit, uploadLimit) {
    const args = { ids: [hash] };
    // 应用层限速统一用 B/s、0 表示不限速；qB 直接收 B/s，而 Transmission 用 kB/s(1000)
    // 且靠独立的 downloadLimited/uploadLimited 开关生效——只传 limit 不设开关等于没设限速。
    if (downloadLimit !== undefined) {
      args.downloadLimited = downloadLimit > 0;
      args.downloadLimit = downloadLimit > 0
        ? Math.max(1, Math.round(downloadLimit / 1000))
        : 0;
    }
    if (uploadLimit !== undefined) {
      args.uploadLimited = uploadLimit > 0;
      args.uploadLimit = uploadLimit > 0
        ? Math.max(1, Math.round(uploadLimit / 1000))
        : 0;
    }
    return this.rpc('torrent-set', args);
  }
  async moveTorrents(hashes, savePath) {
    return this.rpc('torrent-set-location', {
      ids: hashes,
      location: savePath,
      move: true,
    });
  }
  
  async replaceTrackers(hashes, oldTracker, newTracker) {
    if (!hashes || hashes.length === 0) return;

    // 一次 RPC 取回全部种子的 tracker（原实现按 hash 串行 N 次 torrent-get）
    const data = await this.rpc('torrent-get', {
      fields: ['id', 'hashString', 'trackerStats'],
      ids: hashes,
    });

    // Transmission 4.x 已移除旧 camelCase 的 trackerReplace；tracker_replace 也已弃用，
    // 官方唯一推荐的是 torrent-set 的 tracker_list：每行一个 URL，tier 之间空行分隔。
    const targets = (data.torrents || []).filter(t => t.hashString).map(t => {
      const tiers = new Map(); // tier -> 有序 URL 列表
      for (const x of t.trackerStats || []) {
        const url = x.announce || x.host;
        if (!url) continue;
        const tier = x.tier ?? 0;
        if (!tiers.has(tier)) tiers.set(tier, []);
        tiers.get(tier).push(url);
      }
      if (oldTracker) {
        for (const [tier, urls] of tiers) {
          const kept = urls.filter(u => u !== oldTracker);
          if (kept.length) tiers.set(tier, kept);
          else tiers.delete(tier); // 空 tier 不应出现在 tracker_list，否则可能被当成无效条目
        }
      }
      // 新 tracker 追加到最后一个 tier；没有原 tracker 时自建 tier 0
      const lastTier = tiers.size ? Math.max(...tiers.keys()) : 0;
      const lastUrls = tiers.get(lastTier) || [];
      if (!lastUrls.includes(newTracker)) lastUrls.push(newTracker);
      tiers.set(lastTier, lastUrls);

      const trackerList = [...tiers.keys()].sort((a, b) => a - b)
        .map(tier => tiers.get(tier).join('\n'))
        .join('\n\n');
      return { hash: t.hashString, trackerList };
    });

    if (targets.length === 0) return;

    // tracker_list 是每个种子各自的完整列表，仍需逐种子设置；用有限并发避免压垮下载器。
    // 写操作必须用 settled 变体：首个失败即返回会让在途的写继续生效却无人统计，
    // 上层误以为整批失败而重试，造成重复写。等全部收尾后明确报告成功/失败明细。
    const { succeeded, failed } = await mapWithConcurrencySettled(targets, t => this.rpc('torrent-set', {
      ids: [t.hash],
      tracker_list: t.trackerList,
    }), 8);
    if (failed.length) {
      const err = new Error(
        `替换 Tracker 部分失败（成功 ${succeeded.length} / 共 ${targets.length}）：${failed[0].error?.message || failed[0].error}`
      );
      err.status = 502;
      err.succeeded = succeeded;
      err.failed = failed;
      throw err;
    }
    return { ok: true, succeeded: succeeded.length };
  }
  
  async getCategories() {
    // Transmission 无分类概念，返回空数组
    return [];
  }
  
  async createCategory(name, savePath) {
    throw notSupported('Transmission 不支持分类');
  }

  async renameCategory(oldName, newName) {
    throw notSupported('Transmission 不支持分类');
  }

  async deleteCategory(name) {
    throw notSupported('Transmission 不支持分类');
  }
  
  /**
   * 标签相关查询只读 id/hashString/labels。
   * 原实现调用 getTorrents() 拉全量种子（含 fileStats / trackerStats 等重字段），
   * 只为聚合标签，也是导航统计之外最重的一次无谓拉取。
   */
  async getTagRows() {
    const data = await this.rpc('torrent-get', {
      fields: ['id', 'hashString', 'labels'],
    });
    return (data.torrents || []).map(t => ({
      hash: t.hashString,
      tags: Array.isArray(t.labels) ? t.labels.map(String) : [],
    })).filter(row => row.hash);
  }

  /**
   * 批量改标签：按「替换后的标签集合」分组，相同结果的一组种子只需一次 torrent-set。
   * 原实现逐种子串行写（N 次 RPC），全量 4 万种子时几乎不可用；分组后通常只有个位数批次，
   * 再用有限并发提交，避免一次打满下载器。
   */
  async applyTagChange(target, transform) {
    const rows = await this.getTagRows();
    const groups = new Map();
    for (const row of rows) {
      if (!row.tags.includes(target)) continue;
      const labels = [...new Set(transform(row.tags).filter(Boolean))];
      const key = JSON.stringify(labels);
      if (!groups.has(key)) groups.set(key, { labels, ids: [] });
      groups.get(key).ids.push(row.hash);
    }

    const batches = [...groups.values()];
    if (batches.length === 0) return { ok: true };
    // 同 replaceTrackers：部分成功时不能只报「失败」，必须等所有在途写收尾并带出明细
    const { succeeded, failed } = await mapWithConcurrencySettled(batches, batch => this.rpc('torrent-set', {
      ids: batch.ids,
      labels: batch.labels,
    }), 8);
    if (failed.length) {
      const err = new Error(
        `批量修改标签部分失败（成功 ${succeeded.length} / 共 ${batches.length}）：${failed[0].error?.message || failed[0].error}`
      );
      err.status = 502;
      err.succeeded = succeeded;
      err.failed = failed;
      throw err;
    }
    return { ok: true };
  }

  async getTags() {
    const rows = await this.getTagRows();
    const tags = new Set();
    rows.forEach(row => row.tags.forEach(tag => tags.add(tag)));
    return [...tags];
  }

  async createTag(name) {
    // Transmission 的标签是种子属性，没有独立的「创建标签」接口
    return { ok: true };
  }

  async renameTag(oldName, newName) {
    if (!oldName || !newName || oldName === newName) return { ok: true };
    return this.applyTagChange(oldName, tags => tags.map(tag => tag === oldName ? newName : tag));
  }

  async deleteTag(name) {
    if (!name) return { ok: true };
    return this.applyTagChange(name, tags => tags.filter(tag => tag !== name));
  }
   
  async getSessionStats() {
    return await this.rpc('session-stats');
  }

  /** 直连客户端的原生会话统计，不做字段映射、不经过项目缓存 */
  async getRawStats() {
    return this.rpc('session-stats');
  }
}