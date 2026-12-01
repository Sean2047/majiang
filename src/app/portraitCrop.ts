// app/portraitCrop.ts —— 换形象的取景（TASK-100 §1.1 / §1.3，DEC-332 ☑-4 / ☑-6 / ☑-9；两步流程 DEC-待编号（100-6），开发者 2026-11-24；存 WebP 保留透明 TASK-101 ☑-1）
//
// 两步：①立绘取景（只拖动、不缩放，DEC-323）→ ②在立绘范围内框头像（拖动 ＋ 缩放）→ 确认 ⇒ 两张一起编码、一次写入。
// 纯函数（可手算，100-2）：
//   立绘——按目标比例把原图缩放到恰好盖满取景框（s ＝ max(W / w, H / h)），初始居中；拖动只动位置，图像 1:1 跟随指针
//     （指针右移 d CSS 像素 ⇒ x ← clamp(x − d · W / F)），没有溢出的方向拖动无效。偏移 (x, y) 以目标像素计。
//   头像——在立绘的目标像素空间（640×1280）里一个正方形：边长 640 / z（缩放 z ∈ [1, 4]，初始 2），左上角 (ox, oy)，
//     始终在立绘内；初始水平居中、贴顶。拖动方框 1:1 跟随指针（ox ← clamp(ox + d · 640 / F)）；缩放以方框中心为准、再夹回立绘内。
//     裁剪区域换回原图像素（取原图像素，不取编码后的立绘，清晰度更高）：sx ＝ (x ＋ ox) / s，边长 (640 / z) / s；
//     需要放大才能盖满 256×256（256 · s · z / 640 > 1）⇒ 提示"图片较小"。
// 取景页（薄 DOM）：取景框内是缩放后的原图（blob: URL，按百分比定位——与框的 CSS 尺寸无关）；拖动 / 缩放只改 CSS 位置、不编码（M5）；
//   第 2 步另给 112 / 56 / 20 三个实际尺寸的头像预览，立绘的取景框本身即实际尺寸。确认时才经图片管线编码（两张各一次）。
// 图片管线（ImagePipeline）由 game.ts 注入：生产＝createImageBitmap ＋ canvas toDataURL 同步编码（browserImages，100-7）；测试＝假管线。
//   编码（TASK-101 ☑-1，encodePortrait）：画布不铺底色、存 WebP 0.85（保留透明）；浏览器不产 WebP（toDataURL 回落为 PNG）⇒ 另取画布铺白、存 JPEG 0.85。
//   不调 fetch（INV-A9；scan-dist-network）：原图与存下的图都用 URL.createObjectURL（blob:）显示，编码结果由 data: URL 的 base64 取字节。
import { text } from '../shell/text/index.js';
import { PORTRAIT_SIZE, portraitMime } from './portraitStore.js';
import type { PortraitKind } from './portraitStore.js';

// ── 纯函数 ──

/** 取景框 CSS 宽度：宽屏 200、窄屏（视口宽 ≤ 720，同 style.css 的断点）160；手机横屏（compact，TASK-109：视口高约 400，200 × 400 的框放不下）同窄屏 */
export const FRAME_WIDE = 200;
export const FRAME_NARROW = 160;
export const NARROW_MAX = 720;
export const frameWidthOf = (viewportWidth: number, compact = false): number => (compact || viewportWidth <= NARROW_MAX ? FRAME_NARROW : FRAME_WIDE);

export interface Framing {
  readonly kind: PortraitKind;
  /** 原图宽高（像素） */
  readonly w: number;
  readonly h: number;
  /** 缩放比（盖满） */
  readonly s: number;
  /** 偏移上限（目标像素）：x ∈ [0, maxX]，y ∈ [0, maxY] */
  readonly maxX: number;
  readonly maxY: number;
  readonly x: number;
  readonly y: number;
}

const clamp = (v: number, hi: number): number => Math.min(hi, Math.max(0, v));

/** 盖满缩放、居中 */
export function initialFraming(kind: PortraitKind, w: number, h: number): Framing {
  const { w: W, h: H } = PORTRAIT_SIZE[kind];
  const s = Math.max(W / w, H / h);
  const maxX = Math.max(0, w * s - W);
  const maxY = Math.max(0, h * s - H);
  return { kind, w, h, s, maxX, maxY, x: maxX / 2, y: maxY / 2 };
}

/** 指针移动 (dx, dy) CSS 像素、取景框 CSS 宽 frame ⇒ 新偏移（超出取边界） */
export function dragFraming(f: Framing, dx: number, dy: number, frame: number): Framing {
  const k = PORTRAIT_SIZE[f.kind].w / frame;
  return { ...f, x: clamp(f.x - dx * k, f.maxX), y: clamp(f.y - dy * k, f.maxY) };
}

export interface CropRect {
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
}

/** 裁剪区域（原图像素）：drawImage(bitmap, sx, sy, sw, sh, 0, 0, W, H) */
export function cropRect(f: Framing): CropRect {
  const { w: W, h: H } = PORTRAIT_SIZE[f.kind];
  return { sx: f.x / f.s, sy: f.y / f.s, sw: W / f.s, sh: H / f.s };
}

/** 需要放大才能盖满（☑-4）⇒ 提示"图片较小" */
export const isSmall = (f: Framing): boolean => f.s > 1;

// ── 头像（第 2 步：立绘范围内的正方形） ──

/** 立绘目标尺寸（头像方框所在的坐标空间） */
const FW = PORTRAIT_SIZE.full.w;
const FH = PORTRAIT_SIZE.full.h;
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ZOOM_INITIAL = 2;

export interface AvatarFraming {
  /** 缩放：方框边长 ＝ 640 / z（立绘目标像素） */
  readonly z: number;
  /** 方框左上角（立绘目标像素）：ox ∈ [0, 640 − 边长]，oy ∈ [0, 1280 − 边长] */
  readonly ox: number;
  readonly oy: number;
}

/** 方框边长（立绘目标像素） */
export const avatarSide = (a: AvatarFraming): number => FW / a.z;

/** 初始：z ＝ 2、水平居中、贴顶 */
export function initialAvatar(): AvatarFraming {
  const side = FW / ZOOM_INITIAL;
  return { z: ZOOM_INITIAL, ox: (FW - side) / 2, oy: 0 };
}

/** 拖动方框：指针移动 (dx, dy) CSS 像素、取景框 CSS 宽 frame ⇒ 方框跟随（超出取边界） */
export function dragAvatar(a: AvatarFraming, dx: number, dy: number, frame: number): AvatarFraming {
  const k = FW / frame;
  const side = avatarSide(a);
  return { ...a, ox: clamp(a.ox + dx * k, FW - side), oy: clamp(a.oy + dy * k, FH - side) };
}

/** 缩放到 z（夹在 [1, 4]）：方框中心不动，再夹回立绘内 */
export function zoomAvatar(a: AvatarFraming, z: number): AvatarFraming {
  const nz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  const half = avatarSide(a) / 2;
  const side = FW / nz;
  return { z: nz, ox: clamp(a.ox + half - side / 2, FW - side), oy: clamp(a.oy + half - side / 2, FH - side) };
}

/** 头像的裁剪区域（原图像素）：立绘偏移 ＋ 方框偏移，除以立绘缩放比 s */
export function avatarRect(f: Framing, a: AvatarFraming): CropRect {
  const side = avatarSide(a) / f.s;
  return { sx: (f.x + a.ox) / f.s, sy: (f.y + a.oy) / f.s, sw: side, sh: side };
}

/** 头像需要放大才能盖满 256×256 ⇒ 提示"图片较小"：256 · s · z / 640 > 1 */
export const isAvatarSmall = (f: Framing, a: AvatarFraming): boolean => (PORTRAIT_SIZE.avatar.w * f.s * a.z) / FW > 1;

type Placement = { left: string; top: string; width: string; height: string };
const pct = (v: number): string => `${(v * 100).toFixed(4)}%`;

/** 原图（w×h）在一个框里的 CSS 位置，使裁剪区域 r 恰好盖满该框（百分比，与框的实际像素无关） */
export function placementOf(w: number, h: number, r: CropRect): Placement {
  return { left: pct(-r.sx / r.sw), top: pct(-r.sy / r.sh), width: pct(w / r.sw), height: pct(h / r.sh) };
}

/** 头像方框在立绘取景框里的 CSS 位置（百分比） */
export function boxPlacementOf(a: AvatarFraming): Placement {
  const side = avatarSide(a);
  return { left: pct(a.ox / FW), top: pct(a.oy / FH), width: pct(side / FW), height: pct(side / FH) };
}

// ── 图片管线 ──

export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  /** 生产为 ImageBitmap；测试任意 */
  readonly handle: unknown;
}

export interface ImagePipeline {
  /** 解码（含 EXIF 方向转正）；失败即拒绝 */
  decode(file: Blob): Promise<DecodedImage>;
  /** 按裁剪区域画到该种类的尺寸、编码为 WebP 0.85（保留透明）；不支持 WebP 编码时填白、编码为 JPEG 0.85（101 ☑-1，encodePortrait） */
  encode(img: DecodedImage, rect: CropRect, kind: PortraitKind): Promise<Uint8Array>;
  release(img: DecodedImage): void;
  /** 原文件的显示 URL（取景页） */
  fileUrl(file: Blob): string;
  /** 存下的图的显示 URL（类型按字节头：image/webp 或 image/jpeg，101 §1.1） */
  objectUrl(bytes: Uint8Array): string;
  revoke(url: string): void;
}

/** 编码质量（G4；WebP 与回落 JPEG 同值） */
export const JPEG_QUALITY = 0.85;
/** 回落 JPEG 时透明处的底色（白色；DEC-332 ☑-6 → 101 ☑-1 只在回落时用） */
export const FILL = '#ffffff';

const WEBP_URL_HEAD = 'data:image/webp;base64,';
const JPEG_URL_HEAD = 'data:image/jpeg;base64,';

/** encodePortrait 用到的画布面（生产为 HTMLCanvasElement；测试为假画布） */
export interface PortraitCanvas {
  width: number;
  height: number;
  getContext(type: '2d'): PortraitContext | null;
  toDataURL(type: string, quality: number): string;
}
export interface PortraitContext {
  fillStyle: unknown;
  imageSmoothingQuality: unknown;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(img: never, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
}

function bytesOfDataUrl(url: string, head: string): Uint8Array {
  const bin = atob(url.slice(head.length));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 新画布：该种类的尺寸，fill 为真时先铺 FILL，再按裁剪区域画原图 */
function drawn(makeCanvas: () => PortraitCanvas, img: DecodedImage, r: CropRect, kind: PortraitKind, fill: boolean): PortraitCanvas {
  const { w, h } = PORTRAIT_SIZE[kind];
  const c = makeCanvas();
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g === null) throw new Error('canvas 2d unavailable');
  if (fill) {
    g.fillStyle = FILL;
    g.fillRect(0, 0, w, h);
  }
  g.imageSmoothingQuality = 'high';
  g.drawImage(img.handle as never, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
  return c;
}

/** 编码一张（101 ☑-1）：先不铺底色编 WebP（保留透明）；结果不是 WebP（浏览器按规范回落 PNG）⇒ 另取画布铺白编 JPEG（即 100 的做法）。
 *  同步编码（toDataURL）。不用 toBlob / OffscreenCanvas.convertToBlob：Chrome 把这两者的编码排在空闲任务里，
 *  主线程无空闲时最多等 1 s 才强制编码（第⑱路实测：确认时某一张回调晚到 ≈ 1010–1040 ms，两者相同；DEC-待编号 100-7） */
export function encodePortrait(makeCanvas: () => PortraitCanvas, img: DecodedImage, r: CropRect, kind: PortraitKind): Uint8Array {
  const webp = drawn(makeCanvas, img, r, kind, false).toDataURL('image/webp', JPEG_QUALITY);
  if (webp.startsWith(WEBP_URL_HEAD)) return bytesOfDataUrl(webp, WEBP_URL_HEAD);
  const jpeg = drawn(makeCanvas, img, r, kind, true).toDataURL('image/jpeg', JPEG_QUALITY);
  if (!jpeg.startsWith(JPEG_URL_HEAD)) throw new Error('jpeg encode unavailable');
  return bytesOfDataUrl(jpeg, JPEG_URL_HEAD);
}

/** 浏览器图片管线 */
export function browserImages(): ImagePipeline {
  return {
    decode: async (file) => {
      const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { width: b.width, height: b.height, handle: b };
    },
    encode: async (img, r, kind) => encodePortrait(() => document.createElement('canvas') as unknown as PortraitCanvas, img, r, kind),
    release: (img) => (img.handle as ImageBitmap).close(),
    fileUrl: (file) => URL.createObjectURL(file),
    objectUrl: (bytes) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: portraitMime(bytes) })),
    revoke: (url) => URL.revokeObjectURL(url),
  };
}

// ── 取景页状态与绘制 ──

/** 取景页的两步：立绘 → 头像 */
export type CropStep = 'full' | 'avatar';

/** 取景页（app 层 c.swap.crop）：framing / avatar 随拖动、缩放就地改（不重画，同编辑表单的 draft） */
export interface CropState {
  readonly step: CropStep;
  /** 立绘取景（kind 'full'） */
  framing: Framing;
  /** 头像方框（立绘范围内） */
  avatar: AvatarFraming;
  readonly image: DecodedImage;
  /** 原文件的 blob: URL（离开取景页时释放） */
  readonly src: string;
  /** 编码 / 写入在途：确认不可点（防连点） */
  readonly saving: boolean;
  /** 写入失败（☑-7） */
  readonly failed: boolean;
}

export interface CropModel {
  readonly name: string;
  readonly state: CropState;
  /** 取景框 CSS 宽度（frameWidthOf(视口宽)） */
  readonly frame: number;
  readonly onCancel: () => void;
  /** 第 1 步"下一步" */
  readonly onNext: () => void;
  /** 第 2 步"上一步"（保留两步的取景） */
  readonly onBack: () => void;
  /** 第 2 步"确认更换" */
  readonly onConfirm: () => void;
}

function node(tag: string, cls: string, s?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  if (s !== undefined) n.textContent = s;
  return n;
}

const rectText = (r: CropRect): string => {
  const n = (v: number): string => String(Math.round(v * 1000) / 1000);
  return `${n(r.sx)},${n(r.sy)},${n(r.sw)},${n(r.sh)}`;
};

/** 一张定位好的原图（框内 / 预览框内共用）：裁剪区域 r 盖满所在的框 */
function placedImg(src: string, st: CropState, r: CropRect): HTMLImageElement {
  const img = node('img', 'crop-img') as HTMLImageElement;
  img.alt = '';
  img.draggable = false;
  img.src = src;
  Object.assign(img.style, placementOf(st.framing.w, st.framing.h, r));
  return img;
}

interface PointerLike {
  readonly type: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerId?: number;
  preventDefault?(): void;
}

/** 取景框（立绘尺寸 F × 2F）：框内是立绘取景后的原图；第 2 步上面另有头像方框 */
function frameBox(m: CropModel): HTMLElement {
  const st = m.state;
  const box = node('div', `crop-frame full${st.step === 'avatar' ? ' picking' : ''}`);
  box.dataset.cropFrame = st.step;
  box.style.width = `${m.frame}px`;
  box.style.height = `${(m.frame * FH) / FW}px`;
  return box;
}

/** 指针：一个处理函数接 pointerdown / move / up / cancel（鼠标与触屏共用）。单指 ⇒ move(dx, dy)；双指 ⇒ pinch(距离比) */
function pointerHandler(box: HTMLElement, move: (dx: number, dy: number) => void, pinch: ((ratio: number) => void) | null): (e: PointerLike) => void {
  const pts = new Map<number, { x: number; y: number }>();
  const spread = (): number => {
    const [a, b] = [...pts.values()];
    return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
  };
  return (e) => {
    const id = e.pointerId ?? 0;
    if (e.type === 'pointerdown') {
      pts.set(id, { x: e.clientX, y: e.clientY });
      if (e.pointerId !== undefined) (box as HTMLElement & { setPointerCapture?: (id: number) => void }).setPointerCapture?.(e.pointerId);
      e.preventDefault?.();
      return;
    }
    const last = pts.get(id);
    if (e.type === 'pointermove' && last !== undefined) {
      if (pts.size >= 2 && pinch !== null) {
        const d0 = spread();
        pts.set(id, { x: e.clientX, y: e.clientY });
        const d1 = spread();
        if (d0 > 0 && d1 > 0) pinch(d1 / d0);
        return;
      }
      pts.set(id, { x: e.clientX, y: e.clientY });
      move(e.clientX - last.x, e.clientY - last.y);
      return;
    }
    if (e.type === 'pointerup' || e.type === 'pointercancel') pts.delete(id);
  };
}

const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];

/** 第 1 步：拖动图像调整立绘取景（只改 CSS 位置与 data-crop） */
function fullFrameNode(m: CropModel): HTMLElement {
  const st = m.state;
  const box = frameBox(m);
  box.dataset.crop = rectText(cropRect(st.framing));
  const img = placedImg(st.src, st, cropRect(st.framing));
  box.appendChild(img);
  const onPointer = pointerHandler(
    box,
    (dx, dy) => {
      st.framing = dragFraming(st.framing, dx, dy, m.frame);
      Object.assign(img.style, placementOf(st.framing.w, st.framing.h, cropRect(st.framing)));
      box.dataset.crop = rectText(cropRect(st.framing));
    },
    null,
  );
  for (const t of POINTER_EVENTS) box.addEventListener(t, onPointer as unknown as EventListener);
  return box;
}

/** 头像的三个实际尺寸预览（112 / 56 / 20） */
const THUMBS: readonly string[] = ['s112', 's56', 's20'];

/** 滚轮一格（deltaY 100）缩放约 1.22 倍 */
const WHEEL_RATE = 1 / 500;

/** 第 2 步右栏的头像预览行（112 / 56 / 20）；返回行与其中的三张图 */
function thumbRow(st: CropState, label: string): { row: HTMLElement; thumbs: HTMLImageElement[] } {
  const row = node('div', 'crop-previews');
  row.appendChild(node('span', 'settings-note', label));
  const thumbs: HTMLImageElement[] = [];
  for (const cls of THUMBS) {
    const th = node('div', `crop-thumb ${cls}`);
    th.dataset.cropThumb = cls;
    const img = placedImg(st.src, st, avatarRect(st.framing, st.avatar));
    thumbs.push(img);
    th.appendChild(img);
    row.appendChild(th);
  }
  return { row, thumbs };
}

/** 缩放滑块 z ∈ [ZOOM_MIN, ZOOM_MAX] */
function zoomSlider(label: string): HTMLInputElement {
  const slider = document.createElement('input') as HTMLInputElement;
  slider.type = 'range';
  slider.className = 'crop-zoom';
  slider.min = String(ZOOM_MIN);
  slider.max = String(ZOOM_MAX);
  slider.step = '0.01';
  slider.setAttribute('aria-label', label);
  slider.dataset.cropZoom = '1';
  return slider;
}

/** 第 2 步的输入：方框上拖动 / 双指缩放、滚轮缩放、滑块缩放；每次改动后 paint() */
function wireAvatarInput(m: CropModel, box: HTMLElement, slider: HTMLInputElement, paint: () => void): void {
  const st = m.state;
  const zoomTo = (z: number): void => ((st.avatar = zoomAvatar(st.avatar, z)), paint());
  const onPointer = pointerHandler(
    box,
    (dx, dy) => ((st.avatar = dragAvatar(st.avatar, dx, dy, m.frame)), paint()),
    (ratio) => zoomTo(st.avatar.z * ratio),
  );
  for (const ev of POINTER_EVENTS) box.addEventListener(ev, onPointer as unknown as EventListener);
  box.addEventListener(
    'wheel',
    ((e: { deltaY: number; preventDefault?: () => void }) => {
      e.preventDefault?.();
      zoomTo(st.avatar.z * Math.exp(-e.deltaY * WHEEL_RATE));
    }) as unknown as EventListener,
    { passive: false },
  );
  slider.addEventListener('input', () => zoomTo(Number(slider.value)));
}

/** 第 2 步：立绘（静止）上的头像方框——拖动方框、滑块 / 滚轮 / 双指缩放；预览、较小提示、滑块随之更新 */
function avatarStep(m: CropModel, right: HTMLElement): HTMLElement {
  const st = m.state;
  const t = text().swap.image;
  const box = frameBox(m);
  box.appendChild(placedImg(st.src, st, cropRect(st.framing)));
  const square = node('div', 'crop-box');
  square.dataset.cropBox = '1';
  box.appendChild(square);
  const small = node('div', 'settings-note crop-small', t.small);
  const { row, thumbs } = thumbRow(st, t.preview);
  const slider = zoomSlider(t.zoom);
  const paint = (): void => {
    const r = avatarRect(st.framing, st.avatar);
    Object.assign(square.style, boxPlacementOf(st.avatar));
    for (const i of thumbs) Object.assign(i.style, placementOf(st.framing.w, st.framing.h, r));
    box.dataset.crop = rectText(r);
    box.dataset.cropZ = String(Math.round(st.avatar.z * 1000) / 1000);
    slider.value = String(st.avatar.z);
    const isSmallNow = isAvatarSmall(st.framing, st.avatar);
    small.hidden = !isSmallNow;
    if (isSmallNow) small.dataset.imageSmall = '1';
    else delete small.dataset.imageSmall;
  };
  wireAvatarInput(m, box, slider, paint);
  paint();
  right.append(small, row);
  const left = node('div', 'crop-left');
  left.append(box, slider, node('div', 'settings-note crop-hint', t.dragAvatar));
  return left;
}

function button(label: string, id: string, cls: string, on: (() => void) | null): HTMLElement {
  const b = node('button', cls, label);
  b.dataset.btn = id;
  if (on === null) b.setAttribute('disabled', '');
  else b.addEventListener('click', on);
  return b;
}

/** 取景页主体（左：取景框；右：第几步、较小提示、（第 2 步）预览与不可撤销提示、失败提示、按钮） */
export function cropNode(m: CropModel): HTMLElement {
  const t = text().swap.image;
  const st = m.state;
  const box = node('div', 'swap crop');
  box.dataset.cropStep = st.step;
  const right = node('div', 'swap-profile crop-side');
  right.appendChild(node('div', 'crop-step', t.step[st.step]));
  const acts = node('div', 'prep-actions edit-actions');
  // 保存中取消也置灰（REVIEW-TASK-100 W1）：写入已在途，此时取消会"显示原图而图已存下"
  const cancel = button(text().swap.cancel, 'crop-cancel', 'btn ghost', st.saving ? null : m.onCancel);
  let left: HTMLElement;
  if (st.step === 'full') {
    left = node('div', 'crop-left');
    left.append(fullFrameNode(m), node('div', 'settings-note crop-hint', t.drag));
    if (isSmall(st.framing)) {
      const n = node('div', 'settings-note crop-small', t.small);
      n.dataset.imageSmall = '1';
      right.appendChild(n);
    }
    acts.append(cancel, button(t.next, 'crop-next', 'btn primary', m.onNext));
  } else {
    left = avatarStep(m, right);
    right.appendChild(node('div', 'edit-warn', t.irreversible));
    if (st.failed) {
      const e = node('div', 'records-error', t.saveFailed);
      e.dataset.imageError = 'save';
      right.appendChild(e);
    }
    acts.append(cancel, button(t.back, 'crop-back', 'btn ghost', st.saving ? null : m.onBack), button(t.confirm, 'crop-confirm', 'btn primary', st.saving ? null : m.onConfirm));
  }
  right.appendChild(acts);
  box.append(left, right);
  return box;
}
