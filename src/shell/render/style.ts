// shell/render/style.ts —— 桌面样式（TASK-059 §1.4）：哪些行出现、操作条有哪几个槽、合计行与终局表怎么写
//
// TASK-081：redFives（立直画赤五，港式 / 台式不画）。
// TASK-068 §1.3：台式第三份——中央框连庄行、局名"连庄 n"、'tai' 台数写法（庄家台单列）、样式给的台种名表、流局不列听牌行；删 signedScores（F9）。
// TASK-075 §1.4：川式第四份——局名"第 k 盘"（roundName）、座位标签不写风位（seatWinds）、局内分实时（liveScores）、牌河行数（riverRows）、
//   'blood' 局结果写法（一盘全部和牌 + 逐笔 + 流局四态）、流局无听牌行时的说明句（drawText，REVIEW-TASK-068 I2）。
// 纯数据（字符串 / 布尔 / 数组），由 app 按本场规则集选一份传入；渲染器只按它画，不认规则集（INV-A6：规则选择在 app；
// INV-A7：签名不出现状态类型）。缺省 DEFAULT_TABLE_STYLE ＝ 本任务之前的版面（立直），各函数不传样式时输出逐字不变。
import type { SlotId } from './intent.js';
import { text } from '../text/index.js';

/** 局结果的写法：'fu' ＝ "N 番 M 符 · 档位"、列宝牌三行、脚注"含供托 … 与本场 …"；'points' ＝ "N 番 · P <单位>"、不列宝牌、脚注按支付方式；
 *  'tai' ＝ 逐行"N 台"、庄家台单列、合计"T 台 + 庄家 D 台"（不写单个金额）、脚注按支付方式（TASK-068 §1.4）；
 *  'blood' ＝ 一盘全部和牌（按发生顺序分块）+ 逐笔表 + 流局四态，合计"N 番 · P 分"（自摸"每家 P 分"）（TASK-075 §1.5） */
export type ResultStyle =
  | { readonly t: 'fu' }
  | {
      readonly t: 'points';
      /** 分数单位（"分"） */
      readonly unit: string;
      /** 自摸（含花糊：无人出铳）的支付脚注 */
      readonly tsumoNote: string;
      /** 食糊的支付脚注 */
      readonly ronNote: string;
      /** 有包牌责任者时的支付脚注 */
      readonly liabilityNote: string;
    }
  | {
      readonly t: 'tai';
      /** 庄家台在 HandWinner.yaku 里的 id（单列一行，不计入合计的 T） */
      readonly dealerId: string;
      /** 自摸的支付脚注 */
      readonly tsumoNote: string;
      /** 放枪的支付脚注 */
      readonly ronNote: string;
      /** 有庄家台时接在脚注末尾、也作庄家行的行尾小字 */
      readonly dealerNote: string;
    }
  | {
      readonly t: 'blood';
      /** 分数单位（"分"） */
      readonly unit: string;
      /** 按个数计番的番种 id（川式"根"：han ＝ 个数，行名写"<名> × r"） */
      readonly countId: string;
      /** 页脚说明（"n 番 ＝ 底分 × 2^(n−1)；…"） */
      readonly footnote: string;
      /** 以下五项 TASK-085 §1.5（血流）：缺省 ＝ 川式血战的写法，输出逐字不变 */
      /** 有人和牌时的标题（缺省"血战到底"） */
      readonly title?: string;
      /** 无人和牌时的标题（缺省"荒牌流局"） */
      readonly drawTitle?: string;
      /** 副标题结局写法：'seats' ＝ "n家和 / 流局（n 家已和）/ 流局"（缺省）；'wins' ＝ "和牌 m 次（k 家）/ 无人和牌" */
      readonly ending?: 'seats' | 'wins';
      /** 和牌块画和者手牌与副露（缺省真）；假 ＝ 只画和牌张（血流他家锁定手牌不公开，SC-20 ②） */
      readonly hands?: boolean;
      /** 流局 / 本盘结束区块标题（缺省"流局"）；另：给出时和牌块与逐笔表放进卡内滚动区（data-scroll） */
      readonly drawHead?: string;
    };

/** 局名写法：'wind' ＝ "<圈风><庄家座 + 1>局"（立直 / 港 / 台）；'hand' ＝ "第 k 盘"（k ＝ 盘序 + 1），局结果副标题另写"/ 共 total 盘"（川式，TASK-075 F4） */
export type RoundName = { readonly t: 'wind' } | { readonly t: 'hand'; readonly total: number };

export interface TableStyle {
  /** 中央框：本场 / 供托行 */
  readonly counters: boolean;
  /** 中央框：宝牌指示 */
  readonly dora: boolean;
  /** 中央框规则小字（"三番起糊 · 十番封顶"）；null ＝ 不出 */
  readonly ruleNote: string | null;
  /** 操作条省略的槽（其余槽位置不变） */
  readonly omitSlots: readonly SlotId[];
  /** 每家花牌行 */
  readonly flowers: boolean;
  /** 局名带"N 本场"（局结果副标题） */
  readonly honbaInLabel: boolean;
  /** 中央框：连庄行"连庄 n"（n ＝ 视图 honba，n ＝ 0 也画，TASK-068 ▢-5） */
  readonly streakLine: boolean;
  /** 局名带"连庄 n"（n > 0 时；局结果副标题、存档进度行） */
  readonly streakInLabel: boolean;
  /** 番种 / 台种名表：先查它、再按立直 → 港式回退；null ＝ 只按回退顺序（TASK-068 F3） */
  readonly yakuNames: Readonly<Record<string, string>> | null;
  /** 荒牌流局：null ＝ 逐家列听牌；字符串 ＝ 不列、副标题加这几个字（"不查听"，TASK-068 F5） */
  readonly drawNote: string | null;
  readonly result: ResultStyle;
  /** 终局表分数列名 */
  readonly scoreHead: string;
  /** 画赤五（红字红框、文字"赤"前缀）；港式 / 台式无赤宝牌 ⇒ false，只差赤牌的吃 / 碰候选合并为一个（TASK-081） */
  readonly redFives: boolean;
  /** 局名写法（TASK-075 F4） */
  readonly roundName: RoundName;
  /** 座位标签 / 名牌写风位（川式否：只留"庄"，TASK-075 F4） */
  readonly seatWinds: boolean;
  /** 名牌分 ＝ 局初分 + 本盘已发生的 ScoreChanged.delta（app 给出；川式真，TASK-075 F3） */
  readonly liveScores: boolean;
  /** 牌河行数（每行 RIVER_ROW_SIZE 张）；null ＝ RIVER_ROWS（立直实测）。川式 5（TASK-075 F9 / ▢-5） */
  readonly riverRows: number | null;
  /** 荒牌流局且不列听牌行时结果卡上的说明句（台式"不查听，各家不摊牌"，REVIEW-TASK-068 I2） */
  readonly drawText: string;
  /** 名牌 / 座位标签的庄家标记（" · 庄"；日文立直"親"、其余规则集"荘"，TASK-095 ▢-3 B） */
  readonly dealerMark: string;
  /** 信息栏：每家在花牌行的位置出两行文字（缺门 / 已和），桌面按花牌版面（24 × 32）排；与 flowers 不同时为真（川式，TASK-075 截图门开发者意见） */
  readonly infoRow: boolean;
}

/** 本任务之前的版面（立直）：各渲染函数的缺省值 */
export const DEFAULT_TABLE_STYLE: TableStyle = {
  counters: true,
  dora: true,
  ruleNote: null,
  omitSlots: [],
  flowers: false,
  honbaInLabel: true,
  streakLine: false,
  streakInLabel: false,
  yakuNames: null,
  drawNote: null,
  result: { t: 'fu' },
  get scoreHead() {
    return text().tableStyle.finalPoints;
  },
  redFives: true,
  roundName: { t: 'wind' },
  seatWinds: true,
  liveScores: false,
  riverRows: null,
  drawText: '', // 只在 drawNote 非空时显示（resultView），立直从不显示；原借台式键（TASK-095 §1.6 ①）
  get dealerMark() {
    return text().layout.dealerMarkRiichi;
  },
  infoRow: false,
};
