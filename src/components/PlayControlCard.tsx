import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { eloLevelName } from '../lib/analysis';
import type { GameMode } from '../types';
import type { OnlineStatus } from '../lib/online';
import {
  TIME_CONTROL_CATEGORIES,
  getTimeControl,
  timeControlTitle,
  timeControlsByCategory,
  type TimeControlCategory,
} from '../lib/timeControl';
import { GSlider } from './ui';

export type SideValue = 'white' | 'black' | 'random';

export interface OnlineCardState {
  roomCode: string;
  codeInput: string;
  status: OnlineStatus;
  error: string;
  copied: boolean;
  inGame: boolean;
  playOver: boolean;
  drawPending: boolean;
  rematchPending: boolean;
  onCodeInputChange: (value: string) => void;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  onCopyCode: () => void;
  onCloseRoom: () => void;
  onOfferDraw: () => void;
}

interface Props {
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  elo: number;
  eloMax?: number;
  side: SideValue;
  timeControl: string;
  showActions: boolean;
  undoEnabled: boolean;
  secondaryMode: 'resign' | 'review';
  secondaryEnabled: boolean;
  localAutoRotate: boolean;
  onLocalAutoRotateChange: (value: boolean) => void;
  online: OnlineCardState;
  onEloChange: (value: number) => void;
  onSideChange: (side: SideValue) => void;
  onTimeControlChange: (id: string) => void;
  onNewGame: () => void;
  onUndo: () => void;
  onResign: () => void;
  onReview: () => void;
  /** Плавно анимировать высоту карточки при смене вкладки режима (стартовый экран). */
  animateHeight?: boolean;
}

const SIDE_LABELS: [SideValue, string][] = [
  ['white', 'Белые'],
  ['black', 'Чёрные'],
  ['random', 'Случайно'],
];

const GAME_MODES: [GameMode, string][] = [
  ['stockfish', 'Против Stockfish'],
  ['online', 'С другом онлайн'],
  ['local', 'Вдвоём за одним ПК'],
];

export function PlayControlCard({
  gameMode,
  onGameModeChange,
  elo,
  eloMax = 3190,
  side,
  timeControl,
  showActions,
  undoEnabled,
  secondaryMode,
  secondaryEnabled,
  localAutoRotate,
  onLocalAutoRotateChange,
  online,
  onEloChange,
  onSideChange,
  onTimeControlChange,
  onNewGame,
  onUndo,
  onResign,
  onReview,
  animateHeight = false,
}: Props) {
  const modeBoxRef = useRef<HTMLDivElement>(null);
  const modeBtnRefs = useRef<Partial<Record<GameMode, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!animateHeight) return;
    const node = contentRef.current;
    if (!node) return;
    let alive = true;
    const update = () => {
      if (!alive) return;
      const next = node.getBoundingClientRect().height;
      setContentHeight((prev) =>
        prev !== null && Math.abs(prev - next) < 0.5 ? prev : next,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    window.addEventListener('resize', update);
    document.fonts?.ready.then(update).catch(() => {});
    return () => {
      alive = false;
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [animateHeight]);

  useLayoutEffect(() => {
    const box = modeBoxRef.current;
    if (!box) return;
    let alive = true;
    const update = () => {
      if (!alive) return;
      const active = modeBtnRefs.current[gameMode];
      if (!active || !box) return;
      const boxRect = box.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      const x = rect.left - boxRect.left - box.clientLeft;
      const y = rect.top - boxRect.top - box.clientTop;
      const w = rect.width;
      const h = rect.height;
      setIndicator((prev) =>
        prev &&
        Math.abs(prev.x - x) < 0.1 &&
        Math.abs(prev.y - y) < 0.1 &&
        Math.abs(prev.w - w) < 0.1 &&
        Math.abs(prev.h - h) < 0.1
          ? prev
          : { x, y, w, h },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    const active = modeBtnRefs.current[gameMode];
    if (active) observer.observe(active);
    window.addEventListener('resize', update);
    document.fonts?.ready.then(update).catch(() => {});
    return () => {
      alive = false;
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [gameMode]);

  const handleSlider = (raw: number) => {
    const snapped = Math.max(100, Math.min(eloMax, Math.round(raw / 10) * 10));
    onEloChange(snapped);
  };
  const activePreset = getTimeControl(timeControl);
  const activeCategory = activePreset.category;
  const categoryPresets = timeControlsByCategory(activeCategory);
  const selectCategory = (category: TimeControlCategory) => {
    if (category === activeCategory) return;
    const preset = timeControlsByCategory(category)[0];
    if (preset) onTimeControlChange(preset.id);
  };

  const title =
    gameMode === 'stockfish'
      ? 'Матч со Stockfish'
      : gameMode === 'online'
        ? 'Онлайн-комната'
        : 'Игра вдвоём';
  const badge =
    gameMode === 'stockfish' ? 'UCI · локально' : gameMode === 'online' ? 'P2P · WebRTC' : 'Локально · 1 ПК';

  const colorRow = (
    <div className="color-row">
      <div className="section-label">Ваш цвет</div>
      <div className="segment">
        {SIDE_LABELS.map(([value, text]) => (
          <button
            key={value}
            type="button"
            className={`seg-btn${side === value ? ' active' : ''}`}
            onClick={() => onSideChange(value)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );

  const timeBlock = (
    <div className="tc-block">
      <div className="tc-head">
        <div className="section-label">Контроль времени</div>
        <div className="tc-current" title={timeControlTitle(activePreset)}>
          {activeCategory === 'none' ? '∞ Без таймера' : activePreset.label}
        </div>
      </div>
      <div className="tc-cats">
        {TIME_CONTROL_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`tc-cat-btn${activeCategory === cat.id ? ' active' : ''}`}
            title={cat.id === 'none' ? 'Без таймера — время не ограничено' : `Контроль времени: ${cat.title}`}
            onClick={() => selectCategory(cat.id)}
          >
            {cat.id === 'none' ? `${cat.title} ∞` : cat.title}
          </button>
        ))}
      </div>
      {activeCategory === 'none' ? (
        <div className="tc-none-note">Часы выключены — игра без ограничения времени.</div>
      ) : (
        <div className="tc-presets">
          {categoryPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`tc-preset-btn${preset.id === activePreset.id ? ' active' : ''}`}
              title={timeControlTitle(preset)}
              onClick={() => onTimeControlChange(preset.id)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const onlineColorText =
    side === 'white' ? 'Белые' : side === 'black' ? 'Чёрные' : 'Случайно';
  const onlineTimeText =
    activeCategory === 'none'
      ? 'Без таймера'
      : `${TIME_CONTROL_CATEGORIES.find((cat) => cat.id === activeCategory)?.title ?? ''} ${activePreset.label}`.trim();
  const onlineStatus = online.status;
  const onlineIdle = onlineStatus === 'idle' || onlineStatus === 'error';

  let onlinePanel: ReactNode = null;
  if (onlineIdle) {
    onlinePanel = (
      <div className="online-panel">
        {colorRow}
        {timeBlock}
        <div className="online-create-block">
          <div className="online-block-caption">Создать комнату</div>
          <div className="online-block-hint">Получите короткий код и отправьте его другу.</div>
          <button type="button" className="btn-primary online-create-btn" onClick={online.onCreateRoom}>
            Создать комнату
          </button>
        </div>
        <div className="online-divider"><span>или войти по коду</span></div>
        <div className="online-join-block">
          <input
            className="online-code-input"
            type="text"
            value={online.codeInput}
            maxLength={24}
            spellCheck={false}
            autoComplete="off"
            placeholder="GAMBIT-4821"
            aria-label="Код комнаты"
            onChange={(e) => online.onCodeInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                online.onJoinRoom();
              }
            }}
          />
          <button
            type="button"
            className="btn-secondary online-join-btn"
            onClick={online.onJoinRoom}
          >
            Подключиться
          </button>
        </div>
        {onlineStatus === 'error' && online.error && (
          <div className="online-error" role="alert">{online.error}</div>
        )}
      </div>
    );
  } else if (onlineStatus === 'waiting') {
    onlinePanel = (
      <div className="online-panel">
        <div className="online-room-code-box">
          <div className="online-room-code-label">Код комнаты</div>
          <div className="online-room-code">{online.roomCode}</div>
          <button
            type="button"
            className={`btn-secondary online-copy-btn${online.copied ? ' copied' : ''}`}
            onClick={online.onCopyCode}
          >
            {online.copied ? 'Скопировано ✓' : 'Копировать'}
          </button>
        </div>
        <div className="online-waiting">
          <span className="online-spinner" aria-hidden="true" />
          <span>
            Ожидание подключения друга<span className="online-dots" aria-hidden="true">…</span>
          </span>
        </div>
        <div className="online-summary">
          <span>Цвет: {onlineColorText}</span>
          <span>Режим: {onlineTimeText}</span>
        </div>
        <button type="button" className="btn-secondary online-close-btn" onClick={online.onCloseRoom}>
          Закрыть комнату
        </button>
      </div>
    );
  } else if (onlineStatus === 'joining' || onlineStatus === 'connecting') {
    onlinePanel = (
      <div className="online-panel">
        <div className="online-room-code-box compact">
          <div className="online-room-code-label">Комната</div>
          <div className="online-room-code">{online.roomCode}</div>
        </div>
        <div className="online-connecting-card">
          <span className="online-spinner" aria-hidden="true" />
          <div className="online-connecting-text">
            <div className="online-connecting-title">
              {onlineStatus === 'joining' ? 'Подключение к комнате' : 'Синхронизация партии'}
              <span className="online-dots" aria-hidden="true">…</span>
            </div>
            <div className="online-connecting-sub">
              {onlineStatus === 'joining'
                ? 'Ищем друга по коду комнаты…'
                : 'Друг найден! Подготавливаем доску…'}
            </div>
          </div>
        </div>
        {onlineStatus === 'connecting' && online.error && (
          <div className="online-error" role="alert">{online.error}</div>
        )}
        <button type="button" className="btn-secondary online-close-btn" onClick={online.onCloseRoom}>
          Отмена
        </button>
      </div>
    );
  } else if (onlineStatus === 'connected') {
    onlinePanel = (
      <div className="online-panel">
        <div className="online-room-connected">
          <div>
            <div className="online-room-code-label">Комната</div>
            <div className="online-room-code small">{online.roomCode}</div>
          </div>
          <div className="online-live-pill">
            <span className="online-live-dot" aria-hidden="true" />
            На связи
          </div>
        </div>
        {online.inGame && (
          <>
            <div className="online-summary">
              <span>Партия синхронизирована по P2P</span>
            </div>
            <button
              type="button"
              className="btn-secondary online-draw-btn"
              disabled={online.playOver || online.drawPending}
              onClick={online.onOfferDraw}
            >
              {online.playOver
                ? 'Партия завершена'
                : online.drawPending
                  ? 'Ничья предложена…'
                  : 'Предложить ничью'}
            </button>
            {online.rematchPending && (
              <div className="online-pending-note">Ожидание согласия соперника на реванш…</div>
            )}
          </>
        )}
        <button type="button" className="btn-ghost online-leave-btn" onClick={online.onCloseRoom}>
          Покинуть комнату
        </button>
      </div>
    );
  } else if (onlineStatus === 'disconnected') {
    onlinePanel = (
      <div className="online-panel">
        <div className="online-error" role="alert">
          Соперник отключился. Комната осталась открытой — можно вернуться в меню и создать новую.
        </div>
        <button type="button" className="btn-secondary online-close-btn" onClick={online.onCloseRoom}>
          Закрыть комнату
        </button>
      </div>
    );
  }

  return (
    <div
      className={`card play-card${showActions ? '' : ' no-actions'}${animateHeight ? ' play-card-animated' : ''}`}
      style={
        animateHeight
          ? {
              height: contentHeight !== null ? contentHeight : undefined,
              overflow: 'hidden',
              transition: 'height 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : undefined
      }
    >
      <div className="play-card-inner" ref={contentRef}>
      <div className="card-head">
        <div className="card-title">{title}</div>
        <div className="uci-badge">{badge}</div>
      </div>

      <div className="game-mode-switch" role="tablist" ref={modeBoxRef}>
        {indicator && (
          <span
            className="game-mode-indicator"
            aria-hidden="true"
            style={{
              transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
              width: `${indicator.w}px`,
              height: `${indicator.h}px`,
            }}
          />
        )}
        {GAME_MODES.map(([value, text]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={gameMode === value}
            ref={(node) => {
              modeBtnRefs.current[value] = node;
            }}
            className={`game-mode-btn${gameMode === value ? ' active' : ''}`}
            onClick={() => onGameModeChange(value)}
          >
            {text}
          </button>
        ))}
      </div>

      <div className="game-mode-content" key={gameMode}>
        {gameMode === 'stockfish' && (
          <>
            {colorRow}
            {timeBlock}
            <div className="elo-row">
              <div className="section-label">Сила соперника</div>
              <div className="elo-value">{elo}</div>
              <div className="elo-meta">ELO · {eloLevelName(elo)}</div>
            </div>

            <GSlider min={100} max={eloMax} step={10} value={elo} onChange={handleSlider} ariaLabel="Сила соперника" />

            <div className="slider-ends">
              <span>100</span>
              <span className="slider-ends-mid">сила игры Stockfish</span>
              <span>{eloMax}</span>
            </div>

            <button type="button" className="btn-primary play-new-btn" onClick={onNewGame}>
              Новая партия
            </button>
          </>
        )}

        {gameMode === 'online' && onlinePanel}

        {gameMode === 'local' && (
          <>
            {timeBlock}
            <div className="local-toggle-row">
              <div className="local-toggle-text">
                <div className="section-label">Автоповорот доски после хода</div>
                <div className="local-toggle-hint">Доска плавно поворачивается к следующему игроку.</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={localAutoRotate}
                aria-label="Автоповорот доски после хода"
                className={`toggle-switch${localAutoRotate ? ' on' : ''}`}
                onClick={() => onLocalAutoRotateChange(!localAutoRotate)}
              >
                <span className="toggle-knob" />
              </button>
            </div>
            <button type="button" className="btn-primary play-new-btn" onClick={onNewGame}>
              {showActions ? 'Новая партия' : 'Начать партию'}
            </button>
          </>
        )}
      </div>

      {showActions && gameMode !== 'online' && (
        <div className="play-actions">
          <button
            type="button"
            className="btn-secondary undo-btn"
            disabled={!undoEnabled}
            title="Отменить последний ход (ваш и ответ Stockfish)"
            onClick={onUndo}
          >
            ↶&nbsp;&nbsp;Отменить ход
          </button>
          {secondaryMode === 'resign' ? (
            <button
              type="button"
              className="btn-danger secondary-action-btn"
              disabled={!secondaryEnabled}
              title="Завершить партию поражением"
              onClick={onResign}
            >
              Сдаться
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary secondary-action-btn"
              disabled={!secondaryEnabled}
              title="Открыть сыгранную партию в режиме разбора"
              onClick={onReview}
            >
              Разобрать
            </button>
          )}
        </div>
      )}

      {showActions && gameMode === 'online' && (
        <div className="play-actions">
          <button
            type="button"
            className="btn-danger online-resign-btn"
            disabled={!secondaryEnabled || online.playOver}
            title="Сдаться — соперник получит победу"
            onClick={onResign}
          >
            Сдаться
          </button>
          {secondaryMode === 'review' && (
            <button
              type="button"
              className="btn-secondary secondary-action-btn"
              disabled={!secondaryEnabled}
              title="Открыть сыгранную партию в режиме разбора"
              onClick={onReview}
            >
              Разобрать
            </button>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
