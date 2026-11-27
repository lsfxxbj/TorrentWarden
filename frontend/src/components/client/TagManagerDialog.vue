<template>
  <el-dialog
    :model-value="visible"
    title="标签管理"
    width="500px"
    @update:model-value="v => $emit('update:visible', v)"
  >
    <div class="tag-toolbar">
      <el-input v-model="newTagName" placeholder="新标签名" size="small" style="width: 180px" />
      <el-button size="small" type="primary" @click="handleCreate">添加</el-button>
    </div>

    <el-table :data="tags" size="small" border v-loading="loading">
      <el-table-column prop="name" label="标签名" min-width="150">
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
import { getTags, createTag, renameTag, deleteTag } from '../../api/torrents';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const instancesStore = useInstancesStore();

const tags = ref([]);
const loading = ref(false);
const newTagName = ref('');
const editingName = ref('');
const editName = ref('');

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      loadTags();
    }
  }
);

async function loadTags() {
  if (!instancesStore.currentId || instancesStore.currentId === '__all__') {
    ElMessage.warning('请选择单个实例');
    emit('update:visible', false);
    return;
  }
  loading.value = true;
  try {
    const data = await getTags(instancesStore.currentId);
    if (Array.isArray(data)) {
      tags.value = data.map(name => ({ name }));
    } else if (data && typeof data === 'object') {
      tags.value = Object.keys(data).map(name => ({ name }));
    } else {
      tags.value = [];
    }
  } catch (e) {
    tags.value = [];
  } finally {
    loading.value = false;
  }
}

async function handleCreate() {
  if (!newTagName.value.trim()) return ElMessage.warning('请输入标签名');
  try {
    await createTag(instancesStore.currentId, { name: newTagName.value.trim() });
    newTagName.value = '';
    await loadTags();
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
  if (!editName.value.trim()) return ElMessage.warning('请输入新标签名');
  try {
    await renameTag(instancesStore.currentId, row.name, editName.value.trim());
    editingName.value = '';
    await loadTags();
    ElMessage.success('重命名成功');
  } catch (e) {
    // 错误已由拦截器处理
  }
}

async function handleDelete(row) {
  try {
    await ElMessageBox.confirm(`确定删除标签「${row.name}」吗？`, '提示', { type: 'warning' });
    await deleteTag(instancesStore.currentId, row.name);
    await loadTags();
    ElMessage.success('删除成功');
  } catch (e) {
    // 用户取消或错误已由拦截器处理
  }
}
</script>

<style scoped>
.tag-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
</style>