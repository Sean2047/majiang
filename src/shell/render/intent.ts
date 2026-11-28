// shell/render/intent.ts —— 操作条状态机（纯函数，node 可测，TASK-019 §1.2）
//
// 本任务的判据核心：操作条哪些槽亮、点了发什么 Action，只由 legalActions 决定（mockup 注记 3：
// 大部分是灰的，这是 L 的可视化，不是未完成）。永不产出不在 legalActions 内的 Action（DoD 3 性质测试）。
// 无 DOM、无定时器、无引擎导入；类型只经 model/。
// TASK-059 §1.4：可省略的槽（桌面样式 omitSlots；其余槽位置不变）；"花糊"槽名——L 含 Tsumo 且不含任何 Discard 时自摸槽显示"花糊"
//   （只看合法动作，不认规则集；立直的自摸机会恒伴随打牌，此组合不出现）。
// TASK-081：redFives 为假（港式 / 台式样式）时，只差赤牌的吃 / 碰候选合并为一个（mergeRedVariants）；controlsOf 与 applyClick
//   须传同一个值，候选序号才对得上。
// TASK-075 §1.3：局前两步（L 全为 SwapThree / 全为 DeclareVoid）另走一支——换三张：点手牌选中 / 取消（只能选同门、至多三张），
//   "换出"槽只在所选三张按牌种多重集恰为 L 中某一项时亮，按下提交 L 里那一项（引用相等，不自造动作）；定缺：三门三个槽（带本家该门张数），
//   点即提交。这一支要本家手牌（hand 参数：可选的牌、各门张数）；其余输入下输出逐字不变。
// TASK-101 ☑-5：同种牌任一张可打——规则集的打牌候选每种只给手里第一张（L 的既有口径，不改）；界面让手里与某合法 Discard 同键的每一张都可点，
//   点哪一张都提交该键的那个 Discard（仍取自 legal）。键 ＝ redFives 为真时"牌种 ＋ 是否赤牌"，否则牌种（discardKey，与 mergeRedVariants 同口径）。
import { isRedTileId, typeOf } from '../model/index.js';
import type { Action, TileId, TileType } from '../model/index.js';
import { faceText, suitWord, typeText } from './face.js';
import { text } from '../text/index.js';

export type SlotId = 'chi' | 'pon' | 'kan' | 'riichi' | 'tsumo' | 'ron' | 'pass' | 'abort' | 'swap' | 'void0' | 'void1' | 'void2';
export type ExpandableSlot = 'chi' | 'pon' | 'kan';

/** 固定顺序同 mockup：吃·碰·杠·立直·自摸·和·跳过；abort（九种九牌）不在 mockup 七槽内，仅当 L 含它时追加第八槽 */
const BASE_SLOTS: readonly SlotId[] = ['chi', 'pon', 'kan', 'riichi', 'tsumo', 'ron', 'pass'];
/** 槽名（text().intent.slots，键 ＝ SlotId） */
const slotLabel = (id: SlotId): string => text().intent.slots[id];
/** 定缺三槽（顺序 ＝ L 里 DeclareVoid 的顺序：万 → 筒 → 条） */
const VOID_SLOTS = ['void0', 'void1', 'void2'] as const;
/** 换三张的张数（RC-C1；与 SwapThree.tiles 的元组长度一致） */
const SWAP_SIZE: SwapTiles['length'] = 3;
type SwapTiles = Extract<Action, { t: 'SwapThree' }>['tiles'];
// 自摸槽在"可宣告、但无牌可打"时的名字（港式花糊机会 L ＝ {Tsumo, Pass}）：text().intent.flowerWin；杠候选名：text().intent.kan

export interface Selection {
  /** 立直模式：手牌只有 Discard{riichi:true} 的牌可点 */
  readonly riichiMode: boolean;
  /** 展开了候选的槽（≥2 个候选的吃/碰/杠） */
  readonly expanded: ExpandableSlot | null;
  /** 换三张已选的牌（TASK-075；只在 L 全为 SwapThree 时出现） */
  readonly picked?: readonly TileId[];
}
export const INITIAL_SELECTION: Selection = { riichiMode: false, expanded: null };

export type Click =
  | { readonly k: 'slot'; readonly slot: SlotId }
  | { readonly k: 'tile'; readonly tile: TileId }
  | { readonly k: 'candidate'; readonly index: number };

export type ClickResult =
  | { readonly t: 'select'; readonly selection: Selection }
  | { readonly t: 'submit'; readonly action: Action };

export interface Slot {
  readonly id: SlotId;
  readonly label: string;
  /** 亮＝L 中存在对应动作 */
  readonly lit: boolean;
  /** 立直模式已开 / 候选已展开 */
  readonly on: boolean;
}
export interface Candidate {
  readonly label: string;
}
export interface Controls {
  readonly slots: readonly Slot[];
  /** 展开槽的候选（未展开为空） */
  readonly candidates: readonly Candidate[];
  /** 当前模式下可点的手牌（与某合法 Discard 同键的每一张，TASK-101） */
  readonly enabledTiles: ReadonlySet<TileId>;
  /** 局前两步（TASK-075）：提示行与已选的牌；其余暂停点不出现此字段 */
  readonly collect?: CollectControls;
}
/** 局前两步的操作条附加内容 */
export interface CollectControls {
  readonly kind: 'swap' | 'void';
  /** 提示行（"选三张同花色的牌交给他家 · 已选 2 / 3"） */
  readonly prompt: string;
  /** 已选（抬起）的牌 */
  readonly picked: readonly TileId[];
}

/** L 全为某一种局前动作（且非空） */
const allOf = (legal: readonly Action[], t: 'SwapThree' | 'DeclareVoid'): boolean => legal.length > 0 && legal.every((a) => a.t === t);

/** 牌种多重集的键（升序） */
const typesKey = (ids: readonly TileId[]): string =>
  ids
    .map(typeOf)
    .sort((a, b) => a - b)
    .join(',');

/** 所选三张恰为 L 中某一项（按牌种多重集）⇒ 该项；否则 undefined */
function swapMatch(legal: readonly Action[], picked: readonly TileId[]): Action | undefined {
  if (picked.length !== SWAP_SIZE) return undefined;
  const key = typesKey(picked);
  return legal.find((a) => a.t === 'SwapThree' && typesKey(a.tiles) === key);
}

/** 换三张可点的牌：牌种出现在 L 某一项里；已选了牌 ⇒ 只能再选同门；已选满 ⇒ 只能取消已选的 */
function swapEnabled(legal: readonly Action[], picked: readonly TileId[], hand: readonly TileId[]): Set<TileId> {
  if (picked.length >= SWAP_SIZE) return new Set(picked);
  const types = new Set(legal.flatMap((a) => (a.t === 'SwapThree' ? a.tiles.map(typeOf) : [])));
  const suit = picked.length === 0 ? null : suitWord(typeOf(picked[0]));
  return new Set(hand.filter((id) => picked.includes(id) || (types.has(typeOf(id)) && (suit === null || suitWord(typeOf(id)) === suit))));
}

/** 局前两步的操作条（L 全为 SwapThree / DeclareVoid 时）；否则 null */
function collectControls(legal: readonly Action[], sel: Selection, hand: readonly TileId[]): Controls | null {
  if (allOf(legal, 'SwapThree')) {
    const picked = sel.picked ?? [];
    const slots: Slot[] = [{ id: 'swap', label: slotLabel('swap'), lit: swapMatch(legal, picked) !== undefined, on: false }];
    const prompt = text().intent.swapPrompt(picked.length, SWAP_SIZE);
    return { slots, candidates: [], enabledTiles: swapEnabled(legal, picked, hand), collect: { kind: 'swap', prompt, picked } };
  }
  if (allOf(legal, 'DeclareVoid')) {
    const slots = legal.map((a, i): Slot => {
      const suit: TileType = a.t === 'DeclareVoid' ? a.suit : 0;
      const n = hand.filter((id) => suitWord(typeOf(id)) === suitWord(suit)).length;
      return { id: VOID_SLOTS[i] ?? 'void0', label: text().intent.voidSlot(suitWord(suit), n), lit: true, on: false };
    });
    return { slots, candidates: [], enabledTiles: new Set(), collect: { kind: 'void', prompt: text().intent.voidPrompt, picked: [] } };
  }
  return null;
}

/** 局前两步的点击：换三张选牌 / "换出"；定缺槽；其余点击不动选择。非局前 ⇒ null */
function collectClick(legal: readonly Action[], sel: Selection, click: Click, hand: readonly TileId[]): ClickResult | null {
  if (allOf(legal, 'SwapThree')) {
    const picked = sel.picked ?? [];
    if (click.k === 'tile') {
      if (!swapEnabled(legal, picked, hand).has(click.tile)) return { t: 'select', selection: sel };
      const next = picked.includes(click.tile) ? picked.filter((id) => id !== click.tile) : [...picked, click.tile];
      return { t: 'select', selection: { ...sel, picked: next } };
    }
    return click.k === 'slot' && click.slot === 'swap' ? submit(swapMatch(legal, picked), sel) : { t: 'select', selection: sel };
  }
  if (allOf(legal, 'DeclareVoid')) {
    const i = click.k === 'slot' ? (VOID_SLOTS as readonly SlotId[]).indexOf(click.slot) : -1;
    return i < 0 ? { t: 'select', selection: sel } : submit(legal[i], sel);
  }
  return null;
}

function actionsOf(legal: readonly Action[], slot: ExpandableSlot): Action[] {
  const t = { chi: 'Chi', pon: 'Pon', kan: 'Kan' }[slot];
  return legal.filter((a) => a.t === t);
}

function hasRiichiDiscard(legal: readonly Action[]): boolean {
  return legal.some((a) => a.t === 'Discard' && a.riichi);
}

/** 把可能过期的选择状态按当前 legalActions 收敛：新暂停点上不存在的模式/展开一律撤销（防上一手状态漏到下一手） */
export function reconcile(sel: Selection, legal: readonly Action[]): Selection {
  const riichiMode = sel.riichiMode && hasRiichiDiscard(legal);
  const expanded = sel.expanded !== null && actionsOf(legal, sel.expanded).length >= 2 ? sel.expanded : null;
  const dropPicked = sel.picked !== undefined && !allOf(legal, 'SwapThree'); // 换三张已选只在换三张暂停点有效（TASK-075）
  if (riichiMode === sel.riichiMode && expanded === sel.expanded && !dropPicked) return sel;
  return dropPicked || sel.picked === undefined ? { riichiMode, expanded } : { riichiMode, expanded, picked: sel.picked };
}

/**
 * 只差赤牌的吃 / 碰合并（TASK-081 §1.3）：redFives 为真原样返回；为假时去掉"与更早一个同类动作牌种多重集相同"的 Chi / Pon，
 * 保留 legal 中先出现的那个（仍是 legal 的元素本身）。其余动作不动；打牌不合并（两张都合法、外观相同）。
 * 港式 / 台式引擎照旧按含不含赤牌拆分候选（族层 chooseInstances），无赤宝牌时两者结果等价。
 */
export function mergeRedVariants(legal: readonly Action[], redFives: boolean): readonly Action[] {
  if (redFives) return legal;
  const seen = new Set<string>();
  return legal.filter((a) => {
    if (a.t !== 'Chi' && a.t !== 'Pon') return true;
    const key = `${a.t}:${a.tiles
      .map(typeOf)
      .sort((x, y) => x - y)
      .join(',')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function candidateLabel(a: Action, redFives: boolean): string {
  switch (a.t) {
    case 'Chi':
    case 'Pon':
      return a.tiles.map((id) => faceText(id, redFives)).join(' ');
    case 'Kan':
      return `${text().intent.kan[a.kind]} ${typeText(a.tile)}`;
    default:
      return a.t;
  }
}

function isLit(legal: readonly Action[], id: SlotId): boolean {
  switch (id) {
    case 'chi':
      return legal.some((a) => a.t === 'Chi');
    case 'pon':
      return legal.some((a) => a.t === 'Pon');
    case 'kan':
      return legal.some((a) => a.t === 'Kan');
    case 'riichi':
      return hasRiichiDiscard(legal);
    case 'tsumo':
      return legal.some((a) => a.t === 'Tsumo');
    case 'ron':
      return legal.some((a) => a.t === 'Ron');
    case 'pass':
      return legal.some((a) => a.t === 'Pass');
    case 'abort':
      return legal.some((a) => a.t === 'AbortNineTerminals');
    case 'swap':
    case 'void0':
    case 'void1':
    case 'void2':
      return false; // 局前槽只由 collectControls 产出
  }
}

/** 槽名：自摸槽在 L 含 Tsumo 而无 Discard 时为"花糊" */
function labelOf(legal: readonly Action[], id: SlotId): string {
  if (id === 'tsumo' && isLit(legal, 'tsumo') && !legal.some((a) => a.t === 'Discard')) return text().intent.flowerWin;
  return slotLabel(id);
}

/** @param omit 不画的槽（桌面样式，TASK-059）；缺省全画。@param redFives 桌面样式的 redFives（TASK-081）；缺省画赤五、不合并。
 *  @param hand 本家手牌（TASK-075：局前两步要用；其余暂停点不读） */
export function controlsOf(all: readonly Action[], selection: Selection, omit: readonly SlotId[] = [], redFives = true, hand: readonly TileId[] = []): Controls {
  const legal = mergeRedVariants(all, redFives);
  const sel = reconcile(selection, legal);
  const collect = collectControls(legal, sel, hand);
  if (collect !== null) return collect;
  const ids = (isLit(legal, 'abort') ? [...BASE_SLOTS, 'abort' as const] : [...BASE_SLOTS]).filter((id) => !omit.includes(id));
  const slots = ids.map((id): Slot => ({
    id,
    label: labelOf(legal, id),
    lit: isLit(legal, id),
    on: id === 'riichi' ? sel.riichiMode : id === sel.expanded,
  }));
  const candidates = sel.expanded === null ? [] : actionsOf(legal, sel.expanded).map((a) => ({ label: candidateLabel(a, redFives) }));
  const discards = discardsOf(legal, sel.riichiMode);
  const keys = new Set(discards.map((a) => discardKey(a.tile, redFives)));
  const enabledTiles = new Set<TileId>(discards.map((a) => a.tile));
  for (const t of hand) if (keys.has(discardKey(t, redFives))) enabledTiles.add(t);
  return { slots, candidates, enabledTiles };
}

/** 同种牌的键（TASK-101 ☑-5）：redFives 为真时"牌种 ＋ 是否赤牌"，否则牌种 */
export const discardKey = (id: TileId, redFives: boolean): string => (redFives && isRedTileId(id) ? `${typeOf(id)}r` : `${typeOf(id)}`);

type DiscardAction = Extract<Action, { t: 'Discard' }>;
const discardsOf = (legal: readonly Action[], riichi: boolean): DiscardAction[] => legal.filter((a): a is DiscardAction => a.t === 'Discard' && a.riichi === riichi);

/** 点手牌：先找牌 id 相同的合法 Discard，没有且该牌在手里再找同键的（TASK-101；与 controlsOf 的可点集一致）；恒取自 legal */
function discardFor(legal: readonly Action[], sel: Selection, tile: TileId, redFives: boolean, hand: readonly TileId[]): Action | undefined {
  const discards = discardsOf(legal, sel.riichiMode);
  const exact = discards.find((a) => a.tile === tile);
  if (exact !== undefined || !hand.includes(tile)) return exact;
  return discards.find((a) => discardKey(a.tile, redFives) === discardKey(tile, redFives));
}

function submit(action: Action | undefined, sel: Selection): ClickResult {
  return action === undefined ? { t: 'select', selection: sel } : { t: 'submit', action };
}

function clickSlot(legal: readonly Action[], sel: Selection, slot: SlotId): ClickResult {
  switch (slot) {
    case 'chi':
    case 'pon':
    case 'kan': {
      const cands = actionsOf(legal, slot);
      if (cands.length === 0) return { t: 'select', selection: sel };
      if (cands.length === 1) return submit(cands[0], sel);
      return { t: 'select', selection: { riichiMode: sel.riichiMode, expanded: sel.expanded === slot ? null : slot } };
    }
    case 'riichi':
      if (!hasRiichiDiscard(legal)) return { t: 'select', selection: sel };
      return { t: 'select', selection: { riichiMode: !sel.riichiMode, expanded: null } };
    case 'tsumo':
      return submit(legal.find((a) => a.t === 'Tsumo'), sel);
    case 'ron':
      return submit(legal.find((a) => a.t === 'Ron'), sel);
    case 'pass':
      return submit(legal.find((a) => a.t === 'Pass'), sel);
    case 'abort':
      return submit(legal.find((a) => a.t === 'AbortNineTerminals'), sel);
    case 'swap':
    case 'void0':
    case 'void1':
    case 'void2':
      return { t: 'select', selection: sel }; // 局前槽由 collectClick 处理；非局前暂停点不出现
  }
}

/**
 * 点击 → 新选择状态 或 要提交的 Action。产出的 Action 恒取自 legal 本身（引用相等），故永不非法；
 * 不可点的点击（灰槽、灰牌、越界候选）返回原选择状态。redFives 须与同一暂停点 controlsOf 所传相同（TASK-081）。
 */
export function applyClick(all: readonly Action[], selection: Selection, click: Click, redFives = true, hand: readonly TileId[] = []): ClickResult {
  const legal = mergeRedVariants(all, redFives);
  const sel = reconcile(selection, legal);
  const collect = collectClick(legal, sel, click, hand);
  if (collect !== null) return collect;
  switch (click.k) {
    case 'slot':
      return clickSlot(legal, sel, click.slot);
    case 'tile':
      return submit(discardFor(legal, sel, click.tile, redFives, hand), sel);
    case 'candidate':
      return sel.expanded === null ? { t: 'select', selection: sel } : submit(actionsOf(legal, sel.expanded)[click.index], sel);
  }
}

/**
 * 唯一合法动作：只有一个选项时 app 自动提交（界面便利，不是规则判断；TASK-019 §7.1）。
 * 仅限 Pass（响应窗口无机会时引擎仍放的那个 Pass，DEC-031）与 Discard（立直后只剩摸切）；
 * Pass+Ron/Pon/Chi/Kan、摸切+Tsumo、多张可打一律返回 null（ADR-014：能和 ≠ 会和）。
 */
export function soleAction(legal: readonly Action[]): Action | null {
  if (legal.length !== 1) return null;
  const only = legal[0];
  return only.t === 'Pass' || only.t === 'Discard' ? only : null;
}
