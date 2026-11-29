<template>
  <div class="torrent-detail-panel" :class="{ collapsed: uiStore.detailCollapsed }">
    <div class="pagination-bar">
      <div class="pagination-left">
        <el-button
          size="small"
          :icon="uiStore.detailCollapsed ? ArrowUp : ArrowDown"
          @click="uiStore.toggleDetailCollapse()"
          :title="uiStore.detailCollapsed ? '展开详情' : '收起详情'"
        />

        <el-select
          v-model="torrentsStore.pageSize"
          size="small"
          class="page-size-select"
          @change="handleSizeChange"
        >
          <el-option
            v-for="size in pageSizeOptions"
            :key="size"
            :label="size"
            :value="size"
          />
        </el-select>

        <el-button size="small" :disabled="torrentsStore.currentPage <= 1" @click="goFirstPage">首页</el-button>
        <el-button size="small" :disabled="torrentsStore.currentPage <= 1" @click="prevPage">上一页</el-button>

        <el-input
          v-model.number="jumpPage"
          size="small"
          class="jump-input"
          placeholder="页码"
          type="number"
          :min="1"
          :max="totalPages"
          @keyup.enter="goToPage"
        />
        <el-button size="small" @click="goToPage">跳转</el-button>

        <el-button size="small" :disabled="torrentsStore.currentPage >= totalPages" @click="nextPage">下一页</el-button>
        <el-button size="small" :disabled="torrentsStore.currentPage >= totalPages" @click="goLastPage">末页</el-button>
      </div>
      <span class="total-text">共 {{ torrentsStore.total }} 条</span>
    </div>

    <el-tabs v-model="activeTab" type="border-card" class="detail-tabs" @tab-click="handleTabClick">
      <el-tab-pane label="概览" name="overview" lazy>
        <OverviewList v-if="torrent" :torrent="torrent" />
        <div v-else class="detail-empty">请选择一个任务</div>
      </el-tab-pane>

      <el-tab-pane label="内容" name="files" lazy>
        <FileList v-if="torrent" :instance-id="torrent.instanceId" :hash="torrent.hash" />
        <div v-else class="detail-empty">请选择一个任务</div>
      </el-tab-pane>

      <el-tab-pane label="服务器" name="trackers" lazy>
        <TrackerList v-if="torrent" :instance-id="torrent.instanceId" :hash="torrent.hash" />
        <div v-else class="detail-empty">请选择一个任务</div>
      </el-tab-pane>

      <el-tab-pane label="用户" name="peers" lazy>
        <PeerList v-if="torrent" :instance-id="torrent.instanceId" :hash="torrent.hash" />
        <div v-else class="detail-empty">请选择一个任务</div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { ArrowUp, ArrowDown } from '@element-plus/icons-vue';
import { useTorrentsStore } from '../../stores/torrents';
import { useUiStore } from '../../stores/ui';
import { PAGE_SIZE_OPTIONS } from '../../constants/config';
import OverviewList from './OverviewList.vue';
import FileList from './FileList.vue';
import TrackerList from './TrackerList.vue';
import PeerList from './PeerList.vue';

const torrentsStore = useTorrentsStore();
const uiStore = useUiStore();
const activeTab = ref('overview');
const jumpPage = ref(1);

const torrent = computed(() => torrentsStore.selectedTorrent);
const totalPages = computed(() => Math.max(1, Math.ceil(torrentsStore.total / torrentsStore.pageSize)));
const pageSizeOptions = PAGE_SIZE_OPTIONS;

function handleTabClick(tab) {
  // 移除点击当前 tab 折叠的逻辑，只更新 activeTab 和展开折叠
  activeTab.value = tab.paneName;
  if (uiStore.detailCollapsed) {
    uiStore.setDetailCollapsed(false);
  }
}

function handleSizeChange() {
  torrentsStore.currentPage = 1;
  jumpPage.value = 1;
}

function goFirstPage() {
  torrentsStore.currentPage = 1;
  jumpPage.value = 1;
}

function goLastPage() {
  torrentsStore.currentPage = totalPages.value;
  jumpPage.value = totalPages.value;
}

function prevPage() {
  if (torrentsStore.currentPage > 1) {
    torrentsStore.currentPage--;
    jumpPage.value = torrentsStore.currentPage;
  }
}

function nextPage() {
  if (torrentsStore.currentPage < totalPages.value) {
    torrentsStore.currentPage++;
    jumpPage.value = torrentsStore.currentPage;
  }
}

function goToPage() {
  const page = Math.max(1, Math.min(jumpPage.value || 1, totalPages.value));
  torrentsStore.currentPage = page;
  jumpPage.value = page;
}
</script>

<style scoped>
.torrent-detail-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-top: 1px solid #e5e7eb;
}
.detail-tabs {
  flex: 1;
  border: none;
  box-shadow: none;
  min-height: 0;
}
.pagination-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  flex-shrink: 0;
  gap: 8px;
  transition: all 0.2s;
}
.pagination-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.page-size-select {
  width: 80px;
}
.jump-input {
  width: 80px;
}
.total-text {
  font-size: 13px;
  color: #64748b;
  white-space: nowrap;
}
/* 纯文字空状态，不使用 Element Plus 默认插画 */
.detail-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 80px;
  color: #94a3b8;
  font-size: 14px;
}
.torrent-detail-panel.collapsed .detail-tabs :deep(.el-tabs__content) {
  display: none;
}
.torrent-detail-panel.collapsed .detail-tabs {
  flex: 1;
  min-height: 0;
}
.torrent-detail-panel.collapsed :deep(.el-tabs__header) {
  margin-bottom: 0;
  display: flex;
  align-items: center;
  height: 100%;
}
.torrent-detail-panel.collapsed :deep(.el-tabs__nav-wrap) {
  height: 100%;
}
.torrent-detail-panel.collapsed :deep(.el-tabs__nav) {
  height: 100%;
}
</style>