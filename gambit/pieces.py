"""Отрисовка шахматных фигур в разных стилях (скинах).

Классический стиль использует готовые пиктограммы из ``resources.PieceArt``.
Встроенные процедурные стили строятся из их альфа-маски и цветовых деталей,
а наборы из каталога ``pieces/`` загружаются как PNG (``wk.png``, ``bq.png``…).
Все результаты кешируются, поэтому переключение скина в настройках мгновенно.
"""
from __future__ import annotations

import math

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QBrush, QColor, QImage, QPainter, QPixmap, QRadialGradient

from .config import PIECES_DIR
from .resources import PieceArt
from .theme import (
    DEFAULT_PIECE_STYLE,
    PIECE_STYLES,
    PieceStyle,
    get_piece_style,
    is_valid_piece_style,
    normalize_piece_style,
)

__all__ = [
    "DEFAULT_PIECE_STYLE",
    "PIECE_STYLES",
    "PieceStyle",
    "get_piece_style",
    "is_valid_piece_style",
    "normalize_piece_style",
    "piece_pixmap",
    "clear_piece_cache",
]

_CACHE_LIMIT = 1024
_CACHE: dict[tuple, QPixmap] = {}


def clear_piece_cache() -> None:
    _CACHE.clear()


def _bytes(img: QImage) -> memoryview:
    ptr = img.bits()
    ptr.setsize(img.sizeInBytes())
    return memoryview(ptr)


def _put_premult(buf: memoryview, index: int, r: int, g: int, b: int, a: int) -> None:
    """Записывает пиксель в QImage формата ARGB32_Premultiplied (BGRA в памяти)."""
    if a <= 0:
        buf[index] = 0
        buf[index + 1] = 0
        buf[index + 2] = 0
        buf[index + 3] = 0
        return
    if a > 255:
        a = 255
    if r < 0:
        r = 0
    elif r > 255:
        r = 255
    if g < 0:
        g = 0
    elif g > 255:
        g = 255
    if b < 0:
        b = 0
    elif b > 255:
        b = 255
    buf[index] = (b * a) // 255
    buf[index + 1] = (g * a) // 255
    buf[index + 2] = (r * a) // 255
    buf[index + 3] = a


def _contour_mask(alphas: list[int], width: int, height: int, radius: int, threshold: int = 40) -> bytearray:
    """Пиксели у границы силуэта (включая внутренние отверстия)."""
    mask = bytearray(width * height)
    radius = max(1, int(radius))
    for y in range(height):
        row = y * width
        for x in range(width):
            i = row + x
            if alphas[i] < 64:
                continue
            edge = False
            for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                nx = x + dx * radius
                ny = y + dy * radius
                if nx < 0 or ny < 0 or nx >= width or ny >= height or alphas[ny * width + nx] < threshold:
                    edge = True
                    break
            if edge:
                mask[i] = 1
    return mask


def _render_flat(symbol: str, base: QImage, dpr: float = 1.0) -> QImage:
    w, h = base.width(), base.height()
    n = w * h
    sb = _bytes(base)
    alphas = [sb[i * 4 + 3] for i in range(n)]
    del sb
    out = QImage(w, h, QImage.Format.Format_ARGB32_Premultiplied)
    out.fill(Qt.GlobalColor.transparent)
    ob = _bytes(out)
    white = symbol.isupper()
    fill = (245, 243, 238) if white else (43, 49, 58)
    line = (28, 34, 42) if white else (228, 235, 242)
    line_alpha = 255 if white else 128
    for i in range(n):
        a = alphas[i]
        if a:
            _put_premult(ob, i * 4, fill[0], fill[1], fill[2], a)
    radius = max(1, int(round(dpr)))
    mask = _contour_mask(alphas, w, h, radius, threshold=40)
    for i in range(n):
        if mask[i]:
            a = alphas[i]
            if a < 80:
                a = 80
            if a < line_alpha:
                a = line_alpha
            _put_premult(ob, i * 4, line[0], line[1], line[2], a)
    del ob
    return out


def _render_outline(symbol: str, base: QImage, dpr: float = 1.0) -> QImage:
    w, h = base.width(), base.height()
    n = w * h
    sb = _bytes(base)
    alphas = [sb[i * 4 + 3] for i in range(n)]
    white = symbol.isupper()
    out = QImage(w, h, QImage.Format.Format_ARGB32_Premultiplied)
    out.fill(Qt.GlobalColor.transparent)
    ob = _bytes(out)
    if white:
        line = (27, 33, 41)
        fill = (255, 255, 255)
        fill_alpha = 54
    else:
        line = (14, 18, 24)
        fill = (18, 22, 28)
        fill_alpha = 76
    # Полупрозрачная заливка силуэта.
    for i in range(n):
        a = alphas[i]
        if a:
            fa = a if a < fill_alpha else fill_alpha
            _put_premult(ob, i * 4, fill[0], fill[1], fill[2], fa)
    # Контур силуэта.
    radius = max(1, int(round(dpr)))
    mask = _contour_mask(alphas, w, h, radius, threshold=56)
    for i in range(n):
        if mask[i]:
            a = alphas[i]
            if a < 220:
                a = 220
            _put_premult(ob, i * 4, line[0], line[1], line[2], a)
    # Внутренние детали из исходной пиктограммы: тёмные линии у белых фигур
    # и светлые — у чёрных.
    detail = (240, 244, 248)
    for i in range(n):
        a = alphas[i]
        if a < 40:
            continue
        b = sb[i * 4]
        g = sb[i * 4 + 1]
        r = sb[i * 4 + 2]
        lum = (r * 299 + g * 587 + b * 114) // 1000
        if white:
            if lum < 120:
                _put_premult(ob, i * 4, line[0], line[1], line[2], 255)
        elif lum > 150:
            _put_premult(ob, i * 4, detail[0], detail[1], detail[2], 255)
    del ob, sb
    return out


def _render_volumetric(symbol: str, base: QImage, dpr: float = 1.0) -> QImage:
    w, h = base.width(), base.height()
    n = w * h
    sb = _bytes(base)
    alphas = [sb[i * 4 + 3] for i in range(n)]
    white = symbol.isupper()
    if white:
        line = (24, 30, 38)
        hi = (255, 255, 255)
        lo = (170, 179, 192)
    else:
        line = (4, 6, 9)
        hi = (112, 125, 145)
        lo = (10, 13, 18)
    out = QImage(w, h, QImage.Format.Format_ARGB32_Premultiplied)
    out.fill(Qt.GlobalColor.transparent)
    ob = _bytes(out)
    inv_w = 1.0 / max(1, w - 1)
    inv_h = 1.0 / max(1, h - 1)
    for y in range(h):
        ty = y * inv_h
        row = y * w
        for x in range(w):
            i = row + x
            a = alphas[i]
            if not a:
                continue
            b = sb[i * 4]
            g = sb[i * 4 + 1]
            r = sb[i * 4 + 2]
            t = 0.28 * (x * inv_w) + 0.72 * ty
            if t < 0.0:
                t = 0.0
            elif t > 1.0:
                t = 1.0
            if white:
                k_hi = (1.0 - t) * 0.30
                k_lo = t * 0.55
                nr = int(r + (hi[0] - r) * k_hi + (lo[0] - r) * k_lo)
                ng = int(g + (hi[1] - g) * k_hi + (lo[1] - g) * k_lo)
                nb = int(b + (hi[2] - b) * k_hi + (lo[2] - b) * k_lo)
            else:
                lum = (r * 299 + g * 587 + b * 114) // 1000
                if lum > 90:
                    nr, ng, nb = r, g, b
                else:
                    k = (1.0 - t) ** 1.6 * 0.62
                    nr = int(r + hi[0] * k)
                    ng = int(g + hi[1] * k)
                    nb = int(b + hi[2] * k)
            _put_premult(ob, i * 4, nr, ng, nb, a)
    del ob, sb

    # Глянцевый блик в верхней левой части фигуры.
    painter = QPainter(out)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceAtop)
    grad = QRadialGradient(w * 0.40, h * 0.30, max(4.0, w * 0.30))
    if white:
        grad.setColorAt(0.0, QColor(255, 255, 255, 160))
        grad.setColorAt(1.0, QColor(255, 255, 255, 0))
    else:
        grad.setColorAt(0.0, QColor(196, 210, 230, 100))
        grad.setColorAt(1.0, QColor(196, 210, 230, 0))
    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(QBrush(grad))
    painter.drawEllipse(int(w * 0.08), int(h * 0.05), int(w * 0.64), int(h * 0.58))
    painter.end()

    # Чёткий контур для объёма.
    radius = max(1, int(round(dpr * 0.9)))
    mask = _contour_mask(alphas, w, h, radius, threshold=40)
    ob = _bytes(out)
    for i in range(n):
        if mask[i]:
            a = alphas[i]
            if a < 80:
                a = 80
            _put_premult(ob, i * 4, line[0], line[1], line[2], a)
    del ob
    return out


def _make_styled_pixmap(symbol: str, size: int, dpr: float, style: str) -> QPixmap:
    base = PieceArt.pixmap(symbol, size, dpr).toImage().convertToFormat(QImage.Format.Format_ARGB32)
    if style == "flat":
        image = _render_flat(symbol, base, dpr)
    elif style == "outline":
        image = _render_outline(symbol, base, dpr)
    else:
        image = _render_volumetric(symbol, base, dpr)
    pixmap = QPixmap.fromImage(image)
    pixmap.setDevicePixelRatio(dpr)
    return pixmap


def _image_piece_pixmap(symbol: str, size: int, dpr: float, folder: str) -> QPixmap | None:
    """Загружает PNG-фигуру из ``pieces/<folder>/`` и вписывает её в квадрат.

    Файлы в наборах называются как wK/bK в нижнем регистре: wk.png, bq.png и т.д.
    Исходники бывают не квадратными (например, 150×189), поэтому сохраняем
    пропорции и центрируем фигуру на прозрачном квадратном холсте.
    """
    color = "w" if symbol.isupper() else "b"
    file_name = f"{color}{symbol.lower()}.png"
    path = PIECES_DIR / folder / file_name
    if not path.is_file():
        return None
    raw = QPixmap(str(path))
    if raw.isNull():
        return None
    px = max(1, int(math.ceil(size * dpr)))
    canvas = QPixmap(px, px)
    canvas.fill(Qt.GlobalColor.transparent)
    scaled = raw.scaled(
        px,
        px,
        Qt.AspectRatioMode.KeepAspectRatio,
        Qt.TransformationMode.SmoothTransformation,
    )
    painter = QPainter(canvas)
    painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
    x = (px - scaled.width()) // 2
    y = (px - scaled.height()) // 2
    painter.drawPixmap(x, y, scaled)
    painter.end()
    canvas.setDevicePixelRatio(dpr)
    return canvas


def piece_pixmap(symbol: str, size: int, dpr: float | None = None, style: str = DEFAULT_PIECE_STYLE) -> QPixmap:
    """Возвращает QPixmap фигуры ``symbol`` (например, 'N' или 'q') в нужном стиле."""
    style_id = normalize_piece_style(style)
    if dpr is None or dpr <= 0:
        dpr = PieceArt.default_dpr()
    dpr = max(0.5, min(4.0, float(dpr)))
    size = max(8, min(512, int(round(size))))
    style_info = get_piece_style(style_id)
    if not style_info.folder and style_id == "classic":
        return PieceArt.pixmap(symbol, size, dpr)

    key = (symbol, size, round(dpr, 3), style_id)
    cached = _CACHE.get(key)
    if cached is not None:
        return cached
    pixmap: QPixmap | None = None
    if style_info.folder:
        pixmap = _image_piece_pixmap(symbol, size, dpr, style_info.folder)
    if pixmap is None:
        pixmap = _make_styled_pixmap(symbol, size, dpr, style_id)
    if len(_CACHE) >= _CACHE_LIMIT:
        # Вытесняем самые старые записи (dict сохраняет порядок вставки).
        for old_key in list(_CACHE.keys())[: max(1, _CACHE_LIMIT // 4)]:
            _CACHE.pop(old_key, None)
    _CACHE[key] = pixmap
    return pixmap
