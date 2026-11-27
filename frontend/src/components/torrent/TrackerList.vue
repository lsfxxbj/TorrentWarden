<template>
  <div class="tracker-list">
    <el-table :data="trackers" size="small" border v-loading="loading">
      <el-table-column prop="tier" label="层级" width="60" />
      <el-table-column prop="url" label="URL" min-width="200" show-overflow-tooltip />
      <el-table-column prop="status" label="状态" width="100" />
      <el-table-column prop="seeds" label="用户" width="80" />
      <el-table-column prop="peers" label="种子" width="80" />
      <el-table-column prop="downloaded" label="下载" width="80" />
      <el-table-column prop="message" label="消息" min-width="150" show-overflow-tooltip />
    </el-table>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue';
import { getTorrentTrackers } from '../../api/torrents';

const props = defineProps({
  instanceId: String,
  hash: String,
});

const trackers = ref([]);
const loading = ref(false);

async function loadTrackers() {
  if (!props.instanceId || !props.hash) return;
  loading.value = true;
  try {
    trackers.value = await getTorrentTrackers(props.instanceId, props.hash);
  } catch (e) {
    trackers.value = [];
    // 错误提示已由全局拦截器处理，这里仅清空数据
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.instanceId, props.hash],
  () => loadTrackers()
);

onMounted(loadTrackers);
</script>