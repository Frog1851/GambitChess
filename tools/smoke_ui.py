"""Дымовой прогон интерфейса с сохранением скриншотов ключевых состояний.

Запуск:
    .venv\\Scripts\\python.exe tools\\smoke_ui.py [--fast] [--out DIR]

По умолчанию окно показывается на экране (нативная платформа Windows, системные
шрифты). Для запуска без показа окна задайте переменную окружения GAMBIT_OFFSCREEN=1
(платформа offscreen; учтите, что в ней Qt не видит системных шрифтов).
Сохраняет скриншоты в C:\\Temp\\opencode\\shots (или --out).
"""
from __future__ import annotations

import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

FAST = "--fast" in sys.argv
OUT = Path(r"C:\Temp\opencode\shots")
for i, arg in enumerate(sys.argv):
    if arg == "--out" and i + 1 < len(sys.argv):
        OUT = Path(sys.argv[i + 1])
OUT.mkdir(parents=True, exist_ok=True)

if os.environ.get("GAMBIT_OFFSCREEN") == "1":
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
else:
    os.environ.pop("QT_QPA_PLATFORM", None)
os.environ["CHESS_NO_SOUND"] = "1"
ini = Path(tempfile.gettempdir()) / "gambit_smoke_settings.ini"
if ini.exists():
    ini.unlink()
os.environ["GAMBIT_SETTINGS_INI"] = str(ini)

import chess  # noqa: E402
from PyQt6.QtCore import QEventLoop, QTimer  # noqa: E402

from gambit.app import create_application  # noqa: E402
import gambit.main_window as mw  # noqa: E402
from gambit.config import load_settings  # noqa: E402
from gambit.dialogs import PgnDialog, SettingsDialog  # noqa: E402
from gambit.main_window import MainWindow  # noqa: E402
from gambit.pgn import parse_pgn_text  # noqa: E402

if FAST:
    mw.LIVE_TIME_LIMIT = 0.45
    mw.NAV_TIME_LIMIT = 0.35
    mw.BATCH_TIME_LIMIT = 0.2
    mw.ENGINE_MOVE_TIME = 0.35


def pump(ms: int = 60) -> None:
    loop = QEventLoop()
    QTimer.singleShot(ms, loop.quit)
    loop.exec()
    app.processEvents()


def wait_until(cond, timeout: float = 20.0, label: str = "") -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        app.processEvents()
        if cond():
            return True
        pump(40)
    print(f"TIMEOUT waiting for {label}")
    return False


def shot(name: str, window: MainWindow) -> None:
    app.processEvents()
    pump(80)
    path = OUT / f"{name}.png"
    window.grab().save(str(path))
    print("saved", path, window.size().width(), window.size().height())


app = create_application([])

settings = load_settings()
if FAST:
    settings.depth = 10
window = MainWindow(settings)
window.resize(1420, 900)
window.show()
pump(100)
window.play_card.new_btn.click()
wait_until(lambda: not window._intro_animating, timeout=3, label="start intro")

ok_ready = wait_until(
    lambda: window.analysis_state == "ready" and window.play_state == "ready",
    timeout=25,
    label="engine ready",
)
print("ready:", ok_ready, window.analysis_state, window.play_state, window.analysis_info)
wait_until(lambda: window.cache.get(chess.STARTING_FEN) is not None, timeout=12, label="start eval")
# В активной партии подсказки движка скрыты.
print(
    "play hints hidden:",
    window.board_area.eval_bar.isHidden(),
    window.lines_card.isHidden(),
    window.class_card.isHidden(),
    window.board_area.board._arrows == [],
    not window.moves_card._marks_visible,
)
shot("01_play_start", window)

# --- Ход человека: e2e4 -----------------------------------------------------
window._on_human_move(chess.Move.from_uci("e2e4"))
print("after e4: thinking", window.play.thinking, "records", len(window.play.records))
wait_until(
    lambda: len(window.play.records) >= 2 and not window.play.thinking,
    timeout=15,
    label="engine reply",
)
print("moves:", [r.san for r in window.play.records])
wait_until(
    lambda: window.play.records[0].classification is not None,
    timeout=15,
    label="first classification",
)
print(
    "classification:",
    [(r.san, r.classification, r.cpl) for r in window.play.records],
)
shot("02_play_after_moves", window)

# --- Пометки правой кнопкой мыши и тема «Орех» ---------------------------------
board = window.board_area.board
board.set_theme("walnut")
board.toggle_user_highlight(chess.E4)
board.toggle_user_highlight(chess.D5)
board.toggle_user_arrow(chess.G1, chess.F3)
board.toggle_user_arrow(chess.D2, chess.D4)
pump(80)
shot("02b_play_marks_walnut", board)
print("user marks:", sorted(board.user_highlights), board.user_arrows)
board.clear_user_marks()
board.set_theme(window.settings.board_theme)
window.board_area.board.clear_user_marks()
pump(60)

# --- Разбор: пустое состояние -------------------------------------------------
window._set_mode("review")
pump(120)
shot("03_review_empty", window)

# --- Разбор: загрузка PGN -----------------------------------------------------
pgn = """[Event "Мини-партия"]
[Site "?"]
[Date "2026.01.01"]
[White "Игрок А"]
[Black "Игрок Б"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4
8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 Bxa1 11. Bxf7+ Kf8 12. Bg5 Ne7 1-0
"""
parsed = parse_pgn_text(pgn)
assert window._apply_parsed_game(parsed)
pump(150)
shot("04_review_loaded_start", window)

# Перейти к ходу 6... (индекс 12) и дождаться оценки хода.
window._review_goto(12)
wait_until(
    lambda: window.review.records[11].classification is not None,
    timeout=20,
    label="classification of move 12",
)
pump(100)
shot("05_review_nav_move12", window)

# Дождаться завершения пакетного анализа.
wait_until(lambda: not window.review.batch_running, timeout=90, label="batch finished")
pump(150)
print(
    "review moves:",
    [(r.san, r.classification, r.cpl) for r in window.review.records],
)
shot("06_review_analyzed_end", window)

window._review_goto(1)
pump(180)
shot("07_review_move1", window)

# --- Диалоги -------------------------------------------------------------------
dlg = PgnDialog(window, initial_text=pgn)
dlg.show()
pump(120)
dlg.grab().save(str(OUT / "08_dialog_pgn.png"))
print("saved", OUT / "08_dialog_pgn.png")
dlg._try_load()
print("pgn dialog parsed:", dlg.parsed is not None, dlg.result())
dlg.close()

sdlg = SettingsDialog(window.settings, window)
sdlg.show()
pump(160)
sdlg.grab().save(str(OUT / "09_dialog_settings.png"))
print(
    "saved",
    OUT / "09_dialog_settings.png",
    "size",
    sdlg.size().width(),
    sdlg.size().height(),
    "themes",
    list(sdlg.theme_options),
)
sdlg.close()

# --- Маленькое окно -------------------------------------------------------------
window.resize(1120, 680)
pump(200)
shot("10_review_small", window)
window._set_mode("play")
pump(200)
shot("11_play_small", window)

# --- Возврат в игру: баннер результата -----------------------------------------
window.resize(1420, 900)
pump(120)
if window.mode != "play":
    window._set_mode("play")
pump(100)
print(
    "hints hidden before resign:",
    window.board_area.eval_bar.isHidden(),
    window.lines_card.isHidden(),
    window.class_card.isHidden(),
)
window._on_resign()
pump(300)
wait_until(lambda: window.cache.get(window._current_fen()) is not None, timeout=10, label="post-game eval")
pump(100)
print(
    "hints visible after resign:",
    window.board_area.eval_bar.isVisible(),
    window.lines_card.isVisible(),
    window.class_card.isVisible(),
    bool(window.board_area.board._arrows),
    window.moves_card._marks_visible,
)
shot("12_play_resigned", window)

print("DONE")
window.close()
pump(200)
