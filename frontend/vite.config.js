import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/icons': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    // element-plus 在 main.js 中全量注册（app.use(ElementPlus) + 全部图标），
    // 其 vendor chunk 约 1.1MB，属已知体积来源；阈值据此调整，
    // 如需进一步减小应改为按需引入（unplugin-vue-components），本次未改动注册方式。
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // 第三方依赖拆成独立 chunk：主包只含业务代码，且 vendor 可长期缓存。
        // 路径分隔符在 Windows 下可能是反斜杠，因此用字符类同时匹配。
        manualChunks(id) {
          if (!/[\\/]node_modules[\\/]/.test(id)) return undefined;
          // zrender 是 echarts 的底层依赖，单独成块后两侧都低于警告阈值
          if (/[\\/]node_modules[\\/]zrender[\\/]/.test(id)) return 'zrender';
          if (/[\\/]node_modules[\\/]echarts[\\/]/.test(id)) return 'echarts';
          if (/[\\/]node_modules[\\/](element-plus|@element-plus)[\\/]/.test(id)) return 'element-plus';
          if (/[\\/]node_modules[\\/](vue|@vue|pinia|axios)[\\/]/.test(id)) return 'vendor';
          return undefined;
        },
      },
    },
  },
});