<template>
  <div class="filter-item" @click="$emit('click')">
    <img v-if="icon" :src="icon" alt="" class="filter-item-icon" />
    <span class="filter-name" :title="label">{{ label }}</span>
    <span class="filter-stats">{{ statsText }}</span>
  </div>
</template>

<script setup>
defineProps({
  icon: String,
  label: String,
  statsText: String,
});
defineEmits(['click']);
</script>

<style scoped>
.filter-item {
  padding: 6px 8px;
  cursor: pointer;
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter-item:hover {
  background: #f5f7fa;
}
.filter-item-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}
.filter-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.filter-stats {
  margin-left: auto;
  flex-shrink: 0;
  color: #94a3b8;
  font-size: 12px;
  white-space: nowrap;
  font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
}
</style>