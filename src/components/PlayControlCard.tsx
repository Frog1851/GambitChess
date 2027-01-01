import { eloLevelName } from '../lib/analysis';
import {
  TIME_CONTROL_CATEGORIES,
  getTimeControl,
  timeControlTitle,
  timeControlsByCategory,
  type TimeControlCategory,
} from '../lib/timeControl';
import { GSlider } from './ui';

export type SideValue = 'white' | 'black' | 'random';

interface Props {
  elo: number;
  eloMax?: number;
  side: SideValue;
  timeControl: string;
  showActions: boolean;
  undoEnabled: boolean;
  secondaryMode: 'resign' | 'review';
  secondaryEnabled: boolean;
  onEloChange: (value: number) => void;
  onSideChange: (side: SideValue) => void;
  onTimeControlChange: (id: string) => void;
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
  timeControl,
  showActions,
  undoEnabled,
  secondaryMode,
  secondaryEnabled,
  onEloChange,
  onSideChange,
  onTimeControlChange,
  onNewGame,
  onUndo,
  onResign,
  onReview,
}: Props) {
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
