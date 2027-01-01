import { useEffect, useState } from 'react';
import { getPiecePreviewSrc } from '../lib/pieces';

interface Props {
  symbol: string;
  styleId: string;
  size: number;
  className?: string;
}

/** Фигура для превью (настройки, окно превращения). */
export function PieceImg({ symbol, styleId, size, className }: Props) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    getPiecePreviewSrc(symbol, styleId, size)
      .then((url) => {
        if (alive) setSrc(url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [symbol, styleId, size]);
  if (!src) {
    return <span className={className} style={{ width: size, height: size, display: 'inline-block' }} />;
  }
  return (
    <img
      className={className}
      src={src}
      alt=""
      draggable={false}
      style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
    />
  );
}
