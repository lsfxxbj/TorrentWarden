<template>
  <div class="overview-list">
    <!-- 分块展示：方格图 -->
    <div class="piece-grid">
      <span class="label">分块状态：</span>
      <div class="pieces-container">
        <div
          v-for="(piece, index) in pieceVisualization"
          :key="index"
          class="piece"
          :class="piece.status"
          :title="piece.tooltip"
        ></div>
      </div>
    </div>

    <!-- 基本信息分组 -->
    <div class="info-section">
      <div class="info-grid">
        <div class="info-item full-width">
          <span class="label">名称：</span>
          <span class="value">{{ torrent.name }}</span>
          <el-button
            v-if="torrent.name"
            size="small"
            text
            class="copy-btn"
            @click="copyText(torrent.name, '名称')"
          >复制</el-button>
        </div>

        <div class="info-item full-width">
          <span class="label">保存目录：</span>
          <span class="value">{{ torrent.downloadDir || torrent.contentPath || '' }}</span>
          <el-button
            v-if="torrent.downloadDir || torrent.contentPath"
            size="small"
            text
            class="copy-btn"
            @click="copyText(torrent.downloadDir || torrent.contentPath || '', '保存目录')"
          >复制</el-button>
        </div>

        <div class="info-item full-width">
          <span class="label">Hash：</span>
          <span class="value mono">{{ torrent.hash || '' }}</span>
          <el-button
            v-if="torrent.hash"
            size="small"
            text
            class="copy-btn"
            @click="copyText(torrent.hash, 'Hash')"
          >复制</el-button>
        </div>
      </div>
    </div>

    <!-- 速度 -->
    <div class="info-section">
      <div class="info-grid">
        <div class="info-item">
          <span class="label">下载速度：</span>
          <span class="value">{{ formatSpeed(torrent.downloadSpeed) }}</span>
        </div>
        <div class="info-item">
          <span class="label">上传速度：</span>
          <span class="value">{{ formatSpeed(torrent.uploadSpeed) }}</span>
        </div>
      </div>
    </div>

    <!-- 完成量与下载量（修正：分别显示已下载和已上传） -->
    <div class="info-section">
      <div class="info-grid">
        <div class="info-item">
          <span class="label">已下载：</span>
          <span class="value">{{ formatSize(torrent.downloaded) }}</span>
        </div>
        <div class="info-item">
          <span class="label">已上传：</span>
          <span class="value">{{ formatSize(torrent.uploaded) }}</span>
        </div>
      </div>
    </div>

    <!-- 限速信息 -->
    <div class="info-section">
      <div class="info-grid">
        <div class="info-item">
          <span class="label">下载限制：</span>
          <span class="value">{{ formatLimit(torrent.downloadLimit) }}</span>
        </div>
        <div class="info-item">
          <span class="label">上传限制：</span>
          <span class="value">{{ formatLimit(torrent.uploadLimit) }}</span>
        </div>
      </div>
    </div>

    <!-- 创建者等分组 -->
    <div class="info-section">
      <div class="info-grid cols-3">
        <div class="info-item">
          <span class="label">创建者：</span>
          <span class="value">{{ torrent.creator || '-' }}</span>
        </div>
        <div class="info-item">
          <span class="label">创建时间：</span>
          <span class="value">{{ torrent.dateCreated ? formatDate(torrent.dateCreated) : '-' }}</span>
        </div>
        <div class="info-item">
          <span class="label">私有种子：</span>
          <span class="value">{{ torrent.isPrivate ? '是' : '否' }}</span>
        </div>
      </div>
    </div>

    <!-- 大小、区块、连接 -->
    <div class="info-section">
      <div class="info-grid cols-3">
        <div class="info-item">
          <span class="label">总大小：</span>
          <span class="value">{{ formatSize(torrent.size) }}</span>
        </div>
        <div class="info-item">
          <span class="label">区块：</span>
          <span class="value">{{ torrent.numPieces || 0 }}</span>
        </div>
        <div class="info-item">
          <span class="label">连接：</span>
          <span class="value">{{ torrent.peersConnected || 0 }}</span>
        </div>
      </div>
    </div>

    <!-- 分享率、下次汇报、最后完整可见 -->
    <div class="info-section">
      <div class="info-grid cols-3">
        <div class="info-item">
          <span class="label">分享率：</span>
          <span class="value">{{ formatRatio(torrent.ratio) }}</span>
        </div>
        <div class="info-item">
          <span class="label">下次汇报：</span>
          <span class="value">{{ torrent.nextAnnounce ? formatDate(torrent.nextAnnounce) : '-' }}</span>
        </div>
        <div class="info-item">
          <span class="label">最后完整可见：</span>
          <span class="value">{{ torrent.lastSeenComplete ? formatDate(torrent.lastSeenComplete) : '-' }}</span>
        </div>
      </div>
    </div>

    <!-- 时间信息 -->
    <div class="info-section">
      <div class="info-grid cols-3">
        <div class="info-item">
          <span class="label">添加时间：</span>
          <span class="value">{{ formatDate(torrent.addedOn) }}</span>
        </div>
        <div class="info-item">
          <span class="label">活动时间：</span>
          <span class="value">{{ torrent.activeTime > 0 ? formatDuration(torrent.activeTime) : '-' }}</span>
        </div>
        <div class="info-item">
          <span class="label">剩余时间：</span>
          <span class="value">{{ torrent.eta > 0 ? formatDuration(torrent.eta) : '-' }}</span>
        </div>
      </div>
    </div>

    <!-- 备注 -->
    <div class="info-section">
      <div class="info-grid">
        <div class="info-item full-width">
          <span class="label">备注：</span>
          <span class="value remark">{{ torrent.comment || '-' }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { formatSize, formatSpeed, formatRatio, formatDate, formatDuration, formatLimit } from '../../utils/format';
import { useClipboard } from '../../composables/useClipboard';   // 新增导入

const props = defineProps({
  torrent: {
    type: Object,
    required: true,
  },
});

const { copyText } = useClipboard();   // 使用组合式函数

// 修改分块可视化：动态确定块数，上限500
const pieceVisualization = computed(() => {
  const t = props.torrent;
  if (!t) return [];
  const totalPieces = Math.min(t.numPieces || 100, 500);  // 动态但限制上限
  const progress = Math.min(1, Math.max(0, t.progress || 0));
  const completedPieces = Math.floor(progress * totalPieces);
  const downloadingPieces = t.status === 'downloading' ? Math.min(5, totalPieces - completedPieces) : 0;
  const remainingPieces = totalPieces - completedPieces - downloadingPieces;

  const pieces = [];
  for (let i = 0; i < completedPieces; i++) {
    pieces.push({ status: 'green', tooltip: '已完成' });
  }
  for (let i = 0; i < downloadingPieces; i++) {
    pieces.push({ status: 'red', tooltip: '正在下载' });
  }
  for (let i = 0; i < remainingPieces; i++) {
    pieces.push({ status: 'gray', tooltip: '未下载' });
  }
  return pieces;
});
</script>

<style scoped>
.overview-list {
  height: 100%;
  overflow-y: auto;
  padding: 8px;
}

.piece-grid {
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}
.pieces-container {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}
.piece {
  width: 12px;
  height: 12px;
  border-radius: 2px;
}
.piece.green {
  background-color: #67c23a;
}
.piece.red {
  background-color: #f56c6c;
}
.piece.gray {
  background-color: #dcdfe6;
}

.info-section {
  margin-bottom: 10px;
  border-bottom: 1px solid #ebeef5;
  padding-bottom: 6px;
}

.info-grid {
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 4px 12px;
}
.info-grid.cols-3 {
  grid-template-columns: repeat(3, 1fr);
}

.info-item {
  display: flex;
  align-items: center;
  font-size: 13px;
  min-width: 0;
}
.info-item.full-width {
  grid-column: 1 / -1;
}

.label {
  min-width: 90px;
  color: #64748b;
  flex-shrink: 0;
  text-align: right;
  padding-right: 4px;
}

.value {
  min-width: 0;
  flex-shrink: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  word-break: break-all;
  text-align: left;
  padding-right: 4px;
}
.value.remark {
  white-space: normal;
  overflow: visible;
  word-break: break-word;
}

.copy-btn {
  flex-shrink: 0;
  margin-left: 0;
  padding: 0 4px;
}

.mono {
  font-family: monospace;
}
</style>