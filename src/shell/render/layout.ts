// shell/render/layout.ts —— TableView → TableLayout（纯函数，node 可测，TASK-019 §1.1）
//
// 只读 TableView（view.ownHand 是唯一被读取的手牌；他家只由 handSize/副露数/Phase 推算背面张数，INV-A2/B3）。
// 无 DOM、无状态。座位方位是规则量（吃只能吃上家、响应优先按逆时针距离，mockup 注记 2）。
// TASK-059 §1.4–1.5：可选桌面样式（style.ts，app 按规则集选）——中央框哪些行、每家花牌行（读 view.flowers，公开信息）；缺省 ＝ 立直版面，输出逐字不变。
// TASK-075 §1.4：样式另给局名写法、座位标签写不写风位、牌河行数；app 另可给中性的 TableExtras（缺门标记、已和者推倒、局内分 delta、
//   中央框附加行、本家"新"牌与定缺门牌）——都由 app 从本盘公开事件 / 视图算出，渲染器不认规则集（INV-A6 / A7）。不传 ⇒ 输出逐字不变。
// TASK-085 §1.4：TableExtras 另可给信息栏第二行文字（infoNotes："和 n 次"）与按座位的和牌张条（winTiles：每次和牌那张、点和带角标）；不给 ⇒ 输出逐字不变。
import type { TableView, TileId, Seat, MahjongPlayerView, GameEvent } from '../model/index.js';
import { flowerIdOf } from '../model/index.js';
import { faceOf, windText } from './face.js';
import type { TileFace } from './face.js';
import { relationWords } from './relations.js';
import { text } from '../text/index.js';
import type { Relation, SeatFaces } from './relations.js';
import { DEFAULT_TABLE_STYLE } from './style.js';
import type { TableStyle } from './style.js';

export type { Relation };

/** 本任务只支持四向摆法（TASK-019 §6-6）：其他座位数没有设计稿，抛错而非静默画错 */
export const SUPPORTED_SEAT_COUNT = 4;
/** 牌河每行张数（mockup） */
export const RIVER_ROW_SIZE = 6;
/**
 * 牌河固定行数：牌桌是固定尺寸容器，牌河区一开局就留足（TASK-019 §7.7）。
 * 来源＝2026-09-30 实测：300 个种子、1225 局、4900 条牌河，单家最长 22 张；4 行×6 = 24（22 + 2 张余量）。
 */
export const RIVER_ROWS = 4;
export const RIVER_CAPACITY = RIVER_ROWS * RIVER_ROW_SIZE;
/** 按方位改牌河行数（TASK-109）：给出行数的方位，容量（样式 riverRows × RIVER_ROW_SIZE）不变、每行张数 ＝ ceil(容量 / 行数)；
 *  未给出的方位照电脑版面（riverRows 行 × RIVER_ROW_SIZE）。电脑版面不给（输出逐字不变）；
 *  手机横屏版面上下两家 3 行（立直等 24 ⇒ 每行 8 张，开发者 DEC-360 ③；川式 30 ⇒ 每行 10 张） */
export type RiverRowCounts = Readonly<Partial<Record<Position, number>>>;
export const DESKTOP_RIVER_ROW_COUNTS: RiverRowCounts = {};
export const PHONE_RIVER_ROWS = 3;
export const PHONE_RIVER_ROW_COUNTS: RiverRowCounts = { top: PHONE_RIVER_ROWS, bottom: PHONE_RIVER_ROWS };
/** 一个副露从手牌净拿走的张数（杠亦然：杠后补岭上牌，净减同样为此值） */
const MELD_HAND_TILES = 3;

export type Position = 'bottom' | 'right' | 'top' | 'left';

/** 逆时针方位：观察者下方，下家（seat+1）右、对家上、上家（seat+3）左 */
const POSITIONS: readonly Position[] = ['bottom', 'right', 'top', 'left'];

/** 头像在手牌行（列）的哪一端（DOM 顺序）：start ＝ 行首 / 列首，end ＝ 行尾 / 列尾 */
export type AvatarEnd = 'start' | 'end';
/** 头像贴在该座位手牌的"右手端"（TASK-053 §1.3）：对家面朝下 → 画面左（行首）；下家面朝左 → 画面上（列首）；
 *  上家面朝右 → 画面下（列尾）；下方面朝上 → 画面右（行尾，仅观战 / 牌谱查看有头像） */
export const AVATAR_END_OF: Readonly<Record<Position, AvatarEnd>> = { top: 'start', right: 'start', left: 'end', bottom: 'end' };

export interface MeldTile {
  /** null = 背面（暗杠两端） */
  readonly face: TileFace | null;
  /** 横置：被鸣来的那张，加杠追加的那张 */
  readonly sideways: boolean;
}
export interface MeldLayout {
  readonly kind: 'chi' | 'pon' | 'kan';
  readonly tiles: readonly MeldTile[];
}
export interface DiscardTile {
  readonly face: TileFace;
  /** 被鸣走：仍留在牌河（INV-D7） */
  readonly called: boolean;
  /** 立直宣言牌：横置 */
  readonly riichi: boolean;
  /** 全桌最近一张打出的牌（纯展示高亮） */
  readonly latest: boolean;
}
/** 已和者推倒（TASK-075 F7）：app 从该家公开的 HandWon 取出；tiles 不含和牌张 */
export interface WonHandInput {
  readonly tiles: readonly TileId[];
  readonly winningTile: TileId;
  /** 标记文字（"已和 · 自摸"） */
  readonly note: string;
}
/** 和牌张条的一张（TASK-085 §1.4）：called ＝ 点和（他家打出的那张，同时留在放炮者牌河），画"点"角标 */
export interface WinTileInput {
  readonly tile: TileId;
  readonly called: boolean;
}
/** app 给渲染器的中性附加数据（TASK-075 §1.4）；各字段缺省 ＝ 无 */
export interface TableExtras {
  /** 按座位：座位标签后的标记（"缺万"）；null ＝ 无 */
  readonly seatMarks?: readonly (string | null)[];
  /** 按座位：已和者推倒；null ＝ 未和 */
  readonly won?: readonly (WonHandInput | null)[];
  /** 按座位：名牌分加上的本盘 delta（样式 liveScores 为真时才用） */
  readonly scoreDelta?: readonly number[];
  /** 中央框最下方的附加行（"刮风（直杠）：下家 +200"、"换牌：交给下家"、"等待他家定缺…"） */
  readonly centerLines?: readonly string[];
  /** 本家手牌里标"新"的牌（换三张收到的三张） */
  readonly freshTiles?: readonly TileId[];
  /** 本家手牌里排到最右并变暗的牌（定缺门的牌） */
  readonly trailingTiles?: readonly TileId[];
  /** 按座位：背面多画的张数（局前两步庄家已有第 14 张，背面张数只在 Act 时加 1；TASK-075 G-5） */
  readonly extraBacks?: readonly number[];
  /** 按座位：信息栏第二行文字（无推倒时用；"和 2 次"，TASK-085）；null ＝ 空行 */
  readonly infoNotes?: readonly (string | null)[];
  /** 按座位：和牌张条（按和牌次序；TASK-085）；给出即画（可为空数组：条位保留） */
  readonly winTiles?: readonly (readonly WinTileInput[])[];
}
/** 和牌张条的版面（SeatLayout.winStrip） */
export interface WinStripTile {
  readonly face: TileFace;
  readonly called: boolean;
}
/** 已和者推倒的版面（SeatLayout.won） */
export interface WonLayout {
  readonly tiles: readonly TileFace[];
  readonly winningTile: TileFace;
  readonly note: string;
}

/** 固定区域尺寸：整局不变，与牌数无关（DoD 24） */
export interface SeatArea {
  /** 手牌区槽位（满手＋摸入 1 张，取自 handSize，不写字面量） */
  readonly handSlots: number;
  /** 副露区槽位（满手最多能组成的副露数） */
  readonly meldSlots: number;
}
export interface RiverLayout {
  /** 恒为 RIVER_ROWS 行（未填满的行为空数组）；超容量的牌压缩进最后一行，不撑大区域 */
  readonly rows: readonly (readonly DiscardTile[])[];
  readonly rowSize: number;
  readonly capacity: number;
  /** 超出容量的张数（实测未出现，0 为常态） */
  readonly overflow: number;
}
export interface SeatLayout {
  readonly seat: Seat;
  readonly position: Position;
  readonly relation: Relation;
  /** 座位标签："你 · 南" / "上家 · 東 · 庄" */
  readonly label: string;
  /** 名牌（TASK-045 §1.6：传了 faces 才有，否则 null ＝ 只画 label） */
  readonly plate: SeatPlate | null;
  /** 左右家：手牌竖排、牌旋转 90° */
  readonly vertical: boolean;
  readonly area: SeatArea;
  readonly wind: string;
  readonly isDealer: boolean;
  readonly score: number;
  readonly riichi: boolean;
  /** 他家手牌背面张数；自家为 0（自家亮牌见 TableLayout.hand） */
  readonly backCount: number;
  /** 局末亮牌（TableView.showdown 非空）：他家亮开的手牌；否则 null（此时 backCount 张背面）。自家始终用 TableLayout.hand */
  readonly shown: readonly TileFace[] | null;
  readonly melds: readonly MeldLayout[];
  readonly river: RiverLayout;
  /** 花牌行（TASK-059）：样式不要求时为 null（不画）；要求时为该家亮出的花（可为空数组：只留"花"字小标） */
  readonly flowers: readonly TileFace[] | null;
  /** 座位标签后的标记（"缺万"，TASK-075）；无则不出现此字段；样式 infoRow 为真时并入 info，不出现 */
  readonly mark?: string;
  /** 信息栏两行（样式 infoRow 为真时出现：第一行缺门、第二行已和标记，空行为空串；TASK-075） */
  readonly info?: readonly string[];
  /** 已和者推倒（TASK-075）：出现时不画背面（backCount 0）；无则不出现此字段 */
  readonly won?: WonLayout;
  /** 和牌张条（TASK-085，app 给 winTiles 时出现；可为空数组）：背面照常画 */
  readonly winStrip?: readonly WinStripTile[];
  /** 他家手里比"配牌张数 − 副露 × 3"多出的张数（摸入 / 鸣入那张，局前庄家第 14 张）；为 0 时不出现此字段。
   *  对家版面据此把多出的那张插在人像侧、人像外移一张牌位（开发者 2026-11-06，四套共用） */
  readonly extra?: number;
}
/** 名牌：名字一行，"方位 · 风 · 庄 · 点数"一行（自家与有头像的座位无方位词）；有头像时名牌挂在头像下方，头像在手牌的右手端（TASK-053 §1.3，AVATAR_END_OF；DEC-175） */
export interface SeatPlate {
  readonly name: string;
  /** 手机横屏牌桌名牌用的短名（TASK-109：SeatFace.phonePlate；只在给出时出现，电脑版面不读） */
  readonly short?: string;
  readonly avatar: string | null;
  readonly detail: string;
}
export interface HandLayout {
  /** 理牌顺序（不含摸入牌） */
  readonly tiles: readonly TileFace[];
  /** 摸入位：最右分离显示；无则 null（响应窗口 / 鸣牌后） */
  readonly drawn: TileFace | null;
  /** 标"新"的牌 id（TASK-075：换三张收到的三张）；无 extras 时不出现此字段 */
  readonly fresh?: readonly TileId[];
  /** 排在最右并变暗的牌 id（TASK-075：定缺门的牌，已排在 tiles 末尾）；无 extras 时不出现此字段 */
  readonly trailing?: readonly TileId[];
}
export interface CenterLayout {
  readonly roundLabel: string;
  readonly honba: number;
  readonly riichiSticks: number;
  readonly wallRemaining: number;
  readonly dora: readonly TileFace[];
  /** 画"本场 / 供托"行（TASK-059 样式；立直真） */
  readonly showCounters: boolean;
  /** 画"连庄 n"行（TASK-068 样式；台式真，n ＝ honba） */
  readonly showStreak: boolean;
  /** 画宝牌指示（TASK-059 样式；立直真） */
  readonly showDora: boolean;
  /** 规则小字（"三番起糊 · 十番封顶"）；null ＝ 不出 */
  readonly ruleNote: string | null;
  /** 附加行（TASK-075，app 给出）；无 extras 时不出现此字段 */
  readonly lines?: readonly string[];
}
export interface TableLayout {
  /** 固定顺序：下、右、上、左 */
  readonly seats: readonly SeatLayout[];
  readonly hand: HandLayout;
  readonly center: CenterLayout;
}

function byId(a: TileId, b: TileId): number {
  return a - b;
}

/** wind 为 null ＝ 不写风位（川式，TASK-075 F4）："你 · 庄" / "你" */
function seatLabel(who: string, wind: string | null, dealer: boolean, dealerMark: string): string {
  const mark = dealer ? dealerMark : '';
  if (wind === null) return `${who}${mark}`;
  return `${who} · ${wind}${mark}`;
}

function plateOf(faces: SeatFaces | undefined, seat: Seat, rel: number, wind: string | null, dealer: boolean, dealerMark: string, score: number): SeatPlate | null {
  const f = faces?.[seat];
  if (f === undefined) return null;
  // 有头像的座位：名牌挂在头像下方，方位从位置即可看出，不写方位词（DEC-175）；无头像（旧牌谱 / 人类座位）照旧
  const where = seatLabel(rel === 0 || f.avatar !== null ? '' : relationWords()[rel]!, wind, dealer, dealerMark).replace(/^ · /, '');
  const points = score.toLocaleString('en-US');
  return { name: f.plate ?? f.name, ...(f.phonePlate === undefined ? {} : { short: f.phonePlate }), avatar: f.avatar, detail: where === '' ? points : `${where} · ${points}` };
}

function layoutHand(view: MahjongPlayerView, drawn: TileId | null, red: boolean, extras?: TableExtras): HandLayout {
  const hasDrawn = drawn !== null && view.ownHand.includes(drawn);
  const rest = view.ownHand.filter((id) => !hasDrawn || id !== drawn).sort(byId);
  if (extras === undefined) return { tiles: rest.map((id) => faceOf(id, red)), drawn: hasDrawn ? faceOf(drawn, red) : null };
  // TASK-075：定缺门的牌排到最右（理牌顺序内稳定），id 随版面交出供变暗
  const trailing = (extras.trailingTiles ?? []).filter((id) => view.ownHand.includes(id));
  const ordered = [...rest.filter((id) => !trailing.includes(id)), ...rest.filter((id) => trailing.includes(id))];
  return {
    tiles: ordered.map((id) => faceOf(id, red)),
    drawn: hasDrawn ? faceOf(drawn, red) : null,
    fresh: (extras.freshTiles ?? []).filter((id) => view.ownHand.includes(id)),
    trailing,
  };
}

/** 他家手牌张数：配牌张数 − 副露×3，轮到其出牌时多 1 张（摸入或鸣入）。INV-D4 对账见测试 */
function backCountOf(view: MahjongPlayerView, handSize: number, seat: Seat): number {
  const acting = view.phase.t === 'Act' && view.phase.seat === seat;
  return handSize - MELD_HAND_TILES * view.melds[seat].length + (acting ? 1 : 0);
}

function layoutMeld(m: MahjongPlayerView['melds'][number][number], red: boolean): MeldLayout {
  const last = m.tiles.length - 1;
  return {
    kind: m.kind,
    tiles: m.tiles.map((id, i) => ({
      face: m.concealed && (i === 0 || i === last) ? null : faceOf(id, red),
      sideways: id === m.calledTile || id === m.addedTile,
    })),
  };
}

/** 某家的亮牌（理牌顺序）；非局末为 null */
function showdownOf(table: TableView, seat: Seat, red: boolean): readonly TileFace[] | null {
  const h = table.showdown?.find((x) => x.seat === seat);
  return h === undefined ? null : [...h.tiles].sort(byId).map((id) => faceOf(id, red));
}

/** 最近打出的一张牌的位置（座位 + 牌河序号）；序号与 TileDiscarded.discardIndex 同口径 */
export interface DiscardRef {
  readonly seat: Seat;
  readonly index: number;
}

/**
 * 最近一次打牌：取事件流里最后一个 TileDiscarded；本次事件流没有则沿用 prev（app 在两次 submit 之间保留）。
 * 不能用 Discard.turn 判先后——turn 只在摸牌时递增，鸣牌后的打牌与被鸣牌同 turn（TASK-019 §7.6）。
 */
export function lastDiscardOf(events: readonly GameEvent[], prev: DiscardRef | null): DiscardRef | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.t === 'TileDiscarded') return { seat: e.seat, index: e.discardIndex };
  }
  return prev;
}

/** @param baseRows 电脑版面的牌河行数（样式 riverRows；缺省 RIVER_ROWS）；@param rows 改后的行数（TASK-109：按方位；缺省 ＝ baseRows） */
function layoutRiver(view: MahjongPlayerView, seat: Seat, latest: DiscardRef | null, red: boolean, baseRows: number = RIVER_ROWS, rows?: number): RiverLayout {
  const rowCount = rows ?? baseRows;
  const rowSize = rows === undefined ? RIVER_ROW_SIZE : Math.ceil((baseRows * RIVER_ROW_SIZE) / rows);
  const capacity = rowCount * rowSize;
  const tiles = view.discards[seat].map((d, i) => ({
    face: faceOf(d.tile, red),
    called: d.calledBy !== null,
    riichi: d.isRiichiTile,
    latest: latest !== null && latest.seat === seat && latest.index === i,
  }));
  const grid: DiscardTile[][] = Array.from({ length: rowCount }, (_, r) => tiles.slice(r * rowSize, (r + 1) * rowSize));
  grid[rowCount - 1].push(...tiles.slice(capacity));
  return { rows: grid, rowSize, capacity, overflow: Math.max(0, tiles.length - capacity) };
}

/** 局名：'wind' ＝ "東1局"（缺省）；'hand' ＝ "第 k 盘"（k ＝ roundIndex + 1，TASK-075 F4） */
export function roundNameOf(table: TableView, style: TableStyle): string {
  return style.roundName.t === 'hand' ? text().layout.handName(table.match.roundIndex + 1) : text().layout.roundName(windText(table.view.roundWind), table.match.dealer + 1);
}

/** extras 的按座位字段（无则为空对象：SeatLayout 形状与本任务之前相同） */
function seatExtrasOf(
  extras: TableExtras | undefined,
  seat: Seat,
  red: boolean,
  infoRow: boolean,
): { readonly mark?: string; readonly won?: WonLayout; readonly info?: readonly string[]; readonly winStrip?: readonly WinStripTile[] } {
  const mark = extras?.seatMarks?.[seat] ?? null;
  const w = extras?.won?.[seat] ?? null;
  const won = w === null ? null : { tiles: [...w.tiles].sort(byId).map((id) => faceOf(id, red)), winningTile: faceOf(w.winningTile, red), note: w.note };
  const wins = extras?.winTiles?.[seat];
  const wonField = { ...(won === null ? {} : { won }), ...(wins === undefined ? {} : { winStrip: wins.map((x) => ({ face: faceOf(x.tile, red), called: x.called })) }) };
  if (infoRow) return { ...wonField, info: [mark ?? '', won?.note ?? extras?.infoNotes?.[seat] ?? ''] }; // 信息栏：缺门 / 已和（血流"和 n 次"）两行（花牌行的位置）
  return { ...(mark === null ? {} : { mark }), ...wonField };
}

/** 一个座位的版面（rel ＝ 相对观察者的逆时针距离；layoutTable 拆出，TASK-075） */
function seatLayoutOf(
  table: TableView,
  position: Position,
  rel: number,
  area: SeatArea,
  latest: DiscardRef | null,
  faces: SeatFaces | undefined,
  style: TableStyle,
  extras: TableExtras | undefined,
  rowCounts: RiverRowCounts,
): SeatLayout {
  const { view, match, handSize } = table;
  const seat = (view.seat + rel) % view.scores.length;
  const ext = seatExtrasOf(extras, seat, style.redFives, style.infoRow);
  const shown = ext.won === undefined ? showdownOf(table, seat, style.redFives) : null; // 已和者推倒（TASK-075）优先于局末亮牌
  const wind = windText(view.seatWinds[seat]);
  const labelWind = style.seatWinds ? wind : null;
  const score = view.scores[seat] + (style.liveScores ? (extras?.scoreDelta?.[seat] ?? 0) : 0);
  return {
    seat,
    position,
    relation: relationWords()[rel]!,
    label: seatLabel(rel === 0 ? text().relations.you : relationWords()[rel]!, labelWind, seat === match.dealer, style.dealerMark),
    plate: plateOf(faces, seat, rel, labelWind, seat === match.dealer, style.dealerMark, score),
    vertical: position === 'left' || position === 'right',
    area,
    wind,
    isDealer: seat === match.dealer,
    score,
    riichi: view.riichi[seat].declared,
    backCount: rel === 0 || shown !== null || ext.won !== undefined ? 0 : backCountOf(view, handSize, seat) + (extras?.extraBacks?.[seat] ?? 0),
    shown: rel === 0 ? null : shown,
    melds: view.melds[seat].map((m) => layoutMeld(m, style.redFives)),
    river: layoutRiver(view, seat, latest, style.redFives, style.riverRows ?? RIVER_ROWS, rowCounts[position]),
    flowers: style.flowers ? view.flowers[seat].map((t) => faceOf(flowerIdOf(t))) : null,
    ...ext,
    ...extraOf(rel, handSize - MELD_HAND_TILES * view.melds[seat].length, ext.won !== undefined ? null : (shown?.length ?? backCountOf(view, handSize, seat) + (extras?.extraBacks?.[seat] ?? 0))),
  };
}

/** 他家多出的张数字段（本家与推倒不计；0 不出现） */
function extraOf(rel: number, base: number, count: number | null): { readonly extra?: number } {
  if (rel === 0 || count === null || count <= base) return {};
  return { extra: count - base };
}

/**
 * @param drawn 本暂停点的摸入牌（未打出前放最右）。ownHand 保留了摸入位置（引擎摸牌 append），但"是否存在摸入牌"
 *   （摸牌后 vs 鸣牌后）无法由 view 区分，故由调用方从事件流取（见 drawnTileOf）。不在 ownHand 内则忽略。
 * @param faces 按座位的名字与头像（TASK-045）；不传则 plate 恒 null（与本任务之前相同）
 * @param style 桌面样式（TASK-059）；不传 ＝ 立直版面
 * @param rowCounts 按方位的牌河行数（TASK-109）；不传 ＝ 电脑版面（输出逐字不变）
 */
export function layoutTable(
  table: TableView,
  drawn: TileId | null,
  latest: DiscardRef | null = null,
  faces?: SeatFaces,
  style: TableStyle = DEFAULT_TABLE_STYLE,
  extras?: TableExtras,
  rowCounts: RiverRowCounts = DESKTOP_RIVER_ROW_COUNTS,
): TableLayout {
  const { view, handSize } = table;
  const seatCount = view.scores.length;
  if (seatCount !== SUPPORTED_SEAT_COUNT) {
    throw new Error(`layoutTable: only ${SUPPORTED_SEAT_COUNT}-seat layout is supported, got ${seatCount}`);
  }
  const area: SeatArea = { handSlots: handSize + 1, meldSlots: Math.floor((handSize + 1) / MELD_HAND_TILES) };
  const seat = (position: Position, rel: number): SeatLayout => seatLayoutOf(table, position, rel, area, latest, faces, style, extras, rowCounts);
  return {
    seats: POSITIONS.map(seat),
    hand: layoutHand(view, drawn, style.redFives, extras),
    center: {
      roundLabel: roundNameOf(table, style),
      honba: view.honba,
      riichiSticks: view.riichiSticks,
      wallRemaining: view.wallRemaining,
      dora: view.doraIndicators.map((id) => faceOf(id, style.redFives)),
      showCounters: style.counters,
      showStreak: style.streakLine,
      showDora: style.dora,
      ruleNote: style.ruleNote,
      ...(extras === undefined ? {} : { lines: extras.centerLines ?? [] }),
    },
  };
}

/**
 * 摸入牌：暂停点在自家 Act 阶段时，取事件流里自家最近一个"改变手牌"的事件——若是摸牌/岭上摸牌（且牌未被看不见）
 * 则该牌为摸入牌；若是鸣牌（吃/碰/杠后必须打牌，无摸入牌）或打牌则无。事件必须来自本暂停点对应的 StepOutput。
 * 不靠"排序后取最后一张"猜（TASK-019 §6-5）。
 */
export function drawnTileOf(table: TableView, events: readonly GameEvent[]): TileId | null {
  const { view, pause } = table;
  if (pause.t !== 'humanDecision' || view.phase.t !== 'Act' || view.phase.seat !== view.seat) return null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if ((e.t === 'TileDrawn' || e.t === 'ReplacementDrawn') && e.seat === view.seat) return e.tile;
    if ((e.t === 'TileDiscarded' || e.t === 'MeldCalled') && e.seat === view.seat) return null;
  }
  return null;
}
