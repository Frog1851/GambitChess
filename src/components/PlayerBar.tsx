import type { CSSProperties } from 'react';
import type { Color } from '../types';
import { formatClock } from '../lib/timeControl';

export type StatusKind = 'accent' | 'amber' | 'red' | 'blue' | 'muted';

interface Props {
  color: Color;
  name: string;
  subtitle: string;
  status?: string | null;
  statusKind?: StatusKind;
  material?: number;
  clockMs?: number | null;
  clockActive?: boolean;
  clockTitle?: string;
  style?: CSSProperties;
}

const STATUS_VAR: Record<StatusKind, string> = {
  accent: 'var(--accent)',
  amber: 'var(--amber)',
  red: 'var(--red)',
  blue: 'var(--blue)',
  muted: 'var(--status-muted)',
};

export function PlayerBar({
  color,
  name,
  subtitle,
  status,
  statusKind = 'muted',
  material = 0,
  clockMs = null,
  clockActive = false,
  clockTitle,
  style,
}: Props) {
  const fg = STATUS_VAR[statusKind] || STATUS_VAR.muted;
  const hasClock = clockMs !== null && clockMs !== undefined;
  const low = hasClock && (clockMs as number) < 10000;
  return (
    <div className="player-bar" style={style}>
      <div className={`avatar ${color === 'w' ? 'avatar-w' : 'avatar-b'}`}>♚</div>
      <div className="player-names">
        <div className="player-name">{name}</div>
        <div className="player-sub">{subtitle}</div>
      </div>
      <div className="player-right">
        {material > 0 && (
          <div
            className="material-pill"
            title="Перевес по материалу"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent) 11%, transparent)',
              borderColor: 'color-mix(in srgb, var(--accent) 32%, transparent)',
            }}
          >
            +{material}
          </div>
        )}
        {status && (
          <div
            className="status-pill"
            style={{
              backgroundColor: `color-mix(in srgb, ${fg} 12%, transparent)`,
              color: fg,
              borderColor: `color-mix(in srgb, ${fg} 36%, transparent)`,
            }}
          >
            {status}
          </div>
        )}
        {hasClock && (
          <div
            className={`player-clock${clockActive ? ' active' : ''}${low ? ' low' : ''}`}
            title={clockTitle || 'Часы партии'}
          >
            {formatClock(clockMs as number)}
          </div>
        )}
      </div>
    </div>
  );
}
