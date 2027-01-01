// Оценка позиций, классификация ходов и форматирование оценки (порт analysis.py).
import { Chess, type Move } from 'chess.js';
import type {
  AnalysisLine,
  AnalysisResult,
  CategoryKey,
  Color,
  MoveRecord,
  ParsedGame,
} from '../types';

export const MATE_CP = 10_000;

// Порог потери оценки (в сантипешках), начиная с которого ход попадает в категорию.
export const EXCELLENT_LOSS = 30;
export const INACCURACY_LOSS = 50;
export const MISTAKE_LOSS = 110;
export const BLUNDER_LOSS = 250;
export const BRILLIANT_LOSS = 25;
// Позиции, в которых «Зевок» не ставится за естественную потерю оценки.
export const HOPELESS_EVAL_CP = -700;
export const WINNING_EVAL_CP = 700;
export const STILL_WINNING_EVAL_CP = 450;

export interface CategoryInfo {
  label: string;
  symbol: string;
  color: string;
}

export const CATEGORIES: Record<CategoryKey, CategoryInfo> = {
  brilliant: { label: 'Бриллиантовый', symbol: '!!', color: '#1baca6' },
  best: { label: 'Лучший', symbol: '★', color: '#96bc4b' },
  excellent: { label: 'Отличный', symbol: '!', color: '#5c8bb0' },
  inaccuracy: { label: 'Неточность', symbol: '?!', color: '#f0c15c' },
  mistake: { label: 'Ошибка', symbol: '?', color: '#e6912c' },
  blunder: { label: 'Зевок', symbol: '??', color: '#ca3431' },
};

export const CATEGORY_ORDER: CategoryKey[] = [
  'brilliant',
  'best',
  'excellent',
  'inaccuracy',
  'mistake',
  'blunder',
];

export const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

// ---------------------------------------------------------------------------
// Форматирование
// ---------------------------------------------------------------------------
export function formatEval(scoreCp: number, mate?: number | null): string {
  if (mate !== null && mate !== undefined) {
    return mate > 0 ? `+#${mate}` : `−#${Math.abs(mate)}`;
  }
  const value = scoreCp / 100.0;
  if (Math.abs(value) < 0.05) return '0.0';
  const text = (value >= 0 ? '+' : '-') + Math.abs(value).toFixed(1);
  return text.replace('-', '−');
}

export function formatEvalShort(scoreCp: number, mate?: number | null): string {
  if (mate !== null && mate !== undefined) {
    return mate > 0 ? `+#${mate}` : `−#${Math.abs(mate)}`;
  }
  const value = scoreCp / 100.0;
  if (Math.abs(value) < 0.05) return '0.0';
  if (Math.abs(value) >= 10) {
    const text = (value >= 0 ? '+' : '-') + Math.abs(value).toFixed(0);
    return text.replace('-', '−');
  }
  const text = (value >= 0 ? '+' : '-') + Math.abs(value).toFixed(1);
  return text.replace('-', '−');
}

export function formatResultEval(result: AnalysisResult | null | undefined): string {
  if (!result) return '0.0';
  if (result.terminal) {
    if (result.terminal_text === 'Мат') return (result.score_cp ?? 0) > 0 ? '+Мат' : '−Мат';
    return 'Ничья';
  }
  return formatEval(result.score_cp ?? 0, result.mate);
}

export function evalBarLabel(result: AnalysisResult | null | undefined): string {
  if (!result) return '0.0';
  if (result.terminal) return result.terminal_text === 'Мат' ? 'Мат' : '½–½';
  if (result.mate !== null && result.mate !== undefined) {
    return result.mate > 0 ? `+#${result.mate}` : `−#${Math.abs(result.mate)}`;
  }
  return formatEvalShort(result.score_cp ?? 0);
}

/** Доля белых в шкале оценки (0..1) по логистической модели Lichess. */
export function evalFraction(result: AnalysisResult | null | undefined): number {
  if (!result) return 0.5;
  if (result.terminal) {
    if (result.terminal_text === 'Мат') return (result.score_cp ?? 0) > 0 ? 1.0 : 0.0;
    return 0.5;
  }
  const cp = Math.max(-MATE_CP, Math.min(MATE_CP, Math.trunc(result.score_cp ?? 0)));
  return 1.0 / (1.0 + Math.exp(-0.00368208 * cp));
}

export function formatNodes(nodes: number | null | undefined): string {
  if (!nodes) return '0 узлов';
  if (nodes >= 1_000_000) return `${(nodes / 1_000_000).toFixed(2)}M узлов`;
  if (nodes >= 1_000) return `${Math.round(nodes / 1_000)}K узлов`;
  return `${nodes} узлов`;
}

export function pluralRu(n: number, one: string, few: string, many: string): string {
  let value = Math.abs(n) % 100;
  if (value >= 11 && value <= 19) return many;
  value %= 10;
  if (value === 1) return one;
  if (value >= 2 && value <= 4) return few;
  return many;
}

export function formatLoss(cpl: number): string {
  return `${(cpl / 100.0).toFixed(2)} пешки`;
}

export function formatMovePrefix(moveNumber: number, turnWhite: boolean, san: string): string {
  return turnWhite ? `${moveNumber}. ${san}` : `${moveNumber}... ${san}`;
}

export function prettyResult(result: string): string {
  return (
    {
      '1-0': '1–0',
      '0-1': '0–1',
      '1/2-1/2': '½–½',
      '*': 'В процессе',
    }[result] || result || '*'
  );
}

export function resultDescription(result: string | null | undefined): string {
  return (
    {
      '1-0': 'Победа белых',
      '0-1': 'Победа чёрных',
      '1/2-1/2': 'Ничья',
      '*': 'Партия не завершена',
    }[result || ''] || ''
  );
}

export const DRAW_REASONS: Record<string, string> = {
  STALEMATE: 'Пат — у короля нет ходов, но шаха тоже нет.',
  INSUFFICIENT_MATERIAL: 'Недостаточно материала для мата.',
  SEVENTYFIVE_MOVES: 'Правило 75 ходов без взятий и ходов пешками.',
  FIVEFOLD_REPETITION: 'Пятикратное повторение позиции.',
  FIFTY_MOVES: 'Правило 50 ходов.',
  THREEFOLD_REPETITION: 'Троекратное повторение позиции.',
};

export function terminationText(termination: string): string {
  const mapping: Record<string, string> = {
    CHECKMATE: 'Мат',
    STALEMATE: 'Пат',
    INSUFFICIENT_MATERIAL: 'Недостаточно материала',
    SEVENTYFIVE_MOVES: 'Правило 75 ходов',
    FIVEFOLD_REPETITION: 'Пятикратное повторение',
    FIFTY_MOVES: 'Правило 50 ходов',
    THREEFOLD_REPETITION: 'Троекратное повторение',
  };
  return mapping[termination] || 'Партия завершена';
}

export function eloLevelName(elo: number): string {
  if (elo < 1320) return 'Начинающий';
  if (elo < 1500) return 'Новичок';
  if (elo < 1900) return 'Любитель';
  if (elo < 2300) return 'Клубный игрок';
  if (elo < 2700) return 'Эксперт';
  return 'Мастер';
}

export function colorTitleCap(color: Color | boolean): string {
  const white = typeof color === 'boolean' ? color : color === 'w';
  return white ? 'Белые' : 'Чёрные';
}

export function elide(text: string, limit = 40): string {
  const clean = (text || '').split(/\s+/).filter(Boolean).join(' ');
  if (clean.length <= limit) return clean;
  return clean.slice(0, Math.max(1, limit - 1)).trimEnd() + '…';
}

// ---------------------------------------------------------------------------
// Классификация
// ---------------------------------------------------------------------------
function isCastleFlags(flags: string | undefined): boolean {
  return !!flags && /[kq]/.test(flags);
}

function isCaptureFlags(flags: string | undefined): boolean {
  return !!flags && /[ce]/.test(flags);
}

function isEnPassantFlags(flags: string | undefined): boolean {
  return !!flags && /e/.test(flags);
}

/** Евристика жертвы: фигура (не пешка и не король) отдаётся дешевле, чем её стоимость за вычетом взятого материала. */
export function isSacrifice(
  fenBefore: string,
  move: { from: string; to: string; promotion?: string; flags?: string },
): boolean {
  let board: Chess;
  try {
    board = new Chess(fenBefore);
  } catch {
    return false;
  }
  const piece = board.get(move.from as never);
  if (!piece || piece.type === 'p' || piece.type === 'k') return false;
  if (isCastleFlags(move.flags)) return false;

  let capturedValue = 0;
  if (isCaptureFlags(move.flags)) {
    if (isEnPassantFlags(move.flags)) {
      capturedValue = PIECE_VALUES.p;
    } else {
      const captured = board.get(move.to as never);
      if (!captured) return false;
      capturedValue = PIECE_VALUES[captured.type];
    }
  }

  const invested = PIECE_VALUES[piece.type] - capturedValue;
  if (invested <= 0) return false;

  const after = new Chess(fenBefore);
  try {
    after.move({ from: move.from, to: move.to, promotion: move.promotion as never });
  } catch {
    return false;
  }
  const moved = after.get(move.to as never);
  if (!moved) return false;

  let cheapestAttacker: number | null = null;
  let replies: Move[] = [];
  try {
    replies = after.moves({ verbose: true }) as Move[];
  } catch {
    return false;
  }
  for (const reply of replies) {
    if (reply.to !== move.to) continue;
    const attacker = after.get(reply.from);
    if (!attacker) continue;
    const value = PIECE_VALUES[attacker.type];
    if (cheapestAttacker === null || value < cheapestAttacker) cheapestAttacker = value;
  }
  if (cheapestAttacker === null) return false;
  return invested - cheapestAttacker > 0;
}

export interface ClassificationInfo {
  classification: CategoryKey;
  cpl: number;
  best_move_uci: string | null;
  best_move_san: string | null;
  best_move_label: string | null;
  sacrifice: boolean;
  eval_before_cp: number;
  eval_after_cp: number;
}

export function classifyMove(
  fenBefore: string,
  uci: string,
  before: AnalysisResult,
  after: AnalysisResult,
): ClassificationInfo | null {
  let board: Chess;
  try {
    board = new Chess(fenBefore);
  } catch {
    return null;
  }
  const mover = board.turn();
  const sign = mover === 'w' ? 1 : -1;
  const evalBefore = sign * Math.trunc(before.score_cp ?? 0);
  const evalAfter = sign * Math.trunc(after.score_cp ?? 0);
  const bestUci = before.best_move ?? null;
  const isBest = bestUci === uci;

  let loss = Math.max(0, evalBefore - evalAfter);
  if (isBest) loss = 0;
  loss = Math.min(loss, 2 * MATE_CP);

  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci.length > 4 ? uci[4] : undefined;
  // Определяем флаги хода (взятие / рокировка / en passant) по позиции до хода.
  let flags = '';
  try {
    const legal = board.moves({ verbose: true }) as Move[];
    const found = legal.find(
      (m) =>
        m.from === from &&
        m.to === to &&
        (m.promotion || undefined) === (promotion || undefined),
    );
    if (found) flags = found.flags;
  } catch {
    flags = '';
  }
  const sacrifice = isSacrifice(fenBefore, { from, to, promotion, flags });
  const brilliant = sacrifice && loss <= BRILLIANT_LOSS && evalAfter >= -80;

  // Упущенный форсированный мат считаем грубой ошибкой даже в выигранной позиции.
  const mateForMover = (value: number | null | undefined) =>
    value !== null && value !== undefined && Math.sign(value) === sign;
  const missedForcedMate = mateForMover(before.mate) && !mateForMover(after.mate);

  let classification: CategoryKey;
  if (brilliant) classification = 'brilliant';
  else if (isBest) classification = 'best';
  else if (loss <= EXCELLENT_LOSS) classification = 'excellent';
  else if (loss < MISTAKE_LOSS) classification = 'inaccuracy';
  else if (loss < BLUNDER_LOSS) classification = 'mistake';
  else classification = 'blunder';

  // В безнадёжно проигранной позиции или когда перевес был и остался
  // выигранным, не ставим «Зевок» за естественные ходы.
  if (classification === 'blunder' && !missedForcedMate) {
    const hopelessBefore = evalBefore <= HOPELESS_EVAL_CP;
    const stillWinning =
      evalBefore >= WINNING_EVAL_CP && evalAfter >= STILL_WINNING_EVAL_CP;
    if (hopelessBefore || stillWinning) classification = 'mistake';
  }

  let bestSan: string | null = null;
  let bestLabel: string | null = null;
  const lines = before.lines || [];
  if (lines.length && lines[0].pv_san && lines[0].pv_san.length) {
    bestSan = lines[0].pv_san[0];
    bestLabel = formatMovePrefix(board.moveNumber(), mover === 'w', bestSan);
  }

  return {
    classification,
    cpl: Math.round(loss),
    best_move_uci: bestUci,
    best_move_san: bestSan,
    best_move_label: bestLabel,
    sacrifice,
    eval_before_cp: evalBefore,
    eval_after_cp: evalAfter,
  };
}

export function classificationDescription(
  classification: CategoryKey,
  cpl: number,
  bestLabel: string | null | undefined,
): string {
  if (classification === 'brilliant') {
    let text = 'Жертва, полностью оправданная расчётом.';
    if (bestLabel) text += ` Лучший ход: ${bestLabel}.`;
    return text;
  }
  if (classification === 'best') {
    return 'Лучший ход в позиции — точно по линии Stockfish.';
  }
  if (classification === 'excellent') {
    if (cpl <= 5) return 'Отличный ход — почти как лучший по линии Stockfish.';
    return `Очень точный ход, потеря всего ${formatLoss(cpl)}.`;
  }
  let base: string;
  if (classification === 'inaccuracy') base = `Потеря ${formatLoss(cpl)}.`;
  else if (classification === 'mistake') base = `Серьёзная неточность: потеря ${formatLoss(cpl)}.`;
  else base = `Критическая потеря — ${formatLoss(cpl)}.`;
  if (bestLabel) base += ` Лучше было: ${bestLabel}.`;
  return base;
}

export function categoryCounts(records: MoveRecord[]): Record<CategoryKey, number> {
  const counts = {
    brilliant: 0,
    best: 0,
    excellent: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  } as Record<CategoryKey, number>;
  for (const record of records) {
    if (record.classification && record.classification in counts) counts[record.classification]++;
  }
  return counts;
}

export function resetClassifications(records: MoveRecord[]): void {
  for (const rec of records) {
    rec.classification = null;
    rec.cpl = null;
    rec.bestMoveUci = null;
    rec.bestMoveSan = null;
    rec.bestMoveLabel = null;
    rec.sacrifice = false;
    rec.evalBeforeCp = null;
    rec.evalAfterCp = null;
  }
}

// ---------------------------------------------------------------------------
// Терминальные позиции
// ---------------------------------------------------------------------------
function terminalBase(
  fen: string,
  termination: string,
  terminalText: string,
  scoreCp: number,
  mate: number | null,
): AnalysisResult {
  return {
    fen,
    terminal: true,
    terminal_text: terminalText,
    termination,
    lines: [],
    best_move: null,
    score_cp: scoreCp,
    mate,
    depth: 0,
    seldepth: 0,
    nodes: 0,
    nps: 0,
    time: 0,
    tag: 'terminal',
    kind: 'terminal',
    batch_id: 0,
  };
}

/** Синтетический результат для мата/ничьей без обращения к движку (claim_draw=False). */
export function terminalAnalysis(fen: string): AnalysisResult | null {
  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    return null;
  }
  if (board.isCheckmate()) {
    const whiteWon = board.turn() === 'b';
    return terminalBase(
      fen,
      'CHECKMATE',
      'Мат',
      whiteWon ? MATE_CP : -MATE_CP,
      whiteWon ? 1 : -1,
    );
  }
  if (board.isStalemate()) return terminalBase(fen, 'STALEMATE', 'Ничья', 0, null);
  if (board.isInsufficientMaterial()) {
    return terminalBase(fen, 'INSUFFICIENT_MATERIAL', 'Ничья', 0, null);
  }
  return null;
}

export interface Outcome {
  winner: Color | null;
  termination: string;
}

/** Итог партии с учётом правила 50 ходов и троекратного повторения (claim_draw=True). */
export function getOutcomeClaimDraw(board: Chess): Outcome | null {
  if (board.isCheckmate()) {
    return { winner: board.turn() === 'w' ? 'b' : 'w', termination: 'CHECKMATE' };
  }
  if (board.isStalemate()) return { winner: null, termination: 'STALEMATE' };
  if (board.isInsufficientMaterial()) return { winner: null, termination: 'INSUFFICIENT_MATERIAL' };
  if (board.isDrawByFiftyMoves()) return { winner: null, termination: 'FIFTY_MOVES' };
  if (board.isThreefoldRepetition()) return { winner: null, termination: 'THREEFOLD_REPETITION' };
  return null;
}

export function resultFromBoard(board: Chess): string {
  const outcome = getOutcomeClaimDraw(board);
  if (!outcome) return '*';
  if (outcome.winner === null) return '1/2-1/2';
  return outcome.winner === 'w' ? '1-0' : '0-1';
}

/** Нотация варианта с номерами ходов: «1. e4 e5 2. Nf3 Nc6 …». */
export function formatPv(
  fullmove: number,
  turnWhite: boolean,
  sans: string[],
  maxPlies = 12,
): string {
  if (!sans || !sans.length) return '';
  const parts: string[] = [];
  let moveNo = Math.trunc(fullmove);
  let whiteToMove = turnWhite;
  const limit = Math.min(sans.length, maxPlies);
  for (let i = 0; i < limit; i++) {
    const san = sans[i];
    if (whiteToMove) parts.push(`${moveNo}. ${san}`);
    else if (i === 0) parts.push(`${moveNo}... ${san}`);
    else parts.push(san);
    if (!whiteToMove) moveNo += 1;
    whiteToMove = !whiteToMove;
  }
  let text = parts.join(' ');
  if (sans.length > limit) text += ' …';
  return text;
}

function pvToSan(board: Chess, moves: string[], limit = 12): string[] {
  const replay = new Chess(board.fen());
  const result: string[] = [];
  for (const uci of moves.slice(0, limit)) {
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const moved = replay.move({ from, to, promotion });
      if (!moved) break;
      result.push(moved.san);
    } catch {
      break;
    }
  }
  return result;
}

/** Дополняет ответ движка SAN-нотацией вариантов и лучшим ходом. */
export function decorateResult(raw: AnalysisResult, fen: string): AnalysisResult {
  const result: AnalysisResult = {
    ...raw,
    fen,
    lines: (raw.lines || []).map((line: AnalysisLine) => ({ ...line, pv_san: [...(line.pv_san || [])] })),
  };
  if (result.failed || result.terminal) return result;
  let board: Chess;
  try {
    board = new Chess(fen);
  } catch {
    return result;
  }
  result.lines = result.lines.map((line) => ({
    ...line,
    pv_san: pvToSan(board, line.pv_uci || [], 12),
  }));
  result.best_move = result.lines[0]?.pv_uci?.[0] ?? result.best_move ?? null;
  return result;
}

/** До двух стрелок лучших ходов из результата анализа. */
export function analysisArrows(result: AnalysisResult | null | undefined): { from: string; to: string; kind: 'best' | 'second' }[] {
  const arrows: { from: string; to: string; kind: 'best' | 'second' }[] = [];
  if (!result) return arrows;
  const lines = (result.lines || []).slice(0, 2);
  lines.forEach((line, i) => {
    const pv = line.pv_uci || [];
    if (!pv.length) return;
    const move = pv[0];
    if (!move || move.length < 4) return;
    const from = move.slice(0, 2);
    const to = move.slice(2, 4);
    if (from === to) return;
    arrows.push({ from, to, kind: i === 0 ? 'best' : 'second' });
  });
  return arrows;
}

export function uniqueInOrder(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export type { ParsedGame };
