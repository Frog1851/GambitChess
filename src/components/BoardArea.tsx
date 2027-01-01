import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { AnalysisResult, BannerState } from '../types';
import { ACCENT, AMBER, BLUE, MUTED, RED } from '../lib/theme';
import { evalBarLabel, evalFraction } from '../lib/analysis';
import { badgeUrl } from '../lib/pieces';
import { BoardCanvas, type BoardHandle } from './Board';

// ---------------------------------------------------------------------------
// Шкала оценки
// ---------------------------------------------------------------------------
function EvalBar({ result, style }: { result: AnalysisResult | null; style: CSSProperties }) {
  const target = evalFraction(result);
  const label = evalBarLabel(result);

  let tone = MUTED;
  if (result) {
    if (result.terminal) {
      if (result.terminal_text === 'Мат') tone = (result.score_cp ?? 0) > 0 ? ACCENT : RED;
      else tone = AMBER;
    } else {
      const cp = Math.trunc(result.score_cp ?? 0);
      if (cp > 5) tone = ACCENT;
      else if (cp < -5) tone = RED;
    }
  }

  const [fraction, setFraction] = useState(target);
  const fractionRef = useRef(fraction);
  fractionRef.current = fraction;

  useEffect(() => {
    const start = fractionRef.current;
    const end = target;
    if (Math.abs(start - end) < 0.0001) {
      setFraction(end);
      return;
    }
    const t0 = performance.now();
    const duration = 260;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setFraction(start + (end - start) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  const share = Math.max(0.03, Math.min(0.97, fraction)) * 100;

  return (
    <div
      className="eval-bar"
      style={style}
      title={
        'Шкала оценки позиции.\nСветлая часть — перевес белых, тёмная — чёрных.\n' +
        'Число показано с точки зрения белых.'
      }
    >
      <div className="eval-track">
        <div className="eval-dark" />
        <div className="eval-light" style={{ height: `${share}%` }} />
        <div className="eval-sep" style={{ bottom: `${share}%` }} />
      </div>
      <div className="eval-outline" />
      <div className="eval-pill" style={{ color: tone }}>
        {label}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Баннер результата партии
// ---------------------------------------------------------------------------
const KIND_COLORS: Record<string, string> = {
  win: ACCENT,
  lose: RED,
  draw: AMBER,
  info: BLUE,
  error: RED,
};

function ResultBanner({
  banner,
  style,
  onPrimary,
  onSecondary,
}: {
  banner: BannerState;
  style: CSSProperties;
  onPrimary: () => void;
  onSecondary: () => void;
}) {
  const color = KIND_COLORS[banner.kind] || BLUE;
  const icon = banner.iconKey ? badgeUrl(banner.iconKey) : null;
  return (
    <div className="result-banner" style={style}>
      <div className="banner-title-row">
        {icon && <img className="banner-icon" src={icon} alt="" draggable={false} />}
        <div className="banner-title" style={{ color }}>
          {banner.title}
        </div>
      </div>
      {banner.subtitle && <div className="banner-sub">{banner.subtitle}</div>}
      <div className="banner-buttons">
        {banner.showSecondary && (
          <button
            type="button"
            className="btn-secondary"
            disabled={!banner.secondaryEnabled}
            onClick={onSecondary}
          >
            {banner.secondaryText}
          </button>
        )}
        {banner.showPrimary && (
          <button type="button" className="btn-primary" onClick={onPrimary}>
            {banner.primaryText}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Область доски: шкала + доска + баннер
// ---------------------------------------------------------------------------
interface BoardAreaProps {
  boardRef: RefObject<BoardHandle | null>;
  initialTheme: string;
  initialPieceStyle: string;
  evalVisible: boolean;
  evalResult: AnalysisResult | null;
  banner: BannerState | null;
  onBannerPrimary: () => void;
  onBannerSecondary: () => void;
  onMoveRequested: (move: { from: string; to: string; promotion?: string }) => void;
  onAnimationFinished: () => void;
  onGeometry: (geometry: { left: number; size: number }) => void;
}

const EVAL_W = 46;
const GAP = 12;

export function BoardArea({
  boardRef,
  initialTheme,
  initialPieceStyle,
  evalVisible,
  evalResult,
  banner,
  onBannerPrimary,
  onBannerSecondary,
  onMoveRequested,
  onAnimationFinished,
  onGeometry,
}: BoardAreaProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setDims((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const leftPad = evalVisible ? EVAL_W + GAP : 0;
  const size =
    dims.w > 0 && dims.h > 0
      ? Math.floor(Math.max(200, Math.min(dims.w - leftPad, dims.h)) / 8) * 8
      : 0;
  const totalW = leftPad + size;
  const x0 = Math.max(0, Math.floor((dims.w - totalW) / 2));
  const y0 = Math.max(0, Math.floor((dims.h - size) / 2));
  const boardLeft = x0 + leftPad;

  useEffect(() => {
    if (size <= 0) return;
    onGeometry({ left: boardLeft, size });
    // onGeometry намеренно не в зависимостях: вызывается только при смене геометрии.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardLeft, size]);

  let bannerStyle: CSSProperties | null = null;
  if (banner && size > 0) {
    const bw = Math.max(260, Math.min(size - 44, 470));
    bannerStyle = {
      left: boardLeft + (size - bw) / 2,
      width: bw,
      bottom: Math.max(8, dims.h - (y0 + size - 26)),
    };
  }

  return (
    <div className="board-area" ref={areaRef}>
      {size > 0 && (
        <>
          {evalVisible && (
            <EvalBar
              result={evalResult}
              style={{ left: x0, top: y0, width: EVAL_W, height: size }}
            />
          )}
          <BoardCanvas
            handleRef={boardRef}
            style={{ left: boardLeft, top: y0, width: size, height: size }}
            initialTheme={initialTheme}
            initialPieceStyle={initialPieceStyle}
            onMoveRequested={onMoveRequested}
            onAnimationFinished={onAnimationFinished}
          />
          {banner && bannerStyle && (
            <ResultBanner
              banner={banner}
              style={bannerStyle}
              onPrimary={onBannerPrimary}
              onSecondary={onBannerSecondary}
            />
          )}
        </>
      )}
    </div>
  );
}
