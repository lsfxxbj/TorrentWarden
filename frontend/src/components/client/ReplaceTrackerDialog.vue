<template>
  <el-dialog
    :model-value="visible"
    title="替换 Tracker 地址"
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

      <el-form-item label="旧 Tracker">
        <el-input v-model="oldTracker" placeholder="可选，留空则保留原 tracker 并追加新地址" />
      </el-form-item>

      <el-form-item label="新 Tracker">
        <el-input v-model="newTracker" placeholder="例如：https://tracker.example.com/announce" />
      </el-form-item>

      <el-alert
        v-if="affectedCount > 0"
        :title="`将影响 ${affectedCount} 个种子`"
        type="info"
        show-icon
        :closable="false"
      />
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:visible', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">替换</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref } from 'vue';
import { replaceTrackers } from '../../api/torrents';
import { useScopedTorrentAction } from '../../composables/useScopedTorrentAction';

const props = defineProps({ visible: Boolean });
const emit = defineEmits(['update:visible']);

const oldTracker = ref('');
const newTracker = ref('');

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
    oldTracker.value = '';
    newTracker.value = '';
  },
});

function submit() {
  return execute({
    validate: () => {
      if (!isAllView.value && !targetInstanceId.value) return '请选择目标实例';
      if (!newTracker.value.trim()) return '请输入新的 Tracker 地址';
      return null;
    },
    call: (instanceId, hashes) => replaceTrackers(instanceId, {
      hashes,
      oldTracker: oldTracker.value.trim(),
      newTracker: newTracker.value.trim(),
    }),
    successText: '替换成功',
    emptyText: '没有可修改的种子',
    onSuccess: () => emit('update:visible', false),
  });
}
</script>
