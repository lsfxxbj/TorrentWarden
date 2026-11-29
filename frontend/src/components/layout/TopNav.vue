<template>
  <div class="top-nav-wrapper">
    <el-menu
      mode="horizontal"
      :default-active="active"
      @select="handleSelect"
      class="top-nav"
    >
      <el-menu-item index="home">首页</el-menu-item>
      <el-menu-item index="navigation">导航</el-menu-item>
      <el-menu-item index="dashboard">仪表盘</el-menu-item>
      <el-menu-item index="client">客户端</el-menu-item>
      <el-menu-item index="cross-seed">统计</el-menu-item>
    </el-menu>
    <div class="header-links">
      <a
        class="header-link"
        href="https://github.com/lsfxxbj/TorrentWarden"
        target="_blank"
        rel="noopener noreferrer"
        title="GitHub 仓库"
      >
        <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.012 8.012 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
        </svg>
      </a>
      <a
        class="header-link"
        href="https://gitee.com/rangyonglu/TorrentWarden"
        target="_blank"
        rel="noopener noreferrer"
        title="Gitee 仓库"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M11.994 2.23c-5.39 0-9.76 4.37-9.76 9.76 0 4.81 3.49 8.8 8.08 9.6v-4.28c-.32.07-.65.1-1 .1-2.32 0-4.2-1.34-4.2-2.99 0-1.65 1.88-2.99 4.2-2.99h1.3v-1.42c0-1.01.87-1.83 1.94-1.83h1.4c1.07 0 1.94.82 1.94 1.83v1.42h1.3c2.32 0 4.2 1.34 4.2 2.99 0 1.65-1.88 2.99-4.2 2.99-.35 0-.68-.03-1-.1v4.28c4.59-.8 8.08-4.79 8.08-9.6 0-5.39-4.37-9.76-9.76-9.76z" />
        </svg>
      </a>
      <a
        class="header-link"
        href="https://fengchao.chat/"
        target="_blank"
        rel="noopener noreferrer"
        title="蜂巢"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M12 2 5.5 5.75v7.5L12 17l6.5-1.75v-7.5L12 2zm0 2.3 4.2 2.45L12 9.2 7.8 6.75 12 4.3zM7.5 8.15l3.5 2.05v4.1L7.5 12.25V8.15zm9 0v4.1l-3.5 2.05v-4.1l3.5-2.05zM12 18.8l-4.2-1.13V19.7L12 21.5l4.2-1.8v-2.03L12 18.8z" />
        </svg>
      </a>
      <a
        class="header-link"
        href="https://www.invites.fun/"
        target="_blank"
        rel="noopener noreferrer"
        title="药丸论坛"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M8 4h8a4 4 0 0 1 0 8H8a4 4 0 0 1 0-8z" />
          <path d="M8 4a4 4 0 0 0 0 8h4V4H8z" fill-opacity="0.45" />
        </svg>
      </a>
      <a
        class="header-link"
        href="mailto:lsfxxbj@qq.com"
        title="邮箱"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z" />
        </svg>
      </a>
      <a
        class="header-link"
        href="https://t.me/+4JMf5wEz8TIwNGE1"
        target="_blank"
        rel="noopener noreferrer"
        title="Telegram"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69a.2.2 0 0 0-.05-.18c-.06-.05-.14-.03-.21-.02-.09.02-1.49.95-4.22 2.79-.4.27-.76.41-1.08.4-.36-.01-1.04-.2-1.55-.37-.63-.2-1.12-.31-1.08-.66.02-.18.27-.36.74-.55 2.92-1.27 4.86-2.11 5.83-2.51 2.78-1.16 3.35-1.36 3.73-1.36.08 0 .27.02.39.12.1.08.13.19.14.27-.01.06.01.24 0 .38z" />
        </svg>
      </a>
    </div>
  </div>
</template>

<script setup>
defineProps({
  active: {
    type: String,
    default: 'client',
  },
});

const emit = defineEmits(['select']);

function handleSelect(index) {
  emit('select', index);
}
</script>

<style scoped>
.top-nav-wrapper {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  border-bottom: 1px solid #e4e7ed;
}

.top-nav {
  flex: 1;
  min-width: 0;
}

.header-links {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-right: 16px;
  flex-shrink: 0;
}

.header-link {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 60px;
  color: #303133;
  transition: color 0.2s;
}

.header-link:hover {
  color: #409eff;
}
</style>
