// Модели данных партии: ходы, сессии, вспомогательные функции (порт models.py).
import { Chess, type Move } from 'chess.js';
import type { Color, MoveRecord, PlaySession, ReviewSession } from '../types';
import { START_FEN } from '../types';

export function uciOf(move: { from: string; to: string; promotion?: string }): string {
  return `${move.from}${move.to}${move.promotion || ''}`;
}

/** Создаёт запись хода, НЕ изменяя переданную доску. */
export function makeRecord(board: Chess, move: { from: string; to: string; promotion?: string }): MoveRecord {
  const fenBefore = board.fen();
  const moveNumber = board.moveNumber();
  const turnBefore = board.turn() as Color;
  const after = new Chess(fenBefore);
  const moved = after.move({ from: move.from, to: move.to, promotion: move.promotion });
  const san = moved ? moved.san : move.promotion ? `${move.from}${move.to}` : '';
  return {
    from: move.from,
    to: move.to,
    ...(move.promotion ? { promotion: move.promotion } : {}),
    uci: uciOf(move),
    san,
    fenBefore,
    fenAfter: after.fen(),
    turnBefore,
    moveNumber,
    classification: null,
    cpl: null,
    bestMoveUci: null,
    bestMoveSan: null,
    bestMoveLabel: null,
    sacrifice: false,
    evalBeforeCp: null,
    evalAfterCp: null,
  };
}

export function resetClassification(rec: MoveRecord): void {
  rec.classification = null;
  rec.cpl = null;
  rec.bestMoveUci = null;
  rec.bestMoveSan = null;
  rec.bestMoveLabel = null;
  rec.sacrifice = false;
  rec.evalBeforeCp = null;
  rec.evalAfterCp = null;
}

/** Доска после index сделанных ходов. */
export function buildBoard(startFen: string, records: MoveRecord[], index: number): Chess {
  try {
    if (!records.length) return new Chess(startFen);
    if (index <= 0) return new Chess(records[0].fenBefore);
    if (index >= records.length) return new Chess(records[records.length - 1].fenAfter);
    return new Chess(records[index - 1].fenAfter);
  } catch {
    try {
      return new Chess(startFen);
    } catch {
      return new Chess();
    }
  }
}

export function newPlaySession(humanColor: Color, elo: number): PlaySession {
  return {
    humanColor,
    elo,
    records: [],
    over: false,
    thinking: false,
    result: null,
    resultTitle: '',
    resultSubtitle: '',
    resultKind: 'info',
    engineError: false,
    requestId: 0,
    timeControlId: 'none',
    timeInitialMs: 0,
    timeIncrementMs: 0,
    whiteMs: 0,
    blackMs: 0,
    clockRunning: false,
    lastTickMs: 0,
    timeForfeit: null,
  };
}

export function newReviewSession(): ReviewSession {
  return {
    records: [],
    headers: {},
    result: '*',
    startFen: START_FEN,
    index: 0,
    loaded: false,
    batchId: 0,
    batchRunning: false,
    batchDone: 0,
    batchTotal: -1,
    batchError: false,
    batchErrorText: '',
  };
}

export function sessionPositions(review: ReviewSession): string[] {
  const fens = [review.startFen];
  for (const rec of review.records) fens.push(rec.fenAfter);
  return fens;
}

/** Карта клетка→символ фигуры из FEN (например, { e4: 'P' }). */
export function parseFenPieces(fen: string): Record<string, string> {
  const out: Record<string, string> = {};
  const placement = (fen || '').split(' ')[0];
  const ranks = placement.split('/');
  const files = 'abcdefgh';
  for (let row = 0; row < Math.min(8, ranks.length); row++) {
    let file = 0;
    for (const ch of ranks[row]) {
      if (ch >= '1' && ch <= '8') {
        file += ch.charCodeAt(0) - 48;
      } else {
        if (file < 8) out[`${files[file]}${8 - row}`] = ch;
        file++;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Анимация отмены хода
// ---------------------------------------------------------------------------
export interface AnimPart {
  from: string;
  to: string;
  symbol: string;
}

export interface AnimStage {
  parts: AnimPart[];
  hidden: Set<string>;
}

export function undoRecordDetails(rec: MoveRecord): { parts: AnimPart[]; capturedSq: string | null } {
  let boardBefore: Chess;
  try {
    boardBefore = new Chess(rec.fenBefore);
  } catch {
    return { parts: [], capturedSq: null };
  }
  const movedPiece = boardBefore.get(rec.from as never);
  const parts: AnimPart[] = [];
  if (movedPiece) {
    parts.push({ from: rec.to, to: rec.from, symbol: movedPiece.color === 'w' ? movedPiece.type.toUpperCase() : movedPiece.type });
  }
  let legalFlags = '';
  try {
    const legal = boardBefore.moves({ verbose: true }) as Move[];
    const found = legal.find(
      (m) => m.from === rec.from && m.to === rec.to && (m.promotion || undefined) === (rec.promotion || undefined),
    );
    if (found) legalFlags = found.flags;
  } catch {
    legalFlags = '';
  }
  if (/[kq]/.test(legalFlags)) {
    const rank = rec.from[1];
    const kingside = rec.to.charCodeAt(0) > rec.from.charCodeAt(0);
    const rookFrom = `${kingside ? 'h' : 'a'}${rank}`;
    const rookTo = `${kingside ? 'f' : 'd'}${rank}`;
    const rookPiece = boardBefore.get(rookFrom as never);
    if (rookPiece) {
      parts.push({ from: rookTo, to: rookFrom, symbol: rookPiece.color === 'w' ? rookPiece.type.toUpperCase() : rookPiece.type });
    }
  }
  let capturedSq: string | null = null;
  if (/[ce]/.test(legalFlags)) {
    if (/e/.test(legalFlags)) capturedSq = `${rec.to[0]}${rec.from[1]}`;
    else capturedSq = rec.to;
  }
  return { parts, capturedSq };
}

/** Строит этапы обратной анимации (1 этап — одновременно, 2 — если бот сбил фигуру игрока). */
export function buildUndoAnimationStages(undone: MoveRecord[]): AnimStage[] {
  if (!undone.length) return [];
  if (undone.length === 1) {
    const { parts, capturedSq } = undoRecordDetails(undone[0]);
    if (!parts.length) return [];
    const hidden = new Set<string>();
    if (capturedSq) hidden.add(capturedSq);
    return [{ parts, hidden }];
  }
  const playerRec = undone[0];
  const botRec = undone[1];
  const player = undoRecordDetails(playerRec);
  const bot = undoRecordDetails(botRec);
  const playerDests = new Set(player.parts.map((p) => p.from));
  const samePieceCaptured = bot.capturedSq !== null && playerDests.has(bot.capturedSq);

  if (samePieceCaptured) {
    const stages: AnimStage[] = [];
    const hidden1 = new Set<string>(player.parts.map((p) => p.to));
    if (player.capturedSq) hidden1.add(player.capturedSq);
    if (bot.parts.length) stages.push({ parts: bot.parts, hidden: hidden1 });
    const hidden2 = new Set<string>();
    if (player.capturedSq) hidden2.add(player.capturedSq);
    if (player.parts.length) stages.push({ parts: player.parts, hidden: hidden2 });
    return stages;
  }
  const hidden = new Set<string>();
  if (player.capturedSq) hidden.add(player.capturedSq);
  if (bot.capturedSq) hidden.add(bot.capturedSq);
  const parts = [...bot.parts, ...player.parts];
  return parts.length ? [{ parts, hidden }] : [];
}
