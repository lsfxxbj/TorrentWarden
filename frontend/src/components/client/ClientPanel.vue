<template>
  <div>
    <div
      class="instance-item all-instance-item"
      :class="{ active: isAllView }"
      @click="$emit('select-all-instances')"
    >
      <div class="all-instance-top">
        <div class="instance-name">全部实例</div>
        <div class="all-instance-actions">
          <!-- 刷新实例在线状态 -->
          <el-icon
            class="refresh-instance-status"
            :class="{ 'is-loading': refreshing }"
            @click.stop="handleRefreshInstancesStatus"
            title="刷新实例在线状态"
          >
            <RefreshRight />
          </el-icon>
          <!-- 设为默认视图星标 -->
          <el-icon
            class="star"
            :class="{ active: defaultView === '__all__' }"
            @click.stop="$emit('set-all-default')"
            title="设为默认视图"
          >
            <StarFilled />
          </el-icon>

        </div>
      </div>
      <div v-if="cardMode !== 'minimal'" class="instance-sub">显示所有实例</div>
      <div v-if="cardMode === 'detail'" class="instance-sub">{{ serverAddress }}</div>
    </div>

    <InstanceCard
      v-for="inst in instances"
      :key="inst.id"
      :instance="inst"
      :card-mode="cardMode"
      :active="inst.id === currentId"
      @select="$emit('select-instance', $event)"
      @edit="$emit('edit-instance', $event)"
    />
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { StarFilled, RefreshRight } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';
import InstanceCard from './InstanceCard.vue';

defineProps({
  instances: Array,
  currentId: String,
  isAllView: Boolean,
  defaultView: String,
  cardMode: String,
  serverAddress: String,
});

defineEmits(['select-instance', 'select-all-instances', 'set-all-default', 'edit-instance']);

const instancesStore = useInstancesStore();
const refreshing = ref(false);

async function handleRefreshInstancesStatus() {
  refreshing.value = true;
  try {
    const result = await instancesStore.refreshInstancesStatus();
    // 失败时拦截器已提示具体错误，这里只避免误报「状态已更新」
    if (result?.ok !== false) ElMessage.success('实例状态已更新');
  } catch (e) {
    // 错误已由拦截器处理
  } finally {
    refreshing.value = false;
  }
}
</script>

<style scoped>
.instance-item {
  padding: 8px;
  border-radius: 4px;
  cursor: pointer;
  margin-bottom: 4px;
  border: 1px solid transparent;
  transition: all 0.2s;
}
.instance-item:hover {
  background: #f5f7fa;
}
.instance-item.active {
  background: #f0f9ff;
  border-color: #0ea5e9;
}
.all-instance-item {
  border-style: dashed;
  border-color: #cbd5e1;
}
.all-instance-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.instance-name {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.instance-sub {
  font-size: 12px;
  color: #64748b;
  margin-top: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.all-instance-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.star {
  color: #c0c4cc;
  font-size: 14px;
  flex-shrink: 0;
  cursor: pointer;
}
.star.active {
  color: #fbbf24;
}
.refresh-instance-status {
  font-size: 14px;
  color: #94a3b8;
  cursor: pointer;
  flex-shrink: 0;
}
.refresh-instance-status:hover {
  color: #409eff;
}
.refresh-instance-status.is-loading {
  animation: rotating 1s linear infinite;
}
@keyframes rotating {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>