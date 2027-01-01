import type { CSSProperties } from 'react';
import { MUTED, TEXT, rgba } from '../lib/theme';
import { badgeUrl } from '../lib/pieces';

export type ClassBadge =
  | { type: 'text'; text: string; color: string }
  | { type: 'icon'; key: string; symbol: string; color: string };

export interface ClassView {
  caption: string;
  title: string;
  titleColor: string;
  description: string;
  badge: ClassBadge;
  tooltip: string;
}

export function ClassBadgeView({ badge }: { badge: ClassBadge }) {
  const style: CSSProperties = {
    backgroundColor: rgba(badge.color, 26),
    color: badge.color,
    border: `1px solid ${rgba(badge.color, 105)}`,
  };
  if (badge.type === 'icon') {
    const src = badgeUrl(badge.key);
    if (src) {
      return (
        <div className="class-badge class-badge-icon">
          <img src={src} alt={badge.symbol} draggable={false} />
        </div>
      );
    }
    return (
      <div className="class-badge" style={style}>
        {badge.symbol}
      </div>
    );
  }
  return (
    <div className="class-badge" style={style}>
      {badge.text}
    </div>
  );
}

export function ClassificationCard({ view }: { view: ClassView }) {
  return (
    <div className="card class-card" title={view.tooltip}>
      <ClassBadgeView badge={view.badge} />
      <div className="class-text">
        <div className="class-caption">{view.caption}</div>
        <div className="class-title" style={{ color: view.titleColor || TEXT }}>
          {view.title}
        </div>
        <div className="class-desc">{view.description}</div>
      </div>
    </div>
  );
}

export function emptyBadge(color: string = MUTED): ClassBadge {
  return { type: 'text', text: '–', color };
}
