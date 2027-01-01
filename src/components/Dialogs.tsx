import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import type { AppSettings, ParsedGame } from '../types';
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
  onCancel: () => void;
  onLoad: (parsed: ParsedGame, rawText: string) => void;
}

export function PgnDialog({ initialText, onCancel, onLoad }: PgnDialogProps) {
  const [text, setText] = useState(initialText);
  const [error, setError] = useState('');
  const editorRef = useRef<HTMLTextAreaElement>(null);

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

  const pasteFromClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        setError('Буфер обмена пуст — скопируйте PGN с сайта и попробуйте снова.');
        return;
      }
      setText(clip.trim());
      setError('');
    } catch {
      setError('Не удалось прочитать буфер обмена — вставьте PGN клавишами Ctrl+V.');
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="dialog pgn-dialog" role="dialog" aria-modal="true">
        <div className="dialog-title">Загрузить партию из PGN</div>
        <div className="dialog-subtitle">
          Вставьте запись с Chess.com, Lichess или любого другого сайта — Stockfish оценит каждый ход и
          объяснит ошибки.
        </div>
        <textarea
          ref={editorRef}
          className="text-input pgn-editor"
          value={text}
          spellCheck={false}
          placeholder={
            '[Event "Live Chess"]\n[White "PlayerOne"]\n[Black "PlayerTwo"]\n[Result "1-0"]\n\n' +
            '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ... 1-0'
          }
          onChange={(e) => setText(e.target.value)}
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
      </div>
    </div>
  );
}

// ===========================================================================
// Настройки
// ===========================================================================
function ThemePreview({ theme }: { theme: BoardTheme }) {
  if (theme.image) {
    const style: CSSProperties = {
      backgroundImage: `url(/boards/${theme.image})`,
    };
    return <div className="mini-board mini-board-texture" style={style} />;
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
  return <div className="mini-board">{cells}</div>;
}

const PIECE_PREVIEW_TOP = ['r', 'n', 'b', 'q'];
const PIECE_PREVIEW_BOTTOM = ['P', 'N', 'B', 'K'];

function PiecePreview({ style }: { style: PieceStyle }) {
  const cells = [];
  const rows = [PIECE_PREVIEW_TOP, PIECE_PREVIEW_BOTTOM];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const light = (row + col) % 2 === 0;
      cells.push(
        <div
          key={`${row}-${col}`}
          className="mini-cell mini-cell-piece"
          style={{ backgroundColor: light ? '#EBECD0' : '#739552' }}
        >
          <PieceImg symbol={rows[row][col]} styleId={style.id} size={20.64} className="mini-piece" />
        </div>,
      );
    }
  }
  return <div className="mini-board">{cells}</div>;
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
}

export function SettingsDialog({
  settings,
  onPreviewTheme,
  onPreviewPiece,
  onPreviewUiTheme,
  onPreviewAccent,
  onCancel,
  onSave,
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
    if (saving) return;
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
  };

  return (
    <div className="modal-backdrop">
      <div className="dialog settings-dialog" role="dialog" aria-modal="true">
        <div className="dialog-scroll">
          <div className="settings-content">
            <div className="dialog-title">Настройки</div>
            <div className="dialog-subtitle">
              Движок Stockfish, глубина анализа, тема доски, стиль фигур, тема интерфейса, звук и подсказки на доске.
            </div>

            {/* --- Движок --- */}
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

            {/* --- Анализ --- */}
            <div className="settings-section">АНАЛИЗ И ИНТЕРФЕЙС</div>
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

            {/* --- Доска --- */}
            <div className="settings-section">ДОСКА</div>
            <div className="options-grid">
              {BOARD_THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={`option-card${theme.id === themeId ? ' selected' : ''}`}
                  title={`Тема доски «${theme.title}»`}
                  onClick={() => selectTheme(theme.id)}
                >
                  <div className="option-preview">
                    <ThemePreview theme={theme} />
                  </div>
                  <div className="option-title">{theme.title}</div>
                </button>
              ))}
            </div>
            <div className="hint">Тема применяется сразу при выборе и сохраняется для следующих запусков.</div>

            <div className="section-label">Стиль фигур</div>
            <div className="options-grid">
              {PIECE_STYLES.map((style) => (
                <button
                  key={style.id}
                  type="button"
                  className={`option-card${style.id === pieceStyle ? ' selected' : ''}`}
                  title={`Стиль фигур «${style.title}»`}
                  onClick={() => selectPiece(style.id)}
                >
                  <div className="option-preview">
                    <PiecePreview style={style} />
                  </div>
                  <div className="option-title">{style.title}</div>
                </button>
              ))}
            </div>
            <div className="hint">Скин фигур применяется сразу при выборе и сохраняется для следующих запусков.</div>

            {/* --- Тема интерфейса --- */}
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
            <div className="hint">Тема окна и акцент применяются сразу при выборе и сохраняются для следующих запусков.</div>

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
          </div>
        </div>

        {error && <div className="error-label">{error}</div>}
        <div className="dialog-footer">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            Отмена
          </button>
          <button type="button" className="btn-primary" onClick={tryAccept}>
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
