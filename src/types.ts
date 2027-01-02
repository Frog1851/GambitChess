export type Color = 'w' | 'b';

export type AppMode = 'play' | 'review' | 'puzzles' | 'learn';

export type GameMode = 'stockfish' | 'online' | 'local';

export type CategoryKey = 'brilliant' | 'best' | 'excellent' | 'inaccuracy' | 'mistake' | 'blunder';

export interface AnalysisLine {
  mpv: number;
  cp: number;
  mate: number | null;
  pv_uci: string[];
  pv_san: string[];
}

/** Результат анализа позиции (ключи как в словарях оригинального GambitChess). */
export interface AnalysisResult {
  fen: string;
  terminal: boolean;
  terminal_text?: string;
  termination?: string;
  lines: AnalysisLine[];
  best_move: string | null;
  score_cp: number;
  mate: number | null;
  depth: number;
  seldepth: number;
  nodes: number;
  nps: number;
  time: number;
  tag?: string;
  kind?: string;
  batch_id?: number;
  failed?: boolean;
  error?: string;
}

export interface MoveRecord {
  from: string;
  to: string;
  promotion?: string;
  uci: string;
  san: string;
  fenBefore: string;
  fenAfter: string;
  turnBefore: Color;
  moveNumber: number;
  classification: CategoryKey | null;
  cpl: number | null;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  bestMoveLabel: string | null;
  sacrifice: boolean;
  evalBeforeCp: number | null;
  evalAfterCp: number | null;
}

export type ResultKind = 'win' | 'lose' | 'draw' | 'info' | 'error';

export interface PlaySession {
  humanColor: Color;
  elo: number;
  records: MoveRecord[];
  over: boolean;
  thinking: boolean;
  result: string | null;
  resultTitle: string;
  resultSubtitle: string;
  resultKind: ResultKind;
  engineError: boolean;
  requestId: number;
  // ---- Контроль времени ----
  timeControlId: string;
  /** Начальное время партии в мс (0 — без таймера). */
  timeInitialMs: number;
  /** Инкремент за сделанный ход в мс. */
  timeIncrementMs: number;
  whiteMs: number;
  blackMs: number;
  clockRunning: boolean;
  /** Момент последнего списания времени (performance.now()). */
  lastTickMs: number;
  /** Цвет, просрочивший время (партия завершена по времени). */
  timeForfeit: Color | null;
}

export interface ReviewSession {
  records: MoveRecord[];
  headers: Record<string, string>;
  result: string;
  startFen: string;
  index: number;
  loaded: boolean;
  batchId: number;
  batchRunning: boolean;
  batchDone: number;
  batchTotal: number;
  batchError: boolean;
  batchErrorText: string;
}

export interface AppSettings {
  enginePath: string;
  elo: number;
  humanColor: 'white' | 'black' | 'random';
  depth: number;
  threads: number;
  hashMb: number;
  sound: boolean;
  arrows: boolean;
  boardTheme: string;
  pieceStyle: string;
  timeControl: string;
  uiTheme: string;
  accent: string;
  /** Прогресс режима «Задачи». */
  puzzleRating: number;
  puzzleStreak: number;
  solvedPuzzles: string[];
  /** Прогресс режима «Обучение»: ID пройденных уроков. */
  lessonsCompleted: string[];
}

export interface EngineInfo {
  name: string;
  author: string;
  elo_min: number;
  elo_max: number;
}

export interface Arrow {
  from: string;
  to: string;
  kind: 'best' | 'second';
}

export interface ParsedGame {
  headers: Record<string, string>;
  moves: { from: string; to: string; promotion?: string }[];
  startFen: string;
  result: string;
  raw: string;
  errors: string[];
}

/** Запись локальной истории сыгранных партий (Документы/GambitChess/recent_games.json). */
export interface RecentGame {
  id: string;
  playedAt: string;
  mode: GameMode;
  result: string;
  resultTitle: string;
  white: string;
  black: string;
  pgn: string;
}

export type BannerActionKey = 'settings' | 'review' | 'rematch' | 'newGame';

export interface BannerAction {
  key: BannerActionKey;
  text: string;
  variant: 'primary' | 'secondary';
  disabled?: boolean;
}

export interface BannerState {
  title: string;
  subtitle: string;
  kind: ResultKind;
  actions: BannerAction[];
  iconKey: string | null;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
