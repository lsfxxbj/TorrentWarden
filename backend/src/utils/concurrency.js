/**
 * 有限并发地映射数组：worker 从共享游标取任务，结果按输入顺序返回。
 *
 * 用于批量操作下载器时避免两种极端：
 * - 完全串行（N 次往返线性叠加）；
 * - Promise.all 一次性发出 N 个请求压垮下游或触发限流。
 */
export async function mapWithConcurrency(items, mapper, concurrency = 8) {
  if (!items || items.length === 0) return [];

  const results = new Array(items.length);
  let nextIndex = 0;
  let aborted = false;

  const worker = async () => {
    while (!aborted && nextIndex < items.length) {
      const index = nextIndex++;
      try {
        results[index] = await mapper(items[index], index);
      } catch (e) {
        // 首个失败即停止派发新任务；已在途的任务自然收尾，不增加下游负担
        aborted = true;
        throw e;
      }
    }
  };

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
