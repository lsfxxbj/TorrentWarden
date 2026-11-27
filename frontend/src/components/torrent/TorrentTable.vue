<template>
  <div class="torrent-table-wrapper">
    <el-alert
      v-if="torrentsStore.connectionError"
      :title="`连接失败：${torrentsStore.connectionError}`"
      type="error"
      show-icon
      :closable="true"
      @close="torrentsStore.clearConnectionError"
      class="connection-error-alert"
    >
      <template #default>
        <el-button size="small" type="primary" @click="handleRetryConnection">
          重试
        </el-button>
      </template>
    </el-alert>

    <div v-if="torrentsStore.refreshing" class="refresh-indicator">
      <el-icon class="is-loading"><Loading /></el-icon>
      <span>正在更新数据...</span>
    </div>

    <el-table
      ref="tableRef"
      :data="torrentsStore.pagedList"
      v-loading="torrentsStore.initialLoading"
      row-key="uniqueKey"
      border
      reserve-selection
      :header-cell-class-name="headerCellClassName"
      @selection-change="handleSelectionChange"
      @row-click="handleRowClick"
      @row-contextmenu="handleRowContextMenu"
      @header-contextmenu="handleHeaderContextMenu"
      @sort-change="handleSortChange"
      @header-dragend="handleHeaderDragEnd"
    >
      <el-table-column type="selection" width="45" />
      <template v-for="col in visibleColumns" :key="col.key">
        <el-table-column
          :prop="col.key"
          :label="col.label"
          :width="getColumnWidth(col.key)"
          :sortable="col.sortable ? 'custom' : false"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <template v-if="col.key === 'instanceName'">
              <div class="instance-cell">
                <img :src="getInstanceIcon(row.instanceId)" alt="" class="instance-icon" />
                <span class="instance-status-dot" :class="getInstanceStatusClass(row.instanceId)"></span>
                <span class="instance-name" :title="row.instanceName">{{ row.instanceName || '-' }}</span>
              </div>
            </template>
            <template v-else-if="col.key === 'progress'">
              <div class="progress-bar" :class="{ 'is-error': row.status === 'error' }">
                <div class="progress-fill" :style="{ width: Math.round(row.progress * 100) + '%' }"></div>
                <span class="progress-text">{{ Math.round(row.progress * 100) }}%</span>
              </div>
            </template>
            <template v-else-if="col.key === 'status'">
              <el-tag :type="statusTagType(row.status)">{{ statusText(row.status) }}</el-tag>
            </template>
            <template v-else-if="col.key === 'sequentialDownload'">
              <el-tag v-if="row.sequentialDownload" size="small" type="warning">是</el-tag>
              <span v-else>-</span>
            </template>
            <template v-else-if="col.key === 'tags'">
              <template v-if="row.tags && row.tags.length">
                <el-tag v-for="tag in row.tags" :key="tag" size="small" style="margin-right: 4px;">{{ tag }}</el-tag>
              </template>
              <span v-else>-</span>
            </template>
            <template v-else>
              {{ formatCellValue(col.key, row) }}
            </template>
          </template>
        </el-table-column>
      </template>
      <template #empty>
        <el-empty
          :description="torrentsStore.filterType !== 'all' || torrentsStore.searchQuery ? '当前筛选条件下暂无种子' : '暂无种子数据'"
          :image-size="80"
        />
      </template>
    </el-table>

    <ContextMenu
      :visible="rowMenuVisible"
      :x="rowMenuX"
      :y="rowMenuY"
      :items="rowMenuItems"
      @select="onRowMenuAction"
      @update:visible="v => rowMenuVisible = v"
    />
    <ContextMenu
      :visible="headerMenuVisible"
      :x="headerMenuX"
      :y="headerMenuY"
      :items="headerMenuItems"
      @select="onHeaderMenuAction"
      @update:visible="v => headerMenuVisible = v"
    >
      <template #extra>
        <div class="menu-title">显示列</div>
        <div class="menu-columns">
          <el-checkbox
            v-for="col in ALL_COLUMN_OPTIONS"
            :key="col.key"
            :model-value="uiStore.columnVisibility[col.key]"
            @change="val => uiStore.setColumnVisibility(col.key, val)"
          >
            {{ col.label }}
          </el-checkbox>
        </div>
      </template>
    </ContextMenu>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Loading } from '@element-plus/icons-vue';
import ContextMenu from '../common/ContextMenu.vue';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';
import { useUiStore } from '../../stores/ui';
import {
  ALL_COLUMN_OPTIONS,
  DEFAULT_COLUMN_WIDTHS,
  TORRENT_STATUS_TEXT,
  TORRENT_STATUS_TAG_TYPE,
} from '../../constants/torrent';
import {
  formatSize,
  formatSpeed,
  formatRatio,
  formatDate,
  formatDuration,
  formatLimit,
} from '../../utils/format';
import { useClipboard } from '../../composables/useClipboard';
import transmissionIcon from '../../assets/icons/transmission.svg';
import qbittorrentIcon from '../../assets/icons/qbittorrent.svg';

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const uiStore = useUiStore();
const { copyText } = useClipboard();

const tableRef = ref(null);

const rowMenuVisible = ref(false);
const rowMenuX = ref(0);
const rowMenuY = ref(0);
const rowMenuTarget = ref(null);

const headerMenuVisible = ref(false);
const headerMenuX = ref(0);
const headerMenuY = ref(0);
const headerMenuColumn = ref('');

const rowMenuItems = [
  { label: '开始', action: 'start' },
  { label: '暂停', action: 'stop' },
  { label: '重新汇报', action: 'reannounce' },
  { label: '校验', action: 'verify' },
  { label: '删除', action: 'remove', danger: true },
  { label: '复制哈希', action: 'copyHash' },
  { label: '复制磁力', action: 'copyMagnet' },
];

const headerMenuItems = [
  { label: '计算表宽', action: 'calc-current' },
  { label: '计算所有表宽', action: 'calc-all' },
  { label: '重置为默认', action: 'reset' },
];

const visibleColumns = computed(() =>
  ALL_COLUMN_OPTIONS.filter(col => uiStore.columnVisibility[col.key])
);

function getColumnWidth(key) {
  return uiStore.columnWidths[key] || DEFAULT_COLUMN_WIDTHS[key];
}

// ==================== 实例列辅助函数 ====================
function getInstanceById(instanceId) {
  return instancesStore.instances.find(inst => inst.id === instanceId);
}

function getInstanceIcon(instanceId) {
  const inst = getInstanceById(instanceId);
  if (!inst) return '';
  return inst.type === 'transmission' ? transmissionIcon : qbittorrentIcon;
}

function getInstanceStatusClass(instanceId) {
  const inst = getInstanceById(instanceId);
  if (!inst) return 'gray';
  if (!inst.enabled) return 'gray';
  const version = inst.clientVersion;
  if (version) return 'green';
  if (version === null) return 'red';
  return 'gray';
}
// =====================================================

let syncingSelection = false;

function handleSelectionChange(selection) {
  if (syncingSelection) return;
  torrentsStore.setSelectedKeys(selection.map(t => t.uniqueKey || `${t.instanceId}:${t.hash}`));
}

function handleRowClick(row) {
  torrentsStore.setSelectedTorrent(row);
}

function handleRowContextMenu(row, column, event) {
  event.preventDefault();
  rowMenuTarget.value = row;
  rowMenuX.value = event.clientX;
  rowMenuY.value = event.clientY;
  rowMenuVisible.value = true;
}

function handleHeaderContextMenu(column, event) {
  event.preventDefault();
  if (!column.property) return;
  headerMenuColumn.value = column.property;
  headerMenuX.value = event.clientX;
  headerMenuY.value = event.clientY;
  headerMenuVisible.value = true;
}

function handleSortChange({ prop, order }) {
  torrentsStore.setSort(prop || '', order || '');
}

function handleHeaderDragEnd(newWidth, oldWidth, column) {
  if (column && column.property) {
    uiStore.setColumnWidth(column.property, newWidth);
  }
}

function onRowMenuAction(action) {
  if (!rowMenuTarget.value) return;
  const row = rowMenuTarget.value;
  const key = row.uniqueKey || `${row.instanceId}:${row.hash}`;
  rowMenuVisible.value = false;
  if (action === 'remove') {
    confirmRemove([key]);
  } else if (action === 'copyHash') {
    copyHash(row);
  } else if (action === 'copyMagnet') {
    copyMagnet(row);
  } else {
    torrentsStore.executeAction(action, [key]);
  }
}

function onHeaderMenuAction(action) {
  if (action === 'calc-current') calcCurrentColumnWidth();
  else if (action === 'calc-all') calcAllColumnWidths();
  else if (action === 'reset') resetColumns();
  headerMenuVisible.value = false;
}

async function confirmRemove(keys) {
  try {
    await ElMessageBox.confirm('是否同时删除本地文件？', '删除任务', {
      type: 'warning',
      confirmButtonText: '删除文件',
      cancelButtonText: '仅删除任务',
      distinguishCancelAndClose: true,
    });
    await torrentsStore.executeAction('remove', keys, true);
  } catch (action) {
    if (action === 'cancel') {
      await torrentsStore.executeAction('remove', keys, false);
    }
  }
}

function statusText(status) {
  return TORRENT_STATUS_TEXT[status] || status;
}

function statusTagType(status) {
  return TORRENT_STATUS_TAG_TYPE[status] || 'info';
}

function formatCellValue(key, row) {
  switch (key) {
    case 'name': return row.name;
    case 'size': return formatSize(row.size);
    case 'downloadSpeed': return formatSpeed(row.downloadSpeed);
    case 'uploadSpeed': return formatSpeed(row.uploadSpeed);
    case 'ratio': return formatRatio(row.ratio);
    case 'downloaded': return formatSize(row.downloaded);
    case 'uploaded': return formatSize(row.uploaded);
    case 'addedOn': return formatDate(row.addedOn);
    case 'doneDate': return row.doneDate ? formatDate(row.doneDate) : '-';
    case 'eta': return row.eta > 0 ? formatDuration(row.eta) : '-';
    case 'lastActivity': return row.lastActivity ? formatDate(row.lastActivity) : '-';
    case 'seedingTime': return row.seedingTime > 0 ? formatDuration(row.seedingTime) : '-';
    case 'activeTime': return row.activeTime > 0 ? formatDuration(row.activeTime) : '-';
    case 'tracker': return row.tracker || '-';
    case 'contentPath': return row.contentPath || '-';
    case 'category': return row.category || '-';
    case 'comment': return row.comment || '-';
    case 'creator': return row.creator || '-';
    case 'dateCreated': return row.dateCreated ? formatDate(row.dateCreated) : '-';
    case 'downloadLimit': return formatLimit(row.downloadLimit);
    case 'uploadLimit': return formatLimit(row.uploadLimit);
    case 'maxConnections': return row.maxConnections > 0 ? row.maxConnections : '-';
    case 'downloadDir': return row.downloadDir || '-';
    case 'error': return row.error || '-';
    default: return row[key] ?? '-';
  }
}

function headerCellClassName({ row, column, rowIndex, columnIndex }) {
  if (torrentsStore.sortField && column.property === torrentsStore.sortField) {
    return 'sort-active-column';
  }
  return '';
}

let measureCanvas = null;
function getTextWidth(text, fontSize = 12) {
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  ctx.font = `${fontSize}px "Helvetica Neue", Helvetica, "PingFang SC", "Microsoft YaHei", Arial, sans-serif`;
  return ctx.measureText(text).width;
}

function calcColumnWidth(key) {
  const headerText = ALL_COLUMN_OPTIONS.find(c => c.key === key)?.label || key;
  let maxWidth = getTextWidth(headerText, 12) + 40;
  torrentsStore.pagedList.forEach(row => {
    const text = formatCellValue(key, row);
    if (text) {
      const w = getTextWidth(text, 12) + 24;
      if (w > maxWidth) maxWidth = w;
    }
  });
  return Math.min(Math.max(Math.ceil(maxWidth), 60), 600);
}

function calcCurrentColumnWidth() {
  if (!headerMenuColumn.value) return;
  const key = headerMenuColumn.value;
  uiStore.setColumnWidth(key, calcColumnWidth(key));
  tableRef.value?.doLayout();
  ElMessage.success(`已计算“${getColumnLabel(key)}”列宽`);
}

function calcAllColumnWidths() {
  ALL_COLUMN_OPTIONS.forEach(col => {
    if (uiStore.columnVisibility[col.key]) {
      uiStore.setColumnWidth(col.key, calcColumnWidth(col.key));
    }
  });
  tableRef.value?.doLayout();
  ElMessage.success('已计算所有列宽');
}

function resetColumns() {
  uiStore.resetColumns();
  tableRef.value?.doLayout();
  ElMessage.success('已重置列配置');
}

function getColumnLabel(key) {
  return ALL_COLUMN_OPTIONS.find(c => c.key === key)?.label || key;
}

watch(
  () => torrentsStore.selectedKeys,
  async (newKeys) => {
    if (syncingSelection || !tableRef.value) return;
    const selectedSet = new Set(newKeys);
    syncingSelection = true;
    await nextTick();
    torrentsStore.pagedList.forEach(row => {
      const isSelected = selectedSet.has(row.uniqueKey || `${row.instanceId}:${row.hash}`);
      tableRef.value?.toggleRowSelection(row, isSelected);
    });
    syncingSelection = false;
  },
  { deep: false }
);

watch(() => instancesStore.currentId, () => {
  torrentsStore.clearSelectedKeys();
});

async function handleRetryConnection() {
  const instStore = useInstancesStore();
  const currentId = instStore.currentId;
  if (!currentId) return;
  await torrentsStore.fetchTorrents(currentId, true, false);
}

function copyHash(row) {
  copyText(row.hash, '哈希');
}
function copyMagnet(row) {
  const magnet = `magnet:?xt=urn:btih:${row.hash}`;
  copyText(magnet, '磁力链接');
}
</script>

<style scoped>
.torrent-table-wrapper {
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;
}
.connection-error-alert {
  margin-bottom: 8px;
}
.refresh-indicator {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 12px;
  background: rgba(64, 158, 255, 0.9);
  color: #fff;
  font-size: 13px;
  border-radius: 0 0 8px 8px;
  pointer-events: none;
}
.refresh-indicator .el-icon {
  font-size: 14px;
}
.progress-bar {
  position: relative;
  width: 100%;
  height: 14px;
  background-color: #f0f0f0;
  border-radius: 0;
  overflow: hidden;
  line-height: 14px;
}
.progress-fill {
  height: 100%;
  background-color: #409eff;
  transition: width 0.3s;
}
.progress-bar.is-error .progress-fill {
  background-color: #f56c6c;
}
.progress-text {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
}
.instance-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  overflow: hidden;
}
.instance-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.instance-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.instance-status-dot.green {
  background-color: #67c23a;
}
.instance-status-dot.red {
  background-color: #f56c6c;
}
.instance-status-dot.gray {
  background-color: #c0c4cc;
}
.instance-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.menu-title {
  padding: 8px 16px;
  font-weight: bold;
  border-bottom: 1px solid #ebeef5;
}
.menu-columns {
  max-height: 300px;
  overflow-y: auto;
  padding: 8px 0;
}
.menu-columns .el-checkbox {
  display: flex;
  padding: 4px 16px;
  margin: 0;
}
.menu-columns .el-checkbox:hover {
  background: #f5f7fa;
}

/* 排序列高亮 */
:deep(.sort-active-column) {
  background-color: #f0f9ff !important;
  color: #409eff !important;
}
</style>