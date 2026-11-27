<template>
  <div class="dashboard-page">
    <div class="dashboard-header">
      <h2 class="dashboard-title">仪表盘</h2>
      <div class="dashboard-info">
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
import * as echarts from 'echarts';
import { useInstancesStore } from '../stores/instances';
import { useTorrentsStore } from '../stores/torrents';
import { formatSize, formatSpeed, formatDate } from '../utils/format';

const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();

const speedChartRef = ref(null);
const trackerChartRef = ref(null);
let speedChart = null;
let trackerChart = null;
let refreshTimer = null;

// 速度历史数据（用于折线图）
const MAX_HISTORY_POINTS = 30;
const speedHistory = [];
const lastUpdateText = ref('');

// ==================== 图表初始化 ====================
function initCharts() {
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
async function refreshData() {
  try {
    // 使用 store 中的聚合统计接口
    const summary = await torrentsStore.fetchSummary(true);
    const now = new Date();
    const timeStr = now.toLocaleTimeString('zh-CN', { hour12: false });

    // 构建速度历史条目
    const historyEntry = { time: timeStr };
    summary.instances.forEach(inst => {
      historyEntry[`${inst.name}-下载`] = inst.downloadSpeed || 0;
      historyEntry[`${inst.name}-上传`] = inst.uploadSpeed || 0;
    });
    speedHistory.push(historyEntry);
    if (speedHistory.length > MAX_HISTORY_POINTS) {
      speedHistory.shift();
    }

    // 更新折线图
    updateSpeedChart();

    // 更新 Tracker 柱形图（使用 summary 中的 trackers）
    updateTrackerChart(summary.trackers);

    lastUpdateText.value = summary.updateTime ? formatDate(summary.updateTime) : timeStr;
  } catch (e) {
    console.warn('获取仪表盘数据失败', e);
  }
}

// ==================== 折线图更新 ====================
function updateSpeedChart() {
  if (!speedChart) return;

  const seriesNames = new Set();
  speedHistory.forEach(entry => {
    Object.keys(entry).forEach(key => {
      if (key !== 'time') seriesNames.add(key);
    });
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
  });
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
  await instancesStore.fetchInstances();
  initCharts();
  await refreshData();
  refreshTimer = setInterval(refreshData, 5000);
});

onBeforeUnmount(() => {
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