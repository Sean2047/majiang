// src/ai/tables/index.browser.ts —— 浏览器构建用的表组登记（TASK-044 §1.5，DEC-150 ▢-2）。vite.config.mjs 以 resolve.alias 替换 tables/index.ts。
//   浏览器运行期只读 'default'（不经登记表）与 'b3r'（AI_BEHAVIORS s6b-039-1，旧牌谱重放）；b1/b2 只供 headless 复现 TASK-038，不进浏览器包。
//   b3 不单独登记但随 b3r 进包（b3r.data.ts 复用 TABLE_SET_B3 对象，F1）。tsc 构建（dist/）与测试照用完整版 index.ts。

import type { TableSetData } from './types.js';
import { TABLE_SET_B3R } from './b3r.data.js';

export const GENERATED_TABLE_SETS: Readonly<Partial<Record<'b1' | 'b2' | 'b3' | 'b3r', TableSetData>>> = { b3r: TABLE_SET_B3R };
