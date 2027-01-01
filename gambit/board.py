"""Интерактивная шахматная доска, шкала оценки и область доски."""
from __future__ import annotations

import math
import random
from typing import Iterable

import chess
from PyQt6.QtCore import (
    QEasingCurve,
    QPoint,
    QPointF,
    QPropertyAnimation,
    QRectF,
    QSize,
    Qt,
    QVariantAnimation,
    pyqtProperty,
    pyqtSignal,
)
from PyQt6.QtGui import (
    QColor,
    QFont,
    QFontMetrics,
    QLinearGradient,
    QMouseEvent,
    QPainter,
    QPainterPath,
    QPen,
    QPixmap,
    QPolygonF,
    QRadialGradient,
    QResizeEvent,
)
from PyQt6.QtWidgets import (
    QApplication,
    QFrame,
    QGraphicsDropShadowEffect,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QSizePolicy,
    QVBoxLayout,
    QWidget,
)

from .analysis import CATEGORIES, eval_bar_label, eval_fraction, format_eval_short
from .config import BOARDS_DIR
from .pieces import piece_pixmap
from .resources import badge_pixmap
from .theme import (
    ACCENT,
    AMBER,
    ARROW_BEST,
    ARROW_SECOND,
    BLUE,
    BoardTheme,
    DEFAULT_PIECE_STYLE,
    MUTED,
    RED,
    TEXT,
    get_board_theme,
    normalize_piece_style,
)

USER_ARROW_RGB = (255, 165, 0)  # #FFA500
USER_HIGHLIGHT_RGBA = (255, 86, 56, 118)
# Длительность плавного скольжения фигуры при ходе и отмене хода, мс.
ANIMATION_MS = 180
UNDO_ANIMATION_MS = 200


def _luminance(hex_color: str) -> float:
    """Относительная яркость цвета (#RRGGBB) по sRGB."""
    h = hex_color.lstrip("#")
    channels = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]

    def linear(value: float) -> float:
        return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

    r, g, b = (linear(c) for c in channels)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


_BOARD_TEXTURE_SOURCES: dict[str, QPixmap | None] = {}
_BOARD_TEXTURE_SCALED: dict[tuple[str, int, int], QPixmap | None] = {}
_BOARD_TEXTURE_CACHE_LIMIT = 48


def board_texture_source(image_name: str) -> QPixmap | None:
    """Исходная текстура доски 8×8 из ``boards/`` (через resource_path())."""
    name = str(image_name or "").strip()
    if not name:
        return None
    if name in _BOARD_TEXTURE_SOURCES:
        return _BOARD_TEXTURE_SOURCES[name]
    path = BOARDS_DIR / name
    pixmap = QPixmap(str(path)) if path.is_file() else None
    if pixmap is not None and pixmap.isNull():
        pixmap = None
    _BOARD_TEXTURE_SOURCES[name] = pixmap
    return pixmap


def board_texture_pixmap(
    image_name: str,
    logical_size: int | float,
    dpr: float = 1.0,
) -> QPixmap | None:
    """Текстура доски, масштабированная под размер поля (с учётом DPR) и закэшированная."""
    source = board_texture_source(image_name)
    if source is None:
        return None
    size = max(8, int(round(float(logical_size))))
    dpr = max(0.5, min(4.0, float(dpr or 1.0)))
    key = (str(image_name), size, int(round(dpr * 100)))
    if key in _BOARD_TEXTURE_SCALED:
        return _BOARD_TEXTURE_SCALED[key]
    px = max(8, int(round(size * dpr)))
    scaled = source.scaled(
        px,
        px,
        Qt.AspectRatioMode.KeepAspectRatio,
        Qt.TransformationMode.SmoothTransformation,
    )
    scaled.setDevicePixelRatio(dpr)
    if len(_BOARD_TEXTURE_SCALED) >= _BOARD_TEXTURE_CACHE_LIMIT:
        for old_key in list(_BOARD_TEXTURE_SCALED.keys())[: max(1, _BOARD_TEXTURE_CACHE_LIMIT // 4)]:
            _BOARD_TEXTURE_SCALED.pop(old_key, None)
    _BOARD_TEXTURE_SCALED[key] = scaled
    return scaled


def paint_wood_grain(painter: QPainter, rect: QRectF, light: bool, seed: int = 0) -> None:
    """Рисует древесные волокна внутри rect (тема доски «Орех»)."""
    rng = random.Random(int(seed) * 7919 + (11 if light else 29))
    if light:
        strokes = (
            QColor(150, 102, 54, 34),
            QColor(255, 244, 224, 48),
            QColor(172, 124, 74, 24),
        )
    else:
        strokes = (
            QColor(62, 34, 12, 46),
            QColor(206, 156, 98, 28),
            QColor(92, 54, 24, 32),
        )
    painter.save()
    painter.setClipRect(rect)
    painter.setBrush(Qt.BrushStyle.NoBrush)
    width = max(0.8, rect.height() / 62.0)
    for i in range(6):
        base_y = rect.top() + rect.height() * (i + 0.5) / 6.0 + rng.uniform(-0.028, 0.028) * rect.height()
        amp = rect.height() * rng.uniform(0.018, 0.04)
        phase = rng.uniform(0.0, 1.0)
        path = QPainterPath()
        path.moveTo(rect.left() - 1.0, base_y)
        steps = 4
        for step in range(1, steps + 1):
            x_mid = rect.left() + rect.width() * (step - 0.5) / steps
            x_end = rect.left() + rect.width() * step / steps
            ctrl_y = base_y + math.sin((phase + step * 0.55) * math.tau) * amp
            end_y = base_y + math.sin((phase + (step - 0.45) * 0.55) * math.tau) * amp * 0.55
            path.quadTo(QPointF(x_mid, ctrl_y), QPointF(x_end, end_y))
        color = strokes[i % len(strokes)]
        painter.setPen(QPen(color, width * (1.0 if i % 2 else 0.7)))
        painter.drawPath(path)
    painter.restore()


# ===========================================================================
# Шкала оценки
# ===========================================================================
class EvalBar(QWidget):
    """Вертикальная шкала перевеса: белая часть растёт снизу вверх."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._fraction = 0.5
        self._label = "0.0"
        self._tone = MUTED
        self._pending = True
        self.setFixedWidth(46)
        self.setMinimumHeight(220)
        self.setToolTip(
            "Шкала оценки позиции.\nСветлая часть — перевес белых, тёмная — чёрных.\n"
            "Число показано с точки зрения белых."
        )
        self._animation = QPropertyAnimation(self, b"fraction", self)
        self._animation.setDuration(260)
        self._animation.setEasingCurve(QEasingCurve.Type.OutCubic)

    # -- анимируемое свойство ------------------------------------------------
    def _get_fraction(self) -> float:
        return self._fraction

    def _set_fraction(self, value: float) -> None:
        self._fraction = float(value)
        self.update()

    fraction = pyqtProperty(float, fget=_get_fraction, fset=_set_fraction)

    # -- API ------------------------------------------------------------------
    def set_analysis(self, result: dict | None, animate: bool = True) -> None:
        if result is None:
            target = 0.5
            self._label = "0.0"
            self._tone = MUTED
            self._pending = True
        else:
            target = eval_fraction(result)
            self._label = eval_bar_label(result)
            self._pending = False
            if result.get("terminal"):
                if result.get("terminal_text") == "Мат":
                    self._tone = ACCENT if result.get("score_cp", 0) > 0 else RED
                else:
                    self._tone = AMBER
            else:
                cp = int(result.get("score_cp", 0))
                if cp > 5:
                    self._tone = ACCENT
                elif cp < -5:
                    self._tone = RED
                else:
                    self._tone = MUTED
        self._animation.stop()
        if animate and self.isVisible():
            self._animation.setStartValue(self._fraction)
            self._animation.setEndValue(float(target))
            self._animation.start()
        else:
            self._fraction = float(target)
        self.update()

    @property
    def label(self) -> str:
        return self._label

    # -- отрисовка -------------------------------------------------------------
    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        w = self.width()
        h = self.height()
        bar_w = 30.0
        bar_x = (w - bar_w) / 2.0
        pad = 3.0
        top = pad
        bottom = h - pad
        bar_h = bottom - top
        if bar_h <= 4:
            return
        radius = bar_w / 2.0

        bar_path = QPainterPath()
        bar_path.addRoundedRect(QRectF(bar_x, top, bar_w, bar_h), radius, radius)
        painter.save()
        painter.setClipPath(bar_path)

        # Тёмная (чёрные) часть.
        dark = QLinearGradient(0, top, 0, bottom)
        dark.setColorAt(0.0, QColor("#0C121A"))
        dark.setColorAt(1.0, QColor("#1B2634"))
        painter.fillRect(QRectF(bar_x, top, bar_w, bar_h), dark)

        # Светлая (белые) часть — снизу.
        share = max(0.03, min(0.97, self._fraction))
        light_h = bar_h * share
        light_y = bottom - light_h
        light = QLinearGradient(0, light_y, 0, bottom)
        light.setColorAt(0.0, QColor("#FFFFFF"))
        light.setColorAt(1.0, QColor("#D3DDE8"))
        painter.fillRect(QRectF(bar_x, light_y, bar_w, light_h + 1), light)

        # Тонкая граница между частями.
        painter.setPen(QPen(QColor(61, 220, 151, 110), 1.2))
        painter.drawLine(QPointF(bar_x, light_y), QPointF(bar_x + bar_w, light_y))
        painter.restore()

        # Контур шкалы.
        painter.setPen(QPen(QColor("#2A394C"), 1.0))
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawPath(bar_path)

        # Плашка с числом по центру.
        pill_w = 44.0
        pill_h = 24.0
        pill = QRectF((w - pill_w) / 2.0, h / 2.0 - pill_h / 2.0, pill_w, pill_h)
        pill_path = QPainterPath()
        pill_path.addRoundedRect(pill, 12, 12)
        painter.setPen(QPen(QColor("#2D3D51"), 1.0))
        painter.setBrush(QColor(13, 20, 29, 245))
        painter.drawPath(pill_path)

        font = QFont("Segoe UI")
        font.setPixelSize(11)
        font.setWeight(QFont.Weight.Bold)
        painter.setFont(font)
        painter.setPen(QColor(self._tone if not self._pending else MUTED))
        painter.drawText(pill, Qt.AlignmentFlag.AlignCenter, self._label)
        painter.end()


# ===========================================================================
# Доска
# ===========================================================================
class BoardWidget(QWidget):
    """Доска с перетаскиванием фигур, подсветкой и стрелками лучших ходов."""

    moveRequested = pyqtSignal(object)  # chess.Move
    animationFinished = pyqtSignal()

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._board = chess.Board()
        self._orientation = chess.WHITE
        self._interactive = False
        self._last_move: tuple[int, int] | None = None
        self._arrows: list[tuple[int, int, str]] = []
        self._selected: int | None = None
        self._targets: dict[int, list[chess.Move]] = {}

        # Тема доски.
        self._theme: BoardTheme = get_board_theme(None)
        # Стиль (скин) фигур.
        self._piece_style: str = DEFAULT_PIECE_STYLE

        # Бейдж оценки последнего хода: (клетка назначения, категория).
        self._move_badge: tuple[int, str] | None = None

        # Анимация скольжения фигур: список (откуда, куда, символ фигуры).
        self._anim_parts: list[tuple[int, int, str]] = []
        self._anim_hidden: set[int] = set()
        self._anim_queue: list[tuple[list[tuple[int, int, str]], set[int]]] = []
        self._anim_progress = 1.0
        self._anim = QVariantAnimation(self)
        self._anim.setDuration(ANIMATION_MS)
        self._anim.setStartValue(0.0)
        self._anim.setEndValue(1.0)
        self._anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        self._anim.valueChanged.connect(self._on_anim_value)
        self._anim.finished.connect(self._on_anim_finished)

        # Пользовательские пометки правой кнопкой мыши.
        self._user_highlights: set[int] = set()
        self._user_arrows: list[tuple[int, int]] = []
        self._rmb_start_square: int | None = None
        self._rmb_drag_active = False
        self._rmb_drag_start = QPointF()
        self._rmb_hover_square: int | None = None

        self._pressed_square: int | None = None
        self._drag_active = False
        self._drag_start = QPointF()
        self._drag_pos = QPointF()
        self._drag_offset = QPointF()

        self._overlay_title = ""
        self._overlay_subtitle = ""
        self._hover_square: int | None = None

        self.setMinimumSize(240, 240)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Expanding)
        self.setMouseTracking(True)
        self.setCursor(Qt.CursorShape.ArrowCursor)

    # ---- API ---------------------------------------------------------------
    def set_theme(self, theme: str | BoardTheme | None) -> None:
        if isinstance(theme, BoardTheme):
            new_theme = get_board_theme(theme.id)
        else:
            new_theme = get_board_theme(theme)
        if new_theme != self._theme:
            self._theme = new_theme
            self.update()

    @property
    def theme(self) -> BoardTheme:
        return self._theme

    @property
    def theme_id(self) -> str:
        return self._theme.id

    def set_piece_style(self, style: str | None) -> None:
        """Устанавливает стиль (скин) фигур: встроенный или PNG-набор из ``pieces/``."""
        style_id = normalize_piece_style(style)
        if style_id != self._piece_style:
            self._piece_style = style_id
            self.update()

    @property
    def piece_style(self) -> str:
        return self._piece_style

    def set_move_badge(self, square: int | None, classification: str | None) -> None:
        """Круглый бейдж оценки хода в правом верхнем углу клетки ``square``."""
        badge: tuple[int, str] | None = None
        if square is not None and classification in CATEGORIES and 0 <= int(square) < 64:
            badge = (int(square), str(classification))
        if badge != self._move_badge:
            self._move_badge = badge
            self.update()

    @property
    def move_badge(self) -> tuple[int, str] | None:
        return self._move_badge

    # ---- Анимация ходов -----------------------------------------------------
    def _on_anim_value(self, value) -> None:
        try:
            self._anim_progress = float(value)
        except (TypeError, ValueError):
            self._anim_progress = 1.0
        self.update()

    def _on_anim_finished(self) -> None:
        if self._anim_queue:
            next_parts, next_hidden = self._anim_queue.pop(0)
            self._anim_parts = list(next_parts)
            self._anim_hidden = set(next_hidden)
            self._anim_progress = 0.0
            self._anim.setStartValue(0.0)
            self._anim.setEndValue(1.0)
            self._anim.start()
            self.update()
            return
        self._anim_progress = 1.0
        self._anim_parts = []
        self._anim_hidden = set()
        self._anim_queue = []
        self._anim.setDuration(ANIMATION_MS)
        self.update()
        self.animationFinished.emit()

    def _stop_animation(self) -> None:
        self._anim.stop()
        changed = (
            bool(self._anim_parts)
            or bool(self._anim_hidden)
            or bool(self._anim_queue)
            or self._anim_progress != 1.0
        )
        self._anim_parts = []
        self._anim_hidden = set()
        self._anim_queue = []
        self._anim_progress = 1.0
        self._anim.setDuration(ANIMATION_MS)
        if changed:
            self.update()

    def _start_animation(
        self,
        parts: list[tuple[int, int, str]],
        hidden: set[int] | None = None,
        queue: list[tuple[list[tuple[int, int, str]], set[int]]] | None = None,
        duration_ms: int = ANIMATION_MS,
    ) -> None:
        self._anim.stop()
        self._anim_parts = list(parts)
        self._anim_hidden = set(hidden) if hidden else set()
        self._anim_queue = [(list(p), set(h)) for p, h in (queue or [])]
        self._anim_progress = 0.0
        self._anim.setDuration(max(1, int(duration_ms)))
        self._anim.setStartValue(0.0)
        self._anim.setEndValue(1.0)
        self._anim.start()
        self.update()

    def cancel_animation(self) -> None:
        """Досрочно завершает анимацию (фигура сразу встаёт на конечную клетку)."""
        self._stop_animation()

    def is_animating(self) -> bool:
        return bool(self._anim_parts) or bool(self._anim_queue)

    def animate_undo(
        self,
        board: chess.Board,
        last_move: tuple[int, int] | None,
        stages: list[tuple[list[tuple[int, int, str]], set[int]]],
        orientation: bool | None = None,
        duration_ms: int = UNDO_ANIMATION_MS,
    ) -> None:
        """Плавно возвращает фигуры к позиции ``board`` по заданным этапам."""
        new_board = board.copy(stack=False)
        self._board = new_board
        self._last_move = last_move
        self._interactive = False
        if orientation is not None:
            self._orientation = orientation
        self._overlay_title = ""
        self._overlay_subtitle = ""
        self._user_highlights.clear()
        self._user_arrows.clear()
        self._rmb_start_square = None
        self._rmb_drag_active = False
        self._rmb_hover_square = None
        self._clear_selection()
        self._hover_square = None
        self._update_cursor(None)
        valid_stages = [(list(p), set(h)) for p, h in stages if p]
        if valid_stages:
            first_parts, first_hidden = valid_stages[0]
            self._start_animation(
                first_parts,
                hidden=first_hidden,
                queue=valid_stages[1:],
                duration_ms=duration_ms,
            )
        else:
            self._stop_animation()
            self.update()

    @staticmethod
    def _pieces_move_compatible(old_piece: chess.Piece, new_piece: chess.Piece) -> bool:
        if old_piece.color != new_piece.color:
            return False
        if old_piece.piece_type == new_piece.piece_type:
            return True
        promo = (chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT)
        if old_piece.piece_type == chess.PAWN and new_piece.piece_type in promo:
            return True
        if new_piece.piece_type == chess.PAWN and old_piece.piece_type in promo:
            return True
        return False

    def _detect_move_parts(
        self,
        old_board: chess.Board,
        new_board: chess.Board,
        last_move: tuple[int, int] | None,
    ) -> list[tuple[int, int, str]]:
        """Определяет, какая фигура (или фигуры при рокировке) переместилась."""
        old_map = old_board.piece_map()
        new_map = new_board.piece_map()
        removed = [sq for sq, piece in old_map.items() if new_map.get(sq) != piece]
        added = [sq for sq, piece in new_map.items() if old_map.get(sq) != piece]
        if not removed or not added or len(removed) > 2 or len(added) > 2:
            return []
        pairs: list[tuple[int, int, int, int]] = []
        preferred = -1
        if last_move is not None and len(last_move) == 2:
            preferred = (int(last_move[0]), int(last_move[1]))
        for r in removed:
            old_piece = old_map[r]
            for a in added:
                if r == a:
                    continue
                new_piece = new_map[a]
                if not self._pieces_move_compatible(old_piece, new_piece):
                    continue
                if old_piece.piece_type != new_piece.piece_type:
                    # Превращение: пешка идёт на последнюю горизонталь (или обратно).
                    promo_rank = 7 if old_piece.color == chess.WHITE else 0
                    if old_piece.piece_type == chess.PAWN and chess.square_rank(a) != promo_rank:
                        continue
                    if new_piece.piece_type == chess.PAWN and chess.square_rank(r) != promo_rank:
                        continue
                dist = max(
                    abs(chess.square_file(r) - chess.square_file(a)),
                    abs(chess.square_rank(r) - chess.square_rank(a)),
                )
                is_preferred = 0 if (r, a) == preferred else 1
                pairs.append((is_preferred, dist, r, a))
        if not pairs:
            return []
        pairs.sort()
        used_from: set[int] = set()
        used_to: set[int] = set()
        parts: list[tuple[int, int, str]] = []
        for _, _, r, a in pairs:
            if r in used_from or a in used_to:
                continue
            used_from.add(r)
            used_to.add(a)
            parts.append((r, a, new_map[a].symbol()))
        return parts

    def set_board(
        self,
        board: chess.Board,
        last_move: tuple[int, int] | None = None,
        interactive: bool = False,
        orientation: bool | None = None,
        overlay_title: str = "",
        overlay_subtitle: str = "",
        animate: bool = True,
    ) -> None:
        old_board = self._board
        new_board = board.copy(stack=False)
        position_changed = new_board.fen() != old_board.fen()
        orientation_changed = orientation is not None and orientation != self._orientation
        anim_parts = (
            self._detect_move_parts(old_board, new_board, last_move)
            if position_changed and animate and not overlay_title
            else []
        )
        self._board = new_board
        self._last_move = last_move
        self._interactive = bool(interactive) and not overlay_title
        if orientation is not None:
            self._orientation = orientation
        self._overlay_title = overlay_title
        self._overlay_subtitle = overlay_subtitle
        if position_changed or overlay_title:
            # Пометки относятся к конкретной позиции.
            self._user_highlights.clear()
            self._user_arrows.clear()
            self._rmb_start_square = None
            self._rmb_drag_active = False
            self._rmb_hover_square = None
        if position_changed:
            if anim_parts:
                self._start_animation(anim_parts)
            else:
                self._stop_animation()
        elif orientation_changed or overlay_title:
            self._stop_animation()
        self._clear_selection()
        self._hover_square = None
        self._update_cursor(None)
        self.update()

    # ---- Пользовательские пометки (правая кнопка мыши) ----------------------
    @property
    def user_highlights(self) -> set[int]:
        return set(self._user_highlights)

    @property
    def user_arrows(self) -> list[tuple[int, int]]:
        return list(self._user_arrows)

    def clear_user_marks(self) -> None:
        if self._user_highlights or self._user_arrows or self._rmb_start_square is not None:
            self._user_highlights.clear()
            self._user_arrows.clear()
            self._rmb_start_square = None
            self._rmb_drag_active = False
            self._rmb_hover_square = None
            self.update()

    def toggle_user_highlight(self, square: int) -> None:
        square = int(square)
        if not 0 <= square < 64:
            return
        if square in self._user_highlights:
            self._user_highlights.remove(square)
        else:
            self._user_highlights.add(square)
        self.update()

    def toggle_user_arrow(self, frm: int, to: int) -> None:
        frm, to = int(frm), int(to)
        if not (0 <= frm < 64 and 0 <= to < 64) or frm == to:
            return
        pair = (frm, to)
        if pair in self._user_arrows:
            self._user_arrows.remove(pair)
        else:
            self._user_arrows.append(pair)
        self.update()

    def set_arrows(self, arrows: Iterable[tuple[int, int, str]]) -> None:
        cleaned: list[tuple[int, int, str]] = []
        for frm, to, kind in arrows:
            if 0 <= int(frm) < 64 and 0 <= int(to) < 64 and int(frm) != int(to):
                cleaned.append((int(frm), int(to), str(kind)))
        if cleaned != self._arrows:
            self._arrows = cleaned
            self.update()

    def set_overlay(self, title: str, subtitle: str = "") -> None:
        self._overlay_title = title
        self._overlay_subtitle = subtitle
        if title:
            self._interactive = False
            self._clear_selection()
            self._user_highlights.clear()
            self._user_arrows.clear()
            self._rmb_start_square = None
            self._rmb_drag_active = False
            self._rmb_hover_square = None
        self.update()

    @property
    def board(self) -> chess.Board:
        return self._board

    @property
    def selected_square(self) -> int | None:
        return self._selected

    @property
    def legal_targets(self) -> list[int]:
        return list(self._targets.keys())

    # ---- Геометрия ---------------------------------------------------------
    def _board_size(self) -> int:
        """Размер доски, строго кратный 8: клетка всегда целое число пикселей."""
        return max(0, (min(self.width(), self.height()) // 8) * 8)

    def _board_origin(self) -> tuple[int, int]:
        """Целочисленное смещение доски к центру виджета (обычно 0, 0)."""
        side = self._board_size()
        return (self.width() - side) // 2, (self.height() - side) // 2

    def _square_size(self) -> int:
        return self._board_size() // 8

    def _square_rect(self, square: int) -> QRectF:
        s = self._square_size()
        ox, oy = self._board_origin()
        file = chess.square_file(square)
        rank = chess.square_rank(square)
        if self._orientation == chess.WHITE:
            col = file
            row = 7 - rank
        else:
            col = 7 - file
            row = rank
        return QRectF(ox + col * s, oy + row * s, s, s)

    def _square_center(self, square: int) -> QPointF:
        return self._square_rect(square).center()

    def _square_at(self, pos: QPointF) -> int | None:
        s = self._square_size()
        if s <= 0:
            return None
        ox, oy = self._board_origin()
        x = pos.x() - ox
        y = pos.y() - oy
        side = s * 8
        if x < 0 or y < 0 or x >= side or y >= side:
            return None
        col = max(0, min(7, int(x) // s))
        row = max(0, min(7, int(y) // s))
        if self._orientation == chess.WHITE:
            file, rank = col, 7 - row
        else:
            file, rank = 7 - col, row
        return chess.square(file, rank)

    def _is_light(self, square: int) -> bool:
        return (chess.square_file(square) + chess.square_rank(square)) % 2 == 1

    # ---- Выделение и ходы ---------------------------------------------------
    def _clear_selection(self) -> None:
        self._selected = None
        self._targets = {}
        self._pressed_square = None
        self._drag_active = False

    def _select_square(self, square: int) -> None:
        self._selected = square
        self._targets = {}
        self._pressed_square = None
        self._drag_active = False
        for move in self._board.legal_moves:
            if move.from_square == square:
                self._targets.setdefault(move.to_square, []).append(move)
        self.update()

    def _execute_moves(self, moves: list[chess.Move]) -> None:
        if not moves:
            return
        self._clear_selection()
        self.update()
        if len(moves) == 1:
            chosen = moves[0]
        else:
            from .dialogs import PromotionDialog

            dialog = PromotionDialog(self, self._board.turn, self._piece_style)
            piece_type = dialog.choose()
            if piece_type is None:
                return
            chosen = next((m for m in moves if m.promotion == piece_type), None)
            if chosen is None:
                return
        self.moveRequested.emit(chosen)

    # ---- События мыши -------------------------------------------------------
    def _own_piece_at(self, square: int | None) -> bool:
        if square is None:
            return False
        piece = self._board.piece_at(square)
        return piece is not None and piece.color == self._board.turn

    def mousePressEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.RightButton:
            self._clear_selection()
            if self._overlay_title:
                self.update()
                return
            pos = event.position()
            square = self._square_at(pos)
            self._rmb_start_square = square
            self._rmb_drag_active = False
            self._rmb_drag_start = pos
            self._rmb_hover_square = square
            self.update()
            return
        if event.button() != Qt.MouseButton.LeftButton:
            return
        # Любой обычный клик левой кнопкой очищает пользовательские пометки.
        if self._user_highlights or self._user_arrows or self._rmb_start_square is not None:
            self._user_highlights.clear()
            self._user_arrows.clear()
            self._rmb_start_square = None
            self._rmb_drag_active = False
            self._rmb_hover_square = None
            self.update()
        if not self._interactive or self._overlay_title:
            return
        pos = event.position()
        square = self._square_at(pos)
        if square is None:
            self._clear_selection()
            self.update()
            return

        # Клик по допустимой цели — выполняем ход.
        if self._selected is not None and square != self._selected and square in self._targets:
            self._execute_moves(self._targets[square])
            return

        if self._own_piece_at(square):
            # Выбор фигуры (в том числе смена уже выбранной).
            self._select_square(square)
            self._pressed_square = square
            self._drag_start = pos
            self._drag_pos = pos
            self._drag_offset = self._square_center(square) - pos
            self._drag_active = False
            return

        if square == self._selected:
            # Повторный клик по выбранной фигуре — готовим перетаскивание.
            self._pressed_square = square
            self._drag_start = pos
            self._drag_pos = pos
            self._drag_offset = self._square_center(square) - pos
            self._drag_active = False
            return

        self._clear_selection()
        self.update()
        self._update_cursor(square)

    def mouseMoveEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        pos = event.position()
        if self._rmb_start_square is not None and (event.buttons() & Qt.MouseButton.RightButton):
            if not self._rmb_drag_active:
                dx = pos.x() - self._rmb_drag_start.x()
                dy = pos.y() - self._rmb_drag_start.y()
                if math.hypot(dx, dy) >= float(QApplication.startDragDistance()):
                    self._rmb_drag_active = True
            if self._rmb_drag_active:
                square = self._square_at(pos)
                if square != self._rmb_hover_square:
                    self._rmb_hover_square = square
                self.update()
            return
        if self._pressed_square is not None and (event.buttons() & Qt.MouseButton.LeftButton):
            if not self._drag_active:
                dx = pos.x() - self._drag_start.x()
                dy = pos.y() - self._drag_start.y()
                if math.hypot(dx, dy) >= float(QApplication.startDragDistance()):
                    self._drag_active = True
                    self.setCursor(Qt.CursorShape.ClosedHandCursor)
            if self._drag_active:
                self._drag_pos = pos
                self.update()
            return
        square = self._square_at(pos)
        if square != self._hover_square:
            self._hover_square = square
            self._update_cursor(square)

    def mouseReleaseEvent(self, event: QMouseEvent) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.RightButton:
            start = self._rmb_start_square
            if start is None:
                return
            was_drag = self._rmb_drag_active
            self._rmb_start_square = None
            self._rmb_drag_active = False
            self._rmb_hover_square = None
            target = self._square_at(event.position())
            if target is not None and target != start:
                # Правая кнопка зажата на одной клетке, отпущена на другой — стрелка.
                self.toggle_user_arrow(start, target)
            elif target == start and not was_drag:
                # Короткий клик правой кнопкой по клетке — подсветка.
                self.toggle_user_highlight(start)
            else:
                self.update()
            return
        if event.button() != Qt.MouseButton.LeftButton:
            return
        if self._pressed_square is None:
            return
        pressed = self._pressed_square
        was_drag = self._drag_active
        self._pressed_square = None
        self._drag_active = False
        if was_drag:
            target = self._square_at(event.position())
            if target is not None and target != pressed and target in self._targets:
                self._execute_moves(self._targets[target])
                return
            if target != pressed:
                self._clear_selection()
            self.update()
        self._update_cursor(self._square_at(event.position()))

    def leaveEvent(self, event) -> None:  # noqa: N802
        self._hover_square = None
        if not self._drag_active:
            self.setCursor(Qt.CursorShape.ArrowCursor)
        super().leaveEvent(event)

    def _update_cursor(self, square: int | None) -> None:
        if not self._interactive or self._overlay_title:
            self.setCursor(Qt.CursorShape.ArrowCursor)
            return
        if self._selected is not None and square in self._targets:
            self.setCursor(Qt.CursorShape.PointingHandCursor)
        elif self._own_piece_at(square) or (square is not None and square == self._selected):
            self.setCursor(Qt.CursorShape.OpenHandCursor)
        else:
            self.setCursor(Qt.CursorShape.ArrowCursor)

    # ---- Отрисовка ----------------------------------------------------------
    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        painter.setRenderHint(QPainter.RenderHint.TextAntialiasing, True)
        s = self._square_size()
        if s <= 2:
            painter.end()
            return

        ox, oy = self._board_origin()
        board_side = s * 8
        board_rect = QRectF(ox, oy, board_side, board_side)
        clip = QPainterPath()
        clip.addRoundedRect(board_rect, 14, 14)
        painter.setClipPath(clip)

        # 1. Клетки (с учётом выбранной темы доски).
        self._paint_squares(painter, s)

        # 2. Подсветка последнего хода.
        if self._last_move is not None:
            for square in self._last_move:
                if 0 <= square < 64:
                    painter.fillRect(self._square_rect(square), QColor(246, 213, 92, 96))

        # 2.2. Лёгкая подсветка клетки цветом бейджа оценки хода.
        if self._move_badge is not None and not self._overlay_title:
            badge_square, badge_key = self._move_badge
            badge_info = CATEGORIES.get(badge_key)
            if badge_info is not None and 0 <= badge_square < 64:
                tint = QColor(badge_info["color"])
                tint.setAlpha(78)
                painter.fillRect(self._square_rect(badge_square), tint)

        # 2.5. Пользовательские подсветки правой кнопкой мыши.
        if self._user_highlights and not self._overlay_title:
            for square in sorted(self._user_highlights):
                if 0 <= square < 64:
                    painter.fillRect(self._square_rect(square), QColor(*USER_HIGHLIGHT_RGBA))

        # 3. Выделенная клетка.
        if self._selected is not None:
            rect = self._square_rect(self._selected).adjusted(1, 1, -1, -1)
            painter.fillRect(rect, QColor(61, 220, 151, 105))
            pen = QPen(QColor(61, 220, 151, 235), max(2.0, s * 0.035))
            painter.setPen(pen)
            painter.setBrush(Qt.BrushStyle.NoBrush)
            painter.drawRoundedRect(rect.adjusted(1, 1, -1, -1), 5, 5)

        # 4. Шах королю.
        if self._board.is_check():
            king_sq = self._board.king(self._board.turn)
            if king_sq is not None:
                center = self._square_center(king_sq)
                radius = s * 0.78
                gradient = QRadialGradient(center, radius)
                gradient.setColorAt(0.0, QColor(255, 68, 82, 235))
                gradient.setColorAt(0.55, QColor(255, 68, 82, 125))
                gradient.setColorAt(1.0, QColor(255, 68, 82, 0))
                painter.setPen(Qt.PenStyle.NoPen)
                painter.setBrush(gradient)
                painter.drawEllipse(center, radius, radius)

        # 5. Допустимые ходы.
        if self._selected is not None and self._targets:
            painter.setPen(Qt.PenStyle.NoPen)
            for target, moves in self._targets.items():
                center = self._square_center(target)
                is_capture = any(self._board.is_capture(m) for m in moves)
                dark_on_light = self._square_base_luminance(target) > 0.42
                mark_rgb = (8, 18, 15) if dark_on_light else (240, 244, 248)
                if is_capture:
                    radius = s * 0.435
                    painter.setBrush(Qt.BrushStyle.NoBrush)
                    ring_alpha = 66 if dark_on_light else 92
                    painter.setPen(QPen(QColor(*mark_rgb, ring_alpha), s * 0.072))
                    painter.drawEllipse(center, radius, radius)
                    painter.setPen(Qt.PenStyle.NoPen)
                else:
                    radius = s * 0.145
                    dot_alpha = 74 if dark_on_light else 96
                    painter.setBrush(QColor(*mark_rgb, dot_alpha))
                    painter.drawEllipse(center, radius, radius)

        # 6. Фигуры.
        drag_square = self._pressed_square if self._drag_active else None
        dpr = self.devicePixelRatioF() or 1.0
        anim_targets = {to for _, to, _ in self._anim_parts} if self._anim_parts else set()
        hidden_squares = anim_targets | self._anim_hidden
        for square, piece in sorted(self._board.piece_map().items()):
            if square == drag_square or square in hidden_squares:
                continue
            center = self._square_center(square)
            self._draw_piece(painter, piece.symbol(), center, s, dpr, opacity=1.0)

        # 6.5. Плавно скользящие фигуры.
        if self._anim_parts:
            t = max(0.0, min(1.0, float(self._anim_progress)))
            for frm, to, symbol in self._anim_parts:
                if not (0 <= frm < 64 and 0 <= to < 64):
                    continue
                start = self._square_center(frm)
                end = self._square_center(to)
                center = QPointF(
                    start.x() + (end.x() - start.x()) * t,
                    start.y() + (end.y() - start.y()) * t,
                )
                self._draw_piece(painter, symbol, center, s, dpr, opacity=1.0, lifted=True)

        # 7. Координаты.
        self._draw_coordinates(painter, s)

        # 8. Стрелки лучших ходов.
        if self._arrows and not self._overlay_title:
            for order, (frm, to, kind) in enumerate(reversed(self._arrows)):
                self._draw_arrow(painter, frm, to, kind, s)

        # 8.5. Пользовательские стрелки (правая кнопка мыши) и их предпросмотр.
        if not self._overlay_title:
            for frm, to in reversed(self._user_arrows):
                self._draw_user_arrow(painter, frm, to, s)
            if (
                self._rmb_start_square is not None
                and self._rmb_drag_active
                and self._rmb_hover_square is not None
                and self._rmb_hover_square != self._rmb_start_square
            ):
                self._draw_user_arrow(painter, self._rmb_start_square, self._rmb_hover_square, s, preview=True)

        # 8.6. Круглый бейдж оценки хода.
        self._draw_move_badge(painter, s)

        # 9. Перетаскиваемая фигура.
        if self._drag_active and drag_square is not None:
            piece = self._board.piece_at(drag_square)
            if piece is not None:
                center = self._drag_pos + self._drag_offset
                self._draw_piece(painter, piece.symbol(), center, s, dpr, opacity=0.94, lifted=True)

        # 10. Оверлей пустого состояния.
        if self._overlay_title:
            self._draw_overlay(painter, s * 8)

        # Внешняя тонкая рамка.
        painter.setClipping(False)
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(QPen(QColor(255, 255, 255, 24), 1.0))
        painter.drawRoundedRect(board_rect.adjusted(0.5, 0.5, -0.5, -0.5), 14, 14)
        painter.end()

    def _square_base_luminance(self, square: int) -> float:
        theme = self._theme
        return _luminance(theme.light if self._is_light(square) else theme.dark)

    def _paint_squares(self, painter: QPainter, s: int) -> None:
        theme = self._theme
        # Готовая текстура доски 8×8: масштабируем под целочисленный размер поля.
        if theme.image:
            dpr = self.devicePixelRatioF() or 1.0
            side = s * 8
            ox, oy = self._board_origin()
            texture = board_texture_pixmap(theme.image, side, dpr)
            if texture is not None:
                painter.save()
                painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
                painter.drawPixmap(
                    QRectF(ox, oy, side, side),
                    texture,
                    QRectF(texture.rect()),
                )
                painter.restore()
                return
        wood = theme.wood and s >= 8
        for square in chess.SQUARES:
            light = self._is_light(square)
            rect = self._square_rect(square)
            painter.fillRect(rect, QColor(theme.light if light else theme.dark))
            if not wood:
                continue
            if light:
                sheen = QLinearGradient(rect.topLeft(), rect.bottomRight())
                sheen.setColorAt(0.0, QColor(255, 246, 230, 30))
                sheen.setColorAt(1.0, QColor(120, 78, 36, 18))
                painter.fillRect(rect, sheen)
            paint_wood_grain(painter, rect, light, seed=square)

    def _draw_piece(
        self,
        painter: QPainter,
        symbol: str,
        center: QPointF,
        s: float,
        dpr: float,
        opacity: float = 1.0,
        lifted: bool = False,
    ) -> None:
        # Мягкая тень под фигурой.
        painter.save()
        shadow_center = QPointF(center.x(), center.y() + s * (0.34 if lifted else 0.30))
        shadow_radius = s * (0.36 if lifted else 0.30)
        shadow = QRadialGradient(shadow_center, shadow_radius)
        shadow.setColorAt(0.0, QColor(0, 0, 0, 92 if lifted else 50))
        shadow.setColorAt(0.6, QColor(0, 0, 0, 34 if lifted else 18))
        shadow.setColorAt(1.0, QColor(0, 0, 0, 0))
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(shadow)
        painter.drawEllipse(shadow_center, shadow_radius, shadow_radius * 0.55)
        painter.restore()

        # Целочисленный размер и целочисленная позиция — без субпиксельных швов.
        size = max(8, int(round(s * (1.04 if lifted else 0.94))))
        pixmap = piece_pixmap(symbol, size, dpr, self._piece_style)
        left = int(round(center.x() - size / 2.0))
        top = int(round(center.y() - size / 2.0))
        target = QRectF(left, top, size, size)
        painter.save()
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
        painter.setOpacity(opacity)
        painter.drawPixmap(target, pixmap, QRectF(pixmap.rect()))
        painter.restore()

    def _draw_move_badge(self, painter: QPainter, s: int) -> None:
        """Иконка категории хода (~26% клетки) в самом правом верхнем углу клетки."""
        if self._move_badge is None or self._overlay_title:
            return
        square, key = self._move_badge
        info = CATEGORIES.get(key)
        if info is None or not (0 <= square < 64):
            return
        rect = self._square_rect(square)
        badge_size = max(10, int(round(s * 0.26)))
        margin = max(1, int(round(s * 0.02)))
        left = int(rect.x() + rect.width()) - badge_size - margin
        top = int(rect.y()) + margin
        dpr = self.devicePixelRatioF() or 1.0
        pixmap = badge_pixmap(key, badge_size, dpr)
        if pixmap is not None:
            painter.save()
            painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
            painter.drawPixmap(
                QRectF(left, top, badge_size, badge_size),
                pixmap,
                QRectF(pixmap.rect()),
            )
            painter.restore()
            return
        # Запасной вариант, если файл иконки не найден: круг с символом категории.
        radius = s * 0.13
        center = QPointF(rect.right() - radius - margin, rect.top() + radius + margin)
        painter.save()
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor(0, 0, 0, 72))
        painter.drawEllipse(QPointF(center.x(), center.y() + s * 0.028), radius, radius)
        badge_color = QColor(info["color"])
        painter.setPen(QPen(QColor(255, 255, 255, 160), max(1.0, s * 0.022)))
        painter.setBrush(badge_color)
        painter.drawEllipse(center, radius, radius)
        symbol = info["symbol"]
        font = QFont("Segoe UI Symbol" if symbol == "★" else "Segoe UI")
        font.setPixelSize(max(9, int(round(radius * (1.22 if len(symbol) == 1 else 0.98)))))
        font.setWeight(QFont.Weight.Black)
        painter.setFont(font)
        text_color = QColor("#102028") if _luminance(info["color"]) > 0.30 else QColor("#FFFFFF")
        painter.setPen(text_color)
        painter.drawText(
            QRectF(center.x() - radius, center.y() - radius, radius * 2.0, radius * 2.0),
            Qt.AlignmentFlag.AlignCenter,
            symbol,
        )
        painter.restore()

    def _draw_coordinates(self, painter: QPainter, s: float) -> None:
        font = QFont("Segoe UI")
        font.setPixelSize(max(9, int(round(s * 0.155))))
        font.setWeight(QFont.Weight.Bold)
        painter.setFont(font)
        margin = max(4.0, s * 0.075)
        for square in chess.SQUARES:
            rect = self._square_rect(square)
            dark_on_light = self._square_base_luminance(square) > 0.42
            text_color = QColor(58, 78, 69, 205) if dark_on_light else QColor(238, 244, 240, 205)
            painter.setPen(text_color)
            file = chess.square_file(square)
            rank = chess.square_rank(square)
            # Буквы файлов — на нижнем ряду (слева направо).
            on_bottom_row = (self._orientation == chess.WHITE and rank == 0) or (
                self._orientation == chess.BLACK and rank == 7
            )
            if on_bottom_row:
                painter.drawText(
                    QRectF(rect.right() - s * 0.30, rect.bottom() - s * 0.28, s * 0.30 - margin, s * 0.28 - margin * 0.5),
                    Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignBottom,
                    chess.FILE_NAMES[file],
                )
            # Цифры рангов — на левом столбце.
            square_col = file if self._orientation == chess.WHITE else 7 - file
            left_col = 0 if self._orientation == chess.WHITE else 7
            if square_col == left_col:
                painter.drawText(
                    QRectF(rect.left() + margin, rect.top() + margin * 0.4, s * 0.34, s * 0.30),
                    Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignTop,
                    str(rank + 1),
                )

    def _build_arrow_path(
        self,
        frm: int,
        to: int,
        s: float,
        shaft_half: float,
        head_half: float,
        head_len: float,
        start_inset: float = 0.24,
        tip_inset: float = 0.15,
    ) -> QPainterPath | None:
        """Единый контур стрелки: ствол и наконечник без наложения слоёв."""
        a = self._square_center(frm)
        b = self._square_center(to)
        dx = b.x() - a.x()
        dy = b.y() - a.y()
        length = math.hypot(dx, dy)
        if length < s * 0.5:
            return None

        df = abs(chess.square_file(to) - chess.square_file(frm))
        dr = abs(chess.square_rank(to) - chess.square_rank(frm))
        is_knight = (df, dr) in ((1, 2), (2, 1))
        h = shaft_half
        points: list[QPointF]

        if is_knight:
            # Длинный отрезок (2 клетки) -> центр поворотной клетки -> 90° -> 1 клетка.
            if abs(dx) >= abs(dy):
                u1x, u1y = (1.0 if dx >= 0 else -1.0), 0.0
                u2x, u2y = 0.0, (1.0 if dy >= 0 else -1.0)
                elbow = QPointF(b.x(), a.y())
            else:
                u1x, u1y = 0.0, (1.0 if dy >= 0 else -1.0)
                u2x, u2y = (1.0 if dx >= 0 else -1.0), 0.0
                elbow = QPointF(a.x(), b.y())
            n1x, n1y = -u1y, u1x
            n2x, n2y = -u2y, u2x
            start = QPointF(a.x() + u1x * s * start_inset, a.y() + u1y * s * start_inset)
            tip = QPointF(b.x() - u2x * s * tip_inset, b.y() - u2y * s * tip_inset)
            short_len = math.hypot(tip.x() - elbow.x(), tip.y() - elbow.y())
            hl = max(1.0, min(head_len, short_len * 0.6))
            base = QPointF(tip.x() - u2x * hl, tip.y() - u2y * hl)
            points = [
                QPointF(start.x() + n1x * h, start.y() + n1y * h),
                # Скошенное соединение под 90° (miter) в центре поворотной клетки.
                QPointF(elbow.x() + (n1x + n2x) * h, elbow.y() + (n1y + n2y) * h),
                QPointF(base.x() + n2x * h, base.y() + n2y * h),
                QPointF(base.x() + n2x * head_half, base.y() + n2y * head_half),
                tip,
                QPointF(base.x() - n2x * head_half, base.y() - n2y * head_half),
                QPointF(base.x() - n2x * h, base.y() - n2y * h),
                QPointF(elbow.x() - (n1x + n2x) * h, elbow.y() - (n1y + n2y) * h),
                QPointF(start.x() - n1x * h, start.y() - n1y * h),
            ]
            cap_ux, cap_uy = u1x, u1y
            cap_nx, cap_ny = n1x, n1y
        else:
            ux, uy = dx / length, dy / length
            nx, ny = -uy, ux
            start = QPointF(a.x() + ux * s * start_inset, a.y() + uy * s * start_inset)
            tip = QPointF(b.x() - ux * s * tip_inset, b.y() - uy * s * tip_inset)
            seg = math.hypot(tip.x() - start.x(), tip.y() - start.y())
            if seg < s * 0.15:
                return None
            hl = max(1.0, min(head_len, seg * 0.55))
            base = QPointF(tip.x() - ux * hl, tip.y() - uy * hl)
            points = [
                QPointF(start.x() + nx * h, start.y() + ny * h),
                QPointF(base.x() + nx * h, base.y() + ny * h),
                QPointF(base.x() + nx * head_half, base.y() + ny * head_half),
                tip,
                QPointF(base.x() - nx * head_half, base.y() - ny * head_half),
                QPointF(base.x() - nx * h, base.y() - ny * h),
                QPointF(start.x() - nx * h, start.y() - ny * h),
            ]
            cap_ux, cap_uy = ux, uy
            cap_nx, cap_ny = nx, ny

        # Закруглённый хвост стрелки в составе того же контура.
        steps = 8
        for i in range(1, steps):
            t = math.pi * i / steps
            c = math.cos(t)
            sn = math.sin(t)
            points.append(
                QPointF(
                    start.x() - cap_nx * h * c - cap_ux * h * sn,
                    start.y() - cap_ny * h * c - cap_uy * h * sn,
                )
            )

        path = QPainterPath()
        path.addPolygon(QPolygonF(points))
        path.closeSubpath()
        return path

    def _draw_arrow(self, painter: QPainter, frm: int, to: int, kind: str, s: float) -> None:
        best = kind == "best"
        color = QColor(ARROW_BEST if best else ARROW_SECOND)
        color.setAlpha(220 if best else 155)
        shaft_half = s * (0.078 if best else 0.062)
        head_half = s * (0.235 if best else 0.195)
        head_len = s * (0.36 if best else 0.32)
        path = self._build_arrow_path(frm, to, s, shaft_half, head_half, head_len, start_inset=0.26, tip_inset=0.15)
        if path is None:
            return

        painter.save()
        # Тёмная подложка-контур для контраста на светлых клетках.
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(
            QPen(
                QColor(6, 14, 12, 90),
                s * 0.042,
                Qt.PenStyle.SolidLine,
                Qt.PenCapStyle.RoundCap,
                Qt.PenJoinStyle.RoundJoin,
            )
        )
        painter.drawPath(path)
        # Основной цвет — одним слоем, без повторного наложения полупрозрачности.
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(color)
        painter.drawPath(path)
        painter.restore()

    def _draw_user_arrow(self, painter: QPainter, frm: int, to: int, s: float, preview: bool = False) -> None:
        """Оранжевая стрелка пользователя; ход коня — чёткая Г-образная стрелка."""
        alpha = 120 if preview else 191  # ~75% непрозрачности для готовой стрелки
        color = QColor(USER_ARROW_RGB[0], USER_ARROW_RGB[1], USER_ARROW_RGB[2], alpha)
        under = QColor(10, 8, 4, 55 if preview else 92)
        shaft_half = s * 0.0725
        head_half = s * 0.235
        head_len = s * 0.33
        path = self._build_arrow_path(frm, to, s, shaft_half, head_half, head_len)
        if path is None:
            return

        painter.save()
        # Подложка только по внешнему контуру.
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(
            QPen(
                under,
                s * 0.045,
                Qt.PenStyle.SolidLine,
                Qt.PenCapStyle.RoundCap,
                Qt.PenJoinStyle.RoundJoin,
            )
        )
        painter.drawPath(path)
        # Основной цвет — одним слоем, без двойного наложения на стыке ствола и наконечника.
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(color)
        painter.drawPath(path)
        painter.restore()

    def _draw_overlay(self, painter: QPainter, side: float) -> None:
        ox, oy = self._board_origin()
        painter.save()
        painter.translate(ox, oy)
        painter.fillRect(QRectF(0, 0, side, side), QColor(8, 12, 18, 196))
        cx = side / 2.0
        cy = side / 2.0

        # Иконка-документ PGN.
        icon = QRectF(cx - 37, cy - 136, 74, 74)
        icon_path = QPainterPath()
        icon_path.addRoundedRect(icon, 20, 20)
        painter.setPen(QPen(QColor(61, 220, 151, 190), 2.0))
        painter.setBrush(QColor(61, 220, 151, 26))
        painter.drawPath(icon_path)
        font = QFont("Segoe UI")
        font.setPixelSize(19)
        font.setWeight(QFont.Weight.Black)
        painter.setFont(font)
        painter.setPen(QColor(ACCENT))
        painter.drawText(icon, Qt.AlignmentFlag.AlignCenter, "PGN")

        # Заголовок.
        title_font = QFont("Segoe UI")
        title_font.setPixelSize(max(17, min(23, int(side * 0.040))))
        title_font.setWeight(QFont.Weight.Bold)
        painter.setFont(title_font)
        painter.setPen(QColor(TEXT))
        painter.drawText(QRectF(24, cy - 42, side - 48, 34), Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignVCenter, self._overlay_title)

        # Подзаголовок.
        if self._overlay_subtitle:
            sub_font = QFont("Segoe UI")
            sub_font.setPixelSize(max(11, min(14, int(side * 0.024))))
            painter.setFont(sub_font)
            painter.setPen(QColor(MUTED))
            painter.drawText(
                QRectF(side * 0.13, cy + 2, side * 0.74, 70),
                Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignTop | Qt.TextFlag.TextWordWrap,
                self._overlay_subtitle,
            )
        painter.restore()


# ===========================================================================
# Баннер результата партии
# ===========================================================================
class ResultBanner(QFrame):
    newGameRequested = pyqtSignal()
    reviewRequested = pyqtSignal()
    settingsRequested = pyqtSignal()

    KIND_COLORS = {
        "win": ACCENT,
        "lose": RED,
        "draw": AMBER,
        "info": BLUE,
        "error": RED,
    }

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("ResultBanner")
        self.setVisible(False)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(22, 18, 22, 18)
        layout.setSpacing(8)

        self.icon_label = QLabel("")
        self.icon_label.setFixedSize(44, 44)
        self.icon_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.icon_label.setStyleSheet("background: transparent;")
        self.icon_label.setVisible(False)
        self.title_label = QLabel("")
        self.title_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.subtitle_label = QLabel("")
        self.subtitle_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.subtitle_label.setWordWrap(True)
        self.subtitle_label.setStyleSheet(f"color: {MUTED}; font-size: 12px; background: transparent;")

        title_row = QHBoxLayout()
        title_row.setSpacing(8)
        title_row.addStretch(1)
        title_row.addWidget(self.icon_label, 0, Qt.AlignmentFlag.AlignVCenter)
        title_row.addWidget(self.title_label, 0, Qt.AlignmentFlag.AlignVCenter)
        title_row.addStretch(1)
        layout.addLayout(title_row)
        layout.addWidget(self.subtitle_label)

        buttons = QHBoxLayout()
        buttons.setSpacing(8)
        buttons.setContentsMargins(0, 4, 0, 0)
        self.settings_btn = QPushButton("Настройки")
        self.settings_btn.setObjectName("Secondary")
        self.settings_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.review_btn = QPushButton("Разобрать партию")
        self.review_btn.setObjectName("Secondary")
        self.review_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.new_btn = QPushButton("Новая партия")
        self.new_btn.setObjectName("Primary")
        self.new_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        buttons.addWidget(self.settings_btn)
        buttons.addWidget(self.review_btn)
        buttons.addWidget(self.new_btn)
        layout.addLayout(buttons)

        self.settings_btn.clicked.connect(self.settingsRequested.emit)
        self.review_btn.clicked.connect(self.reviewRequested.emit)
        self.new_btn.clicked.connect(self.newGameRequested.emit)

        shadow = QGraphicsDropShadowEffect(self)
        shadow.setBlurRadius(42)
        shadow.setOffset(0, 12)
        shadow.setColor(QColor(0, 0, 0, 170))
        self.setGraphicsEffect(shadow)

    def show_result(
        self,
        title: str,
        subtitle: str,
        kind: str = "info",
        primary_text: str = "Новая партия",
        secondary_text: str = "Разобрать партию",
        show_primary: bool = True,
        show_secondary: bool = True,
        secondary_enabled: bool = True,
        show_settings: bool = False,
        icon_key: str | None = None,
    ) -> None:
        color = self.KIND_COLORS.get(kind, BLUE)
        icon_pixmap = badge_pixmap(icon_key, 40, self.devicePixelRatioF() or 1.0) if icon_key else None
        if icon_pixmap is not None:
            self.icon_label.setPixmap(icon_pixmap)
            self.icon_label.setVisible(True)
        else:
            self.icon_label.clear()
            self.icon_label.setVisible(False)
        self.title_label.setText(title)
        self.title_label.setStyleSheet(f"color: {color}; font-size: 20px; font-weight: 800; background: transparent;")
        self.subtitle_label.setText(subtitle)
        self.new_btn.setText(primary_text)
        self.new_btn.setVisible(show_primary)
        self.review_btn.setText(secondary_text)
        self.review_btn.setVisible(show_secondary)
        self.review_btn.setEnabled(secondary_enabled)
        self.settings_btn.setVisible(show_settings)
        self.adjustSize()
        self.setVisible(True)
        self.raise_()


# ===========================================================================
# Область доски: шкала + доска + баннер
# ===========================================================================
class BoardArea(QWidget):
    newGameRequested = pyqtSignal()
    reviewRequested = pyqtSignal()
    settingsRequested = pyqtSignal()

    EVAL_W = 46
    GAP = 12

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._eval_visible = True
        self.eval_bar = EvalBar(self)
        self.board = BoardWidget(self)
        self.banner = ResultBanner(self)
        self.setMinimumSize(360, 360)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Expanding)
        self.banner.newGameRequested.connect(self.newGameRequested.emit)
        self.banner.reviewRequested.connect(self.reviewRequested.emit)
        self.banner.settingsRequested.connect(self.settingsRequested.emit)

    def set_eval_visible(self, visible: bool) -> None:
        """Показывает или скрывает шкалу оценки (доска занимает освободившееся место)."""
        visible = bool(visible)
        if visible == self._eval_visible:
            return
        self._eval_visible = visible
        self.eval_bar.setVisible(visible)
        self._relayout()

    def resizeEvent(self, event: QResizeEvent) -> None:  # noqa: N802
        super().resizeEvent(event)
        self._relayout()

    def _relayout(self) -> None:
        w = max(1, self.width())
        h = max(1, self.height())
        left = (self.EVAL_W + self.GAP) if self._eval_visible else 0
        avail_w = w - left
        # Размер доски строго кратен 8 — клетка всегда целое число пикселей.
        size = (max(200, min(avail_w, h)) // 8) * 8
        total_w = left + size
        x0 = max(0, (w - total_w) // 2)
        y0 = max(0, (h - size) // 2)
        if self._eval_visible:
            self.eval_bar.setVisible(True)
            self.eval_bar.setGeometry(x0, y0, self.EVAL_W, size)
        self.board.setGeometry(x0 + left, y0, size, size)

        if self.banner.isVisible():
            bw = max(260, min(size - 44, 470))
            self.banner.setFixedWidth(bw)
            self.banner.adjustSize()
            bh = self.banner.sizeHint().height()
            bx = self.board.x() + (size - bw) // 2
            by = self.board.y() + size - bh - 26
            by = max(self.board.y() + 14, by)
            self.banner.move(bx, by)
            self.banner.raise_()

    def show_result(self, *args, **kwargs) -> None:
        self.banner.show_result(*args, **kwargs)
        self._relayout()

    def hide_result(self) -> None:
        if self.banner.isVisible():
            self.banner.setVisible(False)

    def sizeHint(self) -> QSize:
        return QSize(680, 680)
