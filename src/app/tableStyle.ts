// app/tableStyle.ts —— 按规则集选桌面样式（TASK-059 §1.4，mockup rev059 C / D / E）
//
// 样式是纯数据（shell/render/style.ts 的 TableStyle），渲染器只按它画、不认规则集（INV-A6：规则选择在 app）。
// 立直那一份就是渲染器的缺省样式（DEFAULT_TABLE_STYLE）：传与不传输出逐字相同。
// 另有两项 app 侧的按规则集数据：分数单位（存档进度行）与过水提示（读本家视图的 ext，中性文字交给中央框）。
// TASK-081：港式 / 台式 redFives false（无赤宝牌，不画赤五）。
// TASK-068 §1.3：台式第三份；三张表一律按 Record<SessionRuleId, …> 穷举（F1：再加规则集而漏写即 typecheck 报错）。
// TASK-075 §1.4：川式第四份（局名"第 k 盘"、标签无风位、局内分实时、牌河 5 行、番种名表、'blood' 局结果）；另有两张按规则集的表——
//   牌桌附加数据（EXTRAS：缺门 / 推倒 / 局内分 / 中央框行，sichuanTable.ts）与 'blood' 局结果数据（BLOODS），立直 / 港 / 台为 undefined。
//   三份旧样式补新字段的取值使输出逐字不变（立直缺省值）。
// TASK-085 §1.4：血流第五份 ＝ 川式取值 + 'blood' 局结果的血流写法（标题"血流成河"、结局按次数、和牌块不画手牌、"本盘结束"区块与卡内滚动区）；
//   附加数据（xueliuTable.ts）：不推倒、信息栏"和 n 次" + 和牌张条、本家锁牌提示；局结果四态按血流。
// TASK-093：样式里的文字（单位、脚注、表头、规则小字、番种名表）是 getter，取值时经 text() 取当前语言（文案表 text().tableStyle / rules / yaku）。
import { DEFAULT_TABLE_STYLE, typeText } from '../shell/render/index.js';
import { text } from '../shell/text/index.js';
import type { BloodInput, TableExtras, TableStyle } from '../shell/render/index.js';
import type { GameEvent, MahjongPlayerView, TableView, TileType } from '../shell/model/index.js';
import { sessionRuleModule } from '../ruleset/registry.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import { macauCenterNote, sichuanCenterNote, sichuanResultNote, taiwanCenterNote, taiwanPayNotes, xueliuResultNote } from './rules.js';
import { sichuanDraw, sichuanExtras, sichuanSteps } from './sichuanTable.js';
import type { NameOf } from './sichuanTable.js';
import { xueliuBlood, xueliuExtras } from './xueliuTable.js';

/** 港式：无本场 / 供托 / 宝牌，规则小字，无立直槽（▢-3），四家花牌行，合计"番 · 分"与按支付方式的脚注，终局"终局分"（▢-5） */
const MACAU_STYLE: TableStyle = {
  counters: false,
  dora: false,
  get ruleNote() {
    return macauCenterNote(sessionRuleModule('macau').defaultConfig);
  },
  omitSlots: ['riichi'],
  flowers: true,
  honbaInLabel: false,
  streakLine: false,
  streakInLabel: false,
  yakuNames: null,
  drawNote: null,
  result: {
    t: 'points',
    get unit() {
      return text().tableStyle.score;
    },
    get tsumoNote() {
      return text().tableStyle.macau.tsumoNote;
    },
    get ronNote() {
      return text().tableStyle.macau.ronNote;
    },
    get liabilityNote() {
      return text().tableStyle.macau.liabilityNote;
    },
  },
  get scoreHead() {
    return text().tableStyle.finalScore;
  },
  redFives: false,
  roundName: { t: 'wind' },
  seatWinds: true,
  liveScores: false,
  riverRows: null,
  drawText: DEFAULT_TABLE_STYLE.drawText,
  get dealerMark() {
    return text().layout.dealerMark; // 港 / 台 / 川：日文"荘"（立直"親"在缺省样式，TASK-095 ▢-3 B）
  },
  infoRow: false,
};

/** 台式（TASK-068 §1.3–§1.4）：中央框"连庄 n"与"底 300 · 每台 100"，无立直槽，四家花牌行，台种名表，台数写法（庄家台单列），流局不查听，终局"终局分" */
const TAIWAN_STYLE: TableStyle = {
  counters: false,
  dora: false,
  get ruleNote() {
    return taiwanCenterNote(sessionRuleModule('taiwan').defaultConfig);
  },
  omitSlots: ['riichi'],
  flowers: true,
  honbaInLabel: false,
  streakLine: true,
  streakInLabel: true,
  get yakuNames() {
    return text().yaku.taiwan;
  },
  get drawNote() {
    return text().tableStyle.taiwan.drawNote;
  },
  result: {
    t: 'tai',
    dealerId: 'dealer',
    get tsumoNote() {
      return taiwanPayNotes(sessionRuleModule('taiwan').defaultConfig).tsumoNote;
    },
    get ronNote() {
      return taiwanPayNotes(sessionRuleModule('taiwan').defaultConfig).ronNote;
    },
    get dealerNote() {
      return taiwanPayNotes(sessionRuleModule('taiwan').defaultConfig).dealerNote;
    },
  },
  get scoreHead() {
    return text().tableStyle.finalScore;
  },
  redFives: false,
  roundName: { t: 'wind' },
  seatWinds: true,
  liveScores: false,
  riverRows: null,
  get drawText() {
    return text().tableStyle.taiwan.drawText; // REVIEW-TASK-068 I2：原写死在 paintResult.ts
  },
  get dealerMark() {
    return text().layout.dealerMark; // 港 / 台 / 川：日文"荘"（立直"親"在缺省样式，TASK-095 ▢-3 B）
  },
  infoRow: false,
};

/** 川式牌河行数（▢-5：川式 AI 800 盘单家最长 27 ⇒ 5 × 6 ＝ 30） */
const SICHUAN_RIVER_ROWS = 5;

/** 川式（TASK-075 §1.4）：无本场 / 供托 / 宝牌 / 花牌；"底分 100 · 不封顶"；无立直 / 吃 / 九种九牌槽；"第 k 盘"、标签无风位；局内分实时；
 *  牌河 5 行；番种名表；'blood' 局结果；终局"终局分" */
const SICHUAN_STYLE: TableStyle = {
  counters: false,
  dora: false,
  get ruleNote() {
    return sichuanCenterNote(sessionRuleModule('sichuan').defaultConfig);
  },
  omitSlots: ['riichi', 'chi', 'abort'],
  flowers: false,
  honbaInLabel: false,
  streakLine: false,
  streakInLabel: false,
  get yakuNames() {
    return text().yaku.sichuan;
  },
  drawNote: null,
  result: {
    t: 'blood',
    get unit() {
      return text().tableStyle.score;
    },
    countId: 'root',
    get footnote() {
      return sichuanResultNote(sessionRuleModule('sichuan').defaultConfig);
    },
  },
  get scoreHead() {
    return text().tableStyle.finalScore;
  },
  redFives: false,
  roundName: { t: 'hand', total: sessionRuleModule('sichuan').defaultConfig.hands },
  seatWinds: false,
  liveScores: true,
  riverRows: SICHUAN_RIVER_ROWS,
  drawText: '',
  get dealerMark() {
    return text().layout.dealerMark; // 港 / 台 / 川：日文"荘"（立直"親"在缺省样式，TASK-095 ▢-3 B）
  },
  infoRow: true, // 截图门开发者意见：川式无花，缺门 / 已和两行放在花牌行的位置，桌面按港式花牌版面
};

/** 血流（TASK-085 §1.4 / §1.5）：川式取值；局结果标题"血流成河"、无人和"荒牌 / 无人和牌"、结局"和牌 m 次（k 家）"、和牌块只画和牌张、
 *  "本盘结束"区块（每盘都有）与卡内滚动区；局名盘数取血流配置 */
const XUELIU_STYLE: TableStyle = {
  counters: SICHUAN_STYLE.counters,
  dora: SICHUAN_STYLE.dora,
  get ruleNote() {
    return sichuanCenterNote(sessionRuleModule('xueliu').defaultConfig);
  },
  omitSlots: SICHUAN_STYLE.omitSlots,
  flowers: SICHUAN_STYLE.flowers,
  honbaInLabel: SICHUAN_STYLE.honbaInLabel,
  streakLine: SICHUAN_STYLE.streakLine,
  streakInLabel: SICHUAN_STYLE.streakInLabel,
  get yakuNames() {
    return SICHUAN_STYLE.yakuNames;
  },
  drawNote: SICHUAN_STYLE.drawNote,
  result: {
    t: 'blood',
    get unit() {
      return text().tableStyle.score;
    },
    countId: 'root',
    get footnote() {
      return xueliuResultNote(sessionRuleModule('xueliu').defaultConfig);
    },
    get title() {
      return text().tableStyle.xueliu.title;
    },
    get drawTitle() {
      return text().tableStyle.xueliu.drawTitle;
    },
    ending: 'wins',
    hands: false,
    get drawHead() {
      return text().tableStyle.xueliu.drawHead;
    },
  },
  get scoreHead() {
    return SICHUAN_STYLE.scoreHead;
  },
  redFives: SICHUAN_STYLE.redFives,
  roundName: { t: 'hand', total: sessionRuleModule('xueliu').defaultConfig.hands },
  seatWinds: SICHUAN_STYLE.seatWinds,
  liveScores: SICHUAN_STYLE.liveScores,
  riverRows: SICHUAN_STYLE.riverRows,
  drawText: SICHUAN_STYLE.drawText,
  get dealerMark() {
    return SICHUAN_STYLE.dealerMark;
  },
  infoRow: SICHUAN_STYLE.infoRow,
};

export const TABLE_STYLES: Readonly<Record<SessionRuleId, TableStyle>> = { riichi: DEFAULT_TABLE_STYLE, macau: MACAU_STYLE, taiwan: TAIWAN_STYLE, sichuan: SICHUAN_STYLE, xueliu: XUELIU_STYLE };

export const tableStyleOf = (ruleId: SessionRuleId): TableStyle => TABLE_STYLES[ruleId];

/** 分数单位（存档进度行"你 25,400 点"）：立直"点"、港式 / 台式 / 川式 / 血流"分" */
export const scoreUnitOf = (ruleId: SessionRuleId): string => (ruleId === 'riichi' ? text().tableStyle.point : text().tableStyle.score);

/** 本家视图 ext 里的牌种数组字段（港式 passedRonTypes、台式 passWater）；形状不符（立直 ext 为 undefined、台式未过水为 null）⇒ 空 */
function extTypesOf(view: MahjongPlayerView, key: string): readonly TileType[] {
  const ext: unknown = (view as { readonly ext: unknown }).ext; // TableView.view 的 ext 在类型上记为 undefined（INV-A7），运行期为本规则集 π 的产物
  if (typeof ext !== 'object' || ext === null) return [];
  const types: unknown = (ext as Readonly<Record<string, unknown>>)[key];
  return Array.isArray(types) ? types.filter((t): t is TileType => typeof t === 'number') : [];
}

const listed = (types: readonly TileType[]): string => types.map(typeText).join(text().tableStyle.listSep);

/** 各规则集的过水提示（穷举，F1）：本家无受限牌种 ⇒ null */
const PASSED_NOTES: Readonly<Record<SessionRuleId, (view: MahjongPlayerView) => string | null>> = {
  riichi: () => null,
  // RH-R1"限制期间界面须提示"，mockup rev059 C‴
  macau: (view) => {
    const types = extTypesOf(view, 'passedRonTypes');
    return types.length === 0 ? null : text().tableStyle.macau.passed(listed(types));
  },
  // RT-R1（TASK-068 §1.5）：W 为成立时记下的听牌集合；暗 / 加杠也解除，提示只写最常见的一条
  taiwan: (view) => {
    const types = extTypesOf(view, 'passWater');
    return types.length === 0 ? null : text().tableStyle.taiwan.passed(listed(types));
  },
  sichuan: () => null, // 川式不设过胡（SC-14 ①）
  xueliu: () => null, // 血流同（RULESET_sc §15 沿用 SC-14）
};

/** 过水提示：本家有受限牌种时给一行文字，否则 null。只给人机对局（观战 / 牌谱查看没有本家） */
export const passedNoteOf = (ruleId: SessionRuleId, view: MahjongPlayerView): string | null => PASSED_NOTES[ruleId](view);

/** 牌桌附加数据的场合：人机对局（match）或无人在场（watch：观战 / 牌谱查看） */
export type TableMode = 'match' | 'watch';

/** 各规则集的牌桌附加数据（穷举）：立直 / 港 / 台无（undefined ⇒ 渲染输出逐字不变） */
const EXTRAS: Readonly<Record<SessionRuleId, (table: TableView, events: readonly GameEvent[], nameOf: NameOf, mode: TableMode) => TableExtras | undefined>> = {
  riichi: () => undefined,
  macau: () => undefined,
  taiwan: () => undefined,
  sichuan: (table, events, nameOf, mode) => sichuanExtras(table, events, nameOf, mode === 'watch'),
  xueliu: (table, events, nameOf, mode) => xueliuExtras(table, events, nameOf, mode === 'watch'),
};

/** 本盘牌桌的附加数据（events ＝ 本盘已收到的全部事件） */
export const tableExtrasOf = (ruleId: SessionRuleId, table: TableView, events: readonly GameEvent[], nameOf: NameOf, mode: TableMode): TableExtras | undefined =>
  EXTRAS[ruleId](table, events, nameOf, mode);

/** 各规则集的 'blood' 局结果数据（穷举）：只川式有 */
const BLOODS: Readonly<Record<SessionRuleId, (events: readonly GameEvent[], nameOf: NameOf) => BloodInput | undefined>> = {
  riichi: () => undefined,
  macau: () => undefined,
  taiwan: () => undefined,
  sichuan: (events, nameOf) => ({ steps: sichuanSteps(events, nameOf), draw: sichuanDraw(events) }),
  xueliu: (events, nameOf) => xueliuBlood(events, nameOf),
};

/** 局结果的 'blood' 数据（events ＝ 整盘事件） */
export const bloodInputOf = (ruleId: SessionRuleId, events: readonly GameEvent[], nameOf: NameOf): BloodInput | undefined => BLOODS[ruleId](events, nameOf);
