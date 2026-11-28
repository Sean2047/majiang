// shell/bridge/matchSession.ts —— 可暂停的整场对局状态机（TASK-018 §1.2）
//
// 纯同步、无定时器、无 DOM：把 stepRound 的等待协议接成"在决策处 / 局末 / 场末暂停"的会话。
// 会话只看 agents[seat] 有没有 Selector（INV-A5），不区分谁是人；节奏是调用方的事。
// 未配 Selector 的座位都是"外部决策座位"：viewer 座位经 submit()，其余座位经 pendingRequest()/resume()（TASK-024）。
// seat === viewer 只决定暂停点携带什么数据（viewer 带 legalActions，其余不带），不决定会不会暂停。
// 与 headless/driver.ts 的 runMatch 做同一件事，二者等价性由黄金指纹测试守（§1.4）。
// TASK-055 §1.2：规则模块经 ruleset/registry 按 options.ruleId 取（每场一次，构造时）；未实现的规则集在构造时抛错。
// TASK-059 §1.2：港式接入。会话只经 MahjongRuleModule 接口调用（SessionModule：规则集自有类型擦除为会话用到的共同形状，
//   见 asSession）；MatchInfo 的本场 / 供托按字段存在取值（港式 MatchState 无此二字段，恒 0，RH-A1；立直逐字段不变）。
// TASK-075 §1.2（F5）：川式接入——SessionMatch 的 roundIndex / roundWind 改为可缺（川式整场状态没有），MatchInfo 取 history.length 与局面的 roundWind（恒东）；
//   立直 / 港 / 台两字段照旧存在，取值逐位不变。
// TASK-047：createSpectatorCore（事件按 'spectator' 投影 + 状态读取）只供 bridge/spectator.ts 构造观战视图（INV-A11）；
//   本模块在生产代码里只能被 bridge/index.ts 与 bridge/spectator.ts 引用（depcruise bridge-session-internal），index.ts 不导出它。
import { sessionRuleModule } from '../../ruleset/registry.js';
import type { RegisteredRuleModule, RuleId } from '../../ruleset/registry.js';
import type { MahjongState, GameEvent, Action, MahjongPlayerView, TileType, GameResult, HeldEvents, MahjongRuleModule, RuleTypes, Selector } from '../../families/mahjong/index.js';
import type { Seat } from '../../platform/seat.js';
import type { MatchInfo, PauseReason, ShowdownHand, StepOutput, TableView } from '../model/index.js';

/** 会话接受的同步决策者：任一规则集的 Selector（视图 ext 按规则集不同；会话只把该规则集 π 的产物交给它） */
export type SessionSelector = Selector<MahjongPlayerView<never>, Action>;

export interface MatchSessionOptions {
  /** 规则集（TASK-055 §1.2）；缺省 'riichi'（app 的生产调用方一律显式给出：牌谱 / 存档 / 主场的 ruleId） */
  readonly ruleId?: RuleId;
  readonly matchSeed: number;
  /** 本规则集的配置（须与 ruleId 配对：立直 RuleConfig、港式 MacauRuleConfig） */
  readonly config: RegisteredRuleModule['defaultConfig'];
  readonly seatCount: number;
  /** 每座位一个 Selector；undefined 座位由外部决策（viewer 经 submit()，其余经 pendingRequest()/resume()），个数与位置不限 */
  readonly agents: readonly (SessionSelector | undefined)[];
  readonly viewer: Seat;
}

/** 异步决策座位的请求（TASK-024）：view/legalActions 是与同步 Selector 同一对函数产出的拷贝，不与内部状态共享 */
export interface DecisionRequest {
  readonly seat: Seat;
  readonly view: MahjongPlayerView;
  readonly legalActions: readonly Action[];
  /** 本局序号＝match.history.length（TASK-029：AI 按局解析参数用；不是 PlayerView 之外的局面信息） */
  readonly roundOrdinal: number;
}

export interface MatchSession {
  /** 会话在创建 / submit / continueRound 时已推进到暂停点；本方法交出尚未取走的事件（已在暂停点则事件可能为空）。matchEnded 后抛错 */
  advance(): StepOutput;
  /** 仅当 pause.t==='humanDecision' 有效（aiDecision 暂停点调用抛错） */
  submit(action: Action): StepOutput;
  /** 仅当 pause.t==='aiDecision' 时非 null：该座位的视图与合法动作拷贝，交给外部决策者 */
  pendingRequest(): DecisionRequest | null;
  /** 仅当 pause.t==='aiDecision' 且 seat 等于暂停座位时有效（防异步乱序）；同步，走与 submit 相同的单步路径 */
  resume(seat: Seat, action: Action): StepOutput;
  /** 仅当 pause.t==='roundResult' 有效 */
  continueRound(): StepOutput;
  /** 当前暂停点，不推进 */
  readonly table: TableView;
  /** 当前局序号＝match.history.length（含连庄局，TASK-021 口径）；同步 AI 座位在被询问时读取（TASK-029） */
  readonly roundOrdinal: number;
}

/** 熔断上限，同 headless/driver.ts MAX_ROUND_STEPS：防的是会话自身的实现错误 */
const MAX_ROUND_STEPS = 5000;

function actionsEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && actionsEqual(ra[k], rb[k]));
}

/** 会话读到的 Match 级状态：四套规则共有的字段；本场 / 供托只有立直有（港式 RH-A1 无）；
 *  局序 / 圈风川式没有（RC-F1 无圈风，盘序 ＝ history.length：每盘都计，TASK-075 F5）⇒ 可缺，缺则按 history.length / 局面的 roundWind 取 */
export interface SessionMatch {
  readonly matchSeed: number;
  readonly roundIndex?: number;
  readonly roundWind?: TileType;
  readonly dealer: Seat;
  readonly honba?: number;
  readonly riichiSticks?: number;
  readonly scores: readonly number[];
  readonly history: readonly GameResult[];
  readonly phase: 'playing' | 'ended';
  readonly finalRanking: readonly number[] | null;
}
type SessionSetup = { readonly seed: number };
/** 会话眼里的规则模块类型（规则集自有的配置 / ext / 统计类型擦除；视图 ext 记为 never：只原样交给同一规则集的 Selector 与 TableView） */
interface SessionTypes extends RuleTypes {
  readonly config: RegisteredRuleModule['defaultConfig'];
  readonly ext: unknown;
  readonly viewExt: never;
  readonly match: SessionMatch;
  readonly setup: SessionSetup;
  readonly advance:
    | { readonly t: 'continue'; readonly match: SessionMatch; readonly setup: SessionSetup }
    | { readonly t: 'ended'; readonly match: SessionMatch; readonly event: Extract<GameEvent, { t: 'GameEnded' }> };
}
export type SessionModule = MahjongRuleModule<SessionTypes>;
/** 会话持有的局面（配置为本规则集的配置，ext 擦除） */
export type SessionState = MahjongState<SessionTypes['config'], unknown>;

/** 唯一的类型擦除点：注册表按 ruleId 配对给出模块；会话之后只传本模块自己产出的局面 / 视图 / Match 状态，配置由调用方按同一 ruleId 给出 */
const asSession = (m: RegisteredRuleModule): SessionModule => m as unknown as SessionModule;

/** 本场的规则模块：经注册按 ruleId 取（TASK-055 §1.2）；未实现 / 未知的 id 由注册抛错 */
export const rulesOf = (options: MatchSessionOptions): SessionModule => asSession(sessionRuleModule(options.ruleId ?? 'riichi'));

function validate(options: MatchSessionOptions): void {
  const { agents, seatCount, viewer } = options;
  if (agents.length !== seatCount) {
    throw new Error(`createMatchSession: agents.length ${agents.length} !== seatCount ${seatCount}`);
  }
}

/** 状态泄露测试用探针：读取会话内部持有的状态，仅由同目录测试使用，不经 index.ts 导出 */
export interface SessionInternals {
  readonly match: SessionMatch;
  readonly state: SessionState;
}

/** 仅测试经 createMatchSessionWithProbe 取用；不经 index.ts 导出 */
const INTERNALS = new WeakMap<object, () => SessionInternals>();

type Pause = 'decision' | 'roundResult' | 'matchEnded';
type Agents = readonly (SessionSelector | undefined)[];

class Session implements MatchSession {
  #match: SessionMatch;
  #state: SessionState;
  #roundEvents: GameEvent[] = [];
  #delivery: HeldEvents;
  #pause: Pause = 'decision';
  #pauseSeat: Seat;
  #outbox: GameEvent[] = [];
  #cached: TableView | null = null;
  readonly #seenSeeds = new Set<number>(); // INV-B10 第二面：每场一个
  /** 本场的规则模块（构造时经注册取一次） */
  readonly #rules: SessionModule;
  readonly #config: SessionTypes['config'];
  readonly #agents: Agents;
  readonly #viewer: Seat;
  /** 事件投影的观察者：人机对局 ＝ viewer；观战核心 ＝ 'spectator'（只影响交出的事件，不影响暂停协议与视图） */
  readonly #eventViewer: Seat | 'spectator';

  constructor(options: MatchSessionOptions, eventViewer: Seat | 'spectator' = options.viewer) {
    validate(options);
    this.#rules = rulesOf(options);
    this.#delivery = this.#rules.EMPTY_DELIVERY;
    this.#config = options.config;
    this.#agents = options.agents;
    this.#viewer = options.viewer;
    this.#eventViewer = eventViewer;
    this.#pauseSeat = options.viewer;
    this.#match = this.#rules.createMatch(options.matchSeed, options.config, options.seatCount);
    this.#state = this.#initRound(this.#rules.initialRoundSetup(this.#match));
    this.#runToPause();
    // 探针只登记在模块内 WeakMap：会话对象本身运行时不带任何状态属性（W2）
    INTERNALS.set(this, () => ({ match: this.#match, state: this.#state }));
  }

  get table(): TableView {
    if (this.#cached === null) {
      // project() 的返回值与 state 共享数组（ownHand/discards/scores…），交出前做一次拷贝（§1.5 ①）
      this.#cached = {
        match: this.#buildMatchInfo(),
        view: structuredClone(this.#rules.project(this.#state, this.#viewer)),
        pause: this.#buildPause(),
        handSize: this.#state.wall.layout.dealtCount / this.#state.hands.length,
        showdown: this.#buildShowdown(),
      };
    }
    return this.#cached;
  }

  get roundOrdinal(): number {
    return this.#match.history.length;
  }

  advance(): StepOutput {
    if (this.#pause === 'matchEnded') throw new Error('advance(): match ended');
    return this.#takeOutput();
  }

  submit(action: Action): StepOutput {
    if (this.#pause !== 'decision' || this.#pauseSeat !== this.#viewer) {
      throw new Error(`submit(): not awaiting the viewer's decision (pause=${this.#pause}, seat=${this.#pauseSeat})`);
    }
    return this.#decide('submit', action);
  }

  pendingRequest(): DecisionRequest | null {
    if (this.#pause !== 'decision' || this.#pauseSeat === this.#viewer) return null;
    const seat = this.#pauseSeat;
    // 与 stepRound 同一对函数（round.ts）：宿主看到的与同步 Selector 看到的逐位相同；拷贝后交出
    return {
      seat,
      view: structuredClone(this.#rules.project(this.#state, seat)),
      legalActions: structuredClone(this.#rules.legalActions(this.#state, seat)),
      roundOrdinal: this.roundOrdinal,
    };
  }

  resume(seat: Seat, action: Action): StepOutput {
    if (this.#pause !== 'decision' || this.#pauseSeat === this.#viewer) {
      throw new Error(`resume(): not awaiting an external decision (pause=${this.#pause}, seat=${this.#pauseSeat})`);
    }
    if (seat !== this.#pauseSeat) throw new Error(`resume(): seat ${seat} is not the pending seat ${this.#pauseSeat}`);
    return this.#decide('resume', action);
  }

  /** submit/resume 共用：校验合法 → 作为决策座位 Selector 的一次性返回值交给 stepRound */
  #decide(who: 'submit' | 'resume', action: Action): StepOutput {
    const seat = this.#pauseSeat;
    action = structuredClone(action); // 调用方事后修改不得影响内部数据（N1）
    if (!this.#rules.legalActions(this.#state, seat).some((a) => actionsEqual(a, action))) {
      throw new Error(`${who}(): action ${JSON.stringify(action)} is not legal for seat ${seat}`);
    }
    this.#stepOnce(this.#agents.map((a, s) => (s === seat ? () => action : a)));
    this.#runToPause();
    return this.#takeOutput();
  }

  continueRound(): StepOutput {
    if (this.#pause !== 'roundResult') throw new Error(`continueRound(): round not finished (pause=${this.#pause})`);
    const outcome = this.#rules.advanceMatch(this.#match, this.#roundEvents, this.#rules.settle(this.#state));
    this.#match = outcome.match;
    if (outcome.t === 'ended') {
      this.#emit(outcome.event);
      this.#pause = 'matchEnded';
      this.#cached = null;
    } else {
      this.#state = this.#initRound(outcome.setup);
      this.#roundEvents = [];
      this.#delivery = this.#rules.EMPTY_DELIVERY;
      this.#runToPause();
    }
    return this.#takeOutput();
  }

  /** 开局点：先做 INV-B10 第二面自校验（同场内逐局种子互不相同），再 init */
  #initRound(setup: SessionSetup): SessionState {
    this.#rules.assertRoundSeedFresh(this.#seenSeeds, this.#match.matchSeed, setup.seed);
    return this.#rules.init(setup, this.#config);
  }

  /** 投影 + 拷贝后入队；null（该观察者不可见）丢弃 */
  #emit(e: GameEvent): void {
    const projected = this.#rules.projectEvent(e, this.#eventViewer);
    if (projected !== null) this.#outbox.push(structuredClone(projected));
  }

  /** 执行一步并投递事件；返回 false 表示决策座位在等待（无状态变化） */
  #stepOnce(stepAgents: Agents): boolean {
    const step = this.#rules.stepRound(this.#state, stepAgents);
    if (step.t === 'awaiting') {
      this.#pause = 'decision';
      this.#pauseSeat = step.seat;
      return false;
    }
    const before = this.#state.phase;
    this.#state = step.state;
    this.#roundEvents.push(...step.events);
    const d = this.#rules.deliverStep(this.#delivery, before, this.#state.phase, step.events);
    this.#delivery = d.held;
    d.delivered.forEach((e) => this.#emit(e));
    return true;
  }

  #runToPause(): void {
    this.#cached = null;
    for (let steps = 0; ; steps++) {
      if (steps >= MAX_ROUND_STEPS) {
        throw new Error(`MatchSession: exceeded step limit ${MAX_ROUND_STEPS} — likely a session bug (stuck pending)`);
      }
      if (this.#state.phase.t === 'Ended') {
        this.#pause = 'roundResult';
        return;
      }
      if (!this.#stepOnce(this.#agents)) return;
    }
  }

  #takeOutput(): StepOutput {
    const events = this.#outbox;
    this.#outbox = [];
    return { events, table: this.table };
  }

  #buildMatchInfo(): MatchInfo {
    const m = this.#match;
    return {
      // 无局序的规则集（川式 / 血流）：盘序 ＝ history.length；整场结束时 history 已含最后一盘 ⇒ 取最后一盘（TASK-085 ▢-9，REVIEW-TASK-075 I1"第 9 盘"）
      roundIndex: m.roundIndex ?? (m.phase === 'ended' ? Math.max(0, m.history.length - 1) : m.history.length),
      roundWind: m.roundWind ?? this.#state.roundWind,
      dealer: m.dealer,
      honba: m.honba ?? 0,
      riichiSticks: m.riichiSticks ?? 0,
      scores: m.scores.slice(),
      phase: m.phase,
      finalRanking: m.finalRanking === null ? null : m.finalRanking.slice(),
    };
  }

  /** 局末才公开四家手牌；其余暂停点恒 null（INV-A10）。tiles 是拷贝，不与 state.hands 共享（TASK-020 §1.6）。
   *  反向写法：只有明确的局末/场末才亮牌，以后再加暂停点默认不亮（失败方向安全，TASK-024） */
  #buildShowdown(): readonly ShowdownHand[] | null {
    if (this.#pause !== 'roundResult' && this.#pause !== 'matchEnded') return null;
    return this.#state.hands.map((h, seat) => ({ seat, tiles: h.slice() }));
  }

  #buildPause(): PauseReason {
    switch (this.#pause) {
      case 'decision':
        // viewer 座位带 legalActions；其余座位只带 seat（合法动作经 pendingRequest 交外部决策者，不进渲染侧）
        return this.#pauseSeat === this.#viewer
          ? { t: 'humanDecision', seat: this.#pauseSeat, legalActions: structuredClone(this.#rules.legalActions(this.#state, this.#pauseSeat)) }
          : { t: 'aiDecision', seat: this.#pauseSeat };
      case 'roundResult':
        return { t: 'roundResult', endsMatch: this.#rules.advanceMatch(this.#match, this.#roundEvents, this.#rules.settle(this.#state)).t === 'ended' };
      case 'matchEnded':
        return { t: 'matchEnded' };
    }
  }
}

export function createMatchSessionWithProbe(options: MatchSessionOptions): {
  session: MatchSession;
  probe: () => SessionInternals;
} {
  const session = new Session(options);
  const read = INTERNALS.get(session)!;
  return { session, probe: read };
}

export function createMatchSession(options: MatchSessionOptions): MatchSession {
  return new Session(options);
}

/** 观战核心（TASK-047 §1.3）：事件按 'spectator' 投影的会话 + 内部状态读取；只由 bridge/spectator.ts 使用，不经 index.ts 导出（INV-A11） */
export function createSpectatorCore(options: MatchSessionOptions): { session: MatchSession; read: () => SessionInternals } {
  const session = new Session(options, 'spectator');
  return { session, read: INTERNALS.get(session)! };
}
