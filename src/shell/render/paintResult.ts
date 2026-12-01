// shell/render/paintResult.ts —— 局末选项条与 node6/node7 结果浮层的 DOM 绘制（薄：只遍历视图，无业务分支，TASK-020）
//
// 可测逻辑都在 resultView.ts；本文件靠浏览器验证（DoD 15）。浮层是绝对定位的卡片，不改变舞台尺寸。
import { el, tileNode, whoNode } from './dom.js';
import { text } from '../text/index.js';
import type { BloodView, Champion, MatchResultView, PointRow, ResultButton, ResultButtonId, RoundResultView, StatCell, TenpaiRow, WinnerView } from './resultView.js';

export interface ChoiceBar {
  readonly options: readonly ResultButton[];
  readonly onChoose: (id: ResultButtonId) => void;
}

export type Overlay =
  | { readonly t: 'round'; readonly view: RoundResultView; readonly onButton: (id: ResultButtonId) => void }
  | { readonly t: 'match'; readonly view: MatchResultView; readonly onButton: (id: ResultButtonId) => void };

function buttonNode(b: ResultButton, onButton: (id: ResultButtonId) => void): HTMLElement {
  const n = el('button', `btn${b.primary ? ' primary' : ' ghost'}`, b.label);
  n.dataset.btn = b.id;
  if (b.last === true) n.dataset.last = ''; // TASK-095 §1.5：选择器区分"终局结果"
  n.addEventListener('click', () => onButton(b.id));
  return n;
}

/** 局末选项条：占用对局中操作条的位置（同一固定高度），不遮挡手牌与牌河；tail＝操作条右侧三键（TASK-048） */
export function choiceBarNode(c: ChoiceBar, tail: readonly HTMLElement[] = []): HTMLElement {
  const wrap = el('div', 'barwrap choice');
  const bar = el('div', 'bar');
  c.options.forEach((o) => bar.appendChild(buttonNode(o, c.onChoose)));
  bar.append(...tail);
  wrap.append(bar, el('div', 'cands'));
  return wrap;
}

function handRow(w: WinnerView): HTMLElement {
  const row = el('div', 'rhand');
  w.melds.forEach((m) => {
    const box = el('div', 'rmeld');
    m.tiles.forEach((f) => box.appendChild(tileNode(f, 'sm')));
    row.appendChild(box);
  });
  w.hand.forEach((f) => row.appendChild(tileNode(f, 'sm')));
  row.appendChild(tileNode(w.winningTile, 'sm drawn'));
  return row;
}

/** 单元格：文字，或名字 + 头像（TASK-045） */
type Cell = string | HTMLElement;

function cellNode(c: Cell, cls: string): HTMLElement {
  if (typeof c === 'string') return el('td', cls, c);
  const td = el('td', cls);
  td.appendChild(c);
  return td;
}

function table(rows: readonly (readonly Cell[])[], numCols: readonly number[], head?: readonly string[]): HTMLElement {
  const t = el('table', 'rt');
  if (head !== undefined) {
    const tr = el('tr', '');
    head.forEach((h, i) => tr.appendChild(el('th', numCols.includes(i) ? 'num' : '', h)));
    t.appendChild(tr);
  }
  rows.forEach((r) => {
    const tr = el('tr', '');
    r.forEach((c, i) => tr.appendChild(cellNode(c, numCols.includes(i) ? 'num' : '')));
    t.appendChild(tr);
  });
  return t;
}

const signed = (n: number): string => (n === 0 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-US')}`);

function pointsCard(points: readonly PointRow[], balanced: boolean, footnote: string | null): HTMLElement {
  const card = el('div', 'rcard');
  const t = text().paintResult;
  card.appendChild(el('h3', '', t.points));
  card.appendChild(table(points.map((p) => [whoNode(p.who, p.avatar), signed(p.delta), p.after.toLocaleString('en-US')]), [1, 2], [t.seat, t.delta, t.after]));
  if (footnote !== null) card.appendChild(el('div', 'rnote', footnote));
  if (!balanced) card.appendChild(el('div', 'rnote warn', t.unbalanced));
  return card;
}

function winnerCard(w: WinnerView): HTMLElement {
  const card = el('div', 'rcard');
  const h = el('h3', '');
  h.append(whoNode(w.who, w.avatar), ` ${w.how}`);
  card.appendChild(h);
  card.appendChild(handRow(w));
  const rows: Cell[][] = w.rows.filter((y) => y.aside === undefined).map((y) => [y.name, y.label]);
  rows.push([text().paintResult.total, w.totalText]);
  if (w.liability !== null) rows.push([text().paintResult.liability, w.liability]);
  card.appendChild(table(rows, [1]));
  w.rows.forEach((y) => y.aside !== undefined && card.appendChild(asideRow(y.name, y.label, y.aside))); // 台式庄家台：与台种表分开单列（TASK-068 §1.4）
  return card;
}

/** 单列一行（与上面的表之间留间隔）："<名> <N 台>" + 行尾小字 */
function asideRow(name: string, label: string, aside: string): HTMLElement {
  const line = el('div', 'raside');
  line.dataset.result = 'dealer';
  line.append(el('span', 'rname', name), el('span', 'num', label), el('span', 'rsmall', aside));
  return line;
}

function tenpaiCard(rows: readonly TenpaiRow[]): HTMLElement {
  const card = el('div', 'rcard');
  const t = text().paintResult;
  card.appendChild(el('h3', '', t.tenpai));
  rows.forEach((r) => {
    const line = el('div', 'rtenpai');
    const who = el('span', 'who');
    who.append(whoNode(r.who, r.avatar), `${t.whoGap}${r.tenpai ? t.tenpai : t.noTenpai}`);
    line.appendChild(who);
    if (r.hand !== null) {
      const hand = el('span', 'rtenpai-hand'); // 整手作一个单元：放不下时整体换到下一行（TASK-045：名字 + 头像比方位词长）
      r.hand.forEach((f) => hand.appendChild(tileNode(f, 'xs')));
      line.appendChild(hand);
    }
    card.appendChild(line);
  });
  return card;
}

/** 逐笔表（TASK-075 §1.5）：每笔一行、四家增减（正绿负红、0 留空），末行合计 */
function stepsCard(b: BloodView): HTMLElement {
  const card = el('div', 'rcard');
  card.dataset.result = 'steps';
  card.appendChild(el('h3', '', text().paintResult.steps));
  const cell = (d: number): string => (d === 0 ? '' : signed(d));
  const t = table([...b.steps.map((r) => [r.label, ...r.delta.map(cell)]), [text().paintResult.total, ...b.total.map(cell)]], b.heads.map((_, i) => i + 1), ['', ...b.heads]);
  t.className = 'rt steps';
  card.appendChild(t);
  return card;
}

/** 流局四态（TASK-075 F10）：每家一行"已和 / 听牌 / 花猪 / 未听"，听牌者摊牌 */
function drawCard(rows: NonNullable<BloodView['draw']>, head = text().paintResult.draw): HTMLElement {
  const card = el('div', 'rcard');
  card.dataset.result = 'draw';
  card.appendChild(el('h3', '', head));
  rows.forEach((r) => {
    const line = el('div', 'rtenpai');
    line.dataset.state = r.state;
    const who = el('span', 'who');
    who.append(whoNode(r.who, r.avatar), `${text().paintResult.whoGap}${r.state}`);
    line.appendChild(who);
    if (r.hand !== null) {
      const hand = el('span', 'rtenpai-hand');
      r.hand.forEach((f) => hand.appendChild(tileNode(f, 'xs')));
      line.appendChild(hand);
    }
    card.appendChild(line);
  });
  return card;
}

/** 'blood' 写法（川式）：左栏和牌块（按发生顺序）与流局，右栏逐笔表与点数移动。
 *  drawHead 给出（血流，TASK-085 §1.5 ⑦）：区块标题按它，栅格带 data-scroll——左栏与逐笔表在卡内滚动，点数移动固定在右栏底。
 *  手机横屏版面（TASK-109，开发者 2026-11-30）：逐笔表并入左栏（和牌块之后），右栏只留点数移动——右栏在矮视口里放不下逐笔表 */
function bloodBody(v: RoundResultView, b: BloodView, phone: boolean): HTMLElement {
  const grid = el('div', 'rgrid blood');
  if (b.drawHead !== undefined) grid.dataset.scroll = '1';
  if (phone) grid.dataset.phone = '1';
  const left = el('div', 'rcol');
  b.wins.forEach((w) =>
    w.winners.forEach((x) => {
      const card = winnerCard(x);
      card.dataset.win = String(w.order);
      left.appendChild(card);
    }),
  );
  if (b.draw !== null) left.appendChild(drawCard(b.draw, b.drawHead));
  const right = el('div', 'rcol');
  if (phone) left.appendChild(stepsCard(b));
  else right.appendChild(stepsCard(b));
  right.appendChild(pointsCard(v.points, v.balanced, v.footnote));
  grid.append(left, right);
  return grid;
}

function roundBody(v: RoundResultView, phone: boolean): HTMLElement {
  if (v.blood !== undefined) return bloodBody(v, v.blood, phone);
  const grid = el('div', 'rgrid');
  const left = el('div', 'rcol');
  v.winners.forEach((w) => left.appendChild(winnerCard(w)));
  if (v.kind === 'exhaustive') left.appendChild(v.tenpai.length > 0 ? tenpaiCard(v.tenpai) : el('div', 'rcard', v.drawText ?? '')); // 台式流局无听牌行（TASK-068 F5）；说明句由样式给（068 I2）
  if (v.kind === 'abortive') left.appendChild(el('div', 'rcard', v.reason ?? text().paintResult.unknownReason));
  grid.append(left, pointsCard(v.points, v.balanced, v.footnote));
  return grid;
}

/** 终局统计四格（TASK-048；node7 的 KPI 横排，同辅助显示卡的格子样式） */
function statsNode(cells: readonly StatCell[], note: string): HTMLElement {
  const box = el('div', 'rstats');
  const row = el('div', 'kpi');
  cells.forEach((c) => {
    const cell = el('div', 'kcell');
    cell.dataset.stat = c.key;
    const v = el('div', 'v', c.value);
    if (c.unit !== '') v.appendChild(el('span', 'u', c.unit));
    cell.append(el('div', 'k', c.label), v);
    row.appendChild(cell);
  });
  box.append(row, el('div', 'rnote', note));
  return box;
}

function matchBody(v: MatchResultView): HTMLElement {
  const body = el('div', 'rcol');
  const card = el('div', 'rcard');
  card.appendChild(el('div', 'rnote', v.ruleLabel));
  const withPoints = v.rows.some((r) => r.points !== undefined);
  const t = text().paintResult;
  const rows = v.rows.map((r) => [r.rank === null ? '?' : t.rank(r.rank), whoNode(r.who, r.avatar), r.score.toLocaleString('en-US'), ...(withPoints ? [r.points ?? ''] : [])]);
  card.appendChild(withPoints ? table(rows, [2, 3], [t.rankHead, t.player, v.scoreHead, t.placement]) : table(rows, [2], [t.rankHead, t.player, v.scoreHead]));
  body.appendChild(card);
  if (v.stats !== undefined) body.appendChild(statsNode(v.stats, v.statsNote ?? ''));
  return body;
}

/** 终局左栏（TASK-052 §1.3，mockup rev052 C）：立绘 200 × 400 + "第 1 名 · 名字"；立绘加载失败 ⇒ onFail（浮层退回单栏） */
function championNode(c: Champion, onFail: () => void): HTMLElement {
  const col = el('div', 'champ');
  const img = el('img', 'av full') as HTMLImageElement;
  img.alt = '';
  img.addEventListener('error', onFail);
  img.src = c.full;
  col.append(img, el('div', 'champ-cap', text().paintResult.champion(c.name)));
  return col;
}

/** phone：手机横屏版面（TASK-109）——只改川式局结果的栏位分配，电脑版面不传、结构不变 */
export function overlayNode(o: Overlay, phone = false): HTMLElement {
  const champion = o.t === 'match' ? (o.view.champion ?? null) : null;
  const box = el('div', `overlay ${o.t}`);
  if (champion !== null) box.dataset.champion = champion.name; // 样式两栏、冒烟定位（类名不变）
  const card = el('div', 'card');
  const main = champion === null ? card : el('div', 'champ-main');
  const head = el('div', 'rhead');
  head.appendChild(el('h2', '', o.view.title));
  if (o.t === 'round') head.appendChild(el('span', 'badge', o.view.subtitle));
  main.appendChild(head);
  main.appendChild(o.t === 'round' ? roundBody(o.view, phone) : matchBody(o.view));
  const foot = el('div', 'rfoot');
  o.view.buttons.forEach((b) => foot.appendChild(buttonNode(b, o.onButton)));
  main.appendChild(foot);
  if (champion !== null) {
    const grid = el('div', 'champ-grid');
    const solo = (): void => {
      box.removeAttribute('data-champion');
      card.replaceChildren(...Array.from(main.childNodes)); // 同不带 champion 时的卡片结构（INV-A8）
    };
    grid.append(championNode(champion, solo), main);
    card.appendChild(grid);
  }
  box.appendChild(card);
  return box;
}
