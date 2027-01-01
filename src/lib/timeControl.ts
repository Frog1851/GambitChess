// Контроль времени: пресеты, форматирование часов и ускорение Stockfish.

export type TimeControlCategory = 'none' | 'bullet' | 'blitz' | 'rapid';

export interface TimeControlPreset {
  id: string;
  category: TimeControlCategory;
  label: string;
  /** Начальное время в секундах (0 — без таймера). */
  initialSec: number;
  /** Инкремент за ход в секундах. */
  incrementSec: number;
}

export interface TimeControlCategoryInfo {
  id: TimeControlCategory;
  title: string;
  shortTitle: string;
}

export const TIME_CONTROL_CATEGORIES: TimeControlCategoryInfo[] = [
  { id: 'none', title: 'Без таймера', shortTitle: '∞ Без таймера' },
  { id: 'bullet', title: 'Пуля', shortTitle: 'Пуля' },
  { id: 'blitz', title: 'Блиц', shortTitle: 'Блиц' },
  { id: 'rapid', title: 'Рапид', shortTitle: 'Рапид' },
];

export const TIME_CONTROLS: TimeControlPreset[] = [
  { id: 'none', category: 'none', label: '∞', initialSec: 0, incrementSec: 0 },

  { id: '1+0', category: 'bullet', label: '1+0', initialSec: 60, incrementSec: 0 },
  { id: '1+1', category: 'bullet', label: '1+1', initialSec: 60, incrementSec: 1 },
  { id: '2+1', category: 'bullet', label: '2+1', initialSec: 120, incrementSec: 1 },

  { id: '3+0', category: 'blitz', label: '3+0', initialSec: 180, incrementSec: 0 },
  { id: '3+2', category: 'blitz', label: '3+2', initialSec: 180, incrementSec: 2 },
  { id: '5+0', category: 'blitz', label: '5+0', initialSec: 300, incrementSec: 0 },
  { id: '5+3', category: 'blitz', label: '5+3', initialSec: 300, incrementSec: 3 },

  { id: '10+0', category: 'rapid', label: '10+0', initialSec: 600, incrementSec: 0 },
  { id: '10+5', category: 'rapid', label: '10+5', initialSec: 600, incrementSec: 5 },
  { id: '15+10', category: 'rapid', label: '15+10', initialSec: 900, incrementSec: 10 },
];

export const DEFAULT_TIME_CONTROL = 'none';

export const TIME_CONTROL_MAP: Record<string, TimeControlPreset> = Object.fromEntries(
  TIME_CONTROLS.map((t) => [t.id, t]),
);

export function normalizeTimeControlId(id: string | null | undefined): string {
  const key = String(id ?? '').trim().toLowerCase();
  return key in TIME_CONTROL_MAP ? key : DEFAULT_TIME_CONTROL;
}

export function getTimeControl(id: string | null | undefined): TimeControlPreset {
  return TIME_CONTROL_MAP[normalizeTimeControlId(id)];
}

export function timeControlsByCategory(category: TimeControlCategory): TimeControlPreset[] {
  return TIME_CONTROLS.filter((t) => t.category === category);
}

export function timeControlCategory(id: string | null | undefined): TimeControlCategory {
  return getTimeControl(id).category;
}

export function timeControlTitle(preset: TimeControlPreset): string {
  if (preset.category === 'none') return 'Без таймера — время не ограничено';
  const min = Math.max(1, Math.round(preset.initialSec / 60));
  return `${preset.label} — ${min} мин + ${preset.incrementSec} сек за ход`;
}

/**
 * Формат часов: ММ:СС, а при остатке меньше 10 секунд — с десятыми долями (00:09.8).
 */
export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 10000) {
    const tenthsTotal = Math.floor(clamped / 100);
    const sec = Math.floor(tenthsTotal / 10);
    const tenths = tenthsTotal % 10;
    return `00:0${sec}.${tenths}`;
  }
  const totalSec = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Задержка ответа Stockfish. В пуле и блице она пропорционально уменьшается
 * вместе с остатком времени движка, чтобы он не терял по времени.
 */
export function scaledEngineMoveTime(
  category: TimeControlCategory,
  remainingMs: number,
  baseSeconds: number,
): number {
  if (category !== 'bullet' && category !== 'blitz') return baseSeconds;
  const remainingSec = Math.max(0, remainingMs) / 1000;
  const fraction = category === 'bullet' ? 0.05 : 0.035;
  const minSeconds = category === 'bullet' ? 0.05 : 0.08;
  return Math.max(minSeconds, Math.min(baseSeconds, remainingSec * fraction));
}

/**
 * Верхняя граница «человеческой» паузы Stockfish (секунды) для пули и блица.
 * Пропорциональна остатку времени; для остальных режимов не ограничена (null).
 */
export function scaledEngineDelayCap(
  category: TimeControlCategory,
  remainingMs: number,
): number | null {
  if (category !== 'bullet' && category !== 'blitz') return null;
  const remainingSec = Math.max(0, remainingMs) / 1000;
  const fraction = category === 'bullet' ? 0.06 : 0.04;
  return Math.max(0.08, Math.min(1.5, remainingSec * fraction));
}
