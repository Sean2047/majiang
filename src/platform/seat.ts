// src/platform/seat.ts
// 迁自 src/core/types.ts（TASK-001a 目录物理拆分，DEC-039）：DATA_MODEL §10 把 Seat 归 src/platform/。
// ★ 本文件受 INV-A1 扫描（scripts/scan-platform-purity.mjs），注释同样不得出现游戏专有概念。

/**
 * [DATA_MODEL_v0.4.md DM-4.1] 0–(seatCount-1)，不硬编码为 4（INV-D1）。
 * 座位是跨游戏的基础别名：动作、事件与局面状态都要用它，放在平台层可避免循环 import。
 */
export type Seat = number;
