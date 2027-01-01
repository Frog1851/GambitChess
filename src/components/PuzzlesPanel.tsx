// Правая панель режима «Задачи»: статус, рейтинг, серия и прогресс.
import { PUZZLES, PUZZLE_THEME_LABELS, type Puzzle } from '../lib/puzzles';
import type { Color } from '../types';

export type PuzzleStatus = 'solving' | 'wrong' | 'opponent' | 'solved';

interface PuzzlesPanelProps {
  puzzle: Puzzle;
  index: number;
  total: number;
  status: PuzzleStatus;
  turn: Color;
  moveNo: number;
  moveTotal: number;
  rating: number;
  streak: number;
  solvedCount: number;
  hintShown: boolean;
  hintSan: string | null;
  lastGain: number | null;
  order: number[];
  solvedIds: Set<string>;
  frontierPos: number;
  canUndo: boolean;
  onSelectPuzzle: (pos: number) => void;
  onUndo: () => void;
  onRetry: () => void;
  onHint: () => void;
  onNext: () => void;
}

const LEVEL_STEP = 100;
const MAX_RATING = 3000;

export function PuzzlesPanel({
  puzzle,
  index,
  total,
  status,
  turn,
  moveNo,
  moveTotal,
  rating,
  streak,
  solvedCount,
  hintShown,
  hintSan,
  lastGain,
  order,
  solvedIds,
  frontierPos,
  canUndo,
  onSelectPuzzle,
  onUndo,
  onRetry,
  onHint,
  onNext,
}: PuzzlesPanelProps) {
  const level = Math.floor(rating / LEVEL_STEP) * LEVEL_STEP;
  const nextLevel = Math.min(MAX_RATING, level + LEVEL_STEP);
  const pct = Math.max(0, Math.min(100, ((rating - level) / LEVEL_STEP) * 100));
  const toNext = Math.max(0, nextLevel - rating);
  const turnLabel = turn === 'w' ? 'Ход белых' : 'Ход чёрных';
  const themeLabel = PUZZLE_THEME_LABELS[puzzle.theme] || puzzle.title;

  return (
    <div className="training-panel">
      <div className="card training-head">
        <div className="card-head">
          <div className="card-title training-title">
            <span className="training-icon" aria-hidden="true">🧩</span>
            Задачи
          </div>
          <span className="training-pill">{themeLabel}</span>
        </div>
        <div className="training-sub">
          Задача {index + 1} из {total} · Сложность {puzzle.rating}
        </div>
      </div>

      <div className="card training-card puzzle-status-wrap">
        {status === 'solved' && (
          <div className="puzzle-status puzzle-status-solved training-card-in" key={`${puzzle.id}:solved`} aria-live="polite">
            <div className="puzzle-status-head">
              <span className="status-check" aria-hidden="true">✓</span>
              <span>Решено!</span>
            </div>
            <div className="puzzle-status-text">
              {lastGain && lastGain > 0
                ? `Отличная тактика! Рейтинг +${lastGain}.`
                : 'Задача решена верно.'}
            </div>
            <button type="button" className="btn-primary training-btn-full" onClick={onNext}>
              Следующая задача →
            </button>
          </div>
        )}

        {status === 'wrong' && (
          <div className="puzzle-status puzzle-status-wrong training-card-in" key={`${puzzle.id}:wrong`} aria-live="polite">
            <div className="puzzle-status-head">
              <span className="status-cross" aria-hidden="true">✕</span>
              <span>Неверно, попробуйте ещё раз</span>
            </div>
            <div className="puzzle-status-text">
              {hintSan ? (
                <>Подсказка: сыграйте <strong>{hintSan}</strong>.</>
              ) : (
                'Этот ход не решает задачу. Можно повторить попытку или взять подсказку.'
              )}
            </div>
            <div className="puzzle-wrong-actions">
              <button
                type="button"
                className="btn-primary training-btn-full puzzle-undo-btn"
                onClick={onUndo}
                disabled={!canUndo}
              >
                ↶ Отменить ход
              </button>
              <div className="training-actions">
                <button type="button" className="btn-secondary training-btn" onClick={onRetry}>
                  Повторить
                </button>
                <button type="button" className="btn-secondary training-btn" onClick={onHint}>
                  Подсказка
                </button>
              </div>
            </div>
          </div>
        )}

        {status === 'opponent' && (
          <div className="puzzle-status puzzle-status-opponent training-card-in" key={`${puzzle.id}:opponent`} aria-live="polite">
            <div className="puzzle-status-head">
              <span className="status-dot" aria-hidden="true" />
              <span>Соперник отвечает…</span>
            </div>
            <div className="puzzle-status-text">Ход соперника по решению задачи — подождите немного.</div>
          </div>
        )}

        {status === 'solving' && (
          <div className="puzzle-status puzzle-status-turn training-card-in" key={`${puzzle.id}:solving`} aria-live="polite">
            <div className="puzzle-status-head">
              <span className={`turn-dot turn-dot-${turn}`} aria-hidden="true" />
              <span>{turnLabel}</span>
            </div>
            <div className="puzzle-status-text">
              {moveTotal > 1 ? `Шаг ${moveNo} из ${moveTotal}. ` : ''}
              Найдите сильнейший ход за {turn === 'w' ? 'белых' : 'чёрных'}.
            </div>
            {hintShown && hintSan ? (
              <div className="puzzle-hint-line">
                💡 Подсказка: сыграйте <strong>{hintSan}</strong>
              </div>
            ) : (
              <button type="button" className="btn-secondary training-btn training-btn-full" onClick={onHint}>
                💡 Подсказка
              </button>
            )}
          </div>
        )}
      </div>

      <div className="card training-card puzzle-map-card">
        <div className="card-head">
          <div className="section-label">ВЫБОР ЗАДАЧИ</div>
          <span className="puzzle-map-progress">{solvedCount} / {total}</span>
        </div>
        <div className="puzzle-map" role="list" aria-label="Список задач">
          {order.map((puzzleIdx, pos) => {
            const item = PUZZLES[puzzleIdx];
            if (!item) return null;
            const solved = solvedIds.has(item.id);
            const unlocked = solved || pos === frontierPos;
            const current = pos === index;
            return (
              <button
                key={item.id}
                type="button"
                role="listitem"
                className={`puzzle-map-item${current ? ' current' : ''}${solved ? ' solved' : ''}${unlocked ? '' : ' locked'}`}
                disabled={!unlocked}
                title={
                  unlocked
                    ? `Задача ${pos + 1} · ${item.title} · сложность ${item.rating}`
                    : `Задача ${pos + 1} · закрыто — решите предыдущие задачи`
                }
                onClick={() => onSelectPuzzle(pos)}
              >
                <span className="puzzle-map-num">{pos + 1}</span>
                <span className="puzzle-map-rating">{item.rating}</span>
                <span className="puzzle-map-mark" aria-label={solved ? 'Решено' : unlocked ? 'Доступно' : 'Закрыто'}>
                  {solved ? '✓' : !unlocked ? '🔒' : current ? '●' : '▶'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card training-card puzzle-rating-card">
        <div className="card-head">
          <div className="section-label">РЕЙТИНГ ЗАДАЧ</div>
          <div className="puzzle-rating-value">{rating}</div>
        </div>
        <div className="puzzle-level-row">
          <span>Уровень {level}</span>
          <span>{rating >= MAX_RATING ? 'Максимум' : `до ${nextLevel}: ${toNext}`}</span>
        </div>
        <div
          className="puzzle-progress"
          role="progressbar"
          aria-label="Прогресс до следующего уровня"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
        >
          <div className="puzzle-progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="puzzle-stats-row">
          <div className="puzzle-stat puzzle-stat-streak" title="Серия решённых задач подряд">
            <span className="puzzle-fire" aria-hidden="true">🔥</span>
            <span>Серия:&nbsp;<strong>{streak}</strong></span>
          </div>
          <div className="puzzle-stat" title="Всего решено задач">
            Решено:&nbsp;<strong>{solvedCount}</strong>
          </div>
        </div>
        <div className="hint">
          +10…+20 рейтинга за решение задачи, −5 за ошибку. Ошибка сбрасывает серию.
        </div>
      </div>
    </div>
  );
}

