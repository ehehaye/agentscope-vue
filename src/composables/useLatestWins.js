/**
 * 最新优先：连续调用时只有最后一次的结果有效，回调用末尾传入的 `isLatest()` 丢弃过期结果。
 *
 * @param {(...args: any[]) => any} fn 被包装的函数，末尾额外收到 isLatest
 * @returns {(...args: any[]) => any} 同签名函数
 */
export function useLatestWins(fn) {
  let seq = 0;

  return function (...args) {
    const token = ++seq;
    return fn.apply(this, [...args, () => token === seq]);
  };
}
