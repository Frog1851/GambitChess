import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ACCENT, AMBER, BLUE, RED, rgba } from '../lib/theme';

export type ToastKind = 'info' | 'success' | 'error' | 'warning';

export interface ToastState {
  id: number;
  text: string;
  kind: ToastKind;
}

/** Полная длительность показа тоста: появление + удержание + исчезновение. */
export const TOAST_VISIBLE_MS = 1500;
const TOAST_ANIM_MS = 200;

const ACCENTS: Record<ToastKind, string> = {
  info: BLUE,
  success: ACCENT,
  error: RED,
  warning: AMBER,
};

const ICONS: Record<ToastKind, string> = {
  info: 'ℹ',
  success: '✓',
  error: '✕',
  warning: '!',
};

function toastIcon(toast: ToastState): string {
  if (toast.text.toLowerCase().includes('отмен')) return '↩';
  return ICONS[toast.kind] || ICONS.info;
}

function ToastItem({
  toast,
  onDoneRef,
}: {
  toast: ToastState;
  onDoneRef: { current: (id: number) => void };
}) {
  const [phase, setPhase] = useState<'enter' | 'visible' | 'leaving'>('enter');

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    // Запускаем transition после первого кадра, чтобы появление было плавным.
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setPhase('visible'));
    });
    const leaveTimer = window.setTimeout(() => {
      setPhase('leaving');
    }, Math.max(0, TOAST_VISIBLE_MS - TOAST_ANIM_MS));
    const doneTimer = window.setTimeout(() => {
      onDoneRef.current(toast.id);
    }, TOAST_VISIBLE_MS);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, [toast.id, onDoneRef]);

  const accent = ACCENTS[toast.kind] || BLUE;
  const style: CSSProperties = {
    borderColor: rgba(accent, 115),
  };
  const phaseClass =
    phase === 'visible' ? ' toast-visible' : phase === 'leaving' ? ' toast-leaving' : '';
  return (
    <div
      className={`toast backdrop-blur-md rounded-xl border shadow-lg${phaseClass}`}
      style={style}
      role="status"
    >
      <span className="toast-icon" style={{ color: accent }} aria-hidden="true">
        {toastIcon(toast)}
      </span>
      <span className="toast-text">{toast.text}</span>
    </div>
  );
}

export function Toast({ toast, onDone }: { toast: ToastState | null; onDone: (id: number) => void }) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  return (
    <div className="toast-container" aria-live="polite">
      {toast && <ToastItem key={toast.id} toast={toast} onDoneRef={onDoneRef} />}
    </div>
  );
}
