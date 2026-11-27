<template>
  <div class="navigation-page">
    <div class="page-header">
      <h2 class="page-title">导航管理</h2>
      <el-button size="small" :loading="refreshingStats" @click="handleRefreshStats">
        <el-icon><Refresh /></el-icon>
        刷新统计
      </el-button>
      <el-button type="primary" size="small" @click="openCreateDialog">
        <el-icon><Plus /></el-icon>
        新增导航
      </el-button>
    </div>

    <div v-loading="loading" class="card-grid">
      <NavigationCard
        v-for="item in navigationList"
        :key="item.id"
        :item="item"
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
import { Plus, Refresh } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { getNavigation, refreshNavigationStats } from '../api/navigation';
import NavigationCard from '../components/navigation/NavigationCard.vue';
import NavigationFormDialog from '../components/navigation/NavigationFormDialog.vue';

const navigationList = ref([]);
const loading = ref(false);
const dialogVisible = ref(false);
const editingItem = ref(null);
const refreshingStats = ref(false);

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

function handleCardClick(item) {
  if (item.domains && item.domains.length > 0) {
    window.open(item.domains[0], '_blank', 'noopener,noreferrer');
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20px;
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
</style>