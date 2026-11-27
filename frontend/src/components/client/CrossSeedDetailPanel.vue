<template>
  <div class="detail-panel">
    <div v-if="seed" class="detail-content">
      <!-- 统计信息行 -->
      <div class="seed-stats">
        <span class="stat-item">
          大小：<span class="stat-value">{{ formatSize(seed.size) }}</span>
        </span>
        <span v-if="seed.instanceCount > 1" class="stat-item stat-highlight">
          实例数：<span class="stat-value">{{ seed.instanceCount }}</span>
        </span>
        <span v-if="seed.directoryCount > 1" class="stat-item stat-highlight">
          目录数：<span class="stat-value">{{ seed.directoryCount }}</span>
        </span>
      </div>

      <!-- 实例导航按钮 -->
      <div class="instance-nav">
        <el-radio-group v-model="selectedInstanceId" size="small">
          <el-radio-button value="__all__">
            <span class="nav-item">
              <el-icon><Files /></el-icon>
              全部
            </span>
          </el-radio-button>
          <el-radio-button
            v-for="inst in availableInstances"
            :key="inst.id"
            :value="inst.id"
          >
            <span class="nav-item">
              <img :src="getInstanceIcon(inst.id)" alt="" class="instance-icon" />
              <span class="instance-status-dot" :class="getInstanceStatusClass(inst.id)"></span>
              {{ inst.name }}
            </span>
          </el-radio-button>
        </el-radio-group>
      </div>

      <!-- 目录导航按钮（仅当目录数 > 1 时显示） -->
      <div v-if="seed.directories && seed.directories.length > 1" class="directory-nav">
        <el-radio-group v-model="selectedDirectory" size="small">
          <el-radio-button value="__all__">
            <span class="nav-item">
              <el-icon><FolderOpened /></el-icon>
              全部
            </span>
          </el-radio-button>
          <el-radio-button
            v-for="dir in seed.directories"
            :key="dir"
            :value="dir"
          >
            {{ dir }}
          </el-radio-button>
        </el-radio-group>
      </div>

      <!-- 进度条网格：每行 10 个 -->
      <div class="progress-grid">
        <template v-if="filteredInstances.length > 0">
          <div
            v-for="(entry, index) in filteredInstances"
            :key="index"
            class="progress-card"
          >
            <div class="progress-bar-wrapper">
              <div class="progress-bar">
                <div
                  class="progress-fill"
                  :class="getProgressClass(entry.progress)"
                  :style="{ width: Math.round(entry.progress * 100) + '%' }"
                ></div>
                <span class="progress-text" :title="entry.trackerHost">{{ entry.trackerHost || '未知' }}</span>
              </div>
            </div>
          </div>
        </template>
        <el-empty v-else description="暂无数据" :image-size="60" class="progress-empty" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { Files, FolderOpened } from '@element-plus/icons-vue';
import { useInstancesStore } from '../../stores/instances';
import { formatSize } from '../../utils/format';
import transmissionIcon from '../../assets/icons/transmission.svg';
import qbittorrentIcon from '../../assets/icons/qbittorrent.svg';

const props = defineProps({
  seed: Object,
});

const instancesStore = useInstancesStore();
const selectedInstanceId = ref('__all__');
const selectedDirectory = ref('__all__');

// 当种子变化时重置选择
watch(
  () => props.seed,
  () => {
    selectedInstanceId.value = '__all__';
    selectedDirectory.value = '__all__';
  }
);

const availableInstances = computed(() => {
  if (!props.seed) return [];
  return props.seed.instances
    .filter(entry => entry.instanceId)
    .map(entry => ({
      id: entry.instanceId,
      name: entry.instanceName || entry.instanceId,
    }))
    .filter((inst, index, self) => index === self.findIndex(i => i.id === inst.id));
});

// 根据实例和目录双重过滤
const filteredInstances = computed(() => {
  if (!props.seed) return [];
  let result = props.seed.instances;

  if (selectedInstanceId.value !== '__all__') {
    result = result.filter(entry => entry.instanceId === selectedInstanceId.value);
  }

  if (selectedDirectory.value !== '__all__') {
    result = result.filter(entry => entry.directory === selectedDirectory.value);
  }

  return result;
});

function getInstanceIcon(instanceId) {
  const inst = instancesStore.instances.find(i => i.id === instanceId);
  if (!inst) return '';
  return inst.type === 'transmission' ? transmissionIcon : qbittorrentIcon;
}

function getInstanceStatusClass(instanceId) {
  const inst = instancesStore.instances.find(i => i.id === instanceId);
  if (!inst) return 'gray';
  if (!inst.enabled) return 'gray';
  const version = inst.clientVersion;
  if (version) return 'green';
  if (version === null) return 'red';
  return 'gray';
}

function getProgressClass(progress) {
  if (progress >= 1) return 'progress-complete';
  if (progress > 0) return 'progress-active';
  return 'progress-zero';
}
</script>

<style scoped>
.detail-panel {
  padding: 12px 16px;
  background: #fafbfc;
}

.detail-content {
  width: 100%;
}

.seed-stats {
  display: flex;
  gap: 24px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.stat-item {
  font-size: 13px;
  color: #475569;
}

.stat-value {
  font-weight: 600;
  color: #1f2937;
}

.stat-highlight {
  color: #f56c6c;
}

.stat-highlight .stat-value {
  color: #f56c6c;
}

.instance-nav {
  margin-bottom: 8px;
  overflow-x: auto;
  white-space: nowrap;
}

.directory-nav {
  margin-bottom: 12px;
  overflow-x: auto;
  white-space: nowrap;
}

.nav-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.instance-icon {
  width: 14px;
  height: 14px;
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

/* 进度条网格：每行 10 个 */
.progress-grid {
  display: grid;
  grid-template-columns: repeat(10, 1fr);
  gap: 1px;
  padding: 0;
}

.progress-empty {
  grid-column: 1 / -1;
}

.progress-card {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 1px;
  padding: 2px;
  min-width: 0;
}

.progress-bar-wrapper {
  width: 100%;
}

.progress-bar {
  position: relative;
  width: 100%;
  height: 18px;
  background-color: #e5e7eb;
  border-radius: 3px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  transition: width 0.3s;
}

.progress-fill.progress-active {
  background-color: #409eff;
}

.progress-fill.progress-complete {
  background-color: #67c23a;
}

.progress-fill.progress-zero {
  background-color: #c0c4cc;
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
  font-size: 9px;
  color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 2px;
}

/* 响应式：窄屏时减少列数 */
@media (max-width: 1200px) {
  .progress-grid {
    grid-template-columns: repeat(5, 1fr);
  }
}

@media (max-width: 768px) {
  .progress-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>