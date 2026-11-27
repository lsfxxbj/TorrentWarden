<template>
  <div class="file-list">
    <div class="file-list-toolbar">
      <span v-if="pendingChanges.length > 0" class="pending-hint">
        有 {{ pendingChanges.length }} 个文件待应用更改
      </span>
      <el-button
        type="primary"
        size="small"
        :disabled="pendingChanges.length === 0 || submitting"
        :loading="submitting"
        @click="applyChanges"
      >
        应用更改
      </el-button>
    </div>
    <el-table :data="files" size="small" border v-loading="loading">
      <el-table-column label="下载" width="60">
        <template #default="{ row, $index }">
          <el-checkbox v-model="row.wanted" @change="toggleWanted($index, row.wanted)" />
        </template>
      </el-table-column>
      <el-table-column prop="name" label="名称" min-width="200" show-overflow-tooltip />
      <el-table-column prop="size" label="总大小" width="90" :formatter="fmtSize" />
      <el-table-column label="进度" width="80">
        <template #default="{ row }">{{ Math.round(row.progress * 100) }}%</template>
      </el-table-column>
      <el-table-column label="优先级" width="110">
        <template #default="{ row, $index }">
          <el-select v-model="row.priority" size="small" @change="changePriority($index, row.priority)">
            <el-option label="跳过" value="skip" />
            <el-option label="低" value="low" />
            <el-option label="普通" value="normal" />
            <el-option label="高" value="high" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="剩余" width="90">
        <template #default="{ row }">
          {{ formatSize(Math.max(0, (row.size || 0) - (row.downloaded || 0))) }}
        </template>
      </el-table-column>
      <el-table-column prop="availability" label="可用性" width="80" />
    </el-table>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { getTorrentFiles, setFilesOptions } from '../../api/torrents';
import { formatSize } from '../../utils/format';
import { ElMessage } from 'element-plus';
import { useAsyncLoad } from '../../composables/useAsyncLoad';

const props = defineProps({
  instanceId: String,
  hash: String,
});

const params = computed(() => [props.instanceId, props.hash]);

const { data: files, loading, reload } = useAsyncLoad(getTorrentFiles, params);

const pendingChanges = ref([]); // [{ index, priority?, wanted? }]
const submitting = ref(false);

function fmtSize(row, col, cellValue) {
  return formatSize(cellValue);
}

// 更新 pendingChanges 中指定 index 的更改
function updatePendingChange(index, change) {
  const existing = pendingChanges.value.find(c => c.index === index);
  if (existing) {
    Object.assign(existing, change);
  } else {
    pendingChanges.value.push({ index, ...change });
  }
}

function toggleWanted(index, wanted) {
  // 只记录变更，不立即提交
  updatePendingChange(index, { wanted });
}

function changePriority(index, priority) {
  // 只记录变更，不立即提交
  updatePendingChange(index, { priority });
}

async function applyChanges() {
  if (pendingChanges.value.length === 0) return;
  submitting.value = true;
  try {
    await setFilesOptions(props.instanceId, props.hash, {
      fileChanges: pendingChanges.value,
    });
    ElMessage.success('文件选项已应用');
    pendingChanges.value = [];
    await reload();
  } catch (e) {
    // 错误提示已由全局拦截器处理，这里仅恢复状态
    await reload();
    pendingChanges.value = [];
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.file-list-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 8px;
}
.pending-hint {
  font-size: 13px;
  color: #e6a23c;
}
</style>