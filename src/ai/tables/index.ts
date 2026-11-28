// src/ai/tables/index.ts —— 自举表组登记（TASK-038 §1.4）。★ 由 scripts/bootstrap.mjs fit / derive-rd1 子命令重写，勿手改。
//   每轮生成一个 b{k}.data.ts 并在此登记；未登记的表组名在 decide 入口抛错（tableSet.ts）。b3r ＝ b3 + rd1 格 T2（TASK-039 §1.2）。

import type { TableSetData } from './types.js';
import { TABLE_SET_B1 } from './b1.data.js';
import { TABLE_SET_B2 } from './b2.data.js';
import { TABLE_SET_B3 } from './b3.data.js';
import { TABLE_SET_B3R } from './b3r.data.js';

export const GENERATED_TABLE_SETS: Readonly<Partial<Record<'b1' | 'b2' | 'b3' | 'b3r', TableSetData>>> = { b1: TABLE_SET_B1, b2: TABLE_SET_B2, b3: TABLE_SET_B3, b3r: TABLE_SET_B3R };
