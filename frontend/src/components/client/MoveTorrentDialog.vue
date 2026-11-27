<template>
  <el-dialog
    :model-value="visible"
    title="更换保存目录"
    width="520px"
    @update:model-value="v => $emit('update:visible', v)"
  >
    <el-form label-width="100px">
      <el-form-item v-if="!isAllView" label="目标实例">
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
      <el-alert
        v-else
        title="聚合视图：将按种子所属实例分组执行"
        type="info"
        show-icon
        :closable="false"
        style="margin-bottom: 12px;"
      />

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
        v-if="affectedCount > 0"
        :title="`将影响 ${affectedCount} 个种子`"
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
import { ref } from 'vue';
import { moveTorrents } from '../../api/torrents';
import { useScopedTorrentAction } from '../../composables/useScopedTorrentAction';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const savePath = ref('');

const {
  instancesStore,
  targetInstanceId,
  scope,
  submitting,
  isAllView,
  affectedCount,
  execute,
} = useScopedTorrentAction({
  isVisible: () => props.visible,
  reset: () => {
    savePath.value = '';
  },
});

function submit() {
  return execute({
    validate: () => {
      if (!isAllView.value && !targetInstanceId.value) return '请选择目标实例';
      if (!savePath.value.trim()) return '请输入新的保存路径';
      return null;
    },
    call: (instanceId, hashes) => moveTorrents(instanceId, {
      hashes,
      savePath: savePath.value.trim(),
    }),
    successText: '移动成功',
    emptyText: '没有可移动的种子',
    onSuccess: () => emit('update:visible', false),
  });
}
</script>
