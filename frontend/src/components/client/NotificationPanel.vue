<template>
  <div>
    <FilterItem
      :icon="allIcon"
      label="全部"
      :stats-text="statsMap['all:null']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('all', null)"
    />
    <FilterItem
      v-for="rule in ERROR_RULES"
      :key="rule.category"
      :icon="warningFilterIcon"
      :label="rule.category"
      :stats-text="statsMap[`notification:${rule.category}`]?.text || '暂无数据'"
      @click="torrentsStore.setFilter('notification', rule.category)"
    />
  </div>
</template>

<script setup>
import { useTorrentsStore } from '../../stores/torrents';
import { ERROR_RULES } from '../../utils/torrent-helpers';  // 新增独立导入
import FilterItem from './FilterItem.vue';
import allIcon from '../../assets/icons/all.svg';
import warningFilterIcon from '../../assets/icons/warning-filter.svg';

defineProps({
  statsMap: Object,
});

const torrentsStore = useTorrentsStore();
</script>