import { describe, it, expect } from 'vitest';
import { CLIENT_TYPES, supportsCategories } from '../src/constants/client';

describe('客户端能力矩阵', () => {
  it('只有 qBittorrent 支持分类管理', () => {
    expect(supportsCategories(CLIENT_TYPES.QBITTORRENT)).toBe(true);
    expect(supportsCategories(CLIENT_TYPES.TRANSMISSION)).toBe(false);
  });

  it('未选中实例或全部视图时不显示分类入口', () => {
    expect(supportsCategories(undefined)).toBe(false);
    expect(supportsCategories(null)).toBe(false);
    expect(supportsCategories('__all__')).toBe(false);
  });
});
