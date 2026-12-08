import axios from 'axios';
import http from 'node:http';
import FormData from 'form-data';
import { mapWithConcurrency } from '../utils/concurrency.js';

// qBittorrent 4.x 与 5.x 的文件优先级数值不同，必须按客户端版本选择映射表：
// 4.x: 0=忽略, 1=普通, 2=高, 6=最高, 7=混合
// 5.x: 0=忽略, 1=普通, 6=高, 7=最高, -1=混合
// 两版数值并不互为子集：4.x 的 normal=2 / high=6，5.x 的 normal=6 / high=7。
// 版本探测失败时若默认按 5.x 写，4.x 客户端会把 6 解读成「最高」、7 解读成「混合」，
// 写坏文件优先级且毫无报错线索（见 M2）。
const PRIORITY_MAPS = {
  v4: {
    to: { skip: 0, low: 1, normal: 2, high: 6 },
    from: { 0: 'skip', 1: 'low', 2: 'normal', 6: 'high', 7: 'normal' },
  },
  v5: {
    to: { skip: 0, low: 1, normal: 6, high: 7 },
    from: { 0: 'skip', 1: 'low', 6: 'normal', 7: 'high', [-1]: 'normal' },
  },
};

// 版本探测失败时的「只读」兜底映射：只把 0 判为 skip，其余一律显示 normal。
// 两版的 6/7 语义相反（4.x: 6=最高 / 7=混合；5.x: 6=高 / 7=最高），猜任何一版都会误导，
// 因此不做推断。这个映射绝不用于写入——写入由 getPriorityMap() 明确拒绝。
const SAFE_READ_PRIORITY_MAP = {
  from: { 0: 'skip', 1: 'normal', 2: 'normal', 6: 'normal', 7: 'normal', [-1]: 'normal' },
};

// 多步写操作（qB 5.x 移除 rename 端点后需新建→迁移→删除）任一步失败都会留下中间状态。
// 统一记录已完成步骤，抛错时附带进度，便于定位脏数据而不是反复重试撞同名冲突。
async function runSteps(steps) {
  const completed = [];
  for (const { label, run } of steps) {
    try {
      await run();
      completed.push(label);
    } catch (e) {
      const err = new Error(
        `操作失败（已完成：${completed.join(' → ') || '无'}；失败步骤：${label}）：${e.message}`
      );
      err.cause = e;
      err.completedSteps = completed;
      err.failedStep = label;
      throw err;
    }
  }
}

export default class QBittorrentClient {
  constructor(config) {
    this.config = config;
    this.cookie = null;
    this.sessionVersion = 0; // 每次成功登录 +1；用于识别「迟到的 401」（M6）
    this.loginPromise = null; // 合并并发登录，避免触发 qB 的登录限流
    this.rid = 0; // 增量同步游标
    this.syncQueue = Promise.resolve(); // 串行队列，保证 rid 安全
    this.syncQueueDepth = 0; // 队列深度，超过上限时跳过本次增量（M10）
    this.priorityMapPromise = null; // 按版本选择文件优先级映射表，只探测一次
    // 增量同步串行队列的最大堆积深度：请求堆积时跳过本次而不无限排队，
    // rid 未推进，下次请求仍能取到同样的增量，不会丢数据。
    this.maxSyncQueueDepth = 8;
    const scheme = config.useSSL ? 'https' : 'http';
    this.baseURL = `${scheme}://${config.host}:${config.port}${config.urlBase || ''}`;
    // 部分 qBittorrent 版本 / 反向代理会在同一 keep-alive 连接的第二个请求上返回
    // 404 "Not Found"（首个 login 204，随后的 version / torrents 全部失败）。
    // 关闭连接池让每个请求使用独立连接即可规避；局域网内新建 TCP 的开销可忽略。
    this.http = axios.create({
      baseURL: this.baseURL,
      timeout: config.timeout || 10000,
      httpAgent: new http.Agent({ keepAlive: false }),
    });
  }

  async login() {
    const res = await this.http.post('/api/v2/auth/login', new URLSearchParams({
      username: this.config.username,
      password: this.config.password,
    }));
    const setCookie = res.headers['set-cookie'];
    const sid = setCookie ? setCookie.map(c => c.split(';')[0]).join('; ') : '';
    const body = typeof res.data === 'string' ? res.data.trim() : '';
    // qBittorrent 4.x 返回 200 "Ok."；5.x 及部分反向代理返回 204 No Content（空 body）。
    // 两者都以 Set-Cookie 里的 SID 作为会话凭据，因此不能只看响应体是否为 'Ok.'。
    // 保留 "Ok." 分支以兼容免认证 / 不回传 Cookie 的旧部署；明确拒绝 Fails. 与空会话。
    const accepted = body === 'Ok.' || (body === '' && sid !== '');
    if (!accepted) throw new Error('qBittorrent 登录失败（凭据无效或未返回会话 Cookie）');
    this.cookie = sid;
    this.sessionVersion++;
  }

  async ensureLoggedIn() {
    if (this.cookie) return;
    if (!this.loginPromise) {
      this.loginPromise = this.login().finally(() => { this.loginPromise = null; });
    }
    await this.loginPromise;
  }

  async request(method, url, data = null, headers = {}) {
    await this.ensureLoggedIn();
    // 记录「本次请求发出时」的会话代次：会话过期时多个并发请求会同时收到 401，
    // 若每个 401 都无条件清空 cookie，迟到的那个会清掉期间刚登录成功的新会话，
    // 触发反复重登。只有代次与发出时一致，才说明这个 401 属于当前会话。
    const versionAtSend = this.sessionVersion;
    const config = { method, url, data, headers: { ...headers, Cookie: this.cookie } };
    try {
      const res = await this.http.request(config);
      return res.data;
    } catch (e) {
      const status = e.response?.status;
      // 403 是权限不足 / IP 被封 / CSRF 拒绝，重新登录不会改变结果，不应再触发一次登录
      if (status === 403) throw e;
      if (status === 401) {
        if (versionAtSend === this.sessionVersion) {
          // 先清空 cookie，否则 ensureLoggedIn 会认为已登录而跳过重新认证
          this.cookie = null;
        }
        // 代次已变：期间已有其它请求成功重登，直接复用新会话即可，不要再清一次
        await this.ensureLoggedIn();
        config.headers.Cookie = this.cookie;
        const retry = await this.http.request(config);
        return retry.data;
      }
      throw e;
    }
  }

  async getTorrents() {
    const data = await this.request('get', '/api/v2/torrents/info');
    return (data || []).map(t => this.mapTorrent(t));
  }

  /**
   * 按哈希实时查询种子（供聚合 by-hashes 使用，绕过 30s 全量快照缓存）。
   * qB 的 hashes 参数以 | 分隔；不存在的 hash 会被下载器直接忽略。
   * @param {string[]} hashes
   */
  async getTorrentsByHashes(hashes) {
    if (!Array.isArray(hashes) || hashes.length === 0) return [];
    const query = hashes.map(h => encodeURIComponent(String(h))).join('|');
    const data = await this.request('get', `/api/v2/torrents/info?hashes=${query}`);
    // 异常响应（错误对象 / 空 body）不应让调用方抛 TypeError
    return (Array.isArray(data) ? data : []).map(t => this.mapTorrent(t));
  }

  /**
   * 获取自上次同步以来的增量数据（串行化，保证 rid 安全）
   * @returns {Promise<{fullSync: boolean, changedHashes: string[], removedHashes: string[], skipped?: boolean}>}
   */
  getSyncMainData() {
    // 串行队列原本无上界：下载器变慢时请求会无限堆积。超过上限直接跳过本次，
    // rid 未推进，下次请求仍能取到同样的增量，不会丢数据。
    if (this.syncQueueDepth >= this.maxSyncQueueDepth) {
      return Promise.resolve({ fullSync: false, changedHashes: [], removedHashes: [], skipped: true });
    }
    this.syncQueueDepth++;

    const task = this.syncQueue.then(async () => {
      // request() 已返回响应体本身，不能再取 .data（否则 data 恒为 undefined）
      const data = await this.request('get', `/api/v2/sync/maindata?rid=${this.rid}`);
      const fullSync = this.rid === 0 || data.full_update === true;
      const changedHashes = [];
      const removedHashes = data.torrents_removed || [];

      if (data.torrents) {
        Object.keys(data.torrents).forEach(hash => changedHashes.push(hash));
      }

      if (typeof data.rid === 'number') {
        this.rid = data.rid;
      }

      return { fullSync, changedHashes, removedHashes };
    });

    // 深度释放必须并入「返回给调用方的 promise」：若只挂在内部队列的 finally 上，
    // await task 完成时释放仍滞后一个 microtask，调用方会看到虚高的队列深度。
    const wrapped = task.finally(() => { this.syncQueueDepth--; });
    // 队列吞掉错误以免后续任务被永久阻塞；调用方持有的 wrapped 仍会如实 reject
    this.syncQueue = wrapped.catch(() => {});
    return wrapped;
  }

  /**
   * 按客户端主版本选择文件优先级映射表，只探测一次。
   *
   * 旧实现在探测失败时 .catch(() => v5) 并永久缓存，但 4.x/5.x 数值不互为子集，
   * 猜测会把文件优先级写坏且毫无报错线索。这里改为：
   * - 重置 priorityMapPromise，让网络抖动恢复后下次调用可重新探测（自愈）；
   * - 抛出明确错误，写路径据此拒绝写入（宁可失败，不可静默写错）。
   * 只读路径（getFiles）单独退回 SAFE_READ_PRIORITY_MAP，保证文件列表仍可见。
   */
  getPriorityMap() {
    if (!this.priorityMapPromise) {
      this.priorityMapPromise = this.getVersion()
        .then(version => {
          const major = parseInt(String(version).replace(/^v/, ''), 10);
          if (!Number.isFinite(major)) throw new Error(`无法解析版本号: ${version}`);
          return major >= 5 ? PRIORITY_MAPS.v5 : PRIORITY_MAPS.v4;
        })
        .catch(e => {
          this.priorityMapPromise = null;
          throw new Error(
            `无法确定 qBittorrent 版本，已拒绝写入文件优先级（4.x/5.x 数值不兼容）：${e.message}`,
            { cause: e }
          );
        });
    }
    return this.priorityMapPromise;
  }

  async getFiles(hash) {
    const [data, priorityMap] = await Promise.all([
      this.request('get', `/api/v2/torrents/files?hash=${hash}`),
      // 只读查询：版本探测失败时退回保守映射，仅影响优先级名称显示，不产生写入
      this.getPriorityMap().catch(() => SAFE_READ_PRIORITY_MAP),
    ]);
    return (data || []).map((f, index) => ({
      index,
      name: f.name,
      size: f.size || 0,
      downloaded: f.downloaded || 0,
      priority: this.mapFilePriority(f.priority, priorityMap),
      wanted: f.priority !== 0,
      progress: f.progress || 0,
      availability: f.availability || 0,
    }));
  }

  mapFilePriority(priority, priorityMap = PRIORITY_MAPS.v5) {
    return priorityMap.from[priority] || 'normal';
  }

  async getTrackers(hash) {
    const data = await this.request('get', `/api/v2/torrents/trackers?hash=${hash}`);
    return (data || []).map(t => ({
      tier: t.tier || 0,
      url: t.url || '',
      status: t.status === 1 ? '未联系' : t.status === 2 ? '工作中' : t.status === 3 ? '更新中' : t.status === 4 ? '未工作' : '未知',
      seeds: t.num_seeds || 0,
      peers: t.num_peers || 0,
      downloaded: t.num_downloaded || 0,
      message: t.msg || '',
    }));
  }

  async getPeers(hash) {
    const data = await this.request('get', `/api/v2/sync/torrentPeers?hash=${hash}`);
    const peersObj = data?.peers || {};
    return Object.keys(peersObj).map(key => {
      const p = peersObj[key];
      let ip = key;
      let port = p.port || 0;
      const lastColonIndex = key.lastIndexOf(':');
      if (lastColonIndex !== -1) {
        ip = key.substring(0, lastColonIndex);
        const maybePort = parseInt(key.substring(lastColonIndex + 1), 10);
        if (!isNaN(maybePort)) port = maybePort;
      }
      return {
        ip,
        port,
        client: p.client || '',
        progress: p.progress || 0,
        downloadSpeed: p.dl_speed || 0,
        uploadSpeed: p.up_speed || 0,
        country: p.country || '',
        flag: p.country_code || '',
        isEncrypted: p.encrypted || false,
        isIncoming: p.connection === 'I',
        downloaded: p.downloaded || 0,
        uploaded: p.uploaded || 0,
        files: [],
      };
    });
  }

  async setFilePriority(hash, fileIndices, priority) {
    const priorityMap = await this.getPriorityMap();
    const data = new URLSearchParams();
    data.append('hash', hash);
    data.append('id', fileIndices.join('|'));
    data.append('priority', String(priorityMap.to[priority] ?? priorityMap.to.low));
    return this.request('post', '/api/v2/torrents/filePrio', data);
  }

  async setFileWanted(hash, fileIndices, wanted) {
    return this.setFilesOptions(hash, fileIndices.map(index => ({ index, wanted })));
  }

  async setFilesOptions(hash, fileChanges) {
    if (!fileChanges || fileChanges.length === 0) return;

    // 先读一次当前状态：只改 wanted 时不能覆盖用户原有优先级，
    // 且 priority 与 wanted=false 同时出现时必须以「不下载」为准。
    const [current, priorityMap] = await Promise.all([
      this.getFiles(hash),
      this.getPriorityMap(),
    ]);
    const byIndex = new Map(current.map(f => [f.index, f]));

    const groups = new Map(); // 目标优先级数值 -> 文件索引
    for (const change of fileChanges) {
      const existing = byIndex.get(change.index);
      const currentValue = priorityMap.to[existing?.priority] ?? priorityMap.to.low;
      let value;
      if (change.wanted === false) {
        value = priorityMap.to.skip;
      } else if (change.priority !== undefined) {
        value = priorityMap.to[change.priority] ?? priorityMap.to.low;
      } else if (change.wanted === true) {
        // 从「跳过」恢复时给最低的正常档位，而不是客户端特有的「高/最高」
        value = currentValue === priorityMap.to.skip ? priorityMap.to.low : currentValue;
      } else {
        value = currentValue;
      }
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(change.index);
    }

    for (const [value, indices] of groups.entries()) {
      const data = new URLSearchParams();
      data.append('hash', hash);
      data.append('id', indices.join('|'));
      data.append('priority', String(value));
      await this.request('post', '/api/v2/torrents/filePrio', data);
    }
  }

  mapTorrent(t) {
    const savePath = t.save_path || '';
    let downloadDir = savePath;
    if (!downloadDir && t.content_path) {
      const lastSlash = t.content_path.lastIndexOf('/');
      downloadDir = lastSlash > 0 ? t.content_path.substring(0, lastSlash) : t.content_path;
    }

    const rawState = (t.state || '').toLowerCase();
    // qB 5.x 用 stoppedUP / stoppedDL 取代 4.x 的 pausedUP / pausedDL
    const stopped = rawState.startsWith('paused') || rawState.startsWith('stopped');
    const checking = rawState.includes('checking');

    return {
      hash: t.hash,
      name: t.name,
      status: this.mapState(t.state, t.progress),
      progress: t.progress || 0,
      size: t.size || 0,
      downloaded: t.downloaded || 0,
      uploaded: t.uploaded || 0,
      ratio: t.ratio || 0,
      downloadSpeed: t.dlspeed || 0,
      uploadSpeed: t.upspeed || 0,
      eta: t.eta > 0 ? t.eta : -1,
      addedOn: t.added_on || 0,
      doneDate: t.completion_on || 0,
      lastActivity: t.last_activity || 0,
      seedingTime: t.seeding_time || 0,
      activeTime: t.time_active || 0,
      tracker: t.tracker || null,
      numFiles: t.num_files || 0,
      contentPath: t.content_path || t.save_path || '',
      downloadDir,
      category: t.category || null,
      comment: null,
      creator: null,
      dateCreated: 0,
      downloadLimit: t.dl_limit || 0,
      uploadLimit: t.up_limit || 0,
      maxConnections: null,
      sequentialDownload: !!t.seq_dl,
      tags: t.tags ? t.tags.split(',').map(s => s.trim()).filter(Boolean) : [],
      peersConnected: (t.num_seeds || 0) + (t.num_leechs || 0),
      error: this.mapErrorCode(t.state),
      errorString: this.mapErrorString(t.state),
      clientType: 'qbittorrent',
      numPieces: t.num_pieces || 0,
      isPrivate: !!t.private,
      stopped,
      checking,
      rawStatus: t.state,
    };
  }

  mapState(state, progress) {
    const s = (state || '').toLowerCase();
    if (s.includes('error') || s.includes('missing')) return 'error';
    if (s.includes('checking')) return 'checking';
    if (s.startsWith('paused') || s.startsWith('stopped')) return 'stopped';
    if (s.includes('dl') || s.includes('meta') || s.includes('allocat') || s === 'downloading') return 'downloading';
    if (s.includes('up') || s === 'uploading') return 'seeding';
    if (progress >= 1) return 'seeding';
    return 'unknown';
  }

  mapErrorCode(state) {
    const s = (state || '').toLowerCase();
    if (s.includes('error') || s.includes('missing')) return 1;
    return 0;
  }

  mapErrorString(state) {
    const s = (state || '').toLowerCase();
    if (s.includes('error')) return 'Error';
    if (s.includes('missing')) return 'Missing files';
    return '';
  }

  async action(action, hashes, deleteData = false) {
    const endpointMap = {
      start: 'start',
      stop: 'stop',
      remove: 'delete',
      reannounce: 'reannounce',
      verify: 'recheck',
    };
    const endpoint = endpointMap[action];
    if (!endpoint) throw Object.assign(new Error('不支持的操作'), { status: 400 });
    const data = new URLSearchParams();
    data.append('hashes', hashes.join('|'));
    if (action === 'remove') data.append('deleteFiles', String(deleteData));
    return this.request('post', `/api/v2/torrents/${endpoint}`, data);
  }

  async addTorrent({ urls, fileBuffer, savePath }) {
    const form = new FormData();
    if (urls) form.append('urls', urls);
    if (fileBuffer) form.append('torrents', fileBuffer, { filename: 'upload.torrent' });
    if (savePath) form.append('savepath', savePath);
    // FormData 是只能消费一次的流：401 重试复用同一个流会挂起或发出空 body。
    // 先缓冲成 Buffer，请求体即可安全地重复发送。
    const body = await form.getBuffer();
    const headers = { ...form.getHeaders(), 'Content-Length': body.length };
    return this.request('post', '/api/v2/torrents/add', body, headers);
  }

  async getVersion() {
    return await this.request('get', '/api/v2/app/version');
  }

  /** 获取传输信息（用于仪表盘统计） */
  async getTransferInfo() {
    const data = await this.request('get', '/api/v2/transfer/info');
    return {
      downloadSpeed: data.dl_info_speed || 0,
      uploadSpeed: data.up_info_speed || 0,
      torrentCount: data.nb_torrents || 0,
    };
  }

  /** 直连客户端的原生传输统计，不做字段映射、不经过项目缓存 */
  async getRawStats() {
    return this.request('get', '/api/v2/transfer/info');
  }

  async test() {
    await this.login();
    await this.request('get', '/api/v2/app/version');
  }

  /**
   * 设置种子标签（替换语义，与 Transmission 的 labels 写入保持一致）。
   *
   * qB 只有 addTags / removeTags，没有「整体替换」端点。旧实现只调 addTags，
   * 导致「移除标签 / 清空全部标签」永远不生效；逗号在 qB 里是标签分隔符，
   * 含逗号的标签会被拆成多个，CR/LF 则会向请求体注入额外参数行。
   * 这里先读当前标签做差集，先 add 后 remove（中间态不会让种子变成无标签）。
   */
  async setTags(hash, tags) {
    if (!Array.isArray(tags) || !tags.every(t => typeof t === 'string')) {
      throw Object.assign(new Error('标签必须为字符串数组'), { status: 400 });
    }
    const desired = [...new Set(tags.filter(Boolean))];
    for (const tag of desired) {
      if (tag.includes(',') || /[\r\n\0]/.test(tag)) {
        throw Object.assign(new Error('标签不能包含逗号、换行符或控制字符'), { status: 400 });
      }
    }

    const current = await this.getTorrentsByHashes([hash]);
    const existing = current[0]?.tags || [];
    const toAdd = desired.filter(t => !existing.includes(t));
    const toRemove = existing.filter(t => !desired.includes(t));

    const steps = [];
    if (toAdd.length) {
      steps.push({
        label: '添加标签',
        run: () => {
          const data = new URLSearchParams();
          // qB 5.x 要求 hashes（可传多个，以 | 分隔），旧版的 hash 会返回 400
          data.append('hashes', hash);
          data.append('tags', toAdd.join(','));
          return this.request('post', '/api/v2/torrents/addTags', data);
        },
      });
    }
    if (toRemove.length) {
      steps.push({
        label: '移除标签',
        run: () => {
          const data = new URLSearchParams();
          data.append('hashes', hash);
          data.append('tags', toRemove.join(','));
          return this.request('post', '/api/v2/torrents/removeTags', data);
        },
      });
    }
    await runSteps(steps);
  }

  async setLimits(hash, downloadLimit, uploadLimit) {
    // qB 5.x 的限速接口统一使用 hashes + limit（单位 B/s），不再接受 dlLimit/upLimit
    if (downloadLimit !== undefined) {
      const dlData = new URLSearchParams();
      dlData.append('hashes', hash);
      dlData.append('limit', String(downloadLimit));
      await this.request('post', '/api/v2/torrents/setDownloadLimit', dlData);
    }
    if (uploadLimit !== undefined) {
      const ulData = new URLSearchParams();
      ulData.append('hashes', hash);
      ulData.append('limit', String(uploadLimit));
      await this.request('post', '/api/v2/torrents/setUploadLimit', ulData);
    }
  }

  async moveTorrents(hashes, savePath) {
    const data = new URLSearchParams();
    data.append('hashes', hashes.join('|'));
    data.append('location', savePath);
    return this.request('post', '/api/v2/torrents/setLocation', data);
  }

  async replaceTrackers(hashes, oldTracker, newTracker) {
    if (!hashes || hashes.length === 0) return;

    if (!oldTracker) {
      // 无过滤条件：一次批量追加，连 tracker 查询都省掉（原实现会白查 N 次）
      const addData = new URLSearchParams();
      addData.append('hash', hashes.join('|'));
      addData.append('urls', newTracker);
      return this.request('post', '/api/v2/torrents/addTrackers', addData);
    }

    // qB 的 trackers 接口只接受单个 hash，无法一次查全；改为有限并发，
    // 替代原实现 3N 次串行 HTTP（N 次查询 + 2N 次写逐个等待）。
    const matched = await mapWithConcurrency(hashes, async hash => {
      const trackers = await this.getTrackers(hash);
      return trackers.some(t => t.url === oldTracker) ? hash : null;
    }, 12);

    const targetHashes = matched.filter(Boolean);
    if (targetHashes.length === 0) return;

    // qB 5.x 的 removeTrackers / addTrackers 参数名为 hash（值仍可用 | 分隔多个哈希），
    // 两次请求即可覆盖全部命中种子。
    // 顺序必须是「先加后删」：旧实现先删后加，若第二步失败种子就彻底失去 tracker；
    // 反过来则最多留下新旧两个 tracker，仍可正常做种。runSteps 带出已完成步骤，
    // 便于定位中间状态，而不是盲目重试撞重复添加。
    const joined = targetHashes.join('|');
    const addData = new URLSearchParams();
    addData.append('hash', joined);
    addData.append('urls', newTracker);
    const removeData = new URLSearchParams();
    removeData.append('hash', joined);
    removeData.append('urls', oldTracker);

    await runSteps([
      { label: '添加新 Tracker', run: () => this.request('post', '/api/v2/torrents/addTrackers', addData) },
      { label: '移除旧 Tracker', run: () => this.request('post', '/api/v2/torrents/removeTrackers', removeData) },
    ]);
  }

  async getCategories() {
    return await this.request('get', '/api/v2/torrents/categories');
  }

  async createCategory(name, savePath) {
    const data = new URLSearchParams();
    data.append('category', name);
    if (savePath) data.append('savePath', savePath);
    return this.request('post', '/api/v2/torrents/createCategory', data);
  }

  /**
   * qB 5.x 移除了 renameCategory 端点，只能按「新建 → 回填选项 → 迁移种子 → 删除旧分类」实现。
   * 分类选项通过 editCategory 回填，避免重命名后丢失保存路径 / 分享限制。
   * 四个步骤各自独立生效，任一步失败都会留下中间状态；用 runSteps 把已完成步骤
   * 带进错误信息，用户能按进度人工收尾，而不是重试时撞「分类已存在」直接卡死。
   */
  async renameCategory(oldName, newName) {
    if (!oldName || !newName || oldName === newName) return;

    // 读取类操作无副作用，放在 steps 之外；只有写步骤需要记录进度
    const options = (await this.getCategories())?.[oldName] || {};
    const torrents = await this.getTorrents();
    const hashes = torrents.filter(t => t.category === oldName).map(t => t.hash);

    const optionKeys = [
      'savePath', 'downloadPathEnabled', 'downloadPath', 'ratioLimit',
      'seedingTimeLimit', 'inactiveSeedingTimeLimit', 'shareLimitsMode', 'shareLimitAction',
    ];
    const editData = new URLSearchParams();
    editData.append('category', newName);
    for (const key of optionKeys) {
      if (options[key] !== undefined && options[key] !== null) editData.append(key, String(options[key]));
    }

    const steps = [
      { label: '创建新分类', run: () => this.createCategory(newName, options.savePath) },
      { label: '回填分类选项', run: () => this.request('post', '/api/v2/torrents/editCategory', editData) },
    ];
    if (hashes.length > 0) {
      const setData = new URLSearchParams();
      setData.append('hashes', hashes.join('|'));
      setData.append('category', newName);
      steps.push({ label: '迁移种子到新分类', run: () => this.request('post', '/api/v2/torrents/setCategory', setData) });
    }
    steps.push({ label: '删除旧分类', run: () => this.deleteCategory(oldName) });

    await runSteps(steps);
  }

  async deleteCategory(name) {
    const data = new URLSearchParams();
    data.append('categories', name);
    return this.request('post', '/api/v2/torrents/removeCategories', data);
  }

  async getTags() {
    return await this.request('get', '/api/v2/torrents/tags');
  }

  async createTag(name) {
    const data = new URLSearchParams();
    data.append('tags', name);
    return this.request('post', '/api/v2/torrents/createTags', data);
  }

  async renameTag(oldName, newName) {
    if (!oldName || !newName || oldName === newName) return;

    // deleteTags 会从所有种子上移除该标签且不可恢复，createTags 只是建一个空标签，
    // 直接 delete + create 等于清空全部种子的标签关联。必须先给种子挂上新标签、
    // 再移除旧标签，最后才删除标签定义本身。任一步失败都带出进度，避免重试撞同名冲突。
    const torrents = await this.getTorrents();
    const hashes = torrents.filter(t => t.tags?.includes(oldName)).map(t => t.hash);
    const joined = hashes.join('|');

    const addData = new URLSearchParams();
    addData.append('hashes', joined);
    addData.append('tags', newName);
    const removeData = new URLSearchParams();
    removeData.append('hashes', joined);
    removeData.append('tags', oldName);

    const steps = [{ label: '创建新标签', run: () => this.createTag(newName) }];
    if (hashes.length > 0) {
      steps.push({ label: '给种子添加新标签', run: () => this.request('post', '/api/v2/torrents/addTags', addData) });
      steps.push({ label: '从种子移除旧标签', run: () => this.request('post', '/api/v2/torrents/removeTags', removeData) });
    }
    steps.push({ label: '删除旧标签定义', run: () => this.deleteTag(oldName) });

    await runSteps(steps);
  }

  async deleteTag(name) {
    const data = new URLSearchParams();
    data.append('tags', name);
    return this.request('post', '/api/v2/torrents/deleteTags', data);
  }
}
