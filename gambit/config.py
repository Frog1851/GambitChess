"""Пути, настройки пользователя и вспомогательные функции."""
from __future__ import annotations

import json
import os
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

from PyQt6.QtCore import QSettings

from .theme import DEFAULT_BOARD_THEME, DEFAULT_PIECE_STYLE, is_valid_board_theme, normalize_piece_style

APP_ROOT = Path(__file__).resolve().parent.parent


def resource_path(relative_path: str | os.PathLike[str]) -> Path:
    """Путь к ресурсу (assets/, engine/) в исходниках и в onefile-сборке PyInstaller.

    В обычном запуске ресурсы лежат рядом с проектом, а внутри
    распакованного PyInstaller каталога — в ``sys._MEIPASS``.
    """
    rel = Path(relative_path)
    if rel.is_absolute():
        return rel
    bundle_dir = getattr(sys, "_MEIPASS", None)
    base = Path(bundle_dir) if bundle_dir else APP_ROOT
    return base / rel


def is_frozen() -> bool:
    """True, если приложение запущено из собранного PyInstaller .exe."""
    return bool(getattr(sys, "frozen", False))


def app_dir() -> Path:
    """Каталог рядом с исполняемым файлом (или корень исходников при запуске из Python)."""
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return APP_ROOT


def settings_path() -> Path:
    """Файл настроек пользователя: Документы/GambitChess/settings.json."""
    return Path.home() / "Documents" / "GambitChess" / "settings.json"


def legacy_settings_path() -> Path:
    """Старый путь настроек: config/settings.json рядом с .exe (или с main.py)."""
    return app_dir() / "config" / "settings.json"


def _migrate_legacy_settings() -> None:
    """Создаёт папку настроек и один раз переносит старый config/settings.json."""
    target = settings_path()
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        legacy = legacy_settings_path()
        if not target.exists() and legacy.is_file():
            shutil.copy2(legacy, target)
    except OSError:
        pass


ASSETS_DIR = resource_path("assets")
SOUNDS_DIR = ASSETS_DIR / "sounds"
ENGINE_DIR = resource_path("engine")
# Наборы фигур (pieces/<набор>/<w/b><фигура>.png) и текстуры досок (boards/*.png).
# Оба каталога упаковываются в PyInstaller и доступны через resource_path().
PIECES_DIR = resource_path("pieces")
BOARDS_DIR = resource_path("boards")

ORG_NAME = "GambitChess"
APP_NAME = "GambitChess"

DEFAULT_DEPTH = 14
DEFAULT_ELO = 1800
MIN_DEPTH, MAX_DEPTH = 10, 20
FALLBACK_ELO_MIN, FALLBACK_ELO_MAX = 100, 3190
# Нижняя граница штатного UCI_Elo Stockfish; ниже неё сила ослабляется программно.
STOCKFISH_ELO_MIN = 1320


def _engine_file_name() -> str:
    return "stockfish.exe" if sys.platform.startswith("win") else "stockfish"


def default_engine_path() -> str:
    """Ищет Stockfish в переменной окружения и в папке проекта."""
    env = os.environ.get("STOCKFISH_PATH", "").strip().strip('"')
    if env and Path(env).is_file():
        return str(Path(env).resolve())
    candidates = [
        ENGINE_DIR / _engine_file_name(),
        ENGINE_DIR / "bin" / _engine_file_name(),
        APP_ROOT / _engine_file_name(),
        ENGINE_DIR / "stockfish",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate.resolve())
    return ""


@dataclass
class AppSettings:
    engine_path: str = ""
    elo: int = DEFAULT_ELO
    human_color: str = "white"  # white | black | random
    depth: int = DEFAULT_DEPTH
    threads: int = 2
    hash_mb: int = 128
    sound: bool = True
    arrows: bool = True
    board_theme: str = DEFAULT_BOARD_THEME
    piece_style: str = DEFAULT_PIECE_STYLE


def _as_bool(value, default: bool) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    if value is None:
        return default
    return bool(value)


def _as_int(value, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _ini_store() -> QSettings | None:
    """Изолированный INI-файл для тестов (GAMBIT_SETTINGS_INI)."""
    ini = os.environ.get("GAMBIT_SETTINGS_INI", "").strip()
    if ini:
        return QSettings(ini, QSettings.Format.IniFormat)
    return None


def _read_json_settings() -> dict:
    try:
        with settings_path().open("r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_json_settings(data: dict) -> None:
    path = settings_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        with tmp.open("w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp, path)
    except OSError:
        # Папка рядом с .exe может быть доступна только для чтения — не роняем игру.
        pass


def _json_get(data: dict, key: str, default):
    node: object = data
    for part in key.split("/"):
        if not isinstance(node, dict) or part not in node:
            return default
        node = node[part]
    return default if node is None else node


def _json_put(data: dict, key: str, value) -> None:
    parts = key.split("/")
    node = data
    for part in parts[:-1]:
        nxt = node.get(part)
        if not isinstance(nxt, dict):
            nxt = {}
            node[part] = nxt
        node = nxt
    node[parts[-1]] = value


def load_settings() -> AppSettings:
    store = _ini_store()
    if store is not None:
        json_data = {}
    else:
        _migrate_legacy_settings()
        json_data = _read_json_settings()

    def value(key: str, default):
        if store is not None:
            result = store.value(key, default)
        else:
            result = _json_get(json_data, key, default)
        return default if result is None else result

    cpu = max(1, os.cpu_count() or 2)
    default_threads = max(1, min(2, cpu))
    saved_path = str(value("engine/path", "") or "").strip()
    auto_path = default_engine_path()
    engine_path = saved_path if saved_path and Path(saved_path).is_file() else auto_path

    color = str(value("game/human_color", "white") or "white")
    if color not in ("white", "black", "random"):
        color = "white"

    depth = _as_int(value("analysis/depth", DEFAULT_DEPTH), DEFAULT_DEPTH)
    depth = max(MIN_DEPTH, min(MAX_DEPTH, depth))
    threads = _as_int(value("engine/threads", default_threads), default_threads)
    threads = max(1, min(max(1, os.cpu_count() or 2), threads))
    hash_mb = _as_int(value("engine/hash_mb", 128), 128)
    hash_mb = max(16, min(2048, hash_mb))
    elo = _as_int(value("game/elo", DEFAULT_ELO), DEFAULT_ELO)
    elo = max(FALLBACK_ELO_MIN, min(FALLBACK_ELO_MAX, elo))

    board_theme = str(value("ui/board_theme", DEFAULT_BOARD_THEME) or DEFAULT_BOARD_THEME)
    if not is_valid_board_theme(board_theme):
        board_theme = DEFAULT_BOARD_THEME
    piece_style = normalize_piece_style(value("ui/piece_style", DEFAULT_PIECE_STYLE))

    return AppSettings(
        engine_path=engine_path,
        elo=elo,
        human_color=color,
        depth=depth,
        threads=threads,
        hash_mb=hash_mb,
        sound=_as_bool(value("ui/sound", True), True),
        arrows=_as_bool(value("ui/arrows", True), True),
        board_theme=board_theme,
        piece_style=piece_style,
    )


def _persistable_engine_path(engine_path: str) -> str:
    """Не сохраняем временный путь Stockfish из распакованного PyInstaller-кэша."""
    text = str(engine_path or "").strip()
    if text and is_frozen():
        try:
            if Path(text).resolve() == Path(default_engine_path()).resolve():
                return ""
        except OSError:
            pass
    return text


def save_settings(settings: AppSettings) -> None:
    values = (
        ("engine/path", _persistable_engine_path(settings.engine_path)),
        ("engine/threads", int(settings.threads)),
        ("engine/hash_mb", int(settings.hash_mb)),
        ("analysis/depth", int(settings.depth)),
        ("game/elo", int(settings.elo)),
        ("game/human_color", settings.human_color),
        ("ui/sound", bool(settings.sound)),
        ("ui/arrows", bool(settings.arrows)),
        (
            "ui/board_theme",
            settings.board_theme if is_valid_board_theme(settings.board_theme) else DEFAULT_BOARD_THEME,
        ),
        ("ui/piece_style", normalize_piece_style(settings.piece_style)),
    )
    store = _ini_store()
    if store is not None:
        for key, val in values:
            store.setValue(key, val)
        store.sync()
        return
    data: dict = {}
    for key, val in values:
        _json_put(data, key, val)
    _write_json_settings(data)


# ---------------------------------------------------------------------------
# Подписи
# ---------------------------------------------------------------------------
def elo_level_name(elo: int) -> str:
    if elo < STOCKFISH_ELO_MIN:
        return "Начинающий"
    if elo < 1500:
        return "Новичок"
    if elo < 1900:
        return "Любитель"
    if elo < 2300:
        return "Клубный игрок"
    if elo < 2700:
        return "Эксперт"
    return "Мастер"


def color_title(color: bool) -> str:
    return "белые" if color else "чёрные"


def color_title_cap(color: bool) -> str:
    return "Белые" if color else "Чёрные"
