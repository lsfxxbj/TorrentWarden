import TransmissionClient from '../clients/TransmissionClient.js';
import QBittorrentClient from '../clients/QBittorrentClient.js';
import { CLIENT_TYPES } from '../constants.js';   // 新增导入

const clientCache = new Map(); // key: instanceId, value: { client, config }

function configEquals(a, b) {
  return a.type === b.type &&
         a.host === b.host &&
         a.port === b.port &&
         a.username === b.username &&
         a.password === b.password &&
         a.useSSL === b.useSSL &&
         a.urlBase === b.urlBase &&
         a.timeout === b.timeout;
}

const clientFactory = {
  getClient(instance) {
    const cached = clientCache.get(instance.id);
    if (cached && configEquals(cached.config, instance)) {
      return cached.client;
    }
    // 使用常量判断类型
    const client = instance.type === CLIENT_TYPES.TRANSMISSION
      ? new TransmissionClient(instance)
      : new QBittorrentClient(instance);
    clientCache.set(instance.id, { client, config: { ...instance } });
    return client;
  },

  invalidateClient(id) {
    clientCache.delete(id);
  },
};

export default clientFactory;