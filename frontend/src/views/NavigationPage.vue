<template>
  <div class="navigation-page">
    <div class="page-header">
      <h2 class="page-title">导航管理</h2>
      <div class="header-actions">
        <el-button size="small" :loading="refreshingStats" @click="handleRefreshStats">
          <el-icon><Refresh /></el-icon>
          刷新统计
        </el-button>
        <el-button type="primary" size="small" @click="openCreateDialog">
          <el-icon><Plus /></el-icon>
          新增导航
        </el-button>
        <el-button size="small" @click="importDialogVisible = true">
          <el-icon><Upload /></el-icon>
          导入配置
        </el-button>
        <el-button
          size="small"
          :type="editMode ? 'warning' : 'default'"
          :plain="!editMode"
          @click="toggleEditMode"
        >
          <el-icon><EditPen /></el-icon>
          {{ editMode ? '退出编辑' : '编辑模式' }}
        </el-button>
        <el-button
          size="small"
          :type="exportMode ? 'success' : 'default'"
          :plain="!exportMode"
          @click="toggleExportMode"
        >
          <el-icon><Download /></el-icon>
          {{ exportMode ? '退出导出' : '导出模式' }}
        </el-button>
        <!-- 常驻但不可见，避免切换导出模式时头部按钮数量变化导致整页跳动 -->
        <div class="export-actions" :class="{ 'is-hidden': !exportMode }">
          <el-button size="small" @click="exportAllConfig">导出配置</el-button>
          <el-button size="small" @click="exportAllData">导出数据（配置+统计）</el-button>
        </div>
      </div>
      <span class="header-spacer"></span>
    </div>

    <div v-loading="loading" class="card-grid" :class="{ 'is-edit-mode': editMode, 'is-export-mode': exportMode }">
      <NavigationCard
        v-for="item in navigationList"
        :key="item.id"
        :item="item"
        :edit-mode="editMode"
        :export-mode="exportMode"
        @click="handleCardClick"
        @contextmenu="handleCardContext"
      />
    </div>

    <el-empty v-if="!loading && navigationList.length === 0" description="暂无导航数据" />

    <NavigationImportDialog
      v-model:visible="importDialogVisible"
      @imported="loadData"
    />

    <NavigationFormDialog
      v-model:visible="dialogVisible"
      :item="editingItem"
      @saved="loadData"
      @deleted="loadData"
    />
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { Plus, Refresh, EditPen, Upload, Download } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { getNavigation, refreshNavigationStats } from '../api/navigation';
import { buildConfigExport, buildDataExport, downloadJson } from '../utils/navigation-export';
import NavigationCard from '../components/navigation/NavigationCard.vue';
import NavigationFormDialog from '../components/navigation/NavigationFormDialog.vue';
import NavigationImportDialog from '../components/navigation/NavigationImportDialog.vue';

const navigationList = ref([]);
const loading = ref(false);
const dialogVisible = ref(false);
const editingItem = ref(null);
const refreshingStats = ref(false);
const importDialogVisible = ref(false);
// 编辑模式默认关闭：关闭时点击卡片打开站点，开启时点击卡片弹出编辑窗口
const editMode = ref(false);
// 导出模式：点击卡片导出该站点配置，头部提供整体配置/数据导出
const exportMode = ref(false);

async function loadData() {
  loading.value = true;
  try {
    navigationList.value = await getNavigation();
  } catch (e) {
    navigationList.value = [];
  } finally {
    loading.value = false;
  }
}

function openCreateDialog() {
  editingItem.value = null;
  dialogVisible.value = true;
}

function openEditDialog(item) {
  editingItem.value = item;
  dialogVisible.value = true;
}

function toggleEditMode() {
  editMode.value = !editMode.value;
  if (editMode.value) exportMode.value = false;
}

function toggleExportMode() {
  exportMode.value = !exportMode.value;
  if (exportMode.value) editMode.value = false;
}

function safeFileName(name) {
  return String(name || 'navigation').replace(/[\\/:*?"<>|]/g, '_');
}

function exportAllConfig() {
  downloadJson('navigation-config.json', buildConfigExport(navigationList.value));
  ElMessage.success('配置已导出');
}

function exportAllData() {
  const date = new Date().toISOString().slice(0, 10);
  downloadJson(`navigation-data-${date}.json`, buildDataExport(navigationList.value));
  ElMessage.success('配置与统计已导出');
}

function exportSingleConfig(item) {
  downloadJson(`${safeFileName(item.name)}.json`, buildConfigExport(item));
  ElMessage.success(`已导出「${item.name}」的配置`);
}

function handleCardClick(item) {
  if (editMode.value) {
    openEditDialog(item);
    return;
  }
  if (exportMode.value) {
    exportSingleConfig(item);
    return;
  }
  if (item.domains && item.domains.length > 0) {
    // 裸域名会被浏览器当作相对路径，补 https 兜底（配置里也建议写完整协议）
    const raw = item.domains[0].trim();
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function handleCardContext(item) {
  if (exportMode.value) exportSingleConfig(item);
  else openEditDialog(item);
}

async function handleRefreshStats() {
  refreshingStats.value = true;
  try {
    await refreshNavigationStats();
    ElMessage.success('统计已刷新');
    await loadData();
  } catch (e) {
    // 错误已由拦截器处理
  } finally {
    refreshingStats.value = false;
  }
}

onMounted(loadData);
</script>

<style scoped>
.navigation-page {
  height: 100%;
  padding: 20px;
  background: #fff;
  box-sizing: border-box;
  overflow-y: auto;
}

/* 按钮组相对页面绝对居中，标题固定在左侧；预留高度避免按钮换行时挤压卡片 */
.page-header {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 76px;
  margin-bottom: 20px;
}

.header-actions {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  width: max-content;
  max-width: calc(100% - 200px);
}

.header-spacer {
  display: none;
}

.export-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* 预留按钮位置：退出导出模式时只隐藏内容，不改变头部宽度 */
.export-actions.is-hidden {
  visibility: hidden;
  pointer-events: none;
}

.page-title {
  font-size: 20px;
  font-weight: 600;
  color: #1f2937;
  margin: 0;
  white-space: nowrap;
  flex-shrink: 0;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}

/* 用边框颜色而非 outline 标识模式：outline 的出现/消失会让整片卡片闪一下 */
.card-grid :deep(.nav-card) {
  transition: border-color 0.18s ease;
}

.card-grid.is-edit-mode :deep(.nav-card) {
  border-color: #e6a23c;
}

.card-grid.is-export-mode :deep(.nav-card) {
  border-color: #67c23a;
}
</style>