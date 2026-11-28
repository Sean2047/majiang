// app/matchSummary.ts —— node7 终局屏的得分列与四项统计（TASK-048 §1.5–1.6）
//
// 得分：placementPoints（ruleset，RS-F4；返点差归一位，DEC-160 ②）。统计：本场、viewer 座位（DEC-160 ④），
// 用 matchFlow 每局记下的 tallyRound 结果经 emptySums / addTally 汇总——与跑分器（headless/measure.ts）同一组函数（node7 注记"必须同源"）。
// 本文件只把数值格式化成显示用的字符串，不判断规则。
// TASK-055：三个函数取自本场规则集的模块（调用方按牌谱的 rule 经注册取；缺省 ＝ 缺省主场的规则集）。
// TASK-059 §1.4/§1.6：按规则集取统计格与脚注——港式 和了率 / 放铳率 / 自摸率 / 平均和牌分（分）、脚注写自摸率口径与"包牌不计放铳"；
//   港式无"得分"列（得分 ＝ 终局分，▢-5 ⇒ points null）；副标题按本场规则集（主场名 · 局制）。
// TASK-068 §1.7：台式同港式四格、无"得分"列，脚注写平均和牌分口径；matchSummaryOf 按 SessionRuleId 穷举（F1）。
// TASK-075 §1.7：川式同四格、无"得分"列，"本场 N 盘"与按盘口径脚注。
// TASK-085 §1.7：血流同川式四格与按盘口径（tallyRound 共用，▢-7 不动 ruleset/sichuan/stats.ts）；app 侧另记本家每盘和牌次数（XueliuTally.wins），
//   小字"本场 8 盘 · 共和牌 m 次"。
import { sessionRuleModule } from '../ruleset/registry.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import type { MetricSums, RatioSum, RoundTally } from '../ruleset/riichi/index.js';
import type { MacauMetricSums, MacauRoundTally } from '../ruleset/macau/index.js';
import type { TaiwanMetricSums, TaiwanRoundTally } from '../ruleset/taiwan/index.js';
import type { SichuanMetricSums, SichuanRoundTally } from '../ruleset/sichuan/index.js';
import type { MatchSummaryInput, StatCell } from '../shell/render/index.js';
import type { GameEvent, TableView } from '../shell/model/index.js';
import { DEFAULT_RULE_ID, ruleLabel } from './session.js';
import { text } from '../shell/text/index.js';

/** 无值（分母为 0，如本场未和牌时的平均打点） */
export const NO_VALUE = '—';
// 统计格脚注（立直"平均打点"是实际拿到的点，DEC-160 ③；港式自摸率口径 057b-8 与包牌不计放铳 DEC-214 ②；台式 TASK-068 §1.7；
//   川式 TASK-075 §1.7 按盘；血流 TASK-085 §1.7 按盘）在文案表 text().matchSummary.notes

/** 血流一盘的计数：川式 tallyRound 的四项（按盘）+ 本座位本盘和牌次数（app 侧，终局小字"共和牌 m 次"） */
export type XueliuTally = SichuanRoundTally & { readonly wins: number };

/** 一局的计数（本场规则集的 tallyRound 产出；血流另带 wins） */
export type AnyRoundTally = RoundTally | MacauRoundTally | TaiwanRoundTally | SichuanRoundTally | XueliuTally;

/** 一盘里本座位的和牌次数（HandWon.winners 中本座位的行数；一炮多响每人一行） */
export const winCountOf = (events: readonly GameEvent[], seat: number): number =>
  events.reduce((n, e) => n + (e.t === 'HandWon' ? e.winners.filter((w) => w.seat === seat).length : 0), 0);

type TallyFn = (events: readonly GameEvent[], seat: number) => AnyRoundTally;

/** 对局流程每局末记的计数函数：血流在川式 tallyRound 外加 wins；其余 ＝ 规则模块的 tallyRound 本身 */
export function tallyOf(ruleId: SessionRuleId): TallyFn {
  const base: TallyFn = sessionRuleModule(ruleId).tallyRound;
  if (ruleId !== 'xueliu') return base;
  return (events, seat) => ({ ...(base(events, seat) as SichuanRoundTally), wins: winCountOf(events, seat) });
}

const accumulate = <T, S>(m: { emptySums(): S; addTally(sums: S, t: T): void }, tallies: readonly T[]): S => {
  const sums = m.emptySums();
  tallies.forEach((t) => m.addTally(sums, t));
  return sums;
};

/** 立直的累计（同本任务之前；tallies 须出自立直的 tallyRound——立直对局的 MatchViewState.tallies） */
export function matchSums(tallies: readonly AnyRoundTally[]): MetricSums {
  return accumulate(sessionRuleModule('riichi'), tallies as readonly RoundTally[]);
}

/** 港式的累计 */
export function macauMatchSums(tallies: readonly MacauRoundTally[]): MacauMetricSums {
  return accumulate(sessionRuleModule('macau'), tallies);
}

/** 比率一位小数 + "%"；分母 0 ⇒ "—" */
function rateCell(key: string, label: string, r: RatioSum): StatCell {
  return r.den === 0 ? { key, label, value: NO_VALUE, unit: '' } : { key, label, value: ((r.num / r.den) * 100).toFixed(1), unit: '%' };
}

/** 平均打点：四舍五入到整数、千分位 + 单位（立直"点"、港式"分"）；分母 0 ⇒ "—" */
function pointsCell(key: string, label: string, r: RatioSum, unit = text().matchSummary.point): StatCell {
  return r.den === 0 ? { key, label, value: NO_VALUE, unit: '' } : { key, label, value: Math.round(r.num / r.den).toLocaleString('en-US'), unit };
}

/** 四格：和了率 / 放铳率 / 立直率 / 平均打点（顺序按 node7） */
export function statCells(sums: MetricSums): readonly StatCell[] {
  const t = text().matchSummary.cells;
  return [
    rateCell('agariRate', t.agariRate, sums.agariRate),
    rateCell('houjuuRate', t.houjuuRate, sums.houjuuRate),
    rateCell('riichiRate', t.riichiRate, sums.riichiRate),
    pointsCell('avgAgariGain', t.avgGain, sums.avgAgariGain),
  ];
}

/** 港 / 台 / 川共用的四格：和了率 / 放铳率 / 自摸率 / 平均和牌分（单位"分"） */
function scoreStatCells(sums: MacauMetricSums | TaiwanMetricSums | SichuanMetricSums): readonly StatCell[] {
  const t = text().matchSummary;
  return [
    rateCell('agariRate', t.cells.agariRate, sums.agariRate),
    rateCell('houjuuRate', t.cells.houjuuRate, sums.houjuuRate),
    rateCell('tsumoRate', t.cells.tsumoRate, sums.tsumoRate),
    pointsCell('avgAgariGain', t.cells.avgScore, sums.avgAgariGain, t.score),
  ];
}

/** 港式四格：和了率 / 放铳率 / 自摸率 / 平均和牌分（mockup rev059 E） */
export function macauStatCells(sums: MacauMetricSums): readonly StatCell[] {
  return scoreStatCells(sums);
}

/** 台式四格：和了率 / 放铳率 / 自摸率 / 平均和牌分（TASK-068 §1.7；用词同港式，▢-4） */
export function taiwanStatCells(sums: TaiwanMetricSums): readonly StatCell[] {
  return scoreStatCells(sums);
}

/** 川式四格：和了率 / 放铳率 / 自摸率 / 平均和牌分（TASK-075 §1.7；用词同港 / 台） */
export function sichuanStatCells(sums: SichuanMetricSums): readonly StatCell[] {
  return scoreStatCells(sums);
}

/** 终局屏副标题："日本街机 · 東風戦 · 全 N 局" / "港式麻雀馆 · 東風圈 · 全 N 局"（N ＝ 本场已结束局数，含连庄局） */
export const resultLabel = (rounds: number, ruleId: SessionRuleId = DEFAULT_RULE_ID): string => RESULT_LABELS[ruleId](rounds);

/** 各规则集的终局副标题（穷举）：川式盘数固定、局制即"8 盘"，不再写"全 N 局"（TASK-075 §1.7） */
const RESULT_LABELS: Readonly<Record<SessionRuleId, (rounds: number) => string>> = {
  riichi: (rounds) => text().matchSummary.allRounds(ruleLabel('riichi'), rounds),
  macau: (rounds) => text().matchSummary.allRounds(ruleLabel('macau'), rounds),
  taiwan: (rounds) => text().matchSummary.allRounds(ruleLabel('taiwan'), rounds),
  sichuan: () => ruleLabel('sichuan'),
  xueliu: () => ruleLabel('xueliu'),
};

/** 终局屏附加数据：得分（无顺位时 null；港式无得分列）+ 四项统计 + "本场 N 局"小字。
 *  tallies 由本场规则集的 tallyRound 产出（matchFlow 按同一 ruleId 取模块），故按 ruleId 还原其类型 */
export const matchSummaryOf = (table: TableView, tallies: readonly AnyRoundTally[], ruleId: SessionRuleId = DEFAULT_RULE_ID): MatchSummaryInput => SUMMARIES[ruleId](table, tallies);

/** 各会话规则集的终局附加数据（穷举，TASK-068 F1） */
const SUMMARIES: Readonly<Record<SessionRuleId, (table: TableView, tallies: readonly AnyRoundTally[]) => MatchSummaryInput>> = {
  riichi: (table, tallies) => {
    const { scores, finalRanking } = table.match;
    const rules = sessionRuleModule('riichi');
    return {
      points: finalRanking === null ? null : rules.placementPoints(scores, finalRanking, rules.defaultConfig),
      stats: statCells(matchSums(tallies)),
      statsNote: text().matchSummary.roundsNote(tallies.length, text().matchSummary.notes.riichi),
    };
  },
  macau: (_table, tallies) => ({ points: null, stats: macauStatCells(macauMatchSums(tallies as readonly MacauRoundTally[])), statsNote: text().matchSummary.roundsNote(tallies.length, text().matchSummary.notes.macau) }),
  // 台式得分 ＝ 终局分（RT-P1）⇒ 无"得分"列；四格口径同港式（ruleset/taiwan/stats.ts，含庄家台的实收）
  taiwan: (_table, tallies) => ({ points: null, stats: taiwanStatCells(accumulate(sessionRuleModule('taiwan'), tallies as readonly TaiwanRoundTally[])), statsNote: text().matchSummary.roundsNote(tallies.length, text().matchSummary.notes.taiwan) }),
  // 川式得分 ＝ 终局分（RC-P1）⇒ 无"得分"列；按盘计（TASK-075 §1.7）
  sichuan: (_table, tallies) => ({ points: null, stats: sichuanStatCells(accumulate(sessionRuleModule('sichuan'), tallies as readonly SichuanRoundTally[])), statsNote: text().matchSummary.handsNote(tallies.length, text().matchSummary.notes.sichuan) }),
  // 血流：四格同川式（按盘，▢-7）；小字另写本家共和牌次数（wins 由 tallyOf('xueliu') 记）
  xueliu: (_table, tallies) => {
    const ts = tallies as readonly XueliuTally[];
    const wins = ts.reduce((n, t) => n + (t.wins ?? 0), 0);
    return { points: null, stats: sichuanStatCells(accumulate(sessionRuleModule('xueliu'), ts)), statsNote: text().matchSummary.xueliuNote(ts.length, wins, text().matchSummary.notes.xueliu) };
  },
};
