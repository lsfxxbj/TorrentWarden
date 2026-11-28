import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import Components from 'unplugin-vue-components/vite';
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers';
import * as ElementPlusIconsVue from '@element-plus/icons-vue';

// 图标在模板里以 <Refresh /> 这类无前缀名称使用。这里在 Node 侧（Vite 配置，
// 不进入浏览器产物）读取图标包的导出名，交给 resolver 生成具名导入，
// 由 Rollup tree-shake 掉未使用的图标，替代原先 app.component 全量注册 293 个。
const iconNames = new Set(Object.keys(ElementPlusIconsVue));
function elementPlusIconsResolver(name) {
  if (iconNames.has(name)) return { name, from: '@element-plus/icons-vue' };
}

// ElementPlusResolver 默认把组件解析成 `from: 'element-plus/es'`（整包入口）。
// 实测该入口无法被打包器 tree-shake：只 import 一个 ElButton 也会产出约 1MB。
// 因此把组件/指令的导入改写为具体组件目录，只保留官方的样式副作用路径。
const [epComponentResolver, epDirectiveResolver] = ElementPlusResolver({ importStyle: 'css' });

// 这些子组件没有独立目录，是父组件包里的具名导出（父目录的 index.mjs 会导出它们）
const SUB_COMPONENT_PARENT = {
  ElCollapseItem: 'collapse',
  ElFormItem: 'form',
  ElMenuItem: 'menu',
  ElOption: 'select',
  ElRadioButton: 'radio',
  ElRadioGroup: 'radio',
  ElTabPane: 'tabs',
  ElTableColumn: 'table',
};

function kebab(value) {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function concreteComponentPath(name) {
  const dir = SUB_COMPONENT_PARENT[name] || kebab(name.slice(2));
  return `element-plus/es/components/${dir}/index.mjs`;
}

const epConcreteComponentResolver = {
  type: 'component',
  async resolve(name) {
    const result = await epComponentResolver.resolve(name);
    // ElIconXxx 会被官方 resolver 直接指向 @element-plus/icons-vue，保持原样
    if (!result || result.from !== 'element-plus/es') return result;
    return { ...result, from: concreteComponentPath(name) };
  },
};

const epConcreteDirectiveResolver = {
  type: 'directive',
  async resolve(name) {
    const result = await epDirectiveResolver.resolve(name);
    if (!result || result.from !== 'element-plus/es') return result;
    // sideEffects 末项是 `element-plus/es/components/<dir>/style/css`
    const stylePath = result.sideEffects?.[result.sideEffects.length - 1];
    const dir = stylePath?.match(/components\/([^/]+)\/style\/css$/)?.[1];
    if (!dir) return result;
    return { ...result, from: `element-plus/es/components/${dir}/index.mjs` };
  },
};

export default defineConfig({
  plugins: [
    vue(),
    Components({
      // 项目不使用 TypeScript，不生成 components.d.ts
      dts: false,
      // v-loading 等指令也交给 resolver 自动引入
      directives: true,
      resolvers: [
        epConcreteComponentResolver,
        epConcreteDirectiveResolver,
        elementPlusIconsResolver,
      ],
    }),
  ],
  resolve: {
    alias: [
      // 业务代码里 `from 'element-plus'` 的命令式 API 改走具体路径。
      // 精确匹配裸包名，不影响 resolver 生成的 'element-plus/es/...' 子路径。
      {
        find: /^element-plus$/,
        replacement: fileURLToPath(new URL('./src/utils/element-plus.js', import.meta.url)),
      },
    ],
  },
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
    // 按需引入后 element-plus chunk 约 548 kB（el-table / el-tree / el-date-picker
    // 等重组件本身较大），阈值略放宽即可，不再需要全量注册时的 1200。
    chunkSizeWarningLimit: 600,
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
