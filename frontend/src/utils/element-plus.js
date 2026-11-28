// 命令式 API 的统一出口。
// 直接 `from 'element-plus'` 会命中整包入口 es/index.mjs，实测无法被 tree-shake
// （只引一个 ElMessage 也会把全部组件打进产物）。这里改成具体组件目录；
// vite.config.js 用精确 alias 把业务代码里的裸包名重定向到本文件。
export { ElMessage } from 'element-plus/es/components/message/index.mjs';
export { ElMessageBox } from 'element-plus/es/components/message-box/index.mjs';
