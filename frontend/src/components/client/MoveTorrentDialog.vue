<template>
  <el-dialog
    :model-value="visible"
    title="更换保存目录"
    width="520px"
    @update:model-value="v => $emit('update:visible', v)"
  >
    <el-form label-width="100px">
      <el-form-item label="目标实例">
        <el-select v-model="targetInstanceId" placeholder="选择实例" style="width: 100%">
          <el-option
            v-for="inst in instancesStore.instances"
            :key="inst.id"
            :label="inst.name"
            :value="inst.id"
            :disabled="inst.enabled === false"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="作用范围">
        <el-radio-group v-model="scope">
          <el-radio label="selected">选中种子</el-radio>
          <el-radio label="filtered">当前筛选结果</el-radio>
          <el-radio label="all">全部种子</el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item label="新保存路径">
        <el-input v-model="savePath" placeholder="例如：/downloads/movies" />
      </el-form-item>

      <el-alert
        v-if="selectedCount > 0"
        :title="`将影响 ${selectedCount} 个种子`"
        type="info"
        show-icon
        :closable="false"
        style="margin-bottom: 12px;"
      />
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">移动</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';
import { moveTorrents } from '../../api/torrents';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();

const targetInstanceId = ref('');
const scope = ref('selected');
const savePath = ref('');
const submitting = ref(false);

const selectedCount = computed(() => {
  if (scope.value === 'selected') return torrentsStore.selectedKeys.length;
  if (scope.value === 'filtered') return torrentsStore.filteredList.length;
  if (scope.value === 'all') return torrentsStore.list.length;
  return 0;
});

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      targetInstanceId.value = instancesStore.currentId !== '__all__'
        ? instancesStore.currentId
        : (instancesStore.instances[0]?.id || '');
      scope.value = 'selected';
      savePath.value = '';
    }
  }
);

async function submit() {
  if (!targetInstanceId.value) return ElMessage.warning('请选择目标实例');
  if (!savePath.value.trim()) return ElMessage.warning('请输入新的保存路径');
  if (selectedCount.value === 0) return ElMessage.warning('没有可移动的种子');

  let hashes = [];
  if (scope.value === 'selected') {
    hashes = torrentsStore.selectedHashes;
  } else if (scope.value === 'filtered') {
    hashes = torrentsStore.filteredList.map(t => t.hash);
  } else {
    hashes = torrentsStore.list.map(t => t.hash);
  }

  submitting.value = true;
  try {
    await moveTorrents(targetInstanceId.value, { hashes, savePath: savePath.value.trim() });
    ElMessage.success('移动成功');
    emit('update:visible', false);
    await torrentsStore.fetchTorrents(instancesStore.currentId, true, true);
  } catch (e) {
    // 错误已由拦截器处理
  } finally {
    submitting.value = false;
  }
}
</script>