import js from '@eslint/js';
import vue from 'eslint-plugin-vue';
import globals from 'globals';

// 工作区统一 lint 入口（ESLint 9+ flat config）。
// 目标：零误报地兜住未定义变量、语法与明显的 Vue 模板错误；
// 不启用格式化/风格类规则，避免把现有代码刷成一片噪音。
const unusedVars = ['warn', {
  // 函数签名里的占位参数（Express 的 next、适配器不支持的分类方法等）必须保留，
  // 逐一改名会破坏接口一致性，因此只检查未使用的变量。
  args: 'none',
  varsIgnorePattern: '^_',
  caughtErrors: 'none',
}];

// eslint-plugin-vue 的 essential 里有配置没有 files 限制，
// 统一收窄到前端 .vue，否则 vue/* 规则会套到后端 .js 上。
const vueEssential = vue.configs['flat/essential'].map(config => ({
  ...config,
  files: ['frontend/**/*.vue'],
}));

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'docker-data/**',
      'backend/data/**',
      'backend/config/**',
      '.workbuddy/**',
    ],
  },

  js.configs.recommended,

  // 后端：Node ESM
  {
    files: ['backend/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': unusedVars,
    },
  },

  // 前端普通 JS / 构建配置
  {
    files: ['frontend/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      'no-unused-vars': unusedVars,
    },
  },

  ...vueEssential,

  // Vue SFC：模板中的组件名不是 JS 变量，关闭 core no-undef 以免误报；
  // script setup 里 import 的组件只在模板使用，同样不按未使用变量处理。
  {
    files: ['frontend/**/*.vue'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
    },
  },
];
