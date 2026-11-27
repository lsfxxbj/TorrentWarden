<template>
  <div>
    <FilterItem
      :icon="allIcon"
      label="全部"
      :stats-text="statsMap['all:null']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('all', null)"
    />
    <FilterItem
      v-for="tag in uniqueTags"
      :key="tag"
      :icon="untaggedIcon"
      :label="tag"
      :stats-text="statsMap[`tag:${tag}`]?.text || '暂无数据'"
      @click="torrentsStore.setFilter('tag', tag)"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useTorrentsStore } from '../../stores/torrents';
import FilterItem from './FilterItem.vue';
import allIcon from '../../assets/icons/all.svg';
import untaggedIcon from '../../assets/icons/untagged.svg';

defineProps({
  statsMap: Object,
});

const torrentsStore = useTorrentsStore();

const uniqueTags = computed(() => {
  const tags = new Set();
  torrentsStore.list.forEach(t => {
    if (t.tags && t.tags.length) t.tags.forEach(tag => tags.add(tag));
  });
  return [...tags];
});
</script>