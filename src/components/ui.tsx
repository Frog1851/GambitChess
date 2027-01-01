import type { CSSProperties } from 'react';

interface SliderProps {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

/** Ползунок в стиле оригинального GambitChess (QSlider). */
export function GSlider({ min, max, step, value, onChange, disabled, ariaLabel }: SliderProps) {
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
  return (
    <input
      type="range"
      className="gslider"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={clamped}
      disabled={disabled}
      style={{ '--pct': `${pct}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
