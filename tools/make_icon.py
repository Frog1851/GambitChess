"""Генерирует assets/icon.ico — классическую шахматную иконку приложения.

Иконка рисуется средствами PyQt6 в несколько слоёв: скруглённая подложка,
фрагмент шахматной доски в зелёно-кремовой гамме Chess.com, мягкая тень и
белый конь из классического набора фигур проекта (pieces/classic/wn.png).
В .ico упаковываются PNG-изображения размеров 16–256 px, которые понимает
Windows (Explorer, панель задач, заголовок окна).

Используется build_exe.bat перед сборкой PyInstaller:

    python tools/make_icon.py [путь_к_ico]
"""
from __future__ import annotations

import os
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PyQt6.QtCore import QBuffer, QByteArray, QIODevice, QPointF, QRectF, Qt  # noqa: E402
from PyQt6.QtGui import (  # noqa: E402
    QColor,
    QImage,
    QLinearGradient,
    QPainter,
    QPainterPath,
    QPen,
    QPixmap,
    QRadialGradient,
)
from PyQt6.QtWidgets import QApplication  # noqa: E402

SIZES = (16, 32, 48, 64, 128, 256)
PIECE_PATH = ROOT / "pieces" / "classic" / "wn.png"

# Палитра в духе Chess.com: тёмная и светлая клетки доски, зелень и тень.
BOARD_DARK = QColor("#739552")
BOARD_LIGHT = QColor("#EBECD0")
BORDER_DARK = QColor("#2F4A1E")
SHADOW_COLOR = QColor("#14240C")
KNIGHT_TINT = QColor("#FFFFFF")


def _rounded_path(rect: QRectF, radius: float) -> QPainterPath:
    path = QPainterPath()
    path.addRoundedRect(rect, radius, radius)
    return path


def _content_rect(image: QImage, alpha_threshold: int = 24) -> QRectF:
    """Возвращает прямоугольник непрозрачных пикселей фигуры (обрезка полей)."""
    rgba = image.convertToFormat(QImage.Format.Format_RGBA8888)
    w, h = rgba.width(), rgba.height()
    min_x, min_y, max_x, max_y = w, h, -1, -1
    for y in range(h):
        for x in range(w):
            a = rgba.pixelColor(x, y).alpha()
            if a > alpha_threshold:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_x < min_x:
        return QRectF(0, 0, w, h)
    return QRectF(min_x, min_y, max_x - min_x + 1, max_y - min_y + 1)


def _tinted(image: QImage, color: QColor) -> QImage:
    """Окрашивает непрозрачные пиксели изображения в один цвет (для тени)."""
    out = QImage(image.size(), QImage.Format.Format_ARGB32_Premultiplied)
    out.fill(Qt.GlobalColor.transparent)
    painter = QPainter(out)
    painter.drawImage(0, 0, image)
    painter.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceIn)
    painter.fillRect(out.rect(), color)
    painter.end()
    return out


def _blurred(image: QImage, radius: float) -> QImage:
    """Мягкое гауссово размытие через QGraphicsBlurEffect (без Pillow)."""
    from PyQt6.QtWidgets import QGraphicsBlurEffect, QGraphicsPixmapItem, QGraphicsScene

    scene = QGraphicsScene()
    item = QGraphicsPixmapItem(QPixmap.fromImage(image))
    effect = QGraphicsBlurEffect()
    effect.setBlurRadius(radius)
    effect.setBlurHints(QGraphicsBlurEffect.BlurHint.QualityHint)
    item.setGraphicsEffect(effect)
    scene.addItem(item)
    out = QImage(image.size(), QImage.Format.Format_ARGB32_Premultiplied)
    out.fill(Qt.GlobalColor.transparent)
    painter = QPainter(out)
    painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
    scene.render(painter, QRectF(out.rect()), QRectF(image.rect()))
    painter.end()
    return out


def render_icon(size: int, piece_source: QImage | None = None, piece_rect: QRectF | None = None) -> QImage:
    """Рисует иконку заданного размера с 4-кратным суперсэмплингом."""
    scale = 4
    canvas = size * scale
    image = QImage(canvas, canvas, QImage.Format.Format_ARGB32_Premultiplied)
    image.fill(Qt.GlobalColor.transparent)

    painter = QPainter(image)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)

    outer = QRectF(0, 0, canvas, canvas)
    radius = canvas * 0.225
    clip = _rounded_path(outer, radius)

    # ---- Слой 1: фрагмент шахматной доски 2×2 в скруглённой рамке ----------
    painter.save()
    painter.setClipPath(clip)
    half = canvas / 2.0
    squares = (
        (0, 0, BOARD_LIGHT),
        (half, 0, BOARD_DARK),
        (0, half, BOARD_DARK),
        (half, half, BOARD_LIGHT),
    )
    for x, y, color in squares:
        painter.fillRect(QRectF(x, y, half + 0.5, half + 0.5), color)

    # Лёгкий объём: свет сверху-слева и затемнение снизу.
    shine = QLinearGradient(0, 0, canvas, canvas)
    shine.setColorAt(0.0, QColor(255, 255, 255, 58))
    shine.setColorAt(0.45, QColor(255, 255, 255, 0))
    shine.setColorAt(1.0, QColor(18, 38, 10, 70))
    painter.fillRect(outer, shine)

    # Радиальное свечение за конём, чтобы фигура не сливалась со светлой клеткой.
    glow = QRadialGradient(QPointF(canvas * 0.5, canvas * 0.5), canvas * 0.58)
    glow.setColorAt(0.0, QColor(50, 80, 30, 46))
    glow.setColorAt(0.65, QColor(50, 80, 30, 10))
    glow.setColorAt(1.0, QColor(50, 80, 30, 0))
    painter.fillRect(outer, glow)
    painter.restore()

    # ---- Слой 2: конь из классического набора фигур -------------------------
    if piece_source is None:
        piece_source = QImage(str(PIECE_PATH))
    if piece_source.isNull():
        raise RuntimeError(f"Не найден файл фигуры: {PIECE_PATH}")
    source = piece_source.convertToFormat(QImage.Format.Format_ARGB32_Premultiplied)
    rect = piece_rect or _content_rect(source)

    target_h = canvas * 0.78
    target_w = target_h * (rect.width() / rect.height())
    if target_w > canvas * 0.74:
        target_w = canvas * 0.74
        target_h = target_w * (rect.height() / rect.width())
    target_x = (canvas - target_w) / 2.0 + canvas * 0.012
    target_y = canvas * 0.885 - target_h
    target = QRectF(target_x, target_y, target_w, target_h)

    # Собираем слой коня в отдельное изображение: так его можно перекрасить в тень.
    layer = QImage(canvas, canvas, QImage.Format.Format_ARGB32_Premultiplied)
    layer.fill(Qt.GlobalColor.transparent)
    layer_painter = QPainter(layer)
    layer_painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    layer_painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
    layer_painter.drawImage(target, source, rect)
    layer_painter.end()

    shadow = _blurred(_tinted(layer, SHADOW_COLOR), radius=canvas * 0.022)
    painter.setOpacity(0.55)
    painter.drawImage(QPointF(canvas * 0.010, canvas * 0.026), shadow)
    painter.setOpacity(1.0)

    # Белый конь с лёгким контурным усилением читаемости на светлой клетке.
    painter.drawImage(0, 0, layer)

    # ---- Слой 3: рамка, блик и внутренняя тень ------------------------------
    painter.setClipping(False)
    border_width = max(1.0, canvas * 0.026)
    inset_border = border_width / 2.0
    border_rect = outer.adjusted(inset_border, inset_border, -inset_border, -inset_border)
    painter.setBrush(Qt.BrushStyle.NoBrush)
    painter.setPen(QPen(BORDER_DARK, border_width, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap, Qt.PenJoinStyle.RoundJoin))
    painter.drawPath(_rounded_path(border_rect, radius - inset_border))

    # Тонкий светлый блик по верхней кромке.
    highlight_width = max(1.0, canvas * 0.008)
    highlight_inset = border_width + highlight_width * 1.2
    highlight_rect = outer.adjusted(highlight_inset, highlight_inset, -highlight_inset, -highlight_inset)
    highlight_pen = QPen(QColor(255, 255, 255, 92), highlight_width)
    highlight_pen.setCapStyle(Qt.PenCapStyle.RoundCap)
    painter.setPen(highlight_pen)
    highlight_path = QPainterPath()
    r = radius - highlight_inset
    highlight_path.moveTo(highlight_rect.left() + r * 0.25, highlight_rect.top() + r)
    highlight_path.lineTo(highlight_rect.left() + r * 0.25, highlight_rect.top() + r * 0.35)
    highlight_path.quadTo(
        QPointF(highlight_rect.left() + r * 0.25, highlight_rect.top()),
        QPointF(highlight_rect.left() + r, highlight_rect.top()),
    )
    highlight_path.lineTo(highlight_rect.right() - r, highlight_rect.top())
    painter.drawPath(highlight_path)

    painter.end()

    return image.scaled(
        size,
        size,
        Qt.AspectRatioMode.IgnoreAspectRatio,
        Qt.TransformationMode.SmoothTransformation,
    )


def _png_bytes(size: int, piece_source: QImage, piece_rect: QRectF) -> bytes:
    image = render_icon(size, piece_source, piece_rect)
    data = QByteArray()
    buffer = QBuffer(data)
    buffer.open(QIODevice.OpenModeFlag.WriteOnly)
    if not image.save(buffer, "PNG"):
        raise RuntimeError(f"Не удалось отрисовать иконку {size}px")
    buffer.close()
    if data.isEmpty():
        raise RuntimeError(f"Пустой PNG для иконки {size}px")
    return bytes(data)


def build_ico(target: Path, sizes: tuple[int, ...] = SIZES) -> None:
    piece_source = QImage(str(PIECE_PATH))
    if piece_source.isNull():
        raise RuntimeError(f"Не найден файл фигуры: {PIECE_PATH}")
    piece_rect = _content_rect(piece_source)
    images = [(size, _png_bytes(size, piece_source, piece_rect)) for size in sizes]
    header = struct.pack("<HHH", 0, 1, len(images))
    entries = bytearray()
    offset = 6 + 16 * len(images)
    for size, payload in images:
        dim = 0 if size >= 256 else size
        entries += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(payload), offset)
        offset += len(payload)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(header + bytes(entries) + b"".join(payload for _, payload in images))


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets" / "icon.ico"
    app = QApplication.instance() or QApplication(["GambitChessIcon"])
    assert app is not None
    build_ico(target)
    print(f"Иконка сохранена: {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
