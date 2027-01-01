"""Диалоги: загрузка PGN, настройки и выбор фигуры при превращении пешки."""
from __future__ import annotations

import os
from dataclasses import replace
from pathlib import Path

import chess
from PyQt6.QtCore import QRectF, QSize, Qt, pyqtSignal
from PyQt6.QtGui import QColor, QCursor, QIcon, QKeySequence, QLinearGradient, QPainter, QPainterPath, QPen, QShortcut
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
    QDialog,
    QFileDialog,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPlainTextEdit,
    QPushButton,
    QScrollArea,
    QSizePolicy,
    QSlider,
    QVBoxLayout,
    QWidget,
)

from .board import board_texture_source, paint_wood_grain
from .config import ENGINE_DIR, MAX_DEPTH, MIN_DEPTH, AppSettings
from .pgn import PgnError, ParsedGame, parse_pgn_text
from .pieces import piece_pixmap
from .theme import (
    ACCENT,
    BOARD_THEMES,
    PIECE_STYLES,
    BoardTheme,
    MUTED,
    PieceStyle,
    RED,
    get_board_theme,
    normalize_piece_style,
)
from .widgets import repolish

SAMPLE_PGN = """[Event "Париж (Опера)"]
[Site "Париж, Франция"]
[Date "1858.??.??"]
[White "Пол Морфи"]
[Black "Герцог Карл и граф Изуар"]
[Result "1-0"]
[ECO "C41"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5
6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6
15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0
"""


# ===========================================================================
# Загрузка PGN
# ===========================================================================
class PgnDialog(QDialog):
    def __init__(self, parent: QWidget | None = None, initial_text: str = "") -> None:
        super().__init__(parent)
        self.parsed: ParsedGame | None = None
        self.setWindowTitle("Загрузка партии из PGN")
        self.setModal(True)
        self.resize(700, 580)
        self.setMinimumSize(600, 500)

        root = QVBoxLayout(self)
        root.setContentsMargins(26, 24, 26, 22)
        root.setSpacing(10)

        title = QLabel("Загрузить партию из PGN")
        title.setObjectName("DialogTitle")
        subtitle = QLabel(
            "Вставьте запись с Chess.com, Lichess или любого другого сайта — "
            "Stockfish оценит каждый ход и объяснит ошибки."
        )
        subtitle.setObjectName("DialogSubtitle")
        subtitle.setWordWrap(True)
        root.addWidget(title)
        root.addWidget(subtitle)

        self.editor = QPlainTextEdit()
        self.editor.setPlaceholderText(
            '[Event "Live Chess"]\n[White "PlayerOne"]\n[Black "PlayerTwo"]\n[Result "1-0"]\n\n'
            "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ... 1-0"
        )
        self.editor.setPlainText(initial_text)
        self.editor.setTabChangesFocus(True)
        root.addWidget(self.editor, 1)

        self.error_label = QLabel("")
        self.error_label.setObjectName("ErrorLabel")
        self.error_label.setWordWrap(True)
        self.error_label.setVisible(False)
        root.addWidget(self.error_label)

        bottom = QHBoxLayout()
        bottom.setSpacing(8)
        self.paste_btn = QPushButton("Вставить из буфера")
        self.paste_btn.setObjectName("Secondary")
        self.paste_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.paste_btn.setToolTip("Вставить текст из буфера обмена (Ctrl+V)")
        self.paste_btn.clicked.connect(self._paste_from_clipboard)

        self.sample_btn = QPushButton("Пример партии")
        self.sample_btn.setObjectName("Ghost")
        self.sample_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.sample_btn.setToolTip("Подставить «Оперную партию» Морфи (1858)")
        self.sample_btn.clicked.connect(self._insert_sample)

        self.cancel_btn = QPushButton("Отмена")
        self.cancel_btn.setObjectName("Secondary")
        self.cancel_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.cancel_btn.clicked.connect(self.reject)

        self.load_btn = QPushButton("Загрузить и разобрать")
        self.load_btn.setObjectName("Primary")
        self.load_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.load_btn.setDefault(True)
        self.load_btn.clicked.connect(self._try_load)

        bottom.addWidget(self.paste_btn)
        bottom.addWidget(self.sample_btn)
        bottom.addStretch(1)
        bottom.addWidget(self.cancel_btn)
        bottom.addWidget(self.load_btn)
        root.addLayout(bottom)

        shortcut = QShortcut(QKeySequence("Ctrl+Return"), self)
        shortcut.activated.connect(self._try_load)
        shortcut_enter = QShortcut(QKeySequence("Ctrl+Enter"), self)
        shortcut_enter.activated.connect(self._try_load)
        self.editor.setFocus()

    def _show_error(self, text: str) -> None:
        self.error_label.setText(text)
        self.error_label.setVisible(True)

    def _hide_error(self) -> None:
        self.error_label.setVisible(False)
        self.error_label.setText("")

    def _paste_from_clipboard(self) -> None:
        text = QApplication.clipboard().text() or ""
        if not text.strip():
            self._show_error("Буфер обмена пуст — скопируйте PGN с сайта и попробуйте снова.")
            return
        self.editor.setPlainText(text.strip())
        self._hide_error()

    def _insert_sample(self) -> None:
        self.editor.setPlainText(SAMPLE_PGN)
        self._hide_error()

    def _try_load(self) -> None:
        try:
            parsed = parse_pgn_text(self.editor.toPlainText())
        except PgnError as exc:
            self._show_error(str(exc))
            self.editor.setFocus()
            return
        self.parsed = parsed
        self.accept()


# ===========================================================================
# Настройки
# ===========================================================================
class _ThemePreview(QWidget):
    """Мини-превью темы доски (шахматная расстановка 4×2)."""

    def __init__(self, theme: BoardTheme, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._theme = theme
        self.setFixedHeight(52)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)

    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        cell = 24.0
        board_w = cell * 4
        board_h = cell * 2
        ox = (self.width() - board_w) / 2.0
        oy = (self.height() - board_h) / 2.0
        board_rect = QRectF(ox, oy, board_w, board_h)
        clip = QPainterPath()
        clip.addRoundedRect(board_rect, 6, 6)
        painter.save()
        painter.setClipPath(clip)
        theme = self._theme
        texture = board_texture_source(theme.image) if theme.image else None
        if texture is not None:
            # Фрагмент 4×2 клетки из центра текстуры доски 8×8.
            cell_px = texture.width() / 8.0
            source = QRectF(cell_px * 2.0, cell_px * 3.0, cell_px * 4.0, cell_px * 2.0)
            painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
            painter.drawPixmap(board_rect, texture, source)
        else:
            for row in range(2):
                for col in range(4):
                    light = (row + col) % 2 == 0
                    rect = QRectF(ox + col * cell, oy + row * cell, cell, cell)
                    painter.fillRect(rect, QColor(theme.light if light else theme.dark))
                    if theme.wood:
                        if light:
                            sheen = QLinearGradient(rect.topLeft(), rect.bottomRight())
                            sheen.setColorAt(0.0, QColor(255, 246, 230, 34))
                            sheen.setColorAt(1.0, QColor(120, 78, 36, 20))
                            painter.fillRect(rect, sheen)
                        paint_wood_grain(painter, rect, light, seed=100 + row * 4 + col)
        painter.restore()
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(QPen(QColor(255, 255, 255, 38), 1.0))
        painter.drawRoundedRect(board_rect.adjusted(0.5, 0.5, -0.5, -0.5), 6, 6)
        painter.end()


class _ThemeOption(QFrame):
    clicked = pyqtSignal(str)

    def __init__(self, theme: BoardTheme, selected: bool = False, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.theme = theme
        self.setObjectName("ThemeOption")
        self.setProperty("selected", "true" if selected else "false")
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setFixedHeight(104)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
        self.setToolTip(f"Тема доски «{theme.title}»")
        lay = QVBoxLayout(self)
        lay.setContentsMargins(7, 7, 7, 6)
        lay.setSpacing(3)
        self.preview = _ThemePreview(theme)
        lay.addWidget(self.preview, 1)
        self.title_label = QLabel(theme.title)
        self.title_label.setObjectName("ThemeOptionTitle")
        self.title_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.title_label.setWordWrap(True)
        self.title_label.setFixedHeight(28)
        self.title_label.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        lay.addWidget(self.title_label)
        self._apply_title_color(selected)

    def _apply_title_color(self, selected: bool) -> None:
        color = ACCENT if selected else "#D7E2EE"
        self.title_label.setStyleSheet(f"color: {color}; font-size: 11px; font-weight: 700; background: transparent;")

    def set_selected(self, selected: bool) -> None:
        value = "true" if selected else "false"
        if self.property("selected") != value:
            self.setProperty("selected", value)
            repolish(self)
        self._apply_title_color(selected)

    def mouseReleaseEvent(self, event) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.LeftButton and self.rect().contains(event.position().toPoint()):
            self.clicked.emit(self.theme.id)
            event.accept()
            return
        super().mouseReleaseEvent(event)


class _PiecePreview(QWidget):
    """Мини-превью стиля фигур (расстановка 4×2)."""

    TOP_ROW = ("r", "n", "b", "q")
    BOTTOM_ROW = ("P", "N", "B", "K")

    def __init__(self, style: PieceStyle, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._style = style
        self.setFixedHeight(52)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)

    def paintEvent(self, event) -> None:  # noqa: N802
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
        cell = 24.0
        board_w = cell * 4
        board_h = cell * 2
        ox = (self.width() - board_w) / 2.0
        oy = (self.height() - board_h) / 2.0
        board_rect = QRectF(ox, oy, board_w, board_h)
        clip = QPainterPath()
        clip.addRoundedRect(board_rect, 6, 6)
        painter.save()
        painter.setClipPath(clip)
        for row in range(2):
            for col in range(4):
                light = (row + col) % 2 == 0
                rect = QRectF(ox + col * cell, oy + row * cell, cell, cell)
                painter.fillRect(rect, QColor("#EBECD0" if light else "#739552"))
        painter.restore()
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.setPen(QPen(QColor(255, 255, 255, 38), 1.0))
        painter.drawRoundedRect(board_rect.adjusted(0.5, 0.5, -0.5, -0.5), 6, 6)
        dpr = self.devicePixelRatioF() or 1.0
        size = cell * 0.86
        px = max(8, int(round(size)))
        for row, row_symbols in enumerate((self.TOP_ROW, self.BOTTOM_ROW)):
            for col, symbol in enumerate(row_symbols):
                pixmap = piece_pixmap(symbol, px, dpr, self._style.id)
                cx = ox + col * cell + cell / 2.0
                cy = oy + row * cell + cell / 2.0
                target = QRectF(cx - size / 2.0, cy - size / 2.0, size, size)
                painter.drawPixmap(target, pixmap, QRectF(pixmap.rect()))
        painter.end()


class _PieceOption(QFrame):
    clicked = pyqtSignal(str)

    def __init__(self, style: PieceStyle, selected: bool = False, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.style = style
        self.setObjectName("PieceOption")
        self.setProperty("selected", "true" if selected else "false")
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setFixedHeight(104)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
        self.setToolTip(f"Стиль фигур «{style.title}»")
        lay = QVBoxLayout(self)
        lay.setContentsMargins(7, 7, 7, 6)
        lay.setSpacing(3)
        self.preview = _PiecePreview(style)
        lay.addWidget(self.preview, 1)
        self.title_label = QLabel(style.title)
        self.title_label.setObjectName("PieceOptionTitle")
        self.title_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.title_label.setWordWrap(True)
        self.title_label.setFixedHeight(28)
        self.title_label.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        lay.addWidget(self.title_label)
        self._apply_title_color(selected)

    def _apply_title_color(self, selected: bool) -> None:
        color = ACCENT if selected else "#D7E2EE"
        self.title_label.setStyleSheet(f"color: {color}; font-size: 11px; font-weight: 700; background: transparent;")

    def set_selected(self, selected: bool) -> None:
        value = "true" if selected else "false"
        if self.property("selected") != value:
            self.setProperty("selected", value)
            repolish(self)
        self._apply_title_color(selected)

    def mouseReleaseEvent(self, event) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.LeftButton and self.rect().contains(event.position().toPoint()):
            self.clicked.emit(self.style.id)
            event.accept()
            return
        super().mouseReleaseEvent(event)


class SettingsDialog(QDialog):
    themePreviewRequested = pyqtSignal(str)
    piecePreviewRequested = pyqtSignal(str)

    def __init__(self, settings: AppSettings, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._original = replace(settings)
        self._result = replace(settings)
        self._theme_id = get_board_theme(settings.board_theme).id
        self._piece_style = normalize_piece_style(settings.piece_style)
        self.theme_options: dict[str, _ThemeOption] = {}
        self.piece_options: dict[str, _PieceOption] = {}
        self.setWindowTitle("Настройки")
        self.setModal(True)
        self.setFixedWidth(590)

        cpu_max = max(1, min(32, os.cpu_count() or 2))
        outer = QVBoxLayout(self)
        outer.setContentsMargins(26, 24, 26, 22)
        outer.setSpacing(12)

        # Содержимое прокручивается, чтобы диалог помещался на невысоких экранах.
        self.scroll = QScrollArea(self)
        self.scroll.setObjectName("SettingsScroll")
        self.scroll.setWidgetResizable(True)
        self.scroll.setFrameShape(QFrame.Shape.NoFrame)
        self.scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.scroll.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        content = QWidget()
        content.setObjectName("SettingsContent")
        self._content = content
        self.scroll.setWidget(content)
        outer.addWidget(self.scroll, 1)
        root = QVBoxLayout(content)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(12)

        title = QLabel("Настройки")
        title.setObjectName("DialogTitle")
        subtitle = QLabel("Движок Stockfish, глубина анализа, тема доски, стиль фигур, звук и подсказки на доске.")
        subtitle.setObjectName("DialogSubtitle")
        subtitle.setWordWrap(True)
        root.addWidget(title)
        root.addWidget(subtitle)

        # --- Движок -----------------------------------------------------------
        root.addWidget(self._section_title("ДВИЖОК STOCKFISH"))
        path_label = QLabel("Путь к исполняемому файлу")
        path_label.setObjectName("SectionLabel")
        root.addWidget(path_label)

        path_row = QHBoxLayout()
        path_row.setSpacing(8)
        self.path_edit = QLineEdit(settings.engine_path)
        self.path_edit.setPlaceholderText("engine/stockfish.exe")
        self.path_edit.setClearButtonEnabled(True)
        self.browse_btn = QPushButton("Обзор…")
        self.browse_btn.setObjectName("Secondary")
        self.browse_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.browse_btn.clicked.connect(self._browse)
        path_row.addWidget(self.path_edit, 1)
        path_row.addWidget(self.browse_btn)
        root.addLayout(path_row)

        engine_hint = QLabel("Подключение идёт по протоколу UCI. После смены пути или ресурсов движок перезапустится.")
        engine_hint.setObjectName("Hint")
        engine_hint.setWordWrap(True)
        root.addWidget(engine_hint)

        self.threads_value = QLabel()
        self.threads_slider = QSlider(Qt.Orientation.Horizontal)
        self.threads_slider.setRange(1, cpu_max)
        self.threads_slider.setSingleStep(1)
        self.threads_slider.setPageStep(1)
        self.threads_slider.setValue(max(1, min(cpu_max, int(settings.threads))))
        self.threads_slider.valueChanged.connect(lambda v: self.threads_value.setText(str(v)))
        self.threads_value.setText(str(self.threads_slider.value()))
        root.addLayout(self._slider_block("Потоки анализа", self.threads_value, self.threads_slider, f"1", str(cpu_max)))

        self.hash_value = QLabel()
        self.hash_slider = QSlider(Qt.Orientation.Horizontal)
        self.hash_slider.setRange(16, 2048)
        self.hash_slider.setSingleStep(16)
        self.hash_slider.setPageStep(128)
        self.hash_slider.setValue(int(max(16, min(2048, settings.hash_mb))))
        self.hash_slider.valueChanged.connect(lambda v: self.hash_value.setText(f"{v} МБ"))
        self.hash_value.setText(f"{self.hash_slider.value()} МБ")
        root.addLayout(self._slider_block("Хеш-таблица", self.hash_value, self.hash_slider, "16 МБ", "2048 МБ"))

        # --- Анализ -----------------------------------------------------------
        root.addWidget(self._section_title("АНАЛИЗ И ИНТЕРФЕЙС"))
        self.depth_value = QLabel()
        self.depth_slider = QSlider(Qt.Orientation.Horizontal)
        self.depth_slider.setRange(MIN_DEPTH, MAX_DEPTH)
        self.depth_slider.setSingleStep(1)
        self.depth_slider.setPageStep(2)
        self.depth_slider.setValue(int(max(MIN_DEPTH, min(MAX_DEPTH, settings.depth))))
        self.depth_slider.valueChanged.connect(lambda v: self.depth_value.setText(f"глубина {v}"))
        self.depth_value.setText(f"глубина {self.depth_slider.value()}")
        root.addLayout(self._slider_block("Глубина анализа", self.depth_value, self.depth_slider, str(MIN_DEPTH), str(MAX_DEPTH)))

        depth_hint = QLabel(
            "14 — хороший баланс скорости и точности. Глубина 18+ даёт более тонкую оценку, "
            "но разбор партии занимает больше времени."
        )
        depth_hint.setObjectName("Hint")
        depth_hint.setWordWrap(True)
        root.addWidget(depth_hint)

        # --- Доска ------------------------------------------------------------
        root.addWidget(self._section_title("ДОСКА"))
        theme_grid = QGridLayout()
        theme_grid.setSpacing(8)
        for index, theme in enumerate(BOARD_THEMES):
            option = _ThemeOption(theme, selected=theme.id == self._theme_id)
            option.clicked.connect(self._select_theme)
            theme_grid.addWidget(option, index // 3, index % 3)
            self.theme_options[theme.id] = option
        for column in range(3):
            theme_grid.setColumnStretch(column, 1)
        root.addLayout(theme_grid)
        theme_hint = QLabel("Тема применяется сразу при выборе и сохраняется для следующих запусков.")
        theme_hint.setObjectName("Hint")
        theme_hint.setWordWrap(True)
        root.addWidget(theme_hint)

        piece_label = QLabel("Стиль фигур")
        piece_label.setObjectName("SectionLabel")
        root.addWidget(piece_label)
        piece_grid = QGridLayout()
        piece_grid.setSpacing(8)
        for index, style in enumerate(PIECE_STYLES):
            option = _PieceOption(style, selected=style.id == self._piece_style)
            option.clicked.connect(self._select_piece_style)
            piece_grid.addWidget(option, index // 3, index % 3)
            self.piece_options[style.id] = option
        for column in range(3):
            piece_grid.setColumnStretch(column, 1)
        root.addLayout(piece_grid)
        piece_hint = QLabel("Скин фигур применяется сразу при выборе и сохраняется для следующих запусков.")
        piece_hint.setObjectName("Hint")
        piece_hint.setWordWrap(True)
        root.addWidget(piece_hint)

        self.arrows_check = QCheckBox("Показывать стрелки лучших ходов на доске")
        self.arrows_check.setChecked(bool(settings.arrows))
        self.sound_check = QCheckBox("Звуки ходов и взятий")
        self.sound_check.setChecked(bool(settings.sound))
        root.addWidget(self.arrows_check)
        root.addWidget(self.sound_check)

        self.error_label = QLabel("")
        self.error_label.setObjectName("ErrorLabel")
        self.error_label.setWordWrap(True)
        self.error_label.setVisible(False)
        outer.addWidget(self.error_label)

        bottom = QHBoxLayout()
        bottom.addStretch(1)
        cancel_btn = QPushButton("Отмена")
        cancel_btn.setObjectName("Secondary")
        cancel_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        cancel_btn.clicked.connect(self.reject)
        save_btn = QPushButton("Сохранить")
        save_btn.setObjectName("Primary")
        save_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        save_btn.setDefault(True)
        save_btn.clicked.connect(self._try_accept)
        bottom.addWidget(cancel_btn)
        bottom.addWidget(save_btn)
        outer.addLayout(bottom)
        self._apply_screen_height_limit()

    def _apply_screen_height_limit(self) -> None:
        screen = self.screen() or QApplication.primaryScreen()
        if screen is None:
            return
        available = screen.availableGeometry().height()
        # Оставляем запас на заголовок окна и панель задач.
        self.setMaximumHeight(max(380, int(available) - 72))

    def showEvent(self, event) -> None:  # noqa: N802
        self._apply_screen_height_limit()
        super().showEvent(event)
        self._fit_height_to_content()

    def _fit_height_to_content(self) -> None:
        """Подбирает высоту под содержимое, но не выше доступной области экрана."""
        if self.layout() is not None:
            self.layout().activate()
        content_height = self._content.sizeHint().height()
        chrome = max(0, self.height() - self.scroll.height())
        target = content_height + chrome
        target = max(380, min(target, self.maximumHeight()))
        if abs(self.height() - target) > 1:
            self.resize(self.width(), target)

    @staticmethod
    def _section_title(text: str) -> QLabel:
        label = QLabel(text)
        label.setStyleSheet(f"color: {MUTED}; font-size: 11px; font-weight: 700; background: transparent;")
        return label

    @staticmethod
    def _slider_block(title: str, value_label: QLabel, slider: QSlider, left: str, right: str) -> QVBoxLayout:
        box = QVBoxLayout()
        box.setSpacing(4)
        top = QHBoxLayout()
        caption = QLabel(title)
        caption.setObjectName("SectionLabel")
        value_label.setStyleSheet(f"color: {ACCENT}; font-size: 13px; font-weight: 700; background: transparent;")
        top.addWidget(caption)
        top.addStretch(1)
        top.addWidget(value_label)
        box.addLayout(top)
        box.addWidget(slider)
        ends = QHBoxLayout()
        left_label = QLabel(left)
        right_label = QLabel(right)
        for lbl in (left_label, right_label):
            lbl.setObjectName("Hint")
        ends.addWidget(left_label)
        ends.addStretch(1)
        ends.addWidget(right_label)
        box.addLayout(ends)
        return box

    def _select_theme(self, theme_id: str) -> None:
        theme_id = get_board_theme(theme_id).id
        if theme_id == self._theme_id:
            return
        self._theme_id = theme_id
        for key, option in self.theme_options.items():
            option.set_selected(key == theme_id)
        self.themePreviewRequested.emit(theme_id)

    def select_theme(self, theme_id: str) -> None:
        """Программный выбор темы (как клик по карточке)."""
        self._select_theme(theme_id)

    def _select_piece_style(self, style_id: str) -> None:
        style_id = normalize_piece_style(style_id)
        if style_id == self._piece_style:
            return
        self._piece_style = style_id
        for key, option in self.piece_options.items():
            option.set_selected(key == style_id)
        self.piecePreviewRequested.emit(style_id)

    def select_piece_style(self, style_id: str) -> None:
        """Программный выбор стиля фигур (как клик по карточке)."""
        self._select_piece_style(style_id)

    def _browse(self) -> None:
        current = self.path_edit.text().strip()
        if current:
            start_dir = str(Path(current).expanduser().parent)
        else:
            start_dir = str(ENGINE_DIR if ENGINE_DIR.exists() else Path.home())
        if os.name == "nt":
            file_filter = "Исполняемые файлы (*.exe);;Все файлы (*)"
        else:
            file_filter = "Все файлы (*)"
        chosen, _ = QFileDialog.getOpenFileName(self, "Выберите бинарник Stockfish", start_dir, file_filter)
        if chosen:
            self.path_edit.setText(chosen)
            self.error_label.setVisible(False)

    def _try_accept(self) -> None:
        path_text = self.path_edit.text().strip().strip('"')
        if not path_text:
            self.error_label.setText("Укажите путь к Stockfish — без движка анализ и игра недоступны.")
            self.error_label.setVisible(True)
            return
        path = Path(path_text).expanduser()
        if not path.is_file():
            self.error_label.setText(f"Файл не найден: {path_text}")
            self.error_label.setVisible(True)
            return
        self._result = replace(
            self._original,
            engine_path=str(path.resolve()),
            threads=int(self.threads_slider.value()),
            hash_mb=int(self.hash_slider.value()),
            depth=int(self.depth_slider.value()),
            arrows=bool(self.arrows_check.isChecked()),
            sound=bool(self.sound_check.isChecked()),
            board_theme=self._theme_id,
            piece_style=self._piece_style,
        )
        self.accept()

    def result_settings(self) -> AppSettings:
        return replace(self._result)


# ===========================================================================
# Превращение пешки
# ===========================================================================
class PromotionDialog(QDialog):
    PIECES = (
        (chess.QUEEN, "Ферзь"),
        (chess.ROOK, "Ладья"),
        (chess.BISHOP, "Слон"),
        (chess.KNIGHT, "Конь"),
    )

    def __init__(self, parent: QWidget | None, color: bool, piece_style: str = "classic") -> None:
        super().__init__(parent, Qt.WindowType.Popup | Qt.WindowType.FramelessWindowHint)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self._choice: int | None = None
        self._color = color
        self._piece_style = normalize_piece_style(piece_style)
        outer = QVBoxLayout(self)
        outer.setContentsMargins(0, 0, 0, 0)
        frame = QFrame()
        frame.setObjectName("PromoPopup")
        outer.addWidget(frame)

        lay = QVBoxLayout(frame)
        lay.setContentsMargins(14, 12, 14, 14)
        lay.setSpacing(10)
        title = QLabel("Превращение пешки")
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        title.setStyleSheet(f"color: {MUTED}; font-size: 11px; font-weight: 600; background: transparent;")
        lay.addWidget(title)

        row = QHBoxLayout()
        row.setSpacing(8)
        dpr = self.devicePixelRatioF() or 1.0
        for piece_type, name in self.PIECES:
            symbol = chess.Piece(piece_type, color).symbol()
            pixmap = piece_pixmap(symbol, 56, dpr, self._piece_style)
            button = QPushButton()
            button.setObjectName("PromoButton")
            button.setFixedSize(70, 70)
            button.setIcon(QIcon(pixmap))
            button.setIconSize(QSize(56, 56))
            button.setCursor(Qt.CursorShape.PointingHandCursor)
            button.setToolTip(name)
            button.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            button.clicked.connect(lambda _checked=False, pt=piece_type: self._choose(pt))
            row.addWidget(button)
        lay.addLayout(row)
        self.adjustSize()

    def _choose(self, piece_type: int) -> None:
        self._choice = piece_type
        self.accept()

    def keyPressEvent(self, event) -> None:  # noqa: N802
        key_map = {
            Qt.Key.Key_Q: chess.QUEEN,
            Qt.Key.Key_R: chess.ROOK,
            Qt.Key.Key_B: chess.BISHOP,
            Qt.Key.Key_N: chess.KNIGHT,
            Qt.Key.Key_F: chess.QUEEN,
            Qt.Key.Key_D: chess.QUEEN,
            Qt.Key.Key_L: chess.ROOK,
            Qt.Key.Key_C: chess.BISHOP,
            Qt.Key.Key_K: chess.KNIGHT,
        }
        if event.key() == Qt.Key.Key_Escape:
            self.reject()
            return
        if event.key() in key_map:
            self._choose(key_map[event.key()])
            return
        super().keyPressEvent(event)

    def choose(self) -> int | None:
        self.adjustSize()
        pos = QCursor.pos()
        screen = QApplication.screenAt(pos) or QApplication.primaryScreen()
        if screen is not None:
            geo = screen.availableGeometry()
            x = min(max(geo.left() + 8, pos.x() - self.width() // 2), geo.right() - self.width() - 8)
            y = pos.y() + 16
            if y + self.height() > geo.bottom() - 8:
                y = pos.y() - self.height() - 16
            self.move(x, y)
        self.exec()
        return self._choice
