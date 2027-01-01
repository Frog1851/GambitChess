import { memo, useEffect, useRef } from 'react';
import type { CategoryKey, MoveRecord } from '../types';
import { CATEGORIES, pluralRu } from '../lib/analysis';
import { badgeUrl } from '../lib/pieces';

interface Props {
  records: MoveRecord[];
  /** Меняется при мутации records (push/splice/классификация) — массив мутируется по месту. */
  revision: number;
  currentIndex: number;
  interactive: boolean;
  emptyText: string;
  marksVisible: boolean;
  filter: CategoryKey | null;
  onSelectPly: (ply: number) => void;
}

interface MoveRow {
  number: number;
  whiteIndex: number | null;
  blackIndex: number | null;
}

function MovesCardImpl({
  records,
  currentIndex,
  interactive,
  emptyText,
  marksVisible,
  filter,
  onSelectPly,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);

  // Строки пересчитываются на каждом рендере: массив records мутируется по месту
  // (push/splice), поэтому кэширование по ссылке недопустимо.
  let rows: MoveRow[] = [];
  let countText = '0 ходов';
  let countTooltip = '';
  let empty: string | null = null;
  const total = records.length;
  if (!total) {
    countText = '0 ходов';
    empty = emptyText;
  } else if (!filter) {
    for (let row = 0; row < Math.ceil(total / 2); row++) {
      const w = row * 2;
      const b = w + 1;
      rows.push({
        number: records[w].moveNumber,
        whiteIndex: w < total ? w : null,
        blackIndex: b < total ? b : null,
      });
    }
    countText = `${total} ${pluralRu(total, 'ход', 'хода', 'ходов')}`;
  } else {
    const groups = new Map<number, [number | null, number | null]>();
    records.forEach((rec, index) => {
      if (rec.classification !== filter) return;
      let pair = groups.get(rec.moveNumber);
      if (!pair) {
        pair = [null, null];
        groups.set(rec.moveNumber, pair);
      }
      pair[rec.turnBefore === 'w' ? 0 : 1] = index;
    });
    let matchedCount = 0;
    for (const [number, pair] of groups) {
      rows.push({ number, whiteIndex: pair[0], blackIndex: pair[1] });
      matchedCount += (pair[0] !== null ? 1 : 0) + (pair[1] !== null ? 1 : 0);
    }
    const label = CATEGORIES[filter].label;
    countTooltip = `Фильтр: ${label}`;
    if (!rows.length) {
      countText = `0 из ${total}`;
      empty = `В партии нет ходов категории «${label}».`;
    } else {
      countText = `${matchedCount} из ${total}`;
    }
  }

  // Прокрутка к текущему ходу (EnsureVisible).
  const rowSig = rows.map((r) => `${r.whiteIndex ?? ''}:${r.blackIndex ?? ''}`).join(',');
  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const rowIndex = rows.findIndex(
      (row) => row.whiteIndex === currentIndex - 1 || row.blackIndex === currentIndex - 1,
    );
    if (rowIndex < 0) return;
    const el = container.querySelector<HTMLElement>(`[data-row="${rowIndex}"]`);
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, filter, rowSig]);

  const renderCell = (index: number | null, ply: number | null) => {
    const record = index !== null ? records[index] : null;
    const selected = ply !== null && ply === currentIndex;
    const clickable = !!record && interactive && ply !== null;
    let markSrc: string | null = null;
    let tooltip = '';
    if (record) {
      if (!marksVisible) {
        tooltip = '';
      } else if (record.classification) {
        const info = CATEGORIES[record.classification];
        markSrc = badgeUrl(record.classification);
        tooltip = `${info.label} · потеря ${(Number(record.cpl || 0) / 100).toFixed(2)} пешки`;
      } else {
        tooltip = 'Ожидает оценки Stockfish';
      }
    }
    return (
      <div
        className={`move-cell${selected ? ' selected' : ''}`}
        style={{ cursor: clickable ? 'pointer' : 'default' }}
        title={tooltip}
        onClick={() => {
          if (clickable && ply !== null) onSelectPly(ply);
        }}
      >
        <span className="move-san">{record ? record.san : ''}</span>
        <span className="move-mark">{markSrc ? <img src={markSrc} alt="" draggable={false} /> : null}</span>
      </div>
    );
  };

  return (
    <div className="card moves-card">
      <div className="moves-head">
        <div className="card-title">Ходы партии</div>
        <div className="hint moves-count" title={countTooltip}>
          {countText}
        </div>
      </div>
      {empty !== null ? (
        <div className="moves-empty">{empty}</div>
      ) : (
        <div className="moves-list" ref={listRef}>
          {rows.map((row, rowIndex) => (
            <div className="move-row" key={`${row.number}-${rowIndex}`} data-row={rowIndex}>
              <div className="move-num">{row.number}</div>
              {renderCell(row.whiteIndex, row.whiteIndex !== null ? row.whiteIndex + 1 : null)}
              {renderCell(row.blackIndex, row.blackIndex !== null ? row.blackIndex + 1 : null)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const MovesCard = memo(MovesCardImpl);
