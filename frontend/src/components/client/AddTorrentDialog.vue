<template>
  <el-dialog
    :model-value="visible"
    title="添加种子"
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

      <el-form-item label="添加方式">
        <el-radio-group v-model="addType">
          <el-radio label="url">链接 / 磁力</el-radio>
          <el-radio label="file">种子文件</el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item v-if="addType === 'url'" label="链接">
        <el-input
          v-model="urls"
          type="textarea"
          :rows="4"
          placeholder="每行一个磁力链接或 HTTP 种子地址"
        />
      </el-form-item>

      <el-form-item v-else label="种子文件">
        <input type="file" accept=".torrent" @change="file = $event.target.files[0]" />
      </el-form-item>

      <el-form-item label="保存路径">
        <el-input v-model="savePath" placeholder="可选，留空使用客户端默认保存路径" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">添加</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const targetInstanceId = ref('');
const addType = ref('url');
const urls = ref('');
const file = ref(null);
const savePath = ref('');
const submitting = ref(false);

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      targetInstanceId.value = instancesStore.currentId !== '__all__' ? instancesStore.currentId : (instancesStore.instances[0]?.id || '');
      urls.value = '';
      file.value = null;
      savePath.value = '';
      addType.value = 'url';
    }
  }
);

async function submit() {
  if (!targetInstanceId.value) return ElMessage.warning('请选择目标实例');
  if (addType.value === 'url' && !urls.value.trim()) return ElMessage.warning('请输入链接');
  if (addType.value === 'file' && !file.value) return ElMessage.warning('请选择种子文件');

  const formData = new FormData();
  if (addType.value === 'url') {
    formData.append('urls', urls.value);
  } else {
    formData.append('file', file.value);
  }
  if (savePath.value) formData.append('savePath', savePath.value);

  submitting.value = true;
  try {
    await torrentsStore.addTorrentToInstance(targetInstanceId.value, formData);
    ElMessage.success('添加成功');
    emit('update:visible', false);
  } catch (e) {
    // 错误提示已在拦截器处理
  } finally {
    submitting.value = false;
  }
}
</script>