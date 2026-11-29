import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

// 测试只覆盖 store / api 层，组件模板仍用 vite.config.js 的构建期按需引入配置。
// 这里把 element-plus 指向轻量 stub，避免在 Node 环境加载样式与浏览器 API。
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: [
      {
        find: /^element-plus$/,
        replacement: fileURLToPath(new URL('./tests/stubs/element-plus.js', import.meta.url)),
      },
    ],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
