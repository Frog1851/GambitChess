import type { CSSProperties } from 'react';
import type { Color } from '../types';
import { ACCENT, AMBER, BLUE, RED, rgba } from '../lib/theme';

export type StatusKind = 'accent' | 'amber' | 'red' | 'blue' | 'muted';

interface Props {
  color: Color;
  name: string;
  subtitle: string;
  status?: string | null;
  statusKind?: StatusKind;
  material?: number;
  style?: CSSProperties;
}

const STATUS_PALETTE: Record<StatusKind, [string, number, number]> = {
  accent: [ACCENT, 26, 80],
  amber: [AMBER, 26, 80],
  red: [RED, 28, 85],
  blue: [BLUE, 26, 80],
  muted: ['#A7B6C8', 20, 50],
};

export function PlayerBar({ color, name, subtitle, status, statusKind = 'muted', material = 0, style }: Props) {
  const [fg, bgA, bdA] = STATUS_PALETTE[statusKind] || STATUS_PALETTE.muted;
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
              backgroundColor: rgba(ACCENT, 24),
              borderColor: rgba(ACCENT, 70),
            }}
          >
            +{material}
          </div>
        )}
        {status && (
          <div
            className="status-pill"
            style={{
              backgroundColor: rgba(fg, bgA),
              color: fg,
              borderColor: rgba(fg, bdA),
            }}
          >
            {status}
          </div>
        )}
      </div>
    </div>
  );
}
