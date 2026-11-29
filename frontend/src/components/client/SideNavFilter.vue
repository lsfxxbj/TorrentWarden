<template>
  <div class="side-nav-filter">
    <el-collapse v-model="uiStore.activeFilterPanel" class="filter-collapse">
      <el-collapse-item name="client">
        <template #title>
          <div class="collapse-title">
            <img :src="clientIcon" alt="" class="filter-icon" />
            <span>客户端</span>
          </div>
        </template>
        <!-- 实例加载中且无数据时显示骨架屏 -->
        <div v-if="instancesStore.loading && instancesStore.instances.length === 0" class="client-loading">
          <el-skeleton :rows="3" animated />
        </div>
        <ClientPanel
          v-else
          :instances="instancesStore.instances"
          :current-id="instancesStore.currentId"
          :is-all-view="instancesStore.isAllView"
          :default-view="instancesStore.defaultView"
          :card-mode="uiStore.cardMode"
          :server-address="serverAddress"
          @select-instance="handleSelectInstance"
          @select-all-instances="handleSelectAllInstances"
          @set-all-default="setAllAsDefault"
          @edit-instance="$emit('edit-instance', $event)"
        />
      </el-collapse-item>

      <!-- 种子列表加载中时显示骨架屏，避免"暂无数据"误导 -->
      <template v-if="!torrentsStore.initialLoading">
        <el-collapse-item name="status">
          <template #title>
            <div class="collapse-title">
              <img :src="taskStatusIcon" alt="" class="filter-icon" />
              <span>任务状态</span>
            </div>
          </template>
          <StatusPanel :stats-map="statsMap" />
        </el-collapse-item>

        <el-collapse-item name="server">
          <template #title>
            <div class="collapse-title">
              <img :src="serverOnlineIcon" alt="" class="filter-icon" />
              <span>服务器</span>
            </div>
          </template>
          <ServerPanel :stats-map="statsMap" />
        </el-collapse-item>

        <el-collapse-item name="directory">
          <template #title>
            <div class="collapse-title">
              <img :src="folderOpenIcon" alt="" class="filter-icon" />
              <span>数据目录</span>
            </div>
          </template>
          <DirectoryPanel :stats-map="statsMap" />
        </el-collapse-item>

        <el-collapse-item name="category">
          <template #title>
            <div class="collapse-title">
              <img :src="categoryManagementIcon" alt="" class="filter-icon" />
              <span>分类管理</span>
            </div>
          </template>
          <CategoryPanel :stats-map="statsMap" />
        </el-collapse-item>

        <el-collapse-item name="tag">
          <template #title>
            <div class="collapse-title">
              <img :src="tagManagementIcon" alt="" class="filter-icon" />
              <span>标签管理</span>
            </div>
          </template>
          <TagPanel :stats-map="statsMap" />
        </el-collapse-item>

        <el-collapse-item name="notification">
          <template #title>
            <div class="collapse-title">
              <img :src="notificationIcon" alt="" class="filter-icon" />
              <span>通知信息</span>
            </div>
          </template>
          <NotificationPanel :stats-map="statsMap" />
        </el-collapse-item>
      </template>
      <template v-else>
        <div class="stats-loading">
          <el-skeleton :rows="6" animated />
        </div>
      </template>
    </el-collapse>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { ElMessage } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';
import {
  normalizePath,
  ERROR_RULES,
  extractTrackerHost,
  getErrorCategory,
} from '../../utils/torrent-helpers';
import { useUiStore } from '../../stores/ui';
import { formatSizeInt } from '../../utils/format';
import ClientPanel from './ClientPanel.vue';
import StatusPanel from './StatusPanel.vue';
import ServerPanel from './ServerPanel.vue';
import DirectoryPanel from './DirectoryPanel.vue';
import CategoryPanel from './CategoryPanel.vue';
import TagPanel from './TagPanel.vue';
import NotificationPanel from './NotificationPanel.vue';

// 导入标题图标
import clientIcon from '../../assets/icons/client.svg';
import taskStatusIcon from '../../assets/icons/task-status.svg';
import serverOnlineIcon from '../../assets/icons/server-online.svg';
import folderOpenIcon from '../../assets/icons/folder-open.svg';
import categoryManagementIcon from '../../assets/icons/category-management.svg';
import tagManagementIcon from '../../assets/icons/tag-management.svg';
import notificationIcon from '../../assets/icons/notification.svg';

const emit = defineEmits(['edit-instance']);
const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const uiStore = useUiStore();

const serverAddress = window.location.origin;

// ==================== 聚合统计（同步计算，无防抖） ====================
const statsMap = computed(() => {
  const map = {};
  const initStat = (key) => { if (!map[key]) map[key] = { count: 0, totalSize: 0 }; };
  const add = (key, t) => {
    initStat(key);
    map[key].count++;
    map[key].totalSize += t.size || 0;
  };

  initStat('all:null');
  ['active', 'downloading', 'seeding', 'stopped', 'checking', 'error', 'warning'].forEach(s => initStat(`status:${s}`));

  const notificationCategories = new Set(ERROR_RULES.map(r => r.category));
  notificationCategories.add('其他错误');
  notificationCategories.forEach(c => initStat(`notification:${c}`));

  // 单次遍历：动态维度（站点/分类/标签）按需登记，同时完成计数
  for (const t of torrentsStore.list) {
    add('all:null', t);

    const status = t.status;
    if (map[`status:${status}`]) add(`status:${status}`, t);
    if (t.downloadSpeed > 0 || t.uploadSpeed > 0) add('status:active', t);
    if (status === 'error' || (t.error !== 0 && t.error != null)) add('status:error', t);
    if (status === 'unknown' || (t.error !== 0 && t.error != null && status !== 'error')) add('status:warning', t);

    const host = extractTrackerHost(t.tracker);
    if (host) add(`server:${host}`, t);
    if (t.category) add(`category:${t.category}`, t);
    if (t.tags?.length) t.tags.forEach(tag => add(`tag:${tag}`, t));

    const errorCategory = getErrorCategory(t);
    // 只统计预定义分类，避免未知分类动态创建额外 key（与原逻辑等价）
    if (errorCategory && notificationCategories.has(errorCategory)) {
      add(`notification:${errorCategory}`, t);
    }
  }

  for (const key in map) {
    const stat = map[key];
    stat.text = `(${String(stat.count).padStart(4, '\u00A0')})\u00A0${formatSizeInt(stat.totalSize)}`;
  }
  return map;
});

// ==================== 事件处理 ====================
function handleSelectInstance(id) {
  const inst = instancesStore.instances.find(i => i.id === id);
  if (inst && inst.enabled === false) {
    ElMessage.warning('该实例已禁用，无法查看任务');
    return;
  }
  instancesStore.selectInstance(id);
  torrentsStore.fetchTorrents(id);
}

function handleSelectAllInstances() {
  instancesStore.selectAllInstances();
  torrentsStore.fetchTorrents('__all__');
}

function setAllAsDefault() {
  instancesStore.setDefaultView('__all__');
}
</script>

<style scoped>
.side-nav-filter {
  width: 100%;
  height: 100%;
  background: #fff;
  display: flex;
  flex-direction: column;
  padding: 8px;
  box-sizing: border-box;
  overflow: hidden;
  /* 纯白配色下显式给出与右侧表格的分界；折叠时随父级 width:0 一并被裁掉 */
  border-right: 1px solid #e5e7eb;
}
.filter-collapse {
  flex: 1;
  overflow-y: auto;
  border: none;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.filter-collapse::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.collapse-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
}
.filter-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.stats-loading,
.client-loading {
  padding: 12px;
}
</style>