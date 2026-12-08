/**
 * 有限并发地映射数组：worker 从共享游标取任务，结果按输入顺序返回。
 *
 * 用于批量操作下载器时避免两种极端：
 * - 完全串行（N 次往返线性叠加）；
 * - Promise.all 一次性发出 N 个请求压垮下游或触发限流。
 */

/**
 * 有限并发地执行所有任务，**不因单个失败提前返回**：等待全部在途任务收尾后，
 * 一次性返回成功 / 失败明细。批量写操作里「首个失败即返回」会让调用方以为
 * 整体失败，但在途的写其实仍在下载器上生效，重试又会造成重复写；用这个变体
 * 可以让上层精确知道哪些已成功、哪些失败需要重试。
 *
 * @returns {Promise<{ results: Array, succeeded: Array<{index, item, value}>, failed: Array<{index, item, error}> }>}
 */
export async function mapWithConcurrencySettled(items, mapper, concurrency = 8) {
  if (!items || items.length === 0) return { results: [], succeeded: [], failed: [] };

  const results = new Array(items.length);
  const succeeded = [];
  const failed = [];
  let nextIndex = 0;
  let aborted = false;

  const worker = async () => {
    while (!aborted && nextIndex < items.length) {
      const index = nextIndex++;
      try {
        const value = await mapper(items[index], index);
        results[index] = value;
        succeeded.push({ index, item: items[index], value });
      } catch (e) {
        // 记录每个失败并停止派发新任务；这里不抛出，让其它在途任务
        // 通过 allSettled 全部收尾后再统一报告，避免「已报告失败但写仍在飞」。
        failed.push({ index, item: items[index], error: e });
        aborted = true;
      }
    }
  };

  const workerCount = Math.min(concurrency, items.length);
  await Promise.allSettled(Array.from({ length: workerCount }, () => worker()));
  // 保持与输入顺序一致，便于上层按索引定位
  succeeded.sort((a, b) => a.index - b.index);
  failed.sort((a, b) => a.index - b.index);
  return { results, succeeded, failed };
}

/**
 * 保持原有返回契约（成功返回结果数组、失败抛出）的包装：
 * 失败时错误对象额外携带 succeeded / failed / partialResults 明细，
 * 让调用方知道部分写入已经生效，不必盲目整批重试。
 */
export async function mapWithConcurrency(items, mapper, concurrency = 8) {
  const { results, succeeded, failed } = await mapWithConcurrencySettled(items, mapper, concurrency);
  if (failed.length === 0) return results;

  const first = failed[0].error;
  const err = new Error(
    `${failed.length} 个任务失败（成功 ${succeeded.length} / 共 ${items.length}）：${first?.message || first}`
  );
  err.cause = first;
  err.succeeded = succeeded;
  err.failed = failed;
  err.partialResults = results;
  throw err;
}
