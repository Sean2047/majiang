// app/game.ts —— 屏幕胶水（TASK-019 §1.3 → TASK-020 §1.3）：flow 状态 → layout / 视图 → paint
//
// 只有"持有流程 / 把状态翻成 ScreenModel / 转发点击"。不判断能不能吃、不看 Phase、不算点数（DEC-074）：
// 哪些按钮可点由 legalActions 经 render/intent 决定；结果屏内容全部来自 TableView + 整局 events（render/resultView）。
// TASK-032（DEC-120 ②，修订 DEC-074 ②）：多一件事——把观察者视图交给 analyze 取辅助显示数据，不判断规则、只转交。
// TASK-046：屏幕分发表（屏 → 绘制函数，startApp 只做装配）；VenueSelect、准备屏规则 / 你的座位、开新局两步确认。
// TASK-045：准备屏对手编成与"更换"面板（面板状态在本层，flow 仍在 prep）；对局与结果屏的名字 + 头像（SeatFaces，旧牌谱无身份时不传）。
// TASK-048：对局屏操作条右侧"自动（置灰）· 帮助 · 退出"；帮助浮层开关在本层（AppCtx.help，不暂停对局，DEC-160 ⑥）；
//   终局屏副标题"<主场> · <局制> · 全 N 局"、得分列与四项统计（matchSummary.ts）。
// TASK-043：设置屏四区块的接线（节奏写进设置、每场开局读一次；导出 / 导入 / 删除经 saveControl）。
// TASK-047：操作条"自动"接通（托管，matchFlow.setAuto）；局结果 / 终局浮层开着时"帮助"置灰（REVIEW-TASK-048 I1）；
//   名字只把牌谱 viewer 座位的 null 显示为"你"（REVIEW-TASK-045 I2）；观战屏（node5b）——观战由本层经 spectateFor 装配（spectate.ts），flow 只持有它。
// TASK-050：牌谱屏（node8，records.ts）与牌谱查看（replay.ts，由本层经 replayFor 装配）；观战 / 牌谱查看两屏的绘制搬到 watch.ts。
// TASK-059：按本场规则集选桌面样式（tableStyle.ts）交渲染器；过水提示（港式）作为中性文字进中央框；帮助 / 准备屏规则区块、
//   终局副标题与统计、存档进度行、"关于"两行按规则集；按 seed 观战可选规则集（▢-6）。
// TASK-087：语音播报——本层建播放器（voicePlayer.ts），用户每次点击调 unlock（首次建 AudioContext 并载入语音包，EV-6.6），
//   交给 flow（人机对局）与观战作播报出口；牌谱查看不传（不播）。TASK-090：播放器外包一层时序（voiceTiming.ts createVoiceSink），
//   出口带段 · 等待 · 播放；时钟 performance.now()。设置屏"声音"区块的开关进存档（SaveSettings.voice），每步播放时读。
// TASK-098："更换"面板内的人物文字编辑（personEdit.ts；状态 c.swap.edit）——确认即写存档 people；每次绘制前 setPeopleEdits（同 applyLocale）；
//   英文界面的桌面名牌只显示姓（facesOf / watchFaces 给 SeatFace.plate，§1.4）。
// TASK-099：准备屏"你的座位"卡片"你的角色"一行与本家模式的"更换"面板（c.swap.own）；所选角色只在 flow 的准备态里（不写存档）。
//   牌谱 viewer 位有身份时 facesOf 与对手同样给 personFace（本家手牌行右端出头像 ＋ 名牌，渲染层现成）。
// TASK-100："更换"面板的"更换形象"（选图 → 取景页 c.swap.crop：立绘 → 在立绘内框头像 → 确认 ⇒ 两张各编码一次、一次写 KV 键 portraits，
//   写入成功才换图，☑-7；两步一起换为 DEC-待编号（100-6））；
//   换上的图在 Gallery（启动时与存档一起读）；每次绘制前 setPortraitUrls（同 setPeopleEdits）；导入 / 删除存档连同图一起替换。
// TASK-103："更换"面板的"恢复默认"（c.swap.restore）：确认 ⇒ 先删该人换上的图（KV，等待）、成功后再提交去掉该人文字修改的存档（restorePerson）。
//   图片管线（解码 / 编码 / blob: URL）经 AppDeps.images 注入（生产 browserImages）。
// TASK-111：存档写入、立绘写入、导入 / 删除都登记进 Boot.writes（inflight.ts）；SW 装好待重载时主界面先等在途写入结束、仍在主界面才重载（§1.3，TD-A76）。
//   设置屏改为按块重画（settings.ts paintSettings，§1.4）——本层照旧每次改动后 redraw，由 paintSettings 只换变了的块。
import {
  layoutTable,
  drawnTileOf,
  controlsOf,
  SUPPORTED_SEAT_COUNT,
  eventLineOf,
  roundResultView,
  matchResultView,
  choiceOptions,
  paintTable,
  assistCells,
  playerName,
  viewportMode,
  riverRowCountsOf,
} from '../shell/render/index.js';
import { currentLocale, setLocale, text } from '../shell/text/index.js';
import type { Locale } from '../shell/text/index.js';
import { zhHans } from '../shell/text/zh-Hans.js';
import type { AssistCell, AssistToggles, HelpPanel, Overlay, ResultButtonId, ScreenModel, SeatFaces, SideKeys } from '../shell/render/index.js';
import type { MahjongHandAnalysis, MahjongPlayerView, TableView } from '../shell/model/index.js';
import { isRuleId } from '../ruleset/registry.js';
import type { SessionRuleId } from '../ruleset/registry.js';
import { createFlow, parseSeedParam } from './flow.js';
import { createSpectate } from './spectate.js';
import type { Spectate } from './spectate.js';
import { createReplay, readRecord } from './replay.js';
import type { Replay } from './replay.js';
import { paintReplay, paintSpectate } from './watch.js';
import { paintRecords, parseSeedInput } from './records.js';
import type { Flow, FlowOptions, MatchFlow, Screen } from './flow.js';
import { paintHome } from './home.js';
import type { HomeDownload, ResumeCard } from './home.js';
import { alwaysReady, percentOf } from './readiness.js';
import { createInflight } from './inflight.js';
import type { Inflight } from './inflight.js';
import type { ReadinessHandle } from './readiness.js';
import { wechatBackOf } from './wechat.js';
import type { WechatEnv } from './wechat.js';
import { anyOn, paintSettings, saveToggles, sizeLabel, twoStep } from './settings.js';
import type { SettingsModel, TwoStep } from './settings.js';
import { downloadJson, downloadRecord, identitiesOf } from './matchRecord.js';
import type { MatchRecord } from './matchRecord.js';
import { opponentRowsOf, paintSwap, swapModelOf } from './swapPanel.js';
import type { SwapState } from './swapPanel.js';
import type { Identities } from './identities.js';
import { nameOf, profileOf, ROSTER } from './roster.js';
import type { AiProfile } from './roster.js';
import { setPeopleEdits, withoutPerson, withPersonEdit } from './people.js';
import { draftOf, previewEdit, startEdit } from './personEdit.js';
import type { EditModel, EditState } from './personEdit.js';
import { avatarOf, championOf, personFace, setPortraitUrls } from './portraits.js';
import { createGallery, MAX_INPUT_BYTES, MAX_INPUT_MB, withoutPortraits, withPortrait, writePortraits } from './portraitStore.js';
import type { Gallery, PortraitKind, PortraitSet } from './portraitStore.js';
import { avatarRect, browserImages, cropRect, frameWidthOf, initialAvatar, initialFraming } from './portraitCrop.js';
import type { CropModel, CropState, ImagePipeline } from './portraitCrop.js';
import type { ImageError, RestoreModel } from './swapPanel.js';
import type { AiHooks } from './aiClient.js';
import { levelLabel, paintPrep, saveLevel } from './prep.js';
import type { DifficultyLevel, OwnRow } from './prep.js';
import { aiVersionLabel, analyzeOf, DEFAULT_RULE_ID, VIEWER, rulesetLabel } from './session.js';
import { rulesFor, venueTaglineOf, venueText } from './rules.js';
import { bloodInputOf, passedNoteOf, tableExtrasOf, tableStyleOf } from './tableStyle.js';
import { matchSummaryOf, resultLabel } from './matchSummary.js';
import { VENUES } from './venues.js';
import { paintVenueSelect } from './venueSelect.js';
import type { VenueCard } from './venueSelect.js';
import { emptySave, finishedSummary, inProgressOf, loadSave, recentIdentities, settingsFromLegacy, voiceOn, withFinished, withInProgress, withPeople, withSettings, writeSave } from './save.js';
import type { KvStore, LegacyStore, Loaded, SaveData, SaveSettings } from './save.js';
import { idbStore } from './idbStore.js';
import { persistedLabel, progressLabel, saveBytes, saveControl, saveFileName } from './saveControl.js';
import type { SaveControl } from './saveControl.js';
import { timerSchedule } from './pacing.js';
import type { PacingSpeed, Schedule } from './pacing.js';
import { createVoicePlayer } from './voicePlayer.js';
import type { AudioContextLike, VoicePlayer } from './voicePlayer.js';
import { createVoiceSink } from './voiceTiming.js';
import type { VoiceSink } from './voiceTiming.js';
import { loadVoicePack } from './voiceData.js';

/** 构建时注入的提交短号（vite.config.mjs define）；vitest / tsc 产物下无定义 */
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

/** 按座位的名字与头像：有身份 ⇒ 名字 + 头像；无身份时牌谱 viewer 座位为"你"，其余退回方位词（REVIEW-TASK-045 I2）；
 *  牌谱无身份（v2–v4）⇒ undefined，渲染器退回方位词 */
export function facesOf(record: MatchRecord): SeatFaces | undefined {
  const ids = identitiesOf(record);
  if (ids === null) return undefined;
  return ids.map((id, seat) => {
    const p = id === null ? undefined : profileOf(id);
    return id === null || p === undefined ? { name: playerName(seat, record.viewer, ids.length), avatar: null } : personFace(p);
  });
}

/** 川式逐笔行名 / 中央框行里的称呼：有名字用名字（英文为姓名，不取名牌的姓，TASK-098 ☑-2），否则"你 / 下家…"（TASK-075）；
 *  导出供测试（TASK-099 DoD 5 ②，台账 REVIEW-TASK-098 I4） */
export const nameOfSeat =
  (faces: SeatFaces | undefined) =>
  (seat: number): string =>
    faces?.[seat]?.name ?? playerName(seat, VIEWER, SUPPORTED_SEAT_COUNT);

function overlayOf(flow: Flow, m: MatchFlow, faces: SeatFaces | undefined): Overlay | null {
  const { table } = m.state.out;
  if (table.pause.t === 'matchEnded') {
    const onButton = (id: ResultButtonId): void => {
      if (id === 'again') flow.again();
      else if (id === 'home') flow.toHome();
      else if (id === 'export') downloadRecord(m.state.record);
    };
    const { tallies } = m.state;
    const champion = championOf(table.match.finalRanking, identitiesOf(m.state.record));
    const view = matchResultView(table, resultLabel(tallies.length, m.ruleId), faces, matchSummaryOf(table, tallies, m.ruleId), champion, tableStyleOf(m.ruleId));
    return { t: 'match', view, onButton };
  }
  if (table.pause.t === 'roundResult' && m.state.resultOpen) {
    const blood = bloodInputOf(m.ruleId, m.state.roundEvents, nameOfSeat(faces)); // 川式（TASK-075 §1.5）；其余 undefined
    return { t: 'round', view: roundResultView(table, m.state.roundEvents, faces, 'relation', tableStyleOf(m.ruleId), blood), onButton: (id) => m.choose(id) };
  }
  return null;
}

/**
 * 辅助显示格：只在决策暂停点（humanDecision / aiDecision）且至少一项开着时调用 analyze（INV-B3：值只来自它）；
 * 局末/场末有浮层且视图可能是和了手牌，给空数组。analyzeFn 供测试注入计数。
 */
export function assistFor(
  table: TableView,
  toggles: AssistToggles,
  analyzeFn: (v: MahjongPlayerView) => MahjongHandAnalysis | null = analyzeOf(DEFAULT_RULE_ID),
): readonly AssistCell[] {
  const t = table.pause.t;
  if (!anyOn(toggles) || (t !== 'humanDecision' && t !== 'aiDecision')) return [];
  if (table.view.phase.t === 'Collect') return []; // 局前两步（换三张 / 定缺）不给辅助（TASK-075 ▢-10）
  return assistCells(analyzeFn(table.view), toggles);
}

function modelOf(flow: Flow, m: MatchFlow, toggles: AssistToggles): ScreenModel {
  const { table, events } = m.state.out;
  const p = table.pause;
  const faces = facesOf(m.state.record);
  const style = tableStyleOf(m.ruleId);
  const extras = tableExtrasOf(m.ruleId, table, m.state.roundEvents, nameOfSeat(faces), 'match'); // 川式附加数据（TASK-075）；其余 undefined
  const mode = viewportMode(); // 手机横屏宽舞台（TASK-109）：牌河每行张数与舞台同一判定
  return {
    layout: layoutTable(table, drawnTileOf(table, events), m.state.lastDiscard, faces, style, extras, riverRowCountsOf(mode)),
    phone: mode === 'phone',
    // 托管开着或宿主请求在途：手牌照常显示但不可点
    controls:
      p.t === 'humanDecision' && !m.state.auto && !m.state.autoPending ? controlsOf(p.legalActions, m.state.selection, style.omitSlots, style.redFives, table.view.ownHand) : null,
    choice: p.t === 'roundResult' && !m.state.resultOpen ? { options: choiceOptions(table), onChoose: (id) => m.choose(id) } : null,
    onClick: (c) => m.click(c),
    overlay: overlayOf(flow, m, faces),
    eventLine: eventLineOf(events, VIEWER, SUPPORTED_SEAT_COUNT, undefined, style.redFives),
    seed: m.seed,
    notice: flow.notice,
    assist: assistFor(table, toggles, analyzeOf(m.ruleId)),
    status: p.t === 'humanDecision' || p.t === 'aiDecision' ? passedNoteOf(m.ruleId, table.view) : null, // 过水（港式 / 台式）：只在对局进行中
  };
}

/** 浏览器侧 AI 通道钩子：冒烟用的 <html> 标记 + 出错即整页报错 */
function browserHooks(root: HTMLElement): AiHooks {
  let failed = false;
  return {
    // 冒烟用：Worker 真的被创建并应答握手（INV-A4 的浏览器侧证据）
    // 每个 Worker 决策应答累计一次：打牌时观察 <html data-ai-decisions> 递增即证明对手经 Worker 在动
    onDecision: () => {
      const el = document.documentElement;
      el.setAttribute('data-ai-decisions', String(Number(el.getAttribute('data-ai-decisions') ?? '0') + 1));
    },
    onReady: () => document.documentElement.setAttribute('data-ai-ready', '1'),
    // 不回退同步、不重试：S5 开发阶段错误应响（TASK-024 §6-4）；幂等，通道级错误可能连报
    onError: (e) => {
      if (failed) return;
      failed = true;
      console.error(e);
      root.textContent = text().app.aiError(e.message);
    },
  };
}

/** 启动时读存档至多等这么久（IndexedDB 卡住时按无存档运行，且本次不写，免得覆盖读不到的存档） */
const LOAD_TIMEOUT_MS = 3000;
/** 超时后本场不写存档：须告诉玩家（REVIEW-TASK-042 I2）——测试用别名（恒取简体表，TASK-094 DoD 8）；界面经 text() 取 */
export const LOAD_TIMEOUT_NOTICE = zhHans.app.loadTimeout;

async function loadWithTimeout(kv: KvStore, legacy: () => LegacyStore): Promise<Loaded> {
  const timeout = new Promise<Loaded>((resolve) =>
    setTimeout(() => resolve({ save: emptySave(settingsFromLegacy(legacy)), portraits: {}, writable: false, notice: text().app.loadTimeout, source: 'fallback' }), LOAD_TIMEOUT_MS),
  );
  return Promise.race([loadSave(kv, legacy), timeout]);
}

/** navigator.storage.persist()：调用一次，结果写 <html data-storage-persisted>（TASK-043 显示用），不阻塞 */
function requestPersist(): void {
  const el = document.documentElement;
  try {
    void navigator.storage
      .persist()
      .then((ok) => el.setAttribute('data-storage-persisted', String(ok)))
      .catch(() => el.setAttribute('data-storage-persisted', 'false'));
  } catch {
    el.setAttribute('data-storage-persisted', 'false');
  }
}

interface SaveSink {
  readonly current: () => SaveData;
  readonly commit: (f: (s: SaveData) => SaveData) => void;
  /** 导入 / 删除已落盘（TASK-043）：换内存存档，此后可写（读不懂的原存档已被替换或删除） */
  readonly replace: (next: SaveData) => void;
  /** 本次可写（读不懂 / 读档超时 ⇒ false，直到导入或删除）；换图时也看它（TASK-100 ☑-7） */
  readonly writable: () => boolean;
}

/** 内存里的当前存档 + 异步落盘（不等待、失败静默，EV-7.3；在途登记进 writes，TASK-111）；每次成功写入累计 <html data-save-writes>（冒烟用） */
function saveSink(kv: KvStore, loaded: Loaded, writes: Inflight): SaveSink {
  let save = loaded.save;
  let writable = loaded.writable;
  const el = document.documentElement;
  const commit = (f: (s: SaveData) => SaveData): void => {
    save = f(save);
    if (!writable) return;
    void writes.track(writeSave(kv, save)).then((ok) => (ok ? el.setAttribute('data-save-writes', String(Number(el.getAttribute('data-save-writes') ?? '0') + 1)) : undefined));
  };
  return { current: () => save, commit, replace: (next) => ((save = next), (writable = true)), writable: () => writable };
}

/** 存档 ⇄ 流程的接线：进行中对局每个存档点写 inProgress，整场结束写 recentMatches，「放弃这局」清 inProgress */
function saveHooks(commit: (f: (s: SaveData) => SaveData) => void): Pick<FlowOptions, 'onSave' | 'onAbandon'> {
  return {
    onSave: (st) => commit((sv) => (st.out.table.pause.t === 'matchEnded' ? withFinished(sv, finishedSummary(st, Date.now())) : withInProgress(sv, inProgressOf(st)))),
    onAbandon: () => commit((sv) => withInProgress(sv, null)),
  };
}

function resumeCardOf(flow: Flow, save: SaveData): ResumeCard | null {
  const p = save.inProgress;
  if (!flow.resumable || p === null) return null;
  const summary = progressLabel(p.summary, p.record);
  const onContinue = (): void => {
    const t0 = performance.now();
    flow.continueMatch();
    document.documentElement.setAttribute('data-resume-ms', (performance.now() - t0).toFixed(1)); // M5：按 trail 驱动到中断点的墙钟（TASK-042 §1.7）
  };
  return { summary, error: flow.resumeError, onContinue, onAbandon: () => flow.abandon() };
}

/** 设置双写：存档 + localStorage 旧键（DEC-145 ▢-4；IndexedDB 不可用时旧键就是唯一来源） */
function settingsWriter(store: () => LegacyStore, commit: (f: (s: SaveData) => SaveData) => void): (next: SaveSettings) => void {
  return (next) => {
    saveToggles(store, next.assist);
    saveLevel(store, next.difficulty);
    commit((sv) => withSettings(sv, next));
  };
}

type SettingsUpdate = (f: (s: SaveSettings) => SaveSettings) => void;

/** 设置屏的模型（TASK-043 §1.4）：设置的读改写经 update，存档动作经 ctl；显示数据在这里取齐，settings.ts 只画 */
/** 音量（TASK-102）：拖动中只改增益（不重画、不写档，F2）；松手写档、**不重画**（重画会重建滑块、焦点落到 body，方向键只能走一步——REVIEW-TASK-102 W1；百分数已在 input 里更新），开关开且语音包就绪时试听"开局"（DEC-340 ☑-2；音量 0 ⇒ enabled 假、不播） */
function volumeHandlers(player: VoicePlayer, write: SettingsUpdate): Pick<SettingsModel, 'onVolumeInput' | 'onVolumeChange'> {
  return {
    onVolumeInput: (v) => player.setVolume(v),
    onVolumeChange: (v) => {
      player.setVolume(v);
      write((s) => ({ ...s, volume: v }));
      player.play(['v_start']);
    },
  };
}

function settingsModelOf(settings: SaveSettings, update: SettingsUpdate, write: SettingsUpdate, sv: SaveData, portraits: PortraitSet, ctl: SaveControl, onBack: () => void, player: VoicePlayer): SettingsModel {
  return {
    toggles: settings.assist,
    onToggle: (k) => update((s) => ({ ...s, assist: { ...s.assist, [k]: !s.assist[k] } })),
    onBack,
    pacing: settings.pacing,
    onSpeed: (speed: PacingSpeed) => update((s) => ({ ...s, pacing: { ...s.pacing, speed } })),
    onAutoAdvance: () => update((s) => ({ ...s, pacing: { ...s.pacing, autoAdvance: !s.pacing.autoAdvance } })),
    voice: settings.voice,
    onVoice: () => update((s) => ({ ...s, voice: !s.voice })),
    volume: settings.volume,
    ...volumeHandlers(player, write),
    locale: settings.locale,
    onLocale: (locale: Locale) => update((s) => ({ ...s, locale })),
    save: {
      current: sv.inProgress === null ? text().settings.noProgress : progressLabel(sv.inProgress.summary, sv.inProgress.record),
      size: sizeLabel(saveBytes(sv, portraits)),
      persisted: persistedLabel(document.documentElement.getAttribute('data-storage-persisted')),
      message: ctl.message,
      deleteArmed: ctl.deleteArmed,
      onExport: () => downloadJson(saveFileName(new Date()), ctl.exportText()),
      onImport: (text) => void ctl.importText(text),
      onDelete: () => ctl.deleteClick(),
    },
    about: {
      ruleset: rulesetLabel(),
      aiVersion: aiVersionLabel(),
      build: BUILD_ID,
      network: text().settings.networkNote,
      tileArt: text().credits.tileArt,
      portraits: text().credits.portraits,
      voice: text().credits.voice,
      license: text().credits.license,
    },
  };
}

/** 导入 / 删除已落盘：换内存存档、旧键同步（双写，DEC-147 ▢-7）、flow 换可继续的对局与档位；返回新设置 */
function adoptSave(next: SaveData, sink: SaveSink, store: () => LegacyStore, flow: Flow): SaveSettings {
  sink.replace(next);
  saveToggles(store, next.settings.assist);
  saveLevel(store, next.settings.difficulty);
  flow.adopt(next.inProgress, next.settings.difficulty);
  return next.settings;
}

/** 测试注入（TASK-046 §1.8）：计时器（开新局确认 / 删除存档确认；TASK-048 起也是对局节奏的计时器）与流程的会话工厂 / 宿主传输；生产缺省 */
export interface AppDeps {
  readonly schedule?: Schedule;
  /** 语音时序的时钟（TASK-090；缺省 performance.now()；测试与假时钟计时器一并注入） */
  readonly now?: () => number;
  readonly flow?: Partial<Pick<FlowOptions, 'sessionFor' | 'opponents' | 'newSeed' | 'transportFor'>>;
  /** 图片管线（TASK-100；缺省 browserImages：createImageBitmap ＋ canvas）；测试注入假管线 */
  readonly images?: ImagePipeline;
  /** 下载完再开局（TASK-110 §1.3；main.ts 给，缺省恒就绪——node 测试与改动前相同） */
  readonly readiness?: ReadinessHandle;
  /** 返回微信（TASK-110 §1.4；main.ts 给，缺省不画键） */
  readonly wechat?: WechatEnv;
}

/** 各屏绘制函数共用的装配（TASK-046 §1.2：原 startApp draw 闭包里的变量收拢于此）；settings / saveNotice 可变 */
interface AppCtx {
  readonly root: HTMLElement;
  readonly flow: Flow;
  readonly sink: SaveSink;
  readonly kv: KvStore;
  /** 换上的头像 / 立绘（TASK-100） */
  readonly gallery: Gallery;
  /** 换图 / 恢复默认对 KV 键 portraits 的写入排成一列（REVIEW-TASK-103 W1）：队尾 */
  portraitWrites: Promise<unknown>;
  readonly images: ImagePipeline;
  readonly ctl: SaveControl;
  /** 有进行中对局时准备屏「开始对局」的两步确认（TASK-046 §1.7） */
  readonly startConfirm: TwoStep;
  readonly writeSettings: (next: SaveSettings) => void;
  readonly redraw: () => void;
  readonly readiness: ReadinessHandle;
  /** 在途写入（TASK-111 §1.3） */
  readonly writes: Inflight;
  /** 主界面正在等在途写入结束后再重载（不叠第二个等待） */
  reloadWait: boolean;
  readonly wechat: WechatEnv | null;
  /** 语音播放器（TASK-102：设置屏调音量、试听） */
  readonly player: VoicePlayer;
  settings: SaveSettings;
  /** 读不懂的存档 / 读取超时：主界面提示，开局后不再显示 */
  saveNotice: string | null;
  /** 准备屏"更换"面板（TASK-045）：null ＝ 未打开；离开准备屏即清 */
  swap: SwapState | null;
  /** 对局屏帮助浮层是否打开（TASK-048 §1.3）：离开对局屏、结果浮层出现即关 */
  help: boolean;
  /** 进行中的观战（spectateFor 创建时记下；flow.spectating 是同一对象） */
  spec: Spectate | null;
  /** 进行中的牌谱查看（replayFor 创建时记下；flow.replaying 是同一对象） */
  replay: Replay | null;
  /** 牌谱屏：导入失败的信息、种子输入框的文字（不存档）与无效提示；离开牌谱屏清两条提示 */
  recordsError: string | null;
  seedText: string;
  seedError: string | null;
  /** 牌谱屏"按 seed 观战"所选规则集（TASK-059 ▢-6；不存档，缺省 ＝ 缺省主场） */
  seedRule: SessionRuleId;
}

/** 主界面的下载状态（TASK-110 §1.3）：就绪 ⇒ undefined（不画进度行、入口照常） */
function homeDownloadOf(r: ReadinessHandle): HomeDownload | undefined {
  const s = r.state();
  if (s.kind === 'ready') return undefined;
  return { pct: percentOf(s), failed: s.kind === 'failed', onRetry: () => r.retry(), onForce: () => r.force() };
}

/** SW 已装好待接管（installed）：只在主界面重载（TASK-110 §1.3）；其余状态无动作。
 *  TASK-111 §1.3（M4）：有在途写入 ⇒ 先等全部结束（失败也算结束），等完时仍在主界面才重画主界面（重画时再判、无写入即重载）；
 *  已离开主界面 ⇒ 不重载，下次回到主界面再判；无写入 ⇒ 立即重载（同改动前） */
function reloadWhenIdle(c: AppCtx): void {
  if (c.readiness.state().kind !== 'installed') return;
  const w = c.writes.idle();
  if (w === null) return c.readiness.reloadNow();
  if (c.reloadWait) return;
  c.reloadWait = true;
  void w.then(() => {
    c.reloadWait = false;
    if (c.flow.screen === 'home') c.redraw();
  });
}

function homeScreen(c: AppCtx): void {
  const resume = resumeCardOf(c.flow, c.sink.current());
  const f = c.flow;
  reloadWhenIdle(c);
  const download = homeDownloadOf(c.readiness);
  const back = c.wechat === null ? null : wechatBackOf(c.wechat);
  paintHome(c.root, {
    notice: f.notice ?? c.saveNotice,
    resume,
    onNew: () => f.openVenue(),
    onSettings: () => f.openSettings(),
    onSpectate: () => f.openSpectate(),
    onRecords: () => f.openRecords(),
    ...(download === undefined ? {} : { download }),
    ...(viewportMode() === 'phone' ? { fullscreen: true } : {}),
    ...(back === null ? {} : { onWechatBack: back }),
  });
  document.documentElement.setAttribute('data-home-ready', '1'); // 主界面已绘制且按钮已挂监听：冷启动测量的终点（TASK-044 §1.6）
}

function settingsScreen(c: AppCtx): void {
  const write: SettingsUpdate = (f) => c.writeSettings((c.settings = f(c.settings)));
  const update: SettingsUpdate = (f) => (write(f), c.redraw());
  paintSettings(c.root, settingsModelOf(c.settings, update, write, c.sink.current(), c.gallery.set, c.ctl, () => c.flow.closeSettings(), c.player));
}

/** 卡片规则行：Venue 不含规则内容（INV-A6），tagline 为 null 的主场由 RuleConfig 派生 */
const venueCards = (): readonly VenueCard[] => VENUES.map((venue) => ({ venue, tagline: venueTaglineOf(venue) }));

function venueScreen(c: AppCtx): void {
  paintVenueSelect(c.root, { cards: venueCards(), onEnter: (id) => c.flow.enterVenue(id), onBack: () => c.flow.closeVenue() });
}

/** "更换"面板内的编辑（TASK-098 §1.2）：取消 / 返回修改不写；确认修改 ⇒ 修改表并入存档（与设置同一条写入路径 sink.commit）后回到面板 */
function editModelOf(c: AppCtx, st: SwapState, p: AiProfile, setEdit: (e?: EditState) => void): EditModel | null {
  const e = st.edit;
  if (e === undefined) return null;
  const confirm = (): void => c.sink.commit((s) => withPeople(s, withPersonEdit(s.people, p.id, currentLocale(), draftOf(e), p.baseAge)));
  return { profile: p, state: e, onCancel: () => setEdit(), onPreview: () => setEdit(previewEdit(e)), onBack: () => setEdit({ ...e, stage: 'form' }), onConfirm: () => (confirm(), setEdit()) };
}

/** 面板的基本状态（不在编辑 / 取景、无报错） */
const baseOf = (st: SwapState): SwapState => (st.own === true ? { seat: st.seat, preview: st.preview, own: true } : { seat: st.seat, preview: st.preview });

/** 离开取景页：释放解码出的图与原文件的 blob: URL */
function closeCrop(c: AppCtx, cr: CropState): void {
  c.images.release(cr.image);
  c.images.revoke(cr.src);
}

/** 选了图片文件（TASK-100 §1.3）：过大 / 读不出 ⇒ 右栏报错、不进取景页；否则进取景页第 1 步（立绘盖满居中；头像方框初始 z 2、贴顶居中）。
 *  解码回来时面板已变（换人 / 关闭）⇒ 丢弃 */
function onImageFile(c: AppCtx, st: SwapState, file: Blob): void {
  const base = baseOf(st);
  const show = (next: SwapState): void => ((c.swap = next), c.redraw());
  const err = (e: ImageError): void => show({ ...base, imageError: e });
  if (file.size > MAX_INPUT_BYTES) return err('tooLarge');
  void c.images.decode(file).then(
    (image) => {
      if (c.swap !== st) return c.images.release(image);
      show({ ...base, crop: { step: 'full', framing: initialFraming('full', image.width, image.height), avatar: initialAvatar(), image, src: c.images.fileUrl(file), saving: false, failed: false } });
    },
    () => (c.swap === st ? err('unreadable') : undefined),
  );
}

/** 改换上的图（REVIEW-TASK-103 W1）：排进写入队列，轮到时按当时的 Gallery 算整份新表（change 返回 null ⇒ 不写、算成功）→ 写 KV（整份 PortraitSet）→ 成功才换 Gallery。
 *  两次写入同时在途（恢复在途时换人 / 关面板后再恢复另一人）不再按旧快照互相覆盖 */
function updatePortraits(c: AppCtx, change: (set: PortraitSet) => PortraitSet | null): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    const next = change(c.gallery.set);
    if (next === null) return true;
    if (!(await writePortraits(c.kv, next))) return false;
    c.gallery.replace(next);
    return true;
  };
  const done = c.writes.track(c.portraitWrites.then(run, run));
  c.portraitWrites = done.catch(() => undefined);
  return done;
}

/** 立绘与头像各编码一次（都取原图像素）→ 一次写 KV（整份 PortraitSet）→ 成功才换图（☑-7）；不可写（读不懂 / 超时）、编码失败、写入失败 ⇒ false，什么都不改 */
async function savePortrait(c: AppCtx, id: AiProfile['id'], cr: CropState): Promise<boolean> {
  if (!c.sink.writable()) return false;
  try {
    const full = await c.images.encode(cr.image, cropRect(cr.framing), 'full');
    const avatar = await c.images.encode(cr.image, avatarRect(cr.framing, cr.avatar), 'avatar');
    if (!(await updatePortraits(c, (set) => withPortrait(withPortrait(set, id, 'full', full), id, 'avatar', avatar)))) return false;
    const el = document.documentElement;
    el.setAttribute('data-portrait-writes', String(Number(el.getAttribute('data-portrait-writes') ?? '0') + 1)); // 冒烟用
    return true;
  } catch {
    return false;
  }
}

/** 取景页模型：取消 ⇒ 回面板（不写）；下一步 / 上一步 ⇒ 换步（两步的取景都保留）；确认 ⇒ 置"保存中"（取消 / 上一步 / 确认都不可点，W1）→ 成功回面板 / 失败就地报"保存失败，未更换" */
function cropModelOf(c: AppCtx, st: SwapState, p: AiProfile): CropModel | null {
  const cr = st.crop;
  if (cr === undefined) return null;
  const base = baseOf(st);
  const toStep = (step: CropState['step']): void => ((c.swap = { ...base, crop: { ...cr, step, failed: false } }), c.redraw());
  const onConfirm = (): void => {
    const pending: CropState = { ...cr, saving: true, failed: false };
    c.swap = { ...base, crop: pending };
    c.redraw();
    void savePortrait(c, p.id, pending).then((ok) => {
      if (c.swap?.crop !== pending) return; // 面板已关（离开准备屏时 drawScreen 已释放）
      if (ok) closeCrop(c, cr);
      c.swap = ok ? base : { ...base, crop: { ...pending, saving: false, failed: true } };
      c.redraw();
    });
  };
  const onCancel = (): void => (closeCrop(c, cr), (c.swap = base), c.redraw());
  return { name: nameOf(p), state: cr, frame: frameWidthOf(window.innerWidth, viewportMode() === 'phone'), onCancel, onNext: () => toStep('avatar'), onBack: () => toStep('full'), onConfirm };
}

/** 恢复默认（TASK-103 §1.5，F7）：不可写 ⇒ false、什么都不动；有换上的图 ⇒ 先写 KV（整份去掉该人，经写入队列、轮到时按当时的 Gallery 算，W1；等待；失败 ⇒ false、什么都不动）、成功才换 Gallery；
 *  有文字修改 ⇒ 再提交存档（去掉 people[id] 整项）。没有换上的图则不写 portraits 键（M5：至多一次 KV 写 ＋ 一次存档提交） */
async function restorePerson(c: AppCtx, id: AiProfile['id']): Promise<boolean> {
  if (!c.sink.writable()) return false;
  if (!(await updatePortraits(c, (set) => (set[id] === undefined ? null : withoutPortraits(set, id))))) return false;
  if (c.sink.current().people[id] !== undefined) c.sink.commit((s) => withPeople(s, withoutPerson(s.people, id)));
  return true;
}

/** 该人有可恢复的内容：文字修改或换上的图 */
const canRestore = (c: AppCtx, id: AiProfile['id']): boolean => c.sink.current().people[id] !== undefined || c.gallery.set[id] !== undefined;

/** 恢复默认的确认行：取消 ⇒ 收起；确认 ⇒ 置"在途"（DEC-336 ④：四个按钮不可点）→ 写完回面板 / 失败报"恢复失败，未更改"。
 *  在途期间面板已变（换人 / 关闭 / 离开准备屏）⇒ 写入照常完成、结果照常生效，只是不再更新面板（同取景页） */
function restoreModelOf(c: AppCtx, st: SwapState, id: AiProfile['id']): RestoreModel | null {
  if (st.restore === undefined) return null;
  const base = baseOf(st);
  const onConfirm = (): void => {
    const pending: SwapState = { ...base, restore: 'saving' };
    c.swap = pending;
    c.redraw();
    void restorePerson(c, id).then((ok) => {
      if (c.swap !== pending) return;
      c.swap = ok ? base : { ...base, restoreFailed: true };
      c.redraw();
    });
  };
  return { saving: st.restore === 'saving', onConfirm, onCancel: () => ((c.swap = base), c.redraw()) };
}

/** "更换"面板：确认 ⇒ flow.swap（只改该座位）；取消 ⇒ 回准备屏；"修改"⇒ 编辑当前预览的人（TASK-098）；
 *  本家模式（TASK-099）：确认 ⇒ flow.setOwn(预览)、"不使用角色"⇒ flow.setOwn(null)（只改准备态，不写存档）；
 *  "更换头像 / 立绘"⇒ 选图 → 取景页（TASK-100） */
function swapScreen(c: AppCtx, st: SwapState, lineup: NonNullable<Flow['lineup']>): void {
  const close = (): void => void (c.swap = null);
  const p = profileOf(st.preview)!;
  const base = baseOf(st);
  const setEdit = (edit?: EditState): void => ((c.swap = edit === undefined ? base : { ...base, edit }), c.redraw());
  const hasOwn = st.own === true && lineup[st.seat] !== null;
  paintSwap(
    c.root,
    swapModelOf(lineup, st, VIEWER, {
      onPick: (id) => ((c.swap = { ...base, preview: id }), c.redraw()),
      onConfirm: () => (close(), st.own === true ? c.flow.setOwn(st.preview) : c.flow.swap(st.seat, st.preview)),
      onCancel: () => (close(), c.redraw()),
      onNone: hasOwn ? () => (close(), c.flow.setOwn(null)) : null,
      onEdit: () => setEdit(startEdit(p)),
      edit: editModelOf(c, st, p, setEdit),
      onImage: (file) => onImageFile(c, st, file),
      imageError: st.imageError === undefined ? null : st.imageError === 'tooLarge' ? text().swap.image.tooLarge(MAX_INPUT_MB) : text().swap.image.unreadable,
      crop: cropModelOf(c, st, p),
      canRestore: canRestore(c, p.id),
      onRestore: () => ((c.swap = { ...base, restore: 'confirm' }), c.redraw()),
      restore: restoreModelOf(c, st, p.id),
      restoreFailed: st.restoreFailed === true,
    }),
  );
}

/** 准备屏"你的角色"一行（TASK-099 §1.2）："选择"⇒ 本家模式面板，预览当前角色（未选 ⇒ 名单第一位） */
function ownRowOf(c: AppCtx): OwnRow {
  const own = c.flow.own;
  const p = own === null ? undefined : profileOf(own);
  const who = p === undefined ? null : { id: p.id, name: nameOf(p), caption: `${p.id} · ${p.region}`, avatar: avatarOf(p.id) };
  const onChoose = (): void => (c.startConfirm.dispose(), (c.swap = { seat: VIEWER, preview: own ?? ROSTER[0]!.id, own: true }), c.redraw());
  return { who, onChoose };
}

function prepScreen(c: AppCtx): void {
  const lineup = c.flow.lineup;
  if (c.swap !== null && lineup !== null) return swapScreen(c, c.swap, lineup);
  const onLevel = (l: DifficultyLevel): void => {
    c.writeSettings((c.settings = { ...c.settings, difficulty: l }));
    c.flow.setLevel(l);
  };
  const v = VENUES.find((x) => x.id === c.flow.venue) ?? VENUES[0]!;
  const p = c.sink.current().inProgress;
  const human = c.flow.seatMode === 'human';
  const rules = rulesFor(c.flow.variant); // TASK-085：有玩法的主场按所选玩法（其余 ＝ 主场缺省规则集）
  const variants = v.variants === undefined ? {} : { variants: v.variants.map((x) => ({ id: x.ruleId, name: venueText(x.name), selected: x.ruleId === c.flow.variant })), onVariant: (id: string) => (isRuleId(id) ? c.flow.setVariant(id) : undefined) };
  paintPrep(c.root, {
    ...variants,
    venueLabel: `${venueText(v.display.name)} · ${v.id}`,
    rules: rules.rows,
    rulesNote: rules.note,
    level: c.flow.level,
    onLevel,
    onBack: () => (c.startConfirm.dispose(), c.flow.closePrep()),
    // 有进行中对局：第一次点击只武装（开局存档点会覆盖它，REVIEW-TASK-042 I1）；无则直接开局。观战不动存档，不确认（DEC-162 ⑦）
    onStart: () => (c.flow.resumable && human ? c.startConfirm.click() : c.flow.start()),
    confirm: c.startConfirm.armed && p !== null && human ? progressLabel(p.summary, p.record) : null,
    seatMode: c.flow.seatMode,
    onSeatMode: (m) => (c.startConfirm.dispose(), c.flow.setSeatMode(m)),
    opponents: lineup === null ? [] : opponentRowsOf(lineup, VIEWER, human),
    ...(human ? { own: ownRowOf(c) } : {}),
    onReroll: () => c.flow.reroll(),
    // 打开面板时解除已武装的开新局确认（同「返回」，TASK-045 §1.5）
    onSwap: (seat) => (c.startConfirm.dispose(), lineup?.[seat] ? ((c.swap = { seat, preview: lineup[seat] }), c.redraw()) : undefined),
  });
}

/** 操作条右侧三键：自动（托管开关）；帮助开浮层（只重绘，不碰对局；结果浮层开着时置灰）；退出交 flow（当场存档、回主界面） */
const sideOf = (c: AppCtx, m: MatchFlow, overlay: boolean): SideKeys => ({
  onHelp: overlay ? null : () => ((c.help = true), c.redraw()),
  onLeave: () => c.flow.leave(),
  auto: { on: m.state.auto, onToggle: () => m.setAuto(!m.state.auto) },
});

/** 帮助浮层：与准备屏"规则"区块同一函数（rulesFor）与同一脚注，按本场规则集 */
const helpOf = (c: AppCtx, ruleId: SessionRuleId): HelpPanel => ({ ...rulesFor(ruleId), onClose: () => ((c.help = false), c.redraw()) });

/** 对局屏（整场结束时同一屏 + 终局浮层） */
function matchScreen(c: AppCtx): void {
  const m = c.flow.match;
  if (m === null) return;
  const model = modelOf(c.flow, m, c.settings.assist);
  if (model.overlay !== null) c.help = false; // 局结果 / 终局浮层出现即关帮助（免两层叠）
  const ended = m.state.out.table.pause.t === 'matchEnded';
  document.documentElement.setAttribute('data-difficulty', String(m.difficulty)); // 冒烟 / 试玩确认本场难度（TASK-035）
  // 冒烟：本场由存档继续（TASK-042）；非继续的一场清除，免得「再来一局」沿用上一场的标记（REVIEW-TASK-042 I4）
  if (m.resumed) document.documentElement.setAttribute('data-resumed', '1');
  else document.documentElement.removeAttribute('data-resumed');
  paintTable(c.root, { ...model, side: ended ? null : sideOf(c, m, model.overlay !== null), help: c.help ? helpOf(c, m.ruleId) : null });
}


/** 观战屏（node5b，watch.ts） */
function spectateScreen(c: AppCtx): void {
  const sp = c.spec;
  if (sp === null || c.flow.spectating !== sp) return;
  paintSpectate(c.root, sp, { onAgain: () => c.flow.spectateAgain(), onHome: () => c.flow.leaveSpectate() });
}

/** 牌谱屏「选择文件…」：解析 + 版本校验，不可查看 ⇒ 卡内显示原因、留在本屏 */
function importRecord(c: AppCtx, body: string): void {
  try {
    const record = readRecord(body);
    c.recordsError = null;
    c.flow.openReplay(record);
  } catch (e) {
    c.recordsError = text().records.cannotView(e instanceof Error ? e.message : String(e));
    c.redraw();
  }
}

/** 牌谱屏（node8，records.ts）：按 seed 观战的难度取设置档位（▢-6） */
function recordsScreen(c: AppCtx): void {
  paintRecords(c.root, {
    onBack: () => c.flow.closeRecords(),
    onImport: (text) => importRecord(c, text),
    importError: c.recordsError,
    seedText: c.seedText,
    onSeedText: (t) => void (c.seedText = t), // 不重绘（输入框自己显示）
    seedError: c.seedError,
    levelLabel: levelLabel(c.flow.level),
    rule: c.seedRule,
    onRule: (r) => ((c.seedRule = r), c.redraw()),
    onSpectate(): void {
      const seed = parseSeedInput(c.seedText);
      c.seedError = seed === null ? text().records.seedInvalid : null;
      if (seed === null) return c.redraw();
      c.flow.spectateSeed(seed, c.seedRule);
    },
  });
}

/** 牌谱查看屏（rev050 B，watch.ts） */
function replayScreen(c: AppCtx): void {
  const rp = c.replay;
  if (rp === null || c.flow.replaying !== rp) return;
  paintReplay(c.root, rp, () => c.flow.leaveReplay());
}

/** 屏 → 绘制函数（TASK-046 §1.2）：加屏只加表项 */
const SCREENS: Readonly<Record<Exclude<Screen, 'matchResult'>, (c: AppCtx) => void>> = {
  home: homeScreen,
  settings: settingsScreen,
  venue: venueScreen,
  prep: prepScreen,
  match: matchScreen,
  spectate: spectateScreen,
  records: recordsScreen,
  replay: replayScreen,
};

/** <html lang>：简体 zh-CN（同 index.html，简体界面逐字节不变）、繁体 zh-Hant（style.css :lang(zh-Hant) 字体栈） */
const HTML_LANG: Readonly<Record<Locale, string>> = { 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-Hant', ja: 'ja', en: 'en' };

/** 界面语言随设置（TASK-094 §1.3 / §1.4）：文案表、<html lang>、document.title（TASK-096：四种语言齐全，不再回落）。
 *  每次绘制屏幕前调用（启动时读档之后、首屏之前；设置屏切换后重画；导入存档后重画）；语言与 lang 都未变时不写 DOM */
function applyLocale(l: Locale): void {
  const el = document.documentElement;
  if (currentLocale() === l && el.lang === HTML_LANG[l]) return;
  setLocale(l);
  el.lang = HTML_LANG[l];
  document.title = text().page.title;
}

/** 版面模式（TASK-109 §1.1）：写到 <html data-layout>（style.css 按它分手机横屏 / 竖屏提示，判定条件只在 viewport.ts）；
 *  竖屏提示层常驻 body、文字随界面语言，显示与否全由样式决定——底下的屏照常绘制但不显示，转回横屏即原样出现（不打断对局） */
function applyLayoutMode(): void {
  const root = document.documentElement;
  const mode = viewportMode();
  if (root.dataset.layout !== mode) root.dataset.layout = mode;
  let hint = document.getElementById('rotate-hint');
  if (hint === null) {
    hint = document.createElement('div');
    hint.id = 'rotate-hint';
    hint.setAttribute('aria-live', 'polite');
    document.body.appendChild(hint);
  }
  const words = text().page.rotate;
  if (hint.textContent !== words) hint.textContent = words;
}

function drawScreen(c: AppCtx): void {
  applyLocale(c.settings.locale);
  applyLayoutMode();
  setPeopleEdits(c.sink.current().people); // 人物文字修改表（TASK-098）：读档、导入、删除存档、确认修改后都在下一次绘制生效
  setPortraitUrls(c.gallery.urls); // 换上的图（TASK-100）：同上
  if (c.flow.match !== null || c.flow.spectating !== null) c.saveNotice = null;
  if (c.flow.spectating === null) c.spec = null;
  if (c.flow.replaying === null) c.replay = null;
  const s = c.flow.screen;
  if (s !== 'records') ((c.recordsError = null), (c.seedError = null));
  if (s !== 'prep') {
    if (c.swap?.crop !== undefined) closeCrop(c, c.swap.crop);
    c.swap = null;
  }
  if (s !== 'match') c.help = false;
  SCREENS[s === 'matchResult' ? 'match' : s](c);
}

/** 观战与牌谱查看的装配（app 顶层注入 flow；flow 只持有）：计时器同对局（测试注入），初速取设置档位，不写存档。ctx 在 flow 之后才建成，故经 getter 取 */
function watchFactories(ctx: () => AppCtx, hooks: AiHooks, b: Boot, deps: AppDeps): Pick<FlowOptions, 'spectateFor' | 'replayFor'> {
  const { schedule, voice } = b;
  const speed = (): PacingSpeed => ctx().settings.pacing.speed;
  const draw = (): void => drawScreen(ctx());
  return {
    // 观战（TASK-047）：四座位都交宿主（经 Worker；测试注入传输）；语音播报（TASK-087）
    spectateFor: (s: number, d: number, ids: Identities, ruleId: SessionRuleId): Spectate =>
      (ctx().spec = createSpectate(s, d, ids, draw, { hooks, transport: deps.flow?.transportFor?.(s), schedule, speed: speed(), ruleId, voice })),
    // 牌谱查看（TASK-050）：本地决策（不经 Worker）
    replayFor: (r: MatchRecord): Replay => (ctx().replay = createReplay(r, draw, { schedule, speed: speed() })),
  };
}

/** 启动时已读到的东西（startApp 拆分，TASK-068 F10：装配 → 上下文 → 启动） */
interface Boot {
  readonly root: HTMLElement;
  readonly kv: KvStore;
  readonly store: () => LegacyStore;
  readonly loaded: Awaited<ReturnType<typeof loadWithTimeout>>;
  readonly sink: ReturnType<typeof saveSink>;
  readonly schedule: Schedule;
  readonly draw: () => void;
  /** 语音播报出口（TASK-087 播放器 ＋ TASK-090 时序；对局与观战共用一条时间线——同一时刻只有一路语音） */
  readonly voice: VoiceSink;
  readonly player: VoicePlayer;
  /** 图片管线（TASK-100） */
  readonly images: ImagePipeline;
  /** 下载完再开局（TASK-110；缺省恒就绪） */
  readonly readiness: ReadinessHandle;
  /** 返回微信的环境（TASK-110；缺省 null ＝ 不画键） */
  readonly wechat: WechatEnv | null;
  /** 在途写入（TASK-111） */
  readonly writes: Inflight;
}

/** 流程装配：ctx 在 flow 之后才建成，故经 getter 取 */
function appFlow(b: Boot, seedParam: string | null, deps: AppDeps, ctx: () => AppCtx): Flow {
  const { seed, invalid } = parseSeedParam(seedParam);
  const hooks = browserHooks(b.root);
  return createFlow({
    level: b.loaded.save.settings.difficulty,
    firstSeed: seed,
    invalidSeed: invalid,
    newSeed: () => Date.now() >>> 0, // app 是顶层，允许平台 API；种子是 init 后唯一变量（INV-B1）
    onChange: () => b.draw(),
    aiHooks: hooks,
    ...watchFactories(ctx, hooks, b, deps),
    voice: b.voice, // 语音播报（TASK-087；TASK-090 起带时序）
    inProgress: b.loaded.save.inProgress,
    pacing: () => ctx().settings.pacing, // 每场开局读一次（TASK-043）
    schedule: b.schedule, // 生产＝timerSchedule（同 matchFlow 缺省）；测试注入假时钟
    recent: () => recentIdentities(b.sink.current()), // 反重复（ADR-025 C2）
    ...saveHooks(b.sink.commit),
    ...deps.flow,
  });
}

/** app 上下文（各屏共用的可变状态） */
function appCtx(b: Boot, flow: Flow): AppCtx {
  const { sink, store, schedule, draw, images } = b;
  const gallery = createGallery(b.loaded.portraits, (bytes) => images.objectUrl(bytes), (url) => images.revoke(url));
  // 导入/删除成功即恢复写入：清"本次不会写入存档"提示（REVIEW-TASK-043 I1）；图连同替换（TASK-100）
  const onReplaced = (next: SaveData, portraits: PortraitSet): void => {
    gallery.replace(portraits);
    ctx.saveNotice = null;
    ctx.settings = adoptSave(next, sink, store, flow);
    b.player.setVolume(ctx.settings.volume); // 导入 / 删除换了设置：音量随之（TASK-102）
  };
  const ctx: AppCtx = {
    root: b.root,
    flow,
    sink,
    kv: b.kv,
    gallery,
    portraitWrites: Promise.resolve(),
    images,
    readiness: b.readiness,
    wechat: b.wechat,
    writes: b.writes,
    reloadWait: false,
    ctl: saveControl({ kv: b.kv, current: sink.current, portraits: () => gallery.set, schedule, onChange: draw, onReplaced, track: (p) => b.writes.track(p) }),
    startConfirm: twoStep(schedule, () => flow.start(), draw),
    writeSettings: settingsWriter(store, sink.commit),
    redraw: draw,
    player: b.player,
    settings: b.loaded.save.settings,
    saveNotice: b.loaded.notice,
    swap: null,
    help: false,
    spec: null,
    replay: null,
    recordsError: null,
    seedText: '',
    seedError: null,
    seedRule: DEFAULT_RULE_ID,
  };
  return ctx;
}

/** 语音包的采样率（make-voice-pack.mjs OUT_RATE）：AudioContext 按它建，解码出的 PCM 不被升采样到设备采样率（M5：内存减半） */
const VOICE_RATE = 24000;

/** 浏览器的 AudioContext（Safari 旧版前缀）；不支持 sampleRate 选项则按缺省建；环境没有 ⇒ null（静默，INV-A8） */
function browserAudio(): AudioContextLike | null {
  const g = globalThis as { AudioContext?: new (o?: { sampleRate: number }) => AudioContextLike; webkitAudioContext?: new (o?: { sampleRate: number }) => AudioContextLike };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (Ctor === undefined) return null;
  try {
    return new Ctor({ sampleRate: VOICE_RATE });
  } catch {
    return new Ctor();
  }
}

/** 语音播放器（TASK-087）：开关每步读当前设置；冒烟标记——解码完成 <html data-voice-ready ＝ 时长秒>、每播一段 data-voice-plays 递增 */
function voicePlayerOf(enabled: () => boolean, volume: () => number): VoicePlayer {
  const el = document.documentElement;
  return createVoicePlayer({
    createContext: browserAudio,
    load: loadVoicePack,
    enabled,
    volume,
    onReady: (buffer) => {
      const b = buffer as { duration?: number; sampleRate?: number };
      el.setAttribute('data-voice-rate', String(b.sampleRate ?? 0)); // M5：解码后 PCM 的采样率（内存 ＝ 采样率 × 时长 × 4 B）
      el.setAttribute('data-voice-ready', String(b.duration ?? 0));
    },
    onStart: () => el.setAttribute('data-voice-plays', String(Number(el.getAttribute('data-voice-plays') ?? '0') + 1)),
  });
}

export async function startApp(root: HTMLElement, seedParam: string | null, autoStart = false, kv: KvStore = idbStore(), deps: AppDeps = {}): Promise<void> {
  const store = (): LegacyStore => window.localStorage; // 取得本身也可能抛：由 load/save 的 try/catch 兜住
  requestPersist();
  const loaded = await loadWithTimeout(kv, store);
  const draw = (): void => drawScreen(ctx);
  const player = voicePlayerOf(() => voiceOn(ctx.settings), () => ctx.settings.volume); // 音量 0 等同关闭（DEC-340 ☑-3）
  const voice = createVoiceSink(player, deps.now ?? (() => performance.now())); // 时钟：生产 performance.now()；测试与假时钟计时器一并注入
  const readiness = deps.readiness ?? alwaysReady();
  const images = deps.images ?? browserImages();
  const writes = createInflight();
  const boot: Boot = { root, kv, store, loaded, writes, sink: saveSink(kv, loaded, writes), schedule: deps.schedule ?? timerSchedule, draw, voice, player, images, readiness, wechat: deps.wechat ?? null };
  const flow = appFlow(boot, seedParam, deps, () => ctx);
  const ctx = appCtx(boot, flow);
  const drawHome = (): void => void (flow.screen === 'home' && draw()); // 下载进度 / 微信桥就绪：只在主界面重画（别的屏不打断输入）
  readiness.onChange(drawHome);
  document.addEventListener('WeixinJSBridgeReady', drawHome);
  window.addEventListener('resize', draw);
  document.addEventListener('fullscreenchange', draw); // "全屏 / 退出全屏"按钮文字（TASK-109 3b）
  // 每次点击：首次建 AudioContext 并载入语音包，之后若被挂起再 resume（EV-6.6）。TASK-110：下载未完成时不载入（否则页面与 SW 各下一遍语音包，F2）
  window.addEventListener('click', () => void (readiness.state().kind === 'ready' && player.unlock()), true);
  draw();
  if (autoStart) flow.start(); // ?start=1：跳过主界面与准备屏直接开局，用已存难度（复现一局 / 浏览器冒烟用；不经开新局确认）
}
