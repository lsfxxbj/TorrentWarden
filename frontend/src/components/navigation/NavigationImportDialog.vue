<template>
  <el-dialog
    :model-value="visible"
    title="导入配置"
    width="620px"
    @update:model-value="$emit('update:visible', $event)"
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="合并规则：名称、昵称、域名、Tracker 任意一项匹配即视为同一站点；名称与昵称覆盖，域名与 Tracker 去重合并，未匹配的站点新增。"
      class="import-tip"
    />

    <div class="file-row">
      <label class="file-label">
        选择 JSON 文件
        <input type="file" accept=".json,application/json" @change="handleFileChange" />
      </label>
      <span class="file-hint">也可直接粘贴 JSON 文本</span>
    </div>

    <el-input
      v-model="text"
      type="textarea"
      :rows="14"
      placeholder='支持纯数组配置，或含 config / data 的导出数据，例如：[{ "name": "示例", "domains": ["https://example.com"] }]'
    />

    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitImport">确定导入</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { importNavigationConfig } from '../../api/navigation';

const props = defineProps({
  visible: Boolean,
});

const emit = defineEmits(['update:visible', 'imported']);

const text = ref('');
const submitting = ref(false);

watch(() => props.visible, (open) => {
  if (open) text.value = '';
});

async function handleFileChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    text.value = await file.text();
  } catch (e) {
    ElMessage.error('读取文件失败');
  } finally {
    // 允许重复选择同一个文件
    event.target.value = '';
  }
}

async function submitImport() {
  const raw = text.value.trim();
  if (!raw) {
    ElMessage.warning('请粘贴 JSON 或选择文件');
    return;
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (e) {
    ElMessage.error(`JSON 解析失败：${e.message}`);
    return;
  }
  submitting.value = true;
  try {
    const result = await importNavigationConfig(payload);
    ElMessage.success(`导入完成：合并 ${result.matched ?? 0} 项，新增 ${result.added ?? 0} 项，共 ${result.total ?? 0} 项`);
    emit('update:visible', false);
    emit('imported');
  } catch (e) {
    // 错误已由拦截器处理
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.import-tip {
  margin-bottom: 12px;
}

.file-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}

.file-label {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border: 1px solid #dcdfe6;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  color: #409eff;
}

.file-label input {
  display: none;
}

.file-hint {
  font-size: 12px;
  color: #909399;
}
</style>
