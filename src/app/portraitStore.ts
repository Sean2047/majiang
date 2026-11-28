// app/portraitStore.ts —— 换上的头像 / 立绘：数据、校验、存取与导出拼装（TASK-100 §1.2，DEC-332 ☑-1 / ☑-2 / ☑-3）
//
// 存法：IndexedDB 同一仓库 save 里的键 portraits（库版本不升，F3），值为整份 PortraitSet——人物 id → { avatar?, full? }，
//   每张为 WebP 或 JPEG 字节（Uint8Array，结构化克隆安全，INV-D10；TASK-101 ☑-1 起新存为带透明的 WebP，浏览器不产 WebP 时回落 JPEG，
//   已存的 JPEG 照常显示）。一次换图整份写一次；表为空时删掉这个键。current（SaveData）里不放图（F4 / F6）。
// 校验（validPortrait / isPortraitSet）：载入、导入、写入前共用；只看字节，不解码——Node 可测。JPEG：FF D8 开头、FF D9 结尾、SOF0 / SOF2 段里的宽高；
//   WebP（101 §1.1）：RIFF ＋ 小端长度（＝ 总长 − 8）＋ WEBP，第一块 VP8X / VP8 / VP8L 里的宽高；两者都另查单张上限。
//   头部合格而内容损坏的图会通过校验，显示时 <img> 自行移除（渲染层 avatarNode，☑-1 ③）。
// 载入（loadPortraits）：不合格的条目逐条丢弃、其余照用（G7）；读失败按空表处理。
// 导出：SaveData v8 的导出文件另带 portraits（base64）；只在图片变化时重算编码（按 PortraitSet 对象缓存，M5）。
// 显示：createGallery 持有"人物 id → blob: URL"表（URL 由注入的函数生成 / 释放），portraits.ts 的 avatarOf / fullOf 先查它。
// 本模块不引 save.ts（KV 类型按结构另写一份，免循环依赖）。
import { canonicalJson } from './canonical.js';
import { isAiId, ROSTER } from './roster.js';
import type { AiId } from './roster.js';

export type PortraitKind = 'avatar' | 'full';
export const PORTRAIT_KINDS: readonly PortraitKind[] = ['avatar', 'full'];

/** 存下的尺寸（与构建期原图同尺寸，EV-6.4）：头像 256×256、立绘 640×1280 */
export const PORTRAIT_SIZE: Readonly<Record<PortraitKind, { readonly w: number; readonly h: number }>> = {
  avatar: { w: 256, h: 256 },
  full: { w: 640, h: 1280 },
};

const MB = 1024 * 1024;
/** 单张上限（☑-3：校验用，实际约 30–250 KB；JPEG 与 WebP 同一上限，101 §1.1） */
export const MAX_PORTRAIT_BYTES = MB;
/** 选图时文件上限（☑-3：更大的报"文件过大"） */
export const MAX_INPUT_MB = 20;
export const MAX_INPUT_BYTES = MAX_INPUT_MB * MB;

/** KV 里的键（与 save.ts SAVE_KEY 同一仓库） */
export const PORTRAIT_KEY = 'portraits';

export type PortraitEntry = Partial<Record<PortraitKind, Uint8Array>>;
export type PortraitSet = Partial<Record<AiId, PortraitEntry>>;

/** 与 save.ts KvStore 同形（结构类型，不 import） */
export interface PortraitKv {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

// ── 校验 ──

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const MARK = 0xff;
const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const SOF0 = 0xc0;
const SOF2 = 0xc2;
const BYTE = 256;
/** 无长度字段的标记：TEM、RST0–RST7 */
const standalone = (m: number): boolean => m === 0x01 || (m >= 0xd0 && m <= 0xd7);
const u16 = (b: Uint8Array, i: number): number => b[i]! * BYTE + b[i + 1]!;

/** JPEG 的宽高（取第一个 SOF0 / SOF2 段）；不是 JPEG、缺 EOI、在扫描段之前没有 SOF ⇒ null */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  const n = b.length;
  if (n < 4 || b[0] !== MARK || b[1] !== SOI || b[n - 2] !== MARK || b[n - 1] !== EOI) return null;
  let i = 2;
  while (i + 4 <= n) {
    if (b[i] !== MARK) return null;
    const m = b[i + 1]!;
    if (m === MARK) {
      i += 1; // 填充字节
      continue;
    }
    if (standalone(m)) {
      i += 2;
      continue;
    }
    if (m === SOS || m === EOI) return null;
    const len = u16(b, i + 2);
    if (m === SOF0 || m === SOF2) return i + 9 <= n ? { h: u16(b, i + 5), w: u16(b, i + 7) } : null;
    i += 2 + len;
  }
  return null;
}

const ascii = (b: Uint8Array, i: number, s: string): boolean => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
/** 小端无符号整数（n 字节）：逐字节乘 256 累加（不用 32 位位运算，INV-D6 同口径） */
const le = (b: Uint8Array, i: number, n: number): number => {
  let v = 0;
  for (let k = n - 1; k >= 0; k--) v = v * BYTE + b[i + k]!;
  return v;
};
/** VP8 / VP8L 宽高字段为 14 位 */
const LOW14 = 16384;
/** RIFF 头 12 字节 ＋ 块头 8 字节：块数据起于第 20 字节 */
const WEBP_DATA = 20;

/** WebP 的宽高（101 §1.1）：RIFF 长度 ＝ 总长 − 8、WEBP 标记、第一块 VP8X / VP8 / VP8L；否则 null */
export function webpSize(b: Uint8Array): { w: number; h: number } | null {
  const n = b.length;
  if (n < WEBP_DATA || !ascii(b, 0, 'RIFF') || le(b, 4, 4) !== n - 8 || !ascii(b, 8, 'WEBP')) return null;
  const d = WEBP_DATA;
  if (ascii(b, 12, 'VP8X')) return n >= d + 10 ? { w: le(b, d + 4, 3) + 1, h: le(b, d + 7, 3) + 1 } : null;
  if (ascii(b, 12, 'VP8 ')) {
    if (n < d + 10 || b[d + 3] !== 0x9d || b[d + 4] !== 0x01 || b[d + 5] !== 0x2a) return null;
    return { w: le(b, d + 6, 2) % LOW14, h: le(b, d + 8, 2) % LOW14 };
  }
  if (ascii(b, 12, 'VP8L')) {
    if (n < d + 5 || b[d] !== 0x2f) return null;
    const bits = le(b, d + 1, 4);
    return { w: (bits % LOW14) + 1, h: (Math.floor(bits / LOW14) % LOW14) + 1 };
  }
  return null;
}

/** 字节头是否为 WebP（RIFF … WEBP）；显示 URL 的类型按此给（101 §1.1），不靠浏览器嗅探 */
export const isWebp = (b: Uint8Array): boolean => b.length >= 12 && ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP');
/** 存下的图的 MIME：WebP 或 JPEG */
export const portraitMime = (b: Uint8Array): 'image/webp' | 'image/jpeg' => (isWebp(b) ? 'image/webp' : 'image/jpeg');

/** 单张：JPEG 或 WebP、宽高恰为该种类的尺寸、不超过单张上限 */
export function validPortrait(kind: PortraitKind, b: unknown): b is Uint8Array {
  if (!(b instanceof Uint8Array) || b.length > MAX_PORTRAIT_BYTES) return false;
  const s = jpegSize(b) ?? webpSize(b);
  return s !== null && s.w === PORTRAIT_SIZE[kind].w && s.h === PORTRAIT_SIZE[kind].h;
}

const isKind = (k: string): k is PortraitKind => (PORTRAIT_KINDS as readonly string[]).includes(k);

/** 整份：键为已知人物 id、种类只有 avatar / full、每张都合格；空条目（{}）不收 */
export function isPortraitSet(v: unknown): v is PortraitSet {
  if (!isObj(v)) return false;
  return Object.entries(v).every(([id, e]) => isAiId(id) && isObj(e) && Object.keys(e).length > 0 && Object.entries(e).every(([k, b]) => isKind(k) && validPortrait(k, b)));
}

/** 逐条筛（载入用，G7）：不合格的张丢弃、其余照用；整体不是对象 ⇒ 空表 */
export function cleanPortraitSet(v: unknown): PortraitSet {
  const out: PortraitSet = {};
  if (!isObj(v)) return out;
  for (const [id, e] of Object.entries(v)) {
    if (!isAiId(id) || !isObj(e)) continue;
    const entry: PortraitEntry = {};
    for (const k of PORTRAIT_KINDS) if (validPortrait(k, e[k])) entry[k] = e[k] as Uint8Array;
    if (Object.keys(entry).length > 0) out[id] = entry;
  }
  return out;
}

/** 换一张：返回新表（原表不动） */
export const withPortrait = (s: PortraitSet, id: AiId, kind: PortraitKind, bytes: Uint8Array): PortraitSet => ({ ...s, [id]: { ...s[id], [kind]: bytes } });

export const isEmptySet = (s: PortraitSet): boolean => Object.keys(s).length === 0;

/** 恢复默认（TASK-103 §1.5）：去掉一人换上的图（两张一起）；返回新表（原表不动） */
export function withoutPortraits(s: PortraitSet, id: AiId): PortraitSet {
  const { [id]: _e, ...others } = s;
  return others;
}

// ── KV 存取 ──

/** 启动时读：读失败或值不对 ⇒ 空表；不合格的条目逐条丢弃 */
export async function loadPortraits(kv: PortraitKv): Promise<PortraitSet> {
  try {
    return cleanPortraitSet(await kv.get(PORTRAIT_KEY));
  } catch {
    return {};
  }
}

/** 写入整份（空表 ⇒ 删键）；写前校验；失败返回 false、不抛 */
export async function writePortraits(kv: PortraitKv, s: PortraitSet): Promise<boolean> {
  if (!isPortraitSet(s)) return false;
  try {
    await (isEmptySet(s) ? kv.delete(PORTRAIT_KEY) : kv.put(PORTRAIT_KEY, s));
    return true;
  } catch {
    return false;
  }
}

// ── base64 与导出 ──

const CHUNK = 0x8000;

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += CHUNK) s += String.fromCharCode(...b.subarray(i, i + CHUNK));
  return btoa(s);
}

/** 不是合法 base64 ⇒ null */
export function fromBase64(s: string): Uint8Array | null {
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export type PortraitJson = Partial<Record<AiId, Partial<Record<PortraitKind, string>>>>;

const jsonCache = new WeakMap<PortraitSet, PortraitJson>();

/** 导出用（base64）；同一份 PortraitSet 只编码一次（M5） */
export function portraitsJson(s: PortraitSet): PortraitJson {
  const hit = jsonCache.get(s);
  if (hit !== undefined) return hit;
  const out: PortraitJson = {};
  for (const p of ROSTER) {
    const e = s[p.id];
    if (e === undefined) continue;
    const j: Partial<Record<PortraitKind, string>> = {};
    for (const k of PORTRAIT_KINDS) if (e[k] !== undefined) j[k] = toBase64(e[k]);
    out[p.id] = j;
  }
  jsonCache.set(s, out);
  return out;
}

/** 导入用：形状、base64、每张校验都须通过，否则 null（整份报 badFields，§1.2） */
export function parsePortraitsJson(v: unknown): PortraitSet | null {
  if (!isObj(v)) return null;
  const out: Record<string, PortraitEntry> = {};
  for (const [id, e] of Object.entries(v)) {
    if (!isObj(e)) return null;
    const entry: PortraitEntry = {};
    for (const [k, b64] of Object.entries(e)) {
      const bytes = typeof b64 === 'string' ? fromBase64(b64) : null;
      if (!isKind(k) || bytes === null) return null;
      entry[k] = bytes;
    }
    out[id] = entry;
  }
  return isPortraitSet(out) ? out : null;
}

const extraCache = new WeakMap<PortraitSet, number>();
const utf8Len = (s: string): number => new TextEncoder().encode(s).length;

/** 导出文本里图片占的字节数（相对 portraits 为 {}）：portraits 是顶层键、缩进层级固定，故与存档其余部分无关；按 PortraitSet 缓存（M5） */
export function portraitsExtraBytes(s: PortraitSet): number {
  const hit = extraCache.get(s);
  if (hit !== undefined) return hit;
  const n = utf8Len(canonicalJson({ portraits: portraitsJson(s) }, 2)) - utf8Len(canonicalJson({ portraits: {} }, 2));
  extraCache.set(s, n);
  return n;
}

// ── 显示用 URL 表 ──

export type PortraitUrls = Partial<Record<AiId, Partial<Record<PortraitKind, string>>>>;

export interface Gallery {
  readonly set: PortraitSet;
  readonly urls: PortraitUrls;
  /** 换成新表：未变的张沿用原 URL，换掉 / 删掉的张释放 URL */
  replace(next: PortraitSet): void;
}

/** makeUrl / revoke：生产 URL.createObjectURL(new Blob([bytes], { type: portraitMime(bytes) })) / URL.revokeObjectURL；测试注入假函数 */
export function createGallery(initial: PortraitSet, makeUrl: (b: Uint8Array) => string, revoke: (url: string) => void): Gallery {
  let set: PortraitSet = {};
  let urls: PortraitUrls = {};
  const replace = (next: PortraitSet): void => {
    const nu: PortraitUrls = {};
    for (const p of ROSTER) {
      for (const k of PORTRAIT_KINDS) {
        const b = next[p.id]?.[k];
        const old = urls[p.id]?.[k];
        const same = b !== undefined && set[p.id]?.[k] === b && old !== undefined;
        if (old !== undefined && !same) revoke(old);
        if (b !== undefined) (nu[p.id] ??= {})[k] = same ? old : makeUrl(b);
      }
    }
    set = next;
    urls = nu;
  };
  replace(initial);
  return {
    get set() {
      return set;
    },
    get urls() {
      return urls;
    },
    replace,
  };
}
