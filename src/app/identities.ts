// app/identities.ts —— 对手编成：按座位的身份数组（TASK-045 §1.3；ADR-025 C2/C3，ENVIRONMENT EV-3.1，DEC-157 ①）
//
// 身份由 matchSeed 派生（ADR-025 C3：同一 matchSeed 同一批 AI；"重新随机"改的是 seed，由 flow.ts 换种子实现）。
// INV-B7：app 自有一份 mulberry32（不 import src/ai/rng.ts、不用其任何流）；种子 ＝ matchSeed 异或 IDENTITY_SALT——
//   AI 的流用 deriveRoundSeed(matchSeed, 索引) 派生，这里不走那条派生链，两者互不消耗、互不影响。
// 身份不进宿主 init、不进 Worker、不影响人格抽样（ADR-029 ②；AI 不需要知道自己叫什么，INV-A2）。
// 反重复（ADR-025 C2【固定】）：与最近几场任一场的身份集合相同（不论座位）⇒ 用同一实例再抽一次；仍相同则接受，不再抽。
// TASK-099（ADR-034）：本家选了角色（own）时池中去掉该人、抽完把它放进 viewer 位；反重复只比对手座位（比较前双方 viewer 位都遮成 null，F4）。
//   own ＝ null ⇒ 与改前逐项相同（同一随机流、同一池）。观战编成（viewer ＝ null）不传 own。
import { isAiId, ROSTER } from './roster.js';
import type { AiId } from './roster.js';

/** 按座位存放的身份；人类座位为 null 或本家角色（TASK-099；四 AI 观战时全部非空，TASK-047）；非空项两两不同 */
export type Identities = readonly (AiId | null)[];

/** 身份流的种子盐（任取的 32 位常数，只求与 matchSeed 本身不同；不是 STREAM_INDEX 的索引） */
const IDENTITY_SALT = 0x1de7175a;

/** mulberry32（同 src/ai/rng.ts 的算法，独立一份，INV-B7） */
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一次抽取：12 人（own 非空时去掉 own 的 11 人）中不重复取 seatCount − 1 个（部分 Fisher–Yates：floor(r × 剩余数) 取下标、移除），
 *  按座位顺序跳过 viewer 填入，viewer 位放 own；viewer ＝ null（四 AI 观战，TASK-047 F6）⇒ 取 seatCount 个、无空位 */
function drawOnce(next: () => number, seatCount: number, viewer: number | null, own: AiId | null): Identities {
  const pool: AiId[] = ROSTER.map((p) => p.id).filter((id) => id !== own);
  return Array.from({ length: seatCount }, (_, seat) => (seat === viewer ? own : pool.splice(Math.floor(next() * pool.length), 1)[0]!));
}

/** 只留对手座位（viewer 位遮成 null）：反重复的比较口径（TASK-099 F4，ADR-034） */
const opponentsOnly = (ids: Identities, viewer: number | null): Identities => (viewer === null ? ids : ids.map((v, s) => (s === viewer ? null : v)));

/** 两组身份的非空项集合相同（不论座位） */
export function sameSet(a: Identities, b: Identities): boolean {
  const x = a.filter((v) => v !== null);
  const y = new Set(b.filter((v) => v !== null));
  return x.length === y.size && x.every((v) => y.has(v));
}

/** 抽取核心（随机源注入，手算例用）：对手座位与 recent 任一场的对手座位同集合 ⇒ 再抽一次，第二次无条件接受；own ＝ 本家角色（TASK-099） */
export function pickIdentities(next: () => number, seatCount: number, viewer: number | null, recent: readonly Identities[], own: AiId | null = null): Identities {
  const first = drawOnce(next, seatCount, viewer, viewer === null ? null : own);
  const opp = opponentsOnly(first, viewer);
  return recent.some((r) => sameSet(opp, opponentsOnly(r, viewer))) ? drawOnce(next, seatCount, viewer, viewer === null ? null : own) : first;
}

/** 默认编成：纯函数，同输入同输出（ADR-025 C3）。观战传 viewer ＝ null、recent ＝ []（同一 seed 只由 seed 决定，REVIEW-TASK-045 I3） */
export function drawIdentities(matchSeed: number, seatCount: number, viewer: number | null, recent: readonly Identities[], own: AiId | null = null): Identities {
  return pickIdentities(mulberry32(matchSeed ^ IDENTITY_SALT), seatCount, viewer, recent, own);
}

/** 准备屏改选本家角色（TASK-099 §1.1）：只改 viewer 位，不重抽；own 正坐在某对手座位 ⇒ 该座位换成剩余池（12 人去掉 own 与其余对手）里
 *  编号最小的一位（ROSTER 顺序；确定性、不消耗身份流，☑-3）；own ＝ null ⇒ viewer 位置 null、对手不变 */
export function withOwnIdentity(ids: Identities, viewer: number, own: AiId | null): Identities {
  const seat = own === null ? -1 : ids.findIndex((v, s) => s !== viewer && v === own);
  const next = ids.map((v, s) => (s === viewer ? own : v));
  if (seat < 0) return next;
  const free = ROSTER.find((p) => !next.includes(p.id))!;
  return next.map((v, s) => (s === seat ? free.id : v));
}

/** 逐个更换（DEC-157 ⑥）：seat 换成 id；viewer 位、越界、或 id 已坐在其他座位 ⇒ null（不做互换）；观战编成传 viewer ＝ null（四座位都可换） */
export function swapIdentity(ids: Identities, seat: number, id: AiId, viewer: number | null): Identities | null {
  if (seat === viewer || seat < 0 || seat >= ids.length || ids.some((v, s) => s !== seat && v === id)) return null;
  return ids.map((v, s) => (s === seat ? id : v));
}

/** 牌谱 / 存档校验：长度 ＝ seatCount、viewer 位为 null（ownAllowed：null 或已知 AiId——牌谱 v8 / 存档 v7 起，TASK-099）、
 *  其余为已知 AiId 或 null、非空项两两不同；viewer ＝ null（观战牌谱，TASK-047 §1.5）⇒ 每一项都须为已知 AiId */
export function isIdentities(v: unknown, seatCount: number, viewer: number | null, ownAllowed = false): v is Identities {
  if (!Array.isArray(v) || v.length !== seatCount || (viewer !== null && !ownAllowed && v[viewer] !== null)) return false;
  if (!v.every((x) => (x === null && viewer !== null) || isAiId(x))) return false;
  const named = v.filter((x) => x !== null);
  return new Set(named).size === named.length;
}
