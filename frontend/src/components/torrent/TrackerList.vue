<template>
  <div class="tracker-list">
    <el-table :data="trackers" size="small" border v-loading="loading">
      <el-table-column prop="tier" label="层级" width="60" />
      <el-table-column prop="url" label="URL" min-width="200" show-overflow-tooltip />
      <el-table-column prop="status" label="状态" width="100" />
      <el-table-column prop="seeds" label="做种数" width="80" />
      <el-table-column prop="peers" label="下载者" width="80" />
      <el-table-column prop="downloaded" label="已完成" width="80" />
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

let requestSeq = 0;

async function loadTrackers() {
  if (!props.instanceId || !props.hash) return;
  const seq = ++requestSeq;
  loading.value = true;
  try {
    const data = await getTorrentTrackers(props.instanceId, props.hash);
    if (seq !== requestSeq) return;
    trackers.value = data;
  } catch (e) {
    if (seq === requestSeq) trackers.value = [];
  } finally {
    if (seq === requestSeq) loading.value = false;
  }
}

watch(
  () => [props.instanceId, props.hash],
  () => { requestSeq++; loadTrackers(); }
);

onMounted(loadTrackers);
</script>