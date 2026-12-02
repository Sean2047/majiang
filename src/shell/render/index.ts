// shell/render —— 渲染器（TASK-017 骨架 / TASK-019 对局界面，INV-A7）
//
// 只可引 shell/model 与 shell/render；不得引引擎任何层、platform、bridge（depcruise shell-render-isolated）。
// layout / intent / text 是纯函数（node 可测）；paint 是薄 DOM。
import type { MahjongPlayerView } from '../model/index.js';

export type RenderInput = MahjongPlayerView;

export { DESKTOP_RIVER_ROW_COUNTS, PHONE_RIVER_ROW_COUNTS, PHONE_RIVER_ROWS } from './layout.js';
export type { RiverRowCounts } from './layout.js';
export { viewportMode, riverRowCountsOf, PHONE_LANDSCAPE_QUERY, PHONE_PORTRAIT_QUERY } from './viewport.js';
export type { ViewportMode } from './viewport.js';
export { AVATAR_END_OF, layoutTable, roundNameOf, drawnTileOf, lastDiscardOf, SUPPORTED_SEAT_COUNT, RIVER_ROW_SIZE, RIVER_ROWS, RIVER_CAPACITY } from './layout.js';
export type { SeatPlate } from './layout.js';
export type { Address, SeatFace, SeatFaces } from './relations.js';
export type { TableExtras, WinStripTile, WinTileInput, WonHandInput, WonLayout } from './layout.js';
export type { AvatarEnd, TableLayout, SeatLayout, HandLayout, CenterLayout, MeldLayout, MeldTile, DiscardTile, Position, Relation, SeatArea, RiverLayout, DiscardRef } from './layout.js';
export { applyClick, controlsOf, mergeRedVariants, reconcile, soleAction, INITIAL_SELECTION } from './intent.js';
export type { Click, ClickResult, CollectControls, Controls, Selection, Slot, SlotId, Candidate } from './intent.js';
export { faceOf, faceText, suitWord, typeText, cellOf, BACK_CELL, SPRITE_COLS, SPRITE_ROWS } from './face.js';
export type { TileFace, SpriteCell } from './face.js';
export { eventLineOf } from './text.js';
export { roundResultView, matchResultView, choiceOptions, isLastRound } from './resultView.js';
export type { BloodInput, BloodView, StepRow, DrawRow, WinBlock } from './resultView.js';
export type { Champion, RoundResultView, MatchResultView, ResultButton, ResultButtonId, WinnerView, PointRow, RankRow, StatCell, MatchSummaryInput } from './resultView.js';
export { pointsText } from './resultView.js';
export { relationOf, playerName, windCall, RELATIONS } from './relations.js';
export { yakuName, TAIWAN_YAKU_NAMES, SICHUAN_YAKU_NAMES } from './yakuNames.js';
export { gradeOf, yakumanLabel } from './grade.js';
export { paintTable, fullscreenKey, STAGE_W, STAGE_H, PHONE_STAGE_W, PHONE_STAGE_H } from './paint.js';
export { avatarNode } from './dom.js';
export { TILE_ART_NOTE, PORTRAIT_NOTE, VOICE_NOTE } from './credits.js';
export { assistCells } from './assist.js';
export type { AssistCell, AssistKey, AssistToggles } from './assist.js';
export type { ScreenModel, SideKeys, HelpPanel, SpectatorModel, SpectateSpeed, ReplayKeys } from './paint.js';
export type { Overlay, ChoiceBar } from './paintResult.js';
export { DEFAULT_TABLE_STYLE } from './style.js';
export type { TableStyle, ResultStyle, RoundName } from './style.js';
