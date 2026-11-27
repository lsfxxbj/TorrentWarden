import { ref, computed, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { useInstancesStore } from '../stores/instances';
import { useTorrentsStore } from '../stores/torrents';

/**
 * 「按实例分组的批量种子操作」公共逻辑。
 * 聚合视图(__all__)按种子自身 instanceId 分组；单实例视图沿用下拉选中的目标实例。
 *
 * @param {Object} options
 * @param {Function} options.isVisible - 弹窗可见性 getter，如 () => props.visible
 * @param {Function} [options.reset] - 每次打开弹窗时额外的字段重置
 */
export function useScopedTorrentAction({ isVisible, reset } = {}) {
  const instancesStore = useInstancesStore();
  const torrentsStore = useTorrentsStore();

  const targetInstanceId = ref('');
  const scope = ref('selected');
  const submitting = ref(false);

  const isAllView = computed(() => instancesStore.currentId === '__all__');

  // 计数与实际提交同源，避免 selectedKeys 数量与去重后 hash 数量不一致
  const targets = computed(() => {
    if (scope.value === 'selected') {
      const keys = new Set(torrentsStore.selectedKeys);
      return torrentsStore.list.filter(t => keys.has(t.uniqueKey || `${t.instanceId}:${t.hash}`));
    }
    if (scope.value === 'filtered') return torrentsStore.filteredList;
    return torrentsStore.list;
  });

  const affectedCount = computed(() => targets.value.length);

  watch(isVisible, (open) => {
    if (!open) return;
    targetInstanceId.value = isAllView.value ? '' : instancesStore.currentId;
    scope.value = 'selected';
    reset?.();
  });

  function groupByInstance() {
    const groups = new Map();
    for (const t of targets.value) {
      const instanceId = isAllView.value ? t.instanceId : (targetInstanceId.value || t.instanceId);
      if (!instanceId) continue;
      if (!groups.has(instanceId)) groups.set(instanceId, new Set());
      groups.get(instanceId).add(t.hash);
    }
    return groups;
  }

  /**
   * @param {Function} validate - 返回错误提示字符串，或 null 表示通过
   * @param {Function} call - (instanceId, hashes) => Promise
   * @param {string} successText - 成功提示前缀（自动补实例数）
   * @param {string} emptyText - 无可操作种子时的提示
   * @param {Function} onSuccess - 成功后回调（通常用于关闭弹窗）
   */
  async function execute({ validate, call, successText, emptyText, onSuccess }) {
    const error = validate?.();
    if (error) return ElMessage.warning(error);

    const groups = groupByInstance();
    if (groups.size === 0) return ElMessage.warning(emptyText || '没有可操作的种子');

    submitting.value = true;
    try {
      for (const [instanceId, hashSet] of groups.entries()) {
        await call(instanceId, [...hashSet]);
      }
      ElMessage.success(`${successText}（${groups.size} 个实例）`);
      onSuccess?.();
      await torrentsStore.fetchTorrents(instancesStore.currentId, true, true);
    } catch (e) {
      // 错误已由拦截器处理
    } finally {
      submitting.value = false;
    }
  }

  return {
    instancesStore,
    targetInstanceId,
    scope,
    submitting,
    isAllView,
    affectedCount,
    execute,
  };
}
