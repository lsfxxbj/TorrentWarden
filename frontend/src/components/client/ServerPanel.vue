<template>
  <div>
    <FilterItem
      :icon="allIcon"
      label="全部"
      :stats-text="statsMap['all:null']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('all', null)"
    />
    <FilterItem
      v-for="tracker in uniqueTrackers"
      :key="tracker"
      :icon="globeIcon"
      :label="tracker"
      :stats-text="statsMap[`server:${tracker}`]?.text || '暂无数据'"
      @click="torrentsStore.setFilter('server', tracker)"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useTorrentsStore } from '../../stores/torrents';
import FilterItem from './FilterItem.vue';
import allIcon from '../../assets/icons/all.svg';
import globeIcon from '../../assets/icons/globe.svg';

defineProps({
  statsMap: Object,
});

const torrentsStore = useTorrentsStore();

const uniqueTrackers = computed(() => {
  const hosts = new Set();
  torrentsStore.list.forEach(t => {
    if (t.tracker) {
      try {
        hosts.add(new URL(t.tracker).hostname);
      } catch {
        hosts.add(t.tracker);
      }
    }
  });
  return [...hosts].sort();
});
</script>