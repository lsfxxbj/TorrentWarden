<template>
  <div class="dashboard-page">
    <div class="dashboard-header">
      <h2 class="dashboard-title">仪表盘</h2>
      <div class="dashboard-info">
        <el-radio-group v-model="dataMode" size="small" @change="handleModeChange">
          <el-radio-button label="cache">缓存</el-radio-button>
          <el-radio-button label="live">实时</el-radio-button>
        </el-radio-group>
        <span class="last-update">最后更新：{{ lastUpdateText }}</span>
      </div>
    </div>

    <div class="dashboard-grid">
      <!-- 实例速度折线图 -->
      <div class="chart-card">
        <div class="chart-card-header">
          <span class="chart-title">实例速度趋势</span>
          <span class="chart-unit">单位：B/s</span>
        </div>
        <div ref="speedChartRef" class="chart-container"></div>
      </div>
      <br>
      <!-- Tracker 统计柱形图 -->
      <div class="chart-card">
        <div class="chart-card-header">
          <span class="chart-title">Tracker 服务器统计</span>
          <span class="chart-unit">种子数量 / 总体积</span>
        </div>
        <div ref="trackerChartRef" class="chart-container"></div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { ElMessage } from 'element-plus';
import { echarts } from '../utils/echarts';
import { useInstancesStore } from '../stores/instances';
import { useTorrentsStore } from '../stores/torrents';
import { getInstanceStats } from '../api/torrents';
import { formatSize, formatSpeed, formatDate } from '../utils/format';

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();

const speedChartRef = ref(null);
const trackerChartRef = ref(null);
let speedChart = null;
let trackerChart = null;
let refreshTimer = null;
// async onMounted 在 await 之后仍会继续执行，卸载标记防止重新注册监听/定时器
let disposed = false;

// 速度历史数据（用于折线图）
const MAX_HISTORY_POINTS = 30;
const speedHistory = [];
const lastUpdateText = ref('');
// cache: 走后端 10 秒聚合缓存；live: 逐实例直连客户端原生统计，不经过项目缓存
const dataMode = ref('cache');

// ==================== 图表初始化 ====================
function initCharts() {
  if (disposed) return;
  if (speedChartRef.value) {
    speedChart = echarts.init(speedChartRef.value);
  }
  if (trackerChartRef.value) {
    trackerChart = echarts.init(trackerChartRef.value);
  }
  window.addEventListener('resize', handleResize);
}

function handleResize() {
  speedChart?.resize();
  trackerChart?.resize();
}

// ==================== 数据获取 ====================
// 实时模式：逐实例直连 stats 接口，汇总成与 summary 相同的结构
async function fetchLiveSummary() {
  const enabled = instancesStore.instances.filter(i => i.enabled !== false);
  const results = await Promise.all(enabled.map(async inst => {
    try {
      const raw = await getInstanceStats(inst.id);
      // qB 返回 dl_info_speed 等原始字段，Transmission 返回语义字段
      return {
        id: inst.id,
        name: inst.name,
        downloadSpeed: raw.dl_info_speed ?? raw.downloadSpeed ?? 0,
        uploadSpeed: raw.up_info_speed ?? raw.uploadSpeed ?? 0,
        torrentCount: raw.nb_torrents ?? raw.torrentCount ?? 0,
        raw,
      };
    } catch (e) {
      console.warn(`获取实例 ${inst.name} 实时统计失败`, e);
      return null;
    }
  }));
  const instances = results.filter(Boolean);
  if (enabled.length > 0 && instances.length < enabled.length) {
    ElMessage.warning(`${enabled.length - instances.length} 个实例实时统计失败`);
  }
  return { instances, trackers: [], updateTime: Math.floor(Date.now() / 1000) };
}

async function refreshData() {
  try {
    // cache 模式使用聚合缓存；live 模式逐实例直连，不读任何项目缓存
    const summary = dataMode.value === 'live'
      ? await fetchLiveSummary()
      : ((await torrentsStore.fetchSummary(true)) || {});
    const now = new Date();
    const timeStr = now.toLocaleTimeString('zh-CN', { hour12: false });

    // 构建速度历史条目
    const currentInstances = summary.instances || [];
    const historyEntry = { time: timeStr };
    currentInstances.forEach(inst => {
      historyEntry[`${inst.name}-下载`] = inst.downloadSpeed || 0;
      historyEntry[`${inst.name}-上传`] = inst.uploadSpeed || 0;
    });
    speedHistory.push(historyEntry);
    if (speedHistory.length > MAX_HISTORY_POINTS) {
      speedHistory.shift();
    }

    // 只按当前实例生成 series：历史条目里已删除/已改名实例的旧 key 不再出现在图例中
    updateSpeedChart(currentInstances.map(inst => inst.name));

    // 更新 Tracker 柱形图（实时模式无 tracker 聚合数据，清空避免展示旧值）
    updateTrackerChart(summary.trackers || []);

    lastUpdateText.value = summary.updateTime ? formatDate(summary.updateTime) : timeStr;
  } catch (e) {
    console.warn('获取仪表盘数据失败', e);
  }
}

function handleModeChange() {
  // 切换模式时清空历史，避免缓存/实时两种口径的数据混在同一条曲线上
  speedHistory.length = 0;
  refreshData();
}

// ==================== 折线图更新 ====================
function updateSpeedChart(instanceNames = []) {
  if (!speedChart) return;

  // 以当前实例名为准，避免收集历史条目中的旧名称
  const seriesNames = new Set();
  instanceNames.forEach(name => {
    seriesNames.add(`${name}-下载`);
    seriesNames.add(`${name}-上传`);
  });

  const timeAxis = speedHistory.map(entry => entry.time);
  const series = [...seriesNames].map(name => ({
    name,
    type: 'line',
    smooth: true,
    showSymbol: false,
    data: speedHistory.map(entry => entry[name] ?? null),
  }));

  speedChart.setOption({
    tooltip: {
      trigger: 'axis',
      formatter: (params) => {
        let html = `<div>${params[0]?.axisValue || ''}</div>`;
        params.forEach(p => {
          if (p.value != null) {
            html += `<div>${p.marker} ${p.seriesName}: ${formatSpeed(p.value)}</div>`;
          }
        });
        return html;
      },
    },
    legend: {
      type: 'scroll',
      top: 0,
      textStyle: { fontSize: 12 },
    },
    grid: {
      left: 60,
      right: 20,
      top: 40,
      bottom: 30,
    },
    xAxis: {
      type: 'category',
      data: timeAxis,
      axisLabel: { fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        fontSize: 11,
        formatter: (value) => formatSpeed(value),
      },
    },
    series,
    animationDuration: 300,
  }, { replaceMerge: ['series', 'legend'] });
}

// ==================== 柱形图更新 ====================
function updateTrackerChart(trackers) {
  if (!trackerChart) return;

  const hosts = trackers.map(t => t.host);
  const counts = trackers.map(t => t.count);
  const sizes = trackers.map(t => t.totalSize);

  trackerChart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params) => {
        const host = params[0]?.axisValue || '';
        let html = `<div>${host}</div>`;
        params.forEach(p => {
          if (p.seriesName === '种子数量') {
            html += `<div>${p.marker} ${p.seriesName}: ${p.value}</div>`;
          } else if (p.seriesName === '总体积') {
            html += `<div>${p.marker} ${p.seriesName}: ${formatSize(p.value)}</div>`;
          }
        });
        return html;
      },
    },
    legend: {
      top: 0,
      textStyle: { fontSize: 12 },
    },
    grid: {
      left: 60,
      right: 60,
      top: 40,
      bottom: 60,
    },
    xAxis: {
      type: 'category',
      data: hosts,
      axisLabel: {
        fontSize: 11,
        rotate: 30,
        formatter: (value) => {
          return value.length > 15 ? value.substring(0, 15) + '...' : value;
        },
      },
    },
    yAxis: [
      {
        type: 'value',
        name: '数量',
        minInterval: 1,
        axisLabel: { fontSize: 11 },
      },
      {
        type: 'value',
        name: '体积',
        axisLabel: {
          fontSize: 11,
          formatter: (value) => formatSize(value),
        },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '种子数量',
        type: 'bar',
        data: counts,
        itemStyle: { color: '#409eff' },
        barMaxWidth: 40,
      },
      {
        name: '总体积',
        type: 'bar',
        yAxisIndex: 1,
        data: sizes,
        itemStyle: { color: '#67c23a' },
        barMaxWidth: 40,
      },
    ],
    animationDuration: 300,
  });
}

// ==================== 生命周期 ====================
onMounted(async () => {
  // 实例列表拉取失败不应中断后续初始化，否则图表与定时刷新都不会建立
  try {
    await instancesStore.fetchInstances();
  } catch (e) {
    console.warn('实例列表加载失败，仍继续初始化仪表盘', e);
  }
  if (disposed) return;
  initCharts();
  try {
    await refreshData();
  } finally {
    // 首屏数据失败也要建立定时刷新，避免页面一直停在空白
    if (!disposed && !refreshTimer) {
      refreshTimer = setInterval(refreshData, 5000);
    }
  }
});

onBeforeUnmount(() => {
  disposed = true;
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  window.removeEventListener('resize', handleResize);
  speedChart?.dispose();
  trackerChart?.dispose();
  speedChart = null;
  trackerChart = null;
});
</script>

<style scoped>
.dashboard-page {
  height: 100%;
  overflow-y: auto;
  padding: 16px;
  background: #f1f5f9;
  box-sizing: border-box;
}

.dashboard-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.dashboard-title {
  font-size: 20px;
  font-weight: 600;
  color: #1f2937;
  margin: 0;
}

.dashboard-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.last-update {
  font-size: 13px;
  color: #64748b;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.chart-card {
  background: #fff;
  border-radius: 8px;
  padding: 16px;
  box-shadow: 0 1px 3px rgba(173, 110, 110, 0.06);
}

.chart-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.chart-title {
  font-size: 15px;
  font-weight: 500;
  color: #1f2937;
}

.chart-unit {
  font-size: 12px;
  color: #94a3b8;
}

.chart-container {
  height: 380px;
}

@media (max-width: 1024px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}
</style>