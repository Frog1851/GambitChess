import { rgba } from '../lib/theme';

export interface LinesRowView {
  score: string;
  color: string;
  pv: string;
}

export interface LinesView {
  evalText: string;
  evalColor: string;
  meta: string;
  rows: (LinesRowView | null)[];
  placeholder: string | null;
}

export function LinesCard({ view }: { view: LinesView }) {
  return (
    <div className="card lines-card">
      <div className="lines-head">
        <div className="card-title">Линии Stockfish</div>
        <div className="eval-value" style={{ color: view.evalColor }}>
          {view.evalText}
        </div>
      </div>
      <div className="hint">{view.meta}</div>
      {view.rows.map((row, index) =>
        row ? (
          <div key={index} className={`line-row${index === 0 ? ' best' : ''}`}>
            <div className="line-score" style={{ backgroundColor: rgba(row.color, 24), color: row.color }}>
              {row.score}
            </div>
            <div className="line-text">{row.pv}</div>
          </div>
        ) : null,
      )}
      {view.placeholder !== null && <div className="hint">{view.placeholder}</div>}
    </div>
  );
}
