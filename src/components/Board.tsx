// Интерактивная шахматная доска на canvas (порт board.py: BoardWidget).
import {
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { Chess, type Move } from 'chess.js';
import type { AnimPart, AnimStage } from '../lib/session';
import type { Arrow, Color } from '../types';
import { START_FEN } from '../types';
import { CATEGORIES } from '../lib/analysis';
import {
  ACCENT,
  ARROW_BEST,
  ARROW_SECOND,
  MUTED,
  TEXT,
  get_board_theme,
  luminance,
  rgba,
} from '../lib/theme';
import {
  badgeUrl,
  boardTextureUrl,
  ensureImage,
  getPieceCanvas,
  preloadPieces,
} from '../lib/pieces';
import { PieceImg } from './PieceImg';

export type PositionStatus = 'check' | 'checkmate' | 'stalemate';
type PositionStatusPlacement = 'top' | 'bottom';
interface PositionStatusView {
  status: PositionStatus;
  placement: PositionStatusPlacement;
}

export interface BoardHandle {
  setBoard: (
    fen: string,
    lastMove: [string, string] | null,
    interactive: boolean,
    orientation: Color,
    overlayTitle?: string,
    overlaySubtitle?: string,
    animate?: boolean,
    setupAnimation?: boolean,
  ) => void;
  animateUndo: (
    fen: string,
    lastMove: [string, string] | null,
    stages: AnimStage[],
    orientation?: Color,
    durationMs?: number,
  ) => void;
  setMoveBadge: (square: string | null, key: string | null) => void;
  setArrows: (arrows: Arrow[]) => void;
  clearUserMarks: () => void;
  cancelAnimation: () => void;
  setTheme: (id: string) => void;
  setPieceStyle: (id: string) => void;
  setPositionStatus: (status: PositionStatus | null) => void;
  /** Плавно поворачивает доску на 180° вокруг центра; фигуры и координаты остаются вертикальными. */
  spinTo: (orientation: Color, durationMs?: number, onDone?: () => void) => void;
  cancelSpin: () => void;
}

interface Props {
  handleRef: RefObject<BoardHandle | null>;
  style?: CSSProperties;
  initialTheme?: string;
  initialPieceStyle?: string;
  onMoveRequested: (move: { from: string; to: string; promotion?: string }) => void;
  onAnimationFinished: () => void;
}

const FILES = 'abcdefgh';
const USER_ARROW_RGB = [255, 165, 0] as const;
const USER_HIGHLIGHT = [255, 86, 56, 118] as const;
const ANIMATION_MS = 180;
const CASTLE_KING_MS = 170;
const CASTLE_ROOK_MS = 220;
const UNDO_ANIMATION_MS = 200;
const SETUP_SLIDE_MS = 280;
const SETUP_FADE_MS = 220;
const ARROW_FADE_MS = 240;

// Тактильная физика перетаскивания фигур.
const DRAG_LIFT_SCALE = 1.1;
const DRAG_MAX_TILT = 14;
const DRAG_DROP_MS = 170;
const DRAG_RETURN_MS = 180;
const DRAG_CLICK_SETTLE_MS = 130;
const DRAG_GHOST_OPACITY = 0.35;

interface DragVisual {
  node: HTMLCanvasElement;
  symbol: string;
  source: string;
  size: number;
  // Текущее положение центра фигуры в координатах доски.
  x: number;
  y: number;
  scale: number;
  tilt: number;
  tiltVel: number;
  lift: number;
  // Физика инерционного покачивания.
  velX: number;
  lastX: number;
  lastT: number;
  lastFrame: number;
  // Фаза: в руке / опускание на целевую клетку / возврат на исходную.
  phase: 'hand' | 'drop' | 'return';
  hideSquare: string;
  ghost: boolean;
  // Параметры анимации опускания/возврата.
  fromX: number;
  fromY: number;
  fromScale: number;
  fromTilt: number;
  fromLift: number;
  toX: number;
  toY: number;
  animStart: number;
  animDuration: number;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const PROMO_PIECES: { piece: string; name: string }[] = [
  { piece: 'q', name: 'Ферзь' },
  { piece: 'r', name: 'Ладья' },
  { piece: 'b', name: 'Слон' },
  { piece: 'n', name: 'Конь' },
];

function sqFile(sq: string): number {
  return sq.charCodeAt(0) - 97;
}
function sqRank(sq: string): number {
  return sq.charCodeAt(1) - 49;
}
function isLightSquare(sq: string): boolean {
  return (sqFile(sq) + sqRank(sq)) % 2 === 1;
}

interface Pt {
  x: number;
  y: number;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SetupSlide {
  from: string;
  to: string;
  fromUnit: Pt;
  toUnit: Pt;
  symbol: string;
}

interface SetupFade {
  square: string;
  symbol: string;
}

interface FadingArrow {
  kind: 'hint' | 'user';
  from: string;
  to: string;
  arrowKind: string;
  start: number;
}

interface AnimState {
  parts: AnimPart[];
  setupSlides: SetupSlide[];
  setupFades: SetupFade[];
  hidden: Set<string>;
  queue: AnimStage[];
  duration: number;
  fadeDuration: number;
  startTime: number;
  progress: number;
  fadeProgress: number;
  raf: number;
  lockInput: boolean;
  // Индивидуальные длительности и признак рокировки для частей анимации.
  partDurations: number[];
  partCastle: boolean[];
}

interface BState {
  fen: string;
  board: Chess;
  orientation: Color;
  interactive: boolean;
  lastMove: [string, string] | null;
  arrows: Arrow[];
  selected: string | null;
  targets: Map<string, Move[]>;
  moveBadge: { square: string; key: string } | null;
  themeId: string;
  pieceStyle: string;
  anim: AnimState;
  userHighlights: Set<string>;
  userArrows: [string, string][];
  rmbStart: string | null;
  rmbDragActive: boolean;
  rmbDragStart: Pt;
  rmbHover: string | null;
  pressed: string | null;
  dragActive: boolean;
  dragStart: Pt;
  dragPos: Pt;
  dragOffset: Pt;
  overlayTitle: string;
  overlaySubtitle: string;
  hover: string | null;
  size: number;
}

function emptyAnim(): AnimState {
  return {
    parts: [],
    setupSlides: [],
    setupFades: [],
    hidden: new Set(),
    queue: [],
    duration: ANIMATION_MS,
    fadeDuration: 0,
    startTime: 0,
    progress: 1,
    fadeProgress: 1,
    raf: 0,
    lockInput: false,
    partDurations: [],
    partCastle: [],
  };
}

/** Центр клетки в долях стороны доски (0..1) с учётом ориентации. */
function unitSquareCenter(sq: string, orientation: Color): Pt {
  const file = sqFile(sq);
  const rank = sqRank(sq);
  const col = orientation === 'w' ? file : 7 - file;
  const row = orientation === 'w' ? 7 - rank : rank;
  return { x: (col + 0.5) / 8, y: (row + 0.5) / 8 };
}

function squareDistance(a: string, b: string): number {
  return Math.abs(sqFile(a) - sqFile(b)) + Math.abs(sqRank(a) - sqRank(b));
}

function isCastlingMove(move: { from: string; to: string; flags?: string; piece?: string }): boolean {
  if (move.flags && /[kq]/.test(move.flags)) return true;
  if (move.piece && move.piece.toLowerCase() !== 'k') return false;
  return sqRank(move.from) === sqRank(move.to) && Math.abs(sqFile(move.to) - sqFile(move.from)) === 2;
}

function castlingRookSquare(move: { from: string; to: string }): string | null {
  const rank = sqRank(move.from);
  if (sqRank(move.to) !== rank) return null;
  const fromFile = sqFile(move.from);
  const toFile = sqFile(move.to);
  if (fromFile === 4 && toFile === 6) return `h${rank + 1}`;
  if (fromFile === 4 && toFile === 2) return `a${rank + 1}`;
  return null;
}

function isCastlingParts(parts: AnimPart[]): boolean {
  if (parts.length !== 2) return false;
  const king = parts.find((p) => p.symbol.toLowerCase() === 'k');
  const rook = parts.find((p) => p.symbol.toLowerCase() === 'r');
  if (!king || !rook) return false;
  return (
    sqRank(king.from) === sqRank(king.to) &&
    sqRank(rook.from) === sqRank(rook.to) &&
    sqRank(king.from) === sqRank(rook.from) &&
    Math.abs(sqFile(king.to) - sqFile(king.from)) === 2 &&
    Math.abs(sqFile(rook.to) - sqFile(rook.from)) === 2
  );
}

function cubicBezierEase(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const dx = sampleX(t) - x;
      if (Math.abs(dx) < 1e-5) return sampleY(t);
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= dx / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 16; i++) {
      const dx = sampleX(t) - x;
      if (Math.abs(dx) < 1e-5) break;
      if (dx < 0) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

// Тот же профиль, что cubic-bezier(0.22, 1, 0.36, 1) для скольжения ладьи.
const easeCastle = cubicBezierEase(0.22, 1, 0.36, 1);

function isWhitePiece(piece: string): boolean {
  return piece === piece.toUpperCase();
}

/**
 * Строит анимацию расстановки фигур из oldFen в newFen (стартовая позиция):
 * - фигуры на своих стартовых клетках остаются на месте;
 * - остальные скользят из текущих клеток на ближайшие свободные стартовые;
 * - отсутствующие (съеденные) фигуры проявляются на стартовых клетках.
 */
function buildSetupAnimation(
  oldFen: string,
  newFen: string,
  oldOrientation: Color,
  newOrientation: Color,
): { slides: SetupSlide[]; fades: SetupFade[] } {
  const oldMap = fenPieces(oldFen);
  const newMap = fenPieces(newFen);
  const fixed = new Set<string>();
  for (const sq of Object.keys(newMap)) {
    if (oldMap[sq] === newMap[sq]) fixed.add(sq);
  }
  const oldSquares = Object.keys(oldMap).filter((sq) => !fixed.has(sq));
  const targetSquares = Object.keys(newMap).filter((sq) => !fixed.has(sq));
  const usedOld = new Set<string>();
  const usedTarget = new Set<string>();
  const slides: SetupSlide[] = [];
  const addSlide = (from: string, to: string) => {
    usedOld.add(from);
    usedTarget.add(to);
    slides.push({
      from,
      to,
      fromUnit: unitSquareCenter(from, oldOrientation),
      toUnit: unitSquareCenter(to, newOrientation),
      symbol: newMap[to],
    });
  };

  // 1. Сначала сопоставляем фигуры того же типа/цвета (ближайшие пары).
  const exactPairs: { from: string; to: string; dist: number }[] = [];
  for (const from of oldSquares) {
    for (const to of targetSquares) {
      if (oldMap[from] !== newMap[to]) continue;
      exactPairs.push({ from, to, dist: squareDistance(from, to) });
    }
  }
  exactPairs.sort(
    (a, b) =>
      a.dist - b.dist ||
      (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) ||
      (a.to < b.to ? -1 : a.to > b.to ? 1 : 0),
  );
  for (const pair of exactPairs) {
    if (usedOld.has(pair.from) || usedTarget.has(pair.to)) continue;
    addSlide(pair.from, pair.to);
  }

  // 2. Оставшиеся фигуры (например, превращённые) — на оставшиеся стартовые клетки своего цвета.
  const restPairs: { from: string; to: string; dist: number }[] = [];
  for (const from of oldSquares) {
    if (usedOld.has(from)) continue;
    const white = isWhitePiece(oldMap[from]);
    for (const to of targetSquares) {
      if (usedTarget.has(to)) continue;
      if (isWhitePiece(newMap[to]) !== white) continue;
      restPairs.push({ from, to, dist: squareDistance(from, to) });
    }
  }
  restPairs.sort(
    (a, b) =>
      a.dist - b.dist ||
      (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) ||
      (a.to < b.to ? -1 : a.to > b.to ? 1 : 0),
  );
  for (const pair of restPairs) {
    if (usedOld.has(pair.from) || usedTarget.has(pair.to)) continue;
    addSlide(pair.from, pair.to);
  }

  // 3. Незанятые стартовые клетки — съеденные/отсутствующие фигуры (fade-in).
  const fades: SetupFade[] = [];
  for (const sq of targetSquares) {
    if (usedTarget.has(sq)) continue;
    fades.push({ square: sq, symbol: newMap[sq] });
  }
  return { slides, fades };
}

function squareRectFor(size: number, orientation: Color, sq: string): Rect {
  const s = size / 8;
  const file = sqFile(sq);
  const rank = sqRank(sq);
  const col = orientation === 'w' ? file : 7 - file;
  const row = orientation === 'w' ? 7 - rank : rank;
  return { x: col * s, y: row * s, w: s, h: s };
}

function squareRect(S: BState, sq: string): Rect {
  return squareRectFor(S.size, S.orientation, sq);
}

function squareCenter(S: BState, sq: string): Pt {
  const r = squareRect(S, sq);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

function squareAt(S: BState, x: number, y: number): string | null {
  const side = S.size;
  if (side <= 0) return null;
  const s = side / 8;
  if (x < 0 || y < 0 || x >= side || y >= side) return null;
  const col = Math.max(0, Math.min(7, Math.floor(x / s)));
  const row = Math.max(0, Math.min(7, Math.floor(y / s)));
  const file = S.orientation === 'w' ? col : 7 - col;
  const rank = S.orientation === 'w' ? 7 - row : row;
  return `${FILES[file]}${rank + 1}`;
}

function fenPieces(fen: string): Record<string, string> {
  const out: Record<string, string> = {};
  const ranks = (fen || '').split(' ')[0].split('/');
  for (let row = 0; row < Math.min(8, ranks.length); row++) {
    let file = 0;
    for (const ch of ranks[row]) {
      if (ch >= '1' && ch <= '8') file += ch.charCodeAt(0) - 48;
      else {
        if (file < 8) out[`${FILES[file]}${8 - row}`] = ch;
        file++;
      }
    }
  }
  return out;
}

function pieceMoveCompatible(oldPiece: string, newPiece: string): boolean {
  const oldWhite = oldPiece === oldPiece.toUpperCase();
  const newWhite = newPiece === newPiece.toUpperCase();
  if (oldWhite !== newWhite) return false;
  const oldType = oldPiece.toLowerCase();
  const newType = newPiece.toLowerCase();
  if (oldType === newType) return true;
  const promo = ['q', 'r', 'b', 'n'];
  if (oldType === 'p' && promo.includes(newType)) return true;
  if (newType === 'p' && promo.includes(oldType)) return true;
  return false;
}

/** Определяет, какая фигура (или фигуры при рокировке) переместилась между FEN. */
function detectMoveParts(
  oldFen: string,
  newFen: string,
  lastMove: [string, string] | null,
): AnimPart[] {
  const oldMap = fenPieces(oldFen);
  const newMap = fenPieces(newFen);
  const removed = Object.keys(oldMap).filter((sq) => newMap[sq] !== oldMap[sq]);
  const added = Object.keys(newMap).filter((sq) => oldMap[sq] !== newMap[sq]);
  if (!removed.length || !added.length || removed.length > 2 || added.length > 2) return [];

  interface Pair {
    pref: number;
    dist: number;
    r: string;
    a: string;
  }
  const pairs: Pair[] = [];
  for (const r of removed) {
    const oldPiece = oldMap[r];
    for (const a of added) {
      if (r === a) continue;
      const newPiece = newMap[a];
      if (!pieceMoveCompatible(oldPiece, newPiece)) continue;
      const oldType = oldPiece.toLowerCase();
      const newType = newPiece.toLowerCase();
      if (oldType !== newType) {
        const oldWhite = oldPiece === oldPiece.toUpperCase();
        const promoRank = oldWhite ? 8 : 1;
        if (oldType === 'p' && sqRank(a) + 1 !== promoRank) continue;
        if (newType === 'p' && sqRank(r) + 1 !== promoRank) continue;
      }
      const dist = Math.max(Math.abs(sqFile(r) - sqFile(a)), Math.abs(sqRank(r) - sqRank(a)));
      const pref = lastMove && r === lastMove[0] && a === lastMove[1] ? 0 : 1;
      pairs.push({ pref, dist, r, a });
    }
  }
  if (!pairs.length) return [];
  pairs.sort((p, q) => p.pref - q.pref || p.dist - q.dist || (p.r < q.r ? -1 : p.r > q.r ? 1 : 0) || (p.a < q.a ? -1 : p.a > q.a ? 1 : 0));
  const usedFrom = new Set<string>();
  const usedTo = new Set<string>();
  const parts: AnimPart[] = [];
  for (const { r, a } of pairs) {
    if (usedFrom.has(r) || usedTo.has(a)) continue;
    usedFrom.add(r);
    usedTo.add(a);
    parts.push({ from: r, to: a, symbol: newMap[a] });
  }
  return parts;
}

function buildArrowPoints(
  S: BState,
  frm: string,
  to: string,
  s: number,
  shaftHalf: number,
  headHalf: number,
  headLen: number,
  startInset = 0.24,
  tipInset = 0.15,
): Pt[] | null {
  const a = squareCenter(S, frm);
  const b = squareCenter(S, to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < s * 0.5) return null;
  const df = Math.abs(sqFile(to) - sqFile(frm));
  const dr = Math.abs(sqRank(to) - sqRank(frm));
  const isKnight = (df === 1 && dr === 2) || (df === 2 && dr === 1);
  const h = shaftHalf;
  const points: Pt[] = [];
  let capUx = 0;
  let capUy = 0;
  let capNx = 0;
  let capNy = 0;
  let start: Pt;

  if (isKnight) {
    let u1x: number, u1y: number, u2x: number, u2y: number;
    let elbow: Pt;
    if (Math.abs(dx) >= Math.abs(dy)) {
      u1x = dx >= 0 ? 1 : -1;
      u1y = 0;
      u2x = 0;
      u2y = dy >= 0 ? 1 : -1;
      elbow = { x: b.x, y: a.y };
    } else {
      u1x = 0;
      u1y = dy >= 0 ? 1 : -1;
      u2x = dx >= 0 ? 1 : -1;
      u2y = 0;
      elbow = { x: a.x, y: b.y };
    }
    const n1x = -u1y;
    const n1y = u1x;
    const n2x = -u2y;
    const n2y = u2x;
    start = { x: a.x + u1x * s * startInset, y: a.y + u1y * s * startInset };
    const tip: Pt = { x: b.x - u2x * s * tipInset, y: b.y - u2y * s * tipInset };
    const shortLen = Math.hypot(tip.x - elbow.x, tip.y - elbow.y);
    const hl = Math.max(1, Math.min(headLen, shortLen * 0.6));
    const base: Pt = { x: tip.x - u2x * hl, y: tip.y - u2y * hl };
    points.push(
      { x: start.x + n1x * h, y: start.y + n1y * h },
      { x: elbow.x + (n1x + n2x) * h, y: elbow.y + (n1y + n2y) * h },
      { x: base.x + n2x * h, y: base.y + n2y * h },
      { x: base.x + n2x * headHalf, y: base.y + n2y * headHalf },
      tip,
      { x: base.x - n2x * headHalf, y: base.y - n2y * headHalf },
      { x: base.x - n2x * h, y: base.y - n2y * h },
      { x: elbow.x - (n1x + n2x) * h, y: elbow.y - (n1y + n2y) * h },
      { x: start.x - n1x * h, y: start.y - n1y * h },
    );
    capUx = u1x;
    capUy = u1y;
    capNx = n1x;
    capNy = n1y;
  } else {
    const ux = dx / length;
    const uy = dy / length;
    const nx = -uy;
    const ny = ux;
    start = { x: a.x + ux * s * startInset, y: a.y + uy * s * startInset };
    const tip: Pt = { x: b.x - ux * s * tipInset, y: b.y - uy * s * tipInset };
    const seg = Math.hypot(tip.x - start.x, tip.y - start.y);
    if (seg < s * 0.15) return null;
    const hl = Math.max(1, Math.min(headLen, seg * 0.55));
    const base: Pt = { x: tip.x - ux * hl, y: tip.y - uy * hl };
    points.push(
      { x: start.x + nx * h, y: start.y + ny * h },
      { x: base.x + nx * h, y: base.y + ny * h },
      { x: base.x + nx * headHalf, y: base.y + ny * headHalf },
      tip,
      { x: base.x - nx * headHalf, y: base.y - ny * headHalf },
      { x: base.x - nx * h, y: base.y - ny * h },
      { x: start.x - nx * h, y: start.y - ny * h },
    );
    capUx = ux;
    capUy = uy;
    capNx = nx;
    capNy = ny;
  }

  // Закруглённый хвост стрелки в составе того же контура.
  const steps = 8;
  for (let i = 1; i < steps; i++) {
    const t = (Math.PI * i) / steps;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    points.push({
      x: start.x - capNx * h * c - capUx * h * sn,
      y: start.y - capNy * h * c - capUy * h * sn,
    });
  }
  return points;
}

function makePath(points: Pt[]): Path2D {
  const path = new Path2D();
  if (!points.length) return path;
  path.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) path.lineTo(points[i].x, points[i].y);
  path.closePath();
  return path;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

interface Controller {
  handle: BoardHandle;
  destroy: () => void;
}

function createController(
  canvas: HTMLCanvasElement,
  wrap: HTMLDivElement,
  rotor: HTMLDivElement,
  spinCanvas: HTMLCanvasElement,
  animLayer: HTMLDivElement,
  dragLayer: HTMLDivElement,
  callbacksRef: RefObject<{
    onMoveRequested: (move: { from: string; to: string; promotion?: string }) => void;
    onAnimationFinished: () => void;
  }>,
  setPromo: (p: { left: number; top: number; moves: Move[] } | null) => void,
  setPositionStatusView: (view: PositionStatusView | null) => void,
  initialTheme: string,
  initialPieceStyle: string,
): Controller {
  const S: BState = {
    fen: START_FEN,
    board: new Chess(),
    orientation: 'w',
    interactive: false,
    lastMove: null,
    arrows: [],
    selected: null,
    targets: new Map(),
    moveBadge: null,
    themeId: get_board_theme(initialTheme).id,
    pieceStyle: initialPieceStyle,
    anim: emptyAnim(),
    userHighlights: new Set(),
    userArrows: [],
    rmbStart: null,
    rmbDragActive: false,
    rmbDragStart: { x: 0, y: 0 },
    rmbHover: null,
    pressed: null,
    dragActive: false,
    dragStart: { x: 0, y: 0 },
    dragPos: { x: 0, y: 0 },
    dragOffset: { x: 0, y: 0 },
    overlayTitle: '',
    overlaySubtitle: '',
    hover: null,
    size: 0,
  };

  let drawRaf = 0;
  let destroyed = false;
  let fadingArrows: FadingArrow[] = [];
  let arrowFadeRaf = 0;
  let spinOverlayDirty = false;
  let spinState: {
    active: boolean;
    from: Color;
    to: Color;
    start: number;
    duration: number;
    angle: number;
    progress: number;
    raf: number;
    wasInteractive: boolean;
    onDone?: () => void;
  } | null = null;

  // Кэш статических слоёв доски (клетки/текстура и координаты) и спрайтов теней.
  let staticLayer: HTMLCanvasElement | null = null;
  let staticLayerKey = '';
  let coordLayer: HTMLCanvasElement | null = null;
  let coordLayerKey = '';
  const shadowSprites = new Map<string, HTMLCanvasElement>();

  // DOM-слой для анимируемых фигур: позиционируется только через GPU-transform.
  const animNodes: HTMLCanvasElement[] = [];
  let animOverlayActive = false;

  const requestDraw = () => {
    if (destroyed || drawRaf) return;
    drawRaf = requestAnimationFrame(() => {
      drawRaf = 0;
      draw();
    });
  };

  // ---- Анимация ----------------------------------------------------------
  const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

  // Плавное растворение стрелок перед удалением из отрисовки.
  const arrowFadeTick = () => {
    arrowFadeRaf = 0;
    const now = performance.now();
    fadingArrows = fadingArrows.filter((a) => now - a.start < ARROW_FADE_MS);
    requestDraw();
    if (fadingArrows.length && !destroyed) {
      arrowFadeRaf = requestAnimationFrame(arrowFadeTick);
    }
  };

  const ensureArrowFadeRaf = () => {
    if (!arrowFadeRaf && fadingArrows.length && !destroyed) {
      arrowFadeRaf = requestAnimationFrame(arrowFadeTick);
    }
  };

  const pushFadingArrow = (item: Omit<FadingArrow, 'start'>) => {
    const now = performance.now();
    fadingArrows = fadingArrows.filter((a) => {
      const stale = now - a.start >= ARROW_FADE_MS;
      if (stale) return false;
      return !(a.kind === item.kind && a.from === item.from && a.to === item.to);
    });
    fadingArrows.push({ ...item, start: now });
    ensureArrowFadeRaf();
  };

  const fadeHintArrows = (arrows: Arrow[]) => {
    for (const a of arrows) {
      pushFadingArrow({ kind: 'hint', from: a.from, to: a.to, arrowKind: a.kind });
    }
  };

  const fadeUserArrows = (arrows: [string, string][]) => {
    for (const [from, to] of arrows) {
      pushFadingArrow({ kind: 'user', from, to, arrowKind: 'user' });
    }
  };

  const stopAnimRaf = () => {
    if (S.anim.raf) cancelAnimationFrame(S.anim.raf);
    S.anim.raf = 0;
  };

  const clearAnimOverlay = () => {
    for (const node of animNodes) node.remove();
    animNodes.length = 0;
    animOverlayActive = false;
  };

  const updateAnimOverlay = () => {
    if (!animOverlayActive) return;
    const side = S.size;
    const s = side / 8;
    const size = Math.max(8, Math.round(s * 1.04));
    const parts = S.anim.parts;
    const elapsed = performance.now() - S.anim.startTime;
    for (let i = 0; i < parts.length && i < animNodes.length; i++) {
      const part = parts[i];
      const partDuration = S.anim.partDurations[i] ?? S.anim.duration;
      const raw = partDuration <= 0 ? 1 : Math.max(0, Math.min(1, elapsed / partDuration));
      const t = S.anim.partCastle[i] ? easeCastle(raw) : easeOutCubic(raw);
      const start = squareCenter(S, part.from);
      const end = squareCenter(S, part.to);
      const cx = start.x + (end.x - start.x) * t;
      const cy = start.y + (end.y - start.y) * t;
      animNodes[i].style.transform = `translate3d(${cx - size / 2}px, ${cy - size / 2}px, 0)`;
    }
  };

  const syncAnimOverlay = () => {
    clearAnimOverlay();
    const parts = S.anim.parts;
    if (!parts.length || S.anim.setupSlides.length || S.anim.setupFades.length || S.size <= 2) return;
    const s = S.size / 8;
    const dpr = window.devicePixelRatio || 1;
    const size = Math.max(8, Math.round(s * 1.04));
    const created: HTMLCanvasElement[] = [];
    let ok = true;
    for (const part of parts) {
      const piece = getPieceCanvas(part.symbol, size, dpr, S.pieceStyle, requestDraw);
      if (!piece) {
        ok = false;
        break;
      }
      const node = document.createElement('canvas');
      node.className = 'board-anim-piece';
      node.width = piece.width;
      node.height = piece.height;
      node.style.width = `${size}px`;
      node.style.height = `${size}px`;
      const nctx = node.getContext('2d');
      if (!nctx) {
        ok = false;
        break;
      }
      nctx.imageSmoothingEnabled = true;
      nctx.imageSmoothingQuality = 'high';
      nctx.drawImage(piece, 0, 0);
      animLayer.appendChild(node);
      created.push(node);
    }
    if (!ok) {
      for (const node of created) node.remove();
      return;
    }
    for (const node of created) animNodes.push(node);
    animOverlayActive = true;
    updateAnimOverlay();
  };

  const animTick = () => {
    const anim = S.anim;
    const elapsed = performance.now() - anim.startTime;
    const t = anim.duration <= 0 ? 1 : Math.min(1, elapsed / anim.duration);
    const ft = anim.fadeDuration <= 0 ? 1 : Math.min(1, elapsed / anim.fadeDuration);
    anim.progress = easeOutCubic(t);
    anim.fadeProgress = easeOutCubic(ft);
    // Анимируемые фигуры двигаются на GPU через transform, канвас не перерисовываем.
    if (animOverlayActive) updateAnimOverlay();
    else draw();
    if (t < 1) {
      anim.raf = requestAnimationFrame(animTick);
    } else {
      anim.raf = 0;
      onAnimationFinished();
    }
  };

  const launchAnim = () => {
    stopAnimRaf();
    S.anim.startTime = performance.now();
    S.anim.progress = 0;
    syncAnimOverlay();
    // Один раз рисуем канвас без движущейся фигуры (конечная клетка скрыта).
    draw();
    S.anim.raf = requestAnimationFrame(animTick);
  };

  const onAnimationFinished = () => {
    const anim = S.anim;
    if (anim.queue.length) {
      const next = anim.queue.shift()!;
      anim.parts = next.parts;
      anim.hidden = new Set(next.hidden);
      anim.partDurations = [];
      anim.partCastle = [];
      launchAnim();
      return;
    }
    const duration = anim.duration;
    const fadeDuration = anim.fadeDuration;
    S.anim = emptyAnim();
    S.anim.duration = duration;
    S.anim.fadeDuration = fadeDuration;
    // Полностью удаляем временные DOM-узлы анимации (включая взятые фигуры).
    clearAnimOverlay();
    draw();
    callbacksRef.current?.onAnimationFinished();
  };

  const startAnimation = (
    parts: AnimPart[],
    hidden?: Set<string>,
    queue?: AnimStage[],
    durationMs = ANIMATION_MS,
    partDurations?: number[],
    partCastle?: boolean[],
  ) => {
    stopAnimRaf();
    S.anim = {
      parts: parts.map((p) => ({ ...p })),
      setupSlides: [],
      setupFades: [],
      hidden: new Set(hidden || []),
      queue: (queue || []).map((s) => ({ parts: s.parts.map((p) => ({ ...p })), hidden: new Set(s.hidden) })),
      duration: Math.max(1, Math.round(durationMs)),
      fadeDuration: 0,
      startTime: 0,
      progress: 0,
      fadeProgress: 1,
      raf: 0,
      lockInput: false,
      partDurations: partDurations ? [...partDurations] : [],
      partCastle: partCastle ? [...partCastle] : [],
    };
    launchAnim();
  };

  const startSetupAnimation = (
    slides: SetupSlide[],
    fades: SetupFade[],
    durationMs = SETUP_SLIDE_MS,
    fadeMs = SETUP_FADE_MS,
  ) => {
    stopAnimRaf();
    S.anim = {
      parts: [],
      setupSlides: slides.map((p) => ({ ...p })),
      setupFades: fades.map((p) => ({ ...p })),
      hidden: new Set(fades.map((p) => p.square)),
      queue: [],
      duration: Math.max(1, Math.round(durationMs)),
      fadeDuration: Math.max(1, Math.round(fadeMs)),
      startTime: 0,
      progress: 0,
      fadeProgress: 0,
      raf: 0,
      lockInput: true,
      partDurations: [],
      partCastle: [],
    };
    launchAnim();
  };

  const stopAnimation = () => {
    const changed =
      S.anim.parts.length > 0 ||
      S.anim.setupSlides.length > 0 ||
      S.anim.setupFades.length > 0 ||
      S.anim.hidden.size > 0 ||
      S.anim.queue.length > 0 ||
      S.anim.progress !== 1 ||
      S.anim.lockInput;
    stopAnimRaf();
    clearAnimOverlay();
    S.anim = emptyAnim();
    if (changed) requestDraw();
  };

  const inputLocked = () => S.anim.lockInput || !!spinState?.active;

  // ---- Тактильное перетаскивание (DOM-слой поверх canvas) ----------------
  // Фигура в руке рендерится отдельным canvas-узлом и двигается только через
  // GPU-transform (translate3d/rotate/scale), без перерисовки доски и React.
  let drag: DragVisual | null = null;
  let dragRaf = 0;
  let pendingDrop: { from: string; to: string } | null = null;

  const applyDragTransform = () => {
    const d = drag;
    if (!d) return;
    const x = Math.round(d.x - d.size / 2);
    const y = Math.round(d.y - d.size / 2);
    d.node.style.transform =
      `translate3d(${x}px, ${y}px, 0) ` +
      `rotate(${d.tilt.toFixed(2)}deg) scale(${d.scale.toFixed(3)})`;
    const lift = clampNumber(d.lift, 0, 1);
    d.node.style.filter =
      lift < 0.01
        ? 'none'
        : `drop-shadow(0 ${(12 * lift).toFixed(2)}px ${(16 * lift).toFixed(2)}px rgba(0, 0, 0, ${(0.45 * lift).toFixed(3)}))`;
  };

  const finishDragVisual = () => {
    if (dragRaf) {
      cancelAnimationFrame(dragRaf);
      dragRaf = 0;
    }
    if (drag) {
      drag.node.remove();
      drag = null;
    }
  };

  const dragTick = (now: number) => {
    dragRaf = 0;
    const d = drag;
    if (!d || destroyed) return;
    const dt = Math.min(0.034, Math.max(0.001, (now - d.lastFrame) / 1000));
    d.lastFrame = now;

    if (d.phase === 'hand') {
      // Горизонтальная скорость затухает, если курсор остановился.
      d.velX *= Math.exp(-dt / 0.085);
      if (Math.abs(d.velX) < 0.0005) d.velX = 0;
      const targetTilt = clampNumber(d.velX * 10, -DRAG_MAX_TILT, DRAG_MAX_TILT);
      // Пружина с демпфированием: наклон следит за скоростью и мягко
      // возвращается к 0 с лёгким инерционным покачиванием.
      const accel = (targetTilt - d.tilt) * 240 - d.tiltVel * 16;
      d.tiltVel += accel * dt;
      d.tilt += d.tiltVel * dt;
      if (d.tilt > DRAG_MAX_TILT) {
        d.tilt = DRAG_MAX_TILT;
        if (d.tiltVel > 0) d.tiltVel = 0;
      } else if (d.tilt < -DRAG_MAX_TILT) {
        d.tilt = -DRAG_MAX_TILT;
        if (d.tiltVel < 0) d.tiltVel = 0;
      }
      // Плавный подъём: scale 1 -> 1.1 и объёмная тень.
      const liftK = 1 - Math.exp(-dt / 0.045);
      d.scale += (DRAG_LIFT_SCALE - d.scale) * liftK;
      d.lift += (1 - d.lift) * liftK;
      applyDragTransform();
      dragRaf = requestAnimationFrame(dragTick);
      return;
    }

    // Опускание на целевую клетку или возврат на исходную.
    const t = d.animDuration <= 0 ? 1 : Math.min(1, (now - d.animStart) / d.animDuration);
    const e = easeOutCubic(t);
    d.x = d.fromX + (d.toX - d.fromX) * e;
    d.y = d.fromY + (d.toY - d.fromY) * e;
    d.scale = d.fromScale + (1 - d.fromScale) * e;
    d.tilt = d.fromTilt * (1 - e);
    d.lift = d.fromLift * (1 - e);
    applyDragTransform();
    if (t < 1) {
      dragRaf = requestAnimationFrame(dragTick);
      return;
    }
    const wasDrop = d.phase === 'drop';
    finishDragVisual();
    pendingDrop = null;
    draw();
    // При рокировке ладья ещё скользит (DOM или canvas) — финальный колбэк вызовет анимация.
    if (wasDrop && S.anim.parts.length === 0) callbacksRef.current?.onAnimationFinished();
  };

  const ensureDragRaf = () => {
    if (dragRaf || destroyed) return;
    dragRaf = requestAnimationFrame(dragTick);
  };

  const startDragVisual = (sq: string) => {
    finishDragVisual();
    const piece = fenPieces(S.fen)[sq];
    if (!piece || S.size <= 2) return;
    // Размеры совпадают с preloadPieces, чтобы спрайт был готов сразу.
    const cellSize = Math.max(8, Math.round(S.size / 8));
    const size = Math.max(8, Math.round(cellSize * 0.94));
    const renderSize = Math.max(8, Math.round(cellSize * 1.04));
    const dpr = window.devicePixelRatio || 1;
    const pieceCanvas = getPieceCanvas(piece, renderSize, dpr, S.pieceStyle);
    if (!pieceCanvas) return;
    const node = document.createElement('canvas');
    node.className = 'board-drag-piece';
    node.width = pieceCanvas.width;
    node.height = pieceCanvas.height;
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    node.style.zIndex = '1000';
    const nctx = node.getContext('2d');
    if (!nctx) return;
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = 'high';
    nctx.drawImage(pieceCanvas, 0, 0);
    dragLayer.appendChild(node);
    const center = squareCenter(S, sq);
    const now = performance.now();
    drag = {
      node,
      symbol: piece,
      source: sq,
      size,
      x: center.x,
      y: center.y,
      scale: 1,
      tilt: 0,
      tiltVel: 0,
      lift: 0,
      velX: 0,
      lastX: S.dragPos.x,
      lastT: now,
      lastFrame: now,
      phase: 'hand',
      hideSquare: sq,
      ghost: true,
      fromX: center.x,
      fromY: center.y,
      fromScale: 1,
      fromTilt: 0,
      fromLift: 0,
      toX: center.x,
      toY: center.y,
      animStart: now,
      animDuration: 0,
    };
    applyDragTransform();
    ensureDragRaf();
  };

  const beginDragSettle = (square: string, isDrop: boolean, duration: number) => {
    const d = drag;
    if (!d) return;
    const target = squareCenter(S, square);
    d.phase = isDrop ? 'drop' : 'return';
    d.ghost = false;
    d.hideSquare = square;
    d.fromX = d.x;
    d.fromY = d.y;
    d.fromScale = d.scale;
    d.fromTilt = d.tilt;
    d.fromLift = d.lift;
    d.toX = target.x;
    d.toY = target.y;
    d.animStart = performance.now();
    d.animDuration = duration;
    applyDragTransform();
    ensureDragRaf();
    requestDraw();
  };

  // ---- Выделение ---------------------------------------------------------
  const clearSelection = () => {
    S.selected = null;
    S.targets = new Map();
    S.pressed = null;
    S.dragActive = false;
    if (drag && drag.phase === 'hand') {
      // Выделение сброшено извне, пока фигура в руке — мягко возвращаем её.
      beginDragSettle(drag.source, false, DRAG_RETURN_MS);
    }
  };

  const selectSquare = (sq: string) => {
    S.selected = sq;
    S.targets = new Map();
    S.pressed = null;
    S.dragActive = false;
    try {
      const moves = S.board.moves({ square: sq as never, verbose: true }) as Move[];
      for (const move of moves) {
        const list = S.targets.get(move.to) || [];
        list.push(move);
        S.targets.set(move.to, list);
      }
    } catch {
      /* ignore */
    }
  };

  const ownPieceAt = (sq: string | null): boolean => {
    if (!sq) return false;
    const piece = fenPieces(S.fen)[sq];
    if (!piece) return false;
    // В локальном режиме активная сторона определяется только chess.turn():
    // белые ходят, когда turn() === 'w', чёрные — когда turn() === 'b'.
    const pieceColor: Color = piece === piece.toUpperCase() ? 'w' : 'b';
    return pieceColor === S.board.turn();
  };

  // Проверка открытого окна превращения пешки (замыкание компонента).
  let promoChecker: () => boolean = () => false;
  const setPromoChecker = (fn: () => boolean) => {
    promoChecker = fn;
  };

  const updateCursor = (sq: string | null) => {
    let cursor = 'default';
    if (S.interactive && !S.overlayTitle && !promoChecker() && !inputLocked()) {
      if (S.selected !== null && sq !== null && S.targets.has(sq)) cursor = 'pointer';
      else if (ownPieceAt(sq) || (sq !== null && sq === S.selected)) cursor = 'grab';
    }
    if (S.dragActive || (drag && drag.phase === 'hand')) cursor = 'grabbing';
    canvas.style.cursor = cursor;
  };

  const clearUserMarks = () => {
    if (S.userHighlights.size || S.userArrows.length || S.rmbStart !== null) {
      if (S.userArrows.length) fadeUserArrows(S.userArrows);
      S.userHighlights.clear();
      S.userArrows = [];
      S.rmbStart = null;
      S.rmbDragActive = false;
      S.rmbHover = null;
      requestDraw();
    }
  };

  const toggleUserHighlight = (sq: string) => {
    if (S.userHighlights.has(sq)) S.userHighlights.delete(sq);
    else S.userHighlights.add(sq);
    requestDraw();
  };

  const toggleUserArrow = (from: string, to: string) => {
    if (from === to) return;
    const index = S.userArrows.findIndex(([f, t]) => f === from && t === to);
    if (index >= 0) {
      S.userArrows.splice(index, 1);
      pushFadingArrow({ kind: 'user', from, to, arrowKind: 'user' });
    } else {
      S.userArrows.push([from, to]);
      fadingArrows = fadingArrows.filter((a) => !(a.kind === 'user' && a.from === from && a.to === to));
    }
    requestDraw();
  };

  const executeMoves = (moves: Move[]) => {
    if (!moves.length) return;
    clearSelection();
    draw();
    if (moves.length === 1) {
      callbacksRef.current?.onMoveRequested({
        from: moves[0].from,
        to: moves[0].to,
        ...(moves[0].promotion ? { promotion: moves[0].promotion } : {}),
      });
      return;
    }
    // Превращение пешки: всплывающее окно выбора фигуры.
    const target = moves[0].to;
    const center = squareCenter(S, target);
    const popupW = 332;
    const popupH = 132;
    let left = Math.max(4, Math.min(S.size - popupW - 4, center.x - popupW / 2));
    let top = center.y + 16;
    if (top + popupH > S.size - 4) top = center.y - popupH - 16;
    top = Math.max(4, top);
    if (S.size < popupW + 8) left = Math.max(4, (S.size - popupW) / 2);
    setPromo({ left, top, moves });
  };

  // ---- Указатель ---------------------------------------------------------
  const localPos = (e: PointerEvent | MouseEvent): Pt => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent) => {
    if (promoChecker() || inputLocked()) return;
    const pos = localPos(e);
    if (e.button === 2) {
      clearSelection();
      if (S.overlayTitle) {
        draw();
        return;
      }
      const sq = squareAt(S, pos.x, pos.y);
      S.rmbStart = sq;
      S.rmbDragActive = false;
      S.rmbDragStart = pos;
      S.rmbHover = sq;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      draw();
      return;
    }
    if (e.button !== 0) return;
    if (S.userHighlights.size || S.userArrows.length || S.rmbStart !== null) {
      if (S.userArrows.length) fadeUserArrows(S.userArrows);
      S.userHighlights.clear();
      S.userArrows = [];
      S.rmbStart = null;
      S.rmbDragActive = false;
      S.rmbHover = null;
      requestDraw();
    }
    if (!S.interactive || S.overlayTitle) return;
    const sq = squareAt(S, pos.x, pos.y);
    if (sq === null) {
      clearSelection();
      draw();
      return;
    }
    if (S.selected !== null && sq !== S.selected && S.targets.has(sq)) {
      executeMoves(S.targets.get(sq)!);
      return;
    }
    // Клик по своей ладье при выбранном короле — рокировка, если она доступна.
    if (S.selected !== null && ownPieceAt(sq)) {
      for (const moves of S.targets.values()) {
        const castleMove = moves.find(
          (move) => isCastlingMove(move) && castlingRookSquare(move) === sq,
        );
        if (castleMove) {
          executeMoves([castleMove]);
          return;
        }
      }
    }
    if (ownPieceAt(sq)) {
      selectSquare(sq);
      S.pressed = sq;
      S.dragStart = pos;
      S.dragPos = pos;
      const c = squareCenter(S, sq);
      S.dragOffset = { x: c.x - pos.x, y: c.y - pos.y };
      S.dragActive = false;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      startDragVisual(sq);
      updateCursor(sq);
      draw();
      return;
    }
    if (sq === S.selected) {
      S.pressed = sq;
      S.dragStart = pos;
      S.dragPos = pos;
      const c = squareCenter(S, sq);
      S.dragOffset = { x: c.x - pos.x, y: c.y - pos.y };
      S.dragActive = false;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      startDragVisual(sq);
      return;
    }
    clearSelection();
    updateCursor(sq);
    draw();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (inputLocked()) return;
    const pos = localPos(e);
    if (S.rmbStart !== null && (e.buttons & 2) !== 0) {
      if (!S.rmbDragActive) {
        if (Math.hypot(pos.x - S.rmbDragStart.x, pos.y - S.rmbDragStart.y) >= 10) {
          S.rmbDragActive = true;
        }
      }
      if (S.rmbDragActive) {
        const sq = squareAt(S, pos.x, pos.y);
        if (sq !== S.rmbHover) S.rmbHover = sq;
        requestDraw();
      }
      return;
    }
    if (S.pressed !== null && (e.buttons & 1) !== 0) {
      if (!S.dragActive) {
        if (Math.hypot(pos.x - S.dragStart.x, pos.y - S.dragStart.y) >= 10) {
          S.dragActive = true;
          canvas.style.cursor = 'grabbing';
        }
      }
      S.dragPos = pos;
      // Спрайт мог догрузиться уже после захвата — пробуем создать DOM-узел ещё раз.
      if (!drag && S.pressed !== null) startDragVisual(S.pressed);
      if (drag && drag.phase === 'hand') {
        // Скорость по горизонтали для инерционного наклона фигуры.
        const now = performance.now();
        const dt = now - drag.lastT;
        const dx = pos.x - drag.lastX;
        if (dt > 0) {
          const instVel = clampNumber(dx / Math.max(dt, 4), -20, 20);
          drag.velX = drag.velX * 0.6 + instVel * 0.4;
          drag.lastX = pos.x;
          drag.lastT = now;
        }
        // Позиция обновляется напрямую в DOM — канвас не перерисовывается.
        drag.x = pos.x + S.dragOffset.x;
        drag.y = pos.y + S.dragOffset.y;
        applyDragTransform();
        ensureDragRaf();
      } else if (S.dragActive) {
        // Запасной вариант, если DOM-узел фигуры ещё не успел создаться.
        requestDraw();
      }
      return;
    }
    if (!S.dragActive && S.rmbStart === null) {
      const sq = squareAt(S, pos.x, pos.y);
      if (sq !== S.hover) {
        S.hover = sq;
        updateCursor(sq);
      }
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (e.button === 2) {
      const start = S.rmbStart;
      if (start === null) return;
      const wasDrag = S.rmbDragActive;
      S.rmbStart = null;
      S.rmbDragActive = false;
      S.rmbHover = null;
      const pos = localPos(e);
      const target = squareAt(S, pos.x, pos.y);
      if (target !== null && target !== start) {
        toggleUserArrow(start, target);
      } else if (target === start && !wasDrag) {
        toggleUserHighlight(start);
      } else {
        requestDraw();
      }
      return;
    }
    if (e.button !== 0) return;
    if (inputLocked() || S.pressed === null) return;
    const pressed = S.pressed;
    const wasDrag = S.dragActive;
    S.pressed = null;
    S.dragActive = false;
    const pos = localPos(e);
    if (wasDrag) {
      const target = squareAt(S, pos.x, pos.y);
      if (target !== null && target !== pressed && S.targets.has(target)) {
        const moves = S.targets.get(target)!;
        if (moves.length === 1) {
          // Легальный ход: фигура плавно опускается на целевую клетку.
          if (drag) {
            pendingDrop = { from: pressed, to: target };
            beginDragSettle(target, true, DRAG_DROP_MS);
          }
          updateCursor(target);
          executeMoves(moves);
          return;
        }
        // Превращение пешки: фигура мягко возвращается, открывается окно выбора.
        if (drag) beginDragSettle(pressed, false, DRAG_RETURN_MS);
        updateCursor(null);
        executeMoves(moves);
        return;
      }
      // Нелегальный ход или отмена: фигура плавно возвращается на исходную клетку.
      if (drag) beginDragSettle(pressed, false, DRAG_RETURN_MS);
      if (target !== pressed) clearSelection();
      draw();
    } else {
      // Клик без перетаскивания: фигура плавно опускается на исходную клетку.
      if (drag) beginDragSettle(pressed, false, DRAG_CLICK_SETTLE_MS);
      requestDraw();
    }
    updateCursor(squareAt(S, pos.x, pos.y));
  };

  const onPointerCancel = () => {
    if (S.rmbStart !== null) {
      S.rmbStart = null;
      S.rmbDragActive = false;
      S.rmbHover = null;
      requestDraw();
    }
    if (S.pressed !== null) {
      const pressed = S.pressed;
      S.pressed = null;
      S.dragActive = false;
      if (drag) beginDragSettle(pressed, false, DRAG_RETURN_MS);
      else draw();
      updateCursor(null);
    }
  };

  const onPointerLeave = () => {
    S.hover = null;
    if (!S.dragActive && !(drag && drag.phase === 'hand')) canvas.style.cursor = 'default';
  };

  const onContextMenu = (e: Event) => e.preventDefault();

  // ---- Отрисовка ---------------------------------------------------------
  let drawFn: () => void;

  const buildStaticLayer = (
    side: number,
    px: number,
  ): { layer: HTMLCanvasElement; cacheable: boolean } | null => {
    const layer = document.createElement('canvas');
    layer.width = px;
    layer.height = px;
    const lctx = layer.getContext('2d');
    if (!lctx) return null;
    const scale = px / side;
    lctx.setTransform(scale, 0, 0, scale, 0, 0);
    lctx.imageSmoothingEnabled = true;
    lctx.imageSmoothingQuality = 'high';

    const theme = get_board_theme(S.themeId);
    let drewTexture = false;
    let cacheable = true;
    if (theme.image) {
      const img = ensureImage(boardTextureUrl(theme.image), requestDraw);
      if (img) {
        lctx.save();
        lctx.imageSmoothingEnabled = true;
        lctx.imageSmoothingQuality = 'high';
        lctx.drawImage(img, 0, 0, img.naturalWidth || img.width, img.naturalHeight || img.height, 0, 0, side, side);
        lctx.restore();
        drewTexture = true;
      } else {
        // Текстура ещё грузится — не кэшируем слой, перерисуем после загрузки.
        cacheable = false;
      }
    }
    if (!drewTexture) {
      const s = side / 8;
      for (let file = 0; file < 8; file++) {
        for (let rank = 0; rank < 8; rank++) {
          const sq = `${FILES[file]}${rank + 1}`;
          // Базовый слой всегда строится в белой ориентации; для чёрной он
          // поворачивается на 180° при отрисовке — так текстура не «прыгает»
          // после плавного автоповорота доски.
          const rect = squareRectFor(side, 'w', sq);
          const light = isLightSquare(sq);
          lctx.fillStyle = light ? theme.light : theme.dark;
          lctx.fillRect(rect.x, rect.y, rect.w + 0.5, rect.h + 0.5);
          if (theme.wood && s >= 8) {
            lctx.save();
            lctx.beginPath();
            lctx.rect(rect.x, rect.y, rect.w, rect.h);
            lctx.clip();
            if (light) {
              const sheen = lctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
              sheen.addColorStop(0, 'rgba(255,246,230,0.118)');
              sheen.addColorStop(1, 'rgba(120,78,36,0.071)');
              lctx.fillStyle = sheen;
              lctx.fillRect(rect.x, rect.y, rect.w, rect.h);
            }
            let seed = (sqFile(sq) + 1) * 7919 + sqRank(sq) * 31 + (light ? 11 : 29);
            const rnd = () => {
              seed = (seed * 1664525 + 1013904223) >>> 0;
              return seed / 4294967296;
            };
            const strokes = light
              ? ['rgba(150,102,54,0.133)', 'rgba(255,244,224,0.188)', 'rgba(172,124,74,0.094)']
              : ['rgba(62,34,12,0.18)', 'rgba(206,156,98,0.11)', 'rgba(92,54,24,0.125)'];
            const width = Math.max(0.8, rect.h / 62);
            for (let i = 0; i < 6; i++) {
              const baseY = rect.y + (rect.h * (i + 0.5)) / 6 + (rnd() * 2 - 1) * 0.028 * rect.h;
              const amp = rect.h * (0.018 + rnd() * 0.022);
              const phase = rnd();
              lctx.strokeStyle = strokes[i % 3];
              lctx.lineWidth = width * (i % 2 ? 1 : 0.7);
              lctx.beginPath();
              lctx.moveTo(rect.x - 1, baseY);
              const steps = 4;
              for (let st = 1; st <= steps; st++) {
                const xMid = rect.x + (rect.w * (st - 0.5)) / steps;
                const xEnd = rect.x + (rect.w * st) / steps;
                const ctrlY = baseY + Math.sin((phase + st * 0.55) * Math.PI * 2) * amp;
                const endY = baseY + Math.sin((phase + (st - 0.45) * 0.55) * Math.PI * 2) * amp * 0.55;
                lctx.quadraticCurveTo(xMid, ctrlY, xEnd, endY);
              }
              lctx.stroke();
            }
            lctx.restore();
          }
        }
      }
    }
    return { layer, cacheable };
  };

  const buildCoordLayer = (side: number, px: number, lightBase: number, darkBase: number): HTMLCanvasElement | null => {
    const layer = document.createElement('canvas');
    layer.width = px;
    layer.height = px;
    const lctx = layer.getContext('2d');
    if (!lctx) return null;
    const scale = px / side;
    lctx.setTransform(scale, 0, 0, scale, 0, 0);
    const s = side / 8;
    const coordSize = Math.max(9, Math.round(s * 0.155));
    lctx.font = `700 ${coordSize}px "Segoe UI", sans-serif`;
    const margin = Math.max(4, s * 0.075);
    for (let file = 0; file < 8; file++) {
      for (let rank = 0; rank < 8; rank++) {
        const sq = `${FILES[file]}${rank + 1}`;
        const r = squareRect(S, sq);
        const lum = isLightSquare(sq) ? lightBase : darkBase;
        lctx.fillStyle = lum > 0.42 ? 'rgba(58,78,69,0.8039)' : 'rgba(238,244,240,0.8039)';
        const onBottomRow =
          (S.orientation === 'w' && rank === 0) || (S.orientation === 'b' && rank === 7);
        if (onBottomRow) {
          lctx.textAlign = 'right';
          lctx.textBaseline = 'bottom';
          lctx.fillText(FILES[file], r.x + r.w - margin, r.y + r.h - margin * 0.5);
        }
        const squareCol = S.orientation === 'w' ? file : 7 - file;
        if (squareCol === 0) {
          lctx.textAlign = 'left';
          lctx.textBaseline = 'top';
          lctx.fillText(String(rank + 1), r.x + margin, r.y + margin * 0.4);
        }
      }
    }
    return layer;
  };

  const getShadowSprite = (radius: number, lifted: boolean, dpr: number): HTMLCanvasElement | null => {
    const key = `${lifted ? 1 : 0}|${Math.round(radius * 10)}|${dpr}`;
    const cached = shadowSprites.get(key);
    if (cached) return cached;
    const sidePx = Math.max(8, Math.ceil(radius * 2 * dpr));
    const sprite = document.createElement('canvas');
    sprite.width = sidePx;
    sprite.height = sidePx;
    const sctx = sprite.getContext('2d');
    if (!sctx) return null;
    const c = sidePx / 2;
    const rPx = sidePx / 2;
    const shadow = sctx.createRadialGradient(c, c, 0, c, c, rPx);
    const a0 = (lifted ? 92 : 50) / 255;
    const a6 = (lifted ? 34 : 18) / 255;
    shadow.addColorStop(0, `rgba(0,0,0,${a0.toFixed(4)})`);
    shadow.addColorStop(0.6, `rgba(0,0,0,${a6.toFixed(4)})`);
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = shadow;
    sctx.beginPath();
    sctx.ellipse(c, c, rPx, rPx * 0.55, 0, 0, Math.PI * 2);
    sctx.fill();
    if (shadowSprites.size > 64) shadowSprites.clear();
    shadowSprites.set(key, sprite);
    return sprite;
  };

  const drawPiece = (
    ctx: CanvasRenderingContext2D,
    symbol: string,
    center: Pt,
    s: number,
    dpr: number,
    opacity = 1,
    lifted = false,
    withShadow = true,
  ) => {
    // Мягкая тень под фигурой (готовый спрайт; отключается во время движения).
    if (withShadow) {
      const shadowCenter = { x: center.x, y: center.y + s * (lifted ? 0.34 : 0.3) };
      const shadowRadius = s * (lifted ? 0.36 : 0.3);
      const sprite = getShadowSprite(shadowRadius, lifted, dpr);
      if (sprite) {
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.drawImage(
          sprite,
          shadowCenter.x - shadowRadius,
          shadowCenter.y - shadowRadius,
          shadowRadius * 2,
          shadowRadius * 2,
        );
        ctx.restore();
      }
    }

    const size = Math.max(8, Math.round(s * (lifted ? 1.04 : 0.94)));
    const piece = getPieceCanvas(symbol, size, dpr, S.pieceStyle, requestDraw);
    if (!piece) return;
    const left = Math.round(center.x - size / 2);
    const top = Math.round(center.y - size / 2);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(piece, 0, 0, piece.width, piece.height, left, top, size, size);
    ctx.restore();
  };

  const drawArrow = (
    ctx: CanvasRenderingContext2D,
    from: string,
    to: string,
    kind: string,
    s: number,
    opacity = 1,
  ) => {
    const best = kind === 'best';
    const color = best ? ARROW_BEST : ARROW_SECOND;
    const points = buildArrowPoints(
      S,
      from,
      to,
      s,
      s * (best ? 0.078 : 0.062),
      s * (best ? 0.235 : 0.195),
      s * (best ? 0.36 : 0.32),
      0.26,
      0.15,
    );
    if (!points) return;
    const path = makePath(points);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
    ctx.strokeStyle = `rgba(6,14,12,${(90 / 255).toFixed(4)})`;
    ctx.lineWidth = s * 0.042;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
    ctx.fillStyle = rgba(color, best ? 220 : 155);
    ctx.fill(path);
    ctx.restore();
  };

  const drawUserArrow = (
    ctx: CanvasRenderingContext2D,
    from: string,
    to: string,
    s: number,
    preview = false,
    opacity = 1,
  ) => {
    const alpha = preview ? 120 : 191;
    const color = `rgba(${USER_ARROW_RGB[0]},${USER_ARROW_RGB[1]},${USER_ARROW_RGB[2]},${(alpha / 255).toFixed(4)})`;
    const underAlpha = (preview ? 55 : 92) / 255;
    const points = buildArrowPoints(S, from, to, s, s * 0.0725, s * 0.235, s * 0.33);
    if (!points) return;
    const path = makePath(points);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
    ctx.strokeStyle = `rgba(10,8,4,${underAlpha.toFixed(4)})`;
    ctx.lineWidth = s * 0.045;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
    ctx.fillStyle = color;
    ctx.fill(path);
    ctx.restore();
  };

  const drawOverlay = (ctx: CanvasRenderingContext2D, side: number) => {
    ctx.save();
    ctx.fillStyle = `rgba(8,12,18,${(196 / 255).toFixed(4)})`;
    ctx.fillRect(0, 0, side, side);
    const cx = side / 2;
    const cy = side / 2;

    // Иконка-документ PGN.
    const icon = { x: cx - 37, y: cy - 136, w: 74, h: 74 };
    ctx.beginPath();
    ctx.roundRect(icon.x, icon.y, icon.w, icon.h, 20);
    ctx.strokeStyle = rgba(ACCENT, 190);
    ctx.lineWidth = 2;
    ctx.fillStyle = rgba(ACCENT, 26);
    ctx.fill();
    ctx.stroke();
    ctx.font = '900 19px "Segoe UI", sans-serif';
    ctx.fillStyle = ACCENT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PGN', cx, icon.y + icon.h / 2 + 1);

    // Заголовок.
    const titleSize = Math.max(17, Math.min(23, Math.round(side * 0.04)));
    ctx.font = `700 ${titleSize}px "Segoe UI", sans-serif`;
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(S.overlayTitle, cx, cy - 42 + 17, side - 48);

    // Подзаголовок.
    if (S.overlaySubtitle) {
      const subSize = Math.max(11, Math.min(14, Math.round(side * 0.024)));
      ctx.font = `400 ${subSize}px "Segoe UI", sans-serif`;
      ctx.fillStyle = MUTED;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const lines = wrapLines(ctx, S.overlaySubtitle, side * 0.74);
      let y = cy + 2;
      for (const line of lines) {
        if (y - (cy + 2) + subSize > 70) break;
        ctx.fillText(line, cx, y);
        y += subSize * 1.45;
      }
    }
    ctx.restore();
  };

  const drawBadge = (ctx: CanvasRenderingContext2D, s: number) => {
    if (!S.moveBadge || S.overlayTitle) return;
    const { square, key } = S.moveBadge;
    const info = CATEGORIES[key as keyof typeof CATEGORIES];
    if (!info) return;
    const rect = squareRect(S, square);
    const badgeSize = Math.max(12, Math.round(s * 0.31));
    const margin = Math.max(1, Math.round(s * 0.02));
    const left = Math.round(rect.x + rect.w) - badgeSize - margin;
    const top = Math.round(rect.y) + margin;
    const url = badgeUrl(key);
    if (url) {
      const img = ensureImage(url, requestDraw);
      if (!img) return;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, img.naturalWidth || img.width, img.naturalHeight || img.height, left, top, badgeSize, badgeSize);
      ctx.restore();
      return;
    }
    // Запасной вариант: круг с символом категории.
    const radius = badgeSize / 2;
    const center = { x: rect.x + rect.w - radius - margin, y: rect.y + radius + margin };
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.2824)';
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + s * 0.032, radius, radius, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = info.color;
    ctx.strokeStyle = 'rgba(255,255,255,0.6275)';
    ctx.lineWidth = Math.max(1, s * 0.022);
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const symbol = info.symbol;
    const fontSize = Math.max(9, Math.round(radius * (symbol.length === 1 ? 1.22 : 0.98)));
    ctx.font = `900 ${fontSize}px ${symbol === '★' ? '"Segoe UI Symbol"' : '"Segoe UI"'}, sans-serif`;
    ctx.fillStyle = luminance(info.color) > 0.3 ? '#102028' : '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, center.x, center.y + 1);
    ctx.restore();
  };

  drawFn = () => {
    const boardSide = S.size;
    const s = boardSide / 8;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(1, Math.round(boardSide * dpr));
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (s <= 2) return;
    const scale = canvas.width / boardSide;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const side = boardSide;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, side, side, 14);
    ctx.clip();

    // 1. Клетки (статический слой кэшируется в offscreen-canvas).
    const theme = get_board_theme(S.themeId);
    const layerKey = `${theme.id}|${side}|${px}`;
    const drawStatic = (layer: HTMLCanvasElement) => {
      if (S.orientation === 'w') {
        ctx.drawImage(layer, 0, 0, px, px, 0, 0, side, side);
      } else {
        ctx.save();
        ctx.translate(side, side);
        ctx.rotate(Math.PI);
        ctx.drawImage(layer, 0, 0, px, px, 0, 0, side, side);
        ctx.restore();
      }
    };
    if (!staticLayer || staticLayerKey !== layerKey) {
      const built = buildStaticLayer(side, px);
      if (built) {
        drawStatic(built.layer);
        if (built.cacheable) {
          staticLayer = built.layer;
          staticLayerKey = layerKey;
        } else {
          staticLayer = null;
          staticLayerKey = '';
        }
      }
    } else {
      drawStatic(staticLayer);
    }

    const lightBase = luminance(theme.light);
    const darkBase = luminance(theme.dark);
    const baseLum = (sq: string) => (isLightSquare(sq) ? lightBase : darkBase);

    // 2. Подсветка последнего хода.
    if (S.lastMove) {
      for (const sq of S.lastMove) {
        if (!sq) continue;
        const r = squareRect(S, sq);
        ctx.fillStyle = `rgba(246,213,92,${(96 / 255).toFixed(4)})`;
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
    }

    // 2.2. Лёгкая подсветка клетки цветом бейджа оценки хода.
    if (S.moveBadge && !S.overlayTitle) {
      const info = CATEGORIES[S.moveBadge.key as keyof typeof CATEGORIES];
      if (info) {
        const r = squareRect(S, S.moveBadge.square);
        ctx.fillStyle = rgba(info.color, 78);
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
    }

    // 2.5. Пользовательские подсветки правой кнопкой мыши.
    if (S.userHighlights.size && !S.overlayTitle) {
      for (const sq of Array.from(S.userHighlights).sort()) {
        const r = squareRect(S, sq);
        ctx.fillStyle = `rgba(${USER_HIGHLIGHT[0]},${USER_HIGHLIGHT[1]},${USER_HIGHLIGHT[2]},${(USER_HIGHLIGHT[3] / 255).toFixed(4)})`;
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
    }

    // 3. Выделенная клетка.
    if (S.selected !== null) {
      const r = squareRect(S, S.selected);
      ctx.fillStyle = rgba('#3DDC97', 105);
      ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
      ctx.strokeStyle = rgba('#3DDC97', 235);
      ctx.lineWidth = Math.max(2, s * 0.035);
      ctx.beginPath();
      ctx.roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 5);
      ctx.stroke();
    }

    // 4. Шах королю.
    if (S.board.isCheck()) {
      const kingChar = S.board.turn() === 'w' ? 'K' : 'k';
      const pieces = fenPieces(S.fen);
      const kingSq = Object.keys(pieces).find((sq) => pieces[sq] === kingChar);
      if (kingSq) {
        const center = squareCenter(S, kingSq);
        const radius = s * 0.78;
        const gradient = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
        gradient.addColorStop(0, 'rgba(255,68,82,0.9216)');
        gradient.addColorStop(0.55, 'rgba(255,68,82,0.4902)');
        gradient.addColorStop(1, 'rgba(255,68,82,0)');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Допустимые ходы.
    if (S.selected !== null && S.targets.size) {
      for (const [target, moves] of S.targets) {
        const center = squareCenter(S, target);
        const isCapture = moves.some((m) => /[ce]/.test(m.flags || ''));
        const darkOnLight = baseLum(target) > 0.42;
        const rgb = darkOnLight ? [8, 18, 15] : [240, 244, 248];
        if (isCapture) {
          const radius = s * 0.435;
          const ringAlpha = darkOnLight ? 66 : 92;
          ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(ringAlpha / 255).toFixed(4)})`;
          ctx.lineWidth = s * 0.072;
          ctx.beginPath();
          ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const radius = s * 0.145;
          const dotAlpha = darkOnLight ? 74 : 96;
          ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(dotAlpha / 255).toFixed(4)})`;
          ctx.beginPath();
          ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 6. Фигуры.
    const piecesMap = fenPieces(S.fen);
    const spinActive = !!spinState?.active;
    const dragSquare = drag ? drag.hideSquare : S.dragActive ? S.pressed : null;
    if (!spinActive) {
      const dragSource = drag ? drag.source : null;
      const animTargets = new Set<string>([
        ...S.anim.parts.map((p) => p.to),
        ...S.anim.setupSlides.map((p) => p.to),
      ]);
      const hiddenSquares = new Set<string>([...animTargets, ...S.anim.hidden]);
      for (const sq of Object.keys(piecesMap).sort()) {
        // Скрываем и исходную, и целевую клетку перетаскиваемой фигуры:
        // так не будет дубля под фигурой до и после обновления FEN.
        if (sq === dragSquare || sq === dragSource || hiddenSquares.has(sq)) continue;
        drawPiece(ctx, piecesMap[sq], squareCenter(S, sq), s, dpr, 1, false);
      }

      // 6.2. Полупрозрачный след фигуры на исходной клетке, пока она в руке.
      if (drag && drag.ghost && drag.symbol) {
        drawPiece(ctx, drag.symbol, squareCenter(S, drag.source), s, dpr, DRAG_GHOST_OPACITY, false);
      }

      // 6.4. Проявление фигур при расстановке (fade-in).
      if (S.anim.setupFades.length) {
        const alpha = Math.max(0, Math.min(1, S.anim.fadeProgress));
        if (alpha > 0) {
          for (const part of S.anim.setupFades) {
            drawPiece(ctx, part.symbol, squareCenter(S, part.square), s, dpr, alpha, false);
          }
        }
      }

      // 6.5. Плавно скользящие фигуры (ходы, отмена, расстановка).
      // При активном GPU-слое ходовые фигуры уже анимируются в DOM через transform.
      if (S.anim.parts.length && !animOverlayActive) {
        const t = Math.max(0, Math.min(1, S.anim.progress));
        for (const part of S.anim.parts) {
          const start = squareCenter(S, part.from);
          const end = squareCenter(S, part.to);
          const center = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
          drawPiece(ctx, part.symbol, center, s, dpr, 1, true, false);
        }
      }
      if (S.anim.setupSlides.length) {
        const t = Math.max(0, Math.min(1, S.anim.progress));
        for (const part of S.anim.setupSlides) {
          const center = {
            x: (part.fromUnit.x + (part.toUnit.x - part.fromUnit.x) * t) * boardSide,
            y: (part.fromUnit.y + (part.toUnit.y - part.fromUnit.y) * t) * boardSide,
          };
          drawPiece(ctx, part.symbol, center, s, dpr, 1, false, false);
        }
      }
    }

    // 7. Координаты (кэшированный прозрачный слой).
    if (!spinActive) {
      const coordKey = `${layerKey}|${S.orientation}`;
      if (!coordLayer || coordLayerKey !== coordKey) {
        const built = buildCoordLayer(side, px, lightBase, darkBase);
        if (built) {
          coordLayer = built;
          coordLayerKey = coordKey;
        }
      }
      if (coordLayer) {
        ctx.drawImage(coordLayer, 0, 0, px, px, 0, 0, side, side);
      }
    }

    // 8. Стрелки лучших ходов.
    if (S.arrows.length && !S.overlayTitle) {
      for (let i = S.arrows.length - 1; i >= 0; i--) {
        const arrow = S.arrows[i];
        drawArrow(ctx, arrow.from, arrow.to, arrow.kind, s);
      }
    }

    // 8.5. Пользовательские стрелки и их предпросмотр.
    if (!S.overlayTitle) {
      for (let i = S.userArrows.length - 1; i >= 0; i--) {
        drawUserArrow(ctx, S.userArrows[i][0], S.userArrows[i][1], s);
      }
      if (
        S.rmbStart !== null &&
        S.rmbDragActive &&
        S.rmbHover !== null &&
        S.rmbHover !== S.rmbStart
      ) {
        drawUserArrow(ctx, S.rmbStart, S.rmbHover, s, true);
      }
    }

    // 8.55. Плавно растворяющиеся стрелки (после хода или клика по доске).
    if (fadingArrows.length && !S.overlayTitle) {
      const now = performance.now();
      for (const fa of fadingArrows) {
        const t = Math.max(0, Math.min(1, (now - fa.start) / ARROW_FADE_MS));
        const opacity = 1 - easeOutCubic(t);
        if (opacity <= 0.01) continue;
        if (fa.kind === 'hint') drawArrow(ctx, fa.from, fa.to, fa.arrowKind, s, opacity);
        else drawUserArrow(ctx, fa.from, fa.to, s, false, opacity);
      }
    }

    // 8.6. Круглый бейдж оценки хода.
    if (!spinActive) drawBadge(ctx, s);

    // 9. Перетаскиваемая фигура (запасной canvas-вариант, если DOM-узел ещё не готов).
    if (!drag && S.dragActive && dragSquare !== null) {
      const piece = piecesMap[dragSquare];
      if (piece) {
        const center = { x: S.dragPos.x + S.dragOffset.x, y: S.dragPos.y + S.dragOffset.y };
        drawPiece(ctx, piece, center, s, dpr, 0.94, true, false);
      }
    }

    // 10. Оверлей пустого состояния.
    if (S.overlayTitle) {
      drawOverlay(ctx, side);
    }

    ctx.restore();

    // Внешняя тонкая рамка.
    ctx.strokeStyle = 'rgba(255,255,255,0.0941)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, side - 1, side - 1, 14);
    ctx.stroke();

    if (!spinActive && spinOverlayDirty) {
      const sctx = spinCanvas.getContext('2d');
      if (sctx) sctx.clearRect(0, 0, spinCanvas.width, spinCanvas.height);
      spinOverlayDirty = false;
    }
  };

  function draw() {
    drawFn();
  }

  // Отдельный слой на время поворота доски: клетки вращает CSS-transform
  // родителя, а фигуры и координаты рисуются здесь вертикально в повёрнутых
  // вокруг центра позициях — без «вверх ногами» и рывков.
  const drawSpinOverlay = () => {
    const spin = spinState;
    if (!spin?.active) return;
    const side = S.size;
    if (side <= 2) return;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(1, Math.round(side * dpr));
    if (spinCanvas.width !== px || spinCanvas.height !== px) {
      spinCanvas.width = px;
      spinCanvas.height = px;
    }
    const ctx = spinCanvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, spinCanvas.width, spinCanvas.height);
    const scale = px / side;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const s = side / 8;
    const center = side / 2;
    const cos = Math.cos(spin.angle);
    const sin = Math.sin(spin.angle);
    const rotatePt = (pt: Pt): Pt => {
      const dx = pt.x - center;
      const dy = pt.y - center;
      return {
        x: center + dx * cos - dy * sin,
        y: center + dx * sin + dy * cos,
      };
    };

    // Фигуры остаются вертикальными в каждой точке поворота.
    const piecesMap = fenPieces(S.fen);
    for (const sq of Object.keys(piecesMap).sort()) {
      drawPiece(ctx, piecesMap[sq], rotatePt(squareCenter(S, sq)), s, dpr, 1, false, false);
    }

    // Координаты остаются на краях доски: сначала плавно растворяются (150 мс),
    // в середине поворота значения меняются на перевёрнутые и плавно
    // проявляются обратно (200 мс) — без мгновенного скачка текста.
    const theme = get_board_theme(S.themeId);
    const lightBase = luminance(theme.light);
    const darkBase = luminance(theme.dark);
    const elapsed = spin.progress * spin.duration;
    const fadeOut = Math.max(0, Math.min(1, 1 - elapsed / 150));
    const fadeIn = Math.max(
      0,
      Math.min(1, (elapsed - spin.duration / 2) / 200),
    );
    const drawCoords = (orientation: Color, alpha: number) => {
      if (alpha <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      const coordSize = Math.max(9, Math.round(s * 0.155));
      ctx.font = `700 ${coordSize}px "Segoe UI", sans-serif`;
      const margin = Math.max(4, s * 0.075);
      for (let file = 0; file < 8; file++) {
        for (let rank = 0; rank < 8; rank++) {
          const sq = `${FILES[file]}${rank + 1}`;
          const r = squareRectFor(side, orientation, sq);
          const lum = isLightSquare(sq) ? lightBase : darkBase;
          ctx.fillStyle = lum > 0.42 ? 'rgba(58,78,69,0.8039)' : 'rgba(238,244,240,0.8039)';
          const onBottomRow =
            (orientation === 'w' && rank === 0) || (orientation === 'b' && rank === 7);
          if (onBottomRow) {
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(FILES[file], r.x + r.w - margin, r.y + r.h - margin * 0.5);
          }
          const squareCol = orientation === 'w' ? file : 7 - file;
          if (squareCol === 0) {
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(String(rank + 1), r.x + margin, r.y + margin * 0.4);
          }
        }
      }
      ctx.restore();
    };
    drawCoords(spin.from, fadeOut);
    if (elapsed >= spin.duration / 2) drawCoords(spin.to, fadeIn);
    spinOverlayDirty = true;
  };

  // ---- Публичный API виджета --------------------------------------------
  const setBoard: BoardHandle['setBoard'] = (
    fen,
    lastMove,
    interactive,
    orientation,
    overlayTitle = '',
    overlaySubtitle = '',
    animate = true,
    setupAnimation = false,
  ) => {
    const oldFen = S.fen;
    const oldOrientation = S.orientation;
    const positionChanged = fen !== oldFen;
    const orientationChanged = orientation !== S.orientation;
    let animParts: AnimPart[] = [];
    let setupSlides: SetupSlide[] = [];
    let setupFades: SetupFade[] = [];
    if (setupAnimation && !overlayTitle && (positionChanged || orientationChanged)) {
      const setup = buildSetupAnimation(oldFen, fen, oldOrientation, orientation);
      setupSlides = setup.slides;
      setupFades = setup.fades;
    } else if (positionChanged && animate && !overlayTitle) {
      animParts = detectMoveParts(oldFen, fen, lastMove);
    }
    // Если позиция изменилась из-за только что отпущенной перетаскиваемой
    // фигуры, её опускание уже выполняет DOM-слой. Остальные части хода
    // (например, ладья при рокировке) при этом нужно анимировать отдельно.
    let absorbDrop = false;
    let dropped: { from: string; to: string } | null = null;
    if (positionChanged && pendingDrop) {
      const pending = pendingDrop;
      dropped = pending;
      absorbDrop =
        animParts.some((p) => p.from === pending.from && p.to === pending.to) ||
        (!!lastMove && lastMove[0] === pending.from && lastMove[1] === pending.to);
      pendingDrop = null;
    }
    try {
      S.board = new Chess(fen);
    } catch {
      /* оставляем прежнюю доску */
    }
    S.fen = fen;
    S.lastMove = lastMove;
    S.interactive = !!interactive && !overlayTitle;
    S.orientation = orientation;
    S.overlayTitle = overlayTitle;
    S.overlaySubtitle = overlaySubtitle;
    if (positionChanged || overlayTitle) {
      if (S.userArrows.length) fadeUserArrows(S.userArrows);
      S.userHighlights.clear();
      S.userArrows = [];
      S.rmbStart = null;
      S.rmbDragActive = false;
      S.rmbHover = null;
    }
    if (setupSlides.length || setupFades.length) {
      if (drag && drag.phase !== 'hand') finishDragVisual();
      startSetupAnimation(setupSlides, setupFades);
    } else if (positionChanged) {
      if (absorbDrop) {
        if (drag) drag.ghost = false;
        const drop = dropped;
        const kept = drop
          ? animParts.filter((p) => p.from !== drop.from || p.to !== drop.to)
          : animParts;
        if (kept.length) {
          const castle = isCastlingParts(animParts);
          const durations = kept.map((p) =>
            castle
              ? p.symbol.toLowerCase() === 'r'
                ? CASTLE_ROOK_MS
                : CASTLE_KING_MS
              : ANIMATION_MS,
          );
          startAnimation(
            kept,
            undefined,
            undefined,
            Math.max(...durations),
            durations,
            kept.map(() => castle),
          );
        } else {
          stopAnimation();
        }
      } else {
        if (drag && drag.phase !== 'hand') finishDragVisual();
        if (animParts.length) {
          const castle = isCastlingParts(animParts);
          const durations = animParts.map((p) =>
            castle
              ? p.symbol.toLowerCase() === 'k'
                ? CASTLE_KING_MS
                : CASTLE_ROOK_MS
              : ANIMATION_MS,
          );
          startAnimation(
            animParts,
            undefined,
            undefined,
            Math.max(...durations),
            durations,
            animParts.map(() => castle),
          );
        } else {
          stopAnimation();
        }
      }
    } else if (orientationChanged || overlayTitle || setupAnimation) {
      stopAnimation();
    }
    clearSelection();
    S.hover = null;
    updateCursor(null);
    draw();
  };

  const animateUndo: BoardHandle['animateUndo'] = (
    fen,
    lastMove,
    stages,
    orientation,
    durationMs = UNDO_ANIMATION_MS,
  ) => {
    finishDragVisual();
    pendingDrop = null;
    try {
      S.board = new Chess(fen);
    } catch {
      /* ignore */
    }
    S.fen = fen;
    S.lastMove = lastMove;
    S.interactive = false;
    if (orientation) S.orientation = orientation;
    S.overlayTitle = '';
    S.overlaySubtitle = '';
    if (S.userArrows.length) fadeUserArrows(S.userArrows);
    S.userHighlights.clear();
    S.userArrows = [];
    S.rmbStart = null;
    S.rmbDragActive = false;
    S.rmbHover = null;
    clearSelection();
    S.hover = null;
    updateCursor(null);
    const valid = stages.filter((st) => st.parts.length > 0);
    if (valid.length) {
      startAnimation(valid[0].parts, valid[0].hidden, valid.slice(1), durationMs);
    } else {
      stopAnimation();
      draw();
    }
  };

  const setMoveBadge: BoardHandle['setMoveBadge'] = (square, key) => {
    const next =
      square && key && key in CATEGORIES ? { square, key } : null;
    const same =
      (next === null && S.moveBadge === null) ||
      (next !== null && S.moveBadge !== null && next.square === S.moveBadge.square && next.key === S.moveBadge.key);
    if (!same) {
      S.moveBadge = next;
      requestDraw();
    }
  };

  const setArrows: BoardHandle['setArrows'] = (arrows) => {
    const cleaned = (arrows || [])
      .filter((a) => a.from && a.to && a.from !== a.to)
      .map((a) => ({ from: a.from, to: a.to, kind: a.kind }));
    const same =
      cleaned.length === S.arrows.length &&
      cleaned.every(
        (a, i) => a.from === S.arrows[i].from && a.to === S.arrows[i].to && a.kind === S.arrows[i].kind,
      );
    if (same) return;
    const nextKeys = new Set(cleaned.map((a) => `${a.kind}:${a.from}:${a.to}`));
    const removed = S.arrows.filter((a) => !nextKeys.has(`${a.kind}:${a.from}:${a.to}`));
    if (removed.length) fadeHintArrows(removed);
    if (cleaned.length) {
      fadingArrows = fadingArrows.filter(
        (a) => !(a.kind === 'hint' && nextKeys.has(`${a.arrowKind}:${a.from}:${a.to}`)),
      );
    }
    S.arrows = cleaned;
    requestDraw();
  };

  const cancelAnimation: BoardHandle['cancelAnimation'] = () => {
    stopAnimation();
  };

  const setTheme: BoardHandle['setTheme'] = (id) => {
    const theme = get_board_theme(id);
    if (theme.id !== S.themeId) {
      S.themeId = theme.id;
      requestDraw();
    }
  };

  const setPieceStyle: BoardHandle['setPieceStyle'] = (id) => {
    if (id !== S.pieceStyle) {
      S.pieceStyle = id;
      preloadPieces(S.pieceStyle, Math.max(8, Math.round(S.size / 8)), window.devicePixelRatio || 1, requestDraw);
      requestDraw();
    }
  };

  const finishSpin = (applyTarget: boolean) => {
    const st = spinState;
    if (st?.raf) cancelAnimationFrame(st.raf);
    spinState = null;
    // Сначала меняем логическую ориентацию, затем в том же JS-кадре сбрасываем
    // CSS-поворот и перерисовываем канвас — текстура и координаты обновляются
    // синхронно, без промежуточного кадра со старой/перевёрнутой текстурой.
    if (applyTarget && st) S.orientation = st.to;
    if (st) S.interactive = st.wasInteractive;
    rotor.classList.remove('board-spin-active');
    rotor.style.transition = 'none';
    rotor.style.transform = 'rotate(0deg)';
    if (spinCanvas) {
      const sctx = spinCanvas.getContext('2d');
      if (sctx) sctx.clearRect(0, 0, spinCanvas.width, spinCanvas.height);
      spinCanvas.style.opacity = '0';
    }
    spinOverlayDirty = false;
    draw();
    if (applyTarget && st?.onDone) st.onDone();
  };

  const spinTo: BoardHandle['spinTo'] = (orientation, durationMs = 500, onDone) => {
    if (destroyed) return;
    if (spinState?.active) finishSpin(true);
    if (orientation === S.orientation) {
      draw();
      onDone?.();
      return;
    }
    if (S.size <= 2) {
      S.orientation = orientation;
      draw();
      onDone?.();
      return;
    }
    stopAnimation();
    finishDragVisual();
    pendingDrop = null;
    clearSelection();
    S.hover = null;
    updateCursor(null);
    const wasInteractive = S.interactive;
    S.interactive = false;

    const duration = Math.max(1, durationMs);
    spinState = {
      active: true,
      from: S.orientation,
      to: orientation,
      start: performance.now(),
      duration,
      angle: 0,
      progress: 0,
      raf: 0,
      wasInteractive,
      onDone,
    };
    rotor.classList.remove('board-spin-active');
    rotor.style.transition = 'none';
    rotor.style.transform = 'rotate(0deg)';
    // Принудительный reflow, чтобы браузер запустил CSS-переход transform.
    void rotor.offsetWidth;
    rotor.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    rotor.style.transform = 'rotate(180deg)';
    rotor.classList.add('board-spin-active');
    spinCanvas.style.opacity = '1';

    draw();
    drawSpinOverlay();

    const tick = () => {
      const st = spinState;
      if (!st || !st.active) return;
      const elapsed = performance.now() - st.start;
      const t = Math.max(0, Math.min(1, elapsed / st.duration));
      st.progress = t;
      st.angle = easeCastle(t) * Math.PI;
      drawSpinOverlay();
      if (t < 1) st.raf = requestAnimationFrame(tick);
      else finishSpin(true);
    };
    spinState.raf = requestAnimationFrame(tick);
  };

  const cancelSpin: BoardHandle['cancelSpin'] = () => {
    if (spinState?.active) {
      finishSpin(false);
      return;
    }
    rotor.classList.remove('board-spin-active');
    rotor.style.transition = 'none';
    rotor.style.transform = 'rotate(0deg)';
    if (spinCanvas) {
      const sctx = spinCanvas.getContext('2d');
      if (sctx) sctx.clearRect(0, 0, spinCanvas.width, spinCanvas.height);
      spinCanvas.style.opacity = '0';
    }
    spinOverlayDirty = false;
  };

  // ---- Размер ------------------------------------------------------------
  const resize = () => {
    const rect = wrap.getBoundingClientRect();
    const size = Math.round(Math.min(rect.width, rect.height));
    if (size <= 0 || size === S.size) return;
    S.size = size;
    const dpr = window.devicePixelRatio || 1;
    preloadPieces(S.pieceStyle, Math.max(8, Math.round(size / 8)), dpr, requestDraw);
    draw();
  };

  const resizeObserver = new ResizeObserver(() => resize());

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('contextmenu', onContextMenu);
  resizeObserver.observe(wrap);

  resize();

  return {
    handle: {
      setBoard,
      animateUndo,
      setMoveBadge,
      setArrows,
      clearUserMarks,
      cancelAnimation,
      setTheme,
      setPieceStyle,
      spinTo,
      cancelSpin,
      setPositionStatus: (status) => {
        if (!status) {
          setPositionStatusView(null);
          return;
        }
        // Король стороны, получившей шах/мат/пат, — это сторона, чей сейчас ход.
        const turnColor = S.board.turn();
        let kingRank: number | null = null;
        const rows = S.board.board();
        for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
          for (const cell of rows[rowIdx]) {
            if (cell && cell.type === 'k' && cell.color === turnColor) {
              kingRank = 8 - rowIdx;
            }
          }
        }
        const whiteBottom = S.orientation === 'w';
        const kingInUpperHalf =
          kingRank !== null && (whiteBottom ? kingRank >= 5 : kingRank <= 4);
        setPositionStatusView({
          status,
          placement: kingInUpperHalf ? 'bottom' : 'top',
        });
      },
    },
    destroy: () => {
      destroyed = true;
      if (spinState?.raf) cancelAnimationFrame(spinState.raf);
      spinState = null;
      rotor.classList.remove('board-spin-active');
      rotor.style.transition = 'none';
      rotor.style.transform = 'rotate(0deg)';
      if (spinCanvas) spinCanvas.style.opacity = '0';
      stopAnimRaf();
      clearAnimOverlay();
      finishDragVisual();
      pendingDrop = null;
      if (drawRaf) cancelAnimationFrame(drawRaf);
      if (arrowFadeRaf) cancelAnimationFrame(arrowFadeRaf);
      arrowFadeRaf = 0;
      fadingArrows = [];
      staticLayer = null;
      staticLayerKey = '';
      coordLayer = null;
      coordLayerKey = '';
      shadowSprites.clear();
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('contextmenu', onContextMenu);
    },
    // Внутренние хуки для компонента (проверка открытого окна превращения).
    setPromoChecker,
  } as Controller & { setPromoChecker: (fn: () => boolean) => void };
}

function BoardCanvasImpl({
  handleRef,
  style,
  initialTheme = 'classic',
  initialPieceStyle = 'classic',
  onMoveRequested,
  onAnimationFinished,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const rotorRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spinCanvasRef = useRef<HTMLCanvasElement>(null);
  const animLayerRef = useRef<HTMLDivElement>(null);
  const dragLayerRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<(Controller & { setPromoChecker?: (fn: () => boolean) => void }) | null>(null);
  const callbacksRef = useRef({ onMoveRequested, onAnimationFinished });
  callbacksRef.current = { onMoveRequested, onAnimationFinished };
  const promoOpenRef = useRef(false);
  const pieceStyleRef = useRef(initialPieceStyle);
  const [promo, setPromo] = useState<{ left: number; top: number; moves: Move[] } | null>(null);
  const [positionStatus, setPositionStatus] = useState<PositionStatusView | null>(null);
  const lastPositionStatusRef = useRef<PositionStatusView>({ status: 'check', placement: 'top' });
  promoOpenRef.current = !!promo;

  useEffect(() => {
    if (positionStatus) lastPositionStatusRef.current = positionStatus;
  }, [positionStatus]);

  useImperativeHandle(
    handleRef,
    () => ({
      setBoard: (...args) => ctrlRef.current?.handle.setBoard(...args),
      animateUndo: (...args) => ctrlRef.current?.handle.animateUndo(...args),
      setMoveBadge: (...args) => ctrlRef.current?.handle.setMoveBadge(...args),
      setArrows: (...args) => ctrlRef.current?.handle.setArrows(...args),
      clearUserMarks: () => ctrlRef.current?.handle.clearUserMarks(),
      cancelAnimation: () => ctrlRef.current?.handle.cancelAnimation(),
      setTheme: (...args) => ctrlRef.current?.handle.setTheme(...args),
      setPieceStyle: (id: string) => {
        pieceStyleRef.current = id;
        ctrlRef.current?.handle.setPieceStyle(id);
      },
      spinTo: (...args) => ctrlRef.current?.handle.spinTo(...args),
      cancelSpin: () => ctrlRef.current?.handle.cancelSpin(),
      setPositionStatus: (status: PositionStatus | null) => {
        ctrlRef.current?.handle.setPositionStatus(status);
      },
    }),
    [],
  );

  // Создаём контроллер в layout-эффекте, чтобы родительские layout-эффекты
  // (синхронизация доски после монтирования) уже могли вызывать его API.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const rotor = rotorRef.current;
    const spinCanvas = spinCanvasRef.current;
    const animLayer = animLayerRef.current;
    const dragLayer = dragLayerRef.current;
    if (!canvas || !wrap || !rotor || !spinCanvas || !animLayer || !dragLayer) return;
    const ctrl = createController(
      canvas,
      wrap,
      rotor,
      spinCanvas,
      animLayer,
      dragLayer,
      callbacksRef,
      setPromo,
      setPositionStatus,
      initialTheme,
      initialPieceStyle,
    ) as Controller & { setPromoChecker: (fn: () => boolean) => void };
    ctrl.setPromoChecker(() => promoOpenRef.current);
    ctrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      ctrlRef.current = null;
    };
    // Контроллер создаётся один раз; начальные тема и стиль читаются из пропсов.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Клавиатура в окне превращения пешки.
  useEffect(() => {
    if (!promo) return;
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'escape') {
        e.preventDefault();
        e.stopPropagation();
        setPromo(null);
        return;
      }
      const map: Record<string, string> = {
        q: 'q',
        r: 'r',
        b: 'b',
        n: 'n',
        f: 'q',
        d: 'q',
        l: 'r',
        c: 'b',
        k: 'n',
      };
      const piece = map[key];
      if (piece) {
        e.preventDefault();
        e.stopPropagation();
        const chosen = promo.moves.find((m) => m.promotion === piece);
        setPromo(null);
        if (chosen) callbacksRef.current.onMoveRequested({ from: chosen.from, to: chosen.to, promotion: chosen.promotion });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [promo]);

  const color = promo?.moves[0]?.color ?? 'w';
  const statusShown = positionStatus ?? lastPositionStatusRef.current;
  const statusKind = statusShown.status;
  const statusPlacement = statusShown.placement;
  const statusText =
    statusKind === 'check' ? 'ШАХ!' : statusKind === 'checkmate' ? 'МАТ! Победа' : 'ПАТ! Ничья';
  const statusBackground =
    statusKind === 'check'
      ? 'linear-gradient(135deg, #fbbf24 0%, #f97316 100%)'
      : statusKind === 'checkmate'
        ? 'linear-gradient(135deg, #34d399 0%, #16a34a 50%, #ef4444 100%)'
        : 'linear-gradient(135deg, #64748b 0%, #3b82f6 100%)';
  const statusGlow =
    statusKind === 'check'
      ? '0 10px 28px rgba(249, 115, 22, 0.48)'
      : statusKind === 'checkmate'
        ? '0 10px 30px rgba(34, 197, 94, 0.45)'
        : '0 10px 28px rgba(59, 130, 246, 0.35)';

  return (
    <div className="board-wrap" ref={wrapRef} style={style}>
      <div className="board-rotor" ref={rotorRef}>
        <canvas ref={canvasRef} className="board-canvas" />
        <div className="board-anim-layer" ref={animLayerRef} />
        <div className="board-drag-layer" ref={dragLayerRef} />
      </div>
      <canvas ref={spinCanvasRef} className="board-spin-overlay" aria-hidden="true" />
      <div
        className={`board-position-status${positionStatus ? ' visible' : ''} board-position-status-${statusKind} ${statusPlacement === 'bottom' ? 'bottom-6' : 'top-6'}`}
        aria-hidden={positionStatus === null}
        aria-live="polite"
        style={{
          position: 'absolute',
          left: '50%',
          zIndex: 60,
          pointerEvents: 'none',
          userSelect: 'none',
          whiteSpace: 'nowrap',
          padding: '8px 24px',
          borderRadius: 999,
          border: '1px solid rgba(255, 255, 255, 0.42)',
          background: statusBackground,
          boxShadow: `${statusGlow}, inset 0 1px 0 rgba(255, 255, 255, 0.35)`,
          color: '#ffffff',
          fontSize: 'clamp(16px, 2.4vw, 24px)',
          fontWeight: 900,
          letterSpacing: '0.06em',
          lineHeight: 1.1,
          textShadow: '0 2px 8px rgba(0, 0, 0, 0.38)',
          opacity: positionStatus ? 1 : 0,
          transform: `translate3d(-50%, 0, 0) scale(${positionStatus ? 1 : 0.82})`,
          transition:
            'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'opacity, transform',
        }}
      >
        {statusText}
      </div>
      {promo && (
        <>
          <div
            className="promo-backdrop"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setPromo(null);
            }}
          />
          <div className="promo-popup" style={{ left: promo.left, top: promo.top }}>
            <div className="promo-title">Превращение пешки</div>
            <div className="promo-row">
              {PROMO_PIECES.map(({ piece, name }) => {
                const symbol = color === 'w' ? piece.toUpperCase() : piece;
                const move = promo.moves.find((m) => m.promotion === piece);
                return (
                  <button
                    key={piece}
                    type="button"
                    className="promo-btn"
                    title={name}
                    onClick={() => {
                      setPromo(null);
                      if (move) {
                        callbacksRef.current.onMoveRequested({
                          from: move.from,
                          to: move.to,
                          promotion: move.promotion,
                        });
                      }
                    }}
                  >
                    <PieceImg symbol={symbol} styleId={pieceStyleRef.current} size={56} />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Доска обновляется императивно через BoardHandle; перерисовка React-дерева
// нужна только при изменении геометрии/начальной темы, а не при каждом ходе
// или обновлении оценки Stockfish.
function boardCanvasPropsEqual(prev: Props, next: Props): boolean {
  if (prev.handleRef !== next.handleRef) return false;
  if (prev.initialTheme !== next.initialTheme) return false;
  if (prev.initialPieceStyle !== next.initialPieceStyle) return false;
  const a = prev.style;
  const b = next.style;
  if (a === b) return true;
  if (!a || !b) return false;
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

export const BoardCanvas = memo(BoardCanvasImpl, boardCanvasPropsEqual);
