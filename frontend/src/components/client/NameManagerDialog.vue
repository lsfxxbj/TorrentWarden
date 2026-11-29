<template>
  <el-dialog
    :model-value="visible"
    :title="config.title"
    width="500px"
    @update:model-value="v => $emit('update:visible', v)"
  >
    <div class="manager-toolbar">
      <el-input
        v-model="newName"
        :placeholder="config.placeholder"
        size="small"
        style="width: 180px"
      />
      <el-button size="small" type="primary" @click="handleCreate">添加</el-button>
    </div>

    <el-table :data="items" size="small" border v-loading="loading">
      <el-table-column prop="name" :label="config.columnLabel" min-width="150">
        <template #default="{ row }">
          <el-input v-if="editingName === row.name" v-model="editName" size="small" />
          <span v-else>{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160">
        <template #default="{ row }">
          <template v-if="editingName === row.name">
            <el-button size="small" type="primary" @click="handleSaveRename(row)">保存</el-button>
            <el-button size="small" @click="editingName = ''">取消</el-button>
          </template>
          <template v-else>
            <el-button size="small" @click="startRename(row)">重命名</el-button>
            <el-button size="small" type="danger" @click="handleDelete(row)">删除</el-button>
          </template>
        </template>
      </el-table-column>
    </el-table>
  </el-dialog>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';

// config: { title, nameKind, columnLabel, placeholder,
//           load(instanceId), create(instanceId, name),
//           rename(instanceId, oldName, newName), remove(instanceId, name),
//           normalize(data)?, supported(instance)?, unsupportedMessage? }
const props = defineProps({
  visible: Boolean,
  config: { type: Object, required: true },
});
const emit = defineEmits(['update:visible']);

const instancesStore = useInstancesStore();
const items = ref([]);
const loading = ref(false);
const newName = ref('');
const editingName = ref('');
const editName = ref('');

watch(() => props.visible, (open) => { if (open) loadItems(); });

async function loadItems() {
  const instanceId = instancesStore.currentId;
  if (!instanceId || instanceId === '__all__') {
    ElMessage.warning('请选择单个实例');
    emit('update:visible', false);
    return;
  }
  // 能力防御：即使按钮被绕过（如直接触发事件），也不调用客户端不支持的接口。
  if (props.config.supported && !props.config.supported(instancesStore.currentInstance)) {
    ElMessage.warning(props.config.unsupportedMessage || '当前客户端不支持此功能');
    emit('update:visible', false);
    return;
  }
  loading.value = true;
  try {
    const data = await props.config.load(instanceId);
    items.value = props.config.normalize ? props.config.normalize(data) : (data || []);
  } catch (e) {
    items.value = [];
  } finally {
    loading.value = false;
  }
}

async function handleCreate() {
  const name = newName.value.trim();
  if (!name) return ElMessage.warning(`请输入${props.config.nameKind}名`);
  try {
    await props.config.create(instancesStore.currentId, name);
    newName.value = '';
    await loadItems();
    ElMessage.success('创建成功');
  } catch (e) {
    // 错误已由拦截器处理
  }
}

function startRename(row) {
  editingName.value = row.name;
  editName.value = row.name;
}

async function handleSaveRename(row) {
  const name = editName.value.trim();
  if (!name) return ElMessage.warning(`请输入新${props.config.nameKind}名`);
  try {
    await props.config.rename(instancesStore.currentId, row.name, name);
    editingName.value = '';
    await loadItems();
    ElMessage.success('重命名成功');
  } catch (e) {
    // 错误已由拦截器处理
  }
}

async function handleDelete(row) {
  try {
    await ElMessageBox.confirm(
      `确定删除${props.config.nameKind}「${row.name}」吗？`,
      '提示',
      { type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消' }
    );
    await props.config.remove(instancesStore.currentId, row.name);
    await loadItems();
    ElMessage.success('删除成功');
  } catch (e) {
    // 用户取消或错误已由拦截器处理
  }
}
</script>

<style scoped>
.manager-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
</style>
