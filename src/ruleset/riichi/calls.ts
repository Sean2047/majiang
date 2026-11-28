// src/ruleset/riichi/calls.ts
// TASK-003 CREATES #2 — E1-E3、C5：鸣牌合法性 / 响应窗口裁决 / 多家荣和头跳 / 食い替え
//
// 依据：RULESET_riichi_v0.1.md §6(RS-M) · §3(RS-A1 Chi/Pon/Kan)

// E1 鸣牌合法性（碰 / 大明杠 / 吃）与 E2 响应窗口裁决已下沉 families/mahjong/calls.ts（TASK-057 §1.5，DEC-209 ▢-7：
// 与港式逐行相同），此处同名再导出，调用点不改。食い替え（C5）与头跳（E3）亦于 TASK-064 §1.0 下沉（DEC-238 ②：
// 台式 RT-M3 / RT-W4 是第二个实现），同样在此再导出（ai/ruleKit.ts 经本文件取 kuikaeForbiddenTypes 照旧）。
export {
  ponCandidates,
  daiminkanCandidate,
  chiCandidates,
  distanceFromDiscarder,
  resolveResponsePriority,
  kuikaeForbiddenTypes,
  resolveMultiRon,
} from '../../families/mahjong/calls.js';
export type { MultiRonResolution } from '../../families/mahjong/calls.js';
