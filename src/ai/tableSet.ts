// src/ai/tableSet.ts —— 表组：discardModel 'ev' 读的 {T1, T2, L, 振听因子 f} 一组（TASK-038 §1.4）
//
// 'default' ＝ 现行（T1 v1 E2 + dangerModel 选的 T2 + 手工 LOSS_BY_OPP，无振听因子）——ev.ts 不经本模块，行为逐位不变。
// 'b{k}' ＝ 第 k 轮自举的生成表（tables/b{k}.data.ts，经 tables/index.ts 登记）；T2 四个对手状态整格（v1 布局，含字牌可见张数维）。
// 'b3r'（TASK-039 §1.2）＝ b3 + rd1 格 T2（dangerRd1）：ev 按 readDepth 选格（1 ⇒ dangerRd1，2 ⇒ danger）。
// 生成表在模块加载时一次性展开为 DangerModel，之后只读（decide 无模块级可变状态）。

import { OPP_STATE_COUNT, OppState } from './dangerTable.js';
import type { DangerModel } from './dangerTable.v1.js';
import { GENERATED_TABLE_SETS } from './tables/index.js';
import type { TableSetData } from './tables/types.js';

export type { TableSetData };

export const TABLE_SET_NAMES = ['default', 'b1', 'b2', 'b3', 'b3r'] as const;
export type TableSetName = (typeof TABLE_SET_NAMES)[number];

/** ev 读的一组表（只有生成表组；'default' 不构造本对象） */
export interface TableSet {
  readonly agari: Float32Array;
  readonly danger: DangerModel;
  /** readDepth 1 读的 T2（TASK-039 §1.2：非现物三档合并重拟合）；缺省 ⇒ 与 danger 相同 */
  readonly dangerRd1?: DangerModel;
  readonly loss: Readonly<Record<OppState, number>>;
  readonly furitenFactor: number;
}

function dangerModelOf(table: Float32Array): DangerModel {
  return { table, seenAware: true, maxSingle: table.reduce((m, x) => (x > m ? x : m), 0) };
}

function expand(d: TableSetData): TableSet {
  if (d.loss.length !== OPP_STATE_COUNT) throw new Error(`tableSet: loss 长度 ${d.loss.length} ≠ ${OPP_STATE_COUNT}`);
  const loss = { [OppState.Riichi]: d.loss[OppState.Riichi], [OppState.Melds2]: d.loss[OppState.Melds2], [OppState.Melds1]: d.loss[OppState.Melds1], [OppState.Closed]: d.loss[OppState.Closed] };
  return { agari: d.agari, danger: dangerModelOf(d.danger), ...(d.dangerRd1 ? { dangerRd1: dangerModelOf(d.dangerRd1) } : {}), loss, furitenFactor: d.furitenFactor };
}

const EXPANDED: ReadonlyMap<string, TableSet> = new Map(Object.entries(GENERATED_TABLE_SETS).flatMap(([k, d]) => (d ? [[k, expand(d)] as const] : [])));

export function isTableSetName(x: unknown): x is TableSetName {
  return typeof x === 'string' && (TABLE_SET_NAMES as readonly string[]).includes(x);
}

/** 生成表组；'default'/缺省 ⇒ undefined（ev 走现行表）；未生成 ⇒ 抛错 */
export function generatedTableSet(name: TableSetName | undefined): TableSet | undefined {
  if (name === undefined || name === 'default') return undefined;
  const t = EXPANDED.get(name);
  if (t === undefined) throw new Error(`tableSet ${name} 尚未生成（src/ai/tables/index.ts 未登记）`);
  return t;
}
