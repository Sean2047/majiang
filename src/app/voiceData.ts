// app/voiceData.ts —— 语音包的取法（TASK-087，DEC-待编号（087-1））
//
// INV-A9 禁 fetch / XHR，资源 URL 读不成字节；故 voice.mp3 经 Vite `?inline` 成 base64 data URL、段表 JSON 成模块，
// 二者都在按需加载的 JS 分块里（第一次点击后才载入，不进首屏；产物里是 JS 分块，随 SW 全量预缓存，离线可取）。
// 用 import.meta.glob（非 eager）而不是静态 import：两文件不存在时清单为空、构建照常，播放器载入失败即静默（INV-A8，DoD 10）。
import { bytesOfDataUrl } from './voicePlayer.js';
import type { VoiceClip, VoicePack } from './voicePlayer.js';

const MP3 = import.meta.glob<string>('../assets/voice/voice.mp3', { query: '?inline', import: 'default' });
const CLIPS = import.meta.glob<readonly VoiceClip[]>('../assets/voice/voice-clips.json', { import: 'default' });

/** 取语音包；任一文件缺失 ⇒ 拒绝 */
export async function loadVoicePack(): Promise<VoicePack> {
  const mp3 = Object.values(MP3)[0];
  const clips = Object.values(CLIPS)[0];
  if (mp3 === undefined || clips === undefined) throw new Error('语音包缺失');
  const [url, table] = await Promise.all([mp3(), clips()]);
  return { bytes: bytesOfDataUrl(url), clips: table };
}
