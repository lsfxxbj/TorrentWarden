<template>
  <div>
    <FilterItem
      :icon="allIcon"
      label="全部"
      :stats-text="statsMap['all:null']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('all', null)"
    />
    <FilterItem
      v-for="cat in uniqueCategories"
      :key="cat"
      :icon="uncategorizedIcon"
      :label="cat"
      :stats-text="statsMap[`category:${cat}`]?.text || '暂无数据'"
      @click="torrentsStore.setFilter('category', cat)"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useTorrentsStore } from '../../stores/torrents';
import FilterItem from './FilterItem.vue';
import allIcon from '../../assets/icons/all.svg';
import uncategorizedIcon from '../../assets/icons/uncategorized.svg';

defineProps({
  statsMap: Object,
});

const torrentsStore = useTorrentsStore();

const uniqueCategories = computed(() => {
  return [...new Set(torrentsStore.list.map(t => t.category).filter(Boolean))];
});
</script>