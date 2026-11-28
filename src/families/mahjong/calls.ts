// src/families/mahjong/calls.ts —— 鸣牌候选、杠副露构造、响应窗口优先级与打牌候选（TASK-057 §1.5，DEC-209 ▢-7）
//
// 原在 src/ruleset/riichi/calls.ts / kan.ts / mappings.ts（TASK-003）；港式一局引擎逐行相同地要用，
// 按"只下沉逐行相同的辅助"（DEC-181 ⑥）移到本层，函数体逐字搬运。立直原处保留同名再导出，调用点不改。
// [TASK-064 §1.0，DEC-238 ②] 食い替え禁打（kuikaeForbiddenTypes）、鸣后须有牌可打（callLeavesLegalDiscard）与头跳
// （resolveMultiRon）原为立直专属；台式 RT-M3（吃碰后禁打）/ RT-W4（截胡）是第二个实现，同样逐字下沉、立直原处再导出。
// 立直后暗杠、岭上补牌与杠宝牌仍是立直专属，不在本文件。

import { TileId, TileType, TILES_PER_KIND, typeOf, isRedTileId, suitOf, Suit } from './types.js';
import { Seat } from '../../platform/seat.js';
import { MahjongState, Meld as StateMeld, ActionEnvelope } from './state.js';
import { Action, MeldKind as EventMeldKind } from './actions.js';

// ─────────────────────────────────────────────────────────────────────────
// 具体 TileId 组合枚举 —— 赤五 vs 普通五是策略选择（DM-2.2），只在"是否含赤牌"上去重，
// 同为普通牌的实例互相不区分（枚举 4 选 2 的全部普通组合对 σ 没有额外信息量，属过度设计）
// ─────────────────────────────────────────────────────────────────────────

function instancesOfType(hand: readonly TileId[], type: TileType): TileId[] {
  return hand.filter((id) => typeOf(id) === type);
}

/** 从 hand 中选出 `count` 个给定类型的具体实例，按"是否含赤牌"枚举不同组合（至多 2 种） */
function chooseInstances(hand: readonly TileId[], type: TileType, count: number): TileId[][] {
  const all = instancesOfType(hand, type);
  if (all.length < count) return [];
  const reds = all.filter(isRedTileId);
  const normals = all.filter((id) => !isRedTileId(id));
  const out: TileId[][] = [];
  if (normals.length >= count) out.push(normals.slice(0, count));
  if (reds.length >= 1 && normals.length >= count - 1) out.push([reds[0], ...normals.slice(0, count - 1)]);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// 鸣牌合法性（RS-M1 / RH-M1）
// ─────────────────────────────────────────────────────────────────────────

/** [RS-M1] 碰：任意家，手中同种 ≥2 张 */
export function ponCandidates(hand: readonly TileId[], discardedTile: TileId): Action[] {
  const type = typeOf(discardedTile);
  return chooseInstances(hand, type, 2).map((tiles) => ({
    t: 'Pon' as const,
    tiles: [tiles[0], tiles[1]] as const,
  }));
}

/** [RS-M1] 大明杠：任意家，手中同种 ≥3 张（触发方式与 Pon 同源——响应他家打牌） */
export function daiminkanCandidate(hand: readonly TileId[], discardedTile: TileId): Action | null {
  const type = typeOf(discardedTile);
  if (instancesOfType(hand, type).length < 3) return null;
  return { t: 'Kan', kind: 'open', tile: type };
}

/** [RS-M1] 吃：仅上家（discarder 的下家，即 (discarder+1)%seatCount），手中有构成顺子的两张。
 *  字牌/风牌不能组顺子（RS-T1），本函数对字牌类型直接返回空。 */
export function chiCandidates(
  hand: readonly TileId[],
  discardedTile: TileId,
  responder: Seat,
  discarder: Seat,
  seatCount: number
): Action[] {
  if (responder !== (discarder + 1) % seatCount) return [];
  const dt = typeOf(discardedTile);
  if (suitOf(dt) === Suit.Wind || suitOf(dt) === Suit.Dragon) return [];

  const suitBase = Math.floor(dt / 9) * 9;
  const rank = dt - suitBase; // 0-8

  const out: Action[] = [];
  // 三种可能的搭子位置：dt 在低/中/高
  const combos: [number, number][] = [];
  if (rank >= 2) combos.push([dt - 2, dt - 1]); // dt 是高位：需要 dt-2, dt-1
  if (rank >= 1 && rank <= 7) combos.push([dt - 1, dt + 1]); // dt 是中位
  if (rank <= 6) combos.push([dt + 1, dt + 2]); // dt 是低位：需要 dt+1, dt+2

  for (const [a, b] of combos) {
    for (const ia of chooseInstances(hand, a, 1)) {
      for (const ib of chooseInstances(hand, b, 1)) {
        out.push({ t: 'Chi', tiles: [ia[0], ib[0]] });
      }
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// 响应窗口裁决（RS-M3 / RH-M2）—— Ron > Pon/Kan > Chi；同级按逆时针距打牌者最近
// ─────────────────────────────────────────────────────────────────────────

/** 座位到打牌者的"下家方向"距离，1..seatCount-1；用于同级优先级与头跳裁决（E2/E3 共用） */
export function distanceFromDiscarder(seat: Seat, discarder: Seat, seatCount: number): number {
  return (seat - discarder + seatCount) % seatCount;
}

function priorityTier(action: Action): number {
  // 数字越小优先级越高
  if (action.t === 'Ron') return 0;
  if (action.t === 'Pon' || action.t === 'Kan') return 1;
  if (action.t === 'Chi') return 2;
  return 99; // Pass 不参与裁决
}

/**
 * [RS-M3] 从一个已全部到齐（pending 已清空）的响应窗口声明集合中裁决唯一胜出者。
 * 返回 null 表示全员 Pass（含"没有 Ron 声明"的情形——多家 Ron 的特殊处理见 E3，不走本函数，
 * 调用方须先把 declared 中的多个 Ron 项抽出交给 resolveMultiRon，本函数只处理"至多一个 Ron"的情形）。
 */
export function resolveResponsePriority(
  declared: readonly ActionEnvelope[],
  discarder: Seat,
  seatCount: number
): ActionEnvelope | null {
  const candidates = declared.filter((e) => e.action.t !== 'Pass');
  if (candidates.length === 0) return null;
  let best: ActionEnvelope | null = null;
  let bestTier = Infinity;
  let bestDist = Infinity;
  for (const e of candidates) {
    const tier = priorityTier(e.action);
    const dist = distanceFromDiscarder(e.seat, discarder, seatCount);
    if (tier < bestTier || (tier === bestTier && dist < bestDist)) {
      best = e;
      bestTier = tier;
      bestDist = dist;
    }
  }
  return best;
}

/** 响应窗口的固定座位集合（DEC-031：不按 L 过滤）——除 exclude 外仍在局的座位；Respond 与 Chankan 共用 */
export function pendingSeatsExcluding(state: MahjongState<unknown, unknown>, exclude: Seat): Seat[] {
  const out: Seat[] = [];
  for (let s = 0; s < state.hands.length; s++) {
    if (s === exclude) continue;
    if (state.finished[s]) continue;
    out.push(s);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// 三类杠（RS-K1 / RH-K1）的合法性与副露构造（不含补牌来源——立直岭上 / 港式牌墙尾各在规则集内）
// ─────────────────────────────────────────────────────────────────────────

/** [RS-K1] 暗杠：手中同种 4 张 */
export function canAnkan(hand: readonly TileId[], type: TileType): boolean {
  return hand.filter((id) => typeOf(id) === type).length === TILES_PER_KIND;
}

/** [RS-K1] 加杠：已有该种的碰副露 + 手中第 4 张。返回那个待升级的 Pon Meld，找不到则 null */
export function findPonForKakan(hand: readonly TileId[], melds: readonly StateMeld[], type: TileType): StateMeld | null {
  const pon = melds.find((m) => m.kind === 'pon' && typeOf(m.tiles[0]) === type);
  if (!pon) return null;
  if (!hand.some((id) => typeOf(id) === type)) return null;
  return pon;
}

export function buildAnkanMeld(type: TileType, tiles: readonly TileId[]): StateMeld {
  return { kind: 'kan', concealed: true, tiles: [...tiles], fromSeat: null, calledTile: null, addedTile: null };
}

export function buildDaiminkanMeld(type: TileType, ownTiles: readonly TileId[], calledTile: TileId, fromSeat: Seat): StateMeld {
  return { kind: 'kan', concealed: false, tiles: [...ownTiles, calledTile], fromSeat, calledTile, addedTile: null };
}

/** 加杠：把已有的碰副露原地升级为杠（fromSeat/calledTile 沿用碰时的来源，addedTile 记录新加的那张） */
export function upgradeToKakan(pon: StateMeld, addedTile: TileId): StateMeld {
  return { ...pon, kind: 'kan', tiles: [...pon.tiles, addedTile], addedTile };
}

/**
 * [TASK-005，TD-A24 子问题②] `upgradeToKakan` 的逆操作——抢杠荣和成立后，被抢的加杠视为
 * 从未真正完成（RS-K2 #4），须还原回碰，不能让终局状态里出现一个"被抢却仍显示已成立"的杠。
 * 仅处理加杠（kakan）被抢的情形；暗杠被抢（国士例外，`TD-A12`）的还原语义不同（整个杠 meld
 * 消失、3 张退回暗手，而非降级为 pon），不在本函数范围内。
 */
export function downgradeKakan(meld: StateMeld): StateMeld {
  return { ...meld, kind: 'pon', tiles: meld.tiles.slice(0, -1), addedTile: null };
}

// ─────────────────────────────────────────────────────────────────────────
// 打牌候选与副露种类（事件 / HandWinner 用）
// ─────────────────────────────────────────────────────────────────────────

/** 去重：同类型 + 是否含赤牌 的每种组合只取一个代表实例（赤五 vs 普通五是真实的策略分歧，其余互相不区分） */
export function distinctDiscardCandidates(hand: readonly TileId[]): TileId[] {
  const seen = new Set<string>();
  const out: TileId[] = [];
  for (const id of hand) {
    const key = `${typeOf(id)}:${isRedTileId(id)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }
  return out;
}

export function meldKindOf(m: StateMeld): EventMeldKind {
  if (m.kind === 'pon') return 'pon';
  if (m.kind === 'chi') return 'chi';
  if (m.concealed) return 'kanClosed';
  return m.addedTile !== null ? 'kanAdded' : 'kanOpen';
}

// ─────────────────────────────────────────────────────────────────────────
// 鸣后禁打与多家荣和头跳（原 ruleset/riichi/calls.ts C5 / E3 与 mappings.ts；TASK-064 §1.0 下沉，函数体逐字）
// ─────────────────────────────────────────────────────────────────────────

/**
 * [RS-M2] 刚形成的副露（碰/吃）所禁止的打牌类型集合。
 * 碰：不得打出与所碰同种的牌。
 * 吃：不得打出与被吃牌"同一意义"的牌——calledTile 本身的类型；若被吃牌在搭子中处于
 * 两端之一（両面形态），另一端（筋）也禁止；处于中间（嵌张）则只禁本身，无筋牵连。
 * 杠不受本规则约束（RS-M2 原文只提吃/碰）。
 */
export function kuikaeForbiddenTypes(meld: StateMeld): TileType[] {
  if (meld.kind === 'pon') {
    return [typeOf(meld.tiles[0])];
  }
  if (meld.kind !== 'chi' || meld.calledTile === null) return [];

  const calledType = typeOf(meld.calledTile);
  const types = meld.tiles.map(typeOf).sort((a, b) => a - b); // [a, a+1, a+2]
  const [a, , c] = types;
  const suitBase = Math.floor(a / 9) * 9;
  const suitTop = suitBase + 8;

  if (calledType === a) {
    // 被吃牌是低位端：筋在高端外侧 a+3（同花色内才有效）
    const sujiHigh = a + 3;
    return sujiHigh <= suitTop ? [calledType, sujiHigh] : [calledType];
  }
  if (calledType === c) {
    // 被吃牌是高位端：筋在低端外侧 a-1
    const sujiLow = a - 1;
    return sujiLow >= suitBase ? [calledType, sujiLow] : [calledType];
  }
  // 被吃牌是中间位（嵌张吃）：只禁本身
  return [calledType];
}

/**
 * [RS-M2][M4] `Discard` 是打牌者唯一的强制动作，"轮到自己出牌"的局面 `L` 必须且只能返回
 * 非空的 Discard 集合——`legalActionsAct` 的鸣牌后打牌分支（`phase.drawn===null`）按
 * `kuikaeForbiddenTypes` 过滤候选，若某个 Pon/Chi 候选形成的副露会让食い替え禁牌覆盖
 * 打牌者剩余的全部手牌，接下来就没有牌可打——这不是一个应该在打牌阶段才撞上空候选集的
 * 局面，而是这个 Pon/Chi 候选本身在这里就不该被提供（TASK-012 批量自对局撞见：四次吃牌后
 * 仅剩的对子恰好落在第四次吃的食い替え禁牌里）。检查点因此放在候选生成侧，与
 * `kanCandidatesAfterDraw` 的 `wallRemaining` 检查同一模式。
 */
export function callLeavesLegalDiscard(
  hand: readonly TileId[],
  action: Extract<Action, { t: 'Pon' | 'Chi' }>,
  discardedTile: TileId,
  discarder: Seat
): boolean {
  const meld: StateMeld = {
    kind: action.t === 'Pon' ? 'pon' : 'chi',
    concealed: false,
    tiles: [...action.tiles, discardedTile],
    fromSeat: discarder,
    calledTile: discardedTile,
    addedTile: null,
  };
  const remaining = hand.filter((id) => !action.tiles.includes(id));
  const forbidden = new Set(kuikaeForbiddenTypes(meld));
  return remaining.some((id) => !forbidden.has(typeOf(id)));
}

export interface MultiRonResolution {
  winners: Seat[];
  /** headBump 下未当选的荣和声明——触发振听（RS-M4：其余视为放弃且触发振听） */
  furitenLosers: Seat[];
}

/**
 * [RS-M4][TASK-007：本函数结构性地实现 `RuleConfig.multiRon === 'headBump'` 这一唯一已实现
 * 取值；'double'/'triple' 在 `init()` 内显式抛错，本函数不接 config 参数] ronSeats 长度 ≥3
 * 的情形不在本函数处理——三家同时可和直接流局（RS-D2 三家和了，与 multiRon 配置无关），
 * 由调用方在调用本函数前先检查 ronSeats.length >= 3 并转交 abortiveDraws.ts 的 checkSanchahou。
 * [TASK-064] 台式截胡（RT-W4）无三家和了流局，任意家数都只取放枪者下家起最近一家。
 */
export function resolveMultiRon(ronSeats: readonly Seat[], discarder: Seat, seatCount: number): MultiRonResolution {
  if (ronSeats.length <= 1) return { winners: [...ronSeats], furitenLosers: [] };
  const sorted = [...ronSeats].sort(
    (a, b) => distanceFromDiscarder(a, discarder, seatCount) - distanceFromDiscarder(b, discarder, seatCount)
  );
  const winner = sorted[0];
  return { winners: [winner], furitenLosers: sorted.slice(1) };
}
