// shell/render/resultView.ts —— node6 局结果 / node7 场结果的结构化视图（纯函数，node 可测，TASK-020 §1.1 / §1.2）
//
// 输入只有 TableView 与整局累积的 events，不回查任何状态（INV-A7）。役/番/符全部来自 HandWon.winners[]，
// 点数变化取 RoundEnded.scores − 立直借方（与 match.ts applyRiichiDeclarationDebits 同口径），展示层核 INV-B13。
// 按钮只在视图里"声明"（id + 文案），由 app 绑定动作：每个按钮都必须可用，不放灰按钮。
// TASK-048 §1.5–1.6：场结果可选 summary（得分列 + 四项统计）——数值由 app 算好传入（渲染器不碰 RuleConfig / 指标函数），本文件只做显示格式化；
//   不传 summary 时视图与本任务之前逐字段相同。
// TASK-045 §1.6：可选 faces（按座位的名字 + 头像）——列出玩家处（和了者、点数移动、听牌表、终局表）用名字并带 avatar；
//   句子里指代他家（放铳、包牌）仍用方位词。不传 faces 时视图与本任务之前逐字段相同。
// TASK-059 §1.4/§1.6：可选桌面样式（style.ts）——局名带不带"本场"、合计行写法（'fu' 番符档位 / 'points' 番 · 分）、宝牌三行、脚注
//   （'points'：按支付方式）、终局表分数列名与正负号；不传 ＝ 立直，视图逐字段不变（另多 scoreHead / signedScores 两个字段）。
// TASK-068 §1.3–§1.4：样式另给台种名表（先查）、'tai' 写法（台种逐行"N 台"、庄家台单列带行尾小字、合计"T 台 + 庄家 D 台"、脚注按支付方式）、
//   局名"连庄 n"（n > 0）、流局不列听牌行（副标题加样式给的字）；终局表删 signedScores（F9）。立直 / 港式样式下视图逐字段不变。
// TASK-075 §1.5：'blood' 写法（川式）——一盘全部和牌按发生顺序分块（一炮多响一块多行，"点和 / 抢杠"用名字称呼）、逐笔表（行名与 delta 由 app 给，
//   合计 ＝ 各行之和）、流局四态（app 给），标题"血战到底"、副标题"第 k 盘 / 共 N 盘 · <结局>"；局名按样式 roundName。其余写法逐字段不变
//   （台式流局另多 drawText 字段：说明句由样式给，REVIEW-TASK-068 I2）。
// TASK-050 §1.6：可选 address——'wind'（无人在场：观战、牌谱查看）⇒ 放铳者 / 包牌责任者称"東家/南家…"（按当局 seatWinds）；缺省 'relation' 逐字不变。
import type { GameEvent, HandWinner, Seat, TableView, TileType } from '../model/index.js';
import { faceOf } from './face.js';
import type { TileFace } from './face.js';
import { avatarField, listName, sentenceName } from './relations.js';
import type { Address, SeatFaces } from './relations.js';
import { gradeOf, yakumanLabel } from './grade.js';
import { yakuName } from './yakuNames.js';
import { DEFAULT_TABLE_STYLE } from './style.js';
import type { ResultStyle, TableStyle } from './style.js';
import { roundNameOf } from './layout.js';
import { text } from '../text/index.js';

/** 供托单位点数（INV-B13 口径，ADR-030） */
const STICK_POINTS = 1000;
/** 每本场的点数（展示脚注用） */
const HONBA_POINTS = 300;
// 副露名与途中流局原因在文案表 text().result（melds / abortReasons）

export type ResultButtonId = 'result' | 'next' | 'back' | 'again' | 'home' | 'export';
export interface ResultButton {
  readonly id: ResultButtonId;
  readonly label: string;
  readonly primary: boolean;
  /** 'next' 在整场最后一局（标签"终局结果"）：画成 data-last，供与语言无关的选择器区分"下一局"与"终局结果"（TASK-095 §1.5） */
  readonly last?: boolean;
}

export interface MeldView {
  readonly label: string;
  readonly tiles: readonly TileFace[];
}
export interface YakuRow {
  readonly name: string;
  /** 普通和牌是番数；真役满（合计 han 为 0）时是役满倍数 */
  readonly han: number;
  /** 显示文案："N 番"；真役满为 "役满" / "二倍役满"；台式 "N 台" */
  readonly label: string;
  /** 行尾小字（台式庄家行"只计庄家付或收的那一笔"；该行与合计分开单列，表示不属于 T）；其余行无此字段 */
  readonly aside?: string;
}
export interface WinnerView {
  readonly who: string;
  /** 头像 URL（TASK-045；仅传了 faces 且该座位有头像时存在） */
  readonly avatar?: string;
  /** "自摸" / "荣和（放铳：上家）" */
  readonly how: string;
  /** 理牌后的手牌（不含和牌；和牌另行突出） */
  readonly hand: readonly TileFace[];
  readonly winningTile: TileFace;
  readonly melds: readonly MeldView[];
  /** 役表逐项 + 宝牌/赤宝/里宝行（计数为 0 的不列） */
  readonly rows: readonly YakuRow[];
  readonly totalHan: number;
  readonly totalFu: number;
  /** HandWinner.points：基本点（冻结契约；不含供托与本场） */
  readonly basePoints: number;
  /** 点数档位名（满贯/跳满/倍满/三倍满/役满/二倍役满/累计役满）；普通和牌与不认识的基本点为 null */
  readonly grade: string | null;
  /** 合计行右栏："8 番 20 符 · 倍满"；真役满只显示档位（不出现 0 番）；不认识的高基本点附"基本点 N" */
  readonly totalText: string;
  /** 包牌责任者（无则 null） */
  readonly liability: string | null;
}
export interface TenpaiRow {
  readonly who: string;
  readonly avatar?: string;
  readonly tenpai: boolean;
  /** 听牌者亮手牌；未听牌或事件未给出时为 null */
  readonly hand: readonly TileFace[] | null;
}
export interface PointRow {
  readonly who: string;
  readonly avatar?: string;
  readonly delta: number;
  readonly after: number;
}

export interface RoundResultView {
  readonly kind: 'won' | 'exhaustive' | 'abortive';
  readonly title: string;
  /** "東2局 1 本场 · 自摸" 之类 */
  readonly subtitle: string;
  readonly winners: readonly WinnerView[];
  readonly tenpai: readonly TenpaiRow[];
  /** 途中流局原因（其余为 null；未知 id 原样显示） */
  readonly reason: string | null;
  readonly points: readonly PointRow[];
  /** 展示层再核：Σ增减 + 供托变化×1000 == 0（INV-B13） */
  readonly balanced: boolean;
  /** "含供托 1,000 与本场 300"（仅和了） */
  readonly footnote: string | null;
  readonly buttons: readonly ResultButton[];
  /** 荒牌流局且不列听牌行时结果卡上的说明句（样式 drawText，REVIEW-TASK-068 I2）；其余情形不出现此字段 */
  readonly drawText?: string;
  /** 'blood' 写法（川式，TASK-075 §1.5）：一盘全部和牌、逐笔、流局四态；其余写法不出现此字段 */
  readonly blood?: BloodView;
}

/** 'blood' 写法的 app 数据（TASK-075 §1.5）：逐笔行名由 app 按事件次序定（渲染器不认规则集）；流局四态由 app 从事件 + 视图公开字段定 */
export interface BloodInput {
  readonly steps: readonly { readonly label: string; readonly delta: readonly number[] }[];
  /** 有流局时按座位一项：state 为显示文字（"已和 / 听牌 / 花猪 / 未听"），hand 为真 ⇒ 摊开（ExhaustiveDraw.hands）；无流局 null */
  readonly draw: readonly { readonly state: string; readonly hand: boolean }[] | null;
}
/** 一次和牌（一个 HandWon；一炮多响为一块多行） */
export interface WinBlock {
  /** 本盘第几次和牌（1 起） */
  readonly order: number;
  readonly winners: readonly WinnerView[];
}
/** 逐笔表一行：delta 按点数移动表的行序（座位序） */
export interface StepRow {
  readonly label: string;
  readonly delta: readonly number[];
}
/** 流局一行（四态） */
export interface DrawRow {
  readonly who: string;
  readonly avatar?: string;
  readonly state: string;
  readonly hand: readonly TileFace[] | null;
}
export interface BloodView {
  readonly wins: readonly WinBlock[];
  readonly steps: readonly StepRow[];
  /** 合计行：逐列 ＝ 各行之和（＝ 点数移动的增减） */
  readonly total: readonly number[];
  /** 列名（座位序） */
  readonly heads: readonly string[];
  readonly draw: readonly DrawRow[] | null;
  /** 流局区块标题与卡内滚动区（TASK-085，样式 drawHead 给出时才出现此字段） */
  readonly drawHead?: string;
}

export interface RankRow {
  readonly rank: number | null;
  readonly who: string;
  readonly avatar?: string;
  readonly score: number;
  /** 得分列（TASK-048）："+48.7" / "−18.1"；仅传了 summary 且有得分时存在 */
  readonly points?: string;
}
/** 终局统计一格（TASK-048）：value 已格式化（"20.0" / "9,300" / "—"），unit 为 "%" / "点" / ""（无值时） */
export interface StatCell {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit: string;
}
/** 场结果的附加数据（app 给出）：points 为按座位的 0.1 单位整数得分（null ＝ 无顺位） */
export interface MatchSummaryInput {
  readonly points: readonly number[] | null;
  readonly stats: readonly StatCell[];
  /** 统计格下方小字（"本场 5 局 · 平均打点含本场与供托"） */
  readonly statsNote: string;
}
export interface MatchResultView {
  readonly title: string;
  readonly ruleLabel: string;
  readonly rows: readonly RankRow[];
  /** 分数列名（"终局点数" / "终局分"，桌面样式） */
  readonly scoreHead: string;
  readonly buttons: readonly ResultButton[];
  /** 四项统计（TASK-048；仅传了 summary 时存在） */
  readonly stats?: readonly StatCell[];
  readonly statsNote?: string;
  /** 第 1 名的全身立绘（TASK-052 §1.3）：仅当 app 给出时存在（第 1 名为 AI 且有图）；缺省 ⇒ 浮层同现状 */
  readonly champion?: Champion;
}
/** 终局第 1 名：名字 + 全身立绘 URL（app 按 finalRanking 与身份给出，渲染器不碰身份数据） */
export interface Champion {
  readonly name: string;
  readonly full: string;
}

/** red：是否画赤五（TableStyle.redFives，TASK-081） */
const sorted = (ids: readonly number[], red: boolean): TileFace[] => [...ids].sort((a, b) => a - b).map((id) => faceOf(id, red));

/** 本局是否整场最后一局：取自暂停点的 endsMatch（桥接层预演 advanceMatch；局内 RoundEnded.continuation 只在飞人时是 end，不够用） */
export function isLastRound(table: TableView): boolean {
  return table.pause.t === 'roundResult' && table.pause.endsMatch;
}

const HIGH_BASE = 2000;

/** 合计行文案。han === 0 即真役满（引擎实现事实，mappings.test.ts 钉住）：番符对役满无意义，只显示档位 */
function totalTextOf(w: HandWinner, grade: string | null): string {
  if (w.han === 0) return grade ?? yakumanLabel(1);
  const t = text().result;
  const tail = grade ?? (w.points >= HIGH_BASE ? t.basePoints(w.points) : null);
  const head = t.hanFu(w.han, w.fu);
  return tail === null ? head : `${head} · ${tail}`;
}

/** 'points' 写法的合计行："N 番 · P 分"；番种行之和 > han（已封顶）时 "N 番（上限） · P 分"（TASK-059 §1.4） */
function pointsTotalText(w: HandWinner, unit: string): string {
  const listed = w.yaku.reduce((a, y) => a + y.han, 0);
  return text().result.pointsTotal(w.han, listed > w.han, w.points.toLocaleString('en-US'), unit);
}

/** 'points' 写法的番种行（TASK-059）：逐行、无宝牌行、无档位（han 不为 0，无"役满"写法） */
function pointsRows(w: HandWinner, names: Names): { rows: YakuRow[]; grade: null } {
  return { rows: w.yaku.map((y) => ({ name: yakuName(y.id, names), han: y.han, label: text().result.han(y.han) })), grade: null };
}

type Names = TableStyle['yakuNames'];
type TaiStyle = Extract<ResultStyle, { t: 'tai' }>;

/** 'tai' 写法的台种行（TASK-068 §1.4）：牌型台逐行"N 台"；庄家台单列在最后——"庄家（连庄 n）D 台"（n ＝ 0 写"庄家"）+ 行尾小字 */
function taiRows(w: HandWinner, result: TaiStyle, names: Names, streak: number): { rows: YakuRow[]; grade: null } {
  const t = text().result;
  const rows: YakuRow[] = w.yaku.filter((y) => y.id !== result.dealerId).map((y) => ({ name: yakuName(y.id, names), han: y.han, label: t.tai(y.han) }));
  const dealer = w.yaku.find((y) => y.id === result.dealerId);
  if (dealer !== undefined) {
    const name = `${yakuName(dealer.id, names)}${streak > 0 ? t.streakTag(streak) : ''}`;
    rows.push({ name, han: dealer.han, label: t.tai(dealer.han), aside: result.dealerNote });
  }
  return { rows, grade: null };
}

/** 'tai' 写法的合计行："T 台"；有庄家台 "T 台 + 庄家 D 台"（无封顶、不写单个金额，逐家金额看点数移动表） */
function taiTotalText(w: HandWinner, result: TaiStyle, names: Names): string {
  const dealer = w.yaku.find((y) => y.id === result.dealerId);
  return dealer === undefined ? text().result.tai(w.han) : text().result.taiWithDealer(w.han, yakuName(dealer.id, names), dealer.han);
}

type BloodStyle = Extract<ResultStyle, { t: 'blood' }>;
// "三家和"的数字（血战未流局即和者达座位数 − 1）：text().result.cnCount

/** 'blood' 写法的番种行与合计（TASK-075 §1.5）：逐行"N 番"，按个数计的番种（根）行名"<名> × r"；合计"N 番 · P 分"，自摸"N 番 · 每家 P 分"（P ＝ 每个付款者的份额） */
function bloodRows(w: HandWinner, r: BloodStyle, names: Names): { rows: YakuRow[]; grade: null; totalText: string } {
  const t = text().result;
  const rows = w.yaku.map((y) => ({ name: y.id === r.countId ? `${yakuName(y.id, names)} × ${y.han}` : yakuName(y.id, names), han: y.han, label: t.han(y.han) }));
  return { rows, grade: null, totalText: t.bloodTotal(w.han, w.from === null, w.points.toLocaleString('en-US'), r.unit) };
}

/** 役 / 台种行与合计行按写法分派（桌面样式）；streak ＝ 本局连庄次数（台式庄家行） */
function rowsAndTotal(w: HandWinner, style: TableStyle, streak: number): { rows: YakuRow[]; grade: string | null; totalText: string } {
  const r = style.result;
  if (r.t === 'blood') return bloodRows(w, r, style.yakuNames);
  if (r.t === 'tai') return { ...taiRows(w, r, style.yakuNames, streak), totalText: taiTotalText(w, r, style.yakuNames) };
  if (r.t === 'points') return { ...pointsRows(w, style.yakuNames), totalText: pointsTotalText(w, r.unit) };
  const fu = fuRows(w, style.yakuNames);
  return { ...fu, totalText: totalTextOf(w, fu.grade) };
}

/** winds：无人在场时为当局 seatWinds（句中用风位称呼），人机对局为 undefined；style：合计行写法与名表（桌面样式）；streak 见 rowsAndTotal */
function winnerView(w: HandWinner, viewer: Seat, n: number, faces?: SeatFaces, winds?: readonly TileType[], style: TableStyle = DEFAULT_TABLE_STYLE, streak = 0): WinnerView {
  // HandWinner.hand 恒含和了张（TD-A19）：去掉一张同 id 的和牌后单独突出；不在时整手牌即手牌
  const at = w.hand.indexOf(w.winningTile);
  const rest = at < 0 ? w.hand : w.hand.filter((_, i) => i !== at);
  const { rows, grade, totalText } = rowsAndTotal(w, style, streak);
  return {
    who: listName(w.seat, viewer, n, faces),
    ...avatarField(w.seat, faces),
    how: w.from === null ? text().result.tsumo : text().result.ronFrom(sentenceName(w.from, viewer, n, winds)),
    hand: sorted(rest, style.redFives),
    winningTile: faceOf(w.winningTile, style.redFives),
    melds: w.melds.map((m) => ({ label: text().result.melds[m.kind], tiles: sorted(m.tiles, style.redFives) })),
    rows,
    totalHan: w.han,
    totalFu: w.fu,
    basePoints: w.points,
    grade,
    totalText,
    liability: w.liability === null ? null : sentenceName(w.liability, viewer, n, winds),
  };
}

/** 'fu' 写法（立直，本任务之前的逻辑原样）：役表逐项 + 宝牌 / 赤宝牌 / 里宝牌行（计数为 0 的不列）与档位 */
function fuRows(w: HandWinner, names: Names): { rows: YakuRow[]; grade: string | null } {
  const yakuman = w.han === 0;
  const t = text().result;
  const rows: YakuRow[] = w.yaku.map((y) => ({ name: yakuName(y.id, names), han: y.han, label: yakuman ? yakumanLabel(y.han) : t.hanRiichi(y.han) }));
  // 役满不计宝牌：不列宝牌行，免得看上去被计入了番数
  if (!yakuman) {
    const dora = (name: string, n: number): void => {
      if (n > 0) rows.push({ name, han: n, label: t.hanRiichi(n) });
    };
    dora(t.dora, w.doraCount);
    dora(t.aka, w.akaCount);
    dora(t.ura, w.uraDoraCount);
  }
  return { rows, grade: gradeOf(w.points, w.han) };
}

interface Settlement {
  readonly points: PointRow[];
  readonly balanced: boolean;
  readonly declarations: number;
}

/** 点数移动表。RoundEnded.scores 是"未扣立直棒"的值，每家 −1000×本局立直宣言次数 才是结算后点数；events 必须是整局事件 */
function settlementOf(table: TableView, events: readonly GameEvent[], faces?: SeatFaces): Settlement {
  const { view, match } = table;
  const n = view.scores.length;
  const ended = events.find((e): e is Extract<GameEvent, { t: 'RoundEnded' }> => e.t === 'RoundEnded');
  const declared = (seat: Seat): number => events.filter((e) => e.t === 'RiichiDeclared' && e.seat === seat).length;
  const finals = match.scores.map((base, seat) => (ended === undefined ? base : ended.scores[seat] - declared(seat) * STICK_POINTS));
  const deltas = finals.map((f, seat) => f - match.scores[seat]);
  const poolChange = ended === undefined ? 0 : ended.riichiSticks - match.riichiSticks;
  const balanced = ended !== undefined && deltas.reduce((a, b) => a + b, 0) + poolChange * STICK_POINTS === 0;
  const points = finals.map((after, seat) => ({ who: listName(seat, view.seat, n, faces), ...avatarField(seat, faces), delta: deltas[seat], after }));
  return { points, balanced, declarations: events.filter((e) => e.t === 'RiichiDeclared').length };
}

function roundLabel(table: TableView, style: TableStyle): string {
  const head = roundNameOf(table, style);
  const t = text().result;
  if (style.roundName.t === 'hand') return t.ofHands(head, style.roundName.total); // 川式（TASK-075 F4）
  if (style.honbaInLabel) return t.withHonba(head, table.match.honba);
  return style.streakInLabel && table.match.honba > 0 ? t.withStreak(head, table.match.honba) : head; // 台式：honba ＝ 连庄次数（TASK-068 F4）
}

/** 和了脚注：'fu' ＝ 含供托与本场（本任务之前）；'points' ＝ 按支付方式——有包牌 ＞ 全为自摸（含花糊）＞ 食糊（TASK-059 §1.4）；
 *  'tai' ＝ 自摸 / 放枪公式，有庄家台时接"；<庄家台说明>"（TASK-068 §1.4） */
function wonFootnote(won: Extract<GameEvent, { t: 'HandWon' }>, table: TableView, declarations: number, result: ResultStyle): string {
  if (result.t === 'points') {
    if (won.winners.some((w) => w.liability !== null)) return result.liabilityNote;
    return won.winners.every((w) => w.from === null) ? result.tsumoNote : result.ronNote;
  }
  if (result.t === 'tai') {
    const pay = won.winners.every((w) => w.from === null) ? result.tsumoNote : result.ronNote;
    return won.winners.some((w) => w.yaku.some((y) => y.id === result.dealerId)) ? text().result.payWithDealer(pay, result.dealerNote) : pay;
  }
  const sticks = (table.match.riichiSticks + declarations) * STICK_POINTS;
  return text().result.sticksNote(sticks.toLocaleString('en-US'), (table.match.honba * HONBA_POINTS).toLocaleString('en-US'));
}

/** 局末选项条（TASK-020 §1.6）：「结果屏」/「下一局」；整场最后一局第二项改名「终局结果」 */
export function choiceOptions(table: TableView): readonly ResultButton[] {
  const t = text().result;
  return [
    { id: 'result', label: t.resultScreen, primary: false },
    { id: 'next', label: isLastRound(table) ? t.finalResult : t.nextRound, primary: true, last: isLastRound(table) },
  ];
}

export function roundButtons(table: TableView): readonly ResultButton[] {
  const t = text().result;
  return [
    { id: 'next', label: isLastRound(table) ? t.finalResult : t.nextRound, primary: true, last: isLastRound(table) },
    { id: 'back', label: t.backToTable, primary: false },
  ];
}

function tenpaiRows(e: Extract<GameEvent, { t: 'ExhaustiveDraw' }>, viewer: Seat, n: number, red: boolean, faces?: SeatFaces): TenpaiRow[] {
  return e.tenpai.map((t, seat) => {
    const hand = e.hands[seat];
    return { who: listName(seat, viewer, n, faces), ...avatarField(seat, faces), tenpai: t, hand: t && hand ? sorted(hand, red) : null };
  });
}

/** 抢杠：HandWon 之前、上一次打牌之后有 KanDeclared（被抢的那次加杠；中间只隔响应窗口的 CallPassed） */
function robbedAt(events: readonly GameEvent[], at: number): boolean {
  for (let i = at - 1; i >= 0; i--) {
    const e = events[i];
    if (e.t === 'KanDeclared') return true;
    if (e.t !== 'CallPassed') return false;
  }
  return false;
}

/** 'blood' 写法的和牌者行："自摸" / "点和（放炮：<名>）" / "抢杠（被抢：<名>）"——血战一盘里都用名字（无风位，TASK-075 ▢-8） */
function bloodWinner(w: HandWinner, robbed: boolean, table: TableView, faces: SeatFaces | undefined, style: TableStyle, hands: boolean): WinnerView {
  const { view } = table;
  const n = view.scores.length;
  const full = winnerView(w, view.seat, n, faces, undefined, style);
  const base = hands ? full : { ...full, hand: [], melds: [] }; // 血流：只画和牌张（TASK-085 §1.5 ②）
  if (w.from === null) return base;
  const from = listName(w.from, view.seat, n, faces);
  return { ...base, how: robbed ? text().result.robbedFrom(from) : text().result.calledFrom(from) };
}

/** 'blood' 写法（TASK-075 §1.5）：和牌按发生顺序分块、逐笔表（行名由 app 给）与合计、流局四态 */
function bloodView(table: TableView, events: readonly GameEvent[], input: BloodInput, faces: SeatFaces | undefined, style: TableStyle, r: BloodStyle): BloodView {
  const { view } = table;
  const n = view.scores.length;
  const wins: WinBlock[] = [];
  events.forEach((e, i) => {
    if (e.t === 'HandWon') wins.push({ order: wins.length + 1, winners: e.winners.map((w) => bloodWinner(w, robbedAt(events, i), table, faces, style, r.hands ?? true)) });
  });
  const total = Array.from({ length: n }, (_, s) => input.steps.reduce((a, r) => a + (r.delta[s] ?? 0), 0));
  const exhaustive = events.find((e): e is Extract<GameEvent, { t: 'ExhaustiveDraw' }> => e.t === 'ExhaustiveDraw');
  const draw =
    input.draw === null
      ? null
      : input.draw.map((d, seat) => {
          const hand = d.hand ? (exhaustive?.hands[seat] ?? null) : null;
          return { who: listName(seat, view.seat, n, faces), ...avatarField(seat, faces), state: d.state, hand: hand === null ? null : sorted(hand, style.redFives) };
        });
  const head = r.drawHead === undefined ? {} : { drawHead: r.drawHead };
  return { wins, steps: input.steps.map((x) => ({ label: x.label, delta: [...x.delta] })), total, heads: Array.from({ length: n }, (_, s) => listName(s, view.seat, n, faces)), draw, ...head };
}

/** 副标题的结局：'seats'（血战）＝ 按和者行数写"家"；'wins'（血流，TASK-085 §1.5 ①）＝ "和牌 m 次（k 家）"，k ＝ 不同座位数——
 *  按 HandWon.winners[].seat 计，不按显示名（TASK-098 §1.5：允许改名后两人可同名，REVIEW-TASK-085 I1） */
function bloodEnding(r: BloodStyle, blood: BloodView, events: readonly GameEvent[], drew: boolean): string {
  const m = blood.wins.reduce((a, b) => a + b.winners.length, 0);
  if (r.ending === 'wins') {
    const k = new Set(events.flatMap((e) => (e.t === 'HandWon' ? e.winners.map((w) => w.seat) : []))).size;
    return m > 0 ? text().result.winsEnding(m, k) : text().result.noWinner;
  }
  const t = text().result;
  return !drew ? t.seatsWon(t.cnCount[m] ?? String(m)) : m > 0 ? t.drawWithWon(m) : t.draw;
}

/** 'blood' 写法的整页：标题"血战到底"（无和牌 ⇒ "荒牌流局"）、副标题"第 k 盘 / 共 N 盘 · <结局>"、点数移动表照旧 */
function bloodRound(table: TableView, events: readonly GameEvent[], faces: SeatFaces | undefined, style: TableStyle, r: BloodStyle, input: BloodInput): RoundResultView {
  const s = settlementOf(table, events, faces);
  const blood = bloodView(table, events, input, faces, style, r);
  const winners = blood.wins.flatMap((b) => b.winners);
  const wonSeats = blood.wins.reduce((a, b) => a + b.winners.length, 0);
  const drew = events.some((e) => e.t === 'ExhaustiveDraw');
  return {
    kind: wonSeats > 0 ? 'won' : 'exhaustive',
    title: wonSeats > 0 ? (r.title ?? text().result.bloodTitle) : (r.drawTitle ?? text().result.exhaustive),
    subtitle: `${roundLabel(table, style)} · ${bloodEnding(r, blood, events, drew)}`,
    winners,
    tenpai: [],
    reason: null,
    points: s.points,
    balanced: s.balanced,
    footnote: r.footnote,
    buttons: roundButtons(table),
    blood,
  };
}

/** 局结果。三种局各一个变体；winners 按数组逐人列出，不只取首项（ADR-024）；faces / address / style 见文件头。
 *  blood：'blood' 写法的 app 数据（TASK-075 §1.5；样式为 'blood' 时必传，否则不读） */
export function roundResultView(
  table: TableView,
  events: readonly GameEvent[],
  faces?: SeatFaces,
  address: Address = 'relation',
  style: TableStyle = DEFAULT_TABLE_STYLE,
  blood?: BloodInput,
): RoundResultView {
  const { view } = table;
  const n = view.scores.length;
  if (style.result.t === 'blood' && blood !== undefined) return bloodRound(table, events, faces, style, style.result, blood);
  const won = events.find((e): e is Extract<GameEvent, { t: 'HandWon' }> => e.t === 'HandWon');
  const exhaustive = events.find((e): e is Extract<GameEvent, { t: 'ExhaustiveDraw' }> => e.t === 'ExhaustiveDraw');
  const abortive = events.find((e): e is Extract<GameEvent, { t: 'AbortiveDraw' }> => e.t === 'AbortiveDraw');
  const s = settlementOf(table, events, faces);
  const base = { winners: [], tenpai: [], reason: null, points: s.points, balanced: s.balanced, footnote: null, buttons: roundButtons(table) };
  const label = roundLabel(table, style);
  if (won !== undefined) {
    const how = won.winners.map((w) => (w.from === null ? text().result.tsumo : text().result.ron)).join('/');
    const winds = address === 'wind' ? view.seatWinds : undefined;
    const winners = won.winners.map((w) => winnerView(w, view.seat, n, faces, winds, style, table.match.honba));
    return { ...base, kind: 'won', title: text().result.wonTitle, subtitle: `${label} · ${how}`, winners, footnote: wonFootnote(won, table, s.declarations, style.result) };
  }
  if (exhaustive !== undefined) {
    if (style.drawNote !== null) return { ...base, kind: 'exhaustive', title: text().result.exhaustive, subtitle: `${label} · ${style.drawNote}`, drawText: style.drawText }; // 不查听：不列逐家听牌行（TASK-068 F5）；说明句由样式给（068 I2）
    return { ...base, kind: 'exhaustive', title: text().result.exhaustive, subtitle: label, tenpai: tenpaiRows(exhaustive, view.seat, n, style.redFives, faces) };
  }
  const id = abortive?.reason ?? null;
  const reasons: Readonly<Record<string, string>> = text().result.abortReasons;
  const reason = id === null ? null : Object.hasOwn(reasons, id) ? reasons[id]! : id;
  return { ...base, kind: 'abortive', title: text().result.abortive, subtitle: `${label}${reason === null ? '' : ` · ${reason}`}`, reason };
}

/** 0.1 单位的整数得分 → "+48.7" / "−18.1" / "0.0"（减号用 "−"，同点数列） */
export function pointsText(tenths: number): string {
  const a = Math.abs(tenths);
  return `${tenths > 0 ? '+' : tenths < 0 ? '−' : ''}${Math.floor(a / 10)}.${a % 10}`;
}

/**
 * 场结果。ruleLabel 由 app 从规则配置格式化后传入（渲染器不碰 RuleConfig）；summary 见文件头。
 * 顺位取 finalRanking 原值（不在界面层重算）；行按名次 1→N 排列（node7，开发者裁决 2026-10-17，TASK-048 §7.5 ⑤），finalRanking 为 null 时按座位。
 */
export function matchResultView(table: TableView, ruleLabel: string, faces?: SeatFaces, summary?: MatchSummaryInput, champion?: Champion, style: TableStyle = DEFAULT_TABLE_STYLE): MatchResultView {
  const { match, view } = table;
  const n = view.scores.length;
  const pts = summary?.points ?? null;
  const rows = match.scores.map((score, seat) => ({
    rank: match.finalRanking === null ? null : match.finalRanking[seat],
    who: listName(seat, view.seat, n, faces),
    ...avatarField(seat, faces),
    score,
    ...(pts === null ? {} : { points: pointsText(pts[seat]) }),
  }));
  if (match.finalRanking !== null) rows.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)); // 稳定排序：同名次（不应出现）保持座位序
  return {
    title: text().result.matchTitle,
    ruleLabel,
    rows,
    scoreHead: style.scoreHead,
    ...(summary === undefined ? {} : { stats: summary.stats, statsNote: summary.statsNote }),
    ...(champion === undefined ? {} : { champion }),
    buttons: [
      { id: 'again', label: text().result.again, primary: true },
      { id: 'home', label: text().result.home, primary: false },
      { id: 'export', label: text().result.exportRecord, primary: false },
    ],
  };
}
