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
        <el-button
          size="small"
          :type="editMode ? 'warning' : 'default'"
          :plain="!editMode"
          @click="toggleEditMode"
        >
          <el-icon><EditPen /></el-icon>
          {{ editMode ? '退出编辑' : '编辑模式' }}
        </el-button>
      </div>
      <span class="header-spacer"></span>
    </div>

    <div v-loading="loading" class="card-grid" :class="{ 'is-edit-mode': editMode }">
      <NavigationCard
        v-for="item in navigationList"
        :key="item.id"
        :item="item"
        :edit-mode="editMode"
        @click="handleCardClick"
        @contextmenu="openEditDialog"
      />
    </div>

    <el-empty v-if="!loading && navigationList.length === 0" description="暂无导航数据" />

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
import { Plus, Refresh, EditPen } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { getNavigation, refreshNavigationStats } from '../api/navigation';
import NavigationCard from '../components/navigation/NavigationCard.vue';
import NavigationFormDialog from '../components/navigation/NavigationFormDialog.vue';

const navigationList = ref([]);
const loading = ref(false);
const dialogVisible = ref(false);
const editingItem = ref(null);
const refreshingStats = ref(false);
// 编辑模式默认关闭：关闭时点击卡片打开站点，开启时点击卡片弹出编辑窗口
const editMode = ref(false);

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
}

function handleCardClick(item) {
  // 编辑模式下点击卡片直接打开编辑窗口；否则保持原行为打开站点
  if (editMode.value) {
    openEditDialog(item);
    return;
  }
  if (item.domains && item.domains.length > 0) {
    // 裸域名会被浏览器当作相对路径，补 https 兜底（配置里也建议写完整协议）
    const raw = item.domains[0].trim();
    const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }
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
  background: #f1f5f9;
  box-sizing: border-box;
  overflow-y: auto;
}

.page-header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  margin-bottom: 20px;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-self: center;
}

.page-title {
  font-size: 20px;
  font-weight: 600;
  color: #1f2937;
  margin: 0;
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 16px;
}

.card-grid.is-edit-mode :deep(.nav-card) {
  outline: 1px dashed #e6a23c;
  outline-offset: 2px;
}
</style>