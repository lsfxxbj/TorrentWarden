<template>
  <div>
    <FilterItem
      :icon="allIcon"
      label="全部状态"
      :stats-text="statsMap['all:null']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('all', null)"
    />
    <FilterItem
      :icon="activeIcon"
      label="活跃"
      :stats-text="statsMap['status:active']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'active')"
    />
    <FilterItem
      :icon="downloadingIcon"
      label="下载中"
      :stats-text="statsMap['status:downloading']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'downloading')"
    />
    <FilterItem
      :icon="seedingIcon"
      label="做种中"
      :stats-text="statsMap['status:seeding']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'seeding')"
    />
    <FilterItem
      :icon="stoppedIcon"
      label="已停止"
      :stats-text="statsMap['status:stopped']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'stopped')"
    />
    <FilterItem
      :icon="checkingIcon"
      label="校验中"
      :stats-text="statsMap['status:checking']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'checking')"
    />
    <FilterItem
      :icon="errorIcon"
      label="错误"
      :stats-text="statsMap['status:error']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'error')"
    />
    <FilterItem
      :icon="warningFilterIcon"
      label="警告"
      :stats-text="statsMap['status:warning']?.text || '暂无数据'"
      @click="torrentsStore.setFilter('status', 'warning')"
    />
  </div>
</template>

<script setup>
import { useTorrentsStore } from '../../stores/torrents';
import FilterItem from './FilterItem.vue';

const torrentsStore = useTorrentsStore();

defineProps({
  statsMap: Object,
});

// 导入图标
import allIcon from '../../assets/icons/all.svg';
import activeIcon from '../../assets/icons/active.svg';
import downloadingIcon from '../../assets/icons/downloading.svg';
import seedingIcon from '../../assets/icons/seeding.svg';
import stoppedIcon from '../../assets/icons/stopped.svg';
import checkingIcon from '../../assets/icons/checking.svg';
import errorIcon from '../../assets/icons/error.svg';
import warningFilterIcon from '../../assets/icons/warning-filter.svg';
</script>