<template>
  <el-dialog
    :model-value="visible"
    title="分类管理"
    width="500px"
    @update:model-value="v => $emit('update:visible', v)"
  >
    <div class="category-toolbar">
      <el-input v-model="newCategoryName" placeholder="新分类名" size="small" style="width: 180px" />
      <el-button size="small" type="primary" @click="handleCreate">添加</el-button>
    </div>

    <el-table :data="categories" size="small" border v-loading="loading">
      <el-table-column prop="name" label="分类名" min-width="150">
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
import { getCategories, createCategory, renameCategory, deleteCategory } from '../../api/torrents';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const instancesStore = useInstancesStore();

const categories = ref([]);
const loading = ref(false);
const newCategoryName = ref('');
const editingName = ref('');
const editName = ref('');

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      loadCategories();
    }
  }
);

async function loadCategories() {
  if (!instancesStore.currentId || instancesStore.currentId === '__all__') {
    ElMessage.warning('请选择单个实例');
    emit('update:visible', false);
    return;
  }
  loading.value = true;
  try {
    const data = await getCategories(instancesStore.currentId);
    // qBittorrent 返回对象，转换为数组
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      categories.value = Object.keys(data).map(name => ({ name, ...data[name] }));
    } else {
      categories.value = data || [];
    }
  } catch (e) {
    categories.value = [];
  } finally {
    loading.value = false;
  }
}

async function handleCreate() {
  if (!newCategoryName.value.trim()) return ElMessage.warning('请输入分类名');
  try {
    await createCategory(instancesStore.currentId, { name: newCategoryName.value.trim() });
    newCategoryName.value = '';
    await loadCategories();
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
  if (!editName.value.trim()) return ElMessage.warning('请输入新分类名');
  try {
    await renameCategory(instancesStore.currentId, row.name, editName.value.trim());
    editingName.value = '';
    await loadCategories();
    ElMessage.success('重命名成功');
  } catch (e) {
    // 错误已由拦截器处理
  }
}

async function handleDelete(row) {
  try {
    await ElMessageBox.confirm(`确定删除分类「${row.name}」吗？`, '提示', { type: 'warning' });
    await deleteCategory(instancesStore.currentId, row.name);
    await loadCategories();
    ElMessage.success('删除成功');
  } catch (e) {
    // 用户取消或错误已由拦截器处理
  }
}
</script>

<style scoped>
.category-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
</style>