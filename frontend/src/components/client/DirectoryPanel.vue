<template>
  <div>
    <FilterItem
      :icon="allIcon"
      label="全部"
      :stats-text="statsMap['all:null']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('all', null)"
    />
    <el-tree
      :data="rootNodes"
      node-key="path"
      :props="{ label: 'label', children: 'children', isLeaf: 'isLeaf' }"
      lazy
      :load="loadNode"
      :expand-on-click-node="false"
      :highlight-current="true"
      :current-node-key="currentDirectoryFilter"
      @node-click="handleNodeClick"
      class="directory-tree"
    >
      <template #default="{ data }">
        <div class="tree-node-content">
          <span class="tree-node-label" :title="data.label">{{ data.label }}</span>
          <span class="filter-stats">{{ getDirectoryStatsText(data.path) }}</span>
        </div>
      </template>
    </el-tree>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { useTorrentsStore } from '../../stores/torrents';
import { normalizePath } from '../../utils/torrent-helpers';
import { formatSizeInt } from '../../utils/format';
import FilterItem from './FilterItem.vue';
import allIcon from '../../assets/icons/all.svg';

defineProps({
  statsMap: Object,
});

const torrentsStore = useTorrentsStore();

// 构建目录前缀映射，key: 父路径, value: Set<子路径>
const directoryMap = computed(() => {
  const map = new Map();
  torrentsStore.list.forEach(t => {
    const dir = normalizePath(t.downloadDir);
    if (!dir || dir === '/') return;
    const segments = dir.split('/').filter(s => s.length > 0);
    let parent = '/';
    let current = '';
    segments.forEach((seg, index) => {
      current = (index === 0) ? `/${seg}` : `${current}/${seg}`;
      if (!map.has(parent)) map.set(parent, new Set());
      map.get(parent).add(current);
      parent = current;
    });
  });
  return map;
});

// 根节点直接从 directoryMap 生成
const rootNodes = computed(() => {
  const rootChildren = directoryMap.value.get('/') || new Set();
  return [...rootChildren].map(path => ({
    label: path.split('/').pop(),
    path,
    isLeaf: !directoryMap.value.has(path),
    children: [],
  }));
});

// 一次遍历构建每个目录前缀的统计，避免模板中每个节点都全表扫描 O(节点 × 种子)
const directoryStats = computed(() => {
  const stats = new Map();
  for (const t of torrentsStore.list) {
    const dir = normalizePath(t.downloadDir);
    if (!dir || dir === '/') continue;
    const segments = dir.split('/').filter(Boolean);
    let current = '';
    for (let i = 0; i < segments.length; i++) {
      current = i === 0 ? `/${segments[i]}` : `${current}/${segments[i]}`;
      const entry = stats.get(current) || { count: 0, totalSize: 0 };
      entry.count++;
      entry.totalSize += t.size || 0;
      stats.set(current, entry);
    }
  }
  return stats;
});

function getDirectoryStatsText(path) {
  const { count, totalSize } = directoryStats.value.get(path) || { count: 0, totalSize: 0 };
  return `(${String(count).padStart(4, '\u00A0')})\u00A0${formatSizeInt(totalSize)}`;
}

async function loadNode(node, resolve) {
  const parentPath = node.data.path;
  const childrenSet = directoryMap.value.get(parentPath) || new Set();
  const childNodes = [...childrenSet].map(childPath => ({
    label: childPath.split('/').pop(),
    path: childPath,
    isLeaf: !directoryMap.value.has(childPath),
    children: [],
  }));
  resolve(childNodes);
}

const currentDirectoryFilter = computed(() => {
  return torrentsStore.filterType === 'directory' ? torrentsStore.filterValue : '';
});

function handleNodeClick(data) {
  torrentsStore.setFilter('directory', data.path);
}
</script>

<style scoped>
.directory-tree {
  font-size: 13px;
}
.directory-tree :deep(.el-tree-node__content) {
  height: 28px;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  padding-right: 4px;
}
.tree-node-content {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding-right: 4px;
}
.tree-node-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.filter-stats {
  flex: 0 0 auto;
  margin-left: auto;
  white-space: nowrap;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
  color: #94a3b8;
  font-size: 12px;
}
</style>