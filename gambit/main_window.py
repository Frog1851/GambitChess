"""Главное окно приложения GambitChess: игровой режим и разбор партий."""
from __future__ import annotations

import random
from typing import Any

import chess
from PyQt6.QtCore import (
    QCoreApplication,
    QEasingCurve,
    QEvent,
    QParallelAnimationGroup,
    QPoint,
    QPropertyAnimation,
    QRect,
    QSize,
    Qt,
    QTimer,
    pyqtProperty,
)
from PyQt6.QtGui import QIcon, QKeyEvent, QKeySequence, QShortcut
from PyQt6.QtWidgets import (
    QApplication,
    QButtonGroup,
    QDialog,
    QFrame,
    QGraphicsOpacityEffect,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QPushButton,
    QScrollArea,
    QSizePolicy,
    QVBoxLayout,
    QWidget,
)

from .analysis import (
    CATEGORY_ORDER,
    classify_move,
    plural_ru,
    terminal_analysis,
    termination_text,
)
from .board import BoardArea
from .config import (
    FALLBACK_ELO_MAX,
    FALLBACK_ELO_MIN,
    AppSettings,
    color_title_cap,
    default_engine_path,
    elo_level_name,
    load_settings,
    resource_path,
    save_settings,
)
from .dialogs import PgnDialog, SettingsDialog
from .engine import AnalysisWorker, PlayWorker, wait_thread
from .models import (
    MoveRecord,
    PlaySession,
    ReviewSession,
    analysis_arrows,
    make_record,
    reset_classifications,
    unique_in_order,
)
from .pgn import ParsedGame, PgnError, parse_pgn_text, result_description, result_from_board
from .resources import SoundManager, make_app_icon
from .theme import ACCENT, AMBER, BLUE, DIM, MUTED, RED, TEXT
from .widgets import (
    ClassificationCard,
    LinesCard,
    MovesCard,
    PlayControlCard,
    PlayerBar,
    ReviewControlCard,
    Toast,
    elide,
    repolish,
)

LIVE_TIME_LIMIT = 1.8
NAV_TIME_LIMIT = 1.2
BATCH_TIME_LIMIT = 1.0
ENGINE_MOVE_TIME = 0.8
SIDEBAR_WIDTH = 384
SIDEBAR_ANIM_MS = 240
START_CARD_WIDTH = 440
INTRO_ANIM_MS = 350
MOVES_INTRO_OFFSET = 36
QWIDGETSIZE_MAX = 16777215

PIECE_VALUES = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}


class _BoardAlignedBar(QWidget):
    """Слот плашки игрока: держит плашку ровно по ширине и краям доски."""

    def __init__(self, bar: PlayerBar, board_area: BoardArea, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._bar = bar
        self._board_area = board_area
        self.setObjectName("BoardAlignedBar")
        self.setStyleSheet("QWidget#BoardAlignedBar { background: transparent; border: none; }")
        self.setFixedHeight(bar.height() if bar.height() > 0 else 52)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)
        bar.setParent(self)
        bar.setMinimumWidth(0)
        bar.show()
        self._board_area.installEventFilter(self)
        self._board_area.board.installEventFilter(self)
        self._sync()

    def eventFilter(self, obj, event) -> bool:  # noqa: N802
        if obj is self._board_area or obj is self._board_area.board:
            if event.type() in (QEvent.Type.Resize, QEvent.Type.Move, QEvent.Type.Show):
                self._sync()
        return super().eventFilter(obj, event)

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        self._sync()

    def _sync(self) -> None:
        board = self._board_area.board
        if board is None:
            return
        x = self.mapFromGlobal(board.mapToGlobal(QPoint(0, 0))).x()
        self._bar.setGeometry(x, 0, max(1, board.width()), max(1, self.height()))


class _SidebarClip(QWidget):
    """Контейнер правой панели: анимирует ширину, обрезая контент фиксированной ширины."""

    def __init__(self, content: QWidget, width: int, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._content = content
        self._content_width = width
        self.setObjectName("SidebarClip")
        self.setStyleSheet("QWidget#SidebarClip { background: transparent; border: none; }")
        self.setSizePolicy(QSizePolicy.Policy.Fixed, QSizePolicy.Policy.Expanding)
        self.setMinimumWidth(width)
        self.setMaximumWidth(width)
        content.setParent(self)
        content.setFixedWidth(width)
        content.show()
        self._sync_content()

    def sizeHint(self) -> QSize:  # noqa: N802
        return QSize(self._content_width, self._content.sizeHint().height())

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        self._sync_content()

    def _sync_content(self) -> None:
        self._content.setGeometry(0, 0, self._content_width, max(0, self.height()))


class _LeftHost(QWidget):
    """Хост левой колонки: позволяет анимировать вертикальное смещение панели."""

    def __init__(self, panel: QWidget, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self._panel = panel
        self._offset = 0
        self.setObjectName("LeftHost")
        self.setStyleSheet("QWidget#LeftHost { background: transparent; border: none; }")
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Expanding)
        panel.setParent(self)
        self._sync()

    def get_offset(self) -> int:
        return self._offset

    def set_offset(self, value: int) -> None:
        self._offset = int(round(value))
        self._sync()

    offset = pyqtProperty(int, fget=get_offset, fset=set_offset)

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        self._sync()

    def _sync(self) -> None:
        self._panel.setGeometry(0, self._offset, max(1, self.width()), max(1, self.height()))


class _MovesHost(_LeftHost):
    """Хост карточки «Ходы партии»: анимирует её вертикальное смещение."""

    def __init__(self, panel: QWidget, parent: QWidget | None = None) -> None:
        super().__init__(panel, parent)
        self.setObjectName("MovesHost")
        self.setStyleSheet("QWidget#MovesHost { background: transparent; border: none; }")

    def sizeHint(self) -> QSize:  # noqa: N802
        return self._panel.sizeHint()

    def minimumSizeHint(self) -> QSize:  # noqa: N802
        return self._panel.minimumSizeHint()


class MainWindow(QMainWindow):
    def __init__(self, settings: AppSettings | None = None, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.settings = settings or load_settings()
        self.sounds = SoundManager(self, enabled=self.settings.sound)

        # ---- Состояние -------------------------------------------------------
        self.mode: str = "play"  # play | review
        self.play = PlaySession(human_color=chess.WHITE, elo=self.settings.elo)
        self.review = ReviewSession()
        self._orientation: bool = chess.WHITE
        self.cache: dict[str, dict[str, Any]] = {}
        self.failed_fens: set[str] = set()
        self._last_pgn_text: str = ""
        self._review_filter: str | None = None
        self._moves_sig: tuple | None = None
        self._undo_animating: bool = False
        self._sidebar_visible: bool = True
        self._sidebar_animating: bool = False
        self._sidebar_anim_group: QParallelAnimationGroup | None = None
        self._sidebar_min_anim: QPropertyAnimation | None = None
        self._sidebar_max_anim: QPropertyAnimation | None = None
        self._player_bar_slots: list[_BoardAlignedBar] = []

        # ---- Стартовый экран и анимация входа в партию ------------------------
        self._start_screen_active: bool = False
        self._intro_animating: bool = False
        self._intro_group: QParallelAnimationGroup | None = None
        self._intro_opacity_left: QGraphicsOpacityEffect | None = None
        self._intro_opacity_moves: QGraphicsOpacityEffect | None = None
        self._start_card_height: int = 0

        # ---- Движки ----------------------------------------------------------
        self.analysis_thread: AnalysisWorker | None = None
        self.play_thread: PlayWorker | None = None
        self.analysis_state = "starting"  # starting | ready | failed
        self.play_state = "starting"
        self.analysis_error = ""
        self.play_error = ""
        self.analysis_info: dict[str, Any] = {}
        self.play_info: dict[str, Any] = {}

        self._save_timer = QTimer(self)
        self._save_timer.setSingleShot(True)
        self._save_timer.setInterval(450)
        self._save_timer.timeout.connect(self._save_settings_quietly)

        self._build_ui()
        self._enter_start_screen()
        self._sync_mode_buttons()
        self._refresh_side_cards()
        self._refresh_all(rebuild=True)
        self._update_engine_pill()
        self._start_workers()
        self.sounds.play("game-start")

    # ======================================================================
    # Построение интерфейса
    # ======================================================================
    def _build_ui(self) -> None:
        self.setWindowTitle("GambitChess — шахматы со Stockfish")
        icon = QIcon(str(resource_path("assets/icon.ico")))
        if icon.isNull():
            icon = QIcon(make_app_icon())
        self.setWindowIcon(icon)
        self.setMinimumSize(1120, 680)
        self._apply_initial_size()

        root = QWidget()
        root.setObjectName("Root")
        self.root = root
        self.setCentralWidget(root)
        root_layout = QVBoxLayout(root)
        root_layout.setContentsMargins(16, 14, 16, 14)
        root_layout.setSpacing(12)

        root_layout.addWidget(self._build_header())

        body = QHBoxLayout()
        body.setSpacing(14)
        body.setContentsMargins(0, 0, 0, 0)
        self._body_layout = body

        # ---- Левая колонка: игроки, доска, навигация --------------------------
        self.left_panel = QWidget()
        self.left_panel.setObjectName("LeftPanel")
        self.left_panel.setStyleSheet("QWidget#LeftPanel { background: transparent; border: none; }")
        left = QVBoxLayout(self.left_panel)
        left.setSpacing(8)
        left.setContentsMargins(0, 0, 0, 0)

        self.top_bar = PlayerBar()
        self.bottom_bar = PlayerBar()
        self.board_area = BoardArea()
        self.board_area.board.set_theme(self.settings.board_theme)
        self.board_area.board.set_piece_style(self.settings.piece_style)
        self.board_area.board.moveRequested.connect(self._on_human_move)
        self.board_area.board.animationFinished.connect(self._on_board_animation_finished)
        self.board_area.newGameRequested.connect(self._on_banner_primary)
        self.board_area.reviewRequested.connect(self._convert_play_to_review)
        self.board_area.settingsRequested.connect(self._open_settings)

        self.top_bar_slot = _BoardAlignedBar(self.top_bar, self.board_area)
        self.bottom_bar_slot = _BoardAlignedBar(self.bottom_bar, self.board_area)
        self._player_bar_slots = [self.top_bar_slot, self.bottom_bar_slot]
        left.addWidget(self.top_bar_slot)
        left.addWidget(self.board_area, 1)
        left.addWidget(self.bottom_bar_slot)
        left.addWidget(self._build_nav_bar())
        self.left_host = _LeftHost(self.left_panel)
        body.addWidget(self.left_host, 1)

        # ---- Правая колонка ---------------------------------------------------
        self.sidebar = self._build_sidebar()
        body.addWidget(self.sidebar)
        root_layout.addLayout(body, 1)
        self._setup_sidebar_animation()

        self.toast = Toast(root)

        # Горячие клавиши скрытия/показа правой панели (режим фокуса).
        self._sidebar_shortcuts: list[QShortcut] = []
        for sequence in ("Tab", "F11"):
            shortcut = QShortcut(QKeySequence(sequence), self)
            shortcut.setContext(Qt.ShortcutContext.WindowShortcut)
            shortcut.activated.connect(self._toggle_sidebar)
            self._sidebar_shortcuts.append(shortcut)

    def _apply_initial_size(self) -> None:
        screen = self.screen()
        width, height = 1420, 900
        if screen is not None:
            avail = screen.availableGeometry()
            width = min(width, max(1120, avail.width() - 60))
            height = min(height, max(680, avail.height() - 60))
        self.resize(width, height)

    def _build_header(self) -> QFrame:
        header = QFrame()
        header.setObjectName("Header")
        header.setFixedHeight(62)
        lay = QHBoxLayout(header)
        lay.setContentsMargins(12, 8, 12, 8)
        lay.setSpacing(12)

        mark = QLabel()
        mark.setObjectName("BrandLogo")
        mark.setFixedSize(38, 38)
        mark.setAlignment(Qt.AlignmentFlag.AlignCenter)
        mark.setStyleSheet("background: transparent; border: none;")
        logo_icon = QIcon(str(resource_path("assets/icon.ico")))
        if logo_icon.isNull():
            png_path = resource_path("assets/icon.png")
            if png_path.exists():
                logo_icon = QIcon(str(png_path))
        if logo_icon.isNull():
            logo_icon = QIcon(make_app_icon())
        logo_pixmap = logo_icon.pixmap(QSize(76, 76))
        if not logo_pixmap.isNull():
            logo_pixmap = logo_pixmap.scaled(
                38,
                38,
                Qt.AspectRatioMode.KeepAspectRatio,
                Qt.TransformationMode.SmoothTransformation,
            )
            mark.setPixmap(logo_pixmap)
            lay.addWidget(mark)
        else:
            mark.setText("♞")
            mark.setObjectName("BrandMark")
            lay.addWidget(mark)

        brand = QVBoxLayout()
        brand.setSpacing(0)
        brand.setContentsMargins(0, 0, 0, 0)
        title = QLabel("GambitChess")
        title.setObjectName("BrandTitle")
        subtitle = QLabel("ШАХМАТЫ СО STOCKFISH")
        subtitle.setObjectName("BrandSubtitle")
        brand.addWidget(title)
        brand.addWidget(subtitle)
        lay.addLayout(brand)
        lay.addSpacing(6)

        lay.addStretch(1)

        # Переключатель режимов.
        switch = QFrame()
        switch.setObjectName("ModeSwitch")
        sw = QHBoxLayout(switch)
        sw.setContentsMargins(4, 4, 4, 4)
        sw.setSpacing(2)
        self._mode_group = QButtonGroup(self)
        self._mode_group.setExclusive(True)
        self._mode_buttons: dict[str, QPushButton] = {}
        for mode, text in (("play", "Игра со Stockfish"), ("review", "Разбор партии")):
            btn = QPushButton(text)
            btn.setObjectName("ModeButton")
            btn.setCheckable(True)
            btn.setCursor(Qt.CursorShape.PointingHandCursor)
            btn.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            btn.clicked.connect(lambda _checked=False, m=mode: self._set_mode(m))
            self._mode_group.addButton(btn)
            sw.addWidget(btn)
            self._mode_buttons[mode] = btn
        lay.addWidget(switch)
        lay.addStretch(1)

        # Индикатор движка.
        self.engine_pill = QFrame()
        self.engine_pill.setObjectName("EnginePill")
        pill = QHBoxLayout(self.engine_pill)
        pill.setContentsMargins(12, 6, 14, 6)
        pill.setSpacing(6)
        self.engine_dot = QLabel("●")
        self.engine_dot.setStyleSheet(f"color: {AMBER}; font-size: 11px; background: transparent;")
        self.engine_text = QLabel("Stockfish · запуск…")
        self.engine_text.setObjectName("EngineText")
        pill.addWidget(self.engine_dot)
        pill.addWidget(self.engine_text)
        lay.addWidget(self.engine_pill)

        self.flip_btn = QPushButton("⇅")
        self.flip_btn.setObjectName("IconButton")
        self.flip_btn.setFixedSize(38, 38)
        self.flip_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.flip_btn.setToolTip("Перевернуть доску (F)")
        self.flip_btn.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.flip_btn.clicked.connect(self._flip_board)
        lay.addWidget(self.flip_btn)

        self.sidebar_btn = QPushButton("▶")
        self.sidebar_btn.setObjectName("IconButton")
        self.sidebar_btn.setFixedSize(38, 38)
        self.sidebar_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.sidebar_btn.setToolTip("Скрыть правую панель (Tab / F11)")
        self.sidebar_btn.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.sidebar_btn.clicked.connect(self._toggle_sidebar)
        lay.addWidget(self.sidebar_btn)

        self.settings_btn = QPushButton("⚙")
        self.settings_btn.setObjectName("IconButton")
        self.settings_btn.setFixedSize(38, 38)
        self.settings_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.settings_btn.setToolTip("Настройки")
        self.settings_btn.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.settings_btn.clicked.connect(self._open_settings)
        lay.addWidget(self.settings_btn)
        return header

    def _build_nav_bar(self) -> QFrame:
        self.nav_bar = QFrame()
        self.nav_bar.setObjectName("Card")
        self.nav_bar.setFixedHeight(44)
        lay = QHBoxLayout(self.nav_bar)
        lay.setContentsMargins(14, 6, 8, 6)
        lay.setSpacing(6)
        self.nav_label = QLabel("Ход 0 из 0")
        self.nav_label.setObjectName("Hint")
        self.nav_label.setStyleSheet(f"color: {MUTED}; font-size: 12px; font-weight: 600; background: transparent;")
        lay.addWidget(self.nav_label)
        lay.addStretch(1)
        self.nav_buttons: dict[str, QPushButton] = {}
        for key, glyph, tip in (
            ("first", "⏮", "В начало (Home)"),
            ("prev", "◀", "Предыдущий ход (←)"),
            ("next", "▶", "Следующий ход (→)"),
            ("last", "⏭", "В конец (End)"),
        ):
            btn = QPushButton(glyph)
            btn.setObjectName("NavButton")
            btn.setFixedSize(46, 30)
            btn.setCursor(Qt.CursorShape.PointingHandCursor)
            btn.setToolTip(tip)
            btn.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            btn.clicked.connect(lambda _checked=False, k=key: self._on_nav_clicked(k))
            lay.addWidget(btn)
            self.nav_buttons[key] = btn
        return self.nav_bar

    def _build_sidebar(self) -> QWidget:
        content = QWidget()
        content.setObjectName("SidebarContent")
        content.setFixedWidth(SIDEBAR_WIDTH)
        outer = QVBoxLayout(content)
        outer.setContentsMargins(0, 0, 0, 0)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        scroll.setStyleSheet(
            "QScrollArea { background: transparent; border: none; }"
            "QScrollArea > QWidget > QWidget { background: transparent; }"
        )
        outer.addWidget(scroll)

        inner = QWidget()
        inner.setObjectName("SideInner")
        inner.setStyleSheet("QWidget#SideInner { background: transparent; }")
        scroll.setWidget(inner)
        lay = QVBoxLayout(inner)
        lay.setContentsMargins(0, 0, 4, 0)
        lay.setSpacing(10)

        self.play_card = PlayControlCard(self.settings.elo, self.settings.human_color)
        self.play_card.newGameRequested.connect(self._new_play_game)
        self.play_card.resignRequested.connect(self._on_resign)
        self.play_card.undoRequested.connect(self._on_undo)
        self.play_card.reviewRequested.connect(self._convert_play_to_review)
        self.play_card.eloChanged.connect(self._on_elo_changed)
        self.play_card.sideChanged.connect(self._on_side_changed)
        self.play_card_host = QWidget()
        self.play_card_host.setObjectName("PlayCardHost")
        self.play_card_host.setStyleSheet("QWidget#PlayCardHost { background: transparent; border: none; }")
        host_lay = QVBoxLayout(self.play_card_host)
        host_lay.setContentsMargins(0, 0, 0, 0)
        host_lay.setSpacing(0)
        host_lay.addWidget(self.play_card)
        self.play_card_host_layout = host_lay
        lay.addWidget(self.play_card_host)

        self.review_card = ReviewControlCard()
        self.review_card.loadPgnRequested.connect(self._on_load_pgn_requested)
        self.review_card.analyzeRequested.connect(self._on_analyze_clicked)
        self.review_card.filterChanged.connect(self._on_review_filter_changed)
        lay.addWidget(self.review_card)

        self.class_card = ClassificationCard()
        lay.addWidget(self.class_card)

        self.lines_card = LinesCard()
        lay.addWidget(self.lines_card)

        self.moves_card = MovesCard()
        self.moves_card.plySelected.connect(self._on_ply_selected)
        self.moves_card.setMinimumHeight(156)
        self.moves_card.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Expanding)
        self.moves_host = _MovesHost(self.moves_card)
        self.moves_host.setMinimumHeight(156)
        lay.addWidget(self.moves_host, 1)

        self.review_card.show_empty()
        return _SidebarClip(content, SIDEBAR_WIDTH)

    # ======================================================================
    # Стартовый экран и анимация начала партии
    # ======================================================================
    def _enter_start_screen(self) -> None:
        """Начальное состояние: только карточка матча по центру окна."""
        self._start_screen_active = True
        self._intro_animating = False
        card = self.play_card
        card.set_game_actions_visible(False)

        self._start_card_height = max(int(card.sizeHint().height()), 180)
        self.play_card_host_layout.removeWidget(card)
        card.setParent(self.root)
        card.show()
        card.raise_()
        self.play_card_host.setFixedHeight(self._start_card_height)

        self.sidebar.setMinimumWidth(0)
        self.sidebar.setMaximumWidth(0)
        self.sidebar.hide()
        self.left_panel.hide()
        self.left_host.set_offset(0)
        self.moves_host.set_offset(0)
        self.moves_card.hide()
        self.moves_host.hide()
        self.sidebar_btn.hide()
        self._position_start_card()

    def _position_start_card(self) -> None:
        """Ставит карточку матча ровно по центру окна на стартовом экране."""
        if not self._start_screen_active or self._intro_animating:
            return
        root = self.root
        width = START_CARD_WIDTH
        height = max(self._start_card_height, int(self.play_card.sizeHint().height()))
        self._start_card_height = height
        x = max(0, (root.width() - width) // 2)
        y = max(0, (root.height() - height) // 2)
        self.play_card.setGeometry(x, y, width, height)
        self.play_card.raise_()

    def _finish_normal_layout(self) -> None:
        """Возвращает оверлейные виджеты в лейаут и показывает обычный режим."""
        group = self._intro_group
        self._intro_group = None
        if group is not None:
            group.stop()
            group.deleteLater()
        self._start_screen_active = False
        self._intro_animating = False
        self._sidebar_animating = False

        card = self.play_card
        host = self.play_card_host
        card.set_game_actions_visible(True)
        host.setMinimumHeight(0)
        host.setMaximumHeight(QWIDGETSIZE_MAX)
        if self.play_card_host_layout.indexOf(card) == -1:
            self.play_card_host_layout.addWidget(card)
        card.show()

        self.sidebar.setMinimumWidth(SIDEBAR_WIDTH)
        self.sidebar.setMaximumWidth(SIDEBAR_WIDTH)
        self.sidebar.show()
        self._sidebar_visible = True
        self.sidebar_btn.setEnabled(True)
        self.sidebar_btn.show()
        self._update_sidebar_button()

        self.left_host.show()
        if self.left_panel.parent() is not self.left_host:
            self.left_panel.setParent(self.left_host)
        self.left_panel.setGraphicsEffect(None)
        self.left_panel.show()

        if self.moves_card.parent() is not self.moves_host:
            self.moves_card.setParent(self.moves_host)
        self.moves_card.setGraphicsEffect(None)
        self.moves_host.show()
        self.moves_card.show()

        self._intro_opacity_left = None
        self._intro_opacity_moves = None
        self._on_sidebar_animation_step()
        self.left_host.set_offset(0)
        self.moves_host.set_offset(0)
        self._refresh_play_card()

    def _dismiss_start_screen(self) -> None:
        """Мгновенно убирает стартовый экран (например, при переходе в разбор)."""
        if not (self._start_screen_active or self._intro_animating):
            return
        self._finish_normal_layout()
        self._refresh_position_view(animate=False)

    def _measure_intro_targets(self) -> dict[str, QRect]:
        """Измеряет настоящие финальные позиции виджетов в уже собранном лейауте."""
        card = self.play_card
        host = self.play_card_host
        root = self.root

        # Переводим интерфейс в финальное игровое состояние.
        self.sidebar.setMinimumWidth(SIDEBAR_WIDTH)
        self.sidebar.setMaximumWidth(SIDEBAR_WIDTH)
        self.sidebar.show()
        self._sidebar_visible = True
        self.sidebar_btn.setEnabled(True)
        self.sidebar_btn.show()
        self._update_sidebar_button()

        host.setMinimumHeight(0)
        host.setMaximumHeight(QWIDGETSIZE_MAX)
        if self.play_card_host_layout.indexOf(card) == -1:
            self.play_card_host_layout.addWidget(card)
        card.set_game_actions_visible(True)
        card.set_secondary_mode("resign", enabled=not self.play.engine_error)
        card.set_undo_enabled(
            self.mode == "play" and bool(self.play.records) and not self._undo_animating
        )
        card.show()

        self.left_host.set_offset(0)
        self.left_host.show()
        if self.left_panel.parent() is not self.left_host:
            self.left_panel.setParent(self.left_host)
        self.left_panel.setGraphicsEffect(None)
        self.left_panel.show()

        self.moves_card.setGraphicsEffect(None)
        self.moves_host.set_offset(0)
        self.moves_host.show()
        self.moves_card.show()

        # Принудительно раскладываем всё и даём вложенным лейаутам завершиться.
        self._on_sidebar_animation_step()
        if self.layout() is not None:
            self.layout().activate()
        QCoreApplication.sendPostedEvents(None, QEvent.Type.LayoutRequest)
        QApplication.processEvents()
        self._on_sidebar_animation_step()
        QCoreApplication.sendPostedEvents(None, QEvent.Type.LayoutRequest)

        def rect_in_root(widget: QWidget) -> QRect:
            pos = widget.mapTo(root, QPoint(0, 0))
            return QRect(int(pos.x()), int(pos.y()), int(widget.width()), int(widget.height()))

        return {
            "card": rect_in_root(card),
            "left": rect_in_root(self.left_panel),
            "moves": rect_in_root(self.moves_card),
        }

    def _start_intro_animation(self) -> None:
        """Плавно переносит карточку в сайдбар и выводит доску снизу вверх."""
        if not self._start_screen_active or self._intro_animating:
            return
        self._start_screen_active = False
        self._intro_animating = True

        card = self.play_card
        root = self.root
        start_rect = card.geometry()

        # Сначала получаем точные финальные координаты из настоящего лейаута.
        targets = self._measure_intro_targets()
        card_target = targets["card"]
        left_target = targets["left"]
        moves_target = targets["moves"]

        # Вынимаем анимируемые виджеты из лейаута на время перелёта.
        self.play_card_host_layout.removeWidget(card)
        card.setParent(root)
        card.setGeometry(start_rect)
        card.show()
        card.raise_()

        # Возвращаем сайдбар к нулевой ширине — отсюда начнётся раскрытие панели.
        self.sidebar.setMinimumWidth(0)
        self.sidebar.setMaximumWidth(0)
        self._on_sidebar_animation_step()
        self.sidebar_btn.setEnabled(False)

        # Левая колонка стартует сразу под нижней границей окна.
        left_start = QRect(left_target.x(), root.height(), left_target.width(), left_target.height())
        self.left_host.set_offset(0)
        self.left_panel.setParent(root)
        self.left_panel.setGeometry(left_start)
        left_effect = QGraphicsOpacityEffect(self.left_panel)
        left_effect.setOpacity(0.0)
        self.left_panel.setGraphicsEffect(left_effect)
        self.left_panel.show()
        self.left_panel.raise_()

        # «Ходы партии» стартуют на 36 px ниже финальной позиции и прозрачными.
        moves_start = QRect(
            moves_target.x(),
            moves_target.y() + MOVES_INTRO_OFFSET,
            moves_target.width(),
            moves_target.height(),
        )
        moves_effect = QGraphicsOpacityEffect(self.moves_card)
        moves_effect.setOpacity(0.0)
        self.moves_card.setGraphicsEffect(moves_effect)
        self.moves_card.setParent(root)
        self.moves_card.setGeometry(moves_start)
        self.moves_card.show()
        self.moves_card.raise_()

        self._intro_opacity_left = left_effect
        self._intro_opacity_moves = moves_effect

        group = QParallelAnimationGroup(self)

        min_anim = QPropertyAnimation(self.sidebar, b"minimumWidth")
        max_anim = QPropertyAnimation(self.sidebar, b"maximumWidth")
        for anim in (min_anim, max_anim):
            anim.setDuration(INTRO_ANIM_MS)
            anim.setEasingCurve(QEasingCurve.Type.OutCubic)
            anim.setStartValue(0)
            anim.setEndValue(SIDEBAR_WIDTH)
            anim.valueChanged.connect(self._on_sidebar_animation_step)
            group.addAnimation(anim)

        card_anim = QPropertyAnimation(card, b"geometry")
        card_anim.setDuration(INTRO_ANIM_MS)
        card_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        card_anim.setStartValue(start_rect)
        card_anim.setEndValue(card_target)
        group.addAnimation(card_anim)

        left_anim = QPropertyAnimation(self.left_panel, b"geometry")
        left_anim.setDuration(INTRO_ANIM_MS)
        left_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        left_anim.setStartValue(left_start)
        left_anim.setEndValue(left_target)
        group.addAnimation(left_anim)

        left_opacity_anim = QPropertyAnimation(left_effect, b"opacity")
        left_opacity_anim.setDuration(INTRO_ANIM_MS)
        left_opacity_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        left_opacity_anim.setStartValue(0.0)
        left_opacity_anim.setEndValue(1.0)
        group.addAnimation(left_opacity_anim)

        # «Ходы партии» синхронно проявляются и выезжают снизу вверх.
        moves_opacity_anim = QPropertyAnimation(moves_effect, b"opacity")
        moves_opacity_anim.setDuration(INTRO_ANIM_MS)
        moves_opacity_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        moves_opacity_anim.setStartValue(0.0)
        moves_opacity_anim.setEndValue(1.0)
        group.addAnimation(moves_opacity_anim)

        moves_slide_anim = QPropertyAnimation(self.moves_card, b"geometry")
        moves_slide_anim.setDuration(INTRO_ANIM_MS)
        moves_slide_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        moves_slide_anim.setStartValue(moves_start)
        moves_slide_anim.setEndValue(moves_target)
        group.addAnimation(moves_slide_anim)

        group.finished.connect(self._on_intro_animation_finished)
        self._intro_group = group
        group.start()

    def _on_intro_animation_finished(self) -> None:
        if not self._intro_animating:
            return
        self._finish_normal_layout()
        self._refresh_position_view(animate=False)

    # ======================================================================
    # Движки
    # ======================================================================
    def _worker_path(self) -> str:
        return self.settings.engine_path or default_engine_path()

    def _start_workers(self) -> None:
        path = self._worker_path()
        self.analysis_state = "starting"
        self.play_state = "starting"
        self.analysis_error = ""
        self.play_error = ""
        self.analysis_info = {}
        self.play_info = {}
        self._update_engine_pill()

        worker = AnalysisWorker(path, self.settings.hash_mb, self.settings.threads, self)
        worker.ready.connect(self._on_analysis_engine_ready)
        worker.failed.connect(self._on_analysis_engine_failed)
        worker.analysis_ready.connect(self._on_analysis_ready)
        worker.analysis_failed.connect(self._on_analysis_failed)
        worker.batch_progress.connect(self._on_batch_progress)
        worker.batch_finished.connect(self._on_batch_finished)
        self.analysis_thread = worker
        worker.start()

        play_worker = PlayWorker(path, hash_mb=max(64, min(256, int(self.settings.hash_mb) // 2)), parent=self)
        play_worker.ready.connect(self._on_play_engine_ready)
        play_worker.failed.connect(self._on_play_engine_failed)
        play_worker.thinking.connect(self._on_play_thinking)
        play_worker.move_ready.connect(self._on_play_move_ready)
        self.play_thread = play_worker
        play_worker.start()

    def _stop_workers(self) -> None:
        analysis, play = self.analysis_thread, self.play_thread
        self.analysis_thread = None
        self.play_thread = None
        if analysis is not None:
            analysis.cancel_all()
            analysis.shutdown()
        if play is not None:
            play.shutdown()
        wait_thread(analysis)
        wait_thread(play)

    def _restart_workers(self) -> None:
        self._stop_workers()
        self.failed_fens.clear()
        self._start_workers()

    def _update_engine_pill(self) -> None:
        if self.play_state == "ready" and self.analysis_state == "ready":
            info = self.analysis_info or self.play_info or {}
            name = elide(str(info.get("name") or "Stockfish"), 18)
            text = f"{name} · готов"
            color = ACCENT
            tip = f"{name} подключён по UCI.\nГлубина анализа: {self.settings.depth}, потоков: {self.settings.threads}."
            tip += f"\nДиапазон ELO: {FALLBACK_ELO_MIN}–{FALLBACK_ELO_MAX} (ниже 1320 — щадящий режим)."
        elif self.play_state == "ready" and self.analysis_state == "failed":
            text, color = "Stockfish · анализ недоступен", AMBER
            tip = "Игра против Stockfish работает, но анализ позиций недоступен.\n" + self.analysis_error
        elif self.analysis_state == "ready" and self.play_state == "failed":
            text, color = "Stockfish · игра недоступна", AMBER
            tip = "Анализ и разбор работают, но сыграть партию нельзя.\n" + self.play_error
        elif self.analysis_state == "failed" and self.play_state == "failed":
            text, color = "Stockfish · недоступен", RED
            tip = "\n".join(e for e in (self.analysis_error, self.play_error) if e) or "Не удалось запустить движок."
        else:
            text, color = "Stockfish · запуск…", AMBER
            tip = "Запуск движка Stockfish по UCI…"
        self.engine_dot.setStyleSheet(f"color: {color}; font-size: 11px; background: transparent;")
        self.engine_text.setText(text)
        self.engine_pill.setToolTip(tip)

    # ---- События движка -----------------------------------------------------
    def _on_analysis_engine_ready(self, info: dict) -> None:
        self.analysis_state = "ready"
        self.analysis_info = dict(info or {})
        self.analysis_error = ""
        self._update_engine_pill()
        try:
            # Нижнюю границу 100 ELO задаёт приложение (щадящий режим ниже 1320),
            # поэтому диапазон слайдера не сужаем до штатного UCI_Elo движка.
            elo_max = int(self.analysis_info.get("elo_max", FALLBACK_ELO_MAX))
            full_max = max(FALLBACK_ELO_MAX, elo_max)
            if self.play_card.slider.minimum() != FALLBACK_ELO_MIN or self.play_card.slider.maximum() != full_max:
                self.play_card.set_elo_range(FALLBACK_ELO_MIN, full_max)
            self.play.elo = self.play_card.elo()
            self.settings.elo = self.play_card.elo()
        except (TypeError, ValueError):
            pass
        if self.review.loaded:
            if self.mode == "review" and self.review.batch_running:
                self._start_review_batch()
            if self.mode == "review":
                self._request_live(kind="nav")
        elif self.mode == "play":
            self._request_live()
        if self.mode == "review":
            self._refresh_analysis_widgets()
        else:
            self._refresh_position_view()

    def _on_analysis_engine_failed(self, message: str) -> None:
        self.analysis_state = "failed"
        self.analysis_error = message or "Не удалось запустить движок."
        self._update_engine_pill()
        if self.review.batch_running:
            self.review.batch_running = False
            self.review.batch_error = True
            self.review_card.set_progress_error("Анализ недоступен — проверьте движок")
        self._refresh_position_view()
        self._toast(self.analysis_error, "error", 4500)

    def _on_play_engine_ready(self, info: dict) -> None:
        self.play_state = "ready"
        self.play_info = dict(info or {})
        self.play_error = ""
        self._update_engine_pill()
        if self.play.engine_error:
            self.play.engine_error = False
            if self.mode == "play":
                self.board_area.hide_result()
        self._ensure_engine_turn()
        if self.mode == "play":
            self._refresh_play_card()
            self._refresh_position_view()

    def _on_play_engine_failed(self, message: str) -> None:
        self.play_state = "failed"
        self.play_error = message or "Не удалось запустить движок."
        self._update_engine_pill()
        if self.mode == "play":
            self.play.engine_error = True
            if not self.play.over:
                self._show_play_banner()
            self._refresh_play_card()
        self._refresh_position_view()
        self._toast(self.play_error, "error", 4500)

    # ======================================================================
    # Анализ: приём результатов и классификация
    # ======================================================================
    def _on_analysis_ready(self, result: dict) -> None:
        fen = result.get("fen")
        if not fen:
            return
        if result.get("failed"):
            self.failed_fens.add(fen)
        else:
            self.cache[fen] = dict(result)
            self.failed_fens.discard(fen)
        self._reclassify(self.play.records)
        self._reclassify(self.review.records)
        if fen == self._current_fen():
            self._refresh_analysis_widgets()
        self._refresh_classification_card()
        self._refresh_moves()
        self._refresh_move_badge()
        if self.mode == "review" and self.review.loaded:
            self._refresh_review_card()

    def _on_analysis_failed(self, fen: str, message: str) -> None:
        self.failed_fens.add(fen)
        if fen == self._current_fen():
            self._refresh_analysis_widgets()
        self._toast(f"Ошибка анализа: {message}", "error", 3800)

    def _reclassify(self, records: list[MoveRecord]) -> bool:
        changed = False
        for rec in records:
            before = self.cache.get(rec.fen_before)
            after = self.cache.get(rec.fen_after)
            if before is None or after is None:
                continue
            try:
                board_before = chess.Board(rec.fen_before)
            except ValueError:
                continue
            try:
                info = classify_move(board_before, rec.move, before, after)
            except Exception:
                continue
            for key, value in info.items():
                setattr(rec, key, value)
            changed = True
        return changed

    def _seed_terminal_cache(self, records: list[MoveRecord], start_fen: str | None = None) -> None:
        if not records:
            return
        fens = [start_fen or records[0].fen_before] + [rec.fen_after for rec in records]
        for fen in fens:
            if fen in self.cache:
                continue
            try:
                board = chess.Board(fen)
            except ValueError:
                continue
            synthetic = terminal_analysis(board, fen)
            if synthetic is not None:
                self.cache[fen] = synthetic

    # ---- Запросы живого анализа -------------------------------------------
    def _current_fen(self) -> str:
        if self.mode == "review":
            if self.review.loaded:
                return self.review.board().fen()
            return chess.Board().fen()
        return self.play.board().fen()

    def _needed_fens(self) -> list[str]:
        fens: list[str] = []
        if self.mode == "play":
            fens.append(self.play.board().fen())
            for rec in reversed(self.play.records):
                if rec.classification is not None:
                    continue
                fens.append(rec.fen_after)
                fens.append(rec.fen_before)
        else:
            if not self.review.loaded:
                return []
            fens.append(self.review.board().fen())
            idx = self.review.index
            if idx > 0:
                rec = self.review.records[idx - 1]
                fens.append(rec.fen_before)
                fens.append(rec.fen_after)
            if idx < len(self.review.records):
                rec = self.review.records[idx]
                fens.append(rec.fen_after)
        out: list[str] = []
        seen: set[str] = set()
        for fen in fens:
            if fen in seen:
                continue
            seen.add(fen)
            if fen in self.cache or fen in self.failed_fens:
                continue
            out.append(fen)
        return out

    def _request_live(self, kind: str = "live") -> None:
        if self.analysis_state != "ready":
            return
        fens = self._needed_fens()
        if not fens:
            return
        worker = self.analysis_thread
        if worker is None:
            return
        limit = NAV_TIME_LIMIT if kind == "nav" else LIVE_TIME_LIMIT
        worker.request_live(fens, self.settings.depth, limit, tag="live")

    # ======================================================================
    # Отображение
    # ======================================================================
    def _sync_mode_buttons(self) -> None:
        for mode, btn in self._mode_buttons.items():
            btn.blockSignals(True)
            btn.setChecked(mode == self.mode)
            btn.blockSignals(False)

    def _refresh_side_cards(self) -> None:
        play_mode = self.mode == "play"
        self.play_card.setVisible(play_mode)
        self.review_card.setVisible(not play_mode)
        self.nav_bar.setVisible(not play_mode)

    def _refresh_all(self, rebuild: bool = False) -> None:
        self._sync_mode_buttons()
        self._refresh_side_cards()
        self._refresh_play_card()
        self._refresh_review_card()
        self._refresh_moves(rebuild=rebuild)
        # Смена режима, новая партия или загрузка PGN — без анимации перехода.
        self._refresh_position_view(animate=False)
        if self.mode == "play":
            self._show_play_banner()
        else:
            self.board_area.hide_result()

    def _display_board(self) -> chess.Board:
        if self.mode == "review":
            if self.review.loaded:
                return self.review.board()
            return chess.Board()
        return self.play.board()

    def _hints_visible(self) -> bool:
        """Подсказки движка скрыты в активной игре и видны в разборе или после партии."""
        if self.mode == "review":
            return True
        return bool(self.play.over)

    def _refresh_position_view(self, animate: bool = True) -> None:
        self._refresh_board(animate=animate)
        self._refresh_eval_and_arrows()
        self._refresh_lines_card()
        self._refresh_classification_card()
        self._refresh_player_bars()
        self._refresh_nav()

    def _current_badge_record(self) -> MoveRecord | None:
        """Ход, для которого на доске показывается бейдж оценки (если он есть)."""
        if self.mode == "play":
            recs = self.play.records
            return recs[-1] if recs else None
        if not self.review.loaded:
            return None
        idx = self.review.index
        recs = self.review.records
        if 1 <= idx <= len(recs):
            return recs[idx - 1]
        return None

    def _refresh_move_badge(self) -> None:
        rec = self._current_badge_record()
        if rec is None or rec.classification is None:
            self.board_area.board.set_move_badge(None, None)
        else:
            self.board_area.board.set_move_badge(rec.move.to_square, rec.classification)

    def _refresh_board(self, animate: bool = True) -> None:
        if self.mode == "review" and not self.review.loaded:
            self.board_area.board.set_move_badge(None, None)
            self.board_area.board.set_board(
                chess.Board(),
                None,
                False,
                self._orientation,
                "Загрузите партию",
                "Вставьте PGN с Chess.com или любого сайта — GambitChess разберёт каждый ход, "
                "покажет лучшие продолжения и найдёт ошибки.",
                animate=False,
            )
            return
        if self.mode == "play":
            play = self.play
            board = play.board()
            recs = play.records
            last = (recs[-1].move.from_square, recs[-1].move.to_square) if recs else None
            interactive = (
                not play.over
                and not play.engine_error
                and board.turn == play.human_color
                and not play.thinking
                and not self._undo_animating
                and self.play_state != "failed"
            )
        else:
            board = self.review.board()
            recs = self.review.records
            idx = self.review.index
            last = (recs[idx - 1].move.from_square, recs[idx - 1].move.to_square) if 1 <= idx <= len(recs) else None
            interactive = False
        self._refresh_move_badge()
        self.board_area.board.set_board(
            board, last, interactive, self._orientation, animate=animate
        )

    def _refresh_eval_and_arrows(self) -> None:
        show_hints = self._hints_visible()
        self.board_area.set_eval_visible(show_hints)
        empty_review = self.mode == "review" and not self.review.loaded
        fen = self._current_fen()
        result = None if (empty_review or not show_hints or fen in self.failed_fens) else self.cache.get(fen)
        self.board_area.eval_bar.set_analysis(result, animate=True)
        if show_hints and self.settings.arrows and result is not None and not empty_review:
            self.board_area.board.set_arrows(analysis_arrows(result))
        else:
            self.board_area.board.set_arrows([])

    def _refresh_analysis_widgets(self) -> None:
        self._refresh_eval_and_arrows()
        self._refresh_lines_card()
        self._refresh_classification_card()

    def _refresh_lines_card(self) -> None:
        show_hints = self._hints_visible()
        self.lines_card.setVisible(show_hints)
        if not show_hints:
            return
        if self.mode == "review" and not self.review.loaded:
            self.lines_card.set_pending(
                "Ожидание партии",
                "Загрузите PGN — здесь появятся лучшие продолжения Stockfish и оценка позиции.",
            )
            return
        fen = self._current_fen()
        result = None if fen in self.failed_fens else self.cache.get(fen)
        if result is not None:
            board = self._display_board()
            self.lines_card.set_analysis(result, board.fullmove_number, board.turn == chess.WHITE)
            return
        if self.analysis_state == "starting":
            self.lines_card.set_pending("Движок запускается…", "Подключение к Stockfish по протоколу UCI…")
        elif self.analysis_state == "failed":
            self.lines_card.set_unavailable("Движок недоступен")
        elif fen in self.failed_fens:
            self.lines_card.set_unavailable("Не удалось оценить позицию")
        else:
            self.lines_card.set_pending("Анализ позиции…", "Stockfish ищет лучшие продолжения.")

    def _refresh_classification_card(self) -> None:
        card = self.class_card
        show_hints = self._hints_visible()
        card.setVisible(show_hints)
        if not show_hints:
            return
        if self.mode == "review":
            if not self.review.loaded:
                card.set_empty(
                    "Партия не загружена",
                    "Вставьте PGN или выберите пример — GambitChess оценит каждый ход и объяснит ошибки.",
                )
                return
            idx = self.review.index
            if idx <= 0:
                card.set_empty(
                    "Начальная позиция",
                    f"Ходов в партии: {len(self.review.records)}. Нажмите ▶ или выберите ход в списке.",
                )
                return
            rec = self.review.records[idx - 1]
        else:
            if not self.play.records:
                card.set_empty("Начальная позиция", "Сделайте ход — Stockfish оценит позицию и подскажет лучший ход.")
                return
            rec = self.play.records[-1]

        if rec.classification is not None:
            card.set_classified(rec)
        elif self.analysis_state == "failed":
            card.set_unavailable()
        elif rec.fen_before in self.failed_fens or rec.fen_after in self.failed_fens:
            card.set_unavailable(
                "Оценка недоступна",
                f"Не удалось оценить ход {rec.san}: Stockfish не ответил. Выберите ход ещё раз или проверьте движок.",
            )
        else:
            card.set_pending(rec.san)

    def _refresh_player_bars(self) -> None:
        board = self._display_board()
        if self.mode == "play":
            play = self.play
            diff = self._material_diff(board)
            info: dict[bool, tuple] = {}
            for color in (chess.WHITE, chess.BLACK):
                is_human = color == play.human_color
                if is_human:
                    name = "Вы"
                    sub = color_title_cap(color)
                else:
                    name = "Stockfish"
                    sub = f"{color_title_cap(color)} · {play.elo} ELO · {elo_level_name(play.elo)}"
                status = None
                kind = "muted"
                if play.over:
                    pass
                elif play.engine_error:
                    if not is_human:
                        status, kind = "Нет связи", "red"
                elif board.turn == color:
                    if is_human:
                        status, kind = "Ваш ход", "accent"
                    elif play.thinking:
                        status, kind = "Думает…", "amber"
                    elif self.play_state == "starting":
                        status, kind = "Запуск…", "amber"
                    else:
                        status, kind = "Ход Stockfish", "muted"
                adv = diff if color == chess.WHITE else -diff
                info[color] = (elide(name, 26), elide(sub, 38), status, kind, max(0, adv))
        else:
            headers = self.review.headers if self.review.loaded else {}
            diff = self._material_diff(board) if self.review.loaded else 0
            info = {}
            for color in (chess.WHITE, chess.BLACK):
                default_name = "Белые" if color == chess.WHITE else "Чёрные"
                raw_name = headers.get("White" if color == chess.WHITE else "Black", "")
                name = raw_name.strip() if raw_name and raw_name.strip() not in ("?", "??", "???") else default_name
                if not name:
                    name = default_name
                status, kind = None, "muted"
                if (
                    self.review.loaded
                    and self.review.index < len(self.review.records)
                    and board.turn == color
                    and not board.is_game_over()
                ):
                    status, kind = "Ходит", "blue"
                adv = diff if color == chess.WHITE else -diff
                sub = color_title_cap(color) if self.review.loaded else "Партия не загружена"
                info[color] = (elide(name, 26), sub, status, kind, max(0, adv))

        bottom_color = self._orientation
        top_color = not bottom_color
        for bar, color in ((self.top_bar, top_color), (self.bottom_bar, bottom_color)):
            name, sub, status, kind, adv = info[color]
            bar.set_content(color, name, sub, status, kind, adv)

    @staticmethod
    def _material_diff(board: chess.Board) -> int:
        diff = 0
        for piece in board.piece_map().values():
            value = PIECE_VALUES.get(piece.piece_type, 0)
            diff += value if piece.color == chess.WHITE else -value
        return diff

    def _refresh_play_card(self) -> None:
        if self._start_screen_active or self._intro_animating:
            self.play_card.set_secondary_mode("resign", enabled=False)
            self.play_card.set_undo_enabled(False)
            if self._start_screen_active:
                self.play_card.set_game_actions_visible(False)
            return
        self.play_card.set_game_actions_visible(True)
        play = self.play
        if play.over:
            self.play_card.set_secondary_mode("review", enabled=bool(play.records))
        else:
            self.play_card.set_secondary_mode("resign", enabled=not play.engine_error)
        self.play_card.set_undo_enabled(
            self.mode == "play" and bool(play.records) and not self._undo_animating
        )

    def _refresh_review_card(self) -> None:
        if not self.review.loaded:
            self.review_card.show_empty()
            return
        headers = self.review.headers
        white = headers.get("White") or "Белые"
        black = headers.get("Black") or "Чёрные"
        if white.strip() in ("?", ""):
            white = "Белые"
        if black.strip() in ("?", ""):
            black = "Чёрные"
        parts: list[str] = []
        event = (headers.get("Event") or "").strip()
        date = (headers.get("Date") or "").strip()
        if event and event not in ("?", "??"):
            parts.append(event)
        if date and not date.startswith("????"):
            parts.append(date.replace(".??.??", "").replace(".??", ""))
        count = len(self.review.records)
        parts.append(f"{count} {plural_ru(count, 'ход', 'хода', 'ходов')}")
        self.review_card.set_game(white, black, " · ".join(parts), self.review.result)
        self.review_card.set_summary(self.review.records)

    def _refresh_moves(self, rebuild: bool = False) -> None:
        self.moves_card.set_marks_visible(self._hints_visible())
        if self.mode == "play":
            records = self.play.records
            current = len(records)
            interactive = False
            empty = "Ходов пока нет.\nСделайте первый ход — партия начнётся с классической позиции."
            filter_key = None
        else:
            records = self.review.records
            current = self.review.index if self.review.loaded else 0
            interactive = self.review.loaded
            filter_key = self._review_filter if self.review.loaded else None
            empty = (
                "Ходов пока нет.\nЗагрузите PGN, чтобы увидеть партию и её разбор."
                if not self.review.loaded
                else "Ходов пока нет."
            )
        self.moves_card.set_filter(filter_key, rebuild=False)
        sig = (self.mode, id(records), len(records), interactive, empty, filter_key)
        if rebuild or sig != self._moves_sig:
            self.moves_card.set_interactive(interactive)
            self.moves_card.set_records(list(records), current, empty_text=empty)
            self._moves_sig = sig
        else:
            self.moves_card.refresh_marks()
            self.moves_card.set_current(current)

    def _on_review_filter_changed(self, category) -> None:
        self._review_filter = category if category in CATEGORY_ORDER else None
        if self.mode == "review":
            self._refresh_moves(rebuild=False)

    def _refresh_nav(self) -> None:
        loaded = self.review.loaded
        idx = self.review.index if loaded else 0
        total = len(self.review.records) if loaded else 0
        self.nav_label.setText(f"Ход {idx} из {total}" if loaded else "Партия не загружена")
        self.nav_buttons["first"].setEnabled(loaded and idx > 0)
        self.nav_buttons["prev"].setEnabled(loaded and idx > 0)
        self.nav_buttons["next"].setEnabled(loaded and idx < total)
        self.nav_buttons["last"].setEnabled(loaded and idx < total)

    # ======================================================================
    # Вспомогательные уведомления
    # ======================================================================
    def _toast(self, text: str, kind: str = "info", duration: int = 3200) -> None:
        self.toast.show_message(text, kind, duration)

    def _save_settings_quietly(self) -> None:
        try:
            save_settings(self.settings)
        except Exception:
            pass

    def _schedule_save(self) -> None:
        self._save_timer.start()

    def resizeEvent(self, event) -> None:  # noqa: N802
        super().resizeEvent(event)
        if self._start_screen_active and not self._intro_animating:
            self._position_start_card()
        if self.toast.isVisible():
            self.toast.reposition()

    # ======================================================================
    # Игровой режим
    # ======================================================================
    def _new_play_game(self) -> None:
        side = self.play_card.side()
        if side == "white":
            human = chess.WHITE
        elif side == "black":
            human = chess.BLACK
        else:
            human = random.choice((chess.WHITE, chess.BLACK))
        elo = self.play_card.elo()
        if self.review.batch_running:
            self.review.batch_running = False
            self.review.batch_id = 0
            if self.analysis_thread is not None:
                self.analysis_thread.cancel_all()
        if self.mode == "review":
            self.review_card.set_progress_idle()
        self.mode = "play"
        self._undo_animating = False
        self.board_area.board.cancel_animation()
        self.play = PlaySession(human_color=human, elo=elo)
        self._orientation = human
        self.board_area.board.clear_user_marks()
        self.board_area.hide_result()
        self._refresh_all(rebuild=True)
        self.sounds.play("game-start")
        if self._start_screen_active and not self._intro_animating:
            self._start_intro_animation()
        if self.play_state == "failed":
            self.play.engine_error = True
            self._show_play_banner()
            self._refresh_position_view()
            return
        self._request_live()
        self._ensure_engine_turn()

    def _ensure_engine_turn(self) -> None:
        if self._start_screen_active:
            return
        play = self.play
        if play.over or play.engine_error or play.thinking:
            return
        if self.play_state != "ready":
            return
        board = play.board()
        if board.turn == play.engine_color and board.outcome(claim_draw=True) is None:
            self._request_engine_move()

    def _request_engine_move(self) -> None:
        play = self.play
        if play.over or play.engine_error or self.play_state != "ready":
            return
        worker = self.play_thread
        if worker is None:
            return
        board = play.board()
        if board.turn != play.engine_color:
            return
        play.thinking = True
        play.request_id += 1
        worker.request_play(play.request_id, board.fen(), self.play_card.elo(), ENGINE_MOVE_TIME)
        if self.mode == "play":
            self._refresh_board()
            self._refresh_player_bars()

    def _on_play_thinking(self, request_id: int) -> None:
        if request_id != self.play.request_id:
            return
        self.play.thinking = True
        if self.mode == "play":
            self._refresh_player_bars()

    def _on_play_move_ready(self, request_id: int, uci: str) -> None:
        play = self.play
        if request_id != play.request_id or play.over:
            return
        board = play.board()
        if board.turn != play.engine_color:
            return
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            return
        if move not in board.legal_moves:
            return
        play.thinking = False
        self._apply_play_move(move)

    def _on_human_move(self, move: chess.Move) -> None:
        if self.mode != "play" or self._undo_animating:
            return
        play = self.play
        if play.over or play.engine_error or play.thinking:
            return
        board = play.board()
        if board.turn != play.human_color:
            return
        if move not in board.legal_moves:
            return
        self._apply_play_move(move)

    def _apply_play_move(self, move: chess.Move) -> None:
        play = self.play
        board = play.board()
        human_moved = board.turn == play.human_color
        record = make_record(board, move)
        after = board.copy(stack=False)
        after.push(move)
        play.records.append(record)
        play.request_id += 1
        play.thinking = False
        play.over = after.outcome(claim_draw=True) is not None
        self._seed_terminal_cache(play.records)
        self._reclassify(play.records)

        if self.mode == "play":
            self._play_move_sound(board, move, after, human_moved)

        if play.over:
            if self.mode == "play":
                self._finish_play(after)
            else:
                # Партия завершилась, пока открыт разбор: баннер покажем при возврате в игру.
                self._fill_play_result(after)
            return

        if self.mode == "play":
            self.board_area.hide_result()
            self._refresh_board()
            self._refresh_player_bars()
            self._refresh_moves()
            self._refresh_play_card()
            self._refresh_nav()
            self._refresh_classification_card()
            self._refresh_eval_and_arrows()
            self._refresh_lines_card()
            self._request_live()
        if after.turn == play.engine_color:
            self._request_engine_move()

    def _play_move_sound(
        self,
        board_before: chess.Board,
        move: chess.Move,
        board_after: chess.Board,
        human_moved: bool,
    ) -> None:
        if not self.settings.sound:
            return
        if board_before.is_castling(move):
            base = "castle"
        elif move.promotion is not None:
            base = "promote"
        elif board_before.is_capture(move):
            base = "capture"
        elif board_after.is_check():
            base = "move-check"
        else:
            base = "move-self" if human_moved else "move-opponent"
        self.sounds.play(base)

        is_check = board_after.is_check()
        # Взятие/превращение с шахом: поверх основного звука добавляем шах.
        if is_check and base != "move-check":
            QTimer.singleShot(90, lambda: self.sounds.play("move-check"))
        if board_after.is_game_over(claim_draw=True):
            # Мат: move-check + game-end (как на Chess.com); пат/ничья: только game-end.
            QTimer.singleShot(190 if is_check else 170, lambda: self.sounds.play("game-end"))

    def _fill_play_result(self, board: chess.Board) -> None:
        """Заполняет поля результата партии по итоговой позиции."""
        play = self.play
        outcome = board.outcome(claim_draw=True)
        play.over = True
        play.thinking = False
        play.request_id += 1
        if outcome is None:
            title, subtitle, kind, result = "Партия завершена", "", "info", "*"
        else:
            term_name = outcome.termination.name if outcome.termination is not None else ""
            term_text = termination_text(term_name)
            if outcome.winner is None:
                result = "1/2-1/2"
                title = "Ничья"
                kind = "draw"
                subtitle = f"{result_description(result)} · {term_text}"
            else:
                won = outcome.winner == play.human_color
                result = "1-0" if outcome.winner == chess.WHITE else "0-1"
                kind = "win" if won else "lose"
                if term_name == "CHECKMATE":
                    title = "Мат! Вы победили" if won else "Мат. Победил Stockfish"
                else:
                    title = "Вы победили" if won else "Победил Stockfish"
                subtitle = f"{term_text} · {result_description(result)}"
        play.result = result
        play.result_title = title
        play.result_subtitle = subtitle
        play.result_kind = kind

    def _finish_play(self, board: chess.Board) -> None:
        self._fill_play_result(board)
        if self.mode == "play":
            self._refresh_position_view()
            self._refresh_moves()
            self._refresh_play_card()
            self._show_play_banner()

    def _show_play_banner(self) -> None:
        if self.mode != "play":
            return
        play = self.play
        if play.engine_error and not play.over:
            self.board_area.show_result(
                "Stockfish недоступен",
                (self.play_error or "Не удалось подключиться к движку.")
                + " Проверьте путь к Stockfish в настройках — партия продолжится после подключения.",
                kind="error",
                primary_text="Настройки",
                secondary_text="Разобрать партию",
                show_primary=True,
                show_secondary=bool(play.records),
                secondary_enabled=bool(play.records),
            )
            self._refresh_board()
            return
        if play.over:
            icon_key = None
            if play.result_kind == "draw":
                icon_key = "draw_white"
            elif "Мат" in (play.result_title or ""):
                icon_key = "checkmate_white" if play.result == "1-0" else "checkmate_black"
            self.board_area.show_result(
                play.result_title or "Партия завершена",
                play.result_subtitle,
                kind=play.result_kind,
                primary_text="Новая партия",
                secondary_text="Разобрать партию",
                show_primary=True,
                show_secondary=True,
                secondary_enabled=bool(play.records),
                icon_key=icon_key,
            )
            self._refresh_board()
            return
        self.board_area.hide_result()

    def _on_banner_primary(self) -> None:
        if self.mode == "play" and self.play.engine_error and not self.play.over:
            self._open_settings()
        else:
            self._new_play_game()

    def _on_resign(self) -> None:
        if self._start_screen_active or self._intro_animating:
            return
        play = self.play
        if self.mode != "play" or play.over or play.engine_error:
            return
        self._undo_animating = False
        self.board_area.board.cancel_animation()
        play.over = True
        play.thinking = False
        play.request_id += 1
        lost = "0-1" if play.human_color == chess.WHITE else "1-0"
        play.result = lost
        play.result_kind = "lose"
        play.result_title = "Вы сдались"
        play.result_subtitle = (
            f"{result_description(lost)}. Stockfish ({play.elo} ELO) засчитана победа — "
            "партию можно разобрать и найти решающие ошибки."
        )
        self.sounds.play("game-end")
        self._refresh_position_view()
        self._refresh_moves()
        self._refresh_play_card()
        self._show_play_banner()

    @staticmethod
    def _undo_record_details(
        rec: MoveRecord,
    ) -> tuple[list[tuple[int, int, str]], int | None]:
        """Возвращает обратные перемещения (frm, to, symbol) и клетку сбитой фигуры."""
        board_before = chess.Board(rec.fen_before)
        move = rec.move
        moved_piece = board_before.piece_at(move.from_square)
        parts: list[tuple[int, int, str]] = []
        if moved_piece is not None:
            parts.append((move.to_square, move.from_square, moved_piece.symbol()))
        if board_before.is_castling(move):
            rank = chess.square_rank(move.from_square)
            is_kingside = chess.square_file(move.to_square) > chess.square_file(move.from_square)
            rook_from = chess.square(7 if is_kingside else 0, rank)
            rook_to = chess.square(5 if is_kingside else 3, rank)
            rook_piece = board_before.piece_at(rook_from)
            if rook_piece is not None:
                parts.append((rook_to, rook_from, rook_piece.symbol()))
        captured_sq: int | None = None
        if board_before.is_capture(move):
            if board_before.is_en_passant(move):
                captured_sq = chess.square(
                    chess.square_file(move.to_square),
                    chess.square_rank(move.from_square),
                )
            else:
                captured_sq = move.to_square
        return parts, captured_sq

    def _build_undo_animation_stages(
        self,
        undone: list[MoveRecord],
    ) -> list[tuple[list[tuple[int, int, str]], set[int]]]:
        """Строит этапы обратной анимации (1 этап — одновременно, 2 — если бот сбил фигуру игрока)."""
        if not undone:
            return []
        if len(undone) == 1:
            parts, cap = self._undo_record_details(undone[0])
            if not parts:
                return []
            hidden = {cap} if cap is not None else set()
            return [(parts, hidden)]

        player_rec, bot_rec = undone[0], undone[1]
        p_parts, p_cap = self._undo_record_details(player_rec)
        b_parts, b_cap = self._undo_record_details(bot_rec)
        player_dests = {frm for frm, _, _ in p_parts}
        same_piece_captured = b_cap is not None and b_cap in player_dests

        if same_piece_captured:
            stages: list[tuple[list[tuple[int, int, str]], set[int]]] = []
            hidden1 = {dst for _, dst, _ in p_parts}
            if p_cap is not None:
                hidden1.add(p_cap)
            if b_parts:
                stages.append((b_parts, hidden1))
            hidden2 = {p_cap} if p_cap is not None else set()
            if p_parts:
                stages.append((p_parts, hidden2))
            return stages

        hidden: set[int] = set()
        if p_cap is not None:
            hidden.add(p_cap)
        if b_cap is not None:
            hidden.add(b_cap)
        parts = b_parts + p_parts
        return [(parts, hidden)] if parts else []

    def _on_board_animation_finished(self) -> None:
        if not self._undo_animating:
            return
        self._undo_animating = False
        if self.mode == "play":
            self._refresh_board(animate=False)
            self._refresh_play_card()
            self._ensure_engine_turn()

    def _on_undo(self) -> None:
        """Отменяет ход игрока вместе с ответом (или отложенным ходом) Stockfish."""
        if self._start_screen_active or self._intro_animating:
            return
        play = self.play
        if self.mode != "play" or not play.records or self._undo_animating:
            return
        board = play.board()
        if board.turn == play.human_color:
            # Ход снова за игроком: Stockfish уже ответил — убираем пару полуходов.
            remove = 2 if len(play.records) >= 2 else 1
        else:
            # Бот ещё думает (или его ход отложен) — убираем только ход игрока.
            remove = 1
        remove = min(remove, len(play.records))
        undone = list(play.records[-remove:])

        # Инвалидируем текущий/отложенный запрос к Stockfish: его ответ будет проигнорирован.
        play.request_id += 1
        play.thinking = False
        del play.records[-remove:]

        # Отменённая партия/позиция больше не завершена — сбрасываем результат и баннер.
        play.over = False
        play.result = None
        play.result_title = ""
        play.result_subtitle = ""
        play.result_kind = "info"
        self.board_area.hide_result()

        stages = self._build_undo_animation_stages(undone)
        target_board = play.board()
        last = (
            (play.records[-1].move.from_square, play.records[-1].move.to_square)
            if play.records
            else None
        )

        if stages:
            self._undo_animating = True
            self._refresh_move_badge()
            self.board_area.board.animate_undo(
                target_board,
                last,
                stages,
                self._orientation,
            )
            self._refresh_eval_and_arrows()
            self._refresh_lines_card()
            self._refresh_classification_card()
            self._refresh_player_bars()
            self._refresh_nav()
        else:
            self._refresh_position_view(animate=False)

        self._refresh_moves(rebuild=True)
        self._refresh_play_card()
        self._request_live()
        self._toast("Ход отменён", "info", 1800)
        # Если после отмены ход всё же за движком (например, дебютный ход белых
        # при игре за чёрных) — попросим Stockfish выбрать ход заново после анимации.
        if not self._undo_animating:
            self._ensure_engine_turn()

    def _on_elo_changed(self, value: int) -> None:
        self.settings.elo = int(value)
        self.play.elo = int(value)
        self._schedule_save()
        if self.mode == "play":
            self._refresh_player_bars()

    def _on_side_changed(self, side: str) -> None:
        self.settings.human_color = side
        self._schedule_save()
        if self.mode == "play" and not self._start_screen_active and not self._intro_animating:
            self._new_play_game()

    def _flip_board(self) -> None:
        self._orientation = not self._orientation
        self._refresh_position_view()

    # ======================================================================
    # Правая панель (режим фокуса)
    # ======================================================================
    def _setup_sidebar_animation(self) -> None:
        group = QParallelAnimationGroup(self)
        min_anim = QPropertyAnimation(self.sidebar, b"minimumWidth")
        max_anim = QPropertyAnimation(self.sidebar, b"maximumWidth")
        for anim in (min_anim, max_anim):
            anim.setDuration(SIDEBAR_ANIM_MS)
            anim.setEasingCurve(QEasingCurve.Type.OutCubic)
            anim.valueChanged.connect(self._on_sidebar_animation_step)
            group.addAnimation(anim)
        group.finished.connect(self._on_sidebar_animation_finished)
        self._sidebar_anim_group = group
        self._sidebar_min_anim = min_anim
        self._sidebar_max_anim = max_anim

    def _toggle_sidebar(self) -> None:
        if self._sidebar_animating or self._start_screen_active or self._intro_animating:
            return
        self._set_sidebar_visible(not self._sidebar_visible)

    def _set_sidebar_visible(self, visible: bool) -> None:
        visible = bool(visible)
        if self._sidebar_animating or visible == self._sidebar_visible:
            return
        self._sidebar_visible = visible
        self._update_sidebar_button()
        self._start_sidebar_animation(visible)

    def _start_sidebar_animation(self, visible: bool) -> None:
        group = self._sidebar_anim_group
        min_anim = self._sidebar_min_anim
        max_anim = self._sidebar_max_anim
        if group is None or min_anim is None or max_anim is None:
            self.sidebar.setVisible(visible)
            self._on_sidebar_animation_finished()
            return

        self._sidebar_animating = True
        self.sidebar_btn.setEnabled(False)

        if visible:
            # Панель появляется из-за правого края и плавно занимает свою ширину.
            self.sidebar.setMinimumWidth(0)
            self.sidebar.setMaximumWidth(0)
            if self.sidebar.isHidden():
                self.sidebar.show()
            start, end = 0, SIDEBAR_WIDTH
        else:
            start = max(self.sidebar.minimumWidth(), self.sidebar.maximumWidth())
            if self.sidebar.isHidden() or start <= 0:
                self._on_sidebar_animation_finished()
                return
            start = min(start, SIDEBAR_WIDTH)
            self.sidebar.setMinimumWidth(start)
            self.sidebar.setMaximumWidth(start)
            end = 0

        min_anim.setStartValue(start)
        min_anim.setEndValue(end)
        max_anim.setStartValue(start)
        max_anim.setEndValue(end)
        self.sidebar.setMinimumWidth(start)
        self.sidebar.setMaximumWidth(start)
        self._on_sidebar_animation_step()
        group.start()

    def _on_sidebar_animation_step(self, *_args) -> None:
        """Синхронно пересчитывает вёрстку, доску и плашки на каждом кадре анимации."""
        self.sidebar.updateGeometry()
        body = self._body_layout
        body.invalidate()
        body.activate()
        layout = self.root.layout()
        if layout is not None:
            layout.invalidate()
            layout.activate()
        self.board_area.updateGeometry()
        self.board_area.update()
        for slot in self._player_bar_slots:
            slot._sync()
        if self.toast.isVisible():
            self.toast.reposition()

    def _on_sidebar_animation_finished(self) -> None:
        self._sidebar_animating = False
        if self._sidebar_visible:
            self.sidebar.setMinimumWidth(SIDEBAR_WIDTH)
            self.sidebar.setMaximumWidth(SIDEBAR_WIDTH)
            if self.sidebar.isHidden():
                self.sidebar.show()
        else:
            self.sidebar.setMinimumWidth(0)
            self.sidebar.setMaximumWidth(0)
            self.sidebar.hide()
        self.sidebar_btn.setEnabled(True)
        self._update_sidebar_button()
        self._on_sidebar_animation_step()

    def _update_sidebar_button(self) -> None:
        if self._sidebar_visible:
            self.sidebar_btn.setText("▶")
            self.sidebar_btn.setToolTip("Скрыть правую панель (Tab / F11)")
        else:
            self.sidebar_btn.setText("◀")
            self.sidebar_btn.setToolTip("Показать правую панель (Tab / F11)")

    # ======================================================================
    # Режим разбора
    # ======================================================================
    def _set_mode(self, mode: str) -> None:
        if mode not in ("play", "review"):
            mode = "play"
        if mode == self.mode:
            self._sync_mode_buttons()
            return
        if self._start_screen_active or self._intro_animating:
            # Переход в «Разбор партии» (или прерывание анимации старта) —
            # сразу показываем обычный интерфейс без стартового экрана.
            self._dismiss_start_screen()
        if self.mode == "review" and mode == "play":
            # Пакетный анализ останавливаем; при возврате он возобновится.
            if self.analysis_thread is not None:
                self.analysis_thread.cancel_all()
            if self.review.loaded and self.review.batch_running:
                self.review.batch_running = False
                self.review.batch_id = 0
                self.review_card.set_progress_idle()
        self._undo_animating = False
        self.board_area.board.cancel_animation()
        self.mode = mode
        self.board_area.board.clear_user_marks()
        self._refresh_all(rebuild=True)
        if mode == "review":
            if self.review.loaded:
                self._begin_review_batch()
            self._request_live(kind="nav")
        else:
            self._ensure_engine_turn()
            self._request_live()

    def _on_load_pgn_requested(self) -> None:
        dialog = PgnDialog(self, initial_text=self._last_pgn_text)
        if dialog.exec() == QDialog.DialogCode.Accepted and dialog.parsed is not None:
            self._last_pgn_text = dialog.editor.toPlainText()
            self._apply_parsed_game(dialog.parsed)

    def _apply_parsed_game(self, parsed: ParsedGame) -> bool:
        try:
            board = chess.Board(parsed.start_fen)
        except ValueError as exc:
            self._toast(f"Некорректная начальная позиция: {exc}", "error", 4200)
            return False
        records: list[MoveRecord] = []
        try:
            for move in parsed.moves:
                if move not in board.legal_moves:
                    break
                records.append(make_record(board, move))
                board.push(move)
        except Exception as exc:  # noqa: BLE001
            self._toast(f"Не удалось проиграть партию: {exc}", "error", 4200)
            return False
        if not records:
            self._toast("В партии нет ходов — проверьте текст PGN.", "error", 4200)
            return False

        result = parsed.result if parsed.result in ("1-0", "0-1", "1/2-1/2") else "*"
        if result == "*":
            board_result = result_from_board(board)
            if board_result != "*":
                result = board_result
        headers = dict(parsed.headers)
        headers["Result"] = result

        self.review = ReviewSession(
            records=records,
            headers=headers,
            result=result,
            start_fen=parsed.start_fen,
            index=0,
            loaded=True,
        )
        self.failed_fens.clear()
        self._seed_terminal_cache(records, parsed.start_fen)
        self._reclassify(records)
        self.mode = "review"
        self._orientation = chess.WHITE
        self.board_area.board.clear_user_marks()
        self.review_card.reset_filter()
        self._review_filter = None
        self.review_card.set_progress_idle()
        if self.analysis_thread is not None:
            self.analysis_thread.cancel_all()
        self.board_area.hide_result()
        self._refresh_all(rebuild=True)
        self._begin_review_batch()
        self._request_live(kind="nav")
        count = len(records)
        self._toast(
            f"Партия загружена: {count} {plural_ru(count, 'ход', 'хода', 'ходов')}. Идёт разбор…",
            "success",
            3000,
        )
        return True

    def _on_pgn_text(self, text: str) -> bool:
        """Программная загрузка PGN (используется тестами и диалогом)."""
        try:
            parsed = parse_pgn_text(text)
        except PgnError as exc:
            self._toast(str(exc), "error", 4200)
            return False
        self._last_pgn_text = text
        return self._apply_parsed_game(parsed)

    def _on_analyze_clicked(self) -> None:
        if not self.review.loaded:
            return
        positions = unique_in_order(self.review.positions())
        for fen in positions:
            self.cache.pop(fen, None)
            self.failed_fens.discard(fen)
        reset_classifications(self.review.records)
        self._seed_terminal_cache(self.review.records, self.review.start_fen)
        self._refresh_all(rebuild=False)
        self._begin_review_batch()

    def _begin_review_batch(self) -> None:
        """Пересчитывает недостающие позиции и запускает (или возобновляет) пакетный анализ."""
        review = self.review
        if not review.loaded:
            return
        self._seed_terminal_cache(review.records, review.start_fen)
        positions = unique_in_order(review.positions())
        missing = [fen for fen in positions if fen not in self.cache and fen not in self.failed_fens]
        review.batch_error = False
        if not missing:
            review.batch_running = False
            review.batch_id = 0
            review.batch_done = len(positions)
            review.batch_total = len(positions)
            if self.mode == "review":
                self.review_card.set_progress_finished(len(positions))
            return
        review.batch_running = True
        review.batch_total = len(missing)
        review.batch_done = 0
        self.review_card.set_progress_running(0, len(missing))
        self._start_review_batch()

    def _start_review_batch(self) -> None:
        review = self.review
        if not review.loaded or self.analysis_state != "ready":
            return
        worker = self.analysis_thread
        if worker is None:
            return
        self._seed_terminal_cache(review.records, review.start_fen)
        positions = unique_in_order(review.positions())
        missing = [fen for fen in positions if fen not in self.cache and fen not in self.failed_fens]
        if not missing:
            review.batch_running = False
            self.review_card.set_progress_finished(len(positions))
            return
        review.batch_running = True
        review.batch_error = False
        review.batch_done = 0
        review.batch_total = len(missing)
        self.review_card.set_progress_running(0, len(missing))
        review.batch_id = worker.start_batch(missing, self.settings.depth, BATCH_TIME_LIMIT, tag="batch")

    def _on_batch_progress(self, batch_id: int, done: int, total: int) -> None:
        review = self.review
        if not review.loaded or batch_id != review.batch_id or not review.batch_running:
            return
        review.batch_done = done
        review.batch_total = total
        if self.mode == "review":
            self.review_card.set_progress_running(done, total)

    def _on_batch_finished(self, batch_id: int) -> None:
        review = self.review
        if not review.loaded or batch_id != review.batch_id:
            return
        review.batch_running = False
        if self.mode != "review":
            return
        positions = unique_in_order(review.positions())
        failed = [fen for fen in positions if fen not in self.cache]
        if failed:
            review.batch_error = True
            self.review_card.set_progress_error(
                f"Не удалось оценить {len(failed)} {plural_ru(len(failed), 'позицию', 'позиции', 'позиций')}"
            )
        else:
            self.review_card.set_progress_finished(len(positions))
        self._refresh_review_card()
        self._refresh_position_view()
        self._refresh_moves()

    def _review_goto(self, index: int) -> None:
        review = self.review
        if not review.loaded:
            return
        new_index = max(0, min(len(review.records), int(index)))
        if new_index == review.index:
            return
        review.index = new_index
        self._refresh_position_view()
        self._refresh_moves()
        self._request_live(kind="nav")

    def _on_nav_clicked(self, key: str) -> None:
        review = self.review
        if self.mode != "review" or not review.loaded:
            return
        if key == "first":
            self._review_goto(0)
        elif key == "prev":
            self._review_goto(review.index - 1)
        elif key == "next":
            self._review_goto(review.index + 1)
        elif key == "last":
            self._review_goto(len(review.records))

    def _on_ply_selected(self, ply: int) -> None:
        if self.mode != "review" or not self.review.loaded:
            return
        self._review_goto(int(ply))

    def _convert_play_to_review(self) -> None:
        play = self.play
        if not play.records:
            self._toast("Сначала сыграйте партию — разбирать пока нечего.", "warning")
            return
        human = play.human_color
        elo = play.elo
        engine_name = f"Stockfish ({elo} ELO)"
        white = "Вы" if human == chess.WHITE else engine_name
        black = "Вы" if human == chess.BLACK else engine_name
        result = play.result or "*"
        self.review = ReviewSession(
            records=list(play.records),
            headers={"Event": "Матч со Stockfish", "White": white, "Black": black, "Result": result},
            result=result,
            start_fen=chess.STARTING_FEN,
            index=len(play.records),
            loaded=True,
        )
        self.mode = "review"
        self.board_area.board.clear_user_marks()
        self.review_card.reset_filter()
        self._review_filter = None
        self.review_card.set_progress_idle()
        if self.analysis_thread is not None:
            self.analysis_thread.cancel_all()
        self.board_area.hide_result()
        self._seed_terminal_cache(self.review.records, self.review.start_fen)
        self._reclassify(self.review.records)
        self._refresh_all(rebuild=True)
        self._begin_review_batch()
        self._request_live(kind="nav")
        self._toast("Партия открыта в режиме разбора", "success", 2600)

    # ======================================================================
    # Настройки
    # ======================================================================
    def _clear_all_analysis(self) -> None:
        self.cache.clear()
        self.failed_fens.clear()
        reset_classifications(self.play.records)
        reset_classifications(self.review.records)
        self._seed_terminal_cache(self.play.records)
        if self.review.loaded:
            self._seed_terminal_cache(self.review.records, self.review.start_fen)
        self._moves_sig = None

    def _apply_board_theme(self, theme_id: str) -> None:
        """Применяет тему доски (в том числе для живого предпросмотра в настройках)."""
        self.board_area.board.set_theme(theme_id)

    def _apply_piece_style(self, style_id: str) -> None:
        """Применяет стиль фигур (в том числе для живого предпросмотра в настройках)."""
        self.board_area.board.set_piece_style(style_id)

    def _open_settings(self) -> None:
        old = self.settings
        original_theme = old.board_theme
        original_piece_style = old.piece_style
        dialog = SettingsDialog(self.settings, self)
        dialog.themePreviewRequested.connect(self._apply_board_theme)
        dialog.piecePreviewRequested.connect(self._apply_piece_style)
        if dialog.exec() != QDialog.DialogCode.Accepted:
            # Отмена — возвращаем тему и стиль фигур, которые были до открытия настроек.
            self._apply_board_theme(original_theme)
            self._apply_piece_style(original_piece_style)
            return
        new = dialog.result_settings()
        self.settings = new
        save_settings(new)
        self._apply_board_theme(new.board_theme)
        self._apply_piece_style(new.piece_style)
        self.sounds.set_enabled(new.sound)

        workers_dirty = (
            new.engine_path != old.engine_path
            or int(new.threads) != int(old.threads)
            or int(new.hash_mb) != int(old.hash_mb)
            or self.analysis_state == "failed"
            or self.play_state == "failed"
        )
        depth_changed = int(new.depth) != int(old.depth)
        if depth_changed:
            self._clear_all_analysis()
            if self.review.loaded:
                self.review.batch_running = True  # анализ нужно повторить
                self.review.batch_id = 0
        if workers_dirty:
            self._restart_workers()
        self._refresh_position_view()
        self._refresh_moves(rebuild=depth_changed)
        self._refresh_review_card()
        if self.mode == "review":
            if self.review.loaded and (depth_changed or workers_dirty or self.review.batch_running):
                self._begin_review_batch()
            self._request_live(kind="nav")
        else:
            self._show_play_banner()
            self._request_live()
        self._toast("Настройки сохранены", "success", 2400)

    # ======================================================================
    # Клавиатура и закрытие
    # ======================================================================
    def keyPressEvent(self, event: QKeyEvent) -> None:  # noqa: N802
        key = event.key()
        mods = event.modifiers()
        if key == Qt.Key.Key_F and mods == Qt.KeyboardModifier.NoModifier:
            self._flip_board()
            event.accept()
            return
        if self.mode == "review" and self.review.loaded and mods == Qt.KeyboardModifier.NoModifier:
            if key == Qt.Key.Key_Left:
                self._review_goto(self.review.index - 1)
                event.accept()
                return
            if key == Qt.Key.Key_Right:
                self._review_goto(self.review.index + 1)
                event.accept()
                return
            if key == Qt.Key.Key_Home:
                self._review_goto(0)
                event.accept()
                return
            if key == Qt.Key.Key_End:
                self._review_goto(len(self.review.records))
                event.accept()
                return
            if key == Qt.Key.Key_PageUp:
                self._review_goto(self.review.index - 5)
                event.accept()
                return
            if key == Qt.Key.Key_PageDown:
                self._review_goto(self.review.index + 5)
                event.accept()
                return
        super().keyPressEvent(event)

    def closeEvent(self, event) -> None:  # noqa: N802
        try:
            self._save_timer.stop()
            if self.settings.engine_path or self.settings.elo:
                save_settings(self.settings)
        except Exception:
            pass
        self._stop_workers()
        super().closeEvent(event)
