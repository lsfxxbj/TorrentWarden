<template>
  <div class="home-page">
    <div class="hero-section">
      <div class="hero-badge">BT 下载集中管理</div>
      <h1 class="hero-title">TorrentWarden</h1>
      <p class="hero-subtitle">多客户端 BT 下载管理面板</p>
      <div class="hero-description">
        <p>统一管理 qBittorrent 与 Transmission 实例，聚合视图、实时监控、站点统计与种子健康度一目了然。</p>
      </div>
      <div class="hero-stats">
        <div class="hero-stat">
          <span class="hero-stat-value">2</span>
          <span class="hero-stat-label">客户端类型</span>
        </div>
        <div class="hero-stat">
          <span class="hero-stat-value">6</span>
          <span class="hero-stat-label">核心功能</span>
        </div>
        <div class="hero-stat">
          <span class="hero-stat-value">100%</span>
          <span class="hero-stat-label">本地掌控</span>
        </div>
      </div>
    </div>

    <div class="feature-grid">
      <div class="feature-card">
        <div class="feature-icon icon-blue">📋</div>
        <h3>多实例聚合</h3>
        <p>同时连接多个 qBittorrent 与 Transmission 实例，在一个界面查看所有种子任务，支持按实例筛选。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon icon-amber">⚡</div>
        <h3>实时监控</h3>
        <p>仪表盘支持缓存与实时两种模式，实时模式直连客户端读取原生统计，展示各实例速度趋势与 Tracker 分布。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon icon-violet">🔍</div>
        <h3>强大筛选与搜索</h3>
        <p>按状态、目录、分类、标签、Tracker 等维度筛选，快速定位目标种子。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon icon-teal">📁</div>
        <h3>文件与目录管理</h3>
        <p>查看种子文件列表，调整文件优先级，移动保存目录，灵活管理数据。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon icon-green">🌐</div>
        <h3>站点统计</h3>
        <p>聚合展示各站点的做种数、体积与上传量，并区分绿种（正常）与红种（错误），编辑模式可维护站点信息。</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon icon-rose">📊</div>
        <h3>辅种分析</h3>
        <p>自动识别跨实例的相同种子，对比进度与目录，辅助辅种决策。</p>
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
  padding: 56px 24px;
  background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
  box-sizing: border-box;
}

.hero-section {
  text-align: center;
  margin-bottom: 48px;
}

.hero-badge {
  display: inline-block;
  padding: 4px 14px;
  border-radius: 999px;
  background: #e0ecff;
  color: #2563eb;
  font-size: 12px;
  font-weight: 500;
  margin-bottom: 16px;
}

.hero-title {
  font-size: 44px;
  font-weight: 700;
  color: #0f172a;
  margin: 0 0 8px;
  letter-spacing: -0.5px;
}

.hero-subtitle {
  font-size: 19px;
  color: #2563eb;
  margin: 0 0 16px;
}

.hero-description {
  max-width: 620px;
  margin: 0 auto;
  font-size: 15px;
  color: #475569;
  line-height: 1.7;
}

.hero-stats {
  display: flex;
  justify-content: center;
  gap: 48px;
  margin-top: 28px;
}

.hero-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.hero-stat-value {
  font-size: 26px;
  font-weight: 700;
  color: #0f172a;
}

.hero-stat-label {
  font-size: 12px;
  color: #64748b;
}

.feature-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 20px;
  max-width: 1200px;
  margin: 0 auto;
}

.feature-card {
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 26px;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
  transition: transform 0.2s, box-shadow 0.2s, border-color 0.2s;
}

.feature-card:hover {
  transform: translateY(-4px);
  border-color: #cbd5e1;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.08);
}

.feature-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  margin-bottom: 16px;
}

.icon-blue { background: #e0ecff; }
.icon-amber { background: #fef3c7; }
.icon-violet { background: #ede9fe; }
.icon-teal { background: #ccfbf1; }
.icon-green { background: #dcfce7; }
.icon-rose { background: #ffe4e6; }

.feature-card h3 {
  font-size: 17px;
  margin: 0 0 10px;
  color: #0f172a;
  font-weight: 600;
}

.feature-card p {
  font-size: 14px;
  color: #475569;
  line-height: 1.65;
  margin: 0;
}
</style>
