// shell/render/credits.ts —— 素材说明的单一来源（TASK-049 §1.1；TASK-086 改写）
//
// 设置屏"关于"与 public/CREDITS.txt 两处都由这里的字面量给出（TASK-053：对局屏页脚已去掉，DEC-173）；CREDITS.txt 由 app/credits.test.ts 核对逐字包含。
// 纯文本，不做 <a href>（DEC-154 ⑨，INV-A9 口径）。
// TASK-093：文字移入文案表 text().credits；以下常量是测试用别名（恒取简体表，TASK-094 DoD 8），界面经 text() 取。
import { text } from '../text/index.js';
import { zhHans } from '../text/zh-Hans.js';

/** 牌面图来源（TASK-086，DEC-283）：本项目自有素材 */
export const TILE_ART_NOTE = zhHans.credits.tileArt;
/** 人物立绘来源（DEC-167 ▢-3）：不写具体工具名 */
export const PORTRAIT_NOTE = zhHans.credits.portraits;
/** 语音来源（TASK-087 §1.1 ④，DEC-287）：开发者自制普通话原件 */
export const VOICE_NOTE = zhHans.credits.voice;
