<template>
  <el-dialog v-model="visible" title="设置" width="700px">
    <el-tabs v-model="activeTab" class="settings-tabs">
      <!-- 基本设置 -->
      <el-tab-pane label="基本设置" name="basic">
        <el-form label-width="120px">
          <el-form-item label="默认视图">
            <el-select
              :model-value="instancesStore.defaultView"
              @update:model-value="handleDefaultViewChange"
              style="width: 220px"
            >
              <el-option label="全部实例" value="__all__" />
              <el-option
                v-for="inst in instancesStore.instances"
                :key="inst.id"
                :label="inst.name"
                :value="inst.id"
              />
            </el-select>
          </el-form-item>

          <el-form-item label="卡片模式">
            <el-select
              :model-value="uiStore.cardMode"
              @update:model-value="uiStore.setCardMode"
              style="width: 220px"
            >
              <el-option label="极简" value="minimal" />
              <el-option label="正常" value="normal" />
              <el-option label="细节" value="detail" />
            </el-select>
          </el-form-item>

          <el-form-item label="分页大小">
            <el-select
              :model-value="torrentsStore.pageSize"
              @update:model-value="torrentsStore.setPageSize"
              style="width: 220px"
            >
              <el-option
                v-for="size in PAGE_SIZE_OPTIONS"
                :key="size"
                :label="size"
                :value="size"
              />
            </el-select>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- 界面设置 -->
      <el-tab-pane label="界面设置" name="ui">
        <el-form label-width="120px">
          <el-form-item label="侧边栏宽度">
            <span style="margin-right: 12px;">{{ uiStore.sideWidth }}px</span>
            <el-button size="small" @click="uiStore.setSideWidth(240)">恢复默认</el-button>
          </el-form-item>

          <el-form-item label="详情面板高度">
            <span style="margin-right: 12px;">{{ uiStore.detailHeight }}px</span>
            <el-button size="small" @click="uiStore.setDetailHeight(300)">恢复默认</el-button>
          </el-form-item>

          <el-form-item label="显示列">
            <div class="column-manager">
              <el-checkbox
                v-for="col in allColumns"
                :key="col.key"
                :model-value="uiStore.columnVisibility[col.key]"
                @change="val => uiStore.setColumnVisibility(col.key, val)"
              >
                {{ col.label }}
              </el-checkbox>
            </div>
            <el-button size="small" style="margin-top: 8px;" @click="uiStore.resetColumns">重置列设置</el-button>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- 分类设置（占位） -->
      <el-tab-pane label="分类设置" name="category">
        <div class="placeholder-content">
          <el-empty description="分类管理功能开发中" :image-size="80" />
        </div>
      </el-tab-pane>

      <!-- 标签设置（占位） -->
      <el-tab-pane label="标签设置" name="tag">
        <div class="placeholder-content">
          <el-empty description="标签管理功能开发中" :image-size="80" />
        </div>
      </el-tab-pane>

      <!-- 高级设置 -->
      <el-tab-pane label="高级设置" name="advanced">
        <el-form label-width="160px">
          <el-divider content-position="left">自动刷新</el-divider>
          <el-form-item label="自动刷新">
            <el-switch
              :model-value="torrentsStore.autoRefreshEnabled"
              @update:model-value="handleAutoRefreshToggle"
            />
          </el-form-item>

          <el-divider content-position="left">前端缓存参数</el-divider>
          <el-form-item label="缓存有效期(秒)">
            <el-input-number v-model="frontendCacheTtl" :min="10" :max="600" :step="10" />
          </el-form-item>
          <el-form-item label="全量同步间隔(秒)">
            <el-input-number v-model="frontendFullSyncInterval" :min="60" :max="3600" :step="60" />
          </el-form-item>
          <el-form-item label="自动刷新间隔(秒)">
            <el-input-number v-model="frontendAutoRefreshInterval" :min="5" :max="600" :step="5" />
          </el-form-item>
          <el-form-item label="实例状态刷新间隔(秒)">
            <el-input-number v-model="frontendInstanceStatusInterval" :min="60" :max="3600" :step="60" />
          </el-form-item>
          <el-button type="primary" size="small" @click="saveFrontendCacheSettings">保存前端设置</el-button>

          <el-divider content-position="left">后端缓存参数</el-divider>
          <el-form-item label="全量种子缓存(秒)">
            <el-input-number v-model="backendFullTorrentsTtl" :min="10" :max="600" :step="10" />
          </el-form-item>
          <el-form-item label="Transmission快照(秒)">
            <el-input-number v-model="backendTransmissionSnapshotTtl" :min="60" :max="3600" :step="60" />
          </el-form-item>
          <el-form-item label="实例统计缓存(秒)">
            <el-input-number v-model="backendSummaryInstancesTtl" :min="5" :max="300" :step="5" />
          </el-form-item>
          <el-form-item label="Tracker统计缓存(秒)">
            <el-input-number v-model="backendSummaryTrackerTtl" :min="10" :max="600" :step="10" />
          </el-form-item>
          <el-form-item label="辅种聚合缓存(秒)">
            <el-input-number v-model="backendCrossSeedTtl" :min="10" :max="600" :step="10" />
          </el-form-item>
          <el-button type="primary" size="small" @click="saveBackendCacheSettings">保存后端设置</el-button>
        </el-form>
      </el-tab-pane>
    </el-tabs>
  </el-dialog>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';
import { useUiStore } from '../../stores/ui';
import { PAGE_SIZE_OPTIONS } from '../../constants/config';
import { ALL_COLUMN_OPTIONS } from '../../constants/torrent';
import { getAppConfig, updateAppConfig } from '../../api/config';

const visible = defineModel({ type: Boolean, default: false });

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const uiStore = useUiStore();

const activeTab = ref('basic');

const allColumns = ALL_COLUMN_OPTIONS;

// 前端参数字段
const frontendCacheTtl = ref(60);
const frontendFullSyncInterval = ref(300);
const frontendAutoRefreshInterval = ref(60);
const frontendInstanceStatusInterval = ref(300);

// 后端参数字段
const backendFullTorrentsTtl = ref(30);
const backendTransmissionSnapshotTtl = ref(600);
const backendSummaryInstancesTtl = ref(10);
const backendSummaryTrackerTtl = ref(60);
const backendCrossSeedTtl = ref(30);

function handleDefaultViewChange(value) {
  instancesStore.setDefaultView(value);
}

function handleAutoRefreshToggle(value) {
  if (value) {
    torrentsStore.startAutoRefresh();
  } else {
    torrentsStore.stopAutoRefresh();
  }
}

function loadSettings() {
  // 前端参数从 store 读取（转换为秒）
  frontendCacheTtl.value = torrentsStore.cacheTtl / 1000;
  frontendFullSyncInterval.value = torrentsStore.fullSyncInterval / 1000;
  frontendAutoRefreshInterval.value = torrentsStore.autoRefreshInterval / 1000;
  frontendInstanceStatusInterval.value = torrentsStore.instanceStatusRefreshInterval / 1000;

  // 后端参数从 API 获取
  getAppConfig().then(config => {
    backendFullTorrentsTtl.value = config.cache.ttl.fullTorrents / 1000;
    backendTransmissionSnapshotTtl.value = config.cache.ttl.transmissionSnapshot / 1000;
    backendSummaryInstancesTtl.value = config.cache.ttl.summaryInstances / 1000;
    backendSummaryTrackerTtl.value = config.cache.ttl.summaryTracker / 1000;
    backendCrossSeedTtl.value = config.cache.ttl.crossSeed / 1000;
  }).catch(() => {});
}

async function saveFrontendCacheSettings() {
  await torrentsStore.updateCacheSettings({
    cacheTtl: frontendCacheTtl.value * 1000,
    fullSyncInterval: frontendFullSyncInterval.value * 1000,
    autoRefreshInterval: frontendAutoRefreshInterval.value * 1000,
    instanceStatusRefreshInterval: frontendInstanceStatusInterval.value * 1000,
  });
  ElMessage.success('前端设置已保存');
}

async function saveBackendCacheSettings() {
  try {
    await updateAppConfig({
      cache: {
        ttl: {
          fullTorrents: backendFullTorrentsTtl.value * 1000,
          transmissionSnapshot: backendTransmissionSnapshotTtl.value * 1000,
          summaryInstances: backendSummaryInstancesTtl.value * 1000,
          summaryTracker: backendSummaryTrackerTtl.value * 1000,
          crossSeed: backendCrossSeedTtl.value * 1000,
        },
      },
    });
    ElMessage.success('后端设置已保存并生效');
  } catch (e) {
    // 错误已在拦截器处理
  }
}

onMounted(() => {
  loadSettings();
});
</script>

<style scoped>
.settings-tabs {
  min-height: 400px;
}
.column-manager {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.placeholder-content {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 300px;
}
</style>