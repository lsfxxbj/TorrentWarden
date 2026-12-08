import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/http.js', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import http from '../src/api/http.js';
import { importNavigationConfig, updateNavigation, deleteNavigation } from '../src/api/navigation.js';
import {
  buildConfigExport,
  buildDataExport,
  toConfigItem,
  safeExternalUrl,
  extractImportItems,
  MAX_IMPORT_SIZE,
} from '../src/utils/navigation-export.js';

const raw = {
  id: 'site-1',
  name: 'demo',
  nickname: '演示',
  iconUrl: '/favicon.ico',
  domains: ['https://example.com'],
  trackers: ['udp://tracker.example.com:80'],
  openDate: '2025-01-01',
  closeDate: '',
  online: true,
  owned: false,
  sortOrder: 3,
  createdAt: '2025-01-01 00:00:00',
  // 运行时字段，不应出现在配置导出里
  iconFile: 'demo.png',
  seedCount: 7,
  greenCount: 6,
  redCount: 1,
  seedSize: 1024,
  seedingTime: 86400,
  totalUploaded: 2048,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('导航导出格式', () => {
  it('配置只含可导入字段，剔除统计与图标文件名', () => {
    const config = toConfigItem(raw);
    expect(config).toEqual({
      id: 'site-1',
      name: 'demo',
      nickname: '演示',
      iconUrl: '/favicon.ico',
      domains: ['https://example.com'],
      trackers: ['udp://tracker.example.com:80'],
      openDate: '2025-01-01',
      closeDate: '',
      online: true,
      owned: false,
      sortOrder: 3,
      createdAt: '2025-01-01 00:00:00',
    });
    expect(config.iconFile).toBeUndefined();
    expect(config.seedCount).toBeUndefined();
  });

  it('整体配置与单站点配置均为纯数组', () => {
    expect(buildConfigExport([raw])).toHaveLength(1);
    expect(buildConfigExport([raw])[0].name).toBe('demo');
    expect(buildConfigExport(raw)[0].name).toBe('demo', '单站点对象也能导出');
  });

  it('配置+数据导出包含分离的 config 与 data', () => {
    const result = buildDataExport([raw], '2026-11-30T00:00:00.000Z');
    expect(result.type).toBe('navigation-data');
    expect(result.exportedAt).toBe('2026-11-30T00:00:00.000Z');
    expect(result.config[0]).toEqual(toConfigItem(raw));
    expect(result.data).toEqual([{
      id: 'site-1',
      seedCount: 7,
      greenCount: 6,
      redCount: 1,
      seedSize: 1024,
      seedingTime: 86400,
      totalUploaded: 2048,
    }]);
  });

  it('统计数据缺失时补零', () => {
    const result = buildDataExport([{ id: 'x', name: 'x' }], 'fixed');
    expect(result.data[0]).toEqual({
      id: 'x', seedCount: 0, greenCount: 0, redCount: 0,
      seedSize: 0, seedingTime: 0, totalUploaded: 0,
    });
  });
});

describe('导航导入接口', () => {
  it('调用 /navigation/import 并透传 payload', async () => {
    const payload = [{ name: 'demo', domains: ['https://example.com'] }];
    await importNavigationConfig(payload);
    expect(http.post).toHaveBeenCalledWith('/navigation/import', payload);
  });

  it('更新/删除对 id 做路径编码', async () => {
    await updateNavigation('id/1', { name: 'x' });
    await deleteNavigation('id/1');
    expect(http.put).toHaveBeenCalledWith('/navigation/id%2F1', { name: 'x' });
    expect(http.delete).toHaveBeenCalledWith('/navigation/id%2F1');
  });
});

describe('导航外链与导入校验', () => {
  it('外链只放行 http/https，裸域名补 https', () => {
    expect(safeExternalUrl('example.com')).toBe('https://example.com/');
    expect(safeExternalUrl('http://example.com')).toBe('http://example.com/');
    expect(safeExternalUrl('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
    for (const bad of [
      'javascript://alert(1)',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'https://u:p@example.com',
      '',
    ]) {
      expect(safeExternalUrl(bad)).toBeNull();
    }
  });

  it('导入预览识别包装对象并限制 5MB', () => {
    const items = [{ name: 'a', domains: ['https://a.com'] }];
    expect(extractImportItems(items)).toBe(items);
    for (const key of ['config', 'items', 'data', 'navigation']) {
      expect(extractImportItems({ [key]: items })).toBe(items);
    }
    expect(extractImportItems({ foo: 1 })).toBeNull();
    expect(extractImportItems(null)).toBeNull();
    expect(MAX_IMPORT_SIZE).toBe(5 * 1024 * 1024);
  });
});
