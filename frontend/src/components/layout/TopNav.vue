<template>
  <el-menu
    mode="horizontal"
    :default-active="active"
    @select="handleSelect"
    class="top-nav"
  >
    <el-menu-item index="home">首页</el-menu-item>
    <el-menu-item index="navigation">导航</el-menu-item>
    <el-menu-item index="dashboard">仪表盘</el-menu-item>
    <el-menu-item index="client">客户端</el-menu-item>
    <el-menu-item index="cross-seed">辅种</el-menu-item>
    <el-menu-item index="logs">日志</el-menu-item>
  </el-menu>
</template>

<script setup>
defineProps({
  active: {
    type: String,
    default: 'client',
  },
});

const emit = defineEmits(['select']);

function handleSelect(index) {
  emit('select', index);
}
</script>

<style scoped>
.top-nav {
  flex-shrink: 0;
}
</style>