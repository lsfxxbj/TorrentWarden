import transmissionIcon from '../assets/icons/transmission.svg';
import qbittorrentIcon from '../assets/icons/qbittorrent.svg';

// 实例在线状态的唯一判定来源：InstanceCard / TorrentTable / CrossSeedDetailPanel 共用
export function statusColorOf(inst) {
  if (!inst) return 'gray';
  if (!inst.enabled) return 'gray';
  const version = inst.clientVersion;
  if (version) return 'green';
  if (version === null) return 'red';
  return 'gray';
}

export function statusTextOf(inst) {
  if (!inst) return '未知';
  if (!inst.enabled) return '已禁用';
  switch (statusColorOf(inst)) {
    case 'green': return '在线';
    case 'red': return '离线';
    default: return '未知';
  }
}

export function iconOf(inst) {
  if (!inst) return '';
  return inst.type === 'transmission' ? transmissionIcon : qbittorrentIcon;
}
