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
      // 并行提交并汇总结果：部分实例失败时也要给出明确提示，
      // 且只要有任意成功就刷新数据，避免 UI 与下载器状态不一致。
      const entries = [...groups.entries()];
      const results = await Promise.allSettled(
        entries.map(([instanceId, hashSet]) => call(instanceId, [...hashSet]))
      );
      const succeeded = results.filter(r => r.status === 'fulfilled').length;
      const failed = results.length - succeeded;
      if (succeeded === 0) {
        ElMessage.error(`${successText}失败：全部 ${failed} 个实例均未成功`);
        return;
      }
      if (failed > 0) {
        const failedIds = entries
          .filter((_, i) => results[i].status === 'rejected')
          .map(([instanceId]) => instanceId);
        ElMessage.warning(`${successText}：${succeeded} 个实例成功，${failed} 个失败（${failedIds.join('、')}）`);
      } else {
        ElMessage.success(`${successText}（${succeeded} 个实例）`);
      }
      onSuccess?.();
      await torrentsStore.fetchTorrents(instancesStore.currentId, true, true);
    } catch (e) {
      ElMessage.error('操作失败，请稍后重试');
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
