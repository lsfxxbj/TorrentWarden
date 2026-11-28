import { createApp } from 'vue';
import { createPinia } from 'pinia';
// 组件、图标与组件样式由 unplugin-vue-components 在构建期按需引入（见 vite.config.js），
// 不再 app.use(ElementPlus) 全量注册。
// 命令式 API 不经过组件解析，需显式引入其样式链（内部会级联带上 base.css 等依赖）。
import 'element-plus/es/components/message/style/css.mjs';
import 'element-plus/es/components/message-box/style/css.mjs';
import 'element-plus/es/components/loading/style/css.mjs';
import App from './App.vue';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);

// 全局自定义指令：点击元素外部触发
app.directive('click-outside', {
  mounted(el, binding) {
    el._clickOutsideHandler = (event) => {
      if (!(el === event.target || el.contains(event.target))) {
        binding.value(event);
      }
    };
    document.addEventListener('click', el._clickOutsideHandler);
  },
  unmounted(el) {
    document.removeEventListener('click', el._clickOutsideHandler);
    delete el._clickOutsideHandler;
  },
});

app.mount('#app');
