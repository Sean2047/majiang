// app/canonical.ts —— 与键序无关的规范 JSON（REVIEW-TASK-042 W1，DEC-146）
//
// 存档导出按键名排序（逐字节稳定），引擎/构造函数产出的对象键序不是字母序；
// 凡"导出再读回的数据"与"当场重建的数据"比较，都须先规范化，否则数据相同也判不等。
// save.ts（导出）与 matchFlow.ts（继续对局的重建校验）共用这一处，避免两边口径漂移。

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 递归按键名排序（数组保持元素顺序） */
export function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
}

/** 键序无关的 JSON 文本：两个值数据相同 ⇔ 文本相同 */
export const canonicalJson = (v: unknown, indent?: number): string => JSON.stringify(sortKeys(v), null, indent);
