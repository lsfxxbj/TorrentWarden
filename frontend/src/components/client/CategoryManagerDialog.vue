<template>
  <NameManagerDialog
    :visible="visible"
    :config="config"
    @update:visible="v => $emit('update:visible', v)"
  />
</template>

<script setup>
import NameManagerDialog from './NameManagerDialog.vue';
import { getCategories, createCategory, renameCategory, deleteCategory } from '../../api/torrents';
import { supportsCategories } from '../../constants/client';

defineProps({ visible: Boolean });
defineEmits(['update:visible']);

const config = {
  title: '分类管理',
  nameKind: '分类',
  columnLabel: '分类名',
  placeholder: '新分类名',
  supported: (instance) => supportsCategories(instance?.type),
  unsupportedMessage: 'Transmission 不支持分类管理',
  load: (instanceId) => getCategories(instanceId),
  create: (instanceId, name) => createCategory(instanceId, { name }),
  rename: (instanceId, oldName, newName) => renameCategory(instanceId, oldName, newName),
  remove: (instanceId, name) => deleteCategory(instanceId, name),
  // qBittorrent 返回对象，转换为数组
  normalize: (data) => {
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      return Object.keys(data).map(name => ({ name, ...data[name] }));
    }
    return data || [];
  },
};
</script>
