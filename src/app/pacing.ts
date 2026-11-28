// app/pacing.ts —— PacingPolicy 最小实现（TASK-043 §1.2；ENVIRONMENT EV-5.2 勘误版）：只算延迟、只调度回调
//
// 演出速度三档＝ AI 思考延迟的三个区间（渲染器没有动画可跳过，TASK-043 F2）；结算自动前进是另一个开关。
// 延迟取值是确定性散列（Knuth 乘法散列：决策序号 × 2654435761 + matchSeed），不消耗任何随机流（INV-B7）。
// INV-B11（节奏不影响 δ）的结构约束：本模块不得引用 src/ 下除 platform 以外的任何模块（depcruise pacing-is-schedule-only）——
// 它读不到局面、也改不了对局，只能被 matchFlow 在调度点调用。比对测试见 pacing.heavy.test.ts。

export type PacingSpeed = 'skip' | 'fast' | 'normal';

export interface PacingPolicy {
  readonly speed: PacingSpeed;
  /** 局末结算画面停 AUTO_ADVANCE_MS 后自动进入下一局（末局除外） */
  readonly autoAdvance: boolean;
}

/** 缺省（DEC-147 ▢-6）：正常档、自动前进关 */
export const DEFAULT_PACING: PacingPolicy = { speed: 'normal', autoAdvance: false };
/** 不注入节奏时 matchFlow 的行为（＝ TASK-043 之前：AI 连续推进、局末等点击） */
export const NO_PACING: PacingPolicy = { speed: 'skip', autoAdvance: false };

export const PACING_SPEEDS: readonly PacingSpeed[] = ['skip', 'fast', 'normal'];

/** AI 思考延迟区间 [min, max] ms（mockup node2b；DEC-147 ▢-2） */
export const DELAY_RANGE: Readonly<Record<PacingSpeed, readonly [min: number, max: number]>> = {
  skip: [0, 0],
  fast: [100, 300],
  normal: [200, 800],
};

/** 结算自动前进的等待（DEC-147 ▢-4） */
export const AUTO_ADVANCE_MS = 3000;

const GOLDEN = 2654435761;
const UINT32_RANGE = 2 ** 32;

/** 第 index 个决策（本场 trail 长度）的延迟：min + round((max − min) · frac)，frac ＝ ((index · 2654435761 + matchSeed) mod 2³²) / 2³² */
export function delayOf(speed: PacingSpeed, matchSeed: number, index: number): number {
  const [min, max] = DELAY_RANGE[speed];
  if (max === min) return min;
  const frac = ((index * GOLDEN + matchSeed) % UINT32_RANGE) / UINT32_RANGE;
  return min + Math.round((max - min) * frac);
}

export const isPacingSpeed = (v: unknown): v is PacingSpeed => PACING_SPEEDS.includes(v as PacingSpeed);

/** 调度一次回调，返回取消函数（生产＝setTimeout；测试注入假时钟） */
export type Schedule = (fn: () => void, ms: number) => () => void;

export const timerSchedule: Schedule = (fn, ms) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};
