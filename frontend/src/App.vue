<template>
  <div class="app-container">
    <TopNav :active="activeNav" @select="handleNavSelect" />
    <div class="content">
      <HomePage v-if="activeNav === 'home'" />
      <NavigationPage v-else-if="activeNav === 'navigation'" />
      <DashboardPage v-else-if="activeNav === 'dashboard'" />
      <ClientPage v-else-if="activeNav === 'client'" />
      <CrossSeedPage v-else-if="activeNav === 'cross-seed'" />
      <LogsPage v-else-if="activeNav === 'logs'" />
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import TopNav from './components/layout/TopNav.vue';
import HomePage from './views/HomePage.vue';
import NavigationPage from './views/NavigationPage.vue';
import DashboardPage from './views/DashboardPage.vue';
import ClientPage from './views/ClientPage.vue';
import CrossSeedPage from './views/CrossSeedPage.vue';
import LogsPage from './views/LogsPage.vue';

const activeNav = ref('client'); // 默认保留客户端页，可改为 'home'

function handleNavSelect(index) {
  activeNav.value = index;
}
</script>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body, #app { height: 100%; }

.app-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.content {
  flex: 1;
  overflow: hidden;
}
</style>