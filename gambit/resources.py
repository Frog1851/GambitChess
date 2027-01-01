"""Графические ресурсы: векторные фигуры, иконка и звуки."""
from __future__ import annotations

import math
import os
from pathlib import Path

import chess
import chess.svg
from PyQt6.QtCore import QByteArray, QObject, QRectF, Qt, QUrl
from PyQt6.QtGui import QColor, QFont, QGuiApplication, QLinearGradient, QPainter, QPixmap
from PyQt6.QtSvg import QSvgRenderer

from .config import SOUNDS_DIR, resource_path
from .theme import ON_ACCENT, SYMBOL_FAMILY


# ---------------------------------------------------------------------------
# Иконки оценок ходов (assets/badges/, оригинальный набор Chess.com)
# ---------------------------------------------------------------------------
# Категория «excellent» использует иконку great_find: в наборе brilliance_v2
# нет отдельного файла excellent, а great_find — ближайшая по смыслу зелёная
# иконка отличного хода.
_BADGE_FILES: dict[str, str] = {
    "brilliant": "brilliant.png",
    "great_find": "great_find.png",
    "best": "best.png",
    "excellent": "great_find.png",
    "inaccuracy": "inaccuracy.png",
    "mistake": "mistake.png",
    "blunder": "blunder.png",
    "checkmate_white": "checkmate_white.png",
    "checkmate_black": "checkmate_black.png",
    "draw_white": "draw_white.png",
    "draw_black": "draw_black.png",
}
_BADGE_SOURCES: dict[str, QPixmap | None] = {}
_BADGE_SCALED: dict[tuple[str, int, int], QPixmap | None] = {}
_BADGE_CACHE_LIMIT = 128


def badge_source(key: str) -> QPixmap | None:
    """Исходная PNG-иконка бейджа из ``assets/badges/`` (через resource_path())."""
    name = _BADGE_FILES.get(str(key or "").strip())
    if not name:
        return None
    if name in _BADGE_SOURCES:
        return _BADGE_SOURCES[name]
    path = resource_path("assets/badges") / name
    pixmap = QPixmap(str(path)) if path.is_file() else None
    if pixmap is not None and pixmap.isNull():
        pixmap = None
    _BADGE_SOURCES[name] = pixmap
    return pixmap


def badge_pixmap(key: str, size: int, dpr: float | None = None) -> QPixmap | None:
    """Иконка бейджа, масштабированная гладко (SmoothTransformation) под размер ``size``."""
    source = badge_source(key)
    if source is None:
        return None
    size = max(8, int(round(float(size))))
    if dpr is None or dpr <= 0:
        dpr = 1.0
    dpr = max(0.5, min(4.0, float(dpr)))
    cache_key = (str(key), size, int(round(dpr * 100)))
    if cache_key in _BADGE_SCALED:
        return _BADGE_SCALED[cache_key]
    px = max(8, int(round(size * dpr)))
    scaled = source.scaled(
        px,
        px,
        Qt.AspectRatioMode.KeepAspectRatio,
        Qt.TransformationMode.SmoothTransformation,
    )
    scaled.setDevicePixelRatio(dpr)
    if len(_BADGE_SCALED) >= _BADGE_CACHE_LIMIT:
        for old_key in list(_BADGE_SCALED.keys())[: max(1, _BADGE_CACHE_LIMIT // 4)]:
            _BADGE_SCALED.pop(old_key, None)
    _BADGE_SCALED[cache_key] = scaled
    return scaled


class PieceArt:
    """Кэш растровых изображений фигур, отрисованных из SVG python-chess."""

    _cache: dict[tuple[str, int, int], QPixmap] = {}

    @classmethod
    def default_dpr(cls) -> float:
        screen = QGuiApplication.primaryScreen()
        return float(screen.devicePixelRatio()) if screen is not None else 1.0

    @classmethod
    def pixmap(cls, symbol: str, size: int, dpr: float | None = None) -> QPixmap:
        dpr = float(dpr or cls.default_dpr() or 1.0)
        size = max(8, int(size))
        key = (symbol, size, int(round(dpr * 100)))
        cached = cls._cache.get(key)
        if cached is not None:
            return cached
        if len(cls._cache) > 360:
            # При изменении размера окна набор размеров меняется — не копим старые.
            cls._cache.clear()

        px = max(1, int(math.ceil(size * dpr)))
        pm = QPixmap(px, px)
        pm.fill(Qt.GlobalColor.transparent)
        try:
            piece = chess.Piece.from_symbol(symbol)
            svg = chess.svg.piece(piece, size=px)
            renderer = QSvgRenderer(QByteArray(svg.encode("utf-8")))
            painter = QPainter(pm)
            painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
            painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
            renderer.render(painter, QRectF(0, 0, px, px))
            painter.end()
        except Exception:
            pass
        pm.setDevicePixelRatio(dpr)
        cls._cache[key] = pm
        return pm

    @classmethod
    def clear(cls) -> None:
        cls._cache.clear()


class SoundManager(QObject):
    """Проигрывает MP3-звуки через QMediaPlayer + QAudioOutput (PyQt6.QtMultimedia).

    Для каждого события держим отдельный плеер: так звуки шаха и окончания
    партии могут звучать поверх звука хода (как на Chess.com).
    """

    FILES = {
        "game-start": "game-start.mp3",
        "move-self": "move-self.mp3",
        "move-opponent": "move-opponent.mp3",
        "capture": "capture.mp3",
        "castle": "castle.mp3",
        "promote": "promote.mp3",
        "move-check": "move-check.mp3",
        "game-end": "game-end.mp3",
    }
    NAMES = tuple(FILES)

    def __init__(self, parent: QObject | None = None, enabled: bool = True) -> None:
        super().__init__(parent)
        self.enabled = bool(enabled) and os.environ.get("CHESS_NO_SOUND") != "1"
        self._players: dict[str, object] = {}
        self._outputs: dict[str, object] = {}
        try:
            from PyQt6.QtMultimedia import QAudioOutput, QMediaPlayer

            for name, filename in self.FILES.items():
                # SOUNDS_DIR получен из resource_path("assets"), поэтому путь
                # корректно работает и из исходников, и внутри onefile .exe.
                path = SOUNDS_DIR / filename
                if not path.is_file():
                    continue
                output = QAudioOutput(self)
                output.setVolume(0.6)
                player = QMediaPlayer(self)
                player.setAudioOutput(output)
                player.setSource(QUrl.fromLocalFile(str(path)))
                self._players[name] = player
                self._outputs[name] = output
        except Exception:
            # Без мультимедиа-бэкенда приложение продолжает работать без звука.
            self._players.clear()
            self._outputs.clear()

    def set_enabled(self, enabled: bool) -> None:
        self.enabled = bool(enabled) and os.environ.get("CHESS_NO_SOUND") != "1"
        if not self.enabled:
            for player in self._players.values():
                try:
                    player.stop()
                except Exception:
                    pass

    def play(self, name: str) -> None:
        if not self.enabled:
            return
        player = self._players.get(name)
        if player is None:
            return
        try:
            from PyQt6.QtMultimedia import QMediaPlayer

            if player.playbackState() == QMediaPlayer.PlaybackState.PlayingState:
                player.stop()
            player.setPosition(0)
            player.play()
        except Exception:
            pass


def make_app_icon(size: int = 128) -> QPixmap:
    """Иконка приложения: изумрудный квадрат с шахматным конём."""
    pm = QPixmap(size, size)
    pm.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pm)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    gradient = QLinearGradient(0, 0, size, size)
    gradient.setColorAt(0.0, QColor("#3DDC97"))
    gradient.setColorAt(1.0, QColor("#1CA8A1"))
    painter.setBrush(gradient)
    painter.setPen(Qt.PenStyle.NoPen)
    radius = size * 0.24
    painter.drawRoundedRect(QRectF(0, 0, size, size), radius, radius)

    font = QFont(SYMBOL_FAMILY)
    font.setPixelSize(int(size * 0.68))
    font.setWeight(QFont.Weight.Black)
    painter.setFont(font)
    painter.setPen(QColor(ON_ACCENT))
    painter.drawText(QRectF(0, -size * 0.04, size, size), Qt.AlignmentFlag.AlignCenter, "♞")
    painter.end()
    return pm
