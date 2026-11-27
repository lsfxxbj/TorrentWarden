<template>
  <el-card
    class="nav-card"
    :class="{ 'is-offline': !item.online }"
    shadow="hover"
    @click="$emit('click', item)"
    @contextmenu.prevent="$emit('contextmenu', item)"
  >
    <!-- 顶部：左侧图标 + 中间标题区 + 右侧状态点 -->
    <div class="card-header">
      <img v-if="getIconUrl(item.iconUrl)" :src="getIconUrl(item.iconUrl)" class="card-icon" alt="图标" />
      <div v-else class="card-icon-placeholder">{{ getInitial(item.name) }}</div>
      <div class="card-title-group">
        <div class="card-title-row">
          <h3 class="card-name" :title="item.name">{{ item.name }}</h3>
          <el-icon v-if="item.owned" class="owned-star" title="已拥有">
            <StarFilled />
          </el-icon>
        </div>
        <span class="card-nickname">{{ item.nickname || '\u00A0' }}</span>
      </div>
      <span class="status-dot" :class="item.online ? 'online' : 'offline'"></span>
    </div>

    <!-- 日期行：开站日期（左） 关站日期（右） -->
    <div class="card-dates">
      <span class="date-item">{{ item.openDate ? `开站：${item.openDate}` : '\u00A0' }}</span>
      <span class="date-item">{{ item.closeDate ? `关站：${item.closeDate}` : '\u00A0' }}</span>
    </div>

    <!-- 分割线 -->
    <el-divider class="card-divider" />

    <!-- 做种统计：第一行 做种数 + 做种体积 -->
    <div class="seed-info">
      <span class="seed-count">做种数：{{ item.seedCount ?? 0 }}</span>
      <span class="seed-size">做种体积：{{ formatSize(item.seedSize || 0) }}</span>
    </div>

    <!-- 做种统计：第二行 平均做种时间 + 总上传量 -->
    <div class="seed-info">
      <span class="seeding-time">平均做种：{{ formatAverageDays(item) }}</span>
      <span class="total-uploaded">总上传量：{{ formatSize(item.totalUploaded || 0) }}</span>
    </div>
  </el-card>
</template>

<script setup>
import { StarFilled } from '@element-plus/icons-vue';
import { formatSize } from '../../utils/format';
import { computed } from 'vue';

// 使用 import.meta.glob 获取 siteicons 目录下所有图标 URL
const iconModules = import.meta.glob('../../assets/siteicons/*', { eager: true, as: 'url' });
const iconMap = computed(() => {
  const map = {};
  for (const [path, url] of Object.entries(iconModules)) {
    const fileName = path.split('/').pop(); // 获取文件名
    map[fileName] = url;
  }
  return map;
});

defineProps({
  item: {
    type: Object,
    required: true,
  },
});

defineEmits(['click', 'contextmenu']);

function getInitial(name) {
  return name ? name.charAt(0).toUpperCase() : '?';
}

// 计算图标 URL
function getIconUrl(iconUrl) {
  if (!iconUrl) return '';
  // 兼容旧数据：若包含 /icons/ 前缀，提取文件名
  const fileName = iconUrl.includes('/') ? iconUrl.split('/').pop() : iconUrl;
  return iconMap.value[fileName] || '';
}

// 计算平均做种时间（天），保留一位小数
function formatAverageDays(item) {
  const totalSeconds = item.seedingTime || 0;
  const count = item.seedCount || 0;
  if (count === 0 || totalSeconds <= 0) return '0.0 天';
  const avgSeconds = totalSeconds / count;
  const days = avgSeconds / 86400;
  return `${days.toFixed(1)} 天`;
}
</script>



<style scoped>
.nav-card {
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
}

.nav-card.is-offline {
  opacity: 0.7;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.card-icon {
  width: 36px;
  height: 36px;
  border-radius: 6px;
  flex-shrink: 0;
}

.card-icon-placeholder {
  width: 36px;
  height: 36px;
  border-radius: 6px;
  background: #e5e7eb;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  color: #6b7280;
  flex-shrink: 0;
}

.card-title-group {
  flex: 1;
  min-width: 0;
}

.card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.card-name {
  font-size: 16px;
  margin: 0;
  color: #1f2937;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-nickname {
  display: block;
  font-size: 12px;
  color: #64748b;
  height: 18px;
  line-height: 18px;
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.owned-star {
  color: #fbbf24;
  font-size: 16px;
  flex-shrink: 0;
}

.status-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.status-dot.online { background-color: #67c23a; }
.status-dot.offline { background-color: #c0c4cc; }

.card-dates {
  display: flex;
  justify-content: space-between;
  margin-top: 8px;
  font-size: 12px;
  color: #64748b;
  min-height: 18px;
}

.date-item {
  white-space: nowrap;
}

.card-divider {
  margin: 10px 0;
}

.seed-info {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  color: #374151;
  margin-bottom: 4px;
}

.seed-count,
.seed-size,
.seeding-time,
.total-uploaded {
  font-weight: 500;
}
</style>