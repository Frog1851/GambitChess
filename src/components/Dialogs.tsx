import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { AppSettings, GameMode, ParsedGame, RecentGame } from '../types';
import {
  ACCENT_COLORS,
  BOARD_THEMES,
  PIECE_STYLES,
  UI_THEMES,
  normalizeAccent,
  normalize_piece_style,
  normalizeUiTheme,
  type BoardTheme,
  type PieceStyle,
  type UiThemeOption,
} from '../lib/theme';
import { PgnError, SAMPLE_PGN, parsePgnText } from '../lib/pgn';
import { api } from '../lib/engine';
import { PieceImg } from './PieceImg';
import { GSlider } from './ui';

// ===========================================================================
// Загрузка PGN
// ===========================================================================
interface PgnDialogProps {
  initialText: string;
  recentGames: RecentGame[];
  onCancel: () => void;
  onLoad: (parsed: ParsedGame, rawText: string) => void;
}

type PgnTab = 'editor' | 'history';

function recentModeLabel(mode: GameMode): string {
  if (mode === 'online') return 'Онлайн с другом';
  if (mode === 'local') return 'Вдвоём за одним ПК';
  return 'Против Stockfish';
}

function formatRecentDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isPgnFileName(name: string): boolean {
  return /\.(pgn|txt)$/i.test(name.trim());
}

export function PgnDialog({ initialText, recentGames, onCancel, onLoad }: PgnDialogProps) {
  const [text, setText] = useState(initialText);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<PgnTab>('editor');
  const [dragOver, setDragOver] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  useEffect(() => {
    editorRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  const tryLoad = () => {
    try {
      const parsed = parsePgnText(text);
      onLoad(parsed, text);
    } catch (err) {
      const message = err instanceof PgnError ? err.message : `Не удалось разобрать PGN: ${(err as Error).message}`;
      setError(message);
      editorRef.current?.focus();
    }
  };

  const applyLoadedPgn = (rawText: string) => {
    const content = rawText.replace(/^\uFEFF/, '');
    setTab('editor');
    setText(content);
    setError('');
    try {
      const parsed = parsePgnText(content);
      onLoadRef.current(parsed, content);
    } catch (err) {
      const message = err instanceof PgnError ? err.message : `Не удалось разобрать PGN: ${(err as Error).message}`;
      setError(message);
      window.setTimeout(() => editorRef.current?.focus(), 0);
    }
  };

  const readPgnPath = async (path: string) => {
    try {
      const content = await api.readPgnFile(path);
      applyLoadedPgn(content);
    } catch (err) {
      setTab('editor');
      setError(`Не удалось прочитать файл: ${String((err as Error)?.message || err)}`);
    }
  };

  const loadLocalFile = async (file: File) => {
    if (!isPgnFileName(file.name)) {
      setTab('editor');
      setError('Выберите файл с расширением .pgn или .txt.');
      return;
    }
    try {
      const content = await file.text();
      if (!content.trim()) {
        setTab('editor');
        setError('Файл пуст — выберите другой PGN.');
        return;
      }
      applyLoadedPgn(content);
    } catch {
      setTab('editor');
      setError(`Не удалось прочитать файл «${file.name}».`);
    }
  };

  const pickFile = async () => {
    setError('');
    let chosen: string | null = null;
    try {
      const picked = await open({
        multiple: false,
        directory: false,
        title: 'Выберите PGN-файл',
        filters: [
          { name: 'Шахматные партии (*.pgn, *.txt)', extensions: ['pgn', 'txt'] },
          { name: 'Все файлы', extensions: ['*'] },
        ],
      });
      if (typeof picked === 'string' && picked) chosen = picked;
    } catch {
      // В обычном браузере (вне Tauri) используем скрытый input.
      fileInputRef.current?.click();
      return;
    }
    if (chosen) await readPgnPath(chosen);
  };

  const pasteFromClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        setError('Буфер обмена пуст — скопируйте PGN с сайта и попробуйте снова.');
        return;
      }
      setTab('editor');
      setText(clip.trim());
      setError('');
    } catch {
      setError('Не удалось прочитать буфер обмена — вставьте PGN клавишами Ctrl+V.');
    }
  };

  const loadRecentGame = (game: RecentGame) => {
    setTab('editor');
    setText(game.pgn);
    setError('');
    try {
      const parsed = parsePgnText(game.pgn);
      onLoadRef.current(parsed, game.pgn);
    } catch (err) {
      const message = err instanceof PgnError ? err.message : `Не удалось разобрать PGN: ${(err as Error).message}`;
      setError(message);
      window.setTimeout(() => editorRef.current?.focus(), 0);
    }
  };

  // Перетаскивание файлов из проводника в Tauri (системные drag-drop события).
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    try {
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (disposed || event.payload.type !== 'drop') return;
          const paths = event.payload.paths || [];
          const path = paths.find((item) => isPgnFileName(item)) || paths[0];
          if (!path) return;
          if (!isPgnFileName(path)) {
            setTab('editor');
            setError('Перетащите файл с расширением .pgn или .txt.');
            return;
          }
          void readPgnPath(path);
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      /* вне Tauri — работает обычный HTML5 drag-and-drop */
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // При открытии истории фокус не нужен в скрытом поле.
  useEffect(() => {
    if (tab === 'editor') window.setTimeout(() => editorRef.current?.focus(), 0);
  }, [tab]);

  return (
    <div className="modal-backdrop">
      <div className="dialog pgn-dialog" role="dialog" aria-modal="true">
        <div className="dialog-title">Загрузить партию из PGN</div>
        <div className="dialog-subtitle">
          Вставьте запись с Chess.com, Lichess или любого другого сайта, выберите файл с диска или
          откройте недавнюю партию — Stockfish оценит каждый ход и объяснит ошибки.
        </div>

        <div className="settings-tabs pgn-tabs" role="tablist" aria-label="Способ загрузки PGN">
          <div
            className="settings-tabs-indicator"
            style={{ '--tab-index': tab === 'editor' ? 0 : 1 } as CSSProperties}
            aria-hidden="true"
          />
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'editor'}
            className={`settings-tab${tab === 'editor' ? ' active' : ''}`}
            onClick={() => {
              setTab('editor');
              setError('');
            }}
          >
            Вставить / Файл PGN
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={`settings-tab${tab === 'history' ? ' active' : ''}`}
            onClick={() => {
              setTab('history');
              setError('');
            }}
          >
            История партий{recentGames.length ? ` (${recentGames.length})` : ''}
          </button>
        </div>

        {tab === 'editor' ? (
          <>
            <textarea
              ref={editorRef}
              className={`text-input pgn-editor${dragOver ? ' pgn-editor-dragover' : ''}`}
              value={text}
              spellCheck={false}
              placeholder={
                '[Event "Live Chess"]\n[White "PlayerOne"]\n[Black "PlayerTwo"]\n[Result "1-0"]\n\n' +
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ... 1-0\n\n' +
                'Сюда же можно перетащить файл .pgn или .txt'
              }
              onChange={(e) => setText(e.target.value)}
              onDragOver={(e) => {
                if (!e.dataTransfer?.types?.includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                if (!dragOver) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer?.files?.[0];
                if (file) void loadLocalFile(file);
              }}
              onKeyDown={(e) => {
                if (e.ctrlKey && (e.key === 'Enter' || e.key === 'Return')) {
                  e.preventDefault();
                  tryLoad();
                }
              }}
            />
            {error && <div className="error-label">{error}</div>}
            <div className="pgn-footer">
              <button
                type="button"
                className="btn-secondary"
                title="Вставить текст из буфера обмена (Ctrl+V)"
                onClick={pasteFromClipboard}
              >
                Вставить из буфера
              </button>
              <button
                type="button"
                className="btn-secondary"
                title="Выбрать файл .pgn или .txt в проводнике"
                onClick={() => void pickFile()}
              >
                Выбрать файл...
              </button>
              <button
                type="button"
                className="btn-ghost"
                title="Подставить «Оперную партию» Морфи (1858)"
                onClick={() => {
                  setText(SAMPLE_PGN);
                  setError('');
                }}
              >
                Пример партии
              </button>
              <div className="flex-spacer" />
              <button type="button" className="btn-secondary" onClick={onCancel}>
                Отмена
              </button>
              <button type="button" className="btn-primary" onClick={tryLoad}>
                Загрузить и разобрать
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="pgn-history" role="tabpanel">
              {recentGames.length === 0 ? (
                <div className="pgn-history-empty">
                  <div className="pgn-history-empty-title">Сыгранных партий пока нет</div>
                  <div className="pgn-history-empty-text">
                    Завершите партию против Stockfish, онлайн-соперника или вдвоём за одним ПК —
                    она появится здесь, и её можно будет открыть на разбор в один клик.
                  </div>
                </div>
              ) : (
                recentGames.map((game) => (
                  <button
                    key={game.id}
                    type="button"
                    className="pgn-history-row"
                    title="Открыть партию на разбор"
                    onClick={() => loadRecentGame(game)}
                  >
                    <div className="pgn-history-main">
                      <div className="pgn-history-players">
                        <span>{game.white || 'Белые'}</span>
                        <span className="pgn-history-vs">—</span>
                        <span>{game.black || 'Чёрные'}</span>
                      </div>
                      <div className="pgn-history-meta">
                        <span>{recentModeLabel(game.mode)}</span>
                        <span>·</span>
                        <span>{formatRecentDate(game.playedAt)}</span>
                        {game.resultTitle && (
                          <>
                            <span>·</span>
                            <span>{game.resultTitle}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className={`pgn-history-result pgn-result-${(game.result || '*').replace(/[^0-9a-z]+/gi, '') || 'none'}`}>
                      {game.result || '*'}
                    </div>
                  </button>
                ))
              )}
            </div>
            {error && <div className="error-label">{error}</div>}
            <div className="pgn-footer">
              <div className="hint pgn-history-hint">Нажмите на партию, чтобы сразу открыть её на разбор.</div>
              <div className="flex-spacer" />
              <button type="button" className="btn-secondary" onClick={onCancel}>
                Закрыть
              </button>
            </div>
          </>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pgn,.txt,text/plain"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void loadLocalFile(file);
          }}
        />
      </div>
    </div>
  );
}

// ===========================================================================
// Настройки
// ===========================================================================
function ThemePreview({ theme, large = false }: { theme: BoardTheme; large?: boolean }) {
  const boardClass = `mini-board${large ? ' mini-board-lg' : ''}`;
  if (theme.image) {
    const style: CSSProperties = {
      backgroundImage: `url(/boards/${theme.image})`,
    };
    return <div className={`${boardClass} mini-board-texture`} style={style} />;
  }
  const cells = [];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const light = (row + col) % 2 === 0;
      cells.push(
        <div
          key={`${row}-${col}`}
          className="mini-cell"
          style={{ backgroundColor: light ? theme.light : theme.dark }}
        />,
      );
    }
  }
  return <div className={boardClass}>{cells}</div>;
}

const PIECE_PREVIEW_TOP = ['r', 'n', 'b', 'q'];
const PIECE_PREVIEW_BOTTOM = ['P', 'N', 'B', 'K'];

function PiecePreview({ style, large = false }: { style: PieceStyle; large?: boolean }) {
  const cells = [];
  const rows = [PIECE_PREVIEW_TOP, PIECE_PREVIEW_BOTTOM];
  const pieceSize = large ? 30.96 : 20.64;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const light = (row + col) % 2 === 0;
      cells.push(
        <div
          key={`${row}-${col}`}
          className="mini-cell mini-cell-piece"
          style={{ backgroundColor: light ? '#EBECD0' : '#739552' }}
        >
          <PieceImg symbol={rows[row][col]} styleId={style.id} size={pieceSize} className="mini-piece" />
        </div>,
      );
    }
  }
  return <div className={`mini-board${large ? ' mini-board-lg' : ''}`}>{cells}</div>;
}

function UiThemePreview({ theme, accentColor }: { theme: UiThemeOption; accentColor: string }) {
  const p = theme.preview;
  return (
    <div
      className="ui-theme-preview"
      style={
        {
          backgroundColor: p.bg,
          borderColor: p.border,
          '--preview-accent': accentColor,
        } as CSSProperties
      }
    >
      <div className="ui-theme-preview-head" style={{ backgroundColor: p.surface, borderColor: p.border }}>
        <span style={{ backgroundColor: p.text }} />
        <span style={{ backgroundColor: 'var(--preview-accent, #3DDC97)' }} />
      </div>
      <div className="ui-theme-preview-body">
        <div className="ui-theme-preview-card" style={{ backgroundColor: p.surface, borderColor: p.border }}>
          <span style={{ backgroundColor: p.text }} />
          <span style={{ backgroundColor: p.muted }} />
        </div>
        <div className="ui-theme-preview-card" style={{ backgroundColor: p.surface2, borderColor: p.border }}>
          <span style={{ backgroundColor: 'var(--preview-accent, #3DDC97)' }} />
          <span style={{ backgroundColor: p.muted }} />
        </div>
      </div>
    </div>
  );
}

interface SettingsDialogProps {
  settings: AppSettings;
  onPreviewTheme: (id: string) => void;
  onPreviewPiece: (id: string) => void;
  onPreviewUiTheme: (id: string) => void;
  onPreviewAccent: (id: string) => void;
  onCancel: () => void;
  onSave: (next: AppSettings) => void;
  onNotify: (text: string) => void;
}

const ISSUES_URL = 'https://github.com/Frog1851/GambitChess/issues/new';
const DISCORD_TAG = 'froggy10287';
const CLOSE_ANIM_MS = 200;

type SettingsTab = 'app' | 'board' | 'pieces';

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'app', label: 'Тема приложения' },
  { id: 'board', label: 'Тема доски' },
  { id: 'pieces', label: 'Тема фигур' },
];

export function SettingsDialog({
  settings,
  onPreviewTheme,
  onPreviewPiece,
  onPreviewUiTheme,
  onPreviewAccent,
  onCancel,
  onSave,
  onNotify,
}: SettingsDialogProps) {
  const cpuMax = Math.max(1, Math.min(32, navigator.hardwareConcurrency || 2));
  const [enginePath, setEnginePath] = useState(settings.enginePath || '');
  const [threads, setThreads] = useState(Math.max(1, Math.min(cpuMax, settings.threads)));
  const [hashMb, setHashMb] = useState(Math.max(16, Math.min(2048, settings.hashMb)));
  const [depth, setDepth] = useState(Math.max(10, Math.min(20, settings.depth)));
  const [themeId, setThemeId] = useState(settings.boardTheme);
  const [pieceStyle, setPieceStyle] = useState(normalize_piece_style(settings.pieceStyle));
  const [uiTheme, setUiTheme] = useState(normalizeUiTheme(settings.uiTheme));
  const [accent, setAccent] = useState(normalizeAccent(settings.accent));
  const [arrows, setArrows] = useState(settings.arrows);
  const [sound, setSound] = useState(settings.sound);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<SettingsTab>('app');
  const [tabDir, setTabDir] = useState(1);
  const [closing, setClosing] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const beginClose = (after: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    closeTimerRef.current = window.setTimeout(
      () => {
        closeTimerRef.current = null;
        after();
      },
      reduced ? 0 : CLOSE_ANIM_MS,
    );
  };

  const requestCancel = () => beginClose(() => onCancelRef.current());

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        requestCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tabIndex = Math.max(0, SETTINGS_TABS.findIndex((t) => t.id === tab));

  const switchTab = (next: SettingsTab) => {
    if (next === tab) return;
    const from = SETTINGS_TABS.findIndex((t) => t.id === tab);
    const to = SETTINGS_TABS.findIndex((t) => t.id === next);
    setTabDir(to >= from ? 1 : -1);
    setTab(next);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const selectTheme = (id: string) => {
    if (id === themeId) return;
    setThemeId(id);
    onPreviewTheme(id);
  };

  const selectPiece = (id: string) => {
    const normalized = normalize_piece_style(id);
    if (normalized === pieceStyle) return;
    setPieceStyle(normalized);
    onPreviewPiece(normalized);
  };

  const selectUiTheme = (id: string) => {
    const normalized = normalizeUiTheme(id);
    if (normalized === uiTheme) return;
    setUiTheme(normalized);
    onPreviewUiTheme(normalized);
  };

  const selectAccent = (id: string) => {
    const normalized = normalizeAccent(id);
    if (normalized === accent) return;
    setAccent(normalized);
    onPreviewAccent(normalized);
  };

  const browse = async () => {
    try {
      const current = enginePath.trim();
      let defaultPath: string | undefined;
      if (current) {
        const idx = Math.max(current.lastIndexOf('\\'), current.lastIndexOf('/'));
        if (idx > 0) defaultPath = current.slice(0, idx);
      }
      const chosen = await open({
        multiple: false,
        directory: false,
        title: 'Выберите бинарник Stockfish',
        defaultPath,
        filters: [
          { name: 'Исполняемые файлы', extensions: ['exe'] },
          { name: 'Все файлы', extensions: ['*'] },
        ],
      });
      if (typeof chosen === 'string' && chosen) {
        setEnginePath(chosen);
        setError('');
      }
    } catch {
      /* диалог выбора файла недоступен */
    }
  };

  const tryAccept = async () => {
    if (saving || closingRef.current) return;
    const pathText = enginePath.trim().replace(/^"+|"+$/g, '');
    if (!pathText) {
      setError('Укажите путь к Stockfish — без движка анализ и игра недоступны.');
      return;
    }
    setSaving(true);
    let exists = false;
    try {
      exists = await api.fileExists(pathText);
    } catch {
      exists = false;
    }
    setSaving(false);
    if (!exists) {
      setError(`Файл не найден: ${pathText}`);
      return;
    }
    beginClose(() => {
      onSave({
        ...settings,
        enginePath: pathText,
        threads: Math.max(1, Math.min(cpuMax, threads)),
        hashMb: Math.max(16, Math.min(2048, hashMb)),
        depth: Math.max(10, Math.min(20, depth)),
        arrows,
        sound,
        boardTheme: themeId,
        pieceStyle,
        uiTheme,
        accent,
      });
    });
  };

  const openIssues = async () => {
    try {
      await openUrl(ISSUES_URL);
    } catch {
      try {
        window.open(ISSUES_URL, '_blank', 'noopener,noreferrer');
      } catch {
        /* внешний браузер недоступен */
      }
    }
  };

  const copyDiscordTag = async () => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(DISCORD_TAG);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const area = document.createElement('textarea');
        area.value = DISCORD_TAG;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        area.style.pointerEvents = 'none';
        document.body.appendChild(area);
        area.select();
        copied = document.execCommand('copy');
        area.remove();
      } catch {
        /* буфер обмена недоступен */
      }
    }
    onNotify('Тег Discord скопирован!');
  };

  return (
    <div
      className={`modal-backdrop settings-backdrop${closing ? ' is-closing' : ''}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestCancel();
      }}
    >
      <div className="dialog settings-dialog" role="dialog" aria-modal="true" aria-label="Настройки">
        <div className="settings-head">
          <div className="dialog-title">Настройки</div>
          <button
            type="button"
            className="icon-btn settings-close-btn"
            aria-label="Закрыть настройки"
            title="Закрыть"
            onClick={requestCancel}
          >
            ✕
          </button>
        </div>

        <div
          className="settings-tabs"
          role="tablist"
          aria-label="Разделы настроек"
          style={{ '--tab-index': tabIndex } as CSSProperties}
        >
          <span className="settings-tabs-indicator" aria-hidden="true" />
          {SETTINGS_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`settings-tab${tab === item.id ? ' active' : ''}`}
              onClick={() => switchTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="dialog-scroll settings-tab-scroll" ref={scrollRef}>
          <div
            key={tab}
            className="settings-content settings-tab-pane"
            role="tabpanel"
            style={{ '--tab-shift': `${tabDir * 12}px` } as CSSProperties}
          >
            {tab === 'app' && (
              <>
                <div className="settings-section">ТЕМА ИНТЕРФЕЙСА</div>
                <div className="section-label">Тема окна</div>
                <div className="options-grid options-grid-4">
                  {UI_THEMES.map((ui) => (
                    <button
                      key={ui.id}
                      type="button"
                      className={`option-card${ui.id === uiTheme ? ' selected' : ''}`}
                      title={`Тема интерфейса «${ui.title}»`}
                      onClick={() => selectUiTheme(ui.id)}
                    >
                      <div className="option-preview">
                        <UiThemePreview
                          theme={ui}
                          accentColor={
                            (ACCENT_COLORS.find((a) => a.id === accent) || ACCENT_COLORS[0]).color
                          }
                        />
                      </div>
                      <div className="option-title">{ui.title}</div>
                    </button>
                  ))}
                </div>

                <div className="section-label">Акцентный цвет кнопок и выделений</div>
                <div className="accent-row">
                  {ACCENT_COLORS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`accent-swatch${item.id === accent ? ' selected' : ''}`}
                      title={`Акцент «${item.title}»`}
                      onClick={() => selectAccent(item.id)}
                    >
                      <span className="accent-dot" style={{ backgroundColor: item.color }} />
                      <span>{item.title}</span>
                    </button>
                  ))}
                </div>
                <div className="hint">
                  Тема окна и акцент применяются сразу при выборе и сохраняются для следующих запусков.
                </div>

                <div className="settings-section">ОБЩИЕ ПАРАМЕТРЫ</div>
                <button type="button" className="check-row" onClick={() => setArrows((v) => !v)}>
                  <span className={`checkbox${arrows ? ' checked' : ''}`}>
                    {arrows && <img src="/assets/icons/check.png" alt="" draggable={false} />}
                  </span>
                  <span>Показывать стрелки лучших ходов на доске</span>
                </button>
                <button type="button" className="check-row" onClick={() => setSound((v) => !v)}>
                  <span className={`checkbox${sound ? ' checked' : ''}`}>
                    {sound && <img src="/assets/icons/check.png" alt="" draggable={false} />}
                  </span>
                  <span>Звуки ходов и взятий</span>
                </button>

                <div className="settings-section">ДВИЖОК STOCKFISH</div>
                <div className="section-label">Путь к исполняемому файлу</div>
                <div className="path-row">
                  <input
                    className="text-input"
                    value={enginePath}
                    placeholder="engine/stockfish.exe"
                    spellCheck={false}
                    onChange={(e) => setEnginePath(e.target.value)}
                  />
                  <button type="button" className="btn-secondary" onClick={browse}>
                    Обзор…
                  </button>
                </div>
                <div className="hint">
                  Подключение идёт по протоколу UCI. После смены пути или ресурсов движок перезапустится.
                </div>

                <div className="slider-block">
                  <div className="slider-head">
                    <span className="section-label">Потоки анализа</span>
                    <span className="slider-value">{threads}</span>
                  </div>
                  <GSlider min={1} max={cpuMax} step={1} value={threads} onChange={setThreads} />
                  <div className="slider-ends">
                    <span>1</span>
                    <span>{cpuMax}</span>
                  </div>
                </div>

                <div className="slider-block">
                  <div className="slider-head">
                    <span className="section-label">Хеш-таблица</span>
                    <span className="slider-value">{hashMb} МБ</span>
                  </div>
                  <GSlider min={16} max={2048} step={16} value={hashMb} onChange={setHashMb} />
                  <div className="slider-ends">
                    <span>16 МБ</span>
                    <span>2048 МБ</span>
                  </div>
                </div>

                <div className="settings-section">АНАЛИЗ</div>
                <div className="slider-block">
                  <div className="slider-head">
                    <span className="section-label">Глубина анализа</span>
                    <span className="slider-value">глубина {depth}</span>
                  </div>
                  <GSlider min={10} max={20} step={1} value={depth} onChange={setDepth} />
                  <div className="slider-ends">
                    <span>10</span>
                    <span>20</span>
                  </div>
                </div>
                <div className="hint">
                  14 — хороший баланс скорости и точности. Глубина 18+ даёт более тонкую оценку, но разбор
                  партии занимает больше времени.
                </div>
              </>
            )}

            {tab === 'board' && (
              <>
                <div className="settings-section">ТЕКСТУРА ДОСКИ · {BOARD_THEMES.length}</div>
                <div className="hint">
                  Тема применяется сразу при выборе и сохраняется для следующих запусков.
                </div>
                <div className="options-grid options-grid-skin">
                  {BOARD_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      className={`option-card option-card-lg${theme.id === themeId ? ' selected' : ''}`}
                      title={`Тема доски «${theme.title}»`}
                      onClick={() => selectTheme(theme.id)}
                    >
                      <div className="option-preview">
                        <ThemePreview theme={theme} large />
                      </div>
                      <div className="option-title">{theme.title}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {tab === 'pieces' && (
              <>
                <div className="settings-section">НАБОР ФИГУР · {PIECE_STYLES.length}</div>
                <div className="hint">
                  Тема фигур применяется сразу при выборе и сохраняется для следующих запусков.
                </div>
                <div className="options-grid options-grid-skin">
                  {PIECE_STYLES.map((style) => (
                    <button
                      key={style.id}
                      type="button"
                      className={`option-card option-card-lg${style.id === pieceStyle ? ' selected' : ''}`}
                      title={`Стиль фигур «${style.title}»`}
                      onClick={() => selectPiece(style.id)}
                    >
                      <div className="option-preview">
                        <PiecePreview style={style} large />
                      </div>
                      <div className="option-title">{style.title}</div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="settings-feedback">
          <div className="settings-feedback-text">Нашли баг или есть идея? Сообщите автору:</div>
          <div className="settings-feedback-actions">
            <button type="button" className="btn-secondary settings-feedback-btn" onClick={openIssues}>
              GitHub Issues
            </button>
            <button type="button" className="btn-secondary settings-feedback-btn" onClick={copyDiscordTag}>
              Discord: {DISCORD_TAG}
            </button>
          </div>
        </div>

        {error && <div className="error-label">{error}</div>}
        <div className="dialog-footer">
          <button type="button" className="btn-secondary" onClick={requestCancel}>
            Отмена
          </button>
          <button type="button" className="btn-primary" onClick={tryAccept} disabled={saving}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
