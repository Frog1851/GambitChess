import type { CSSProperties } from 'react';
import type { CategoryKey, ReviewSession } from '../types';
import {
  CATEGORIES,
  CATEGORY_ORDER,
  categoryCounts,
  elide,
  pluralRu,
  prettyResult,
} from '../lib/analysis';
import { badgeUrl } from '../lib/pieces';
import { rgba } from '../lib/theme';

interface Props {
  review: ReviewSession;
  filter: CategoryKey | null;
  onFilterChange: (key: CategoryKey | null) => void;
  onLoadPgn: () => void;
  onAnalyze: () => void;
}

function chipStyle(color: string): CSSProperties {
  return {
    '--chip-color': color,
    '--chip-bg': rgba(color, 20),
    '--chip-bg-hover': rgba(color, 42),
    '--chip-bd': rgba(color, 58),
    '--chip-bd-hover': rgba(color, 155),
    '--chip-bg-checked': rgba(color, 68),
    '--chip-bg-checked-hover': rgba(color, 86),
    '--chip-bd-checked': color,
  } as CSSProperties;
}

export function ReviewControlCard({ review, filter, onFilterChange, onLoadPgn, onAnalyze }: Props) {
  if (!review.loaded) {
    return (
      <div className="card review-card">
        <div className="card-title">Разбор партии</div>
        <div className="muted-desc">
          Вставьте партию с Chess.com или другого сайта — Stockfish оценит каждый ход, покажет лучшие
          продолжения и найдёт ошибки.
        </div>
        <button type="button" className="btn-primary" onClick={onLoadPgn}>
          Загрузить PGN
        </button>
      </div>
    );
  }

  const headers = review.headers;
  let white = (headers.White || 'Белые').trim() || 'Белые';
  let black = (headers.Black || 'Чёрные').trim() || 'Чёрные';
  if (white === '?') white = 'Белые';
  if (black === '?') black = 'Чёрные';

  const parts: string[] = [];
  const event = (headers.Event || '').trim();
  const date = (headers.Date || '').trim();
  if (event && event !== '?' && event !== '??') parts.push(event);
  if (date && !date.startsWith('????')) {
    parts.push(date.replace('.??.??', '').replace('.??', ''));
  }
  const count = review.records.length;
  parts.push(`${count} ${pluralRu(count, 'ход', 'хода', 'ходов')}`);
  const players = `${white || 'Белые'} — ${black || 'Чёрные'}`;
  const meta = parts.join(' · ');

  const counts = categoryCounts(review.records);

  let progressMode: 'idle' | 'running' | 'finished' | 'error' = 'idle';
  let progressText = 'Готов к анализу';
  let progressValue = 0;
  let progressMax = 1;
  let progressVisible = false;
  if (review.batchRunning) {
    progressMode = 'running';
    progressText = `Анализ… ${review.batchDone} из ${review.batchTotal}`;
    progressMax = Math.max(1, review.batchTotal);
    progressValue = Math.min(review.batchDone, progressMax);
    progressVisible = true;
  } else if (review.batchError) {
    progressMode = 'error';
    progressText = review.batchErrorText || 'Анализ недоступен — проверьте движок';
  } else if (review.batchTotal > 0 && review.batchDone >= review.batchTotal) {
    progressMode = 'finished';
    progressText = `Анализ завершён · ${review.batchTotal} ${pluralRu(review.batchTotal, 'позиция', 'позиции', 'позиций')}`;
    progressMax = review.batchTotal;
    progressValue = review.batchTotal;
    progressVisible = true;
  }

  return (
    <div className="card review-card">
      <div className="card-head">
        <div className="card-title">Разбор партии</div>
        <div className="result-pill" title="Результат партии">
          {prettyResult(review.result)}
        </div>
      </div>

      <div className="players-label" title={players}>
        {elide(players, 42)}
      </div>
      <div className="hint" title={meta}>
        {elide(meta, 52)}
      </div>

      <div className="review-buttons">
        <button type="button" className="btn-primary review-load-btn" onClick={onLoadPgn}>
          Загрузить PGN
        </button>
        <button
          type="button"
          className="btn-secondary"
          title="Заново запустить анализ всех позиций партии"
          disabled={review.batchRunning}
          onClick={onAnalyze}
        >
          Анализировать
        </button>
      </div>

      <div className={`review-progress-label ${progressMode}`}>{progressText}</div>
      {progressVisible && (
        <div className="progress">
          <div className="progress-fill" style={{ width: `${(progressValue / progressMax) * 100}%` }} />
        </div>
      )}

      <div className="chips">
        {CATEGORY_ORDER.map((key) => {
          const info = CATEGORIES[key];
          const active = filter === key;
          const activeHint = active
            ? 'Нажмите ещё раз, чтобы показать все ходы'
            : 'Нажмите, чтобы показать только эти ходы';
          const tooltip = `${info.label}: ${counts[key]}\n${activeHint}`;
          const icon = badgeUrl(key);
          return (
            <button
              key={key}
              type="button"
              className={`chip${active ? ' active' : ''}`}
              style={chipStyle(info.color)}
              title={tooltip}
              onClick={() => onFilterChange(active ? null : key)}
            >
              {icon && <img src={icon} alt="" draggable={false} />}
              <span>{counts[key]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
