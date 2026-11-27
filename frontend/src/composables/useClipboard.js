import { ElMessage } from 'element-plus';

export function useClipboard() {
  const copyText = async (text, label = '内容') => {
    if (!text) {
      ElMessage.warning(`${label}为空`);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      ElMessage.success(`${label}已复制`);
    } catch {
      ElMessage.error('复制失败，请手动复制');
    }
  };
  return { copyText };
}