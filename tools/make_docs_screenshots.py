"""Генерация скриншотов для README (docs/screenshot-play.png и docs/screenshot-review.png).

Запуск (на нативной платформе Windows, чтобы использовались системные шрифты):
    .venv\\Scripts\\python.exe tools\\make_docs_screenshots.py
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

os.environ.pop("QT_QPA_PLATFORM", None)
os.environ["CHESS_NO_SOUND"] = "1"
os.environ["GAMBIT_SETTINGS_INI"] = str(Path(tempfile.gettempdir()) / "gambit_docs_settings.ini")

import chess  # noqa: E402
from PyQt6.QtCore import QEventLoop, QTimer  # noqa: E402

from gambit.app import create_application  # noqa: E402
import gambit.main_window as mw  # noqa: E402
from gambit.config import AppSettings, default_engine_path  # noqa: E402
from gambit.dialogs import SettingsDialog  # noqa: E402
from gambit.main_window import MainWindow  # noqa: E402

mw.LIVE_TIME_LIMIT = 0.5
mw.NAV_TIME_LIMIT = 0.4
mw.BATCH_TIME_LIMIT = 0.2
mw.ENGINE_MOVE_TIME = 0.35

MINI_PGN = """[Event "Мини-партия"]
[Site "?"]
[Date "2026.01.01"]
[White "Игрок А"]
[Black "Игрок Б"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4
8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 Bxa1 11. Bxf7+ Kf8 12. Bg5 Ne7 1-0
"""

DOCS = ROOT / "docs"
DOCS.mkdir(exist_ok=True)

app = create_application([])


def pump(ms: int = 40) -> None:
    loop = QEventLoop()
    QTimer.singleShot(ms, loop.quit)
    loop.exec()
    app.processEvents()


def wait(cond, timeout: float = 60.0) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        app.processEvents()
        if cond():
            return True
        pump(30)
    return bool(cond())


settings = AppSettings(
    engine_path=default_engine_path(),
    depth=10,
    threads=2,
    hash_mb=128,
    sound=False,
    arrows=True,
    elo=1800,
    human_color="white",
)
win = MainWindow(settings)
win.resize(1420, 900)
win.show()
pump(80)
if not wait(lambda: win.analysis_state == "ready" and win.play_state == "ready", 30):
    raise SystemExit("Stockfish не запустился")

# --- Пометки правой кнопкой мыши и тема «Орех» -------------------------------
board_widget = win.board_area.board
board_widget.set_theme("walnut")
board_widget.toggle_user_highlight(chess.D5)
board_widget.toggle_user_highlight(chess.F6)
board_widget.toggle_user_arrow(chess.E2, chess.E4)
board_widget.toggle_user_arrow(chess.G1, chess.F3)
pump(180)
marks_path = DOCS / "screenshot-marks.png"
print(
    "marks:",
    win.grab().save(str(marks_path)),
    marks_path.name,
    sorted(board_widget.user_highlights),
    board_widget.user_arrows,
)

# --- Настройки: карточки выбора темы доски ------------------------------------
sdlg = SettingsDialog(win.settings, win)
sdlg.select_theme("walnut")
sdlg.show()
pump(200)
settings_path = DOCS / "screenshot-settings.png"
print(
    "settings:",
    sdlg.grab().save(str(settings_path)),
    settings_path.name,
    sdlg.size().width(),
    sdlg.size().height(),
)
sdlg.close()
pump(80)
win._apply_board_theme("classic")
board_widget.clear_user_marks()
pump(100)

# --- Игра: 1. e4 (лучший ход) + ответ Stockfish -----------------------------
board = win.play.board()
e4 = chess.Move.from_uci("e2e4")
if e4 not in board.legal_moves:
    raise SystemExit("Некорректная стартовая позиция")
win._on_human_move(e4)
if not wait(lambda: len(win.play.records) >= 2 and not win.play.thinking, 20):
    raise SystemExit("Stockfish не ответил")
wait(
    lambda: all(r.classification is not None for r in win.play.records[:2])
    and win.cache.get(win._current_fen()) is not None,
    15,
)
pump(250)
play_path = DOCS / "screenshot-play.png"
print(
    "play:",
    win.grab().save(str(play_path)),
    play_path.name,
    [(r.san, r.classification) for r in win.play.records],
    "hints hidden:",
    win.board_area.eval_bar.isHidden(),
    win.lines_card.isHidden(),
    win.class_card.isHidden(),
)

# --- Разбор: мини-партия, ход 18 (Bxc3 — неточность) -------------------------
if not win._on_pgn_text(MINI_PGN):
    raise SystemExit("PGN не загрузился")
if not wait(lambda: not win.review.batch_running and win.review.batch_total > 0, 90):
    raise SystemExit("Пакетный анализ не завершился")
win._review_goto(18)
pump(100)
wait(lambda: win.review.records[17].classification is not None, 10)
pump(3300)  # ждём, пока скроется всплывающее уведомление
review_path = DOCS / "screenshot-review.png"
print(
    "review:",
    win.grab().save(str(review_path)),
    review_path.name,
    win.review.records[17].san,
    win.review.records[17].classification,
    win.review.records[17].cpl,
    "toast:",
    win.toast.isVisible(),
)

win.close()
pump(200)
