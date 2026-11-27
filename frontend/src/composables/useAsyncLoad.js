import { ref, watch } from 'vue';

// 全局内存缓存，key 基于参数序列化，有效期默认 30 秒
const cache = new Map();
const DEFAULT_TTL = 30 * 1000;
const MAX_CACHE_SIZE = 200; // 最大缓存条目数，超出后删除最旧的条目

/**
 * 通用异步加载组合式函数（带短期缓存）
 * @param {Function} fetcher - 异步获取函数，接收参数并返回 Promise
 * @param {import('vue').Ref | import('vue').ComputedRef} paramsRef - 响应式参数数组引用
 * @param {Object} options - 可选配置
 * @param {number} options.ttl - 缓存毫秒数，默认 30000
 * @param {boolean} options.useCache - 是否启用缓存，默认 true
 * @param {Array} options.clearOn - 依赖数组，当变化时清除特定缓存（可选）
 * @returns {{ data, loading, reload, clearCache }}
 */
export function useAsyncLoad(fetcher, paramsRef, options = {}) {
  const { ttl = DEFAULT_TTL, useCache = true, clearOn } = options;
  const data = ref([]);
  const loading = ref(false);

  function getCacheKey(params) {
    return JSON.stringify(params);
  }

  // 清理过期的缓存条目（惰性）
  function cleanupExpired() {
    const now = Date.now();
    for (const [key, entry] of cache.entries()) {
      if (now - entry.timestamp > entry.ttl) {
        cache.delete(key);
      }
    }
  }

  // 当缓存条目过多时，删除最旧的
  function enforceMaxSize() {
    if (cache.size > MAX_CACHE_SIZE) {
      // 按时间戳排序，删除最旧的
      const entries = [...cache.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp);
      const excess = cache.size - MAX_CACHE_SIZE;
      for (let i = 0; i < excess; i++) {
        cache.delete(entries[i][0]);
      }
    }
  }

  let requestSeq = 0;

  async function load(params) {
    const seq = ++requestSeq;
    if (!params || params.some(p => p == null || p === '')) {
      data.value = [];
      return;
    }

    const cacheKey = getCacheKey(params);
    if (useCache) {
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < cached.ttl) {
        data.value = cached.data;
        return;
      } else if (cached) {
        cache.delete(cacheKey);
      }
    }

    loading.value = true;
    try {
      const result = await fetcher(...params);
      if (seq !== requestSeq) return; // 参数已变化，丢弃过期响应
      data.value = result;
      if (useCache) {
        cache.set(cacheKey, { data: result, timestamp: Date.now(), ttl });
        enforceMaxSize();
        cleanupExpired();
      }
    } catch (e) {
      if (seq === requestSeq) data.value = [];
      // 错误已在拦截器处理，这里静默
    } finally {
      if (seq === requestSeq) loading.value = false;
    }
  }

  watch(
    paramsRef,
    (newParams) => {
      load(newParams);
    },
    { immediate: true, deep: true }
  );

  // 如果提供了 clearOn 依赖，则当依赖变化时清除当前参数的缓存
  if (clearOn) {
    watch(
      clearOn,
      () => {
        const key = getCacheKey(paramsRef.value);
        cache.delete(key);
      }
    );
  }

  function clearCache(keyOrParams) {
    if (typeof keyOrParams === 'string') {
      cache.delete(keyOrParams);
    } else if (Array.isArray(keyOrParams)) {
      cache.delete(getCacheKey(keyOrParams));
    }
  }

  return {
    data,
    loading,
    reload: () => load(paramsRef.value),
    clearCache,
  };
}

// 全局清除所有缓存
export function clearAllCache() {
  cache.clear();
}

// 按条件清除缓存（例如根据实例ID）
export function clearCacheByPredicate(predicate) {
  // predicate 接收参数数组，返回布尔值
  for (const [key, entry] of cache.entries()) {
    try {
      const params = JSON.parse(key);
      if (predicate(params)) {
        cache.delete(key);
      }
    } catch {
      // 忽略无法解析的key
    }
  }
}