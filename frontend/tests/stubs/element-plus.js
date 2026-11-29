// 测试替身：store 只调用命令式 API，不需要真实组件与样式。
export const ElMessage = {
  success() {},
  warning() {},
  error() {},
  info() {},
};

export const ElMessageBox = {
  confirm() {},
  alert() {},
};
