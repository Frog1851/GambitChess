// Главное окно GambitChess: игровой режим и разбор партий (порт main_window.py).
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Chess, type Move } from 'chess.js';
import type {
  AnalysisResult,
  AppMode,
  AppSettings,
  Arrow,
  BannerAction,
  BannerActionKey,
  BannerState,
  CategoryKey,
  Color,
  EngineInfo,
  GameMode,
  MoveRecord,
  ParsedGame,
  PlaySession,
  RecentGame,
  ReviewSession,
} from './types';
import { START_FEN } from './types';
import {
  ACCENT,
  AMBER,
  MUTED,
  RED,
  normalizeAccent,
  normalize_piece_style,
  normalizeUiTheme,
} from './lib/theme';
import {
  getTimeControl,
  normalizeTimeControlId,
  scaledEngineDelayCap,
  scaledEngineMoveTime,
} from './lib/timeControl';
import {
  CATEGORIES,
  CATEGORY_ORDER,
  analysisArrows,
  classificationDescription,
  classifyMove,
  colorTitleCap,
  decorateResult,
  elide,
  eloLevelName,
  formatEval,
  formatNodes,
  formatPv,
  formatResultEval,
  getOutcomeClaimDraw,
  pluralRu,
  resetClassifications,
  resultDescription,
  resultFromBoard,
  terminalAnalysis,
  terminationText,
  uniqueInOrder,
} from './lib/analysis';
import {
  buildUndoAnimationStages,
  makeRecord,
  newPlaySession,
  newReviewSession,
  sessionPositions,
} from './lib/session';
import { SoundManager } from './lib/sound';
import { PUZZLES, type Puzzle } from './lib/puzzles';
import { LESSONS, lessonIdOfTask, type LearnTask } from './lib/lessons';
import {
  api,
  subscribeEngineEvents,
  type AnalysisFailedPayload,
  type BatchProgressPayload,
  type PlayMoveReadyPayload,
} from './lib/engine';
import { Header } from './components/Header';
import { PlayerBar, type StatusKind } from './components/PlayerBar';
import { PlayControlCard, type SideValue } from './components/PlayControlCard';
import { ReviewControlCard } from './components/ReviewControlCard';
import {
  ClassificationCard,
  type ClassBadge,
  type ClassView,
} from './components/ClassificationCard';
import { LinesCard, type LinesView } from './components/LinesCard';
import { MovesCard } from './components/MovesCard';
import { BoardArea } from './components/BoardArea';
import type { BoardHandle, PositionStatus } from './components/Board';
import { PgnDialog, SettingsDialog } from './components/Dialogs';
import { Toast, type ToastKind, type ToastState } from './components/Toast';
import { PuzzlesPanel, type PuzzleStatus } from './components/PuzzlesPanel';
import { LearnPanel, type LearnTaskStatus } from './components/LearnPanel';
import { OnlineChat, type ChatMessage } from './components/OnlineChat';
import {
  connectOnlineRoom,
  generateRoomCode,
  normalizeRoomCode,
  type OnlineConfig,
  type OnlineConnection,
  type OnlineMessage,
  type OnlineRole,
  type OnlineStatus,
} from './lib/online';

const LIVE_TIME_LIMIT = 1.8;
const NAV_TIME_LIMIT = 1.2;
const BATCH_TIME_LIMIT = 1.0;
const ENGINE_MOVE_TIME = 0.8;
const SIDEBAR_WIDTH = 384;
const START_CARD_WIDTH = 440;
const INTRO_ANIM_MS = 350;
const EXIT_ANIM_MS = 330;
const MOVES_INTRO_OFFSET = 36;
const EASE_OUT_CUBIC = 'cubic-bezier(0.215, 0.61, 0.355, 1)';
const EXIT_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const BOARD_ANIMATION_GUARD_MS = 220;
const PUZZLE_WRONG_PENALTY = 5;
const PUZZLE_MIN_RATING = 400;
const PUZZLE_MAX_RATING = 3000;
const PUZZLE_OPPONENT_DELAY_MS = 420;
const MODE_SWITCH_ANIM_MS = 240;
const MODE_SWITCH_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const AUTO_ROTATE_DELAY_MS = 350;
const AUTO_ROTATE_SPIN_MS = 500;
const ONLINE_JOIN_TIMEOUT_MS = 15000;
const ONLINE_HANDSHAKE_TIMEOUT_MS = 8000;
const REACTION_LIFETIME_MS = 1800;
const QUICK_REACTION_SET = new Set(['👏', '🔥', '😱', '🤔', '😂', '🤝']);

const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const DEFAULT_SETTINGS: AppSettings = {
  enginePath: '',
  elo: 1800,
  humanColor: 'white',
  depth: 14,
  threads: 2,
  hashMb: 128,
  sound: true,
  arrows: true,
  boardTheme: 'classic',
  pieceStyle: 'classic',
  timeControl: 'none',
  uiTheme: 'dark',
  accent: 'green',
  puzzleRating: 1000,
  puzzleStreak: 0,
  solvedPuzzles: [],
  lessonsCompleted: [],
};

interface PuzzleRuntime {
  order: number[];
  pos: number;
  step: number;
  status: PuzzleStatus;
  hintShown: boolean;
  penalized: boolean;
  lastGain: number | null;
  board: Chess;
  lastMove: [string, string] | null;
  playerColor: Color;
  wrongRecord: MoveRecord | null;
  wrongPrevLastMove: [string, string] | null;
}

interface LearnRuntime {
  lessonIndex: number;
  taskIndex: number;
  status: LearnTaskStatus;
  board: Chess;
  lastMove: [string, string] | null;
  doneTasks: Set<string>;
  /** После расстановки нужно автоматически выполнить ход из task.autoMove. */
  autoMovePending: boolean;
  /** Автоход уже сделан, ждём завершения анимации перед показом подсказки. */
  hintRevealPending: boolean;
}

function trainingOrder(): number[] {
  return PUZZLES.map((_, i) => i).sort(
    (a, b) => PUZZLES[a].rating - PUZZLES[b].rating || PUZZLES[a].id.localeCompare(PUZZLES[b].id),
  );
}

function makePuzzleRuntime(order: number[], pos: number): PuzzleRuntime {
  const puzzle = PUZZLES[order[pos]];
  const board = new Chess(puzzle.fen);
  return {
    order,
    pos,
    step: 0,
    status: 'solving',
    hintShown: false,
    penalized: false,
    lastGain: null,
    board,
    lastMove: null,
    playerColor: board.turn() as Color,
    wrongRecord: null,
    wrongPrevLastMove: null,
  };
}

function makeLearnRuntime(lessonIndex: number, taskIndex: number, doneTasks = new Set<string>()): LearnRuntime {
  const lesson = LESSONS[lessonIndex];
  const task = lesson.tasks[taskIndex];
  return {
    lessonIndex,
    taskIndex,
    status: 'solving',
    board: new Chess(task.fen),
    lastMove: null,
    doneTasks,
    autoMovePending: !!task.autoMove,
    hintRevealPending: false,
  };
}

function learnPositionStatus(board: Chess): PositionStatus | null {
  if (board.isCheckmate()) return 'checkmate';
  if (board.isStalemate()) return 'stalemate';
  if (board.isCheck()) return 'check';
  return null;
}

function expectedMoveOf(
  fen: string,
  san: string,
): { from: string; to: string; promotion?: string } | null {
  try {
    const board = new Chess(fen);
    const mv = board.move(san);
    if (!mv) return null;
    return { from: mv.from, to: mv.to, ...(mv.promotion ? { promotion: mv.promotion } : {}) };
  } catch {
    return null;
  }
}

function findLegalMove(
  board: Chess,
  move: { from: string; to: string; promotion?: string },
): Move | null {
  try {
    return (
      (board.moves({ verbose: true }) as Move[]).find(
        (m) =>
          m.from === move.from &&
          m.to === move.to &&
          (m.promotion || undefined) === (move.promotion || undefined),
      ) ?? null
    );
  } catch {
    return null;
  }
}

function applyUiAppearance(themeId: string, accentId: string) {
  const root = document.documentElement;
  root.dataset.uiTheme = normalizeUiTheme(themeId);
  root.dataset.accent = normalizeAccent(accentId);
}

type Phase = 'start' | 'game';
type EngineState = 'starting' | 'ready' | 'failed';

interface BarInfo {
  color: Color;
  name: string;
  subtitle: string;
  status: string | null;
  statusKind: StatusKind;
  material: number;
  clockMs: number | null;
  clockActive: boolean;
  clockTitle: string;
}

interface IntroState {
  nonce: number;
  startRect: { left: number; top: number; width: number; height: number };
  rootLeft: number;
  rootTop: number;
}

function engineColor(play: PlaySession): Color {
  return play.humanColor === 'w' ? 'b' : 'w';
}

function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

interface ReactionBurst {
  id: number;
  emoji: string;
  color: Color;
}

function materialDiff(board: Chess): number {
  let diff = 0;
  for (const row of board.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const value = PIECE_VALUES[cell.type] || 0;
      diff += cell.color === 'w' ? value : -value;
    }
  }
  return diff;
}

// ---------------------------------------------------------------------------
// Представления карточек (аналоги методов _refresh_* в main_window.py)
// ---------------------------------------------------------------------------
function linesFromAnalysis(result: AnalysisResult, fullmove: number, turnWhite: boolean): LinesView {
  const cp = Math.trunc(result.score_cp ?? 0);
  if (result.terminal) {
    if (result.terminal_text === 'Мат') {
      const color = cp > 0 ? ACCENT : RED;
      return {
        evalText: cp > 0 ? '+Мат' : '−Мат',
        evalColor: color,
        meta: `Партия завершена · ${terminationText(result.termination || 'CHECKMATE')}`,
        rows: [null, null],
        placeholder: 'Мат — продолжений больше нет.',
      };
    }
    return {
      evalText: 'Ничья',
      evalColor: AMBER,
      meta: `Партия завершена · ${terminationText(result.termination || 'STALEMATE')}`,
      rows: [null, null],
      placeholder: 'Ничья — продолжений больше нет.',
    };
  }

  const color = cp > 0 ? ACCENT : cp < 0 ? RED : MUTED;
  const depth = Math.trunc(result.depth || 0);
  const nodes = Math.trunc(result.nodes || 0);
  const meta = depth ? `глубина ${depth} · ${formatNodes(nodes)}` : 'Оценка Stockfish';
  const lines = result.lines || [];
  const rows: LinesView['rows'] = [null, null];
  const buildRow = (line: (typeof lines)[number] | undefined) => {
    if (!line) return null;
    const lineCp = Math.trunc(line.cp ?? 0);
    const lineColor = lineCp > 0 ? ACCENT : lineCp < 0 ? RED : MUTED;
    const pv = formatPv(fullmove, turnWhite, [...(line.pv_san || [])], 12) || '…';
    return { score: formatEval(lineCp, line.mate), color: lineColor, pv };
  };
  rows[0] = buildRow(lines[0]);
  rows[1] = buildRow(lines[1]);
  const shown = rows.filter(Boolean).length;
  return {
    evalText: formatResultEval(result),
    evalColor: color,
    meta,
    rows,
    placeholder: shown === 0 ? 'Движок не вернул продолжений для этой позиции.' : null,
  };
}

function formatMoveLabel(rec: MoveRecord): string {
  return rec.turnBefore === 'w'
    ? `${rec.moveNumber}. ${rec.san}`
    : `${rec.moveNumber}... ${rec.san}`;
}

function escapePgnHeader(value: string): string {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');
}

function wrapPgnMovetext(tokens: string[], width = 80): string {
  const lines: string[] = [];
  let line = '';
  for (const token of tokens) {
    if (!line) {
      line = token;
    } else if (line.length + 1 + token.length <= width) {
      line += ` ${token}`;
    } else {
      lines.push(line);
      line = token;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
}

function playedGameSides(play: PlaySession, gameKind: GameMode): { eventName: string; white: string; black: string } {
  const engineName = `Stockfish (${play.elo} ELO)`;
  if (gameKind === 'online') {
    const localIsWhite = play.humanColor === 'w';
    return {
      eventName: 'Онлайн-партия P2P',
      white: localIsWhite ? 'Вы' : 'Соперник',
      black: localIsWhite ? 'Соперник' : 'Вы',
    };
  }
  if (gameKind === 'local') {
    return { eventName: 'Партия вдвоём за одним ПК', white: 'Белые', black: 'Чёрные' };
  }
  return {
    eventName: 'Матч со Stockfish',
    white: play.humanColor === 'w' ? 'Вы' : engineName,
    black: play.humanColor === 'b' ? 'Вы' : engineName,
  };
}

function buildPlayedPgn(play: PlaySession, gameKind: GameMode, resultValue: string): string {
  const { eventName, white, black } = playedGameSides(play, gameKind);
  const now = new Date();
  const dateTag = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(
    now.getDate(),
  ).padStart(2, '0')}`;
  const result = resultValue || '*';
  const headers: [string, string][] = [
    ['Event', eventName],
    ['Site', 'GambitChess'],
    ['Date', dateTag],
    ['Round', '-'],
    ['White', white],
    ['Black', black],
    ['Result', result],
  ];
  if (play.timeControlId && play.timeControlId !== 'none') {
    headers.push(['TimeControl', play.timeControlId]);
  }
  const headerText = headers
    .map(([key, value]) => `[${key} "${escapePgnHeader(value)}"]`)
    .join('\n');
  const moveTokens: string[] = [];
  for (const rec of play.records) {
    if (rec.turnBefore === 'w') moveTokens.push(`${rec.moveNumber}.`);
    moveTokens.push(rec.san || rec.uci);
  }
  moveTokens.push(result);
  return `${headerText}\n\n${wrapPgnMovetext(moveTokens)}\n`;
}

function makeRecentGame(play: PlaySession, gameKind: GameMode): RecentGame {
  const { white, black } = playedGameSides(play, gameKind);
  const result = play.result || '*';
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    playedAt: new Date().toISOString(),
    mode: gameKind,
    result,
    resultTitle: play.resultTitle || '',
    white,
    black,
    pgn: buildPlayedPgn(play, gameKind, result),
  };
}

export default function App() {
  const [, forceRender] = useReducer((x: number) => x + 1, 0);
  const rerender = useCallback(() => forceRender(), []);

  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const [phase, setPhaseState] = useState<Phase>('start');
  const phaseRef = useRef<Phase>('start');
  const [mode, setModeState] = useState<AppMode>('play');
  const modeRef = useRef<AppMode>('play');
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const sidebarVisibleRef = useRef(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsOpenRef = useRef(false);
  settingsOpenRef.current = settingsOpen;
  const [pgnOpen, setPgnOpen] = useState(false);
  const pgnOpenRef = useRef(false);
  pgnOpenRef.current = pgnOpen;
  const [recentGames, setRecentGames] = useState<RecentGame[]>([]);
  const recentGamesRef = useRef<RecentGame[]>([]);
  const lastSavedPlayRef = useRef<PlaySession | null>(null);
  const [pendingModeSwitch, setPendingModeSwitch] = useState<GameMode | null>(null);

  useEffect(() => {
    if (!pendingModeSwitch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPendingModeSwitch(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingModeSwitch]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);
  const dismissToast = useCallback((id: number) => {
    setToast((prev) => (prev && prev.id === id ? null : prev));
  }, []);
  const [intro, setIntro] = useState<IntroState | null>(null);
  const introRef = useRef<{ animations: Animation[]; finished: boolean } | null>(null);
  const introTimerRef = useRef<number | null>(null);
  const introFadeTimerRef = useRef<number | null>(null);
  const [startExitNonce, setStartExitNonce] = useState<number | null>(null);
  const [bannerExit, setBannerExit] = useState<BannerState | null>(null);
  const exitingStartRef = useRef(false);
  const startExitRef = useRef<{ animations: Animation[]; timer: number | null } | null>(null);
  const [boardGeom, setBoardGeom] = useState({ left: 0, size: 0 });

  // ---- Режимы игры и онлайн-комната ----
  const [gameMode, setGameModeState] = useState<GameMode>('stockfish');
  const gameModeRef = useRef<GameMode>('stockfish');
  const [localAutoRotate, setLocalAutoRotateState] = useState(true);
  const localAutoRotateRef = useRef(true);
  const autoRotateTimerRef = useRef<number | null>(null);
  const autoRotateDoneTimerRef = useRef<number | null>(null);
  const autoRotateTokenRef = useRef(0);
  const autoRotateSpinRef = useRef(false);

  const [onlineStatus, setOnlineStatusState] = useState<OnlineStatus>('idle');
  const onlineStatusRef = useRef<OnlineStatus>('idle');
  const [onlineRoomCode, setOnlineRoomCodeState] = useState('');
  const onlineRoomCodeRef = useRef('');
  const [onlineRole, setOnlineRoleState] = useState<OnlineRole | null>(null);
  const onlineRoleRef = useRef<OnlineRole | null>(null);
  const [onlineError, setOnlineErrorState] = useState('');
  const onlineErrorRef = useRef('');
  const [joinCode, setJoinCodeState] = useState('');
  const joinCodeRef = useRef('');
  const [onlineCopied, setOnlineCopied] = useState(false);
  const onlineCopiedTimerRef = useRef<number | null>(null);
  const [onlineSide, setOnlineSideState] = useState<SideValue>('random');
  const onlineSideRef = useRef<SideValue>('random');
  const onlineConnRef = useRef<OnlineConnection | null>(null);
  const onlinePeerIdRef = useRef<string | null>(null);
  const onlineConfigRef = useRef<OnlineConfig>({ hostColor: 'w', timeControl: 'none' });
  const onlineLocalColorRef = useRef<Color>('w');
  const onlineActiveRef = useRef(false);
  const onlineJoinTimerRef = useRef<number | null>(null);
  const onlineHandshakeTimerRef = useRef<number | null>(null);
  const onlineHandlersRef = useRef<{
    onPeerJoin?: (peerId: string) => void;
    onPeerLeave?: (peerId: string) => void;
    onMessage?: (message: OnlineMessage, peerId: string) => void;
  }>({});

  // ---- Мини-чат и эмодзи-реакции ----
  const [chatOpen, setChatOpenState] = useState(false);
  const chatOpenRef = useRef(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const unreadChatRef = useRef(0);
  const [reactions, setReactions] = useState<ReactionBurst[]>([]);
  const reactionTimersRef = useRef<Map<number, number>>(new Map());
  const reactionIdRef = useRef(0);

  // ---- Предложения ничьей и реванша ----
  const [incomingDraw, setIncomingDrawState] = useState(false);
  const incomingDrawRef = useRef(false);
  const [drawPending, setDrawPendingState] = useState(false);
  const drawPendingRef = useRef(false);
  const [incomingRematch, setIncomingRematchState] = useState(false);
  const incomingRematchRef = useRef(false);
  const [rematchPending, setRematchPendingState] = useState(false);
  const rematchPendingRef = useRef(false);

  // ---- Модель (мутабельные ссылки, как в оригинальном Qt-приложении) ----
  const settingsRef = useRef<AppSettings>({ ...DEFAULT_SETTINGS });
  const playRef = useRef<PlaySession>(newPlaySession('w', 1800));
  const playChessRef = useRef<Chess>(new Chess());
  const reviewRef = useRef<ReviewSession>(newReviewSession());
  const orientationRef = useRef<Color>('w');
  const baseOrientationRef = useRef<Color>('w');
  const puzzleRef = useRef<PuzzleRuntime | null>(null);
  const learnRef = useRef<LearnRuntime | null>(null);
  const puzzleTimerRef = useRef<number | null>(null);
  const trainingSoundTimerRef = useRef<number | null>(null);
  const learnAutoTimerRef = useRef<number | null>(null);
  const cacheRef = useRef<Map<string, AnalysisResult>>(new Map());
  const failedFensRef = useRef<Set<string>>(new Set());
  const lastPgnTextRef = useRef('');
  const reviewFilterRef = useRef<CategoryKey | null>(null);
  const undoAnimatingRef = useRef(false);
  const analysisStateRef = useRef<EngineState>('starting');
  const playStateRef = useRef<EngineState>('starting');
  const analysisErrorRef = useRef('');
  const playErrorRef = useRef('');
  const analysisInfoRef = useRef<EngineInfo | null>(null);
  const playInfoRef = useRef<EngineInfo | null>(null);
  const soundsRef = useRef<SoundManager | null>(null);
  const boardRef = useRef<BoardHandle | null>(null);
  const pendingBoardSyncRef = useRef<{ animate: boolean; setupAnimation?: boolean } | null>(null);
  const pendingFirstEngineMoveRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  // Ревизия списка ходов без перебора всей истории на каждом рендере.
  const movesVersionRef = useRef(0);
  // Окно анимации доски (220 мс): фоновый анализ не трогает состояние/доску.
  const boardAnimatingRef = useRef(false);
  const boardAnimTimerRef = useRef<number | null>(null);
  const deferredAnalysisRef = useRef<{
    fens: Set<string>;
    arrowsCurrent: boolean;
    needsBadge: boolean;
    needsRender: boolean;
    toast: { text: string; kind: ToastKind } | null;
  }>({
    fens: new Set<string>(),
    arrowsCurrent: false,
    needsBadge: false,
    needsRender: false,
    toast: null,
  });

  // ---- DOM-ссылки ----
  const rootRef = useRef<HTMLDivElement>(null);
  const leftPanelRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const movesHostRef = useRef<HTMLDivElement>(null);
  const playCardSlotRef = useRef<HTMLDivElement>(null);
  const overlayCardRef = useRef<HTMLDivElement>(null);
  const startCardRef = useRef<HTMLDivElement>(null);
  const exitStartCardRef = useRef<HTMLDivElement>(null);
  const handlersRef = useRef<Record<string, (...args: never[]) => void>>({});
  const tickClockRef = useRef<() => void>(() => {});

  // ======================================================================
  // Вспомогательные функции модели
  // ======================================================================
  function goPhase(p: Phase) {
    phaseRef.current = p;
    setPhaseState(p);
  }

  function setModeBoth(m: AppMode) {
    modeRef.current = m;
    setModeState(m);
  }

  function showToast(text: string, kind: ToastKind = 'info') {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, text, kind });
  }

  function savePlayedGameToHistory(play: PlaySession, gameKind: GameMode = gameModeRef.current) {
    if (!play.records.length || lastSavedPlayRef.current === play) return;
    lastSavedPlayRef.current = play;
    const game = makeRecentGame(play, gameKind);
    const next = [game, ...recentGamesRef.current].slice(0, 20);
    recentGamesRef.current = next;
    setRecentGames(next);
    api.saveRecentGames(next).catch(() => {});
  }

  function setGameModeBoth(next: GameMode) {
    gameModeRef.current = next;
    setGameModeState(next);
  }

  function setOnlineStatusBoth(next: OnlineStatus) {
    onlineStatusRef.current = next;
    setOnlineStatusState(next);
  }

  function setOnlineRoomCodeBoth(next: string) {
    onlineRoomCodeRef.current = next;
    setOnlineRoomCodeState(next);
  }

  function setOnlineRoleBoth(next: OnlineRole | null) {
    onlineRoleRef.current = next;
    setOnlineRoleState(next);
  }

  function setOnlineErrorBoth(next: string) {
    onlineErrorRef.current = next;
    setOnlineErrorState(next);
  }

  function setJoinCodeBoth(next: string) {
    joinCodeRef.current = next;
    setJoinCodeState(next);
  }

  function setChatOpenBoth(next: boolean) {
    chatOpenRef.current = next;
    setChatOpenState(next);
    if (next) {
      unreadChatRef.current = 0;
      setUnreadChat(0);
    }
  }

  function setIncomingDrawBoth(next: boolean) {
    incomingDrawRef.current = next;
    setIncomingDrawState(next);
  }

  function setDrawPendingBoth(next: boolean) {
    drawPendingRef.current = next;
    setDrawPendingState(next);
  }

  function setIncomingRematchBoth(next: boolean) {
    incomingRematchRef.current = next;
    setIncomingRematchState(next);
  }

  function setRematchPendingBoth(next: boolean) {
    rematchPendingRef.current = next;
    setRematchPendingState(next);
  }

  function clearOnlineTimers() {
    if (onlineJoinTimerRef.current !== null) {
      window.clearTimeout(onlineJoinTimerRef.current);
      onlineJoinTimerRef.current = null;
    }
    if (onlineHandshakeTimerRef.current !== null) {
      window.clearTimeout(onlineHandshakeTimerRef.current);
      onlineHandshakeTimerRef.current = null;
    }
    if (onlineCopiedTimerRef.current !== null) {
      window.clearTimeout(onlineCopiedTimerRef.current);
      onlineCopiedTimerRef.current = null;
    }
  }

  function clearLocalRotateTimers() {
    autoRotateTokenRef.current += 1;
    autoRotateSpinRef.current = false;
    if (autoRotateTimerRef.current !== null) {
      window.clearTimeout(autoRotateTimerRef.current);
      autoRotateTimerRef.current = null;
    }
    if (autoRotateDoneTimerRef.current !== null) {
      window.clearTimeout(autoRotateDoneTimerRef.current);
      autoRotateDoneTimerRef.current = null;
    }
  }

  function clearReactionTimers() {
    for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer);
    reactionTimersRef.current.clear();
    setReactions([]);
  }

  function resetOnlineNotices() {
    setIncomingDrawBoth(false);
    setDrawPendingBoth(false);
    setIncomingRematchBoth(false);
    setRematchPendingBoth(false);
  }

  function leaveOnlineRoom(resetChat = true) {
    clearOnlineTimers();
    try {
      onlineConnRef.current?.leave();
    } catch {
      /* ignore */
    }
    onlineConnRef.current = null;
    onlinePeerIdRef.current = null;
    onlineActiveRef.current = false;
    setOnlineStatusBoth('idle');
    setOnlineRoleBoth(null);
    setOnlineRoomCodeBoth('');
    setOnlineErrorBoth('');
    setOnlineCopied(false);
    resetOnlineNotices();
    if (resetChat) {
      setChatOpenBoth(false);
      setChatMessages([]);
      unreadChatRef.current = 0;
      setUnreadChat(0);
      clearReactionTimers();
    }
  }

  function playChatNotify() {
    if (!settingsRef.current.sound) return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1244.5, now + 0.11);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.075, now + 0.022);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 420);
    } catch {
      /* звук не критичен */
    }
  }

  function playBoard(): Chess {
    return playChessRef.current;
  }

  /** O(1): берём готовый FEN из записи хода вместо повторного проигрывания PGN. */
  function reviewFenAt(index?: number): string {
    const r = reviewRef.current;
    if (!r.loaded) return START_FEN;
    const i = Math.max(0, Math.min(r.records.length, index ?? r.index));
    if (i <= 0) return r.startFen || START_FEN;
    return r.records[i - 1].fenAfter || r.startFen || START_FEN;
  }

  function reviewBoardAt(index?: number): Chess {
    try {
      return new Chess(reviewFenAt(index));
    } catch {
      return new Chess();
    }
  }

  function displayBoard(): Chess {
    if (modeRef.current === 'review') {
      return reviewRef.current.loaded ? reviewBoardAt() : new Chess();
    }
    if (modeRef.current === 'puzzles') {
      return puzzleRef.current?.board ?? new Chess();
    }
    if (modeRef.current === 'learn') {
      return learnRef.current?.board ?? new Chess();
    }
    return playBoard();
  }

  function currentFen(): string {
    if (modeRef.current === 'review') {
      return reviewRef.current.loaded ? reviewFenAt() : START_FEN;
    }
    if (modeRef.current === 'puzzles') {
      return puzzleRef.current?.board.fen() ?? START_FEN;
    }
    if (modeRef.current === 'learn') {
      return learnRef.current?.board.fen() ?? START_FEN;
    }
    return playBoard().fen();
  }

  function hintsVisible(): boolean {
    if (modeRef.current === 'review') return true;
    if (modeRef.current === 'play') {
      return !!playRef.current.over && gameModeRef.current === 'stockfish';
    }
    return false;
  }

  function currentBadgeRecord(): MoveRecord | null {
    if (modeRef.current === 'play') {
      const recs = playRef.current.records;
      return recs.length ? recs[recs.length - 1] : null;
    }
    if (modeRef.current !== 'review') return null;
    if (!reviewRef.current.loaded) return null;
    const idx = reviewRef.current.index;
    const recs = reviewRef.current.records;
    if (idx >= 1 && idx <= recs.length) return recs[idx - 1];
    return null;
  }

  // ======================================================================
  // Обновление доски и стрелок (императивные вызовы BoardHandle)
  // ======================================================================
  function applyBoardRefresh(animate: boolean, setupAnimation = false) {
    const board = boardRef.current;
    if (!board) {
      pendingBoardSyncRef.current = { animate, setupAnimation };
      return;
    }
    if (modeRef.current === 'puzzles') {
      const st = puzzleRef.current;
      board.setMoveBadge(null, null);
      board.setPositionStatus(null);
      if (!st) {
        board.setBoard(START_FEN, null, false, orientationRef.current, '', '', animate, setupAnimation);
        return;
      }
      const interactive = st.status === 'solving' && st.board.turn() === st.playerColor;
      board.setBoard(
        st.board.fen(),
        st.lastMove,
        interactive,
        orientationRef.current,
        '',
        '',
        animate,
        setupAnimation,
      );
      return;
    }
    if (modeRef.current === 'learn') {
      const st = learnRef.current;
      board.setMoveBadge(null, null);
      if (!st) {
        board.setPositionStatus(null);
        board.setBoard(START_FEN, null, false, orientationRef.current, '', '', animate, setupAnimation);
        return;
      }
      const interactive = st.status === 'solving' && !st.autoMovePending && !st.hintRevealPending;
      board.setBoard(
        st.board.fen(),
        st.lastMove,
        interactive,
        orientationRef.current,
        '',
        '',
        animate,
        setupAnimation,
      );
      // Статус ставим после setBoard, чтобы плашка знала актуальные позицию и ориентацию.
      board.setPositionStatus(learnPositionStatus(st.board));
      return;
    }
    if (modeRef.current === 'review' && !reviewRef.current.loaded) {
      board.setMoveBadge(null, null);
      board.setPositionStatus(null);
      board.setBoard(
        START_FEN,
        null,
        false,
        orientationRef.current,
        'Загрузите партию',
        'Вставьте PGN с Chess.com или любого сайта — GambitChess разберёт каждый ход, покажет лучшие продолжения и найдёт ошибки.',
        false,
      );
      return;
    }
    if (modeRef.current === 'play') {
      const play = playRef.current;
      const b = playBoard();
      const gameKind = gameModeRef.current;
      const recs = play.records;
      const last: [string, string] | null = recs.length
        ? [recs[recs.length - 1].from, recs[recs.length - 1].to]
        : null;
      const turnAllowed = gameKind === 'local' ? true : b.turn() === play.humanColor;
      const onlineReady =
        gameKind !== 'online' ||
        (onlineActiveRef.current && onlineStatusRef.current === 'connected');
      const engineBlocked = gameKind === 'stockfish' && (play.engineError || playStateRef.current === 'failed');
      const interactive =
        !play.over &&
        !engineBlocked &&
        turnAllowed &&
        onlineReady &&
        !play.thinking &&
        !undoAnimatingRef.current;
      applyMoveBadge();
      board.setPositionStatus(null);
      board.setBoard(b.fen(), last, interactive, orientationRef.current, '', '', animate, setupAnimation);
    } else {
      const review = reviewRef.current;
      const recs = review.records;
      const idx = review.index;
      const last: [string, string] | null =
        idx >= 1 && idx <= recs.length ? [recs[idx - 1].from, recs[idx - 1].to] : null;
      applyMoveBadge();
      board.setPositionStatus(null);
      // Доска сама валидирует FEN через new Chess(fen) — без переигровки истории.
      board.setBoard(reviewFenAt(), last, false, orientationRef.current, '', '', animate);
    }
  }

  function applyMoveBadge() {
    const board = boardRef.current;
    if (!board) return;
    const rec = currentBadgeRecord();
    if (!rec || !rec.classification) board.setMoveBadge(null, null);
    else board.setMoveBadge(rec.to, rec.classification);
  }

  function computeCurrentResult(): AnalysisResult | null {
    const showHints = hintsVisible();
    const emptyReview = modeRef.current === 'review' && !reviewRef.current.loaded;
    const fen = currentFen();
    if (emptyReview || !showHints || failedFensRef.current.has(fen)) return null;
    return cacheRef.current.get(fen) ?? null;
  }

  function computeArrows(): Arrow[] {
    if (!settingsRef.current.arrows) return [];
    if (modeRef.current === 'puzzles') {
      const st = puzzleRef.current;
      const puzzle = currentPuzzle();
      if (!st || !puzzle || !st.hintShown || st.status === 'solved') return [];
      if (st.step >= puzzle.solution.length) return [];
      const expected = expectedMoveOf(st.board.fen(), puzzle.solution[st.step]);
      return expected ? [{ from: expected.from, to: expected.to, kind: 'best' }] : [];
    }
    if (modeRef.current === 'learn') {
      const lst = learnRef.current;
      if (!lst || lst.status === 'solved' || lst.autoMovePending || lst.hintRevealPending) return [];
      const task = currentLearnTask();
      if (!task?.hintArrows?.length) return [];
      return task.hintArrows.map((a, i) => ({
        from: a.from,
        to: a.to,
        kind: i === 0 ? 'best' : 'second',
      }));
    }
    const showHints = hintsVisible();
    const emptyReview = modeRef.current === 'review' && !reviewRef.current.loaded;
    const result = computeCurrentResult();
    if (showHints && result && !emptyReview) {
      return analysisArrows(result);
    }
    return [];
  }

  function applyArrows() {
    boardRef.current?.setArrows(computeArrows());
  }

  function refreshEvalAndArrows() {
    applyArrows();
    rerender();
  }

  function refreshMoveBadgeAndArrowsOnly() {
    applyMoveBadge();
    applyArrows();
  }

  function refreshBoard(animate = true, setupAnimation = false) {
    if (animate) beginBoardAnimationWindow();
    applyBoardRefresh(animate, setupAnimation);
  }

  function refreshPositionView(animate = true, setupAnimation = false) {
    refreshBoard(animate, setupAnimation);
    applyMoveBadge();
    refreshEvalAndArrows();
  }

  function refreshAll(setupAnimation = false) {
    refreshPositionView(false, setupAnimation);
    rerender();
  }

  // ======================================================================
  // Анализ: кэш, классификация, запросы
  // ======================================================================
  function reclassify(records: MoveRecord[], onlyFen?: string): boolean {
    let changed = false;
    for (const rec of records) {
      // Пришла оценка конкретной позиции — пересчитываем только ходы,
      // которые в неё входят, а не всю историю партии.
      if (onlyFen !== undefined && rec.fenBefore !== onlyFen && rec.fenAfter !== onlyFen) continue;
      const before = cacheRef.current.get(rec.fenBefore);
      const after = cacheRef.current.get(rec.fenAfter);
      if (!before || !after) continue;
      try {
        const info = classifyMove(rec.fenBefore, rec.uci, before, after);
        if (!info) continue;
        const prevClassification = rec.classification;
        const prevCpl = rec.cpl;
        rec.classification = info.classification;
        rec.cpl = info.cpl;
        rec.bestMoveUci = info.best_move_uci;
        rec.bestMoveSan = info.best_move_san;
        rec.bestMoveLabel = info.best_move_label;
        rec.sacrifice = info.sacrifice;
        rec.evalBeforeCp = info.eval_before_cp;
        rec.evalAfterCp = info.eval_after_cp;
        if (prevClassification !== rec.classification || prevCpl !== rec.cpl) changed = true;
      } catch {
        continue;
      }
    }
    if (changed) movesVersionRef.current += 1;
    return changed;
  }

  function seedTerminalFen(fen: string) {
    if (!fen || cacheRef.current.has(fen)) return;
    const synthetic = terminalAnalysis(fen);
    if (synthetic) cacheRef.current.set(fen, synthetic);
  }

  function seedTerminalCache(records: MoveRecord[], startFen?: string) {
    if (!records.length) return;
    seedTerminalFen(startFen || records[0].fenBefore);
    for (const rec of records) seedTerminalFen(rec.fenAfter);
  }

  // ---- Окно анимации доски и отложенный фоновый анализ --------------------
  function flushDeferredAnalysis() {
    const def = deferredAnalysisRef.current;
    if (
      def.fens.size === 0 &&
      !def.arrowsCurrent &&
      !def.needsBadge &&
      !def.needsRender &&
      !def.toast
    ) {
      return;
    }
    const { arrowsCurrent, needsBadge, needsRender, toast } = def;
    deferredAnalysisRef.current = {
      fens: new Set<string>(),
      arrowsCurrent: false,
      needsBadge: false,
      needsRender: false,
      toast: null,
    };
    if (arrowsCurrent) applyArrows();
    if (needsBadge) applyMoveBadge();
    if (needsRender) rerender();
    if (toast) showToast(toast.text, toast.kind);
  }

  function finishBoardAnimationWindow() {
    if (boardAnimTimerRef.current !== null) {
      window.clearTimeout(boardAnimTimerRef.current);
      boardAnimTimerRef.current = null;
    }
    boardAnimatingRef.current = false;
    flushDeferredAnalysis();
  }

  function beginBoardAnimationWindow() {
    boardAnimatingRef.current = true;
    if (boardAnimTimerRef.current !== null) {
      window.clearTimeout(boardAnimTimerRef.current);
    }
    boardAnimTimerRef.current = window.setTimeout(() => {
      boardAnimTimerRef.current = null;
      finishBoardAnimationWindow();
    }, BOARD_ANIMATION_GUARD_MS);
  }

  function deferAnalysisFen(fen: string, flags: { arrows?: boolean; badge?: boolean; render?: boolean }) {
    const def = deferredAnalysisRef.current;
    if (fen) def.fens.add(fen);
    if (flags.arrows) def.arrowsCurrent = true;
    if (flags.badge) def.needsBadge = true;
    if (flags.render) def.needsRender = true;
  }

  function neededFens(): string[] {
    const fens: string[] = [];
    if (modeRef.current !== 'play' && modeRef.current !== 'review') return [];
    if (modeRef.current === 'play') {
      fens.push(playBoard().fen());
      for (let i = playRef.current.records.length - 1; i >= 0; i--) {
        const rec = playRef.current.records[i];
        if (rec.classification !== null) continue;
        fens.push(rec.fenAfter);
        fens.push(rec.fenBefore);
      }
    } else {
      const review = reviewRef.current;
      if (!review.loaded) return [];
      fens.push(reviewFenAt());
      const idx = review.index;
      if (idx > 0) {
        const rec = review.records[idx - 1];
        fens.push(rec.fenBefore);
        fens.push(rec.fenAfter);
      }
      if (idx < review.records.length) {
        const rec = review.records[idx];
        fens.push(rec.fenAfter);
      }
    }
    const seen = new Set<string>();
    const out: string[] = [];
    for (const fen of fens) {
      if (seen.has(fen)) continue;
      seen.add(fen);
      if (cacheRef.current.has(fen) || failedFensRef.current.has(fen)) continue;
      out.push(fen);
    }
    return out;
  }

  function requestLive(kind: 'live' | 'nav' = 'live') {
    if (modeRef.current !== 'play' && modeRef.current !== 'review') return;
    if (analysisStateRef.current !== 'ready') return;
    const fens = neededFens();
    if (!fens.length) return;
    const limit = kind === 'nav' ? NAV_TIME_LIMIT : LIVE_TIME_LIMIT;
    api.analyzeLive(fens, settingsRef.current.depth, limit, 'live').catch(() => {});
  }

  // ======================================================================
  // Режимы «Задачи» и «Обучение»
  // ======================================================================
  function persistProgress(patch: Partial<AppSettings>) {
    settingsRef.current = { ...settingsRef.current, ...patch };
    scheduleSave();
  }

  function currentPuzzle(): Puzzle | null {
    const st = puzzleRef.current;
    if (!st) return null;
    return PUZZLES[st.order[st.pos]] ?? null;
  }

  function currentLearnTask(): LearnTask | null {
    const st = learnRef.current;
    if (!st) return null;
    return LESSONS[st.lessonIndex]?.tasks[st.taskIndex] ?? null;
  }

  function clearPuzzleTimer() {
    if (puzzleTimerRef.current !== null) {
      window.clearTimeout(puzzleTimerRef.current);
      puzzleTimerRef.current = null;
    }
  }

  function clearTrainingSoundTimer() {
    if (trainingSoundTimerRef.current !== null) {
      window.clearTimeout(trainingSoundTimerRef.current);
      trainingSoundTimerRef.current = null;
    }
  }

  function clearLearnAutoTimer() {
    if (learnAutoTimerRef.current !== null) {
      window.clearTimeout(learnAutoTimerRef.current);
      learnAutoTimerRef.current = null;
    }
  }

  function ensurePuzzleSession() {
    if (puzzleRef.current) return;
    const order = trainingOrder();
    const solved = new Set(settingsRef.current.solvedPuzzles);
    let pos = order.findIndex((i) => !solved.has(PUZZLES[i].id));
    if (pos < 0) pos = 0;
    puzzleRef.current = makePuzzleRuntime(order, pos);
  }

  function ensureLearnSession() {
    if (learnRef.current) return;
    const completed = new Set(settingsRef.current.lessonsCompleted);
    let lessonIndex = LESSONS.findIndex((lesson) => !completed.has(lesson.id));
    if (lessonIndex < 0) lessonIndex = 0;
    learnRef.current = makeLearnRuntime(lessonIndex, 0);
  }

  /** Если игрок уходит с вкладки во время ответа соперника — применяем ответ сразу. */
  function settlePuzzleOnLeave() {
    clearPuzzleTimer();
    const st = puzzleRef.current;
    if (!st || st.status !== 'opponent') return;
    const puzzle = currentPuzzle();
    if (puzzle && st.step < puzzle.solution.length) {
      try {
        const reply = st.board.move(puzzle.solution[st.step]) as Move;
        if (reply) {
          st.lastMove = [reply.from, reply.to];
          st.step += 1;
        }
      } catch {
        /* оставляем позицию как есть */
      }
    }
    st.status = 'solving';
  }

  function loadPuzzleAt(pos: number, animate: boolean, setupAnimation: boolean) {
    const prev = puzzleRef.current;
    const order = prev ? prev.order : trainingOrder();
    clearPuzzleTimer();
    undoAnimatingRef.current = false;
    boardRef.current?.cancelAnimation();
    puzzleRef.current = makePuzzleRuntime(order, pos);
    orientationRef.current = puzzleRef.current.playerColor;
    refreshPositionView(animate, setupAnimation);
    rerender();
  }

  function puzzleFrontierPos(order: number[], solved: Set<string>): number {
    const idx = order.findIndex((i) => !solved.has(PUZZLES[i].id));
    return idx < 0 ? 0 : idx;
  }

  function handlePuzzleSelect(pos: number) {
    const st = puzzleRef.current;
    if (!st) return;
    if (pos < 0 || pos >= st.order.length) return;
    const item = PUZZLES[st.order[pos]];
    if (!item) return;
    const solved = new Set(settingsRef.current.solvedPuzzles);
    const frontier = puzzleFrontierPos(st.order, solved);
    if (!solved.has(item.id) && pos !== frontier) return;
    if (pos === st.pos && st.status === 'solving') return;
    clearTrainingSoundTimer();
    loadPuzzleAt(pos, false, true);
  }

  function handlePuzzleWrong(move: Move) {
    const st = puzzleRef.current;
    if (!st) return;
    if (!st.penalized) {
      st.penalized = true;
      const s = settingsRef.current;
      persistProgress({
        puzzleRating: Math.max(PUZZLE_MIN_RATING, s.puzzleRating - PUZZLE_WRONG_PENALTY),
        puzzleStreak: 0,
      });
    }
    // Фиксируем неудачный ход на доске, чтобы его можно было плавно
    // откатить кнопкой «Отменить ход» и вернуть фигуру на место.
    const record = makeRecord(st.board, move);
    try {
      st.board.move({ from: move.from, to: move.to, promotion: move.promotion });
    } catch {
      /* ignore */
    }
    st.wrongPrevLastMove = st.lastMove;
    st.wrongRecord = record;
    st.lastMove = [move.from, move.to];
    if (modeRef.current === 'puzzles') playMoveSound(move, st.board, true);
    st.status = 'wrong';
    st.hintShown = false;
    refreshPositionView(true);
    rerender();
  }

  function revertPuzzleWrong(animate: boolean): boolean {
    const st = puzzleRef.current;
    const rec = st?.wrongRecord;
    if (!st || !rec) return false;
    const targetFen = rec.fenBefore;
    const prevLast = st.wrongPrevLastMove;
    st.board = new Chess(targetFen);
    st.lastMove = prevLast;
    st.wrongRecord = null;
    st.wrongPrevLastMove = null;
    st.status = 'solving';
    st.hintShown = false;
    const stages = animate ? buildUndoAnimationStages([rec]) : [];
    if (animate && stages.length && boardRef.current) {
      undoAnimatingRef.current = true;
      beginBoardAnimationWindow();
      applyMoveBadge();
      boardRef.current.animateUndo(targetFen, prevLast, stages, orientationRef.current, 220);
      refreshEvalAndArrows();
    } else {
      refreshPositionView(false);
    }
    return true;
  }

  function handlePuzzleMove(move: { from: string; to: string; promotion?: string }) {
    const st = puzzleRef.current;
    const puzzle = currentPuzzle();
    if (!st || !puzzle || st.status !== 'solving') return;
    if (st.step >= puzzle.solution.length || st.step % 2 !== 0) return;
    if (st.board.turn() !== st.playerColor) return;
    const found = findLegalMove(st.board, move);
    if (!found) return;
    const expected = expectedMoveOf(st.board.fen(), puzzle.solution[st.step]);
    if (!expected) return;
    const matches =
      found.from === expected.from &&
      found.to === expected.to &&
      (found.promotion || undefined) === (expected.promotion || undefined);
    if (!matches) {
      handlePuzzleWrong(found);
      return;
    }

    st.board.move({ from: found.from, to: found.to, promotion: found.promotion });
    st.lastMove = [found.from, found.to];
    st.step += 1;
    st.hintShown = false;
    playMoveSound(found, st.board, true);

    if (st.step >= puzzle.solution.length) {
      st.status = 'solved';
      const s = settingsRef.current;
      let gain = 15;
      if (puzzle.rating >= s.puzzleRating + 100) gain = 20;
      else if (puzzle.rating <= s.puzzleRating - 100) gain = 10;
      const newRating = Math.min(PUZZLE_MAX_RATING, s.puzzleRating + gain);
      st.lastGain = newRating - s.puzzleRating;
      const solved = s.solvedPuzzles.includes(puzzle.id)
        ? s.solvedPuzzles
        : [...s.solvedPuzzles, puzzle.id];
      persistProgress({
        puzzleRating: newRating,
        puzzleStreak: s.puzzleStreak + 1,
        solvedPuzzles: solved,
      });
      refreshPositionView(true);
      if (modeRef.current === 'puzzles') {
        clearTrainingSoundTimer();
        trainingSoundTimerRef.current = window.setTimeout(() => {
          trainingSoundTimerRef.current = null;
          if (modeRef.current === 'puzzles') soundsRef.current?.play('game-end');
        }, 170);
        showToast(
          st.lastGain > 0
            ? `Задача решена! +${st.lastGain} к рейтингу`
            : 'Задача решена!',
          'success',
        );
      }
      rerender();
      return;
    }

    // Соперник отвечает по решению задачи с плавной анимацией.
    st.status = 'opponent';
    refreshPositionView(true);
    rerender();
    clearPuzzleTimer();
    puzzleTimerRef.current = window.setTimeout(() => {
      puzzleTimerRef.current = null;
      const cur = puzzleRef.current;
      if (modeRef.current !== 'puzzles' || cur !== st || cur.status !== 'opponent') return;
      const p = currentPuzzle();
      if (!p || cur.step >= p.solution.length) return;
      let reply: Move | null = null;
      try {
        reply = cur.board.move(p.solution[cur.step]) as Move;
      } catch {
        reply = null;
      }
      if (!reply) {
        cur.status = 'solving';
        refreshPositionView(false);
        rerender();
        return;
      }
      cur.lastMove = [reply.from, reply.to];
      cur.step += 1;
      cur.status = 'solving';
      playMoveSound(reply, cur.board, false);
      refreshPositionView(true);
      rerender();
    }, PUZZLE_OPPONENT_DELAY_MS);
  }

  function handlePuzzleRetry() {
    const st = puzzleRef.current;
    if (!st || st.status !== 'wrong') return;
    if (!revertPuzzleWrong(true)) {
      st.status = 'solving';
      refreshPositionView(false);
    }
    rerender();
  }

  function handlePuzzleUndo() {
    const st = puzzleRef.current;
    if (!st || st.status !== 'wrong' || !st.wrongRecord) return;
    revertPuzzleWrong(true);
    rerender();
  }

  function handlePuzzleHint() {
    const st = puzzleRef.current;
    if (!st || st.status === 'solved') return;
    if (st.wrongRecord) {
      st.board = new Chess(st.wrongRecord.fenBefore);
      st.lastMove = st.wrongPrevLastMove;
      st.wrongRecord = null;
      st.wrongPrevLastMove = null;
    }
    st.hintShown = true;
    if (st.status === 'wrong') st.status = 'solving';
    refreshPositionView(false);
    rerender();
  }

  function handlePuzzleNext() {
    const st = puzzleRef.current;
    if (!st) return;
    const solved = new Set(settingsRef.current.solvedPuzzles);
    let next = -1;
    for (let i = 1; i <= st.order.length; i++) {
      const candidate = (st.pos + i) % st.order.length;
      if (!solved.has(PUZZLES[st.order[candidate]].id)) {
        next = candidate;
        break;
      }
    }
    if (next < 0) next = (st.pos + 1) % st.order.length;
    loadPuzzleAt(next, false, true);
  }

  /** Страховка: если анимация расстановки не вызвала колбэк, автоход всё равно выполнится. */
  function scheduleLearnAutoFallback(st: LearnRuntime) {
    clearLearnAutoTimer();
    learnAutoTimerRef.current = window.setTimeout(() => {
      learnAutoTimerRef.current = null;
      if (modeRef.current === 'learn' && learnRef.current === st && st.autoMovePending) {
        performLearnAutoMove();
      }
    }, 520);
  }

  /** Автоматический ход (двойной ход пешки) после завершения расстановки. */
  function performLearnAutoMove() {
    const st = learnRef.current;
    if (!st || modeRef.current !== 'learn' || !st.autoMovePending) return;
    clearLearnAutoTimer();
    st.autoMovePending = false;
    const lesson = LESSONS[st.lessonIndex];
    const task = lesson?.tasks[st.taskIndex];
    const auto = task?.autoMove;
    if (!auto) {
      refreshPositionView(false);
      rerender();
      return;
    }
    const found = findLegalMove(st.board, auto);
    if (!found) {
      refreshPositionView(false);
      rerender();
      return;
    }
    st.board.move({ from: found.from, to: found.to, promotion: found.promotion });
    st.lastMove = [found.from, found.to];
    st.hintRevealPending = true;
    playMoveSound(found, st.board, false);
    refreshBoard(true);
    rerender();
    clearLearnAutoTimer();
    learnAutoTimerRef.current = window.setTimeout(() => {
      learnAutoTimerRef.current = null;
      if (modeRef.current === 'learn' && learnRef.current === st && st.hintRevealPending) {
        revealLearnHint();
      }
    }, 360);
  }

  /** Показывает стрелку-подсказку после плавного автохода и разблокирует доску. */
  function revealLearnHint() {
    const st = learnRef.current;
    if (!st || modeRef.current !== 'learn' || !st.hintRevealPending) return;
    clearLearnAutoTimer();
    st.hintRevealPending = false;
    refreshPositionView(false);
    rerender();
  }

  function loadLearnTask(
    lessonIndex: number,
    taskIndex: number,
    options?: { animate?: boolean; setupAnimation?: boolean; clearLessonDone?: boolean },
  ) {
    const prev = learnRef.current;
    const done = new Set(prev?.doneTasks ?? []);
    const lesson = LESSONS[lessonIndex];
    if (options?.clearLessonDone && lesson) {
      for (const item of lesson.tasks) done.delete(lessonIdOfTask(lesson, item));
    }
    const task = lesson.tasks[taskIndex];
    clearLearnAutoTimer();
    const runtime = makeLearnRuntime(lessonIndex, taskIndex, done);
    learnRef.current = runtime;
    orientationRef.current = task.orientation ?? 'w';
    refreshPositionView(options?.animate === true, options?.setupAnimation === true);
    if (runtime.autoMovePending) scheduleLearnAutoFallback(runtime);
    rerender();
  }

  function handleLearnMove(move: { from: string; to: string; promotion?: string }) {
    const st = learnRef.current;
    if (!st || st.status !== 'solving') return;
    const lesson = LESSONS[st.lessonIndex];
    const task = lesson?.tasks[st.taskIndex];
    if (!lesson || !task) return;
    const found = findLegalMove(st.board, move);
    if (!found) return;
    const after = new Chess(st.board.fen());
    try {
      after.move({ from: found.from, to: found.to, promotion: found.promotion });
    } catch {
      return;
    }
    let ok = false;
    if (task.goal === 'check') ok = after.isCheck();
    else if (task.goal === 'mate') ok = after.isCheckmate();
    else if (task.goal === 'stalemate') ok = after.isStalemate();
    else if (task.solutions?.length) {
      for (const san of task.solutions) {
        const expected = expectedMoveOf(st.board.fen(), san);
        if (
          expected &&
          expected.from === found.from &&
          expected.to === found.to &&
          (expected.promotion || undefined) === (found.promotion || undefined)
        ) {
          ok = true;
          break;
        }
      }
    }
    if (!ok) {
      st.status = 'wrong';
      refreshPositionView(false);
      rerender();
      return;
    }

    st.board.move({ from: found.from, to: found.to, promotion: found.promotion });
    st.lastMove = [found.from, found.to];
    st.status = 'solved';
    st.doneTasks.add(lessonIdOfTask(lesson, task));
    playMoveSound(found, st.board, true);

    const allDone = lesson.tasks.every((item) => st.doneTasks.has(lessonIdOfTask(lesson, item)));
    let newlyCompleted = false;
    if (allDone) {
      const s = settingsRef.current;
      if (!s.lessonsCompleted.includes(lesson.id)) {
        persistProgress({ lessonsCompleted: [...s.lessonsCompleted, lesson.id] });
        newlyCompleted = true;
      }
    }
    if (modeRef.current === 'learn') {
      clearTrainingSoundTimer();
      trainingSoundTimerRef.current = window.setTimeout(() => {
        trainingSoundTimerRef.current = null;
        if (modeRef.current === 'learn') soundsRef.current?.play('game-end');
      }, 170);
      if (newlyCompleted) showToast(`Урок пройден: ${lesson.title}`, 'success');
    }
    refreshPositionView(true);
    rerender();
  }

  function handleLearnRetry() {
    const st = learnRef.current;
    const task = currentLearnTask();
    if (!st || !task) return;
    clearLearnAutoTimer();
    const prevFen = st.board.fen();
    st.board = new Chess(task.fen);
    st.lastMove = null;
    st.status = 'solving';
    st.autoMovePending = !!task.autoMove;
    st.hintRevealPending = false;
    const setupAnim = prevFen !== task.fen;
    refreshPositionView(false, setupAnim);
    if (st.autoMovePending) {
      if (setupAnim) scheduleLearnAutoFallback(st);
      else performLearnAutoMove();
    }
    rerender();
  }

  function handleLearnSelectLesson(index: number) {
    const st = learnRef.current;
    if (!st) return;
    if (index < 0 || index >= LESSONS.length || index === st.lessonIndex) return;
    clearTrainingSoundTimer();
    loadLearnTask(index, 0, { animate: false, setupAnimation: true, clearLessonDone: true });
  }

  function handleLearnNext() {
    const st = learnRef.current;
    if (!st || st.status !== 'solved') return;
    const lesson = LESSONS[st.lessonIndex];
    clearTrainingSoundTimer();
    if (st.taskIndex + 1 < lesson.tasks.length) {
      loadLearnTask(st.lessonIndex, st.taskIndex + 1, { animate: false, setupAnimation: true });
    } else if (st.lessonIndex + 1 < LESSONS.length) {
      loadLearnTask(st.lessonIndex + 1, 0, { animate: false, setupAnimation: true });
    }
  }

  function animateModeSwitch() {
    const stage = rootRef.current?.querySelector('.board-stage') as HTMLElement | null;
    if (!stage) return;
    try {
      stage.animate(
        [
          { opacity: 0, transform: 'translate3d(0, 12px, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: MODE_SWITCH_ANIM_MS, easing: MODE_SWITCH_EASE },
      );
    } catch {
      /* ignore */
    }
  }

  // ======================================================================
  // Движки
  // ======================================================================
  function startWorkers() {
    const s = settingsRef.current;
    analysisStateRef.current = 'starting';
    playStateRef.current = 'starting';
    analysisErrorRef.current = '';
    playErrorRef.current = '';
    analysisInfoRef.current = null;
    playInfoRef.current = null;
    const path = s.enginePath || '';
    const playHash = Math.max(64, Math.min(256, Math.floor(s.hashMb / 2)));
    api.startAnalysisEngine(path, s.threads, s.hashMb).catch(() => {});
    api.startPlayEngine(path, playHash).catch(() => {});
    rerender();
  }

  function restartWorkers() {
    api.cancelAnalysis().catch(() => {});
    failedFensRef.current.clear();
    startWorkers();
  }

  function handleAnalysisEngineReady(info: EngineInfo) {
    analysisStateRef.current = 'ready';
    analysisInfoRef.current = info || {};
    analysisErrorRef.current = '';
    const review = reviewRef.current;
    if (review.loaded) {
      if (modeRef.current === 'review' && review.batchRunning) startReviewBatch();
      if (modeRef.current === 'review') requestLive('nav');
    } else if (modeRef.current === 'play') {
      requestLive();
    }
    rerender();
  }

  function handleAnalysisEngineFailed(message: string) {
    analysisStateRef.current = 'failed';
    analysisErrorRef.current = message || 'Не удалось запустить движок.';
    const review = reviewRef.current;
    if (review.batchRunning) {
      review.batchRunning = false;
      review.batchError = true;
      review.batchErrorText = 'Анализ недоступен — проверьте движок';
    }
    rerender();
    showToast(analysisErrorRef.current, 'error');
  }

  function handlePlayEngineReady(info: EngineInfo) {
    playStateRef.current = 'ready';
    playInfoRef.current = info || {};
    playErrorRef.current = '';
    if (playRef.current.engineError) {
      playRef.current.engineError = false;
    }
    ensureEngineTurn();
    rerender();
  }

  function handlePlayEngineFailed(message: string) {
    playStateRef.current = 'failed';
    playErrorRef.current = message || 'Не удалось запустить движок.';
    if (modeRef.current === 'play' && gameModeRef.current === 'stockfish') {
      playRef.current.engineError = true;
    }
    rerender();
    showToast(playErrorRef.current, 'error');
  }

  function handleAnalysisReady(raw: AnalysisResult) {
    const fen = raw.fen;
    if (!fen) return;
    if (raw.failed) {
      failedFensRef.current.add(fen);
    } else {
      cacheRef.current.set(fen, decorateResult(raw, fen));
      failedFensRef.current.delete(fen);
    }
    reclassify(playRef.current.records, fen);
    reclassify(reviewRef.current.records, fen);
    const isCurrent = fen === currentFen();
    // Не спамим перерисовками, пока идёт анимация хода (220 мс).
    if (boardAnimatingRef.current) {
      deferAnalysisFen(fen, { arrows: isCurrent, badge: true, render: true });
      return;
    }
    if (isCurrent) applyArrows();
    applyMoveBadge();
    rerender();
  }

  function handleAnalysisFailed(payload: AnalysisFailedPayload) {
    failedFensRef.current.add(payload.fen);
    const isCurrent = payload.fen === currentFen();
    if (boardAnimatingRef.current) {
      deferAnalysisFen(payload.fen, { arrows: isCurrent, render: isCurrent });
      deferredAnalysisRef.current.toast = {
        text: `Ошибка анализа: ${payload.message}`,
        kind: 'error',
      };
      return;
    }
    if (isCurrent) refreshEvalAndArrows();
    showToast(`Ошибка анализа: ${payload.message}`, 'error');
  }

  function handleBatchProgress(payload: BatchProgressPayload) {
    const review = reviewRef.current;
    if (!review.loaded || payload.batch_id !== review.batchId || !review.batchRunning) return;
    review.batchDone = payload.done;
    review.batchTotal = payload.total;
    if (boardAnimatingRef.current) {
      deferredAnalysisRef.current.needsRender = true;
      return;
    }
    rerender();
  }

  function handleBatchFinished(batchId: number) {
    const review = reviewRef.current;
    if (!review.loaded || batchId !== review.batchId) return;
    review.batchRunning = false;
    if (modeRef.current !== 'review') {
      if (boardAnimatingRef.current) deferredAnalysisRef.current.needsRender = true;
      else rerender();
      return;
    }
    const positions = uniqueInOrder(sessionPositions(review));
    const failed = positions.filter((fen) => !cacheRef.current.has(fen));
    if (failed.length) {
      review.batchError = true;
      review.batchErrorText = `Не удалось оценить ${failed.length} ${pluralRu(failed.length, 'позицию', 'позиции', 'позиций')}`;
    } else {
      review.batchError = false;
      review.batchErrorText = '';
      review.batchDone = positions.length;
      review.batchTotal = positions.length;
    }
    if (boardAnimatingRef.current) deferredAnalysisRef.current.needsRender = true;
    else rerender();
  }

  function handlePlayThinking(requestId: number) {
    if (requestId !== playRef.current.requestId) return;
    playRef.current.thinking = true;
    if (modeRef.current === 'play') rerender();
  }

  function handlePlayMoveReady(payload: PlayMoveReadyPayload) {
    if (gameModeRef.current !== 'stockfish') return;
    const play = playRef.current;
    if (payload.request_id !== play.requestId || play.over) return;
    const board = playBoard();
    if (board.turn() !== engineColor(play)) return;
    const uci = payload.uci || '';
    if (uci.length < 4) return;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    let found: Move | undefined;
    try {
      found = (board.moves({ verbose: true }) as Move[]).find(
        (m) => m.from === from && m.to === to && (m.promotion || undefined) === promotion,
      );
    } catch {
      found = undefined;
    }
    if (!found) return;
    play.thinking = false;
    applyPlayMove(found);
  }

  // ======================================================================
  // Шахматные часы
  // ======================================================================
  /** Списывает прошедшее время с активной стороны; возвращает цвет, у которого упал флаг. */
  function settleActiveClock(now: number): Color | null {
    const play = playRef.current;
    if (play.timeInitialMs <= 0 || !play.clockRunning || play.over) {
      play.lastTickMs = now;
      return null;
    }
    const elapsed = Math.max(0, now - play.lastTickMs);
    play.lastTickMs = now;
    const active = playBoard().turn();
    if (active === 'w') {
      play.whiteMs = Math.max(0, play.whiteMs - elapsed);
      if (play.whiteMs <= 0) {
        play.whiteMs = 0;
        play.clockRunning = false;
        return 'w';
      }
    } else {
      play.blackMs = Math.max(0, play.blackMs - elapsed);
      if (play.blackMs <= 0) {
        play.blackMs = 0;
        play.clockRunning = false;
        return 'b';
      }
    }
    return null;
  }

  function handleFlagFall(flagged: Color, remote = false) {
    const play = playRef.current;
    if (play.over) return;
    const gameKind = gameModeRef.current;
    if (flagged === 'w') play.whiteMs = 0;
    else play.blackMs = 0;
    play.over = true;
    play.thinking = false;
    play.requestId += 1;
    play.clockRunning = false;
    play.timeForfeit = flagged;
    if (gameKind === 'online' && !remote) {
      sendOnlineMessage({ t: 'flag', color: flagged });
    }
    const winner: Color = flagged === 'w' ? 'b' : 'w';
    const result = winner === 'w' ? '1-0' : '0-1';
    play.result = result;
    if (gameKind === 'stockfish' || gameKind === 'online') {
      const won = winner === play.humanColor;
      play.resultKind = won ? 'win' : 'lose';
      play.resultTitle = won ? 'Победа по времени' : 'Поражение по времени';
      const who =
        flagged === play.humanColor
          ? 'Ваше время истекло'
          : gameKind === 'online'
            ? 'Время соперника истекло'
            : 'Время Stockfish истекло';
      play.resultSubtitle = `${who} · ${resultDescription(result)}`;
    } else {
      play.resultKind = 'info';
      play.resultTitle = flagged === 'w' ? 'Время белых истекло' : 'Время чёрных истекло';
      play.resultSubtitle = `Победа ${winner === 'w' ? 'белых' : 'чёрных'} · ${resultDescription(result)}`;
    }
    savePlayedGameToHistory(play, gameKind);
    soundsRef.current?.play('game-end');
    if (modeRef.current === 'play') {
      refreshPositionView(true);
    }
    rerender();
  }

  function tickClock() {
    const play = playRef.current;
    const now = performance.now();
    if (
      phaseRef.current !== 'game' ||
      modeRef.current !== 'play' ||
      play.over ||
      play.engineError ||
      play.timeInitialMs <= 0 ||
      !play.clockRunning ||
      introRef.current !== null
    ) {
      play.lastTickMs = now;
      return;
    }
    const flagged = settleActiveClock(now);
    if (flagged) {
      handleFlagFall(flagged);
      return;
    }
    rerender();
  }

  function engineTiming(play: PlaySession): { moveTime: number; delayCap: number | null } {
    const preset = getTimeControl(play.timeControlId);
    if (preset.category !== 'bullet' && preset.category !== 'blitz') {
      return { moveTime: ENGINE_MOVE_TIME, delayCap: null };
    }
    const remaining = engineColor(play) === 'w' ? play.whiteMs : play.blackMs;
    return {
      moveTime: scaledEngineMoveTime(preset.category, remaining, ENGINE_MOVE_TIME),
      delayCap: scaledEngineDelayCap(preset.category, remaining),
    };
  }

  // ======================================================================
  // Игровой режим
  // ======================================================================
  function ensureEngineTurn() {
    if (gameModeRef.current !== 'stockfish') return;
    if (phaseRef.current === 'start') return;
    // Если игрок выбрал чёрные на стартовом экране, первый ход Stockfish
    // делается только после завершения анимации выезда доски.
    if (pendingFirstEngineMoveRef.current) return;
    const play = playRef.current;
    if (play.over || play.engineError || play.thinking) return;
    if (playStateRef.current !== 'ready') return;
    const board = playBoard();
    if (board.turn() === engineColor(play) && getOutcomeClaimDraw(board) === null) {
      requestEngineMove();
    }
  }

  function requestEngineMove() {
    if (gameModeRef.current !== 'stockfish') return;
    const play = playRef.current;
    if (play.over || play.engineError || playStateRef.current !== 'ready') return;
    const board = playBoard();
    if (board.turn() !== engineColor(play)) return;
    play.thinking = true;
    play.requestId += 1;
    const timing = engineTiming(play);
    api
      .requestPlayMove(
        play.requestId,
        board.fen(),
        settingsRef.current.elo,
        timing.moveTime,
        timing.delayCap,
      )
      .catch(() => {});
    if (modeRef.current === 'play') {
      refreshBoard(true);
      rerender();
    }
  }

  function playMoveSound(move: Move, afterBoard: Chess, humanMoved: boolean) {
    if (!settingsRef.current.sound) return;
    const sounds = soundsRef.current;
    if (!sounds) return;
    const flags = move.flags || '';
    let base: string;
    if (/[kq]/.test(flags)) base = 'castle';
    else if (move.promotion) base = 'promote';
    else if (/[ce]/.test(flags)) base = 'capture';
    else if (afterBoard.isCheck()) base = 'move-check';
    else base = humanMoved ? 'move-self' : 'move-opponent';
    sounds.play(base);

    const isCheck = afterBoard.isCheck();
    if (isCheck && base !== 'move-check') {
      window.setTimeout(() => soundsRef.current?.play('move-check'), 90);
    }
    if (getOutcomeClaimDraw(afterBoard) !== null) {
      window.setTimeout(() => soundsRef.current?.play('game-end'), isCheck ? 190 : 170);
    }
  }

  function fillPlayResult(board: Chess) {
    const play = playRef.current;
    const gameKind = gameModeRef.current;
    const outcome = getOutcomeClaimDraw(board);
    play.over = true;
    play.thinking = false;
    play.requestId += 1;
    play.clockRunning = false;
    play.lastTickMs = performance.now();
    let title: string;
    let subtitle: string;
    let kind: PlaySession['resultKind'];
    let result: string;
    if (!outcome) {
      title = 'Партия завершена';
      subtitle = '';
      kind = 'info';
      result = '*';
    } else {
      const termText = terminationText(outcome.termination || '');
      if (outcome.winner === null) {
        result = '1/2-1/2';
        title = 'Ничья';
        kind = 'draw';
        subtitle = `${resultDescription(result)} · ${termText}`;
      } else {
        result = outcome.winner === 'w' ? '1-0' : '0-1';
        if (gameKind === 'local') {
          kind = 'info';
          if (outcome.termination === 'CHECKMATE') {
            title = outcome.winner === 'w' ? 'Мат! Победа белых' : 'Мат! Победа чёрных';
          } else {
            title = outcome.winner === 'w' ? 'Победа белых' : 'Победа чёрных';
          }
        } else if (gameKind === 'online') {
          const won = outcome.winner === play.humanColor;
          kind = won ? 'win' : 'lose';
          if (outcome.termination === 'CHECKMATE') {
            title = won ? 'Мат! Вы победили' : 'Мат. Победил соперник';
          } else {
            title = won ? 'Вы победили' : 'Победил соперник';
          }
        } else {
          const won = outcome.winner === play.humanColor;
          kind = won ? 'win' : 'lose';
          if (outcome.termination === 'CHECKMATE') {
            title = won ? 'Мат! Вы победили' : 'Мат. Победил Stockfish';
          } else {
            title = won ? 'Вы победили' : 'Победил Stockfish';
          }
        }
        subtitle = `${termText} · ${resultDescription(result)}`;
      }
    }
    play.result = result;
    play.resultTitle = title;
    play.resultSubtitle = subtitle;
    play.resultKind = kind;
    savePlayedGameToHistory(play, gameKind);
  }

  function finishPlay(board: Chess) {
    fillPlayResult(board);
    if (modeRef.current === 'play') {
      refreshPositionView(true);
      rerender();
    }
  }

  function sendOnlineMessage(message: OnlineMessage) {
    onlineConnRef.current?.send(message);
  }

  function scheduleLocalAutoRotate() {
    if (gameModeRef.current !== 'local' || !localAutoRotateRef.current) return;
    if (phaseRef.current !== 'game' || modeRef.current !== 'play') return;
    if (autoRotateTimerRef.current !== null) {
      window.clearTimeout(autoRotateTimerRef.current);
      autoRotateTimerRef.current = null;
    }
    const token = autoRotateTokenRef.current + 1;
    autoRotateTokenRef.current = token;
    autoRotateTimerRef.current = window.setTimeout(() => {
      autoRotateTimerRef.current = null;
      if (token !== autoRotateTokenRef.current) return;
      if (gameModeRef.current !== 'local' || !localAutoRotateRef.current) return;
      if (phaseRef.current !== 'game' || modeRef.current !== 'play') return;
      if (playRef.current.over) return;
      const next = oppositeColor(orientationRef.current);
      if (autoRotateDoneTimerRef.current !== null) {
        window.clearTimeout(autoRotateDoneTimerRef.current);
        autoRotateDoneTimerRef.current = null;
      }
      let completed = false;
      const finishRotate = () => {
        if (completed) return;
        completed = true;
        if (autoRotateDoneTimerRef.current !== null) {
          window.clearTimeout(autoRotateDoneTimerRef.current);
          autoRotateDoneTimerRef.current = null;
        }
        if (token !== autoRotateTokenRef.current) return;
        autoRotateSpinRef.current = false;
        orientationRef.current = next;
        if (gameModeRef.current === 'local' && phaseRef.current === 'game' && modeRef.current === 'play') {
          applyMoveBadge();
          applyArrows();
          rerender();
        }
      };
      autoRotateDoneTimerRef.current = window.setTimeout(() => {
        autoRotateDoneTimerRef.current = null;
        finishRotate();
      }, AUTO_ROTATE_SPIN_MS + 80);
      autoRotateSpinRef.current = true;
      boardRef.current?.spinTo(next, AUTO_ROTATE_SPIN_MS, finishRotate);
    }, AUTO_ROTATE_DELAY_MS);
  }

  function applyOnlineRemoteMove(move: { from: string; to: string; promotion?: string }, whiteMs: number, blackMs: number) {
    if (gameModeRef.current !== 'online' || !onlineActiveRef.current) return;
    const play = playRef.current;
    if (play.over) return;
    const board = playBoard();
    if (board.turn() === play.humanColor) return;
    const found = findLegalMove(board, move);
    if (!found) return;
    const now = performance.now();
    const record = makeRecord(board, found);
    board.move({ from: found.from, to: found.to, promotion: found.promotion });
    play.records.push(record);
    movesVersionRef.current += 1;
    play.requestId += 1;
    play.thinking = false;
    if (play.timeInitialMs > 0) {
      if (Number.isFinite(whiteMs) && Number.isFinite(blackMs)) {
        play.whiteMs = Math.max(0, whiteMs);
        play.blackMs = Math.max(0, blackMs);
      }
      play.lastTickMs = now;
    }
    play.over = getOutcomeClaimDraw(board) !== null;
    seedTerminalFen(record.fenAfter);
    reclassify(play.records, record.fenBefore);
    reclassify(play.records, record.fenAfter);
    if (modeRef.current === 'play') {
      playMoveSound(found, board, false);
      requestLive();
    }
    if (play.over) {
      if (modeRef.current === 'play') finishPlay(board);
      else {
        fillPlayResult(board);
        rerender();
      }
      return;
    }
    if (modeRef.current === 'play') {
      refreshBoard(true);
      applyMoveBadge();
      refreshEvalAndArrows();
    }
  }

  function applyPlayMove(move: Move) {
    const play = playRef.current;
    const gameKind = gameModeRef.current;
    const now = performance.now();
    if (play.timeInitialMs > 0) {
      const flagged = settleActiveClock(now);
      if (flagged) {
        handleFlagFall(flagged);
        return;
      }
    }
    const board = playBoard();
    const humanMoved = board.turn() === play.humanColor;
    const record = makeRecord(board, move);
    board.move({ from: move.from, to: move.to, promotion: move.promotion });
    play.records.push(record);
    movesVersionRef.current += 1;
    play.requestId += 1;
    play.thinking = false;
    if (play.timeInitialMs > 0) {
      if (record.turnBefore === 'w') play.whiteMs += play.timeIncrementMs;
      else play.blackMs += play.timeIncrementMs;
      play.lastTickMs = now;
    }
    play.over = getOutcomeClaimDraw(board) !== null;
    if (gameKind === 'online') {
      sendOnlineMessage({
        t: 'move',
        from: record.from,
        to: record.to,
        ...(record.promotion ? { promotion: record.promotion } : {}),
        whiteMs: play.whiteMs,
        blackMs: play.blackMs,
      });
    }
    // Терминальную позицию проверяем только для нового FEN, а не для всей истории.
    seedTerminalFen(record.fenAfter);
    // Пересчитываем классификацию только нового хода (позиции до/после него).
    reclassify(play.records, record.fenBefore);
    reclassify(play.records, record.fenAfter);

    if (modeRef.current === 'play') {
      playMoveSound(move, board, humanMoved);
      requestLive();
    }

    if (play.over) {
      if (modeRef.current === 'play') finishPlay(board);
      else {
        fillPlayResult(board);
        rerender();
      }
      return;
    }

    if (modeRef.current === 'play') {
      refreshBoard(true);
      applyMoveBadge();
      refreshEvalAndArrows();
    }
    if (gameKind === 'local') {
      scheduleLocalAutoRotate();
    } else if (gameKind === 'stockfish' && board.turn() === engineColor(play)) {
      requestEngineMove();
    }
  }

  function handleBoardMoveRequested(move: { from: string; to: string; promotion?: string }) {
    if (undoAnimatingRef.current) return;
    if (modeRef.current === 'puzzles') {
      handlePuzzleMove(move);
      return;
    }
    if (modeRef.current === 'learn') {
      handleLearnMove(move);
      return;
    }
    if (modeRef.current !== 'play') return;
    const play = playRef.current;
    if (play.over || play.thinking) return;
    const gameKind = gameModeRef.current;
    if (gameKind === 'stockfish' && play.engineError) return;
    if (gameKind === 'online') {
      if (!onlineActiveRef.current || onlineStatusRef.current !== 'connected') return;
    }
    if (autoRotateSpinRef.current && gameKind === 'local') return;
    const board = playBoard();
    if (gameKind !== 'local' && board.turn() !== play.humanColor) return;
    let found: Move | undefined;
    try {
      found = (board.moves({ verbose: true }) as Move[]).find(
        (m) =>
          m.from === move.from &&
          m.to === move.to &&
          (m.promotion || undefined) === (move.promotion || undefined),
      );
    } catch {
      found = undefined;
    }
    if (!found) return;
    applyPlayMove(found);
  }

  function handleBoardAnimationFinished() {
    if (undoAnimatingRef.current) {
      undoAnimatingRef.current = false;
      if (modeRef.current === 'play') {
        refreshBoard(false);
        applyMoveBadge();
        applyArrows();
        rerender();
        ensureEngineTurn();
      } else if (modeRef.current === 'puzzles') {
        refreshPositionView(false);
        rerender();
      }
    }
    // «Обучение»: после плавной расстановки выполняем автоход (двойной ход
    // пешки), а после его анимации показываем стрелку-подсказку.
    if (modeRef.current === 'learn') {
      const lst = learnRef.current;
      if (lst?.autoMovePending) {
        finishBoardAnimationWindow();
        performLearnAutoMove();
        flushPendingFirstEngineMove();
        return;
      }
      if (lst?.hintRevealPending) {
        finishBoardAnimationWindow();
        revealLearnHint();
        flushPendingFirstEngineMove();
        return;
      }
    }
    // Анимация завершена — применяем накопленные результаты анализа одним разом.
    finishBoardAnimationWindow();
    // После расстановки фигур (реванш / новая партия) запускаем отложенный
    // первый ход Stockfish, если игрок выбрал чёрные.
    flushPendingFirstEngineMove();
  }

  function newPlayGame(options?: { rematch?: boolean }) {
    if (exitingStartRef.current) return;
    if (gameModeRef.current === 'online') return;
    clearLocalRotateTimers();
    boardRef.current?.cancelSpin?.();

    if (gameModeRef.current === 'local') {
      const settings = settingsRef.current;
      const previousLocal = playRef.current;
      const rematch = options?.rematch === true;
      const wasStartLocal = phaseRef.current === 'start';
      const reviewLocal = reviewRef.current;
      if (reviewLocal.batchRunning) {
        reviewLocal.batchRunning = false;
        reviewLocal.batchId = 0;
        api.cancelAnalysis().catch(() => {});
      }
      setModeBoth('play');
      undoAnimatingRef.current = false;
      boardRef.current?.cancelAnimation();
      const tc = getTimeControl(rematch ? previousLocal.timeControlId : settings.timeControl);
      const session = newPlaySession('w', 0);
      session.timeControlId = tc.id;
      session.timeInitialMs = tc.initialSec * 1000;
      session.timeIncrementMs = tc.incrementSec * 1000;
      session.whiteMs = session.timeInitialMs;
      session.blackMs = session.timeInitialMs;
      session.clockRunning = session.timeInitialMs > 0;
      session.lastTickMs = performance.now();
      playRef.current = session;
      movesVersionRef.current += 1;
      playChessRef.current = new Chess();
      orientationRef.current = 'w';
      boardRef.current?.clearUserMarks();
      pendingFirstEngineMoveRef.current = false;
      pendingBoardSyncRef.current = { animate: false };
      if (wasStartLocal) startIntro();
      else refreshAll(true);
      soundsRef.current?.play('game-start');
      rerender();
      return;
    }

    const settings = settingsRef.current;
    const previous = playRef.current;
    const rematch = options?.rematch === true;
    const wasStart = phaseRef.current === 'start';
    const previousFen = wasStart ? START_FEN : playBoard().fen();
    const previousOrientation = orientationRef.current;
    let human: Color;
    if (rematch) {
      human = previous.humanColor;
    } else {
      const side = settings.humanColor;
      if (side === 'white') human = 'w';
      else if (side === 'black') human = 'b';
      else human = Math.random() < 0.5 ? 'w' : 'b';
    }
    const elo = rematch ? previous.elo : settings.elo;

    const review = reviewRef.current;
    if (review.batchRunning) {
      review.batchRunning = false;
      review.batchId = 0;
      api.cancelAnalysis().catch(() => {});
    }
    setModeBoth('play');
    undoAnimatingRef.current = false;
    boardRef.current?.cancelAnimation();
    const tc = getTimeControl(rematch ? previous.timeControlId : settings.timeControl);
    const session = newPlaySession(human, elo);
    session.timeControlId = tc.id;
    session.timeInitialMs = tc.initialSec * 1000;
    session.timeIncrementMs = tc.incrementSec * 1000;
    session.whiteMs = session.timeInitialMs;
    session.blackMs = session.timeInitialMs;
    session.clockRunning = session.timeInitialMs > 0;
    session.lastTickMs = performance.now();
    playRef.current = session;
    movesVersionRef.current += 1;
    playChessRef.current = new Chess();
    // Новая партия всегда стартует активной: сбрасываем все блокирующие флаги.
    playRef.current.over = false;
    playRef.current.thinking = false;
    playRef.current.requestId += 1;
    orientationRef.current = human;
    boardRef.current?.clearUserMarks();

    if (wasStart) {
      pendingFirstEngineMoveRef.current = human === 'b';
      // Доска может ещё не быть смонтирована (BoardArea измеряет размеры
      // в useEffect), поэтому обязательно ставим отложенную синхронизацию.
      pendingBoardSyncRef.current = { animate: false };
      startIntro();
    } else {
      const setupAnimates = previousFen !== START_FEN || previousOrientation !== human;
      // Если идёт анимация расстановки и игрок за чёрных — Stockfish ходит
      // первым сразу после её завершения, а не поверх анимации.
      pendingFirstEngineMoveRef.current = human === 'b' && setupAnimates;
      pendingBoardSyncRef.current = { animate: false };
      refreshAll(true);
    }
    soundsRef.current?.play('game-start');

    if (playStateRef.current === 'failed') {
      pendingFirstEngineMoveRef.current = false;
      playRef.current.engineError = true;
      rerender();
      return;
    }
    requestLive();
    if (!pendingFirstEngineMoveRef.current) ensureEngineTurn();
    rerender();
  }

  function finalizeStartExit() {
    if (!exitingStartRef.current) return;
    exitingStartRef.current = false;
    startExitRef.current = null;
    setStartExitNonce(null);
    setModeBoth('play');
    sidebarVisibleRef.current = true;
    setSidebarVisible(true);
    setBoardGeom({ left: 0, size: 0 });
    goPhase('start');
    rerender();
  }

  /** Возврат на центральный стартовый экран настройки матча. */
  function returnToStartScreen() {
    if (phaseRef.current === 'start' || exitingStartRef.current) return;
    setBannerExit(null);
    clearIntroTimers();
    const info = introRef.current;
    if (info) info.finished = true;
    introRef.current = null;
    setIntro(null);
    undoAnimatingRef.current = false;
    pendingFirstEngineMoveRef.current = false;
    pendingBoardSyncRef.current = null;
    if (boardAnimTimerRef.current !== null) {
      window.clearTimeout(boardAnimTimerRef.current);
      boardAnimTimerRef.current = null;
    }
    boardAnimatingRef.current = false;
    deferredAnalysisRef.current = {
      fens: new Set<string>(),
      arrowsCurrent: false,
      needsBadge: false,
      needsRender: false,
      toast: null,
    };
    clearLocalRotateTimers();
    boardRef.current?.cancelSpin?.();
    boardRef.current?.cancelAnimation();
    const play = playRef.current;
    play.clockRunning = false;
    play.thinking = false;
    play.requestId += 1;
    // Сначала проигрываем обратную анимацию, оставляя игровое поле на месте;
    // на стартовый экран переключаемся только после её завершения.
    exitingStartRef.current = true;
    setStartExitNonce(Date.now());
  }

  function finishOnlineResign(resigner: Color) {
    const play = playRef.current;
    if (play.over) return;
    play.over = true;
    play.thinking = false;
    play.requestId += 1;
    play.clockRunning = false;
    play.lastTickMs = performance.now();
    play.timeForfeit = null;
    const winner = oppositeColor(resigner);
    const result = winner === 'w' ? '1-0' : '0-1';
    const won = winner === play.humanColor;
    play.result = result;
    play.resultKind = won ? 'win' : 'lose';
    play.resultTitle = won ? 'Соперник сдался' : 'Вы сдались';
    play.resultSubtitle = `${resultDescription(result)} · Победа ${winner === 'w' ? 'белых' : 'чёрных'}`;
    savePlayedGameToHistory(play, 'online');
    soundsRef.current?.play('game-end');
    if (modeRef.current === 'play') {
      refreshPositionView(true);
      rerender();
    }
  }

  function finishOnlineDraw() {
    const play = playRef.current;
    if (play.over) return;
    play.over = true;
    play.thinking = false;
    play.requestId += 1;
    play.clockRunning = false;
    play.lastTickMs = performance.now();
    play.timeForfeit = null;
    play.result = '1/2-1/2';
    play.resultKind = 'draw';
    play.resultTitle = 'Ничья';
    play.resultSubtitle = 'По договорённости · 1/2-1/2';
    savePlayedGameToHistory(play, 'online');
    soundsRef.current?.play('game-end');
    if (modeRef.current === 'play') {
      refreshPositionView(true);
      rerender();
    }
  }

  function finishLocalResign(resigner: Color) {
    const play = playRef.current;
    if (play.over) return;
    play.over = true;
    play.thinking = false;
    play.requestId += 1;
    play.clockRunning = false;
    play.lastTickMs = performance.now();
    play.timeForfeit = null;
    const winner = oppositeColor(resigner);
    const result = winner === 'w' ? '1-0' : '0-1';
    play.result = result;
    play.resultKind = 'info';
    play.resultTitle = resigner === 'w' ? 'Сдались белые' : 'Сдались чёрные';
    play.resultSubtitle = `Победа ${winner === 'w' ? 'белых' : 'чёрных'} · ${resultDescription(result)}`;
    savePlayedGameToHistory(play, 'local');
    soundsRef.current?.play('game-end');
    refreshPositionView(true);
    rerender();
  }

  function onResign() {
    if (phaseRef.current !== 'game') return;
    const play = playRef.current;
    if (modeRef.current !== 'play' || play.over) return;
    const gameKind = gameModeRef.current;
    if (gameKind === 'online') {
      if (!onlineActiveRef.current) return;
      sendOnlineMessage({ t: 'resign', color: play.humanColor });
      finishOnlineResign(play.humanColor);
      return;
    }
    if (gameKind === 'local') {
      finishLocalResign(playBoard().turn());
      return;
    }
    if (play.engineError) return;
    undoAnimatingRef.current = false;
    boardRef.current?.cancelAnimation();
    play.over = true;
    play.thinking = false;
    play.requestId += 1;
    play.clockRunning = false;
    play.lastTickMs = performance.now();
    const lost = play.humanColor === 'w' ? '0-1' : '1-0';
    play.result = lost;
    play.resultKind = 'lose';
    play.resultTitle = 'Вы сдались';
    play.resultSubtitle = `${resultDescription(lost)}. Stockfish (${play.elo} ELO) засчитана победа — партию можно разобрать и найти решающие ошибки.`;
    savePlayedGameToHistory(play, 'stockfish');
    soundsRef.current?.play('game-end');
    refreshPositionView();
    rerender();
  }

  function onUndo() {
    if (phaseRef.current !== 'game') return;
    const gameKind = gameModeRef.current;
    if (gameKind !== 'stockfish' && gameKind !== 'local') return;
    const play = playRef.current;
    if (modeRef.current !== 'play' || !play.records.length || undoAnimatingRef.current) return;
    if (play.timeForfeit) return;
    if (gameKind === 'local') {
      clearLocalRotateTimers();
      boardRef.current?.cancelSpin?.();
      autoRotateSpinRef.current = false;
    }
    const board = playBoard();
    let remove: number;
    if (gameKind === 'local') {
      // В hotseat откатываем ровно один полуход, чтобы вернуть ход
      // текущей стороне, а не пару ходов «игрок + бот».
      remove = 1;
    } else if (board.turn() === play.humanColor) {
      remove = play.records.length >= 2 ? 2 : 1;
    } else {
      remove = 1;
    }
    remove = Math.min(remove, play.records.length);
    const undone = play.records.slice(play.records.length - remove);

    play.requestId += 1;
    play.thinking = false;
    play.records.splice(play.records.length - remove, remove);
    movesVersionRef.current += 1;
    for (let i = 0; i < remove; i++) {
      try {
        board.undo();
      } catch {
        break;
      }
    }

    play.over = false;
    play.result = null;
    play.resultTitle = '';
    play.resultSubtitle = '';
    play.resultKind = 'info';
    if (lastSavedPlayRef.current === play) lastSavedPlayRef.current = null;
    if (play.timeInitialMs > 0) {
      play.clockRunning = true;
      play.lastTickMs = performance.now();
    }

    const stages = buildUndoAnimationStages(undone);
    const targetBoard = playBoard();
    if (gameKind === 'local') {
      // После отката доска сразу смотрит на сторону, которой предстоит ходить.
      orientationRef.current = targetBoard.turn() as Color;
    }
    const last: [string, string] | null = play.records.length
      ? [play.records[play.records.length - 1].from, play.records[play.records.length - 1].to]
      : null;

    if (stages.length && boardRef.current) {
      undoAnimatingRef.current = true;
      beginBoardAnimationWindow();
      applyMoveBadge();
      boardRef.current.animateUndo(targetBoard.fen(), last, stages, orientationRef.current, 200);
      refreshEvalAndArrows();
    } else {
      refreshPositionView(false);
    }
    rerender();
    requestLive();
    showToast('Ход отменён', 'info');
    if (!undoAnimatingRef.current) {
      ensureEngineTurn();
      rerender();
    }
  }

  // ======================================================================
  // Онлайн-комната (P2P), мини-чат, реакции, ничья и реванш
  // ======================================================================
  function failGuestJoin(message: string) {
    clearOnlineTimers();
    try {
      onlineConnRef.current?.leave();
    } catch {
      /* ignore */
    }
    onlineConnRef.current = null;
    onlinePeerIdRef.current = null;
    onlineActiveRef.current = false;
    setOnlineStatusBoth('error');
    setOnlineErrorBoth(message);
    rerender();
  }

  function copyOnlineCode() {
    const code = onlineRoomCodeRef.current;
    if (!code) return;
    const markCopied = () => {
      setOnlineCopied(true);
      if (onlineCopiedTimerRef.current !== null) window.clearTimeout(onlineCopiedTimerRef.current);
      onlineCopiedTimerRef.current = window.setTimeout(() => {
        onlineCopiedTimerRef.current = null;
        setOnlineCopied(false);
      }, 1800);
    };
    const fallbackCopy = () => {
      try {
        const area = document.createElement('textarea');
        area.value = code;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
        markCopied();
        showToast('Код комнаты скопирован', 'success');
      } catch {
        showToast('Не удалось скопировать код — выделите его вручную', 'warning');
      }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(code)
        .then(() => {
          markCopied();
          showToast('Код комнаты скопирован', 'success');
        })
        .catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    rerender();
  }

  function startOnlineMatch() {
    const tc = getTimeControl(onlineConfigRef.current.timeControl);
    const localColor = onlineLocalColorRef.current;
    const review = reviewRef.current;
    if (review.batchRunning) {
      review.batchRunning = false;
      review.batchId = 0;
      api.cancelAnalysis().catch(() => {});
    }
    setModeBoth('play');
    undoAnimatingRef.current = false;
    clearLocalRotateTimers();
    boardRef.current?.cancelSpin?.();
    boardRef.current?.cancelAnimation();
    const session = newPlaySession(localColor, 0);
    session.timeControlId = tc.id;
    session.timeInitialMs = tc.initialSec * 1000;
    session.timeIncrementMs = tc.incrementSec * 1000;
    session.whiteMs = session.timeInitialMs;
    session.blackMs = session.timeInitialMs;
    session.clockRunning = session.timeInitialMs > 0;
    session.lastTickMs = performance.now();
    playRef.current = session;
    movesVersionRef.current += 1;
    playChessRef.current = new Chess();
    orientationRef.current = localColor;
    boardRef.current?.clearUserMarks();
    pendingFirstEngineMoveRef.current = false;
    pendingBoardSyncRef.current = { animate: false };
    resetOnlineNotices();
    setChatOpenBoth(false);
    setChatMessages([]);
    unreadChatRef.current = 0;
    setUnreadChat(0);
    clearReactionTimers();
    setBannerExit(null);
    if (phaseRef.current === 'start') startIntro();
    else refreshAll(true);
    soundsRef.current?.play('game-start');
    rerender();
  }

  function startOnlineRematch() {
    clearLocalRotateTimers();
    boardRef.current?.cancelSpin?.();
    boardRef.current?.cancelAnimation();
    const tc = getTimeControl(onlineConfigRef.current.timeControl);
    const localColor = onlineLocalColorRef.current;
    const session = newPlaySession(localColor, 0);
    session.timeControlId = tc.id;
    session.timeInitialMs = tc.initialSec * 1000;
    session.timeIncrementMs = tc.incrementSec * 1000;
    session.whiteMs = session.timeInitialMs;
    session.blackMs = session.timeInitialMs;
    session.clockRunning = session.timeInitialMs > 0;
    session.lastTickMs = performance.now();
    playRef.current = session;
    movesVersionRef.current += 1;
    playChessRef.current = new Chess();
    setModeBoth('play');
    undoAnimatingRef.current = false;
    orientationRef.current = localColor;
    boardRef.current?.clearUserMarks();
    pendingFirstEngineMoveRef.current = false;
    pendingBoardSyncRef.current = { animate: false };
    resetOnlineNotices();
    clearReactionTimers();
    setBannerExit(null);
    refreshAll(true);
    soundsRef.current?.play('game-start');
    rerender();
  }

  function handleOnlinePeerJoin(peerId: string) {
    const role = onlineRoleRef.current;
    if (!role) return;
    if (onlineActiveRef.current || onlineStatusRef.current === 'connected') return;
    if (onlinePeerIdRef.current && onlinePeerIdRef.current !== peerId) return;
    if (onlinePeerIdRef.current === peerId && onlineStatusRef.current === 'connecting') return;
    onlinePeerIdRef.current = peerId;
    setOnlineStatusBoth('connecting');
    if (role === 'host') {
      if (onlineHandshakeTimerRef.current !== null) {
        window.clearTimeout(onlineHandshakeTimerRef.current);
        onlineHandshakeTimerRef.current = null;
      }
      sendOnlineMessage({
        t: 'hello',
        side: onlineConfigRef.current.hostColor,
        timeControl: onlineConfigRef.current.timeControl,
      });
      onlineHandshakeTimerRef.current = window.setTimeout(() => {
        onlineHandshakeTimerRef.current = null;
        if (onlineRoleRef.current === 'host' && onlineStatusRef.current === 'connecting') {
          onlinePeerIdRef.current = null;
          setOnlineStatusBoth('waiting');
          showToast('Не удалось завершить подключение. Ожидание друга…', 'warning');
        }
      }, ONLINE_HANDSHAKE_TIMEOUT_MS);
    } else {
      if (onlineJoinTimerRef.current !== null) {
        window.clearTimeout(onlineJoinTimerRef.current);
        onlineJoinTimerRef.current = null;
      }
      if (onlineHandshakeTimerRef.current !== null) {
        window.clearTimeout(onlineHandshakeTimerRef.current);
        onlineHandshakeTimerRef.current = null;
      }
      onlineHandshakeTimerRef.current = window.setTimeout(() => {
        onlineHandshakeTimerRef.current = null;
        if (onlineRoleRef.current === 'guest' && onlineStatusRef.current === 'connecting') {
          failGuestJoin('Не удалось синхронизироваться с другом. Попробуйте подключиться ещё раз.');
        }
      }, ONLINE_HANDSHAKE_TIMEOUT_MS);
    }
  }

  function handleOnlinePeerLeave(peerId: string) {
    if (onlinePeerIdRef.current && onlinePeerIdRef.current !== peerId) return;
    onlinePeerIdRef.current = null;
    onlineActiveRef.current = false;
    resetOnlineNotices();
    const role = onlineRoleRef.current;
    if (phaseRef.current === 'game') {
      setOnlineStatusBoth('disconnected');
      showToast('Соперник отключился', 'warning');
    } else if (role === 'host') {
      setOnlineStatusBoth('waiting');
      showToast('Друг отключился. Ожидание подключения…', 'info');
    } else if (role === 'guest') {
      failGuestJoin('Соединение с комнатой потеряно. Попробуйте подключиться снова.');
      return;
    }
    rerender();
  }

  function addReactionBurst(emoji: string, color: Color) {
    const id = reactionIdRef.current + 1;
    reactionIdRef.current = id;
    setReactions((prev) => [...prev.slice(-11), { id, emoji, color }]);
    const timer = window.setTimeout(() => {
      reactionTimersRef.current.delete(id);
      setReactions((prev) => prev.filter((item) => item.id !== id));
    }, REACTION_LIFETIME_MS + 60);
    reactionTimersRef.current.set(id, timer);
  }

  function sendChatMessage(text: string) {
    if (gameModeRef.current !== 'online' || !onlineActiveRef.current || onlineStatusRef.current !== 'connected') {
      return;
    }
    const trimmed = text.trim().slice(0, 240);
    if (!trimmed) return;
    const id = `me-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ts = Date.now();
    setChatMessages((prev) => [...prev.slice(-99), { id, from: 'me', text: trimmed, ts }]);
    sendOnlineMessage({ t: 'chat', id, text: trimmed, ts });
  }

  function sendReaction(emoji: string) {
    if (!QUICK_REACTION_SET.has(emoji)) return;
    if (gameModeRef.current !== 'online' || !onlineActiveRef.current || onlineStatusRef.current !== 'connected') {
      return;
    }
    addReactionBurst(emoji, playRef.current.humanColor);
    sendOnlineMessage({ t: 'reaction', id: `r-${Date.now()}-${Math.random()}`, emoji });
  }

  function handleOnlineMessage(message: OnlineMessage, peerId: string) {
    const role = onlineRoleRef.current;
    if (!message || typeof message !== 'object') return;
    if (message.t === 'hello') {
      if (role !== 'guest') return;
      const hostColor: Color = message.side === 'b' ? 'b' : 'w';
      onlineLocalColorRef.current = oppositeColor(hostColor);
      onlineConfigRef.current = {
        hostColor,
        timeControl: normalizeTimeControlId(message.timeControl),
      };
      onlinePeerIdRef.current = peerId;
      clearOnlineTimers();
      sendOnlineMessage({ t: 'welcome' });
      onlineActiveRef.current = true;
      setOnlineStatusBoth('connected');
      startOnlineMatch();
      return;
    }
    if (message.t === 'welcome') {
      if (role !== 'host') return;
      onlineLocalColorRef.current = onlineConfigRef.current.hostColor;
      onlinePeerIdRef.current = peerId;
      clearOnlineTimers();
      onlineActiveRef.current = true;
      setOnlineStatusBoth('connected');
      startOnlineMatch();
      return;
    }
    if (!onlineActiveRef.current) return;
    const play = playRef.current;
    switch (message.t) {
      case 'move':
        if (typeof message.from !== 'string' || typeof message.to !== 'string') return;
        applyOnlineRemoteMove(
          {
            from: message.from,
            to: message.to,
            ...(typeof message.promotion === 'string' ? { promotion: message.promotion } : {}),
          },
          Number(message.whiteMs),
          Number(message.blackMs),
        );
        return;
      case 'drawOffer':
        if (play.over) return;
        setIncomingDrawBoth(true);
        playChatNotify();
        return;
      case 'drawAccept':
        if (play.over) return;
        setIncomingDrawBoth(false);
        setDrawPendingBoth(false);
        finishOnlineDraw();
        return;
      case 'drawDecline':
        if (!drawPendingRef.current) return;
        setDrawPendingBoth(false);
        showToast('Соперник отклонил предложение ничьей', 'info');
        return;
      case 'resign':
        if (play.over) return;
        finishOnlineResign(message.color === 'b' ? 'b' : 'w');
        return;
      case 'flag':
        if (play.over) return;
        handleFlagFall(message.color === 'b' ? 'b' : 'w', true);
        return;
      case 'rematchOffer':
        if (!play.over) return;
        setIncomingRematchBoth(true);
        playChatNotify();
        return;
      case 'rematchAccept':
        if (!play.over) return;
        setIncomingRematchBoth(false);
        setRematchPendingBoth(false);
        startOnlineRematch();
        return;
      case 'rematchDecline':
        if (!rematchPendingRef.current) return;
        setRematchPendingBoth(false);
        showToast('Соперник отклонил реванш', 'info');
        return;
      case 'chat': {
        if (typeof message.text !== 'string') return;
        const text = message.text.trim().slice(0, 240);
        if (!text) return;
        const id =
          typeof message.id === 'string' && message.id
            ? message.id
            : `them-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const ts = typeof message.ts === 'number' ? message.ts : Date.now();
        setChatMessages((prev) => [...prev.slice(-99), { id, from: 'them', text, ts }]);
        if (!chatOpenRef.current) {
          const next = unreadChatRef.current + 1;
          unreadChatRef.current = next;
          setUnreadChat(next);
          playChatNotify();
        }
        return;
      }
      case 'reaction': {
        if (typeof message.emoji !== 'string' || !QUICK_REACTION_SET.has(message.emoji)) return;
        addReactionBurst(message.emoji, oppositeColor(play.humanColor));
        return;
      }
    }
  }

  function createOnlineRoom() {
    if (gameModeRef.current !== 'online' || exitingStartRef.current) return;
    leaveOnlineRoom(true);
    const code = generateRoomCode();
    const pref = onlineSideRef.current;
    const hostColor: Color =
      pref === 'white' ? 'w' : pref === 'black' ? 'b' : Math.random() < 0.5 ? 'w' : 'b';
    onlineConfigRef.current = {
      hostColor,
      timeControl: normalizeTimeControlId(settingsRef.current.timeControl),
    };
    onlineLocalColorRef.current = hostColor;
    setOnlineRoomCodeBoth(code);
    setOnlineRoleBoth('host');
    setOnlineErrorBoth('');
    setOnlineStatusBoth('waiting');
    setOnlineCopied(false);
    try {
      onlineConnRef.current = connectOnlineRoom(code, {
        onPeerJoin: (id) => onlineHandlersRef.current.onPeerJoin?.(id),
        onPeerLeave: (id) => onlineHandlersRef.current.onPeerLeave?.(id),
        onMessage: (msg, id) => onlineHandlersRef.current.onMessage?.(msg, id),
      });
    } catch {
      onlineConnRef.current = null;
      setOnlineStatusBoth('error');
      setOnlineErrorBoth('Не удалось подключиться к сети для создания комнаты.');
    }
    rerender();
  }

  function joinOnlineRoom() {
    if (gameModeRef.current !== 'online' || exitingStartRef.current) return;
    const code = normalizeRoomCode(joinCodeRef.current);
    if (!code) {
      setOnlineErrorBoth('Введите код комнаты в формате GAMBIT-4821.');
      setOnlineStatusBoth('error');
      rerender();
      return;
    }
    leaveOnlineRoom(true);
    setOnlineRoomCodeBoth(code);
    setOnlineRoleBoth('guest');
    setOnlineErrorBoth('');
    setOnlineStatusBoth('joining');
    try {
      onlineConnRef.current = connectOnlineRoom(code, {
        onPeerJoin: (id) => onlineHandlersRef.current.onPeerJoin?.(id),
        onPeerLeave: (id) => onlineHandlersRef.current.onPeerLeave?.(id),
        onMessage: (msg, id) => onlineHandlersRef.current.onMessage?.(msg, id),
      });
    } catch {
      onlineConnRef.current = null;
      setOnlineStatusBoth('error');
      setOnlineErrorBoth('Не удалось подключиться к сети. Проверьте интернет и попробуйте снова.');
      rerender();
      return;
    }
    onlineJoinTimerRef.current = window.setTimeout(() => {
      onlineJoinTimerRef.current = null;
      if (onlineRoleRef.current === 'guest' && (onlineStatusRef.current === 'joining' || onlineStatusRef.current === 'connecting')) {
        failGuestJoin('Комната не найдена или код неверный. Проверьте код и попробуйте снова.');
      }
    }, ONLINE_JOIN_TIMEOUT_MS);
    rerender();
  }

  function closeOnlineRoom() {
    if (exitingStartRef.current) return;
    leaveOnlineRoom(true);
    if (phaseRef.current === 'game' && gameModeRef.current === 'online') {
      returnToStartScreen();
    } else {
      rerender();
    }
  }

  function offerOnlineDraw() {
    const play = playRef.current;
    if (
      gameModeRef.current !== 'online' ||
      !onlineActiveRef.current ||
      onlineStatusRef.current !== 'connected' ||
      play.over ||
      drawPendingRef.current
    ) {
      return;
    }
    setDrawPendingBoth(true);
    sendOnlineMessage({ t: 'drawOffer' });
    showToast('Предложение ничьей отправлено', 'info');
  }

  function acceptOnlineDraw() {
    if (!incomingDrawRef.current) return;
    setIncomingDrawBoth(false);
    setDrawPendingBoth(false);
    sendOnlineMessage({ t: 'drawAccept' });
    finishOnlineDraw();
  }

  function declineOnlineDraw() {
    if (!incomingDrawRef.current) return;
    setIncomingDrawBoth(false);
    sendOnlineMessage({ t: 'drawDecline' });
  }

  function offerOnlineRematch() {
    if (
      gameModeRef.current !== 'online' ||
      !onlineActiveRef.current ||
      onlineStatusRef.current !== 'connected' ||
      !playRef.current.over ||
      rematchPendingRef.current
    ) {
      return;
    }
    setRematchPendingBoth(true);
    sendOnlineMessage({ t: 'rematchOffer' });
    showToast('Предложение реванша отправлено', 'info');
  }

  function acceptOnlineRematch() {
    if (!incomingRematchRef.current) return;
    setIncomingRematchBoth(false);
    setRematchPendingBoth(false);
    sendOnlineMessage({ t: 'rematchAccept' });
    startOnlineRematch();
  }

  function declineOnlineRematch() {
    if (!incomingRematchRef.current) return;
    setIncomingRematchBoth(false);
    sendOnlineMessage({ t: 'rematchDecline' });
  }

  function toggleChat() {
    setChatOpenBoth(!chatOpenRef.current);
  }

  function applyGameModeSwitch(next: GameMode) {
    const wasGame = phaseRef.current === 'game';
    const prevMode = gameModeRef.current;
    clearLocalRotateTimers();
    boardRef.current?.cancelSpin?.();
    if (
      prevMode === 'online' ||
      next === 'online' ||
      onlineStatusRef.current !== 'idle' ||
      onlineRoleRef.current !== null
    ) {
      leaveOnlineRoom(true);
    }
    setGameModeBoth(next);
    setOnlineErrorBoth('');
    if (onlineStatusRef.current === 'error') setOnlineStatusBoth('idle');
    if (wasGame) {
      returnToStartScreen();
    } else {
      rerender();
    }
  }

  function changeGameMode(next: GameMode) {
    if (next === gameModeRef.current || exitingStartRef.current) return;
    const wasGame = phaseRef.current === 'game';
    if (wasGame && modeRef.current === 'play' && !playRef.current.over) {
      setPendingModeSwitch(next);
      return;
    }
    applyGameModeSwitch(next);
  }

  function confirmModeSwitch() {
    const next = pendingModeSwitch;
    setPendingModeSwitch(null);
    if (next) applyGameModeSwitch(next);
  }

  function cancelModeSwitch() {
    setPendingModeSwitch(null);
  }

  function changeLocalAutoRotate(value: boolean) {
    localAutoRotateRef.current = value;
    setLocalAutoRotateState(value);
    rerender();
  }

  function onOnlineSideChanged(side: SideValue) {
    onlineSideRef.current = side;
    setOnlineSideState(side);
    rerender();
  }

  function onEloChanged(value: number) {
    settingsRef.current.elo = Math.trunc(value);
    playRef.current.elo = Math.trunc(value);
    scheduleSave();
    rerender();
  }

  function onSideChanged(side: SideValue) {
    settingsRef.current.humanColor = side;
    scheduleSave();
    if (gameModeRef.current === 'stockfish' && modeRef.current === 'play' && phaseRef.current === 'game') {
      newPlayGame();
    } else {
      rerender();
    }
  }

  function onTimeControlChanged(id: string) {
    settingsRef.current.timeControl = normalizeTimeControlId(id);
    scheduleSave();
    const gameKind = gameModeRef.current;
    if (
      modeRef.current === 'play' &&
      phaseRef.current === 'game' &&
      (gameKind === 'stockfish' || gameKind === 'local')
    ) {
      newPlayGame();
    } else {
      rerender();
    }
  }

  function flipBoard() {
    if (autoRotateSpinRef.current) return;
    orientationRef.current = orientationRef.current === 'w' ? 'b' : 'w';
    refreshPositionView(true);
  }

  function scheduleSave() {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      api.saveSettings(settingsRef.current).catch(() => {});
    }, 450);
  }

  // ======================================================================
  // Стартовый экран и анимация входа в партию
  // ======================================================================
  function startIntro() {
    const root = rootRef.current;
    const card = startCardRef.current;
    let left = 0;
    let top = 0;
    let width = START_CARD_WIDTH;
    let height = 234;
    const rootLeft = root ? root.getBoundingClientRect().left : 0;
    const rootTop = root ? root.getBoundingClientRect().top : 0;
    if (card) {
      const r = card.getBoundingClientRect();
      left = r.left - rootLeft;
      top = r.top - rootTop;
      width = r.width;
      height = r.height;
    }
    // Сначала переключаем базовый макет в игровое состояние, а оверлей
    // с карточкой летит поверх него и затем просто исчезает.
    goPhase('game');
    setIntro({ nonce: Date.now(), startRect: { left, top, width, height }, rootLeft, rootTop });
  }

  function flushPendingFirstEngineMove() {
    const pending = pendingFirstEngineMoveRef.current;
    pendingFirstEngineMoveRef.current = false;
    if (pending && modeRef.current === 'play' && phaseRef.current === 'game') {
      ensureEngineTurn();
    }
  }

  function clearIntroTimers() {
    if (introTimerRef.current !== null) {
      window.clearTimeout(introTimerRef.current);
      introTimerRef.current = null;
    }
    if (introFadeTimerRef.current !== null) {
      window.clearTimeout(introFadeTimerRef.current);
      introFadeTimerRef.current = null;
    }
  }

  function finalizeIntro(info: { animations: Animation[]; finished: boolean }) {
    if (introRef.current !== info) return;
    clearIntroTimers();
    introRef.current = null;
    setIntro(null);
    if (modeRef.current === 'play') {
      applyBoardRefresh(false);
      applyMoveBadge();
      applyArrows();
    }
    rerender();
  }

  function cancelIntro() {
    const info = introRef.current;
    if (info) info.finished = true;
    clearIntroTimers();
    setIntro(null);
    flushPendingFirstEngineMove();
  }

  function finishIntro() {
    const info = introRef.current;
    if (!info || info.finished) return;
    info.finished = true;
    if (introTimerRef.current !== null) {
      window.clearTimeout(introTimerRef.current);
      introTimerRef.current = null;
    }
    flushPendingFirstEngineMove();
    if (modeRef.current === 'play') {
      applyBoardRefresh(false);
      applyMoveBadge();
      applyArrows();
    }
    const slot = playCardSlotRef.current;
    const overlay = overlayCardRef.current;
    if (slot) slot.style.visibility = 'visible';
    if (overlay) {
      const fade = overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 140,
        easing: 'ease-out',
        fill: 'forwards',
      });
      info.animations.push(fade);
      // Страховка на случай, если finished у WAAPI-анимации не сработает.
      if (introFadeTimerRef.current !== null) {
        window.clearTimeout(introFadeTimerRef.current);
      }
      introFadeTimerRef.current = window.setTimeout(() => {
        introFadeTimerRef.current = null;
        finalizeIntro(info);
      }, 140 + 50);
      fade.finished
        .then(() => finalizeIntro(info))
        .catch(() => finalizeIntro(info));
      return;
    }
    finalizeIntro(info);
  }

  function dismissStartScreen() {
    if (phaseRef.current === 'game') return;
    cancelIntro();
    goPhase('game');
    sidebarVisibleRef.current = true;
    setSidebarVisible(true);
    pendingBoardSyncRef.current = { animate: false };
  }

  // ======================================================================
  // Правая панель (режим фокуса)
  // ======================================================================
  function toggleSidebar() {
    if (phaseRef.current !== 'game' && modeRef.current === 'play') return;
    setSidebarVisibleTo(!sidebarVisibleRef.current);
  }

  function setSidebarVisibleTo(visible: boolean) {
    if (visible === sidebarVisibleRef.current) return;
    // Закрытие и открытие анимируются CSS-переходами на .sidebar-clip.
    sidebarVisibleRef.current = visible;
    setSidebarVisible(visible);
  }

  // ======================================================================
  // Режим разбора
  // ======================================================================
  function setMode(mode: AppMode) {
    if (exitingStartRef.current) return;
    if (mode !== 'play' && mode !== 'review' && mode !== 'puzzles' && mode !== 'learn') mode = 'play';
    if (mode === modeRef.current) {
      rerender();
      return;
    }
    const prevMode = modeRef.current;
    if (phaseRef.current !== 'start' && introRef.current) {
      cancelIntro();
    }
    if (prevMode === 'review') {
      api.cancelAnalysis().catch(() => {});
      const review = reviewRef.current;
      if (review.loaded && review.batchRunning) {
        review.batchRunning = false;
        review.batchId = 0;
      }
    }
    if (prevMode === 'puzzles') settlePuzzleOnLeave();
    if (prevMode === 'learn') {
      clearTrainingSoundTimer();
      clearLearnAutoTimer();
    }
    if (mode !== 'puzzles') clearPuzzleTimer();
    if (mode !== 'learn') {
      clearTrainingSoundTimer();
      clearLearnAutoTimer();
    }
    if (prevMode === 'play') {
      clearLocalRotateTimers();
      boardRef.current?.cancelSpin?.();
    }
    undoAnimatingRef.current = false;
    boardRef.current?.cancelAnimation();

    const prevTraining = prevMode === 'puzzles' || prevMode === 'learn';
    const nextTraining = mode === 'puzzles' || mode === 'learn';
    if (!prevTraining) baseOrientationRef.current = orientationRef.current;
    if (!nextTraining && prevTraining) orientationRef.current = baseOrientationRef.current;

    setModeBoth(mode);
    boardRef.current?.clearUserMarks();
    // Стартовый экран ещё не был запущен в партию: при возврате на вкладку
    // «Игра со Stockfish» показываем его снова, не открывая пустую доску.
    if (phaseRef.current === 'start' && mode === 'play') {
      rerender();
      return;
    }
    if (mode === 'puzzles') {
      ensurePuzzleSession();
      if (puzzleRef.current) orientationRef.current = puzzleRef.current.playerColor;
    } else if (mode === 'learn') {
      ensureLearnSession();
      const task = currentLearnTask();
      orientationRef.current = task?.orientation ?? 'w';
    }
    refreshAll(mode === 'learn');
    if (mode === 'learn' && learnRef.current?.autoMovePending) {
      scheduleLearnAutoFallback(learnRef.current);
    }
    animateModeSwitch();
    if (mode === 'review') {
      if (reviewRef.current.loaded) beginReviewBatch();
      requestLive('nav');
    } else if (mode === 'play') {
      ensureEngineTurn();
      requestLive();
    }
  }

  function clearAllAnalysis() {
    cacheRef.current.clear();
    failedFensRef.current.clear();
    resetClassifications(playRef.current.records);
    resetClassifications(reviewRef.current.records);
    movesVersionRef.current += 1;
    seedTerminalCache(playRef.current.records);
    if (reviewRef.current.loaded) seedTerminalCache(reviewRef.current.records, reviewRef.current.startFen);
  }

  function applyParsedGame(parsed: ParsedGame, rawText?: string): boolean {
    let board: Chess;
    try {
      board = new Chess(parsed.startFen);
    } catch (err) {
      showToast(`Некорректная начальная позиция: ${(err as Error).message}`, 'error');
      return false;
    }
    const records: MoveRecord[] = [];
    try {
      for (const move of parsed.moves) {
        let found: Move | undefined;
        try {
          found = (board.moves({ verbose: true }) as Move[]).find(
            (m) =>
              m.from === move.from &&
              m.to === move.to &&
              (m.promotion || undefined) === (move.promotion || undefined),
          );
        } catch {
          found = undefined;
        }
        if (!found) break;
        records.push(makeRecord(board, move));
        board.move({ from: move.from, to: move.to, promotion: move.promotion });
      }
    } catch (err) {
      showToast(`Не удалось проиграть партию: ${(err as Error).message}`, 'error');
      return false;
    }
    if (!records.length) {
      showToast('В партии нет ходов — проверьте текст PGN.', 'error');
      return false;
    }
    let result = ['1-0', '0-1', '1/2-1/2'].includes(parsed.result) ? parsed.result : '*';
    if (result === '*') {
      const boardResult = resultFromBoard(board);
      if (boardResult !== '*') result = boardResult;
    }
    const headers: Record<string, string> = { ...parsed.headers, Result: result };
    reviewRef.current = {
      ...newReviewSession(),
      records,
      headers,
      result,
      startFen: parsed.startFen,
      index: 0,
      loaded: true,
    };
    failedFensRef.current.clear();
    seedTerminalCache(records, parsed.startFen);
    reclassify(records);
    setModeBoth('review');
    orientationRef.current = 'w';
    boardRef.current?.clearUserMarks();
    reviewFilterRef.current = null;
    api.cancelAnalysis().catch(() => {});
    refreshAll();
    beginReviewBatch();
    requestLive('nav');
    const count = records.length;
    showToast(
      `Партия загружена: ${count} ${pluralRu(count, 'ход', 'хода', 'ходов')}. Идёт разбор…`,
      'success',
    );
    if (rawText !== undefined) lastPgnTextRef.current = rawText;
    return true;
  }

  function onAnalyzeClicked() {
    const review = reviewRef.current;
    if (!review.loaded) return;
    const positions = uniqueInOrder(sessionPositions(review));
    for (const fen of positions) {
      cacheRef.current.delete(fen);
      failedFensRef.current.delete(fen);
    }
    resetClassifications(review.records);
    movesVersionRef.current += 1;
    seedTerminalCache(review.records, review.startFen);
    refreshAll();
    beginReviewBatch();
  }

  function beginReviewBatch() {
    const review = reviewRef.current;
    if (!review.loaded) return;
    seedTerminalCache(review.records, review.startFen);
    const positions = uniqueInOrder(sessionPositions(review));
    const missing = positions.filter((fen) => !cacheRef.current.has(fen) && !failedFensRef.current.has(fen));
    review.batchError = false;
    review.batchErrorText = '';
    if (!missing.length) {
      review.batchRunning = false;
      review.batchId = 0;
      review.batchDone = positions.length;
      review.batchTotal = positions.length;
      rerender();
      return;
    }
    review.batchRunning = true;
    review.batchTotal = missing.length;
    review.batchDone = 0;
    rerender();
    startReviewBatch();
  }

  function startReviewBatch() {
    const review = reviewRef.current;
    if (!review.loaded || analysisStateRef.current !== 'ready') return;
    seedTerminalCache(review.records, review.startFen);
    const positions = uniqueInOrder(sessionPositions(review));
    const missing = positions.filter((fen) => !cacheRef.current.has(fen) && !failedFensRef.current.has(fen));
    if (!missing.length) {
      review.batchRunning = false;
      review.batchDone = positions.length;
      review.batchTotal = positions.length;
      rerender();
      return;
    }
    review.batchRunning = true;
    review.batchError = false;
    review.batchErrorText = '';
    review.batchDone = 0;
    review.batchTotal = missing.length;
    api
      .startBatch(missing, settingsRef.current.depth, BATCH_TIME_LIMIT, 'batch')
      .then((batchId) => {
        review.batchId = batchId;
        rerender();
      })
      .catch(() => {
        review.batchRunning = false;
        review.batchError = true;
        review.batchErrorText = 'Анализ недоступен — проверьте движок';
        rerender();
      });
    rerender();
  }

  function reviewGoto(index: number) {
    const review = reviewRef.current;
    if (!review.loaded) return;
    const newIndex = Math.max(0, Math.min(review.records.length, Math.trunc(index)));
    if (newIndex === review.index) return;
    review.index = newIndex;
    refreshPositionView(true);
    requestLive('nav');
  }

  function onNavClicked(key: 'first' | 'prev' | 'next' | 'last') {
    const review = reviewRef.current;
    if (modeRef.current !== 'review' || !review.loaded) return;
    if (key === 'first') reviewGoto(0);
    else if (key === 'prev') reviewGoto(review.index - 1);
    else if (key === 'next') reviewGoto(review.index + 1);
    else if (key === 'last') reviewGoto(review.records.length);
  }

  function onPlySelected(ply: number) {
    if (modeRef.current !== 'review' || !reviewRef.current.loaded) return;
    reviewGoto(ply);
  }

  function convertPlayToReview() {
    const play = playRef.current;
    if (!play.records.length) {
      showToast('Сначала сыграйте партию — разбирать пока нечего.', 'warning');
      return;
    }
    const human = play.humanColor;
    const elo = play.elo;
    const gameKind = gameModeRef.current;
    const engineName = `Stockfish (${elo} ELO)`;
    let eventName = 'Матч со Stockfish';
    let white: string;
    let black: string;
    if (gameKind === 'online') {
      eventName = 'Онлайн-партия P2P';
      const localIsWhite = human === 'w';
      white = localIsWhite ? 'Вы' : 'Соперник';
      black = localIsWhite ? 'Соперник' : 'Вы';
    } else if (gameKind === 'local') {
      eventName = 'Партия вдвоём за одним ПК';
      white = 'Белые';
      black = 'Чёрные';
    } else {
      white = human === 'w' ? 'Вы' : engineName;
      black = human === 'b' ? 'Вы' : engineName;
    }
    const result = play.result || '*';
    reviewRef.current = {
      ...newReviewSession(),
      records: [...play.records],
      headers: { Event: eventName, White: white, Black: black, Result: result },
      result,
      startFen: START_FEN,
      index: play.records.length,
      loaded: true,
    };
    clearLocalRotateTimers();
    boardRef.current?.cancelSpin?.();
    setModeBoth('review');
    boardRef.current?.clearUserMarks();
    reviewFilterRef.current = null;
    api.cancelAnalysis().catch(() => {});
    seedTerminalCache(reviewRef.current.records, reviewRef.current.startFen);
    reclassify(reviewRef.current.records);
    refreshAll();
    beginReviewBatch();
    requestLive('nav');
    showToast('Партия открыта в режиме разбора', 'success');
  }

  // ======================================================================
  // Настройки
  // ======================================================================
  function openSettings() {
    setSettingsOpen(true);
  }

  function previewTheme(themeId: string) {
    boardRef.current?.setTheme(themeId);
  }

  function previewPiece(styleId: string) {
    boardRef.current?.setPieceStyle(normalize_piece_style(styleId));
  }

  function previewUiTheme(themeId: string) {
    applyUiAppearance(themeId, document.documentElement.dataset.accent || settingsRef.current.accent);
  }

  function previewAccent(accentId: string) {
    applyUiAppearance(document.documentElement.dataset.uiTheme || settingsRef.current.uiTheme, accentId);
  }

  function cancelSettings() {
    const s = settingsRef.current;
    boardRef.current?.setTheme(s.boardTheme);
    boardRef.current?.setPieceStyle(normalize_piece_style(s.pieceStyle));
    applyUiAppearance(s.uiTheme, s.accent);
    setSettingsOpen(false);
  }

  function saveSettingsFromDialog(next: AppSettings) {
    const old = settingsRef.current;
    settingsRef.current = {
      ...next,
      uiTheme: normalizeUiTheme(next.uiTheme),
      accent: normalizeAccent(next.accent),
      timeControl: normalizeTimeControlId(next.timeControl),
    };
    const saved = settingsRef.current;
    setSettingsOpen(false);
    api.saveSettings(saved).catch(() => {});
    boardRef.current?.setTheme(saved.boardTheme);
    boardRef.current?.setPieceStyle(normalize_piece_style(saved.pieceStyle));
    applyUiAppearance(saved.uiTheme, saved.accent);
    soundsRef.current?.set_enabled(saved.sound);

    const workersDirty =
      next.enginePath !== old.enginePath ||
      next.threads !== old.threads ||
      next.hashMb !== old.hashMb ||
      analysisStateRef.current === 'failed' ||
      playStateRef.current === 'failed';
    const depthChanged = next.depth !== old.depth;
    const review = reviewRef.current;
    if (depthChanged) {
      clearAllAnalysis();
      if (review.loaded) {
        review.batchRunning = true;
        review.batchId = 0;
      }
    }
    if (workersDirty) restartWorkers();
    rerender();
    if (modeRef.current === 'review') {
      if (review.loaded && (depthChanged || workersDirty || review.batchRunning)) beginReviewBatch();
      requestLive('nav');
    } else {
      requestLive();
    }
    showToast('Настройки сохранены', 'success');
  }

  // ======================================================================
  // Построение представлений для рендера
  // ======================================================================
  function enginePill(): { text: string; color: string; tip: string } {
    const a = analysisStateRef.current;
    const p = playStateRef.current;
    if (p === 'ready' && a === 'ready') {
      const info = analysisInfoRef.current || playInfoRef.current || ({ name: 'Stockfish' } as EngineInfo);
      const name = elide(String(info.name || 'Stockfish'), 18);
      const s = settingsRef.current;
      let tip = `${name} подключён по UCI.\nГлубина анализа: ${s.depth}, потоков: ${s.threads}.`;
      tip += '\nДиапазон ELO: 100–3190 (ниже 1320 — щадящий режим).';
      return { text: `${name} · готов`, color: ACCENT, tip };
    }
    if (p === 'ready' && a === 'failed') {
      return {
        text: 'Stockfish · анализ недоступен',
        color: AMBER,
        tip: 'Игра против Stockfish работает, но анализ позиций недоступен.\n' + analysisErrorRef.current,
      };
    }
    if (a === 'ready' && p === 'failed') {
      return {
        text: 'Stockfish · игра недоступна',
        color: AMBER,
        tip: 'Анализ и разбор работают, но сыграть партию нельзя.\n' + playErrorRef.current,
      };
    }
    if (a === 'failed' && p === 'failed') {
      return {
        text: 'Stockfish · недоступен',
        color: RED,
        tip:
          [analysisErrorRef.current, playErrorRef.current].filter(Boolean).join('\n') ||
          'Не удалось запустить движок.',
      };
    }
    return { text: 'Stockfish · запуск…', color: AMBER, tip: 'Запуск движка Stockfish по UCI…' };
  }

  function computeLinesView(): LinesView | null {
    const showHints = hintsVisible();
    if (!showHints) return null;
    const pending = (meta: string, placeholder: string): LinesView => ({
      evalText: '—',
      evalColor: MUTED,
      meta,
      rows: [null, null],
      placeholder,
    });
    const r = reviewRef.current;
    if (modeRef.current === 'review' && !r.loaded) {
      return pending(
        'Ожидание партии',
        'Загрузите PGN — здесь появятся лучшие продолжения Stockfish и оценка позиции.',
      );
    }
    const fen = currentFen();
    const result = failedFensRef.current.has(fen) ? undefined : cacheRef.current.get(fen);
    if (result) {
      const board = displayBoard();
      return linesFromAnalysis(result, board.moveNumber(), board.turn() === 'w');
    }
    if (analysisStateRef.current === 'starting') {
      return pending('Движок запускается…', 'Подключение к Stockfish по протоколу UCI…');
    }
    if (analysisStateRef.current === 'failed') {
      return {
        evalText: '—',
        evalColor: MUTED,
        meta: 'Движок недоступен',
        rows: [null, null],
        placeholder: 'Проверьте путь к Stockfish в настройках и перезапустите движок.',
      };
    }
    if (failedFensRef.current.has(fen)) {
      return {
        evalText: '—',
        evalColor: MUTED,
        meta: 'Не удалось оценить позицию',
        rows: [null, null],
        placeholder: 'Проверьте путь к Stockfish в настройках и перезапустите движок.',
      };
    }
    return pending('Анализ позиции…', 'Stockfish ищет лучшие продолжения.');
  }

  function computeClassView(): ClassView | null {
    const showHints = hintsVisible();
    if (!showHints) return null;

    const empty = (title: string, description: string, symbol = '–', color = MUTED): ClassView => ({
      caption: 'ОЦЕНКА ХОДА',
      title,
      titleColor: '#EAF0F7',
      description,
      badge: { type: 'text', text: symbol, color },
      tooltip: '',
    });
    const unavailable = (
      title = 'Анализ недоступен',
      description = 'Stockfish не подключён. Проверьте путь к движку в настройках.',
    ): ClassView => ({
      caption: 'ОЦЕНКА ХОДА',
      title,
      titleColor: '#EAF0F7',
      description,
      badge: { type: 'text', text: '—', color: MUTED },
      tooltip: description,
    });

    let rec: MoveRecord | null = null;
    if (modeRef.current === 'review') {
      const review = reviewRef.current;
      if (!review.loaded) {
        return empty(
          'Партия не загружена',
          'Вставьте PGN или выберите пример — GambitChess оценит каждый ход и объяснит ошибки.',
        );
      }
      const idx = review.index;
      if (idx <= 0) {
        return empty(
          'Начальная позиция',
          `Ходов в партии: ${review.records.length}. Нажмите ▶ или выберите ход в списке.`,
        );
      }
      rec = review.records[idx - 1];
    } else {
      const play = playRef.current;
      if (!play.records.length) {
        return empty(
          'Начальная позиция',
          'Сделайте ход — Stockfish оценит позицию и подскажет лучший ход.',
        );
      }
      rec = play.records[play.records.length - 1];
    }

    if (rec.classification) {
      const key = rec.classification;
      const info = CATEGORIES[key];
      const cpl = Math.trunc(rec.cpl || 0);
      const desc = classificationDescription(key, cpl, rec.bestMoveLabel);
      const badge: ClassBadge = { type: 'icon', key, symbol: info.symbol, color: info.color };
      return {
        caption: `ХОД ${formatMoveLabel(rec)} · ОЦЕНКА`,
        title: key === 'brilliant' || key === 'best' || key === 'excellent' ? `${info.label} ход` : info.label,
        titleColor: info.color,
        description: desc,
        badge,
        tooltip: `${info.label}: потеря ${(cpl / 100).toFixed(2)} пешки. ${desc}`,
      };
    }
    if (analysisStateRef.current === 'failed') return unavailable();
    if (failedFensRef.current.has(rec.fenBefore) || failedFensRef.current.has(rec.fenAfter)) {
      return unavailable(
        'Оценка недоступна',
        `Не удалось оценить ход ${rec.san}: Stockfish не ответил. Выберите ход ещё раз или проверьте движок.`,
      );
    }
    return {
      caption: 'ОЦЕНКА ХОДА',
      title: 'Анализ хода…',
      titleColor: '#EAF0F7',
      description: `${rec.san}: Stockfish оценивает позицию и ищет лучший ход.`,
      badge: { type: 'text', text: '…', color: MUTED },
      tooltip: 'Ход ещё не оценён',
    };
  }

  function computePlayerBars(): { top: BarInfo; bottom: BarInfo; byColor: Record<Color, BarInfo> } {
    const board = displayBoard();
    const info = {} as Record<Color, BarInfo>;
    if (modeRef.current === 'play') {
      const play = playRef.current;
      const gameKind = gameModeRef.current;
      const isLocal = gameKind === 'local';
      const isOnline = gameKind === 'online';
      const diff = materialDiff(board);
      const tc = getTimeControl(play.timeControlId);
      const hasTimer = play.timeInitialMs > 0;
      const roomCode = onlineRoomCodeRef.current;
      const onlineConnected = onlineStatusRef.current === 'connected';
      const colors: Color[] = ['w', 'b'];
      for (const color of colors) {
        const isHuman = color === play.humanColor;
        let name: string;
        let sub: string;
        if (isLocal) {
          name = color === 'w' ? 'Белые' : 'Чёрные';
          sub = 'Вдвоём за одним ПК';
        } else if (isOnline) {
          name = isHuman ? 'Вы' : 'Соперник';
          sub = `${colorTitleCap(color)} · Комната ${roomCode || 'P2P'}`;
        } else if (isHuman) {
          name = 'Вы';
          sub = colorTitleCap(color);
        } else {
          name = 'Stockfish';
          sub = `${colorTitleCap(color)} · ${play.elo} ELO · ${eloLevelName(play.elo)}`;
        }
        let status: string | null = null;
        let kind: StatusKind = 'muted';
        if (play.over) {
          /* без статуса */
        } else if (isOnline && !onlineConnected) {
          status = 'Нет связи';
          kind = 'red';
        } else if (!isLocal && !isOnline && play.engineError) {
          if (!isHuman) {
            status = 'Нет связи';
            kind = 'red';
          }
        } else if (board.turn() === color) {
          if (isLocal) {
            status = 'Ходит';
            kind = 'blue';
          } else if (isOnline) {
            status = isHuman ? 'Ваш ход' : 'Ход соперника';
            kind = isHuman ? 'accent' : 'muted';
          } else if (isHuman) {
            status = 'Ваш ход';
            kind = 'accent';
          } else if (play.thinking) {
            status = 'Думает…';
            kind = 'amber';
          } else if (playStateRef.current === 'starting') {
            status = 'Запуск…';
            kind = 'amber';
          } else {
            status = 'Ход Stockfish';
            kind = 'muted';
          }
        }
        const adv = color === 'w' ? diff : -diff;
        info[color] = {
          color,
          name: elide(name, 26),
          subtitle: elide(sub, 38),
          status,
          statusKind: kind,
          material: Math.max(0, adv),
          clockMs: hasTimer ? (color === 'w' ? play.whiteMs : play.blackMs) : null,
          clockActive:
            hasTimer &&
            !play.over &&
            !(gameKind === 'stockfish' && play.engineError) &&
            (!isOnline || onlineConnected) &&
            board.turn() === color &&
            phaseRef.current === 'game',
          clockTitle: hasTimer
            ? `${tc.label} · ${color === 'w' ? 'белые' : 'чёрные'}`
            : '',
        };
      }
    } else if (modeRef.current === 'review') {
      const review = reviewRef.current;
      const headers = review.loaded ? review.headers : {};
      const diff = review.loaded ? materialDiff(board) : 0;
      const colors: Color[] = ['w', 'b'];
      for (const color of colors) {
        const defaultName = color === 'w' ? 'Белые' : 'Чёрные';
        const rawName = headers[color === 'w' ? 'White' : 'Black'] || '';
        const trimmed = rawName.trim();
        let name = trimmed && !['?', '??', '???'].includes(trimmed) ? trimmed : defaultName;
        if (!name) name = defaultName;
        let status: string | null = null;
        let kind: StatusKind = 'muted';
        if (
          review.loaded &&
          review.index < review.records.length &&
          board.turn() === color &&
          getOutcomeClaimDraw(board) === null
        ) {
          status = 'Ходит';
          kind = 'blue';
        }
        const adv = color === 'w' ? diff : -diff;
        const sub = review.loaded ? colorTitleCap(color) : 'Партия не загружена';
        info[color] = {
          color,
          name: elide(name, 26),
          subtitle: sub,
          status,
          statusKind: kind,
          material: Math.max(0, adv),
          clockMs: null,
          clockActive: false,
          clockTitle: '',
        };
      }
    } else {
      // Режимы «Задачи» и «Обучение»: без часов и движка.
      const diff = materialDiff(board);
      const colors: Color[] = ['w', 'b'];
      const puzzleState = puzzleRef.current;
      const learnState = learnRef.current;
      for (const color of colors) {
        const adv = color === 'w' ? diff : -diff;
        let name: string;
        let sub: string;
        let status: string | null = null;
        let kind: StatusKind = 'muted';
        if (modeRef.current === 'puzzles' && puzzleState) {
          const isHuman = color === puzzleState.playerColor;
          if (isHuman) {
            name = 'Вы';
            sub = 'Задачи · тактика';
            if (puzzleState.status === 'wrong') {
              status = 'Ошибка';
              kind = 'red';
            } else if (puzzleState.status === 'solved') {
              status = 'Решено';
              kind = 'accent';
            } else if (puzzleState.status === 'solving' && board.turn() === color) {
              status = 'Ваш ход';
              kind = 'accent';
            }
          } else {
            name = 'Соперник';
            sub = 'Ответный ход';
            if (puzzleState.status === 'opponent') {
              status = 'Отвечает…';
              kind = 'amber';
            } else if (puzzleState.status === 'solving' && board.turn() === color) {
              status = 'Ходит';
              kind = 'muted';
            }
          }
        } else {
          name = color === 'w' ? 'Белые' : 'Чёрные';
          sub = 'Обучение';
          if (learnState && learnState.status === 'solving' && board.turn() === color) {
            status = 'Ходит';
            kind = 'blue';
          }
        }
        info[color] = {
          color,
          name: elide(name, 26),
          subtitle: sub,
          status,
          statusKind: kind,
          material: Math.max(0, adv),
          clockMs: null,
          clockActive: false,
          clockTitle: '',
        };
      }
    }
    const bottomColor = orientationRef.current;
    const topColor: Color = bottomColor === 'w' ? 'b' : 'w';
    return { top: info[topColor], bottom: info[bottomColor], byColor: info };
  }

  function computeBanner(): BannerState | null {
    if (modeRef.current !== 'play') return null;
    const play = playRef.current;
    const gameKind = gameModeRef.current;
    if (gameKind === 'stockfish' && play.engineError && !play.over) {
      const errorActions: BannerAction[] = [];
      if (play.records.length) {
        errorActions.push({
          key: 'review',
          text: 'Разобрать партию',
          variant: 'secondary',
        });
      }
      errorActions.push({ key: 'settings', text: 'Настройки', variant: 'primary' });
      return {
        title: 'Stockfish недоступен',
        subtitle:
          (playErrorRef.current || 'Не удалось подключиться к движку.') +
          ' Проверьте путь к Stockfish в настройках — партия продолжится после подключения.',
        kind: 'error',
        actions: errorActions,
        iconKey: null,
      };
    }
    if (play.over) {
      let iconKey: string | null = null;
      if (play.resultKind === 'draw') iconKey = 'draw_white';
      else if ((play.resultTitle || '').includes('Мат')) {
        iconKey = play.result === '1-0' ? 'checkmate_white' : 'checkmate_black';
      }
      const actions: BannerAction[] = [
        {
          key: 'review',
          text: 'Разобрать партию',
          variant: 'secondary',
          disabled: !play.records.length,
        },
      ];
      if (gameKind === 'online') {
        actions.push({
          key: 'rematch',
          text: rematchPendingRef.current ? 'Ожидание реванша…' : 'Реванш',
          variant: 'primary',
          disabled: rematchPendingRef.current || onlineStatusRef.current !== 'connected',
        });
        actions.push({ key: 'newGame', text: 'В меню', variant: 'secondary' });
      } else {
        actions.push({ key: 'rematch', text: 'Реванш', variant: 'primary' });
        actions.push({ key: 'newGame', text: 'Новая партия', variant: 'secondary' });
      }
      return {
        title: play.resultTitle || 'Партия завершена',
        subtitle: play.resultSubtitle || '',
        kind: play.resultKind,
        actions,
        iconKey,
      };
    }
    return null;
  }

  function onBannerAction(key: BannerActionKey) {
    if (bannerExit) return;
    if (key === 'settings') {
      openSettings();
    } else if (key === 'review') {
      convertPlayToReview();
    } else if (key === 'rematch') {
      if (gameModeRef.current === 'online') {
        offerOnlineRematch();
        return;
      }
      const leaving = computeBanner();
      if (leaving) setBannerExit(leaving);
      newPlayGame({ rematch: true });
    } else if (key === 'newGame') {
      if (gameModeRef.current === 'online') leaveOnlineRoom(true);
      returnToStartScreen();
    }
  }

  function handleGeometry(g: { left: number; size: number }) {
    setBoardGeom((prev) => (prev.left === g.left && prev.size === g.size ? prev : g));
  }

  // ======================================================================
  // Эффекты: инициализация, события движка, клавиатура, интро-анимация
  // ======================================================================
  tickClockRef.current = tickClock;
  onlineHandlersRef.current = {
    onPeerJoin: handleOnlinePeerJoin,
    onPeerLeave: handleOnlinePeerLeave,
    onMessage: handleOnlineMessage,
  };
  handlersRef.current = {
    onAnalysisEngineReady: handleAnalysisEngineReady as (...args: never[]) => void,
    onAnalysisEngineFailed: handleAnalysisEngineFailed as (...args: never[]) => void,
    onPlayEngineReady: handlePlayEngineReady as (...args: never[]) => void,
    onPlayEngineFailed: handlePlayEngineFailed as (...args: never[]) => void,
    onAnalysisReady: handleAnalysisReady as (...args: never[]) => void,
    onAnalysisFailed: handleAnalysisFailed as (...args: never[]) => void,
    onBatchProgress: handleBatchProgress as (...args: never[]) => void,
    onBatchFinished: handleBatchFinished as (...args: never[]) => void,
    onPlayThinking: handlePlayThinking as (...args: never[]) => void,
    onPlayMoveReady: handlePlayMoveReady as (...args: never[]) => void,
    toggleSidebar: toggleSidebar as (...args: never[]) => void,
    flipBoard: flipBoard as (...args: never[]) => void,
    reviewGoto: reviewGoto as (...args: never[]) => void,
    onNavClicked: onNavClicked as (...args: never[]) => void,
  };

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    (async () => {
      let loaded: AppSettings;
      try {
        loaded = await api.loadSettings();
      } catch {
        loaded = { ...DEFAULT_SETTINGS };
      }
      let loadedRecent: RecentGame[] = [];
      try {
        const games = await api.loadRecentGames();
        if (Array.isArray(games)) {
          loadedRecent = games
            .filter((game) => game && typeof game.pgn === 'string' && game.pgn.trim())
            .slice(0, 20);
        }
      } catch {
        loadedRecent = [];
      }
      if (disposed) return;
      recentGamesRef.current = loadedRecent;
      setRecentGames(loadedRecent);
      const loadedRating = Number(loaded.puzzleRating);
      const loadedStreak = Number(loaded.puzzleStreak);
      settingsRef.current = {
        ...DEFAULT_SETTINGS,
        ...loaded,
        timeControl: normalizeTimeControlId(loaded.timeControl),
        uiTheme: normalizeUiTheme(loaded.uiTheme),
        accent: normalizeAccent(loaded.accent),
        puzzleRating: Number.isFinite(loadedRating)
          ? Math.max(PUZZLE_MIN_RATING, Math.min(PUZZLE_MAX_RATING, Math.trunc(loadedRating)))
          : DEFAULT_SETTINGS.puzzleRating,
        puzzleStreak: Number.isFinite(loadedStreak) ? Math.max(0, Math.trunc(loadedStreak)) : 0,
        solvedPuzzles: Array.isArray(loaded.solvedPuzzles)
          ? loaded.solvedPuzzles.filter((id): id is string => typeof id === 'string')
          : [],
        lessonsCompleted: Array.isArray(loaded.lessonsCompleted)
          ? loaded.lessonsCompleted.filter((id): id is string => typeof id === 'string')
          : [],
      };
      applyUiAppearance(settingsRef.current.uiTheme, settingsRef.current.accent);
      playRef.current = newPlaySession('w', settingsRef.current.elo);
      playChessRef.current = new Chess();
      soundsRef.current = new SoundManager(settingsRef.current.sound);
      try {
        unlisten = await subscribeEngineEvents({
          onAnalysisEngineReady: (info) => (handlersRef.current.onAnalysisEngineReady as unknown as (i: EngineInfo) => void)?.(info),
          onAnalysisEngineFailed: (msg) => (handlersRef.current.onAnalysisEngineFailed as unknown as (m: string) => void)?.(msg),
          onPlayEngineReady: (info) => (handlersRef.current.onPlayEngineReady as unknown as (i: EngineInfo) => void)?.(info),
          onPlayEngineFailed: (msg) => (handlersRef.current.onPlayEngineFailed as unknown as (m: string) => void)?.(msg),
          onAnalysisReady: (res) => (handlersRef.current.onAnalysisReady as unknown as (r: AnalysisResult) => void)?.(res as AnalysisResult),
          onAnalysisFailed: (p) => (handlersRef.current.onAnalysisFailed as unknown as (p: AnalysisFailedPayload) => void)?.(p),
          onBatchProgress: (p) => (handlersRef.current.onBatchProgress as unknown as (p: BatchProgressPayload) => void)?.(p),
          onBatchFinished: (id) => (handlersRef.current.onBatchFinished as unknown as (id: number) => void)?.(id),
          onPlayThinking: (id) => (handlersRef.current.onPlayThinking as unknown as (id: number) => void)?.(id),
          onPlayMoveReady: (p) => (handlersRef.current.onPlayMoveReady as unknown as (p: PlayMoveReadyPayload) => void)?.(p),
        });
      } catch {
        /* события недоступны (например, вне Tauri) */
      }
      if (disposed) {
        unlisten?.();
        return;
      }
      readyRef.current = true;
      setReady(true);
      startWorkers();
      soundsRef.current?.play('game-start');
    })();

    return () => {
      disposed = true;
      readyRef.current = false;
      unlisten?.();
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (boardAnimTimerRef.current !== null) {
        window.clearTimeout(boardAnimTimerRef.current);
        boardAnimTimerRef.current = null;
      }
      if (puzzleTimerRef.current !== null) {
        window.clearTimeout(puzzleTimerRef.current);
        puzzleTimerRef.current = null;
      }
      if (trainingSoundTimerRef.current !== null) {
        window.clearTimeout(trainingSoundTimerRef.current);
        trainingSoundTimerRef.current = null;
      }
      if (learnAutoTimerRef.current !== null) {
        window.clearTimeout(learnAutoTimerRef.current);
        learnAutoTimerRef.current = null;
      }
      if (autoRotateTimerRef.current !== null) {
        window.clearTimeout(autoRotateTimerRef.current);
        autoRotateTimerRef.current = null;
      }
      if (autoRotateDoneTimerRef.current !== null) {
        window.clearTimeout(autoRotateDoneTimerRef.current);
        autoRotateDoneTimerRef.current = null;
      }
      if (onlineJoinTimerRef.current !== null) {
        window.clearTimeout(onlineJoinTimerRef.current);
        onlineJoinTimerRef.current = null;
      }
      if (onlineHandshakeTimerRef.current !== null) {
        window.clearTimeout(onlineHandshakeTimerRef.current);
        onlineHandshakeTimerRef.current = null;
      }
      if (onlineCopiedTimerRef.current !== null) {
        window.clearTimeout(onlineCopiedTimerRef.current);
        onlineCopiedTimerRef.current = null;
      }
      for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer);
      reactionTimersRef.current.clear();
      try {
        onlineConnRef.current?.leave();
      } catch {
        /* ignore */
      }
      onlineConnRef.current = null;
      const s = settingsRef.current;
      api.saveSettings(s).catch(() => {});
      api.saveRecentGames(recentGamesRef.current).catch(() => {});
      api.shutdownEngines().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Живые шахматные часы: тик каждые 100 мс для плавного отображения десятых долей.
  useEffect(() => {
    if (!ready) return;
    const id = window.setInterval(() => tickClockRef.current(), 100);
    return () => window.clearInterval(id);
  }, [ready]);

  // Клавиатура: F / Tab / F11 / навигация по партии.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!readyRef.current) return;
      if (exitingStartRef.current) return;
      if (settingsOpenRef.current || pgnOpenRef.current) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;
      if (e.defaultPrevented) return;

      if (e.key === 'F11' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        (handlersRef.current.toggleSidebar as unknown as () => void)?.();
        return;
      }
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        (handlersRef.current.toggleSidebar as unknown as () => void)?.();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (e.code === 'KeyF') {
        e.preventDefault();
        (handlersRef.current.flipBoard as unknown as () => void)?.();
        return;
      }
      const review = reviewRef.current;
      if (modeRef.current === 'review' && review.loaded) {
        const goto = handlersRef.current.reviewGoto as unknown as (i: number) => void;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goto(review.index - 1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          goto(review.index + 1);
        } else if (e.key === 'Home') {
          e.preventDefault();
          goto(0);
        } else if (e.key === 'End') {
          e.preventDefault();
          goto(review.records.length);
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          goto(review.index - 5);
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          goto(review.index + 5);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Синхронизация доски после монтирования (выход из стартового экрана / интро).
  useLayoutEffect(() => {
    if (!ready) return;
    if (
      pendingBoardSyncRef.current &&
      boardRef.current &&
      (phaseRef.current !== 'start' || modeRef.current !== 'play')
    ) {
      const { animate, setupAnimation } = pendingBoardSyncRef.current;
      pendingBoardSyncRef.current = null;
      applyBoardRefresh(animate, !!setupAnimation);
      applyMoveBadge();
      applyArrows();
    }
  });

  // Анимация перехода со стартового экрана в игровой режим.
  // Базовый макет уже в состоянии 'game'; оверлей летит к слоту карточки
  // и после завершения плавно исчезает — стартовый экран не возвращается.
  useLayoutEffect(() => {
    if (!intro) return;
    const root = rootRef.current;
    const overlay = overlayCardRef.current;
    const slot = playCardSlotRef.current;
    const left = leftPanelRef.current;
    const moves = movesHostRef.current;
    const sidebar = sidebarRef.current;
    if (!root || !overlay || !slot || !left || !moves || !sidebar) {
      setIntro(null);
      flushPendingFirstEngineMove();
      return;
    }
    const rootRect = root.getBoundingClientRect();
    const rel = (r: { left: number; top: number; width: number; height: number }) => ({
      left: r.left - rootRect.left,
      top: r.top - rootRect.top,
      width: r.width,
      height: r.height,
    });
    const from = intro.startRect;
    const slotRect = slot.getBoundingClientRect();
    const target = rel(slotRect);
    const leftRect = left.getBoundingClientRect();
    const leftTop = leftRect.top - rootRect.top;
    const startTy = Math.max(0, rootRect.height - leftTop);

    const anims: Animation[] = [];
    anims.push(
      sidebar.animate([{ width: '0px' }, { width: `${SIDEBAR_WIDTH}px` }], {
        duration: INTRO_ANIM_MS,
        easing: EASE_OUT_CUBIC,
        fill: 'both',
      }),
    );
    anims.push(
      overlay.animate(
        [
          { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` },
          { left: `${target.left}px`, top: `${target.top}px`, width: `${target.width}px`, height: `${target.height}px` },
        ],
        { duration: INTRO_ANIM_MS, easing: EASE_OUT_CUBIC, fill: 'both' },
      ),
    );
    anims.push(
      left.animate(
        [
          { transform: `translateY(${startTy}px)`, opacity: 0 },
          { transform: 'translateY(0px)', opacity: 1 },
        ],
        { duration: INTRO_ANIM_MS, easing: EASE_OUT_CUBIC, fill: 'both' },
      ),
    );
    anims.push(
      moves.animate(
        [
          { transform: `translateY(${MOVES_INTRO_OFFSET}px)`, opacity: 0 },
          { transform: 'translateY(0px)', opacity: 1 },
        ],
        { duration: INTRO_ANIM_MS, easing: EASE_OUT_CUBIC, fill: 'both' },
      ),
    );
    const info = { animations: anims, finished: false };
    introRef.current = info;
    let done = 0;
    for (const anim of anims) {
      anim.finished
        .then(() => {
          done += 1;
          if (done >= anims.length && introRef.current === info) finishIntro();
        })
        .catch(() => {});
    }
    // Страховка: даже если onTransitionEnd/WAAPI finished не сработает,
    // интро-анимация гарантированно завершится и разблокирует доску.
    if (introTimerRef.current !== null) window.clearTimeout(introTimerRef.current);
    introTimerRef.current = window.setTimeout(() => {
      introTimerRef.current = null;
      if (introRef.current === info) finishIntro();
    }, INTRO_ANIM_MS + 50);
    // Сразу показываем актуальную позицию на только что смонтированной доске.
    // Если BoardCanvas ещё не смонтирован (BoardArea меряет размеры),
    // applyBoardRefresh сохранит отложенную синхронизацию.
    applyBoardRefresh(false);
    applyMoveBadge();
    applyArrows();
    return () => {
      const current = introRef.current;
      if (current === info) introRef.current = null;
      clearIntroTimers();
      for (const anim of info.animations) {
        try {
          anim.cancel();
        } catch {
          /* ignore */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intro?.nonce]);

  // Обратная анимация возврата к стартовому экрану: доска и плашки игроков
  // уезжают вниз, правая панель — вправо, стартовая карточка проявляется.
  useLayoutEffect(() => {
    if (startExitNonce === null) return;
    const left = leftPanelRef.current;
    const sidebar = sidebarRef.current;
    const card = exitStartCardRef.current;
    if (!left || !sidebar || !card) {
      finalizeStartExit();
      return;
    }
    const timing: KeyframeAnimationOptions = {
      duration: EXIT_ANIM_MS,
      easing: EXIT_EASE,
      fill: 'both',
    };
    const anims: Animation[] = [
      left.animate(
        [
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          { transform: 'translate3d(0, 48px, 0)', opacity: 0 },
        ],
        timing,
      ),
      sidebar.animate(
        [
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          { transform: 'translate3d(60px, 0, 0)', opacity: 0 },
        ],
        timing,
      ),
      card.animate(
        [
          { transform: 'translate3d(0, 0, 0) scale(0.94)', opacity: 0 },
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        ],
        timing,
      ),
    ];
    const info: { animations: Animation[]; timer: number | null } = {
      animations: anims,
      timer: null,
    };
    startExitRef.current = info;
    let done = 0;
    for (const anim of anims) {
      anim.finished
        .then(() => {
          done += 1;
          if (done >= anims.length && startExitRef.current === info) {
            if (info.timer !== null) {
              window.clearTimeout(info.timer);
              info.timer = null;
            }
            finalizeStartExit();
          }
        })
        .catch(() => {});
    }
    // Страховка, если WAAPI-событие finished не сработает.
    info.timer = window.setTimeout(() => {
      info.timer = null;
      if (startExitRef.current === info) finalizeStartExit();
    }, EXIT_ANIM_MS + 60);
    return () => {
      if (startExitRef.current === info) startExitRef.current = null;
      if (info.timer !== null) {
        window.clearTimeout(info.timer);
        info.timer = null;
      }
      for (const anim of anims) {
        try {
          anim.cancel();
        } catch {
          /* ignore */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startExitNonce]);

  // ======================================================================
  // Стабильные колбэки для мемоизированных доски и списка ходов
  // ======================================================================
  const boardMoveRequestedRef = useRef(handleBoardMoveRequested);
  boardMoveRequestedRef.current = handleBoardMoveRequested;
  const onBoardMoveRequested = useCallback(
    (move: { from: string; to: string; promotion?: string }) => boardMoveRequestedRef.current(move),
    [],
  );
  const boardAnimationFinishedRef = useRef(handleBoardAnimationFinished);
  boardAnimationFinishedRef.current = handleBoardAnimationFinished;
  const onBoardAnimationFinished = useCallback(() => boardAnimationFinishedRef.current(), []);
  const plySelectedRef = useRef(onPlySelected);
  plySelectedRef.current = onPlySelected;
  const onMovesSelectPly = useCallback((ply: number) => plySelectedRef.current(ply), []);
  const onBannerExitFinished = useCallback(() => setBannerExit(null), []);

  // ======================================================================
  // Рендер
  // ======================================================================
  if (!ready) {
    return <div className="app-root" ref={rootRef} />;
  }

  const s = settingsRef.current;
  const settingsSide: SideValue = s.humanColor;
  const pill = enginePill();
  const showHints = hintsVisible();
  const evalVisible = showHints;
  const evalResult = computeCurrentResult();
  const linesView = computeLinesView();
  const classView = computeClassView();
  const bars = computePlayerBars();
  const liveBanner = phase === 'game' ? computeBanner() : null;
  const banner = phase === 'game' ? bannerExit ?? liveBanner : null;
  const bannerExiting = phase === 'game' && bannerExit !== null;
  const play = playRef.current;
  const review = reviewRef.current;

  // Карточка матча (стартовый экран / интро-оверлей / сайдбар).
  const playCardCommon = {
    gameMode,
    onGameModeChange: changeGameMode,
    elo: s.elo,
    side: gameMode === 'online' ? onlineSide : settingsSide,
    timeControl: normalizeTimeControlId(s.timeControl),
    localAutoRotate,
    onLocalAutoRotateChange: changeLocalAutoRotate,
    online: {
      roomCode: onlineRoomCode,
      codeInput: joinCode,
      status: onlineStatus,
      error: onlineError,
      copied: onlineCopied,
      inGame: phase === 'game' && mode === 'play' && onlineActiveRef.current && gameMode === 'online',
      playOver: play.over,
      drawPending,
      rematchPending,
      onCodeInputChange: (value: string) => setJoinCodeBoth(value),
      onCreateRoom: createOnlineRoom,
      onJoinRoom: joinOnlineRoom,
      onCopyCode: copyOnlineCode,
      onCloseRoom: closeOnlineRoom,
      onOfferDraw: offerOnlineDraw,
    },
    onEloChange: onEloChanged,
    onSideChange: gameMode === 'online' ? onOnlineSideChanged : onSideChanged,
    onTimeControlChange: onTimeControlChanged,
    onNewGame: newPlayGame,
    onUndo: onUndo,
    onResign: onResign,
    onReview: convertPlayToReview,
  };

  const playCardSidebarProps = {
    ...playCardCommon,
    showActions: true,
    undoEnabled:
      (gameMode === 'stockfish' || gameMode === 'local') &&
      mode === 'play' &&
      !!play.records.length &&
      !undoAnimatingRef.current &&
      !play.timeForfeit,
    secondaryMode: play.over ? ('review' as const) : ('resign' as const),
    secondaryEnabled: play.over
      ? !!play.records.length
      : gameMode === 'online'
        ? onlineStatus === 'connected'
        : gameMode === 'local'
          ? true
          : !play.engineError,
  };

  const playCardIntroProps = {
    ...playCardCommon,
    showActions: true,
    undoEnabled: false,
    secondaryMode: 'resign' as const,
    secondaryEnabled: false,
  };

  const playCardStartProps = {
    ...playCardCommon,
    showActions: false,
    undoEnabled: false,
    secondaryMode: 'resign' as const,
    secondaryEnabled: false,
    animateHeight: true,
  };

  const renderReactionBursts = (color: Color) =>
    reactions
      .filter((item) => item.color === color)
      .map((item) => (
        <span
          key={item.id}
          className="player-reaction"
          aria-hidden="true"
          style={{
            left: boardGeom.size > 0 ? boardGeom.left + boardGeom.size - 54 : undefined,
          }}
        >
          {item.emoji}
        </span>
      ));

  const movesRecords = mode === 'play' ? play.records : review.records;
  const movesCurrent =
    mode === 'play' ? play.records.length : review.loaded ? review.index : 0;
  const movesInteractive = mode === 'review' ? review.loaded : false;
  const movesEmpty =
    mode === 'play'
      ? 'Ходов пока нет.\nСделайте первый ход — партия начнётся с классической позиции.'
      : !review.loaded
        ? 'Ходов пока нет.\nЗагрузите PGN, чтобы увидеть партию и её разбор.'
        : 'Ходов пока нет.';
  const movesFilter = mode === 'review' && review.loaded ? reviewFilterRef.current : null;
  const movesRev = movesVersionRef.current;
  const movesMarksVisible =
    showHints || (mode === 'play' && (gameMode === 'local' || gameMode === 'online'));
  const startScreenVisible = phase === 'start' && mode === 'play';

  const navLoaded = review.loaded;
  const navIdx = navLoaded ? review.index : 0;
  const navTotal = navLoaded ? review.records.length : 0;

  const trainingMode = mode === 'puzzles' || mode === 'learn';
  const puzzleState = puzzleRef.current;
  const puzzle = puzzleState ? currentPuzzle() : null;
  const learnState = learnRef.current;
  const puzzleHintSan =
    puzzleState && puzzle && puzzleState.step < puzzle.solution.length
      ? puzzle.solution[puzzleState.step]
      : null;
  const solvedPuzzlesSet = new Set(s.solvedPuzzles);
  const puzzleOrder = puzzleState ? puzzleState.order : trainingOrder();
  const puzzleFrontier = puzzleFrontierPos(puzzleOrder, solvedPuzzlesSet);

  return (
    <div className="app-root" ref={rootRef}>
      <div className="app-content">
        <Header
          mode={mode}
          gameMode={gameMode}
          onModeChange={setMode}
          engineText={pill.text}
          engineColor={pill.color}
          engineTip={pill.tip}
          sidebarVisible={sidebarVisible}
          showSidebarButton={!startScreenVisible && startExitNonce === null}
          onFlip={flipBoard}
          onToggleSidebar={toggleSidebar}
          onOpenSettings={openSettings}
        />

        {!startScreenVisible && (
          <div className={`app-body${startExitNonce !== null ? ' start-exit' : ''}`}>
            <div className="left-col" ref={leftPanelRef}>
              <div className="player-slot">
                {boardGeom.size > 0 &&
                  (['w', 'b'] as Color[]).map((color) => {
                    const bar = bars.byColor[color];
                    const active = bars.top.color === color;
                    return (
                      <div
                        key={color}
                        className={`player-bar-layer player-bar-layer-top${active ? ' active' : ''}`}
                        aria-hidden={!active}
                      >
                        <PlayerBar
                          color={bar.color}
                          name={bar.name}
                          subtitle={bar.subtitle}
                          status={bar.status}
                          statusKind={bar.statusKind}
                          material={bar.material}
                          clockMs={bar.clockMs}
                          clockActive={bar.clockActive}
                          clockTitle={bar.clockTitle}
                          style={{
                            left: boardGeom.left,
                            width: boardGeom.size,
                          }}
                        />
                      </div>
                    );
                  })}
                {renderReactionBursts(bars.top.color)}
              </div>

              <BoardArea
                boardRef={boardRef}
                initialTheme={s.boardTheme}
                initialPieceStyle={normalize_piece_style(s.pieceStyle)}
                evalVisible={evalVisible}
                evalResult={evalResult}
                banner={banner}
                bannerExiting={bannerExiting}
                onBannerAction={onBannerAction}
                onBannerExitFinished={onBannerExitFinished}
                onMoveRequested={onBoardMoveRequested}
                onAnimationFinished={onBoardAnimationFinished}
                onGeometry={handleGeometry}
              />

              <div className="player-slot">
                {boardGeom.size > 0 &&
                  (['w', 'b'] as Color[]).map((color) => {
                    const bar = bars.byColor[color];
                    const active = bars.bottom.color === color;
                    return (
                      <div
                        key={color}
                        className={`player-bar-layer player-bar-layer-bottom${active ? ' active' : ''}`}
                        aria-hidden={!active}
                      >
                        <PlayerBar
                          color={bar.color}
                          name={bar.name}
                          subtitle={bar.subtitle}
                          status={bar.status}
                          statusKind={bar.statusKind}
                          material={bar.material}
                          clockMs={bar.clockMs}
                          clockActive={bar.clockActive}
                          clockTitle={bar.clockTitle}
                          style={{
                            left: boardGeom.left,
                            width: boardGeom.size,
                          }}
                        />
                      </div>
                    );
                  })}
                {renderReactionBursts(bars.bottom.color)}
              </div>

              {mode === 'review' && (
                <div className="card nav-bar">
                  <div className="nav-label">
                    {navLoaded ? `Ход ${navIdx} из ${navTotal}` : 'Партия не загружена'}
                  </div>
                  <button
                    type="button"
                    className="nav-btn"
                    title="В начало (Home)"
                    disabled={!(navLoaded && navIdx > 0)}
                    onClick={() => onNavClicked('first')}
                  >
                    ⏮
                  </button>
                  <button
                    type="button"
                    className="nav-btn"
                    title="Предыдущий ход (←)"
                    disabled={!(navLoaded && navIdx > 0)}
                    onClick={() => onNavClicked('prev')}
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    className="nav-btn"
                    title="Следующий ход (→)"
                    disabled={!(navLoaded && navIdx < navTotal)}
                    onClick={() => onNavClicked('next')}
                  >
                    ▶
                  </button>
                  <button
                    type="button"
                    className="nav-btn"
                    title="В конец (End)"
                    disabled={!(navLoaded && navIdx < navTotal)}
                    onClick={() => onNavClicked('last')}
                  >
                    ⏭
                  </button>
                </div>
              )}
            </div>

            <div
              className={`sidebar-clip${sidebarVisible ? '' : ' hidden'}`}
              ref={sidebarRef}
            >
              <div className="sidebar-content">
                <div className="sidebar-scroll">
                  <div className="sidebar-inner mode-panel-anim" key={mode}>
                    {mode === 'play' && (
                      <div
                        ref={playCardSlotRef}
                        style={{ visibility: intro ? 'hidden' : 'visible' }}
                      >
                        <PlayControlCard {...playCardSidebarProps} />
                      </div>
                    )}
                    {mode === 'play' &&
                      gameMode === 'online' &&
                      (onlineStatus === 'connected' || onlineStatus === 'disconnected') && (
                        <>
                          {(incomingDraw || incomingRematch) && (
                            <div
                              className="card online-notice-card"
                              key={incomingDraw ? 'draw-offer' : 'rematch-offer'}
                            >
                              <div className="online-notice-title">
                                {incomingDraw ? 'Соперник предлагает ничью' : 'Соперник предлагает реванш'}
                              </div>
                              <div className="online-notice-sub">
                                {incomingDraw
                                  ? 'Согласиться на ничью или отклонить предложение?'
                                  : 'Сыграть ещё одну партию в этой же комнате?'}
                              </div>
                              <div className="online-notice-actions">
                                {incomingDraw ? (
                                  <>
                                    <button type="button" className="btn-primary" onClick={acceptOnlineDraw}>
                                      Принять
                                    </button>
                                    <button type="button" className="btn-secondary" onClick={declineOnlineDraw}>
                                      Отклонить
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button type="button" className="btn-primary" onClick={acceptOnlineRematch}>
                                      Принять
                                    </button>
                                    <button type="button" className="btn-secondary" onClick={declineOnlineRematch}>
                                      Отклонить
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                          {!incomingDraw && !incomingRematch && (drawPending || rematchPending) && (
                            <div className="card online-notice-card subtle">
                              <div className="online-notice-title">
                                {drawPending
                                  ? 'Предложение ничьей отправлено'
                                  : 'Ожидание согласия на реванш…'}
                              </div>
                            </div>
                          )}
                          <OnlineChat
                            open={chatOpen}
                            unread={unreadChat}
                            messages={chatMessages}
                            disabled={onlineStatus !== 'connected'}
                            onToggle={toggleChat}
                            onSendMessage={sendChatMessage}
                            onSendReaction={sendReaction}
                          />
                        </>
                      )}
                    {mode === 'review' && (
                      <ReviewControlCard
                        review={review}
                        filter={reviewFilterRef.current}
                        onFilterChange={(key) => {
                          reviewFilterRef.current = key && (CATEGORY_ORDER as string[]).includes(key) ? key : null;
                          rerender();
                        }}
                        onLoadPgn={() => setPgnOpen(true)}
                        onAnalyze={onAnalyzeClicked}
                      />
                    )}
                    {mode === 'puzzles' && puzzleState && puzzle && (
                      <PuzzlesPanel
                        puzzle={puzzle}
                        index={puzzleState.pos}
                        total={puzzleState.order.length}
                        status={puzzleState.status}
                        turn={puzzleState.board.turn() as Color}
                        moveNo={Math.floor(puzzleState.step / 2) + 1}
                        moveTotal={Math.ceil(puzzle.solution.length / 2)}
                        rating={s.puzzleRating}
                        streak={s.puzzleStreak}
                        solvedCount={s.solvedPuzzles.length}
                        hintShown={puzzleState.hintShown}
                        hintSan={puzzleState.hintShown ? puzzleHintSan : null}
                        lastGain={puzzleState.lastGain}
                        order={puzzleOrder}
                        solvedIds={solvedPuzzlesSet}
                        frontierPos={puzzleFrontier}
                        canUndo={puzzleState.status === 'wrong' && !!puzzleState.wrongRecord}
                        onSelectPuzzle={handlePuzzleSelect}
                        onUndo={handlePuzzleUndo}
                        onRetry={handlePuzzleRetry}
                        onHint={handlePuzzleHint}
                        onNext={handlePuzzleNext}
                      />
                    )}
                    {mode === 'learn' && learnState && (
                      <LearnPanel
                        lessons={LESSONS}
                        lessonIndex={learnState.lessonIndex}
                        taskIndex={learnState.taskIndex}
                        completedLessons={new Set(s.lessonsCompleted)}
                        doneTasks={learnState.doneTasks}
                        taskStatus={learnState.status}
                        turn={learnState.board.turn() as Color}
                        onSelectLesson={handleLearnSelectLesson}
                        onRetryTask={handleLearnRetry}
                        onNextTask={handleLearnNext}
                      />
                    )}
                    {showHints && classView && <ClassificationCard view={classView} />}
                    {showHints && linesView && <LinesCard view={linesView} />}
                    {!trainingMode && (
                      <div className="moves-host" ref={movesHostRef}>
                        <MovesCard
                          records={movesRecords}
                          revision={movesRev}
                          currentIndex={movesCurrent}
                          interactive={movesInteractive}
                          emptyText={movesEmpty}
                          marksVisible={movesMarksVisible}
                          filter={movesFilter}
                          onSelectPly={onMovesSelectPly}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {startScreenVisible && (
        <div className="start-overlay">
          <div className="start-card-wrap" ref={startCardRef}>
            <PlayControlCard {...playCardStartProps} />
          </div>
        </div>
      )}

      {startExitNonce !== null && (
        <>
          <div className="exit-blocker" aria-hidden="true" />
          <div className="start-overlay start-overlay-exit" aria-hidden="true">
            <div className="start-card-wrap" ref={exitStartCardRef}>
              <PlayControlCard {...playCardStartProps} />
            </div>
          </div>
        </>
      )}

      {intro && (
        <div
          className="intro-card"
          ref={overlayCardRef}
          style={{
            left: intro.startRect.left,
            top: intro.startRect.top,
            width: intro.startRect.width,
            height: intro.startRect.height,
          }}
        >
          <PlayControlCard {...playCardIntroProps} />
        </div>
      )}

      {settingsOpen && (
        <SettingsDialog
          settings={{ ...settingsRef.current }}
          onPreviewTheme={previewTheme}
          onPreviewPiece={previewPiece}
          onPreviewUiTheme={previewUiTheme}
          onPreviewAccent={previewAccent}
          onCancel={cancelSettings}
          onSave={saveSettingsFromDialog}
          onNotify={(text) => showToast(text, 'success')}
        />
      )}

      {pgnOpen && (
        <PgnDialog
          initialText={lastPgnTextRef.current}
          recentGames={recentGames}
          onCancel={() => setPgnOpen(false)}
          onLoad={(parsed, raw) => {
            lastPgnTextRef.current = raw;
            setPgnOpen(false);
            applyParsedGame(parsed, raw);
          }}
        />
      )}

      {pendingModeSwitch && (
        <div
          className="confirm-backdrop backdrop-blur-md"
          role="presentation"
          onClick={cancelModeSwitch}
        >
          <div
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-mode-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-title" id="confirm-mode-title">
              Прервать текущую партию?
            </div>
            <div className="confirm-text">
              Партия ещё не завершена. Прервать её и переключить режим игры?
            </div>
            <div className="confirm-actions">
              <button type="button" className="btn-secondary" onClick={cancelModeSwitch}>
                Отмена
              </button>
              <button
                type="button"
                className="btn-danger confirm-confirm-btn"
                onClick={confirmModeSwitch}
              >
                Прервать и переключить
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast toast={toast} onDone={dismissToast} />
    </div>
  );
}
