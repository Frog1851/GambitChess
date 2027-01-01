interface HeaderProps {
  mode: 'play' | 'review';
  onModeChange: (mode: 'play' | 'review') => void;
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
      <div className="mode-switch" role="tablist">
        <button
          type="button"
          className={`mode-btn${mode === 'play' ? ' active' : ''}`}
          onClick={() => onModeChange('play')}
        >
          Игра со Stockfish
        </button>
        <button
          type="button"
          className={`mode-btn${mode === 'review' ? ' active' : ''}`}
          onClick={() => onModeChange('review')}
        >
          Разбор партии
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
