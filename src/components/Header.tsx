import { useLayoutEffect, useRef, useState } from 'react';
import type { AppMode, GameMode } from '../types';

interface HeaderProps {
  mode: AppMode;
  gameMode: GameMode;
  onModeChange: (mode: AppMode) => void;
  engineText: string;
  engineColor: string;
  engineTip: string;
  sidebarVisible: boolean;
  showSidebarButton: boolean;
  sidebarDisabled?: boolean;
  onFlip: () => void;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
}

export function Header({
  mode,
  gameMode,
  onModeChange,
  engineText,
  engineColor,
  engineTip,
  sidebarVisible,
  showSidebarButton,
  sidebarDisabled,
  onFlip,
  onToggleSidebar,
  onOpenSettings,
}: HeaderProps) {
  const switchRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Partial<Record<AppMode, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const playTabLabel =
    gameMode === 'online'
      ? 'Игра онлайн'
      : gameMode === 'local'
        ? 'Игра вдвоём'
        : 'Игра со Stockfish';

  useLayoutEffect(() => {
    const box = switchRef.current;
    if (!box) return;
    let alive = true;
    const update = () => {
      if (!alive) return;
      const active = buttonRefs.current[mode];
      if (!active || !box) return;
      const boxRect = box.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      const x = rect.left - boxRect.left - box.clientLeft;
      const y = rect.top - boxRect.top - box.clientTop;
      const w = rect.width;
      const h = rect.height;
      setIndicator((prev) =>
        prev && Math.abs(prev.x - x) < 0.1 && Math.abs(prev.y - y) < 0.1 && Math.abs(prev.w - w) < 0.1 && Math.abs(prev.h - h) < 0.1
          ? prev
          : { x, y, w, h },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    const active = buttonRefs.current[mode];
    if (active) observer.observe(active);
    window.addEventListener('resize', update);
    document.fonts?.ready.then(update).catch(() => {});
    return () => {
      alive = false;
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [mode]);

  return (
    <header className="app-header">
      <div className="brand">
        <img className="brand-logo" src="/assets/icon.ico" alt="" draggable={false} />
        <div className="brand-text">
          <div className="brand-title">GambitChess</div>
          <div className="brand-sub">ШАХМАТЫ СО STOCKFISH</div>
        </div>
      </div>
      <div className="header-spacer" />
      <div className="mode-switch" role="tablist" ref={switchRef}>
        {indicator && (
          <span
            className="mode-indicator"
            aria-hidden="true"
            style={{
              transform: `translate3d(${indicator.x}px, ${indicator.y}px, 0)`,
              width: `${indicator.w}px`,
              height: `${indicator.h}px`,
            }}
          />
        )}
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'play'}
          ref={(node) => { buttonRefs.current.play = node; }}
          className={`mode-btn${mode === 'play' ? ' active' : ''}`}
          onClick={() => onModeChange('play')}
        >
          {playTabLabel}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'review'}
          ref={(node) => { buttonRefs.current.review = node; }}
          className={`mode-btn${mode === 'review' ? ' active' : ''}`}
          onClick={() => onModeChange('review')}
        >
          Разбор партии
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'puzzles'}
          ref={(node) => { buttonRefs.current.puzzles = node; }}
          className={`mode-btn${mode === 'puzzles' ? ' active' : ''}`}
          onClick={() => onModeChange('puzzles')}
        >
          Задачи
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'learn'}
          ref={(node) => { buttonRefs.current.learn = node; }}
          className={`mode-btn${mode === 'learn' ? ' active' : ''}`}
          onClick={() => onModeChange('learn')}
        >
          Обучение
        </button>
      </div>
      <div className="header-spacer" />
      <div className="engine-pill" title={engineTip}>
        <span className="engine-dot" style={{ color: engineColor }}>
          ●
        </span>
        <span className="engine-text">{engineText}</span>
      </div>
      <button type="button" className="icon-btn" title="Перевернуть доску (F)" onClick={onFlip}>
        ⇅
      </button>
      {showSidebarButton && (
        <button
          type="button"
          className="icon-btn"
          disabled={sidebarDisabled}
          title={sidebarVisible ? 'Скрыть правую панель (Tab / F11)' : 'Показать правую панель (Tab / F11)'}
          onClick={onToggleSidebar}
        >
          {sidebarVisible ? '▶' : '◀'}
        </button>
      )}
      <button type="button" className="icon-btn" title="Настройки" onClick={onOpenSettings}>
        ⚙
      </button>
    </header>
  );
}
