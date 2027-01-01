import { useEffect } from 'react';
import type { CSSProperties } from 'react';
import { ACCENT, AMBER, BLUE, RED, TEXT, rgba } from '../lib/theme';

export type ToastKind = 'info' | 'success' | 'error' | 'warning';

export interface ToastState {
  id: number;
  text: string;
  kind: ToastKind;
  duration: number;
}

const ACCENTS: Record<ToastKind, string> = {
  info: BLUE,
  success: ACCENT,
  error: RED,
  warning: AMBER,
};

export function Toast({ toast, onDone }: { toast: ToastState | null; onDone: (id: number) => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => onDone(toast.id), toast.duration);
    return () => window.clearTimeout(timer);
  }, [toast, onDone]);

  if (!toast) return null;
  const accent = ACCENTS[toast.kind] || BLUE;
  const style: CSSProperties = {
    backgroundColor: '#0E1620',
    color: TEXT,
    border: `1px solid ${rgba(accent, 130)}`,
    borderLeft: `4px solid ${accent}`,
  };
  return (
    <div className="toast" style={style} role="status">
      {toast.text}
    </div>
  );
}
