import { onBeforeUnmount } from 'vue';

/**
 * 通用拖拽调整尺寸组合式函数
 * @param {Object} options
 * @param {string} options.containerSelector - 容器元素选择器
 * @param {string} options.direction - 'horizontal' | 'vertical'
 * @param {Function} options.onResize - 调整回调，参数为计算后的尺寸
 * @param {number} options.minSize - 最小尺寸
 * @param {number} options.maxRatio - 最大尺寸占容器比例（0-1），可选
 * @returns {{ startResize: Function }}
 */
export function useResizable({ containerSelector, direction, onResize, minSize, maxRatio = null }) {
  let isResizing = false;
  let rafId = null;

  function handleMouseMove(event) {
    if (!isResizing) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      const container = document.querySelector(containerSelector);
      if (!container) return;
      const rect = container.getBoundingClientRect();

      let newSize;
      let maxSize;

      if (direction === 'horizontal') {
        newSize = event.clientX - rect.left;
        maxSize = maxRatio ? rect.width * maxRatio : rect.width;
      } else {
        newSize = rect.bottom - event.clientY;
        maxSize = rect.height;
      }

      if (newSize >= minSize && newSize <= maxSize) {
        onResize(newSize);
      }
    });
  }

  function stopResize() {
    isResizing = false;
    if (rafId) cancelAnimationFrame(rafId);
    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('mouseup', stopResize);
  }

  function startResize(event) {
    isResizing = true;
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', stopResize);
    event.preventDefault();
  }

  onBeforeUnmount(stopResize);

  return { startResize };
}