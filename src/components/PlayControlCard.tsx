import { eloLevelName } from '../lib/analysis';
import { GSlider } from './ui';

export type SideValue = 'white' | 'black' | 'random';

interface Props {
  elo: number;
  eloMax?: number;
  side: SideValue;
  showActions: boolean;
  undoEnabled: boolean;
  secondaryMode: 'resign' | 'review';
  secondaryEnabled: boolean;
  onEloChange: (value: number) => void;
  onSideChange: (side: SideValue) => void;
  onNewGame: () => void;
  onUndo: () => void;
  onResign: () => void;
  onReview: () => void;
}

const SIDE_LABELS: [SideValue, string][] = [
  ['white', 'Белые'],
  ['black', 'Чёрные'],
  ['random', 'Случайно'],
];

export function PlayControlCard({
  elo,
  eloMax = 3190,
  side,
  showActions,
  undoEnabled,
  secondaryMode,
  secondaryEnabled,
  onEloChange,
  onSideChange,
  onNewGame,
  onUndo,
  onResign,
  onReview,
}: Props) {
  const handleSlider = (raw: number) => {
    const snapped = Math.max(100, Math.min(eloMax, Math.round(raw / 10) * 10));
    onEloChange(snapped);
  };
  return (
    <div className={`card play-card${showActions ? '' : ' no-actions'}`}>
      <div className="card-head">
        <div className="card-title">Матч со Stockfish</div>
        <div className="uci-badge">UCI · локально</div>
      </div>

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

      {showActions && (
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
    </div>
  );
}
