<template>
  <!-- 按需引入后没有 app.use(ElementPlus, { locale })，改由 ConfigProvider 提供中文 locale
       （el-pagination / el-date-picker 等模板内组件的文案依赖它） -->
  <el-config-provider :locale="zhCn">
    <div class="app-container">
      <TopNav :active="activeNav" @select="handleNavSelect" />
      <div class="content">
        <HomePage v-if="activeNav === 'home'" />
        <NavigationPage v-else-if="activeNav === 'navigation'" />
        <DashboardPage v-else-if="activeNav === 'dashboard'" />
        <ClientPage v-else-if="activeNav === 'client'" />
        <CrossSeedPage v-else-if="activeNav === 'cross-seed'" />
      </div>
    </div>
  </el-config-provider>
</template>

<script setup>
import { ref, defineAsyncComponent } from 'vue';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import TopNav from './components/layout/TopNav.vue';
import HomePage from './views/HomePage.vue';
import NavigationPage from './views/NavigationPage.vue';
import ClientPage from './views/ClientPage.vue';
import CrossSeedPage from './views/CrossSeedPage.vue';

// 仪表盘依赖 ECharts，按需异步加载，避免打进首屏主包
const DashboardPage = defineAsyncComponent(() => import('./views/DashboardPage.vue'));

const activeNav = ref('client'); // 默认保留客户端页，可改为 'home'

function handleNavSelect(index) {
  activeNav.value = index;
}
</script>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
/* 显式声明浅色配色并统一根级底色，避免系统深色模式下露出浏览器默认底 */
html { color-scheme: light; }
/* 覆盖 Element Plus 默认浅灰：页面级底色与 tabs 头部统一纯白 */
:root { --el-bg-color-page: #fff !important; }
.el-tabs__header { background-color: #fff !important; }
html, body, #app { height: 100%; background-color: #fff; }

.app-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background-color: #fff;
}

.content {
  flex: 1;
  overflow: hidden;
  background-color: #fff;
}
</style>