<template>
  <div class="client-page-vertical">
    <!-- 顶部操作工具栏 -->
    <ClientToolbar
      @add-instance="openInstanceDialog()"
      @add-torrent="addTorrentVisible = true"
      @open-settings="settingsVisible = true"
      @move-torrents="moveTorrentVisible = true"
      @manage-categories="categoryManagerVisible = true"
      @manage-tags="tagManagerVisible = true"
      @replace-trackers="replaceTrackerVisible = true"
    />

    <!-- 主内容区：侧导航栏 + 表格 + 详情面板 -->
    <div class="main-content">
      <div class="side-nav-wrapper" :style="{ width: uiStore.sideCollapsed ? '0px' : uiStore.sideWidth + 'px' }">
        <SideNavFilter @edit-instance="openInstanceDialog" />
        <div v-if="!uiStore.sideCollapsed" class="resize-handle" @mousedown="startSideResize"></div>
      </div>

      <div class="right-area">
        <div class="table-wrapper">
          <TorrentTable />
        </div>

        <div class="vertical-resize-handle" @mousedown="startDetailResize"></div>

        <div class="detail-wrapper" :style="{ height: actualDetailHeight + 'px' }">
          <TorrentDetailPanel />
        </div>
      </div>
    </div>

    <!-- 底部统计信息条 -->
    <div class="status-bar">
      <div class="stats-bar" v-if="stats">
        <span>任务：{{ stats.total }}</span>
        <span>下载：{{ formatSpeed(stats.downloadSpeed) }}</span>
        <span>上传：{{ formatSpeed(stats.uploadSpeed) }}</span>
      </div>
      <span v-else class="no-stats">暂无数据</span>
    </div>

    <!-- 对话框 -->
    <InstanceFormDialog v-model:visible="instanceDialogVisible" :instance="editingInstance" />
    <AddTorrentDialog v-model:visible="addTorrentVisible" />
    <ClientSettingsDialog v-model:visible="settingsVisible" />
    <MoveTorrentDialog v-model:visible="moveTorrentVisible" />
    <CategoryManagerDialog v-model:visible="categoryManagerVisible" />
    <TagManagerDialog v-model:visible="tagManagerVisible" />
    <ReplaceTrackerDialog v-model:visible="replaceTrackerVisible" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import ClientToolbar from '../components/client/ClientToolbar.vue';
import ClientSettingsDialog from '../components/client/ClientSettingsDialog.vue';
import SideNavFilter from '../components/client/SideNavFilter.vue';
import TorrentTable from '../components/torrent/TorrentTable.vue';
import TorrentDetailPanel from '../components/torrent/TorrentDetailPanel.vue';
import InstanceFormDialog from '../components/client/InstanceFormDialog.vue';
import AddTorrentDialog from '../components/client/AddTorrentDialog.vue';
import MoveTorrentDialog from '../components/client/MoveTorrentDialog.vue';
import CategoryManagerDialog from '../components/client/CategoryManagerDialog.vue';
import TagManagerDialog from '../components/client/TagManagerDialog.vue';
import ReplaceTrackerDialog from '../components/client/ReplaceTrackerDialog.vue';
import { useInstancesStore } from '../stores/instances';
import { useTorrentsStore } from '../stores/torrents';
import { useUiStore } from '../stores/ui';
import { useResizable } from '../composables/useResizable';
import { formatSpeed } from '../utils/format';
import { DETAIL_MIN_HEIGHT, DETAIL_COLLAPSED_HEIGHT } from '../constants/config';

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const uiStore = useUiStore();

const instanceDialogVisible = ref(false);
const editingInstance = ref(null);
const addTorrentVisible = ref(false);
const settingsVisible = ref(false);
const moveTorrentVisible = ref(false);
const categoryManagerVisible = ref(false);
const tagManagerVisible = ref(false);
const replaceTrackerVisible = ref(false);

const stats = computed(() => {
  const list = torrentsStore.list;
  if (!list.length) return null;
  return {
    total: list.length,
    downloadSpeed: list.reduce((s, t) => s + (t.downloadSpeed || 0), 0),
    uploadSpeed: list.reduce((s, t) => s + (t.uploadSpeed || 0), 0),
  };
});

const actualDetailHeight = computed(() => {
  return uiStore.detailCollapsed ? DETAIL_COLLAPSED_HEIGHT : uiStore.detailHeight;
});

function openInstanceDialog(inst = null) {
  editingInstance.value = inst;
  instanceDialogVisible.value = true;
}

// 侧边栏拖拽
const { startResize: startSideResize } = useResizable({
  containerSelector: '.main-content',
  direction: 'horizontal',
  onResize: (size) => uiStore.setSideWidth(size),
  minSize: 180,
  maxRatio: 0.5,
});

// 详情面板拖拽
const { startResize: startDetailResize } = useResizable({
  containerSelector: '.right-area',
  direction: 'vertical',
  onResize: (size) => uiStore.setDetailHeight(size),
  minSize: DETAIL_MIN_HEIGHT,
});

let disposed = false;

onMounted(async () => {
  await instancesStore.fetchInstances();
  if (disposed) return;
  if (instancesStore.currentId) {
    await torrentsStore.fetchTorrents(instancesStore.currentId);
  }
});

onBeforeUnmount(() => {
  disposed = true;
  torrentsStore.stopAutoRefresh();
});
</script>

<style scoped>
.client-page-vertical {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: #f1f5f9;
}

/* 主内容区 */
.main-content {
  flex: 1;
  display: flex;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

.side-nav-wrapper {
  position: relative;
  flex-shrink: 0;
  transition: width 0.2s;
  overflow: hidden;
  height: 100%;
  background: #fff;
}

.resize-handle {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 10;
  background: transparent;
}

.resize-handle:hover {
  background: #cbd5e1;
}

.right-area {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 16px;
  gap: 8px;
  overflow: hidden;
}

.table-wrapper {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.vertical-resize-handle {
  height: 4px;
  cursor: row-resize;
  background: #e5e7eb;
  flex-shrink: 0;
  transition: background 0.2s;
}

.vertical-resize-handle:hover {
  background: #cbd5e1;
}

.detail-wrapper {
  flex-shrink: 0;
  overflow: hidden;
}

/* 底部统计信息条 */
.status-bar {
  flex-shrink: 0;
  height: 30px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fff;
  border-top: 1px solid #e5e7eb;
  padding: 0 16px;
}

.stats-bar {
  display: flex;
  gap: 24px;
  font-size: 14px;
  color: #475569;
}

.no-stats {
  color: #94a3b8;
  font-size: 14px;
}
</style>