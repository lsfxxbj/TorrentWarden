<template>
  <NameManagerDialog
    :visible="visible"
    :config="config"
    @update:visible="v => $emit('update:visible', v)"
  />
</template>

<script setup>
import NameManagerDialog from './NameManagerDialog.vue';
import { getTags, createTag, renameTag, deleteTag } from '../../api/torrents';

defineProps({ visible: Boolean });
defineEmits(['update:visible']);

const config = {
  title: '标签管理',
  nameKind: '标签',
  columnLabel: '标签名',
  placeholder: '新标签名',
  load: (instanceId) => getTags(instanceId),
  create: (instanceId, name) => createTag(instanceId, { name }),
  rename: (instanceId, oldName, newName) => renameTag(instanceId, oldName, newName),
  remove: (instanceId, name) => deleteTag(instanceId, name),
  normalize: (data) => {
    if (Array.isArray(data)) return data.map(name => ({ name }));
    if (data && typeof data === 'object') return Object.keys(data).map(name => ({ name }));
    return [];
  },
};
</script>
