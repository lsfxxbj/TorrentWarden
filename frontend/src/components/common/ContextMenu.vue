<template>
  <Teleport to="body">
    <div
      v-if="visible"
      v-click-outside="handleClickOutside"
      class="context-menu"
      :style="{ left: x + 'px', top: y + 'px' }"
      @click.stop
    >
      <template v-for="(item, index) in items" :key="index">
        <div v-if="item.divider" class="menu-divider"></div>
        <div
          v-else
          class="menu-item"
          :class="{ danger: item.danger }"
          @click="$emit('select', item.action || item.label)"
        >
          {{ item.label }}
        </div>
      </template>
      <slot name="extra"></slot>
    </div>
  </Teleport>
</template>

<script setup>
defineProps({
  visible: Boolean,
  x: Number,
  y: Number,
  items: { type: Array, default: () => [] },
});

const emit = defineEmits(['select', 'update:visible']);

function handleClickOutside() {
  emit('update:visible', false);
}
</script>

<style scoped>
.context-menu {
  position: fixed;
  z-index: 9999;
  min-width: 120px;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.15);
  padding: 6px 0;
  font-size: 14px;
}
.menu-item {
  padding: 8px 16px;
  cursor: pointer;
  color: #333;
}
.menu-item:hover {
  background: #f5f7fa;
}
.menu-item.danger {
  color: #f56c6c;
}
.menu-divider {
  height: 1px;
  background: #ebeef5;
  margin: 4px 0;
}
</style>