"""Тёмная тема приложения: палитра и глобальная таблица стилей."""
from __future__ import annotations

from dataclasses import dataclass

from .analysis import CATEGORIES

# ---------------------------------------------------------------------------
# Палитра
# ---------------------------------------------------------------------------
BG = "#0A0E14"
SURFACE = "#111823"
SURFACE_2 = "#17212E"
SURFACE_3 = "#1D2A3A"
BORDER = "#223041"
BORDER_SOFT = "#1A2533"
TEXT = "#EAF0F7"
MUTED = "#8C9BAB"
DIM = "#5E6E82"
ACCENT = "#3DDC97"
ACCENT_HOVER = "#58E7AB"
ACCENT_PRESSED = "#2BC485"
ON_ACCENT = "#06130E"
BLUE = "#5AA9FF"
AMBER = "#F4B740"
ORANGE = "#FF8A4C"
RED = "#FF5D6C"
CYAN = "#4CC9F0"
VIOLET = "#B79CFF"

# ---------------------------------------------------------------------------
# Темы доски
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class BoardTheme:
    id: str
    title: str
    light: str
    dark: str
    wood: bool = False
    # Файл текстуры доски 8×8 в каталоге boards/ (resource_path("boards")).
    # Если задан — доска рисуется готовым изображением, масштабированным под поле.
    image: str = ""


BOARD_THEMES: tuple[BoardTheme, ...] = (
    # Базовые процедурные темы.
    BoardTheme("classic", "Классика", "#EBECD0", "#739552"),
    BoardTheme("walnut", "Орех", "#D2B48C", "#8B5A2B", wood=True, image="walnut.png"),
    BoardTheme("ice", "Лёд", "#DEE3E6", "#8CA2AD"),
    BoardTheme("slate", "Графит", "#4B4E53", "#2C2E33"),
    # Текстуры досок из каталога boards/ (цвета light/dark — средние по клеткам,
    # используются для контраста координат и как запасной вариант отрисовки).
    BoardTheme("4fs27", "Синяя", "#F2F6FA", "#5596F2", image="4fs27.png"),
    BoardTheme("6m5lc", "Небо и море", "#9EC8D3", "#1F5A86", image="6m5lc.png"),
    BoardTheme("8_bit", "8 бит", "#F3F3F4", "#6A9B41", image="8_bit.png"),
    BoardTheme("9rdwe", "Зелёная", "#EBECD0", "#739552", image="9rdwe.png"),
    BoardTheme("bases", "Основания", "#F0CCA1", "#C26B37", image="bases.png"),
    BoardTheme("bju81", "Турнир памяти Народицкого", "#FBFAE9", "#CEA861", image="bju81.png"),
    BoardTheme("blue", "Тёмно-синяя", "#EAE9D2", "#4B7399", image="blue.png"),
    BoardTheme("brown", "Коричневая", "#EDD6B0", "#B88762", image="brown.png"),
    BoardTheme("bubblegum", "Бабл-гам", "#FEFFFE", "#FBD9E1", image="bubblegum.png"),
    BoardTheme("burled_wood", "Каповое дерево", "#E2BC96", "#7F492B", image="burled_wood.png"),
    BoardTheme("checkers", "Шашечная", "#C64D52", "#333333", image="checkers.png"),
    BoardTheme("dark_wood", "Тёмное дерево", "#C7A872", "#845C39", image="dark_wood.png"),
    BoardTheme("dash", "Штрих", "#BF9359", "#6F3B28", image="dash.png"),
    BoardTheme("g715q", "Розовая", "#F5F0F1", "#EC94A4", image="g715q.png"),
    BoardTheme("glass", "Стекло", "#717B8E", "#29303D", image="glass.png"),
    BoardTheme("graffiti", "Граффити", "#A3A3A3", "#AC9172", image="graffiti.png"),
    BoardTheme("icy_sea", "Ледяное море", "#D4E0E5", "#799CB1", image="icy_sea.png"),
    BoardTheme("light", "Светлая", "#D8D9D8", "#A8A9A8", image="light.png"),
    BoardTheme("lolz", "Забава", "#E3EBEB", "#A3ABAA", image="lolz.png"),
    BoardTheme("marble", "Мрамор", "#C4BEA8", "#6A6560", image="marble.png"),
    BoardTheme("metal", "Металл", "#DDDDDD", "#747474", image="metal.png"),
    BoardTheme("my2xa", "Шахматный мюзикл", "#D7D4D4", "#807B76", image="my2xa.png"),
    BoardTheme("neon", "Неон", "#CACBCB", "#685F5C", image="neon.png"),
    BoardTheme("newspaper", "Газета", "#CFCEC5", "#92918B", image="newspaper.png"),
    BoardTheme("ohdxn", "Школьный оркестр", "#EADBB2", "#858487", image="ohdxn.png"),
    BoardTheme("orange", "Оранжевая", "#FAE4AE", "#D18815", image="orange.png"),
    BoardTheme("parchment", "Пергамент", "#DDD8B9", "#BBA46D", image="parchment.png"),
    BoardTheme("purple", "Фиолетовая", "#F0F1F0", "#8476BA", image="purple.png"),
    BoardTheme("red", "Красная", "#F5DBC3", "#BB5746", image="red.png"),
    BoardTheme("sand", "Песок", "#D9C9BB", "#C6B09C", image="sand.png"),
    BoardTheme("sky", "Небо", "#F0F1F0", "#C4D8E4", image="sky.png"),
    BoardTheme("stone", "Камень", "#B2AEA7", "#4E4C4A", image="stone.png"),
    BoardTheme("tan", "Бежевая", "#EDCBA5", "#D8A46D", image="tan.png"),
    BoardTheme("tournament", "Турнирная", "#EAE9E6", "#32674B", image="tournament.png"),
    BoardTheme("translucent", "Прозрачная", "#EFEFEF", "#ABABAB", image="translucent.png"),
    BoardTheme("z4m3d", "Кубок мира по киберспорту 2026", "#F7F7F7", "#CCAA6C", image="z4m3d.png"),
)
BOARD_THEME_MAP: dict[str, BoardTheme] = {theme.id: theme for theme in BOARD_THEMES}
DEFAULT_BOARD_THEME = BOARD_THEMES[0].id

# Совместимость: цвета классической темы по умолчанию.
BOARD_LIGHT = BOARD_THEME_MAP[DEFAULT_BOARD_THEME].light
BOARD_DARK = BOARD_THEME_MAP[DEFAULT_BOARD_THEME].dark
ARROW_BEST = "#3DDC97"
ARROW_SECOND = "#5AA9FF"


def is_valid_board_theme(theme_id: str | None) -> bool:
    return str(theme_id or "") in BOARD_THEME_MAP


def get_board_theme(theme_id: str | None) -> BoardTheme:
    """Возвращает тему доски по идентификатору (неизвестный — классика)."""
    return BOARD_THEME_MAP.get(str(theme_id or ""), BOARD_THEME_MAP[DEFAULT_BOARD_THEME])


# ---------------------------------------------------------------------------
# Стили (скины) шахматных фигур
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class PieceStyle:
    id: str
    title: str
    # Подпапка в каталоге pieces/ с файлами вида wk.png, bq.png и т.д.
    # Пустая строка — встроенный процедурный стиль.
    folder: str = ""


PIECE_STYLES: tuple[PieceStyle, ...] = (
    # Встроенные стили.
    PieceStyle("classic", "Классический"),
    PieceStyle("flat", "Плоский минимализм"),
    PieceStyle("volumetric", "Объёмный"),
    PieceStyle("outline", "Контурный"),
    # Наборы PNG-фигур из каталога pieces/.
    PieceStyle("3d_chesskid", "3D — Юный шахматист", "3d_chesskid"),
    PieceStyle("3d_plastic", "3D — Пластик", "3d_plastic"),
    PieceStyle("3d_staunton", "3D — Стаунтон", "3d_staunton"),
    PieceStyle("3d_wood", "3D — Дерево", "3d_wood"),
    PieceStyle("8qetl", "Нео — Угол", "8qetl"),
    PieceStyle("8_bit", "8 бит", "8_bit"),
    PieceStyle("alpha", "Альфа", "alpha"),
    PieceStyle("bases", "Основания", "bases"),
    PieceStyle("book", "Книга", "book"),
    PieceStyle("bubblegum", "Бабл-гам", "bubblegum"),
    PieceStyle("ca09k", "Школьный оркестр", "ca09k"),
    PieceStyle("cases", "Кейс", "cases"),
    PieceStyle("classic_set", "Классика", "classic"),
    PieceStyle("club", "Клуб", "club"),
    PieceStyle("condal", "Кондаль", "condal"),
    PieceStyle("dash", "Штрих", "dash"),
    PieceStyle("ejgfv", "Нео", "ejgfv"),
    PieceStyle("game_room", "Игровая комната", "game_room"),
    PieceStyle("glass", "Стекло", "glass"),
    PieceStyle("gothic", "Готика", "gothic"),
    PieceStyle("graffiti", "Граффити", "graffiti"),
    PieceStyle("icy_sea", "Ледяное море", "icy_sea"),
    PieceStyle("light", "Свет", "light"),
    PieceStyle("lolz", "Забава", "lolz"),
    PieceStyle("luca", "Лука", "luca"),
    PieceStyle("marble", "Мрамор", "marble"),
    PieceStyle("maya", "Майя", "maya"),
    PieceStyle("metal", "Металл", "metal"),
    PieceStyle("modern", "Модерн", "modern"),
    PieceStyle("nature", "Природа", "nature"),
    PieceStyle("neon", "Неон", "neon"),
    PieceStyle("neo_wood", "Нео-дерево", "neo_wood"),
    PieceStyle("newspaper", "Газета", "newspaper"),
    PieceStyle("ocean", "Океан", "ocean"),
    PieceStyle("sky", "Небо", "sky"),
    PieceStyle("space", "Космос", "space"),
    PieceStyle("tigers", "Тигры", "tigers"),
    PieceStyle("tournament", "Турнир", "tournament"),
    PieceStyle("vintage", "Винтаж", "vintage"),
    PieceStyle("wood", "Дерево", "wood"),
)
PIECE_STYLE_MAP: dict[str, PieceStyle] = {style.id: style for style in PIECE_STYLES}
DEFAULT_PIECE_STYLE = PIECE_STYLES[0].id
_PIECE_STYLE_ALIASES: dict[str, str] = {
    "minimal": "flat",
    "minimalism": "flat",
    "minimalist": "flat",
    "volume": "volumetric",
    "volume_3d": "volumetric",
    "3d": "volumetric",
    "contour": "outline",
    "line": "outline",
}


def _piece_style_key(style_id: str | None) -> str:
    key = str(style_id or "").strip().lower()
    return _PIECE_STYLE_ALIASES.get(key, key)


def is_valid_piece_style(style_id: str | None) -> bool:
    return _piece_style_key(style_id) in PIECE_STYLE_MAP


def normalize_piece_style(style_id: str | None) -> str:
    """Возвращает канонический id стиля фигур (неизвестный — классический)."""
    key = _piece_style_key(style_id)
    return key if key in PIECE_STYLE_MAP else DEFAULT_PIECE_STYLE


def get_piece_style(style_id: str | None) -> PieceStyle:
    return PIECE_STYLE_MAP[normalize_piece_style(style_id)]


FONT_FAMILY = "Segoe UI"
MONO_FAMILY = "Cascadia Mono"
SYMBOL_FAMILY = "Segoe UI Symbol"


def build_stylesheet() -> str:
    """Собирает QSS. CSS-переменные Qt не поддерживает, поэтому f-string."""
    return f"""
* {{
    font-family: "{FONT_FAMILY}", "Inter", "Arial", sans-serif;
    font-size: 13px;
    color: {TEXT};
}}
QWidget#Root {{
    background-color: {BG};
}}
QToolTip {{
    background-color: #18222F;
    color: {TEXT};
    border: 1px solid {BORDER};
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 12px;
}}

/* ---------------- Шапка ---------------- */
QFrame#Header {{
    background-color: #10161F;
    border: 1px solid {BORDER_SOFT};
    border-radius: 18px;
}}
QLabel#BrandMark {{
    background: qlineargradient(x1:0, y1:0, x2:1, y2:1, stop:0 {ACCENT}, stop:1 #1CA8A1);
    color: {ON_ACCENT};
    border-radius: 12px;
    font-family: "{SYMBOL_FAMILY}";
    font-size: 27px;
    font-weight: 900;
    padding-bottom: 3px;
}}
QLabel#BrandTitle {{
    font-size: 20px;
    font-weight: 800;
    color: #F4F8FC;
    background: transparent;
}}
QLabel#BrandSubtitle {{
    font-size: 10px;
    font-weight: 600;
    color: {MUTED};
    background: transparent;
}}
QFrame#ModeSwitch {{
    background-color: #0B1119;
    border: 1px solid {BORDER_SOFT};
    border-radius: 13px;
}}
QPushButton#ModeButton {{
    background-color: transparent;
    color: {MUTED};
    border: none;
    border-radius: 9px;
    padding: 8px 20px;
    font-size: 13px;
    font-weight: 600;
}}
QPushButton#ModeButton:hover {{
    color: {TEXT};
    background-color: #16202D;
}}
QPushButton#ModeButton:checked {{
    background-color: {ACCENT};
    color: {ON_ACCENT};
    font-weight: 700;
}}
QPushButton#ModeButton:checked:hover {{
    background-color: {ACCENT_HOVER};
    color: {ON_ACCENT};
}}
QFrame#EnginePill {{
    background-color: #0C131C;
    border: 1px solid {BORDER_SOFT};
    border-radius: 15px;
}}
QLabel#EngineText {{
    color: #B7C4D4;
    font-size: 12px;
    font-weight: 600;
    background: transparent;
}}
QPushButton#IconButton {{
    background-color: #141D29;
    color: #B7C4D4;
    border: 1px solid {BORDER};
    border-radius: 10px;
    font-family: "{SYMBOL_FAMILY}";
    font-size: 16px;
    font-weight: 600;
    padding: 0;
}}
QPushButton#IconButton:hover {{
    background-color: #1D2A3B;
    color: #FFFFFF;
    border-color: #33465C;
}}
QPushButton#IconButton:pressed {{
    background-color: #111A25;
}}
QPushButton#IconButton:checked {{
    background-color: #173A32;
    color: {ACCENT};
    border-color: #2B6B5A;
}}

/* ---------------- Карточки ---------------- */
QFrame#Card {{
    background-color: {SURFACE};
    border: 1px solid {BORDER_SOFT};
    border-radius: 16px;
}}
QLabel#CardTitle {{
    font-size: 15px;
    font-weight: 700;
    color: #F1F6FB;
    background: transparent;
}}
QLabel#SectionLabel {{
    font-size: 12px;
    font-weight: 600;
    color: {MUTED};
    background: transparent;
}}
QLabel#Hint {{
    font-size: 11px;
    color: {DIM};
    background: transparent;
}}
QLabel#Muted {{
    color: {MUTED};
    background: transparent;
}}
QLabel#BigElo {{
    font-size: 22px;
    font-weight: 800;
    color: {ACCENT};
    background: transparent;
}}
QLabel#EvalValue {{
    font-size: 20px;
    font-weight: 800;
    background: transparent;
}}
QLabel#ResultPill {{
    background-color: #1B2736;
    border: 1px solid #2B3C50;
    border-radius: 10px;
    padding: 3px 10px;
    font-size: 12px;
    font-weight: 700;
    color: #E7EEF6;
}}
QFrame#Divider {{
    background-color: {BORDER_SOFT};
    border: none;
    max-height: 1px;
    min-height: 1px;
}}

/* ---------------- Кнопки ---------------- */
QPushButton#Primary {{
    background-color: {ACCENT};
    color: {ON_ACCENT};
    border: none;
    border-radius: 11px;
    padding: 10px 18px;
    font-size: 13px;
    font-weight: 700;
}}
QPushButton#Primary:hover {{
    background-color: {ACCENT_HOVER};
}}
QPushButton#Primary:pressed {{
    background-color: {ACCENT_PRESSED};
}}
QPushButton#Primary:disabled {{
    background-color: #1A2B29;
    color: #5C726A;
}}
QPushButton#Secondary {{
    background-color: #192331;
    color: #DCE6F1;
    border: 1px solid #2A3A4D;
    border-radius: 11px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 600;
}}
QPushButton#Secondary:hover {{
    background-color: #223247;
    border-color: #3A4F68;
    color: #FFFFFF;
}}
QPushButton#Secondary:pressed {{
    background-color: #141E2B;
}}
QPushButton#Secondary:disabled {{
    background-color: #111923;
    color: #516074;
    border-color: #1B2633;
}}
QPushButton#Ghost {{
    background-color: transparent;
    color: #A8B6C8;
    border: none;
    border-radius: 9px;
    padding: 7px 11px;
    font-size: 12px;
    font-weight: 600;
}}
QPushButton#Ghost:hover {{
    background-color: #1A2533;
    color: #FFFFFF;
}}
QPushButton#Ghost:disabled {{
    color: #4F5E72;
}}
QPushButton#NavButton {{
    background-color: #141D29;
    color: #C5D2E1;
    border: 1px solid {BORDER};
    border-radius: 10px;
    font-family: "{SYMBOL_FAMILY}";
    font-size: 15px;
    font-weight: 700;
    padding: 0;
}}
QPushButton#NavButton:hover {{
    background-color: #1F2D3F;
    color: #FFFFFF;
    border-color: #35495F;
}}
QPushButton#NavButton:pressed {{
    background-color: #16212F;
}}
QPushButton#NavButton:disabled {{
    background-color: #0F1620;
    color: #3E4C5E;
    border-color: #18222E;
}}
QPushButton#Danger {{
    background-color: #26171C;
    color: #FF9AA4;
    border: 1px solid #4A2A32;
    border-radius: 11px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 600;
}}
QPushButton#Danger:hover {{
    background-color: #341D24;
    color: #FFC0C6;
    border-color: #6A3944;
}}
QPushButton#Danger:disabled {{
    background-color: #121820;
    color: #4D5A6B;
    border-color: #1C2531;
}}

/* ---------------- Сегментированный выбор ---------------- */
QFrame#Segment {{
    background-color: #0C131C;
    border: 1px solid {BORDER_SOFT};
    border-radius: 11px;
}}
QPushButton[variant="side"] {{
    background-color: transparent;
    color: #93A3B7;
    border: none;
    border-radius: 8px;
    padding: 7px 6px;
    font-size: 12px;
    font-weight: 600;
}}
QPushButton[variant="side"]:hover {{
    color: #FFFFFF;
    background-color: #18232F;
}}
QPushButton[variant="side"]:checked {{
    background-color: #173B33;
    color: {ACCENT};
    border: 1px solid #2A6858;
    font-weight: 700;
}}
QPushButton[variant="side"]:disabled {{
    color: #4C5B6E;
}}

/* ---------------- Слайдер и прогресс ---------------- */
QSlider::groove:horizontal {{
    height: 6px;
    background-color: #1D2938;
    border-radius: 3px;
}}
QSlider::sub-page:horizontal {{
    background-color: {ACCENT};
    border-radius: 3px;
}}
QSlider::handle:horizontal {{
    width: 16px;
    height: 16px;
    margin: -6px 0;
    border-radius: 9px;
    background-color: #F4F8FC;
    border: 3px solid {ACCENT};
}}
QSlider::handle:horizontal:hover {{
    background-color: #FFFFFF;
    border-color: {ACCENT_HOVER};
}}
QSlider::handle:horizontal:disabled {{
    background-color: #5B6A7D;
    border-color: #3A4A5C;
}}
QProgressBar {{
    background-color: #1A2533;
    border: none;
    border-radius: 3px;
    max-height: 6px;
    min-height: 6px;
    text-align: center;
    color: transparent;
}}
QProgressBar::chunk {{
    background-color: {ACCENT};
    border-radius: 3px;
}}

/* ---------------- Строки движка ---------------- */
QFrame#LineRow {{
    background-color: #0D141E;
    border: 1px solid #1A2532;
    border-radius: 10px;
}}
QFrame#LineRow[best="true"] {{
    background-color: #0E1918;
    border: 1px solid #1F3A35;
}}
QLabel#LineScore {{
    background-color: #17222F;
    border-radius: 7px;
    padding: 3px 7px;
    font-size: 12px;
    font-weight: 800;
}}
QLabel#LineText {{
    color: #D5E0EC;
    font-size: 12px;
    font-weight: 500;
    background: transparent;
}}

/* ---------------- Список ходов ---------------- */
QListWidget#MoveList {{
    background-color: transparent;
    border: none;
    outline: none;
    padding: 0;
}}
QListWidget#MoveList::item {{
    border: none;
    padding: 0;
    margin: 0;
}}
QListWidget#MoveList::item:selected {{
    background: transparent;
}}
QFrame#PlayerBar {{
    background-color: #101721;
    border: 1px solid {BORDER_SOFT};
    border-radius: 13px;
}}
QLabel#PlayerName {{
    font-size: 13px;
    font-weight: 700;
    color: #EEF4FA;
    background: transparent;
}}
QLabel#PlayerSub {{
    font-size: 11px;
    color: #8797AA;
    background: transparent;
}}
QFrame#MoveCell {{
    background-color: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
}}
QFrame#MoveCell:hover {{
    background-color: #16212F;
}}
QFrame#MoveCell[selected="true"] {{
    background-color: #173A32;
    border: 1px solid #2D6C5B;
}}
QLabel#MoveNumber {{
    color: {DIM};
    font-size: 12px;
    font-weight: 600;
    background: transparent;
}}
QLabel#MoveSan {{
    color: #D9E3EF;
    font-size: 13px;
    font-weight: 600;
    background: transparent;
}}
QLabel#MoveMark {{
    font-size: 12px;
    font-weight: 800;
    background: transparent;
}}
QLabel#MoveSan[muted="true"] {{
    color: #5B6A7C;
    font-weight: 500;
}}

QScrollBar:vertical {{
    background: transparent;
    width: 8px;
    margin: 2px 0 2px 2px;
}}
QScrollBar::handle:vertical {{
    background-color: #2A3849;
    border-radius: 4px;
    min-height: 28px;
}}
QScrollBar::handle:vertical:hover {{
    background-color: #3C5068;
}}
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {{
    height: 0;
    background: none;
}}
QScrollBar::add-page:vertical, QScrollBar::sub-page:vertical {{
    background: none;
}}
QScrollBar:horizontal {{
    background: transparent;
    height: 8px;
}}
QScrollBar::handle:horizontal {{
    background-color: #2A3849;
    border-radius: 4px;
    min-width: 28px;
}}
QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal {{
    width: 0;
    background: none;
}}
QScrollBar::add-page:horizontal, QScrollBar::sub-page:horizontal {{
    background: none;
}}

/* ---------------- Диалоги и поля ---------------- */
QDialog {{
    background-color: #0F151E;
}}
QLabel#DialogTitle {{
    font-size: 21px;
    font-weight: 800;
    color: #F4F8FC;
    background: transparent;
}}
QLabel#DialogSubtitle {{
    font-size: 13px;
    color: {MUTED};
    background: transparent;
}}
QPlainTextEdit, QLineEdit, QSpinBox {{
    background-color: #0B1119;
    color: #E6EDF5;
    border: 1px solid #273648;
    border-radius: 10px;
    padding: 8px 10px;
    selection-background-color: #23594B;
    selection-color: #FFFFFF;
}}
QPlainTextEdit:focus, QLineEdit:focus, QSpinBox:focus {{
    border-color: {ACCENT};
}}
QPlainTextEdit {{
    font-family: "Consolas", "Cascadia Mono", monospace;
    font-size: 12px;
    padding: 10px;
}}
QSpinBox {{
    padding-right: 24px;
}}
QSpinBox::up-button, QSpinBox::down-button {{
    background-color: #172230;
    border: none;
    width: 20px;
}}
QSpinBox::up-button {{
    border-top-right-radius: 8px;
}}
QSpinBox::down-button {{
    border-bottom-right-radius: 8px;
}}
QSpinBox::up-button:hover, QSpinBox::down-button:hover {{
    background-color: #233347;
}}
QSpinBox::up-arrow {{
    width: 0; height: 0;
    border-left: 4px solid transparent;
    border-right: 4px solid transparent;
    border-bottom: 5px solid #C8D5E4;
}}
QSpinBox::down-arrow {{
    width: 0; height: 0;
    border-left: 4px solid transparent;
    border-right: 4px solid transparent;
    border-top: 5px solid #C8D5E4;
}}
QCheckBox {{
    color: #D7E2EE;
    spacing: 9px;
    font-size: 13px;
    background: transparent;
}}
QCheckBox::indicator {{
    width: 18px;
    height: 18px;
    border-radius: 6px;
    border: 1px solid #33465C;
    background-color: #0B1119;
}}
QCheckBox::indicator:hover {{
    border-color: {ACCENT};
}}
QCheckBox::indicator:checked {{
    background-color: {ACCENT};
    border-color: {ACCENT};
    image: url(assets/icons/check.png);
}}
QLabel#ErrorLabel {{
    color: {RED};
    font-size: 12px;
    font-weight: 600;
    background: transparent;
}}
QFrame#PromoPopup {{
    background-color: #121A25;
    border: 1px solid #2B3C50;
    border-radius: 14px;
}}
QPushButton#PromoButton {{
    background-color: #0D141E;
    border: 1px solid #1E2B3A;
    border-radius: 12px;
    padding: 0;
}}
QPushButton#PromoButton:hover {{
    background-color: #1B3A34;
    border-color: {ACCENT};
}}
QFrame#ResultBanner {{
    background-color: #0D141E;
    border: 1px solid #2B3C50;
    border-radius: 18px;
}}

/* ---------------- Выбор темы доски ---------------- */
QFrame#ThemeOption {{
    background-color: #0E151F;
    border: 1px solid #223041;
    border-radius: 10px;
}}
QFrame#ThemeOption:hover {{
    border-color: #3A5068;
    background-color: #121C29;
}}
QFrame#ThemeOption[selected="true"] {{
    border: 2px solid {ACCENT};
    background-color: #102019;
}}
QLabel#ThemeOptionTitle {{
    color: #D7E2EE;
    font-size: 11px;
    font-weight: 700;
    background: transparent;
}}
QFrame#ThemeOption[selected="true"] QLabel#ThemeOptionTitle {{
    color: {ACCENT};
}}
QFrame#PieceOption {{
    background-color: #0E151F;
    border: 1px solid #223041;
    border-radius: 10px;
}}
QFrame#PieceOption:hover {{
    border-color: #3A5068;
    background-color: #121C29;
}}
QFrame#PieceOption[selected="true"] {{
    border: 2px solid {ACCENT};
    background-color: #102019;
}}
QLabel#PieceOptionTitle {{
    color: #D7E2EE;
    font-size: 11px;
    font-weight: 700;
    background: transparent;
}}
QFrame#PieceOption[selected="true"] QLabel#PieceOptionTitle {{
    color: {ACCENT};
}}
QScrollArea#SettingsScroll {{
    background: transparent;
    border: none;
}}
QScrollArea#SettingsScroll QWidget#qt_scrollarea_viewport {{
    background: transparent;
}}
QWidget#SettingsContent {{
    background: transparent;
}}
"""


def category_color(key: str) -> str:
    return CATEGORIES[key]["color"]


def rgba(hex_color: str, alpha: int) -> str:
    """#RRGGBB + alpha (0..255) -> rgba(r, g, b, a)."""
    h = hex_color.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return f"rgba({r}, {g}, {b}, {alpha})"
