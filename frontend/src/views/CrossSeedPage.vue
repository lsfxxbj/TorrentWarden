<template>
  <div class="cross-seed-page">
    <!-- 顶部工具栏 -->
    <div class="page-toolbar">
      <div class="toolbar-left">
        <span class="page-title">辅种管理</span>
        <el-tag v-if="loading" type="info" size="small">加载中...</el-tag>
        <el-tag v-else-if="loadError" type="danger" size="small" :title="loadError">数据刷新失败，请重试</el-tag>
        <el-tag v-else type="success" size="small">{{ total }} 个唯一种子</el-tag>
      </div>
      <div class="toolbar-right">
        <el-input
          v-model="searchQuery"
          size="small"
          placeholder="搜索名称..."
          clearable
          class="search-input"
          @input="handleSearch"
        />
        <el-checkbox v-model="onlyMultiInstance" size="small" @change="handleFilterChange">
          仅显示多实例种子
        </el-checkbox>
        <el-button size="small" :loading="loading" @click="scheduleLoad">
          <el-icon><Refresh /></el-icon>
          刷新
        </el-button>
      </div>
    </div>

    <!-- 种子唯一列表表格 -->
    <div class="table-container">
      <el-table
        :data="allSeeds"
        v-loading="loading"
        row-key="uniqueKey"
        border
        stripe
        height="100%"
        :expand-row-keys="expandedRowKeys"
        @expand-change="handleExpandChange"
      >
        <!-- 展开行：内嵌详情面板 -->
        <el-table-column type="expand" width="40">
          <template #default="{ row }">
            <CrossSeedDetailPanel :seed="row" />
          </template>
        </el-table-column>

        <el-table-column prop="name" label="名称" min-width="280" show-overflow-tooltip />
        <el-table-column prop="size" label="大小" width="110" :formatter="formatSizeColumn" />
        <el-table-column prop="instanceCount" label="实例数" width="90" align="center" sortable />
        <el-table-column prop="directoryCount" label="目录数" width="90" align="center" sortable />
        <el-table-column prop="seedCount" label="种子数" width="90" align="center" sortable />
        <el-table-column label="操作" width="90" align="center">
          <template #default="{ row }">
            <el-button
              size="small"
              :type="isRowExpanded(row) ? 'info' : 'primary'"
              @click="toggleRowExpand(row)"
            >
              {{ isRowExpanded(row) ? '收起' : '详情' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 分页 -->
    <div class="pagination-container">
      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="[20, 50, 100, 200]"
        :total="total"
        layout="total, sizes, prev, pager, next, jumper"
        @size-change="handlePageSizeChange"
        @current-change="handlePageChange"
      />
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { Refresh } from '@element-plus/icons-vue';
import { useInstancesStore } from '../stores/instances';
import { useTorrentsStore } from '../stores/torrents';
import { formatSize } from '../utils/format';
import CrossSeedDetailPanel from '../components/client/CrossSeedDetailPanel.vue';

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();

const loading = ref(false);
const loadError = ref(null);    // 刷新失败提示（区分"无数据"与"加载失败"）
const allSeeds = ref([]);       // 当前页数据
const total = ref(0);           // 总条数
const searchQuery = ref('');
const onlyMultiInstance = ref(false);
const currentPage = ref(1);
const pageSize = ref(50);

// 展开行管理
const expandedRowKeys = ref([]);

// ==================== 数据加载 ====================
let loadSeq = 0;
let searchTimer = null;

async function loadData() {
  const seq = ++loadSeq;
  loading.value = true;
  try {
    const result = await torrentsStore.fetchCrossSeed({
      page: currentPage.value,
      size: pageSize.value,
      search: searchQuery.value,
      onlyMulti: onlyMultiInstance.value,
    });
    if (seq !== loadSeq) return; // 丢弃过期响应，避免旧结果覆盖新搜索/分页
    allSeeds.value = result.items;
    total.value = result.total;
    loadError.value = result.error || null;
    expandedRowKeys.value = [];
  } catch (e) {
    if (seq !== loadSeq) return;
    console.warn('加载辅种数据失败', e);
    allSeeds.value = [];
    total.value = 0;
    loadError.value = e.message || '加载失败';
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

// Element Plus 修改 pageSize 时会同步再触发一次 current-change；
// 把同一事件循环内的多次触发合并为一次请求，避免重复加载
let loadScheduled = false;
let disposed = false;
function scheduleLoad() {
  if (disposed || loadScheduled) return;
  loadScheduled = true;
  Promise.resolve().then(() => {
    loadScheduled = false;
    if (!disposed) loadData();
  });
}

// ==================== 辅助函数 ====================
function formatSizeColumn(row, column, cellValue) {
  return formatSize(cellValue);
}

// ==================== 展开行管理 ====================
function isRowExpanded(row) {
  return expandedRowKeys.value.includes(row.uniqueKey);
}

function toggleRowExpand(row) {
  const key = row.uniqueKey;
  const index = expandedRowKeys.value.indexOf(key);
  if (index !== -1) {
    expandedRowKeys.value = expandedRowKeys.value.filter(k => k !== key);
  } else {
    expandedRowKeys.value = [...expandedRowKeys.value, key];
  }
}

function handleExpandChange(row, expandedRows) {
  expandedRowKeys.value = expandedRows.map(r => r.uniqueKey);
}

// ==================== 事件处理 ====================
function handleSearch() {
  // 搜索框每输入一个字符都会触发，防抖 + 请求序号避免密集请求与乱序响应
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    currentPage.value = 1;
    scheduleLoad();
  }, 300);
}

function handleFilterChange() {
  currentPage.value = 1;
  scheduleLoad();
}

function handlePageSizeChange() {
  currentPage.value = 1;
  scheduleLoad();
}

function handlePageChange() {
  scheduleLoad();
}

onMounted(scheduleLoad);
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(searchTimer);
  loadSeq++; // 让卸载后的在途响应全部失效
});
</script>

<style scoped>
.cross-seed-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #f1f5f9;
  overflow: hidden;
}

.page-toolbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  gap: 12px;
  flex-wrap: wrap;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.toolbar-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.search-input {
  width: 220px;
}

.table-container {
  flex: 1;
  min-height: 0;
  padding: 16px;
}

.pagination-container {
  flex-shrink: 0;
  display: flex;
  justify-content: flex-end;
  padding: 8px 16px;
  background: #fff;
  border-top: 1px solid #e5e7eb;
}

:deep(.el-table__expanded-cell) {
  padding: 0 !important;
}
</style>