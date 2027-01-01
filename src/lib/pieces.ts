// Отрисовка шахматных фигур: встроенные процедурные стили (порт pieces.py)
// и PNG-наборы из каталога pieces/.
import { CBURNETT } from './cburnett';
import { get_piece_style } from './theme';

export const BADGE_FILES: Record<string, string> = {
  brilliant: 'brilliant.png',
  great_find: 'great_find.png',
  best: 'best.png',
  excellent: 'great_find.png',
  inaccuracy: 'inaccuracy.png',
  mistake: 'mistake.png',
  blunder: 'blunder.png',
  checkmate_white: 'checkmate_white.png',
  checkmate_black: 'checkmate_black.png',
  draw_white: 'draw_white.png',
  draw_black: 'draw_black.png',
};

export function badgeUrl(key: string): string | null {
  const file = BADGE_FILES[key];
  return file ? `/assets/badges/${file}` : null;
}

export function boardTextureUrl(image: string): string {
  return `/boards/${encodeURIComponent(image)}`;
}

// ---------------------------------------------------------------------------
// Кэш изображений
// ---------------------------------------------------------------------------
const imageCache = new Map<string, HTMLImageElement>();
const imagePromises = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) return Promise.resolve(cached);
  let pending = imagePromises.get(url);
  if (!pending) {
    pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        imageCache.set(url, img);
        imagePromises.delete(url);
        resolve(img);
      };
      img.onerror = () => {
        imagePromises.delete(url);
        reject(new Error(`Не удалось загрузить изображение: ${url}`));
      };
      img.src = url;
    });
    imagePromises.set(url, pending);
  }
  return pending;
}

/** Возвращает уже загруженное изображение или запускает загрузку (по завершении вызывает onReady). */
export function ensureImage(url: string, onReady?: () => void): HTMLImageElement | null {
  const cached = imageCache.get(url);
  if (cached) return cached;
  loadImage(url)
    .then(() => onReady?.())
    .catch(() => {});
  return null;
}

// ---------------------------------------------------------------------------
// Встроенные фигуры (CBurnett из python-chess)
// ---------------------------------------------------------------------------
function cburnettSvg(symbol: string, px: number): string {
  const group = CBURNETT[symbol] || CBURNETT[symbol.toUpperCase()] || '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45" width="${px}" height="${px}">${group}</svg>`;
}

const svgUrlCache = new Map<string, string>();

function cburnettUrl(symbol: string, px: number): string {
  const key = `${symbol}|${px}`;
  let url = svgUrlCache.get(key);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cburnettSvg(symbol, px))}`;
    svgUrlCache.set(key, url);
  }
  return url;
}

function pieceFileUrl(symbol: string, folder: string): string {
  const white = symbol === symbol.toUpperCase();
  const color = white ? 'w' : 'b';
  return `/pieces/${encodeURIComponent(folder)}/${color}${symbol.toLowerCase()}.png`;
}

// ---------------------------------------------------------------------------
// Процедурные стили: flat / outline / volumetric
// ---------------------------------------------------------------------------
function contourMask(
  alphas: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  threshold: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const r = Math.max(1, Math.trunc(radius));
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (alphas[i] < 64) continue;
      let edge = false;
      for (const [dx, dy] of dirs) {
        const nx = x + dx * r;
        const ny = y + dy * r;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || alphas[ny * width + nx] < threshold) {
          edge = true;
          break;
        }
      }
      if (edge) mask[i] = 1;
    }
  }
  return mask;
}

function renderFlat(base: ImageData, white: boolean, dpr: number): ImageData {
  const { width: w, height: h, data: src } = base;
  const n = w * h;
  const out = new ImageData(w, h);
  const od = out.data;
  const fill = white ? [245, 243, 238] : [43, 49, 58];
  const line = white ? [28, 34, 42] : [228, 235, 242];
  const lineAlpha = white ? 255 : 128;
  const alphas = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) alphas[i] = src[i * 4 + 3];
  for (let i = 0; i < n; i++) {
    const a = alphas[i];
    if (!a) continue;
    od[i * 4] = fill[0];
    od[i * 4 + 1] = fill[1];
    od[i * 4 + 2] = fill[2];
    od[i * 4 + 3] = a;
  }
  const mask = contourMask(alphas, w, h, Math.max(1, Math.round(dpr)), 40);
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    let a = alphas[i];
    if (a < 80) a = 80;
    if (a < lineAlpha) a = lineAlpha;
    od[i * 4] = line[0];
    od[i * 4 + 1] = line[1];
    od[i * 4 + 2] = line[2];
    od[i * 4 + 3] = a;
  }
  return out;
}

function renderOutline(base: ImageData, white: boolean, dpr: number): ImageData {
  const { width: w, height: h, data: src } = base;
  const n = w * h;
  const out = new ImageData(w, h);
  const od = out.data;
  const alphas = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) alphas[i] = src[i * 4 + 3];

  const line = white ? [27, 33, 41] : [14, 18, 24];
  const fill = white ? [255, 255, 255] : [18, 22, 28];
  const fillAlpha = white ? 54 : 76;
  // Полупрозрачная заливка силуэта.
  for (let i = 0; i < n; i++) {
    const a = alphas[i];
    if (!a) continue;
    od[i * 4] = fill[0];
    od[i * 4 + 1] = fill[1];
    od[i * 4 + 2] = fill[2];
    od[i * 4 + 3] = Math.min(a, fillAlpha);
  }
  // Контур силуэта.
  const mask = contourMask(alphas, w, h, Math.max(1, Math.round(dpr)), 56);
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    od[i * 4] = line[0];
    od[i * 4 + 1] = line[1];
    od[i * 4 + 2] = line[2];
    od[i * 4 + 3] = Math.max(alphas[i], 220);
  }
  // Внутренние детали из исходной пиктограммы.
  const detail = [240, 244, 248];
  for (let i = 0; i < n; i++) {
    const a = alphas[i];
    if (a < 40) continue;
    const r = src[i * 4];
    const g = src[i * 4 + 1];
    const b = src[i * 4 + 2];
    const lum = (r * 299 + g * 587 + b * 114) / 1000;
    if (white) {
      if (lum < 120) {
        od[i * 4] = line[0];
        od[i * 4 + 1] = line[1];
        od[i * 4 + 2] = line[2];
        od[i * 4 + 3] = 255;
      }
    } else if (lum > 150) {
      od[i * 4] = detail[0];
      od[i * 4 + 1] = detail[1];
      od[i * 4 + 2] = detail[2];
      od[i * 4 + 3] = 255;
    }
  }
  return out;
}

function renderVolumetric(base: ImageData, white: boolean, dpr: number): ImageData {
  const { width: w, height: h, data: src } = base;
  const n = w * h;
  const out = new ImageData(w, h);
  const od = out.data;
  const alphas = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) alphas[i] = src[i * 4 + 3];

  const line = white ? [24, 30, 38] : [4, 6, 9];
  const hi = white ? [255, 255, 255] : [112, 125, 145];
  const lo = white ? [170, 179, 192] : [10, 13, 18];
  const invW = 1.0 / Math.max(1, w - 1);
  const invH = 1.0 / Math.max(1, h - 1);

  for (let y = 0; y < h; y++) {
    const ty = y * invH;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = alphas[i];
      if (!a) continue;
      const r = src[i * 4];
      const g = src[i * 4 + 1];
      const b = src[i * 4 + 2];
      let t = 0.28 * (x * invW) + 0.72 * ty;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      let nr: number;
      let ng: number;
      let nb: number;
      if (white) {
        const kHi = (1.0 - t) * 0.3;
        const kLo = t * 0.55;
        nr = Math.trunc(r + (hi[0] - r) * kHi + (lo[0] - r) * kLo);
        ng = Math.trunc(g + (hi[1] - g) * kHi + (lo[1] - g) * kLo);
        nb = Math.trunc(b + (hi[2] - b) * kHi + (lo[2] - b) * kLo);
      } else {
        const lum = (r * 299 + g * 587 + b * 114) / 1000;
        if (lum > 90) {
          nr = r;
          ng = g;
          nb = b;
        } else {
          const k = Math.pow(1.0 - t, 1.6) * 0.62;
          nr = Math.trunc(r + hi[0] * k);
          ng = Math.trunc(g + hi[1] * k);
          nb = Math.trunc(b + hi[2] * k);
        }
      }
      od[i * 4] = nr;
      od[i * 4 + 1] = ng;
      od[i * 4 + 2] = nb;
      od[i * 4 + 3] = a;
    }
  }
  return out;
}

function applyVolumetricGloss(canvas: HTMLCanvasElement, white: boolean): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const cx = w * 0.4;
  const cy = h * 0.3;
  const radius = Math.max(4, w * 0.3);
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  if (white) {
    grad.addColorStop(0, 'rgba(255,255,255,0.627)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
  } else {
    grad.addColorStop(0, 'rgba(196,210,230,0.392)');
    grad.addColorStop(1, 'rgba(196,210,230,0)');
  }
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = grad;
  const rx = Math.trunc(w * 0.64) / 2;
  const ry = Math.trunc(h * 0.58) / 2;
  ctx.beginPath();
  ctx.ellipse(Math.trunc(w * 0.08) + rx, Math.trunc(h * 0.05) + ry, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function finishVolumetric(canvas: HTMLCanvasElement, base: ImageData, white: boolean, dpr: number): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const { width: w, height: h, data: src } = base;
  const n = w * h;
  const alphas = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) alphas[i] = src[i * 4 + 3];
  const line = white ? [24, 30, 38] : [4, 6, 9];
  const mask = contourMask(alphas, w, h, Math.max(1, Math.round(dpr * 0.9)), 40);
  const shaded = ctx.getImageData(0, 0, w, h);
  const data = shaded.data;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    data[i * 4] = line[0];
    data[i * 4 + 1] = line[1];
    data[i * 4 + 2] = line[2];
    data[i * 4 + 3] = Math.max(alphas[i], 80);
  }
  ctx.putImageData(shaded, 0, 0);
}

// ---------------------------------------------------------------------------
// Кэш готовых фигур (canvas в физических пикселях)
// ---------------------------------------------------------------------------
const canvasCache = new Map<string, HTMLCanvasElement>();
const canvasPending = new Map<string, Promise<HTMLCanvasElement | null>>();
const CANVAS_CACHE_LIMIT = 400;

async function renderPieceCanvas(
  symbol: string,
  px: number,
  styleId: string,
  dpr: number,
): Promise<HTMLCanvasElement | null> {
  const style = get_piece_style(styleId);
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (style.folder) {
    try {
      const img = await loadImage(pieceFileUrl(symbol, style.folder));
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const scale = Math.min(px / iw, px / ih);
      const w = iw * scale;
      const h = ih * scale;
      ctx.drawImage(img, Math.floor((px - w) / 2), Math.floor((px - h) / 2), w, h);
      return canvas;
    } catch {
      // Если PNG набора не найден — откатываемся на встроенный «Классический».
      return renderBuiltin(symbol, px, 'classic', dpr, ctx, canvas);
    }
  }
  return renderBuiltin(symbol, px, styleId, dpr, ctx, canvas);
}

async function renderBuiltin(
  symbol: string,
  px: number,
  styleId: string,
  dpr: number,
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
): Promise<HTMLCanvasElement | null> {
  try {
    const img = await loadImage(cburnettUrl(symbol, px));
    ctx.clearRect(0, 0, px, px);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, px, px);
  } catch {
    return canvas;
  }
  if (styleId === 'classic') return canvas;
  const white = symbol === symbol.toUpperCase();
  const base = ctx.getImageData(0, 0, px, px);
  let result: ImageData;
  if (styleId === 'flat') result = renderFlat(base, white, dpr);
  else if (styleId === 'outline') result = renderOutline(base, white, dpr);
  else result = renderVolumetric(base, white, dpr);
  ctx.putImageData(result, 0, 0);
  if (styleId === 'volumetric') {
    applyVolumetricGloss(canvas, white);
    finishVolumetric(canvas, base, white, dpr);
  }
  return canvas;
}

/**
 * Возвращает готовую фигуру (canvas px×px) или null, запуская отрисовку в фоне.
 * onReady вызывается, когда фигура становится доступна.
 */
export function getPieceCanvas(
  symbol: string,
  logicalSize: number,
  dpr: number,
  styleId: string,
  onReady?: () => void,
): HTMLCanvasElement | null {
  const size = Math.max(8, Math.round(logicalSize));
  const safeDpr = Math.max(0.5, Math.min(4, dpr || 1));
  const px = Math.max(8, Math.ceil(size * safeDpr));
  const normalized = get_piece_style(styleId).id;
  const key = `${normalized}|${symbol}|${px}`;
  const cached = canvasCache.get(key);
  if (cached) return cached;
  let pending = canvasPending.get(key);
  if (!pending) {
    pending = renderPieceCanvas(symbol, px, normalized, safeDpr)
      .then((canvas) => {
        canvasPending.delete(key);
        if (canvas) {
          if (canvasCache.size >= CANVAS_CACHE_LIMIT) canvasCache.clear();
          canvasCache.set(key, canvas);
        }
        return canvas;
      })
      .catch(() => {
        canvasPending.delete(key);
        return null;
      });
    canvasPending.set(key, pending);
  }
  if (onReady) {
    pending.then(() => onReady()).catch(() => {});
  }
  return null;
}

/** Запускает предзагрузку всех фигур текущего стиля для двух размеров (обычный и «поднятый»). */
export function preloadPieces(
  styleId: string,
  cellSize: number,
  dpr: number,
  onReady: () => void,
): void {
  const symbols = ['P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];
  const sizes = [Math.max(8, Math.round(cellSize * 0.94)), Math.max(8, Math.round(cellSize * 1.04))];
  for (const symbol of symbols) {
    for (const size of sizes) getPieceCanvas(symbol, size, dpr, styleId, onReady);
  }
}

// ---------------------------------------------------------------------------
// Превью для настроек
// ---------------------------------------------------------------------------
const previewUrlCache = new Map<string, Promise<string>>();

export function getPiecePreviewSrc(symbol: string, styleId: string, sizeCss: number): Promise<string> {
  const style = get_piece_style(styleId);
  if (style.folder) return Promise.resolve(pieceFileUrl(symbol, style.folder));
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const px = Math.max(8, Math.ceil(sizeCss * dpr));
  const normalized = style.id;
  const key = `${normalized}|${symbol}|${px}`;
  let pending = previewUrlCache.get(key);
  if (!pending) {
    pending = (async () => {
      const canvas = document.createElement('canvas');
      canvas.width = px;
      canvas.height = px;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      await renderBuiltin(symbol, px, normalized, dpr, ctx, canvas);
      return canvas.toDataURL('image/png');
    })().catch(() => '');
    previewUrlCache.set(key, pending);
  }
  return pending;
}
