"""Виджеты боковой панели, панелей игроков, списка ходов и уведомлений."""
from __future__ import annotations

from typing import Iterable

from PyQt6.QtCore import QEvent, QPoint, QSize, Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QGuiApplication, QIcon
from PyQt6.QtWidgets import (
    QAbstractItemView,
    QButtonGroup,
    QFrame,
    QHBoxLayout,
    QLabel,
    QListWidget,
    QListWidgetItem,
    QProgressBar,
    QPushButton,
    QSizePolicy,
    QSlider,
    QVBoxLayout,
    QWidget,
)

from .analysis import (
    CATEGORIES,
    CATEGORY_ORDER,
    category_counts,
    classification_description,
    format_eval,
    format_nodes,
    format_result_eval,
    plural_ru,
    termination_text,
)
from .config import FALLBACK_ELO_MAX, FALLBACK_ELO_MIN, elo_level_name
from .models import MoveRecord, format_pv
from .resources import badge_pixmap
from .theme import (
    ACCENT,
    AMBER,
    BLUE,
    BORDER,
    DIM,
    MUTED,
    RED,
    TEXT,
    rgba,
)


# ===========================================================================
# Вспомогательные функции
# ===========================================================================
def repolish(widget: QWidget) -> None:
    try:
        widget.style().unpolish(widget)
        widget.style().polish(widget)
        widget.update()
    except Exception:
        pass


def elide(text: str, limit: int = 40) -> str:
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    return text[: max(1, limit - 1)].rstrip() + "…"


class BadgeIconLabel(QLabel):
    """QLabel для иконки бейджа: показывает PNG из assets/badges/, а text() хранит
    логический символ категории (для тестов, доступности и запасного варианта)."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._badge_text = ""
        self.setAlignment(Qt.AlignmentFlag.AlignCenter)

    def text(self) -> str:  # noqa: D401 - совместимость с QLabel.text()
        return self._badge_text

    def set_badge_empty(self, style: str = "background: transparent;") -> None:
        self.clear()
        self._badge_text = ""
        self.setStyleSheet(style)

    def set_badge_text(self, text: str, color: str, style: str) -> None:
        self.clear()
        self._badge_text = str(text)
        super().setText(str(text))
        self.setStyleSheet(style)

    def set_badge_icon(self, key: str, size: int, fallback_text: str, color: str, fallback_style: str) -> None:
        self.clear()
        self._badge_text = str(fallback_text)
        dpr = self.devicePixelRatioF() or 1.0
        pixmap = badge_pixmap(key, size, dpr)
        if pixmap is not None:
            super().setPixmap(pixmap)
            self.setStyleSheet("background: transparent; border: none;")
        else:
            super().setText(str(fallback_text))
            self.setStyleSheet(fallback_style)


def _transparent_label(text: str = "") -> QLabel:
    label = QLabel(text)
    label.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
    return label


class _ChipTooltip(QLabel):
    """Кастомная безрамочная подсказка без системной прямоугольной тени."""

    def __init__(self) -> None:
        super().__init__(None, Qt.WindowType.ToolTip | Qt.WindowType.FramelessWindowHint)
        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_ShowWithoutActivating, True)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        self.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.setStyleSheet(
            "QLabel {"
            "background-color: #18222F;"
            f"color: {TEXT};"
            f"border: 1px solid {BORDER};"
            "border-radius: 8px;"
            "padding: 6px 10px;"
            "font-size: 12px;"
            "font-weight: 600;"
            "}"
        )
        self.hide()

    def show_for(self, anchor: QWidget, text: str) -> None:
        if not text:
            self.hide()
            return
        self.setText(text)
        self.adjustSize()
        anchor_center = anchor.mapToGlobal(QPoint(anchor.width() // 2, anchor.height() // 2))
        screen = QGuiApplication.screenAt(anchor_center) or QGuiApplication.primaryScreen()
        pos = anchor.mapToGlobal(
            QPoint((anchor.width() - self.width()) // 2, anchor.height() + 6)
        )
        if screen is not None:
            avail = screen.availableGeometry()
            x = min(max(pos.x(), avail.left() + 4), max(avail.left() + 4, avail.right() - self.width() - 3))
            y = pos.y()
            if y + self.height() > avail.bottom() - 4:
                y = anchor.mapToGlobal(QPoint(0, 0)).y() - self.height() - 6
            pos = QPoint(x, y)
        self.move(pos)
        self.show()
        self.raise_()


# ===========================================================================
# Панель игрока
# ===========================================================================
class PlayerBar(QFrame):
    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("PlayerBar")
        self.setFixedHeight(52)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(10, 6, 12, 6)
        layout.setSpacing(10)

        self.avatar = QLabel("♚")
        self.avatar.setFixedSize(36, 36)
        self.avatar.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(self.avatar)

        names = QVBoxLayout()
        names.setSpacing(0)
        names.setContentsMargins(0, 0, 0, 0)
        self.name_label = QLabel("")
        self.name_label.setObjectName("PlayerName")
        self.sub_label = QLabel("")
        self.sub_label.setObjectName("PlayerSub")
        names.addWidget(self.name_label)
        names.addWidget(self.sub_label)
        layout.addLayout(names)
        layout.addStretch(1)

        self.material_label = QLabel("")
        self.material_label.setVisible(False)
        self.material_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(self.material_label)

        self.status_label = QLabel("")
        self.status_label.setVisible(False)
        self.status_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(self.status_label)

    def set_content(
        self,
        color: bool,
        name: str,
        subtitle: str,
        status: str | None = None,
        status_kind: str = "muted",
        material_advantage: int = 0,
    ) -> None:
        # Аватар: светлый или тёмный квадрат с королём.
        if color:
            self.avatar.setStyleSheet(
                "background-color: #E9EEF4; color: #0C121A; border: 1px solid #FFFFFF; "
                "border-radius: 10px; font-family: 'Segoe UI Symbol'; font-size: 20px; font-weight: 700;"
            )
        else:
            self.avatar.setStyleSheet(
                "background-color: #1B2736; color: #E9EEF4; border: 1px solid #3A4D64; "
                "border-radius: 10px; font-family: 'Segoe UI Symbol'; font-size: 20px; font-weight: 700;"
            )
        self.name_label.setText(name)
        self.sub_label.setText(subtitle)

        if material_advantage > 0:
            self.material_label.setText(f"+{material_advantage}")
            self.material_label.setToolTip("Перевес по материалу")
            self.material_label.setStyleSheet(
                f"background-color: {rgba(ACCENT, 24)}; color: {ACCENT}; border: 1px solid {rgba(ACCENT, 70)}; "
                "border-radius: 9px; padding: 3px 8px; font-size: 11px; font-weight: 800;"
            )
            self.material_label.setVisible(True)
        else:
            self.material_label.setVisible(False)

        palette = {
            "accent": (ACCENT, 26, 80),
            "amber": (AMBER, 26, 80),
            "red": (RED, 28, 85),
            "blue": (BLUE, 26, 80),
            "muted": ("#A7B6C8", 20, 50),
        }
        if status:
            fg, bg_a, bd_a = palette.get(status_kind, palette["muted"])
            self.status_label.setText(status)
            self.status_label.setStyleSheet(
                f"background-color: {rgba(fg, bg_a)}; color: {fg}; border: 1px solid {rgba(fg, bd_a)}; "
                "border-radius: 11px; padding: 4px 10px; font-size: 11px; font-weight: 700;"
            )
            self.status_label.setVisible(True)
        else:
            self.status_label.setVisible(False)


# ===========================================================================
# Карточка управления игрой
# ===========================================================================
class PlayControlCard(QFrame):
    newGameRequested = pyqtSignal()
    resignRequested = pyqtSignal()
    undoRequested = pyqtSignal()
    reviewRequested = pyqtSignal()
    eloChanged = pyqtSignal(int)
    sideChanged = pyqtSignal(str)

    SIDE_LABELS = (("white", "Белые"), ("black", "Чёрные"), ("random", "Случайно"))

    def __init__(self, elo: int, human_color: str, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("Card")
        self._side = human_color if human_color in ("white", "black", "random") else "white"
        self._secondary_mode = "resign"

        root = QVBoxLayout(self)
        root.setContentsMargins(16, 13, 16, 14)
        root.setSpacing(7)

        header = QHBoxLayout()
        title = QLabel("Матч со Stockfish")
        title.setObjectName("CardTitle")
        header.addWidget(title)
        header.addStretch(1)
        badge = QLabel("UCI · локально")
        badge.setStyleSheet(
            f"color: {MUTED}; background-color: #0D141E; border: 1px solid #1E2A38; border-radius: 9px; "
            "padding: 2px 8px; font-size: 10px; font-weight: 600;"
        )
        header.addWidget(badge)
        root.addLayout(header)

        # Выбор цвета.
        color_row = QHBoxLayout()
        color_row.setSpacing(8)
        color_label = QLabel("Ваш цвет")
        color_label.setObjectName("SectionLabel")
        color_row.addWidget(color_label)
        color_row.addStretch(1)
        segment = QFrame()
        segment.setObjectName("Segment")
        seg_layout = QHBoxLayout(segment)
        seg_layout.setContentsMargins(3, 3, 3, 3)
        seg_layout.setSpacing(2)
        self._side_group = QButtonGroup(self)
        self._side_group.setExclusive(True)
        self._side_buttons: dict[str, QPushButton] = {}
        for value, text in self.SIDE_LABELS:
            btn = QPushButton(text)
            btn.setProperty("variant", "side")
            btn.setCheckable(True)
            btn.setCursor(Qt.CursorShape.PointingHandCursor)
            btn.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            btn.setMinimumWidth(62)
            btn.clicked.connect(lambda _checked=False, val=value: self._on_side_clicked(val))
            self._side_group.addButton(btn)
            seg_layout.addWidget(btn)
            self._side_buttons[value] = btn
        self._side_buttons[self._side].setChecked(True)
        color_row.addWidget(segment)
        root.addLayout(color_row)

        # Уровень ELO.
        elo_row = QHBoxLayout()
        elo_row.setSpacing(6)
        elo_caption = QLabel("Сила соперника")
        elo_caption.setObjectName("SectionLabel")
        elo_row.addWidget(elo_caption)
        elo_row.addStretch(1)
        self.elo_value = QLabel("1800")
        self.elo_value.setObjectName("BigElo")
        self.elo_meta = QLabel("ELO · Любитель")
        self.elo_meta.setStyleSheet(f"color: {ACCENT}; font-size: 12px; font-weight: 700; background: transparent;")
        self.elo_meta.setAlignment(Qt.AlignmentFlag.AlignBottom)
        elo_row.addWidget(self.elo_value)
        elo_row.addWidget(self.elo_meta, 0, Qt.AlignmentFlag.AlignBottom)
        root.addLayout(elo_row)

        self.slider = QSlider(Qt.Orientation.Horizontal)
        self.slider.setRange(FALLBACK_ELO_MIN, FALLBACK_ELO_MAX)
        self.slider.setSingleStep(10)
        self.slider.setPageStep(50)
        initial_elo = int(round(int(elo) / 10.0)) * 10
        self.slider.setValue(max(FALLBACK_ELO_MIN, min(FALLBACK_ELO_MAX, initial_elo)))
        self.slider.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self.slider.valueChanged.connect(self._on_slider_changed)
        root.addWidget(self.slider)

        ends = QHBoxLayout()
        self.elo_min_label = QLabel(str(FALLBACK_ELO_MIN))
        self.elo_max_label = QLabel(str(FALLBACK_ELO_MAX))
        self.elo_min_label.setObjectName("Hint")
        self.elo_max_label.setObjectName("Hint")
        ends.addWidget(self.elo_min_label)
        ends.addStretch(1)
        hint = QLabel("сила игры Stockfish")
        hint.setObjectName("Hint")
        ends.addWidget(hint)
        ends.addStretch(1)
        ends.addWidget(self.elo_max_label)
        root.addLayout(ends)

        self.new_btn = QPushButton("Новая партия")
        self.new_btn.setObjectName("Primary")
        self.new_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.new_btn.clicked.connect(self.newGameRequested.emit)
        root.addWidget(self.new_btn)

        buttons = QHBoxLayout()
        buttons.setSpacing(8)
        self.undo_btn = QPushButton("↶  Отменить ход")
        self.undo_btn.setObjectName("Secondary")
        self.undo_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.undo_btn.setToolTip("Отменить последний ход (ваш и ответ Stockfish)")
        self.undo_btn.setEnabled(False)
        self.undo_btn.clicked.connect(self.undoRequested.emit)
        self.secondary_btn = QPushButton("Сдаться")
        self.secondary_btn.setObjectName("Danger")
        self.secondary_btn.setMinimumWidth(112)
        self.secondary_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.secondary_btn.clicked.connect(self._on_secondary_clicked)
        buttons.addWidget(self.undo_btn, 1)
        buttons.addWidget(self.secondary_btn)
        root.addLayout(buttons)

        self._update_elo_labels(self.slider.value())

    # ---- ELO ---------------------------------------------------------------
    def elo(self) -> int:
        return int(self.slider.value())

    def _update_elo_labels(self, value: int) -> None:
        self.elo_value.setText(str(value))
        self.elo_meta.setText(f"ELO · {elo_level_name(value)}")

    def _on_slider_changed(self, value: int) -> None:
        snapped = int(round(value / 10.0)) * 10
        snapped = max(self.slider.minimum(), min(self.slider.maximum(), snapped))
        if snapped != value:
            self.slider.blockSignals(True)
            self.slider.setValue(snapped)
            self.slider.blockSignals(False)
            value = snapped
        self._update_elo_labels(value)
        self.eloChanged.emit(int(value))

    def set_elo_range(self, elo_min: int, elo_max: int) -> None:
        elo_min = int(elo_min)
        elo_max = int(elo_max)
        if elo_max <= elo_min:
            elo_max = elo_min + 1
        current = max(elo_min, min(elo_max, self.slider.value()))
        self.slider.blockSignals(True)
        self.slider.setRange(elo_min, elo_max)
        self.slider.setValue(current)
        self.slider.blockSignals(False)
        self.elo_min_label.setText(str(elo_min))
        self.elo_max_label.setText(str(elo_max))
        self._update_elo_labels(current)

    def set_elo(self, value: int) -> None:
        value = int(round(int(value) / 10.0)) * 10
        value = max(self.slider.minimum(), min(self.slider.maximum(), value))
        self.slider.blockSignals(True)
        self.slider.setValue(value)
        self.slider.blockSignals(False)
        self._update_elo_labels(value)

    # ---- Цвет --------------------------------------------------------------
    def side(self) -> str:
        return self._side

    def set_side(self, side: str) -> None:
        if side not in self._side_buttons:
            side = "white"
        self._side = side
        self._side_buttons[side].setChecked(True)

    def _on_side_clicked(self, value: str) -> None:
        self._side = value
        self.sideChanged.emit(value)

    def set_side_enabled(self, enabled: bool) -> None:
        for btn in self._side_buttons.values():
            btn.setEnabled(bool(enabled))

    # ---- Кнопки -------------------------------------------------------------
    def _on_secondary_clicked(self) -> None:
        if self._secondary_mode == "resign":
            self.resignRequested.emit()
        else:
            self.reviewRequested.emit()

    def set_undo_enabled(self, enabled: bool) -> None:
        self.undo_btn.setEnabled(bool(enabled))

    def set_game_actions_visible(self, visible: bool) -> None:
        """Показывает/скрывает кнопки «Отменить ход» и «Сдаться»."""
        self.undo_btn.setVisible(bool(visible))
        self.secondary_btn.setVisible(bool(visible))

    def set_secondary_mode(self, mode: str, enabled: bool = True) -> None:
        self._secondary_mode = "review" if mode == "review" else "resign"
        if self._secondary_mode == "resign":
            self.secondary_btn.setText("Сдаться")
            self.secondary_btn.setObjectName("Danger")
            self.secondary_btn.setToolTip("Завершить партию поражением")
        else:
            self.secondary_btn.setText("Разобрать")
            self.secondary_btn.setObjectName("Secondary")
            self.secondary_btn.setToolTip("Открыть сыгранную партию в режиме разбора")
        self.secondary_btn.setEnabled(bool(enabled))
        repolish(self.secondary_btn)


# ===========================================================================
# Карточка разбора партии
# ===========================================================================
class ReviewControlCard(QFrame):
    loadPgnRequested = pyqtSignal()
    analyzeRequested = pyqtSignal()
    filterChanged = pyqtSignal(object)

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("Card")
        self._chips: dict[str, QPushButton] = {}
        self._counts: dict[str, int] = {}
        self._active_filter: str | None = None
        self._tooltip = _ChipTooltip()

        root = QVBoxLayout(self)
        root.setContentsMargins(16, 13, 16, 14)
        root.setSpacing(8)

        # ---- Пустое состояние ------------------------------------------------
        self.empty_box = QWidget()
        empty = QVBoxLayout(self.empty_box)
        empty.setContentsMargins(0, 0, 0, 0)
        empty.setSpacing(8)
        title = QLabel("Разбор партии")
        title.setObjectName("CardTitle")
        empty.addWidget(title)
        desc = QLabel(
            "Вставьте партию с Chess.com или другого сайта — Stockfish оценит каждый ход, "
            "покажет лучшие продолжения и найдёт ошибки."
        )
        desc.setObjectName("Muted")
        desc.setWordWrap(True)
        desc.setStyleSheet(f"color: {MUTED}; font-size: 12px; background: transparent;")
        empty.addWidget(desc)
        self.empty_load_btn = QPushButton("Загрузить PGN")
        self.empty_load_btn.setObjectName("Primary")
        self.empty_load_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.empty_load_btn.clicked.connect(self.loadPgnRequested.emit)
        empty.addSpacing(2)
        empty.addWidget(self.empty_load_btn)
        root.addWidget(self.empty_box)

        # ---- Загруженная партия ---------------------------------------------
        self.loaded_box = QWidget()
        loaded = QVBoxLayout(self.loaded_box)
        loaded.setContentsMargins(0, 0, 0, 0)
        loaded.setSpacing(6)

        header = QHBoxLayout()
        header.setSpacing(8)
        title2 = QLabel("Разбор партии")
        title2.setObjectName("CardTitle")
        header.addWidget(title2)
        header.addStretch(1)
        self.result_pill = QLabel("1–0")
        self.result_pill.setObjectName("ResultPill")
        header.addWidget(self.result_pill)
        loaded.addLayout(header)

        self.players_label = QLabel("")
        self.players_label.setStyleSheet("color: #E9F0F7; font-size: 13px; font-weight: 700; background: transparent;")
        loaded.addWidget(self.players_label)
        self.meta_label = QLabel("")
        self.meta_label.setObjectName("Hint")
        loaded.addWidget(self.meta_label)

        buttons = QHBoxLayout()
        buttons.setSpacing(8)
        self.load_btn = QPushButton("Загрузить PGN")
        self.load_btn.setObjectName("Primary")
        self.load_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.load_btn.clicked.connect(self.loadPgnRequested.emit)
        self.analyze_btn = QPushButton("Анализировать")
        self.analyze_btn.setObjectName("Secondary")
        self.analyze_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.analyze_btn.setToolTip("Заново запустить анализ всех позиций партии")
        self.analyze_btn.clicked.connect(self.analyzeRequested.emit)
        buttons.addWidget(self.load_btn, 1)
        buttons.addWidget(self.analyze_btn)
        loaded.addLayout(buttons)

        self.progress_label = QLabel("Готов к анализу")
        self.progress_label.setObjectName("Hint")
        loaded.addWidget(self.progress_label)
        self.progress = QProgressBar()
        self.progress.setTextVisible(False)
        self.progress.setRange(0, 1)
        self.progress.setValue(0)
        self.progress.setFixedHeight(6)
        loaded.addWidget(self.progress)

        summary = QHBoxLayout()
        summary.setSpacing(5)
        for key in CATEGORY_ORDER:
            info = CATEGORIES[key]
            chip = QPushButton("0")
            chip.setObjectName("CategoryChip")
            chip.setCheckable(True)
            chip.setCursor(Qt.CursorShape.PointingHandCursor)
            chip.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            chip.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
            chip.setFixedHeight(26)
            chip.setIconSize(QSize(15, 15))
            chip.setStyleSheet(self._chip_stylesheet(info["color"]))
            chip.clicked.connect(lambda _checked=False, k=key: self._on_chip_clicked(k))
            chip.installEventFilter(self)
            summary.addWidget(chip, 1)
            self._chips[key] = chip
        self._refresh_chip_icons()
        loaded.addLayout(summary)

        root.addWidget(self.loaded_box)
        self.loaded_box.setVisible(False)

    def show_empty(self) -> None:
        self.empty_box.setVisible(True)
        self.loaded_box.setVisible(False)

    def set_game(self, white: str, black: str, meta: str, result: str) -> None:
        self.empty_box.setVisible(False)
        self.loaded_box.setVisible(True)
        players = f"{white or 'Белые'} — {black or 'Чёрные'}"
        self.players_label.setText(elide(players, 42))
        self.players_label.setToolTip(players)
        self.meta_label.setText(elide(meta, 52))
        self.meta_label.setToolTip(meta)
        from .pgn import pretty_result

        self.result_pill.setText(pretty_result(result))
        self.result_pill.setToolTip("Результат партии")

    def _refresh_chip_icons(self) -> None:
        dpr = self.devicePixelRatioF() or 1.0
        for key, chip in self._chips.items():
            pixmap = badge_pixmap(key, 15, dpr)
            if pixmap is not None:
                chip.setIcon(QIcon(pixmap))
            else:
                chip.setIcon(QIcon())

    def set_summary(self, records: Iterable[MoveRecord] | dict[str, int]) -> None:
        counts = records if isinstance(records, dict) else category_counts(records)
        self._counts = {key: int(counts.get(key, 0)) for key in CATEGORY_ORDER}
        self._refresh_chip_icons()
        for key, chip in self._chips.items():
            chip.setText(str(self._counts.get(key, 0)))
            chip.setChecked(key == self._active_filter)
        self._update_chip_tooltips()

    @staticmethod
    def _chip_stylesheet(color: str) -> str:
        return (
            "QPushButton {"
            f"background-color: {rgba(color, 20)}; color: {color}; "
            f"border: 1px solid {rgba(color, 58)}; border-radius: 8px; padding: 2px 4px; "
            "font-size: 11px; font-weight: 800;"
            "}"
            "QPushButton:hover {"
            f"background-color: {rgba(color, 42)}; border: 1px solid {rgba(color, 155)};"
            "}"
            "QPushButton:checked {"
            f"background-color: {rgba(color, 68)}; color: #FFFFFF; border: 1px solid {color};"
            "}"
            "QPushButton:checked:hover {"
            f"background-color: {rgba(color, 86)}; border: 1px solid {color};"
            "}"
        )

    def active_filter(self) -> str | None:
        return self._active_filter

    def _chip_tooltip_text(self, key: str) -> str:
        info = CATEGORIES[key]
        count = self._counts.get(key, 0)
        if self._active_filter == key:
            hint = "Нажмите ещё раз, чтобы показать все ходы"
        else:
            hint = "Нажмите, чтобы показать только эти ходы"
        return f"{info['label']}: {count}\n{hint}"

    def _update_chip_tooltips(self) -> None:
        # Текст хранится в обработчике наведения: системный QToolTip не используется,
        # чтобы у подсказки не было прямоугольной тени окна Windows.
        for key in self._chips:
            self._chips[key].setAccessibleName(self._chip_tooltip_text(key))

    def _on_chip_clicked(self, key: str) -> None:
        self._tooltip.hide()
        if self._active_filter == key:
            self._active_filter = None
        else:
            self._active_filter = key
        for chip_key, chip in self._chips.items():
            chip.blockSignals(True)
            chip.setChecked(chip_key == self._active_filter)
            chip.blockSignals(False)
        self._update_chip_tooltips()
        self.filterChanged.emit(self._active_filter)

    def reset_filter(self, emit: bool = False) -> None:
        had_filter = self._active_filter is not None
        self._active_filter = None
        self._tooltip.hide()
        for chip in self._chips.values():
            chip.blockSignals(True)
            chip.setChecked(False)
            chip.blockSignals(False)
        self._update_chip_tooltips()
        if emit and had_filter:
            self.filterChanged.emit(None)

    def eventFilter(self, obj, event) -> bool:  # noqa: N802
        if isinstance(obj, QPushButton) and obj in self._chips.values():
            if event.type() == QEvent.Type.Enter:
                for key, chip in self._chips.items():
                    if chip is obj:
                        self._tooltip.show_for(chip, self._chip_tooltip_text(key))
                        break
            elif event.type() in (
                QEvent.Type.Leave,
                QEvent.Type.MouseButtonPress,
                QEvent.Type.Hide,
            ):
                self._tooltip.hide()
        return super().eventFilter(obj, event)

    def hideEvent(self, event) -> None:  # noqa: N802
        self._tooltip.hide()
        super().hideEvent(event)

    def set_progress_running(self, done: int, total: int) -> None:
        self.analyze_btn.setEnabled(False)
        self.progress_label.setStyleSheet(f"color: {MUTED}; font-size: 11px; background: transparent;")
        self.progress_label.setText(f"Анализ… {done} из {total}")
        self.progress.setVisible(True)
        self.progress.setRange(0, max(1, total))
        self.progress.setValue(min(done, max(1, total)))

    def set_progress_finished(self, total: int | None = None) -> None:
        self.analyze_btn.setEnabled(True)
        self.progress_label.setStyleSheet(f"color: {ACCENT}; font-size: 11px; font-weight: 600; background: transparent;")
        if total and total > 0:
            self.progress_label.setText(f"Анализ завершён · {total} {plural_ru(total, 'позиция', 'позиции', 'позиций')}")
            self.progress.setVisible(True)
            self.progress.setRange(0, total)
            self.progress.setValue(total)
        else:
            self.progress_label.setText("Позиции уже проанализированы")
            self.progress.setVisible(False)

    def set_progress_error(self, message: str = "Анализ недоступен — проверьте движок") -> None:
        self.analyze_btn.setEnabled(True)
        self.progress_label.setStyleSheet(f"color: {RED}; font-size: 11px; font-weight: 600; background: transparent;")
        self.progress_label.setText(message)
        self.progress.setVisible(False)

    def set_progress_idle(self) -> None:
        self.analyze_btn.setEnabled(True)
        self.progress_label.setStyleSheet(f"color: {MUTED}; font-size: 11px; background: transparent;")
        self.progress_label.setText("Готов к анализу")
        self.progress.setVisible(False)


# ===========================================================================
# Карточка оценки хода
# ===========================================================================
class ClassificationCard(QFrame):
    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("Card")
        layout = QHBoxLayout(self)
        layout.setContentsMargins(16, 11, 16, 11)
        layout.setSpacing(12)

        self.badge = BadgeIconLabel()
        self.badge.setFixedSize(46, 46)
        self.badge.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(self.badge, 0, Qt.AlignmentFlag.AlignVCenter)

        text_box = QVBoxLayout()
        text_box.setContentsMargins(0, 0, 0, 0)
        text_box.setSpacing(1)
        self.caption = QLabel("ОЦЕНКА ХОДА")
        self.caption.setObjectName("Hint")
        self.caption.setStyleSheet(f"color: {DIM}; font-size: 10px; font-weight: 700; background: transparent;")
        self.title = QLabel("Начальная позиция")
        self.title.setStyleSheet(f"color: {TEXT}; font-size: 15px; font-weight: 700; background: transparent;")
        self.description = QLabel("Сделайте ход — Stockfish оценит позицию.")
        self.description.setWordWrap(True)
        self.description.setStyleSheet(f"color: {MUTED}; font-size: 11px; background: transparent;")
        self.description.setMinimumHeight(30)
        text_box.addWidget(self.caption)
        text_box.addWidget(self.title)
        text_box.addWidget(self.description)
        layout.addLayout(text_box, 1)

        self.set_empty("Начальная позиция", "Сделайте ход — Stockfish оценит позицию.")

    def _badge_text_style(self, color: str) -> str:
        return (
            f"background-color: {rgba(color, 26)}; color: {color}; border: 1px solid {rgba(color, 105)}; "
            "border-radius: 23px; font-size: 18px; font-weight: 800;"
        )

    def _set_badge(self, symbol: str, color: str) -> None:
        self.badge.set_badge_text(symbol, color, self._badge_text_style(color))

    def _set_badge_icon(self, key: str, symbol: str, color: str) -> None:
        self.badge.set_badge_icon(key, 44, symbol, color, self._badge_text_style(color))

    def set_empty(self, title: str, description: str, symbol: str = "–", color: str = MUTED) -> None:
        self.caption.setText("ОЦЕНКА ХОДА")
        self.title.setText(title)
        self.title.setStyleSheet(f"color: {TEXT}; font-size: 15px; font-weight: 700; background: transparent;")
        self.description.setText(description)
        self._set_badge(symbol, color)
        self.setToolTip("")

    def set_pending(self, san: str) -> None:
        self.caption.setText("ОЦЕНКА ХОДА")
        self.title.setText("Анализ хода…")
        self.title.setStyleSheet(f"color: {TEXT}; font-size: 15px; font-weight: 700; background: transparent;")
        self.description.setText(f"{san}: Stockfish оценивает позицию и ищет лучший ход.")
        self._set_badge("…", MUTED)
        self.setToolTip("Ход ещё не оценён")

    def set_unavailable(self, title: str = "Анализ недоступен", description: str = "Stockfish не подключён. Проверьте путь к движку в настройках.") -> None:
        self.caption.setText("ОЦЕНКА ХОДА")
        self.title.setText(title)
        self.title.setStyleSheet(f"color: {TEXT}; font-size: 15px; font-weight: 700; background: transparent;")
        self.description.setText(description)
        self._set_badge("—", MUTED)
        self.setToolTip(description)

    def set_classified(self, record: MoveRecord) -> None:
        key = record.classification or "excellent"
        info = CATEGORIES[key]
        color = info["color"]
        cpl = int(record.cpl or 0)
        desc = classification_description(key, cpl, record.best_move_label)
        move_prefix = f"{record.move_number}. {record.san}" if record.is_white else f"{record.move_number}... {record.san}"
        self.caption.setText(f"ХОД {move_prefix} · ОЦЕНКА")
        self.title.setText(
            f"{info['label']} ход" if key in ("brilliant", "best", "excellent") else info["label"]
        )
        self.title.setStyleSheet(f"color: {color}; font-size: 15px; font-weight: 700; background: transparent;")
        self.description.setText(desc)
        self._set_badge_icon(key, info["symbol"], color)
        self.setToolTip(f"{info['label']}: потеря {cpl / 100:.2f} пешки. {desc}")


# ===========================================================================
# Карточка линий Stockfish
# ===========================================================================
class _LineRow(QFrame):
    def __init__(self, best: bool, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("LineRow")
        self.setProperty("best", "true" if best else "false")
        layout = QHBoxLayout(self)
        layout.setContentsMargins(8, 6, 8, 6)
        layout.setSpacing(8)
        self.score = QLabel("")
        self.score.setObjectName("LineScore")
        self.score.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.score.setFixedWidth(52)
        self.score.setSizePolicy(QSizePolicy.Policy.Fixed, QSizePolicy.Policy.Fixed)
        self.text = QLabel("")
        self.text.setObjectName("LineText")
        self.text.setWordWrap(True)
        self.text.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
        self.text.setMinimumWidth(10)
        layout.addWidget(self.score, 0, Qt.AlignmentFlag.AlignTop)
        layout.addWidget(self.text, 1)
        self.setVisible(False)

    def set_line(self, score_text: str, color: str, pv_text: str) -> None:
        self.score.setText(score_text)
        self.score.setStyleSheet(
            f"background-color: {rgba(color, 24)}; color: {color}; border-radius: 7px; "
            "padding: 3px 5px; font-size: 12px; font-weight: 800;"
        )
        self.text.setText(pv_text)
        self.setVisible(True)


class LinesCard(QFrame):
    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("Card")
        root = QVBoxLayout(self)
        root.setContentsMargins(16, 11, 16, 12)
        root.setSpacing(6)

        header = QHBoxLayout()
        header.setSpacing(8)
        title = QLabel("Линии Stockfish")
        title.setObjectName("CardTitle")
        self.eval_label = QLabel("—")
        self.eval_label.setObjectName("EvalValue")
        self.eval_label.setAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)
        header.addWidget(title)
        header.addStretch(1)
        header.addWidget(self.eval_label)
        root.addLayout(header)

        self.meta_label = QLabel("Ожидание анализа")
        self.meta_label.setObjectName("Hint")
        root.addWidget(self.meta_label)

        self.row1 = _LineRow(True)
        self.row2 = _LineRow(False)
        root.addWidget(self.row1)
        root.addWidget(self.row2)

        self.placeholder = QLabel("Как только движок ответит, здесь появятся лучшие продолжения.")
        self.placeholder.setObjectName("Hint")
        self.placeholder.setWordWrap(True)
        root.addWidget(self.placeholder)

    def _set_eval(self, text: str, color: str) -> None:
        self.eval_label.setText(text)
        self.eval_label.setStyleSheet(f"color: {color}; font-size: 20px; font-weight: 800; background: transparent;")

    def set_pending(self, message: str = "Ожидание анализа", placeholder: str = "Как только движок ответит, здесь появятся лучшие продолжения.") -> None:
        self._set_eval("—", MUTED)
        self.meta_label.setText(message)
        self.row1.setVisible(False)
        self.row2.setVisible(False)
        self.placeholder.setText(placeholder)
        self.placeholder.setVisible(True)

    def set_unavailable(self, message: str = "Движок недоступен") -> None:
        self._set_eval("—", MUTED)
        self.meta_label.setText(message)
        self.row1.setVisible(False)
        self.row2.setVisible(False)
        self.placeholder.setText("Проверьте путь к Stockfish в настройках и перезапустите движок.")
        self.placeholder.setVisible(True)

    def set_analysis(self, result: dict | None, fullmove: int, turn_white: bool) -> None:
        if result is None:
            self.set_pending()
            return
        cp = int(result.get("score_cp", 0))
        if result.get("terminal"):
            if result.get("terminal_text") == "Мат":
                color = ACCENT if cp > 0 else RED
                self._set_eval("+Мат" if cp > 0 else "−Мат", color)
                self.meta_label.setText(f"Партия завершена · {termination_text(result.get('termination', 'CHECKMATE'))}")
                self.placeholder.setText("Мат — продолжений больше нет.")
            else:
                self._set_eval("Ничья", AMBER)
                reason = termination_text(result.get("termination", "STALEMATE"))
                self.meta_label.setText(f"Партия завершена · {reason}")
                self.placeholder.setText("Ничья — продолжений больше нет.")
            self.row1.setVisible(False)
            self.row2.setVisible(False)
            self.placeholder.setVisible(True)
            return

        color = ACCENT if cp > 0 else RED if cp < 0 else MUTED
        self._set_eval(format_result_eval(result), color)
        depth = int(result.get("depth") or 0)
        nodes = int(result.get("nodes") or 0)
        if depth:
            self.meta_label.setText(f"глубина {depth} · {format_nodes(nodes)}")
        else:
            self.meta_label.setText("Оценка Stockfish")

        shown = 0
        for row, line in ((self.row1, (result.get("lines") or [])[:1]), (self.row2, (result.get("lines") or [])[1:2])):
            if not line:
                row.setVisible(False)
                continue
            item = line[0]
            line_cp = int(item.get("cp", 0))
            line_color = ACCENT if line_cp > 0 else RED if line_cp < 0 else MUTED
            pv_text = format_pv(fullmove, turn_white, list(item.get("pv_san") or []), 12) or "…"
            row.set_line(format_eval(line_cp, item.get("mate")), line_color, pv_text)
            shown += 1
        if shown == 0:
            self.placeholder.setText("Движок не вернул продолжений для этой позиции.")
            self.placeholder.setVisible(True)
        else:
            self.placeholder.setVisible(False)


# ===========================================================================
# Список ходов
# ===========================================================================
class MoveCell(QFrame):
    clicked = pyqtSignal(int)

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("MoveCell")
        self.setFixedHeight(32)
        self.setProperty("selected", "false")
        self._record: MoveRecord | None = None
        self._ply: int | None = None
        self._record_index: int = -1
        self._interactive = True
        self._show_marks = True

        layout = QHBoxLayout(self)
        layout.setContentsMargins(8, 0, 7, 0)
        layout.setSpacing(4)
        self.san_label = _transparent_label("")
        self.san_label.setObjectName("MoveSan")
        self.mark_label = BadgeIconLabel()
        self.mark_label.setObjectName("MoveMark")
        self.mark_label.setFixedSize(20, 20)
        self.mark_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(self.san_label)
        layout.addStretch(1)
        layout.addWidget(self.mark_label)

    def set_record(self, record: MoveRecord | None, ply: int | None, record_index: int, interactive: bool) -> None:
        self._record = record
        self._ply = ply
        self._record_index = record_index
        self._interactive = interactive
        if record is None:
            self.san_label.setText("")
            self.mark_label.set_badge_empty()
            self.setToolTip("")
            self.setCursor(Qt.CursorShape.ArrowCursor)
            return
        self.san_label.setText(record.san)
        self.update_mark()
        self.setCursor(Qt.CursorShape.PointingHandCursor if interactive else Qt.CursorShape.ArrowCursor)

    def set_marks_visible(self, visible: bool) -> None:
        visible = bool(visible)
        if self._show_marks != visible:
            self._show_marks = visible
            self.update_mark()

    def update_mark(self) -> None:
        record = self._record
        if record is None:
            return
        if not self._show_marks:
            self.mark_label.set_badge_empty()
            self.setToolTip("")
            return
        key = record.classification
        if key and key in CATEGORIES:
            info = CATEGORIES[key]
            fallback_style = (
                f"color: {info['color']}; font-size: 12px; font-weight: 800; background: transparent;"
            )
            self.mark_label.set_badge_icon(key, 18, info["symbol"], info["color"], fallback_style)
            cpl = int(record.cpl or 0)
            self.setToolTip(f"{info['label']} · потеря {cpl / 100:.2f} пешки")
        else:
            self.mark_label.set_badge_empty()
            self.setToolTip("Ожидает оценки Stockfish")

    def set_selected(self, selected: bool) -> None:
        value = "true" if selected else "false"
        if self.property("selected") != value:
            self.setProperty("selected", value)
            repolish(self)

    def mouseReleaseEvent(self, event) -> None:  # noqa: N802
        if event.button() == Qt.MouseButton.LeftButton and self._record is not None and self._interactive and self._ply is not None:
            self.clicked.emit(int(self._ply))
            event.accept()
            return
        super().mouseReleaseEvent(event)


class MoveRowWidget(QWidget):
    def __init__(self, number: int, white_cell: MoveCell, black_cell: MoveCell, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setFixedHeight(34)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(0, 1, 0, 1)
        layout.setSpacing(3)
        num = _transparent_label(str(number))
        num.setObjectName("MoveNumber")
        num.setFixedWidth(28)
        num.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(num)
        layout.addWidget(white_cell, 1)
        layout.addWidget(black_cell, 1)


class MovesCard(QFrame):
    plySelected = pyqtSignal(int)

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setObjectName("Card")
        self._records: list[MoveRecord] = []
        self._cells: list[MoveCell] = []
        self._ply_to_row: dict[int, int] = {}
        self._rendered_matching: tuple[int, ...] | None = None
        self._interactive = True
        self._marks_visible = True
        self._filter_category: str | None = None
        self._current_index = 0
        self._empty_text = "Ходов пока нет.\nСделайте первый ход или загрузите PGN."

        root = QVBoxLayout(self)
        root.setContentsMargins(14, 11, 10, 10)
        root.setSpacing(6)

        header = QHBoxLayout()
        header.setContentsMargins(2, 0, 4, 0)
        title = QLabel("Ходы партии")
        title.setObjectName("CardTitle")
        self.count_label = QLabel("0 ходов")
        self.count_label.setObjectName("Hint")
        header.addWidget(title)
        header.addStretch(1)
        header.addWidget(self.count_label)
        root.addLayout(header)

        self.empty_label = QLabel(self._empty_text)
        self.empty_label.setObjectName("Muted")
        self.empty_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.empty_label.setWordWrap(True)
        self.empty_label.setStyleSheet(f"color: {DIM}; font-size: 12px; background: transparent; padding: 12px;")
        root.addWidget(self.empty_label, 1)

        self.list = QListWidget()
        self.list.setObjectName("MoveList")
        self.list.setSelectionMode(QListWidget.SelectionMode.NoSelection)
        self.list.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.list.setVerticalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
        self.list.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.list.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAsNeeded)
        self.list.setUniformItemSizes(True)
        self.list.setMinimumHeight(96)
        root.addWidget(self.list, 1)
        self.list.setVisible(False)

    def set_interactive(self, interactive: bool) -> None:
        self._interactive = bool(interactive)
        for cell in self._cells:
            cell._interactive = self._interactive
            if cell._record is not None:
                cell.setCursor(Qt.CursorShape.PointingHandCursor if self._interactive else Qt.CursorShape.ArrowCursor)

    def set_marks_visible(self, visible: bool) -> None:
        """Показывает или скрывает оценки ходов, не стирая их из записей."""
        visible = bool(visible)
        if self._marks_visible == visible:
            return
        self._marks_visible = visible
        for cell in self._cells:
            cell.set_marks_visible(visible)

    def set_filter(self, category: str | None, rebuild: bool = True) -> None:
        if category not in CATEGORIES:
            category = None
        if category == self._filter_category:
            return
        self._filter_category = category
        if rebuild:
            self._populate()

    def set_records(self, records: list[MoveRecord], current_index: int, empty_text: str | None = None) -> None:
        self._records = records
        self._current_index = int(current_index)
        if empty_text is not None:
            self._empty_text = empty_text
        self._populate()

    def _matching_indices(self) -> list[int]:
        category = self._filter_category
        if category is None:
            return list(range(len(self._records)))
        return [
            index
            for index, record in enumerate(self._records)
            if record.classification == category
        ]

    def _populate(self) -> None:
        records = self._records
        self.list.clear()
        self._cells = []
        self._ply_to_row = {}
        self._rendered_matching = None

        if not records:
            self.empty_label.setText(self._empty_text)
            self.empty_label.setVisible(True)
            self.list.setVisible(False)
            self.count_label.setText("0 ходов")
            self.count_label.setToolTip("")
            return

        category = self._filter_category
        if category is None:
            rows: list[tuple[int, int | None, int | None]] = []
            for row in range((len(records) + 1) // 2):
                w_idx = row * 2
                b_idx = w_idx + 1
                rows.append(
                    (
                        records[w_idx].move_number,
                        w_idx if w_idx < len(records) else None,
                        b_idx if b_idx < len(records) else None,
                    )
                )
            matched = len(records)
        else:
            groups: dict[int, list[int | None]] = {}
            for index, record in enumerate(records):
                if record.classification != category:
                    continue
                pair = groups.setdefault(int(record.move_number), [None, None])
                pair[0 if record.is_white else 1] = index
            rows = [(number, pair[0], pair[1]) for number, pair in groups.items()]
            matched = sum((w is not None) + (b is not None) for _, w, b in rows)
            self._rendered_matching = tuple(self._matching_indices())
            if not rows:
                label = CATEGORIES[category]["label"]
                self.empty_label.setText(f"В партии нет ходов категории «{label}».")
                self.empty_label.setVisible(True)
                self.list.setVisible(False)
                self.count_label.setText(f"0 из {len(records)}")
                self.count_label.setToolTip(f"Фильтр: {label}")
                return

        self.empty_label.setVisible(False)
        self.list.setVisible(True)
        if category is None:
            self.count_label.setText(f"{len(records)} {plural_ru(len(records), 'ход', 'хода', 'ходов')}")
            self.count_label.setToolTip("")
        else:
            label = CATEGORIES[category]["label"]
            self.count_label.setText(f"{matched} из {len(records)}")
            self.count_label.setToolTip(f"Фильтр: {label}")

        for row_index, (number, w_idx, b_idx) in enumerate(rows):
            w_cell = MoveCell()
            w_cell._show_marks = self._marks_visible
            w_cell.set_record(
                records[w_idx] if w_idx is not None else None,
                w_idx + 1 if w_idx is not None else None,
                w_idx if w_idx is not None else -1,
                self._interactive,
            )
            w_cell.clicked.connect(self.plySelected.emit)
            if w_idx is not None:
                self._ply_to_row[w_idx + 1] = row_index
            b_cell = MoveCell()
            b_cell._show_marks = self._marks_visible
            b_cell.set_record(
                records[b_idx] if b_idx is not None else None,
                b_idx + 1 if b_idx is not None else None,
                b_idx if b_idx is not None else -1,
                self._interactive,
            )
            b_cell.clicked.connect(self.plySelected.emit)
            if b_idx is not None:
                self._ply_to_row[b_idx + 1] = row_index

            row_widget = MoveRowWidget(number, w_cell, b_cell)
            item = QListWidgetItem()
            item.setSizeHint(QSize(0, 34))
            self.list.addItem(item)
            self.list.setItemWidget(item, row_widget)
            self._cells.extend([w_cell, b_cell])

        self.set_current(self._current_index)

    def refresh_marks(self) -> None:
        if self._filter_category is not None:
            matching = tuple(self._matching_indices())
            if matching != self._rendered_matching:
                self._populate()
                return
        for cell in self._cells:
            cell.update_mark()

    def set_current(self, current_index: int) -> None:
        self._current_index = int(current_index)
        for cell in self._cells:
            if cell._ply is not None:
                cell.set_selected(int(cell._ply) == self._current_index)
        row = self._ply_to_row.get(self._current_index)
        if row is not None:
            item = self.list.item(row)
            if item is not None:
                self.list.scrollToItem(item, QAbstractItemView.ScrollHint.EnsureVisible)


# ===========================================================================
# Всплывающее уведомление
# ===========================================================================
class Toast(QLabel):
    def __init__(self, parent: QWidget) -> None:
        super().__init__(parent)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        self.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.setWordWrap(False)
        self.setVisible(False)
        self._timer = QTimer(self)
        self._timer.setSingleShot(True)
        self._timer.timeout.connect(self.hide)

    def show_message(self, text: str, kind: str = "info", duration: int = 3200) -> None:
        accent = {
            "info": BLUE,
            "success": ACCENT,
            "error": RED,
            "warning": AMBER,
        }.get(kind, BLUE)
        self.setStyleSheet(
            f"background-color: #0E1620; color: {TEXT}; border: 1px solid {rgba(accent, 130)}; "
            f"border-left: 4px solid {accent}; border-radius: 11px; padding: 10px 18px; "
            "font-size: 12px; font-weight: 600;"
        )
        self.setText(text)
        self.adjustSize()
        self.reposition()
        self.setVisible(True)
        self.raise_()
        self._timer.start(int(duration))

    def reposition(self) -> None:
        parent = self.parentWidget()
        if parent is None:
            return
        # Показываем уведомление над нижними панелями, не перекрывая навигацию.
        x = (parent.width() - self.width()) // 2
        y = parent.height() - self.height() - 128
        self.move(max(8, x), max(8, y))
