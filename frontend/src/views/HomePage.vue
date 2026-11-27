<template>
  <div class="home-page">
    <div class="hero-section">
      <h1 class="hero-title">TorrentWarden</h1>
      <p class="hero-subtitle">多客户端 BT 下载管理面板</p>
      <div class="hero-description">
        <p>统一管理 qBittorrent 和 Transmission 实例，提供聚合视图、实时监控与便捷操作。</p>
      </div>
    </div>

    <div class="feature-grid">
      <div class="feature-card">
        <div class="feature-icon">📋</div>
        <h3>多实例聚合</h3>
        <p>同时连接多个下载客户端，在一个界面查看所有种子任务，支持按实例筛选。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">⚡</div>
        <h3>实时监控</h3>
        <p>自动刷新种子状态，展示下载/上传速度、进度、连接数等关键指标。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">🔍</div>
        <h3>强大筛选与搜索</h3>
        <p>按状态、目录、分类、标签、Tracker 等维度筛选，快速定位目标种子。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">📁</div>
        <h3>文件与目录管理</h3>
        <p>查看种子文件列表，调整文件优先级，移动保存目录，灵活管理数据。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">🌐</div>
        <h3>辅种聚合分析</h3>
        <p>自动识别跨实例的相同种子，对比进度与目录，辅助辅种决策。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">📊</div>
        <h3>仪表盘统计</h3>
        <p>可视化展示各实例速度趋势、Tracker 分布，掌握全局动态。</p>
      </div>
    </div>
  </div>
</template>

<script setup>
// 无需逻辑
</script>

<style scoped>
.home-page {
  height: 100%;
  overflow-y: auto;
  padding: 40px 24px;
  background: #f1f5f9;
  box-sizing: border-box;
}

.hero-section {
  text-align: center;
  margin-bottom: 40px;
}

.hero-title {
  font-size: 42px;
  font-weight: 700;
  color: #1f2937;
  margin: 0 0 8px;
}

.hero-subtitle {
  font-size: 20px;
  color: #409eff;
  margin: 0 0 16px;
}

.hero-description {
  max-width: 600px;
  margin: 0 auto;
  font-size: 15px;
  color: #4b5563;
  line-height: 1.6;
}

.feature-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 20px;
  max-width: 1200px;
  margin: 0 auto;
}

.feature-card {
  background: #fff;
  border-radius: 10px;
  padding: 24px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
  transition: transform 0.2s, box-shadow 0.2s;
}

.feature-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.1);
}

.feature-icon {
  font-size: 32px;
  margin-bottom: 12px;
}

.feature-card h3 {
  font-size: 18px;
  margin: 0 0 8px;
  color: #1f2937;
}

.feature-card p {
  font-size: 14px;
  color: #4b5563;
  line-height: 1.5;
  margin: 0;
}
</style>