<template>
  <div class="toolbar">
    <!-- 1. 折叠/展开侧边栏 -->
    <el-button
      size="small"
      :icon="uiStore.sideCollapsed ? Expand : Fold"
      @click="uiStore.toggleSideCollapse"
      :title="uiStore.sideCollapsed ? '展开侧边栏' : '收缩侧边栏'"
    />

    <!-- 2. 卡片模式 -->
    <el-select
      :model-value="uiStore.cardMode"
      size="small"
      style="width: 60px"
      @update:model-value="uiStore.setCardMode"
    >
      <el-option label="极简" value="minimal" />
      <el-option label="正常" value="normal" />
      <el-option label="细节" value="detail" />
    </el-select>

    <!-- 3. 手动刷新 -->
    <el-button
      size="small"
      :loading="manualRefreshing"
      :disabled="!instancesStore.currentId"
      @click="handleManualRefresh"
      title="手动刷新当前列表"
    >
      <el-icon><Refresh /></el-icon>
      刷新
    </el-button>

    <!-- 4. 设置按钮 -->
    <el-button
      size="small"
      @click="$emit('open-settings')"
      title="打开设置"
    >
      <el-icon><Setting /></el-icon>
      设置
    </el-button>

    <!-- 分隔线 -->
    <el-divider direction="vertical" />

    <!-- 5. 添加实例 -->
    <el-button size="small" @click="$emit('add-instance')">
      <img :src="addIcon" class="btn-icon" alt="" />
      实例
    </el-button>

    <!-- 6. 添加种子 -->
    <el-button
      size="small"
      :disabled="!instancesStore.instances.length"
      @click="$emit('add-torrent')"
    >
      <img :src="addIcon" class="btn-icon" alt="" />
      种子
    </el-button>

    <!-- 7. 全部开始（对当前实例所有种子） -->
    <el-button
      size="small"
      type="success"
      :disabled="!torrentsStore.list.length"
      :loading="torrentsStore.actionLoading"
      @click="handleStartAllInstance"
    >
      <img :src="startIcon" class="btn-icon" alt="" />
      全部开始
    </el-button>

    <!-- 分隔线 -->
    <el-divider direction="vertical" />

    <!-- 8. 全选所有/取消全选 -->
    <el-button
      size="small"
      :type="isAllFilteredSelected ? 'warning' : 'primary'"
      :disabled="!torrentsStore.filteredList.length"
      @click="handleToggleSelectAllFiltered"
      :title="isAllFilteredSelected ? '取消全选' : '全选所有筛选结果'"
    >
      <el-icon><Select /></el-icon>
      {{ isAllFilteredSelected ? '取消' : '全选' }}
    </el-button>

    <!-- 9-13. 批量操作 -->
    <el-button
      size="small"
      :loading="torrentsStore.actionLoading"
      :disabled="torrentsStore.actionLoading"
      @click="handleBatchAction('start')"
    >
      <img :src="startIcon" class="btn-icon" alt="" />
      开始
    </el-button>
    <el-button
      size="small"
      :loading="torrentsStore.actionLoading"
      :disabled="torrentsStore.actionLoading"
      @click="handleBatchAction('stop')"
    >
      <img :src="stopIcon" class="btn-icon" alt="" />
      暂停
    </el-button>
    <el-button
      size="small"
      :loading="torrentsStore.actionLoading"
      :disabled="torrentsStore.actionLoading"
      @click="handleBatchAction('reannounce')"
    >
      <img :src="reportIcon" class="btn-icon" alt="" />
      汇报
    </el-button>
    <el-button
      size="small"
      :loading="torrentsStore.actionLoading"
      :disabled="torrentsStore.actionLoading"
      @click="handleBatchAction('verify')"
    >
      <img :src="verifyIcon" class="btn-icon" alt="" />
      校验
    </el-button>
    <el-button
      size="small"
      type="danger"
      :loading="torrentsStore.actionLoading"
      :disabled="torrentsStore.actionLoading"
      @click="handleBatchRemove"
    >
      <img :src="deleteIcon" class="btn-icon" alt="" />
      删除
    </el-button>

    <!-- 14. 目录：更换保存目录 -->
    <el-button
      size="small"
      @click="$emit('move-torrents')"
      title="更换种子保存目录"
    >
      <img :src="folderOpenIcon" class="btn-icon" alt="" />
      目录
    </el-button>

    <!-- 15. 分类：分类管理（Transmission 无分类概念，不支持） -->
    <el-button
      v-if="canManageCategories"
      size="small"
      @click="$emit('manage-categories')"
      title="管理分类"
    >
      <img :src="categoryManagementIcon" class="btn-icon" alt="" />
      分类
    </el-button>

    <!-- 16. 标签：标签管理 -->
    <el-button
      size="small"
      @click="$emit('manage-tags')"
      title="管理标签"
    >
      <img :src="tagManagementIcon" class="btn-icon" alt="" />
      标签
    </el-button>

    <!-- 17. 服务器：替换 tracker -->
    <el-button
      size="small"
      @click="$emit('replace-trackers')"
      title="替换 Tracker 地址"
    >
      <img :src="serverOnlineIcon" class="btn-icon" alt="" />
      服务器
    </el-button>

    <!-- 分隔线 -->
    <el-divider direction="vertical" />

    <!-- 18. 搜索输入框 -->
    <el-input
      v-model="searchInput"
      size="small"
      placeholder="搜索名称、Hash、Tracker..."
      clearable
      class="search-input"
      @input="handleSearchInput"
      @clear="handleSearchClear"
    />

    <!-- 右侧信息 -->
    <span v-if="torrentsStore.selectedKeys.length" class="selected-count">
      已选 {{ torrentsStore.selectedKeys.length }} 项
    </span>

    <span v-if="torrentsStore.actionLoading && torrentsStore.actionProgress.total > 0" class="action-progress">
      {{ torrentsStore.actionProgress.current }} / {{ torrentsStore.actionProgress.total }}
    </span>
  </div>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Fold, Expand, Refresh, Select, Setting } from '@element-plus/icons-vue';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';
import { useUiStore } from '../../stores/ui';
import { supportsCategories } from '../../constants/client';

import startIcon from '../../assets/icons/start.svg';
import stopIcon from '../../assets/icons/stop.svg';
import deleteIcon from '../../assets/icons/delete.svg';
import addIcon from '../../assets/icons/add.svg';
import verifyIcon from '../../assets/icons/verify.svg';
import reportIcon from '../../assets/icons/report.svg';
import folderOpenIcon from '../../assets/icons/folder-open.svg';
import categoryManagementIcon from '../../assets/icons/category-management.svg';
import tagManagementIcon from '../../assets/icons/tag-management.svg';
import serverOnlineIcon from '../../assets/icons/server-online.svg';

defineEmits([
  'add-instance',
  'add-torrent',
  'open-settings',
  'move-torrents',
  'manage-categories',
  'manage-tags',
  'replace-trackers',
]);

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const uiStore = useUiStore();
const manualRefreshing = ref(false);
const searchInput = ref('');

const SELECT_ALL_CONFIRM_THRESHOLD = 500;
const START_ALL_CONFIRM_THRESHOLD = 500;

// Transmission 没有分类概念（标签是种子属性，另由标签管理负责），
// 只在选中的是单个 qBittorrent 实例时显示分类入口。
const canManageCategories = computed(
  () => supportsCategories(instancesStore.currentInstance?.type),
);

let searchDebounceTimer = null;

// 是否已全选所有筛选结果
const isAllFilteredSelected = computed(() => {
  const filtered = torrentsStore.filteredList;
  if (filtered.length === 0) return false;
  const selectedSet = new Set(torrentsStore.selectedKeys);
  return filtered.every(t => selectedSet.has(t.uniqueKey || `${t.instanceId}:${t.hash}`));
});

function handleSearchInput(value) {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    torrentsStore.setSearchQuery(value);
  }, 300);
}

function handleSearchClear() {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = null;
  searchInput.value = '';
  torrentsStore.setSearchQuery('');
}

onBeforeUnmount(() => clearTimeout(searchDebounceTimer));

async function handleManualRefresh() {
  if (!instancesStore.currentId) return;
  manualRefreshing.value = true;
  try {
    // fetchTorrents 失败时返回 false（不抛错），旧实现无条件弹「刷新成功」。
    // undefined 表示请求已被新视图取代或取消，此时也不应提示。
    const result = await torrentsStore.fetchTorrents(instancesStore.currentId, true, true);
    if (result === false) ElMessage.warning('刷新失败，请检查实例连接后重试');
    else if (result === true) ElMessage.success('刷新成功');
  } catch (e) {
    // 错误已由拦截器处理
  } finally {
    manualRefreshing.value = false;
  }
}

// 切换全选状态：已全选则清除，未全选则全选
async function handleToggleSelectAllFiltered() {
  if (isAllFilteredSelected.value) {
    torrentsStore.clearSelectedKeys();
    return;
  }

  const totalCount = torrentsStore.filteredList.length;
  if (totalCount === 0) return;

  if (totalCount > SELECT_ALL_CONFIRM_THRESHOLD) {
    try {
      await ElMessageBox.confirm(
        `当前筛选结果共 ${totalCount} 个种子，全部选中可能影响性能，是否继续？`,
        '提示',
        {
          type: 'warning',
          confirmButtonText: '确定全选',
          cancelButtonText: '取消',
        }
      );
    } catch {
      return;
    }
  }

  torrentsStore.selectAllFilteredKeys();
}

// 全部开始：对当前实例所有种子（忽略筛选）执行开始操作
async function handleStartAllInstance() {
  const allKeys = torrentsStore.list.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`);
  if (allKeys.length === 0) {
    ElMessage.warning('当前实例没有种子');
    return;
  }

  if (allKeys.length > START_ALL_CONFIRM_THRESHOLD) {
    try {
      await ElMessageBox.confirm(
        `将对当前实例的 ${allKeys.length} 个种子执行开始操作，是否继续？`,
        '提示',
        {
          type: 'warning',
          confirmButtonText: '确定开始',
          cancelButtonText: '取消',
        }
      );
    } catch {
      return;
    }
  }

  try {
    await torrentsStore.executeAction('start', allKeys);
  } catch (e) {
    // 错误已由拦截器处理
  }
}

async function handleBatchAction(action) {
  try {
    await torrentsStore.executeBatchAction(action);
  } catch (e) {
    // 错误提示已由全局拦截器处理
  }
}

async function handleBatchRemove() {
  if (!torrentsStore.selectedKeys.length) {
    ElMessage.warning('请先选择任务');
    return;
  }
  // 先单独处理确认框：区分「仅删除任务(cancel)」「关闭弹窗(close)」「确认删除文件」
  let deleteFiles = true;
  try {
    await ElMessageBox.confirm(
      '是否同时删除本地文件？',
      '删除任务',
      {
        type: 'warning',
        confirmButtonText: '删除文件',
        cancelButtonText: '仅删除任务',
        distinguishCancelAndClose: true,
      }
    );
  } catch (action) {
    if (action === 'cancel') {
      deleteFiles = false;
    } else {
      return;
    }
  }

  // 统一执行删除并捕获异常，避免 catch 分支内的 await 产生未处理 rejection
  try {
    await torrentsStore.executeBatchAction('remove', deleteFiles);
  } catch (e) {
    // 错误提示已由全局拦截器处理
  }
}
</script>

<style scoped>
.toolbar {
  flex-shrink: 0;
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  flex-wrap: wrap;
}

/* 重置 Element Plus 按钮默认的 margin-left，使用 gap 控制间距 */
.toolbar :deep(.el-button + .el-button) {
  margin-left: 0;
}

/* 统一按钮内边距，使按钮更紧凑 */
.toolbar :deep(.el-button) {
  padding: 6px 10px;
}

/* 调整分隔线上下间距，使其与按钮高度一致 */
.toolbar :deep(.el-divider--vertical) {
  margin: 0 2px;
  height: 1.2em;
}

/* 缩小图标与文字的间距 */
.btn-icon {
  width: 16px;
  height: 16px;
  vertical-align: middle;
  margin-right: 2px;
}

.selected-count {
  font-size: 12px;
  color: #64748b;
  margin-left: 4px;
}

.action-progress {
  font-size: 12px;
  color: #409eff;
  margin-left: 4px;
}

.search-input {
  width: 180px;
  flex-shrink: 0;
}

/* 窄屏时允许横向滚动，保持单行 */
@media (max-width: 1200px) {
  .toolbar {
    flex-wrap: nowrap;
    overflow-x: auto;
  }
}
</style>