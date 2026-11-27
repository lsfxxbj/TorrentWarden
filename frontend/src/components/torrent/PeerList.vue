<template>
  <div class="peer-list">
    <el-table :data="peers" size="small" border v-loading="loading">
      <el-table-column prop="country" label="国家/地区" width="100" />
      <el-table-column prop="ip" label="IP" width="130" />
      <el-table-column prop="port" label="端口" width="70" />
      <el-table-column prop="isEncrypted" label="连接" width="70">
        <template #default="{ row }">{{ row.isEncrypted ? '加密' : '普通' }}</template>
      </el-table-column>
      <el-table-column prop="isIncoming" label="标识" width="70">
        <template #default="{ row }">{{ row.isIncoming ? '传入' : '传出' }}</template>
      </el-table-column>
      <el-table-column prop="client" label="客户端" min-width="120" show-overflow-tooltip />
      <el-table-column prop="progress" label="进度" width="80">
        <template #default="{ row }">{{ Math.round(row.progress * 100) }}%</template>
      </el-table-column>
      <el-table-column prop="downloadSpeed" label="下载速度" width="100" :formatter="fmtSpeed" />
      <el-table-column prop="uploadSpeed" label="上传速度" width="100" :formatter="fmtSpeed" />
      <el-table-column prop="downloaded" label="已下载" width="100" :formatter="fmtSize" />
      <el-table-column prop="uploaded" label="已上传" width="100" :formatter="fmtSize" />
      <el-table-column prop="files" label="文件关联" min-width="100">
        <template #default="{ row }">{{ formatFiles(row.files) }}</template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue';
import { getTorrentPeers } from '../../api/torrents';
import { formatSpeed, formatSize } from '../../utils/format';

const props = defineProps({
  instanceId: String,
  hash: String,
});

const peers = ref([]);
const loading = ref(false);

function fmtSize(row, col, cellValue) {
  return formatSize(cellValue);
}
function fmtSpeed(row, col, cellValue) {
  return formatSpeed(cellValue);
}
function formatFiles(files) {
  if (!files || !Array.isArray(files) || files.length === 0) return '-';
  return files.map(f => f.name || f).join(', ');
}

let requestSeq = 0;

async function loadPeers() {
  if (!props.instanceId || !props.hash) return;
  const seq = ++requestSeq;
  loading.value = true;
  try {
    const data = await getTorrentPeers(props.instanceId, props.hash);
    if (seq !== requestSeq) return; // 切换种子后旧请求不得覆盖新数据
    peers.value = data;
  } catch (e) {
    if (seq === requestSeq) peers.value = [];
  } finally {
    if (seq === requestSeq) loading.value = false;
  }
}

watch(
  () => [props.instanceId, props.hash],
  () => { requestSeq++; loadPeers(); }
);

onMounted(loadPeers);
</script>