import axios from 'axios';
import FormData from 'form-data';

export default class QBittorrentClient {
  constructor(config) {
    this.config = config;
    this.cookie = null;
    this.rid = 0; // 增量同步游标
    this.syncQueue = Promise.resolve(); // 串行队列，保证 rid 安全
    const scheme = config.useSSL ? 'https' : 'http';
    this.baseURL = `${scheme}://${config.host}:${config.port}${config.urlBase || ''}`;
    this.http = axios.create({ baseURL: this.baseURL, timeout: config.timeout || 10000 });
  }

  async login() {
    const res = await this.http.post('/api/v2/auth/login', new URLSearchParams({
      username: this.config.username,
      password: this.config.password,
    }));
    if (res.data !== 'Ok.') throw new Error('qBittorrent 登录失败');
    const setCookie = res.headers['set-cookie'];
    this.cookie = setCookie ? setCookie.map(c => c.split(';')[0]).join('; ') : '';
  }

  async request(method, url, data = null, headers = {}) {
    if (!this.cookie) await this.login();
    const config = { method, url, data, headers: { ...headers, Cookie: this.cookie } };
    try {
      const res = await this.http.request(config);
      return res.data;
    } catch (e) {
      if (e.response && (e.response.status === 401 || e.response.status === 403)) {
        await this.login();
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
   * 获取自上次同步以来的增量数据（串行化，保证 rid 安全）
   * @returns {Promise<{fullSync: boolean, changedHashes: string[], removedHashes: string[]}>}
   */
  getSyncMainData() {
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

    // 确保队列继续，即使当前任务失败
    this.syncQueue = task.catch(() => {});
    return task;
  }

  async getFiles(hash) {
    const data = await this.request('get', `/api/v2/torrents/files?hash=${hash}`);
    return (data || []).map((f, index) => ({
      index,
      name: f.name,
      size: f.size || 0,
      downloaded: f.downloaded || 0,
      priority: this.mapFilePriority(f.priority),
      wanted: f.priority !== 0,
      progress: f.progress || 0,
      availability: f.availability || 0,
    }));
  }

  mapFilePriority(priority) {
    if (priority === 0) return 'skip';
    if (priority === 1) return 'normal';
    if (priority >= 2) return 'high';
    return 'normal';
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
    const priorityMap = { 'skip': 0, 'low': 1, 'normal': 2, 'high': 6 };
    const prio = priorityMap[priority] ?? 2;
    const data = new URLSearchParams();
    data.append('hash', hash);
    data.append('id', fileIndices.join('|'));
    data.append('priority', prio);
    return this.request('post', '/api/v2/torrents/filePrio', data);
  }

  async setFileWanted(hash, fileIndices, wanted) {
    const files = await this.getFiles(hash);
    for (const index of fileIndices) {
      const file = files.find(f => f.index === index);
      const originalPriority = file?.priority || 'normal';
      const priorityMap = { skip: 0, low: 1, normal: 2, high: 6 };
      const priorityValue = wanted ? (priorityMap[originalPriority] ?? 2) : 0;
      const data = new URLSearchParams();
      data.append('hash', hash);
      data.append('id', String(index));
      data.append('priority', String(priorityValue));
      await this.request('post', '/api/v2/torrents/filePrio', data);
    }
  }

  async setFilesOptions(hash, fileChanges) {
    if (!fileChanges || fileChanges.length === 0) return;
    const priorityGroups = new Map();
    const wantedTrue = [];
    const wantedFalse = [];

    for (const change of fileChanges) {
      if (change.priority !== undefined) {
        if (!priorityGroups.has(change.priority)) {
          priorityGroups.set(change.priority, []);
        }
        priorityGroups.get(change.priority).push(change.index);
      }
      if (change.wanted !== undefined) {
        if (change.wanted) wantedTrue.push(change.index);
        else wantedFalse.push(change.index);
      }
    }

    for (const [priority, indices] of priorityGroups.entries()) {
      await this.setFilePriority(hash, indices, priority);
    }

    if (wantedTrue.length > 0) {
      const indicesOnlyWanted = wantedTrue.filter(i => !fileChanges.some(c => c.index === i && c.priority !== undefined));
      if (indicesOnlyWanted.length > 0) {
        await this.setFilePriority(hash, indicesOnlyWanted, 'normal');
      }
    }
    if (wantedFalse.length > 0) {
      const indicesOnlyUnwanted = wantedFalse.filter(i => !fileChanges.some(c => c.index === i && c.priority !== undefined));
      if (indicesOnlyUnwanted.length > 0) {
        await this.setFilePriority(hash, indicesOnlyUnwanted, 'skip');
      }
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
    const stopped = rawState.startsWith('paused');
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
    if (s.includes('paused')) return 'stopped';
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
    if (!endpoint) throw new Error('不支持的操作');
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
    const headers = form.getHeaders();
    return this.request('post', '/api/v2/torrents/add', form, headers);
  }

  async getVersion() {
    return await this.request('get', '/api/v2/app/version');
  }

    /**
   * 获取传输信息（用于仪表盘统计）
   * 返回 { downloadSpeed, uploadSpeed, torrentCount }
   */
  async getTransferInfo() {
    const data = await this.request('get', '/api/v2/transfer/info');
    return {
      downloadSpeed: data.dl_info_speed || 0,
      uploadSpeed: data.up_info_speed || 0,
      torrentCount: data.nb_torrents || 0,
    };
  }
  
  async test() {
    await this.login();
    await this.request('get', '/api/v2/app/version');
  }

  async setTags(hash, tags) {
    const data = new URLSearchParams();
    data.append('hash', hash);
    data.append('tags', tags.join(','));
    return this.request('post', '/api/v2/torrents/addTags', data);
  }

  async setLimits(hash, downloadLimit, uploadLimit) {
    if (downloadLimit !== undefined) {
      const dlData = new URLSearchParams();
      dlData.append('hash', hash);
      dlData.append('dlLimit', downloadLimit);
      await this.request('post', '/api/v2/torrents/setDownloadLimit', dlData);
    }
    if (uploadLimit !== undefined) {
      const ulData = new URLSearchParams();
      ulData.append('hash', hash);
      ulData.append('upLimit', uploadLimit);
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
    const torrents = await this.getTorrents();
    const targetHashes = torrents.filter(t => hashes.includes(t.hash)).map(t => t.hash);
    for (const hash of targetHashes) {
      const trackers = await this.getTrackers(hash);
      const urls = trackers.map(t => t.url);
      if (oldTracker && !urls.includes(oldTracker)) continue;
      if (oldTracker) {
        const removeData = new URLSearchParams();
        removeData.append('hash', hash);
        removeData.append('urls', oldTracker);
        await this.request('post', '/api/v2/torrents/removeTrackers', removeData);
      }
      const addData = new URLSearchParams();
      addData.append('hash', hash);
      addData.append('urls', newTracker);
      await this.request('post', '/api/v2/torrents/addTrackers', addData);
    }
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
  
  async renameCategory(oldName, newName) {
    const data = new URLSearchParams();
    data.append('category', oldName);
    data.append('newName', newName);
    return this.request('post', '/api/v2/torrents/renameCategory', data);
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
    // 直接 delete + create 等于清空全部种子的标签关联。
    // 正确做法：先给带旧标签的种子挂上新标签，再摘掉旧标签，最后删除已无关联的旧标签。
    const torrents = await this.getTorrents();
    const hashes = torrents.filter(t => t.tags?.includes(oldName)).map(t => t.hash);

    await this.createTag(newName);
    if (hashes.length > 0) {
      const joined = hashes.join('|');

      const addData = new URLSearchParams();
      addData.append('hashes', joined);
      addData.append('tags', newName);
      await this.request('post', '/api/v2/torrents/addTags', addData);

      const removeData = new URLSearchParams();
      removeData.append('hashes', joined);
      removeData.append('tags', oldName);
      await this.request('post', '/api/v2/torrents/removeTags', removeData);
    }
    await this.deleteTag(oldName);
  }
  
  async deleteTag(name) {
    const data = new URLSearchParams();
    data.append('tags', name);
    return this.request('post', '/api/v2/torrents/deleteTags', data);
  }  
}