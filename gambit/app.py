"""Запуск приложения GambitChess: QApplication, тема, главное окно."""
from __future__ import annotations

import os
import sys
from pathlib import Path

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QColor, QFont, QFontDatabase, QIcon, QPalette
from PyQt6.QtWidgets import QApplication

from . import __app_name__, __version__
from .config import APP_NAME, APP_ROOT, ORG_NAME, load_settings, resource_path
from .main_window import MainWindow
from .resources import make_app_icon
from .theme import BG, FONT_FAMILY, ON_ACCENT, SURFACE, TEXT, build_stylesheet


def _apply_dark_palette(app: QApplication) -> None:
    palette = QPalette()
    palette.setColor(QPalette.ColorRole.Window, QColor(BG))
    palette.setColor(QPalette.ColorRole.WindowText, QColor(TEXT))
    palette.setColor(QPalette.ColorRole.Base, QColor(SURFACE))
    palette.setColor(QPalette.ColorRole.AlternateBase, QColor(BG))
    palette.setColor(QPalette.ColorRole.Text, QColor(TEXT))
    palette.setColor(QPalette.ColorRole.Button, QColor(SURFACE))
    palette.setColor(QPalette.ColorRole.ButtonText, QColor(TEXT))
    palette.setColor(QPalette.ColorRole.Highlight, QColor(ON_ACCENT))
    palette.setColor(QPalette.ColorRole.HighlightedText, QColor("#FFFFFF"))
    palette.setColor(QPalette.ColorRole.ToolTipBase, QColor("#18222F"))
    palette.setColor(QPalette.ColorRole.ToolTipText, QColor(TEXT))
    palette.setColor(QPalette.ColorRole.PlaceholderText, QColor("#5E6E82"))
    palette.setColor(QPalette.ColorRole.Link, QColor(ON_ACCENT))
    app.setPalette(palette)


def _pick_font() -> QFont:
    families = set(QFontDatabase.families())
    for name in (FONT_FAMILY, "Inter", "Segoe UI", "Arial"):
        if name in families:
            font = QFont(name)
            font.setPixelSize(13)
            return font
    font = QFont()
    font.setPixelSize(13)
    return font


def create_application(argv: list[str] | None = None) -> QApplication:
    argv = list(argv if argv is not None else sys.argv)
    os.chdir(APP_ROOT)
    app = QApplication.instance()
    if app is None:
        app = QApplication(argv)
    assert isinstance(app, QApplication)
    app.setApplicationName(APP_NAME)
    app.setApplicationDisplayName(__app_name__)
    app.setOrganizationName(ORG_NAME)
    app.setApplicationVersion(__version__)
    app.setStyle("Fusion")
    _apply_dark_palette(app)
    app.setFont(_pick_font())
    app.setStyleSheet(build_stylesheet())
    icon = QIcon(str(resource_path("assets/icon.ico")))
    if icon.isNull():
        icon = QIcon(make_app_icon(128))
    app.setWindowIcon(icon)
    return app


def _run_self_test(argv: list[str]) -> int:
    """Служебная самопроверка собранного .exe: ресурсы, движок, звуки, скины, настройки."""
    import json
    import tempfile
    import time

    from PyQt6.QtCore import QEventLoop, QTimer

    from .board import board_texture_source
    from .config import (
        ASSETS_DIR,
        BOARDS_DIR,
        ENGINE_DIR,
        PIECES_DIR,
        SOUNDS_DIR,
        default_engine_path,
        is_frozen,
        resource_path,
        save_settings,
        settings_path,
    )
    from .pieces import piece_pixmap
    from .resources import SoundManager
    from .theme import BOARD_THEMES, PIECE_STYLES

    report_path = None
    if "--self-test-report" in argv:
        try:
            idx = argv.index("--self-test-report")
            report_path = Path(argv[idx + 1])
        except (ValueError, IndexError):
            report_path = None
    if report_path is None:
        env_report = os.environ.get("GAMBIT_SELF_TEST_REPORT", "").strip()
        report_path = Path(env_report) if env_report else Path(tempfile.gettempdir()) / "gambit_selftest_report.json"

    app = create_application(["GambitChess", "--self-test"])
    settings = load_settings()

    def pump(ms: int) -> None:
        loop = QEventLoop()
        QTimer.singleShot(ms, loop.quit)
        loop.exec()

    window = MainWindow(settings)
    window.show()
    deadline = time.monotonic() + 25.0
    while time.monotonic() < deadline:
        pump(60)
        if window.analysis_state != "starting" and window.play_state != "starting":
            break

    sound_files = sorted(p.name for p in SOUNDS_DIR.glob("*.mp3")) if SOUNDS_DIR.is_dir() else []
    sounds = SoundManager(window, enabled=True)
    report: dict = {
        "frozen": is_frozen(),
        "executable": sys.executable,
        "meipass": getattr(sys, "_MEIPASS", ""),
        "app_root": str(APP_ROOT),
        "assets_dir": str(ASSETS_DIR),
        "assets_exists": ASSETS_DIR.is_dir(),
        "sounds_dir": str(SOUNDS_DIR),
        "sound_files": sound_files,
        "sounds_loaded": sorted(sounds._players.keys()),
        "engine_dir": str(ENGINE_DIR),
        "engine_resource_exists": resource_path("engine/stockfish.exe").is_file(),
        "engine_path": default_engine_path(),
        "engine_exists": bool(default_engine_path()) and Path(default_engine_path()).is_file(),
        "analysis_state": window.analysis_state,
        "play_state": window.play_state,
        "analysis_error": getattr(window, "analysis_error", ""),
        "play_error": getattr(window, "play_error", ""),
        "pieces_dir": str(PIECES_DIR),
        "pieces_dir_exists": PIECES_DIR.is_dir(),
        "piece_sets": sorted(p.name for p in PIECES_DIR.iterdir() if p.is_dir()) if PIECES_DIR.is_dir() else [],
        "boards_dir": str(BOARDS_DIR),
        "boards_dir_exists": BOARDS_DIR.is_dir(),
        "board_files": sorted(p.name for p in BOARDS_DIR.glob("*.png")) if BOARDS_DIR.is_dir() else [],
        "board_textures_ok": all(
            board_texture_source(theme.image) is not None for theme in BOARD_THEMES if theme.image
        ),
        "piece_styles": {},
        "settings_path": str(settings_path()),
        "settings_roundtrip": False,
    }
    for style in PIECE_STYLES:
        pm = piece_pixmap("N", 64, 1.0, style.id)
        window.board_area.board.set_piece_style(style.id)
        board_pm = window.board_area.board.grab()
        report["piece_styles"][style.id] = {
            "piece": not pm.isNull() and pm.width() > 0,
            "board": not board_pm.isNull() and board_pm.width() > 0,
        }
    window.board_area.board.set_piece_style(settings.piece_style)
    save_settings(settings)
    reloaded = load_settings()
    report["settings_roundtrip"] = (
        reloaded.elo == settings.elo
        and reloaded.board_theme == settings.board_theme
        and reloaded.piece_style == settings.piece_style
        and reloaded.sound == settings.sound
        and Path(reloaded.engine_path).is_file()
    )
    report["settings_file_created"] = settings_path().is_file()

    ok = bool(
        report["assets_exists"]
        and report["pieces_dir_exists"]
        and len(report["piece_sets"]) >= 40
        and report["boards_dir_exists"]
        and len(report["board_files"]) >= 37
        and report["board_textures_ok"]
        and len(sound_files) >= len(SoundManager.FILES)
        and len(report["sounds_loaded"]) == len(SoundManager.FILES)
        and report["engine_resource_exists"]
        and report["engine_exists"]
        and report["analysis_state"] == "ready"
        and report["play_state"] == "ready"
        and all(v["piece"] and v["board"] for v in report["piece_styles"].values())
        and report["settings_roundtrip"]
        and report["settings_file_created"]
    )
    report["ok"] = ok
    try:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        pass
    window.close()
    pump(150)
    return 0 if ok else 1


def run(argv: list[str] | None = None) -> int:
    args = list(argv if argv is not None else sys.argv)
    if "--self-test" in args:
        return _run_self_test(args)
    app = create_application(args)
    window = MainWindow(load_settings())
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(run())
