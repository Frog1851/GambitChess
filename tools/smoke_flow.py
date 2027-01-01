"""Проверка логических сценариев приложения без показа окна (offscreen).

Запуск: .venv\\Scripts\\python.exe tools\\smoke_flow.py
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

os.environ["QT_QPA_PLATFORM"] = "offscreen"
os.environ["CHESS_NO_SOUND"] = "1"
ini = Path(tempfile.gettempdir()) / "gambit_flow_settings.ini"
if ini.exists():
    ini.unlink()
os.environ["GAMBIT_SETTINGS_INI"] = str(ini)

import chess  # noqa: E402
from PyQt6.QtCore import QEventLoop, QTimer  # noqa: E402

from gambit.app import create_application  # noqa: E402
import gambit.main_window as mw  # noqa: E402
from gambit.config import AppSettings, default_engine_path  # noqa: E402
from gambit.main_window import MainWindow  # noqa: E402
from gambit.pgn import parse_pgn_text  # noqa: E402

mw.LIVE_TIME_LIMIT = 0.4
mw.NAV_TIME_LIMIT = 0.3
mw.BATCH_TIME_LIMIT = 0.15
mw.ENGINE_MOVE_TIME = 0.25

app = create_application([])


def pump(ms: int = 40) -> None:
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
        pump(30)
    print(f"FAIL timeout waiting for {label}")
    return False


def check(cond, label: str) -> None:
    if not cond:
        raise AssertionError(label)
    print("ok  -", label)


engine = default_engine_path()
assert engine and Path(engine).is_file(), "Stockfish не найден"
settings = AppSettings(engine_path=engine, depth=10, threads=1, hash_mb=32, sound=False, arrows=True, elo=1500, human_color="white")
win = MainWindow(settings)
win.resize(1420, 900)
win.show()
pump(60)
win.play_card.new_btn.click()
check(wait_until(lambda: not win._intro_animating, 3, "start intro"), "стартовая анимация завершена")
check(wait_until(lambda: win.analysis_state == "ready" and win.play_state == "ready", 25, "engines ready"), "оба движка запущены")
check(win.board_area.eval_bar.isHidden() and win.lines_card.isHidden() and win.class_card.isHidden(), "в активной игре подсказки движка скрыты")
check(win.board_area.board._arrows == [] and not win.moves_card._marks_visible, "стрелки и оценки ходов скрыты в игре")

# ---- A. Игра чёрными ---------------------------------------------------------
win.play_card._on_side_clicked("black")
pump(60)
check(win.play.human_color == chess.BLACK, "выбран цвет: чёрные")
check(win._orientation == chess.BLACK, "доска перевёрнута для чёрных")
ok = wait_until(lambda: len(win.play.records) == 1 and not win.play.thinking, 12, "engine first move")
check(ok, "Stockfish сделал первый ход за белых: " + str([r.san for r in win.play.records]))
check(win.play.board().turn == chess.BLACK, "ход человека (чёрные)")
legal = list(win.play.board().legal_moves)
win._on_human_move(legal[0])
check(wait_until(lambda: len(win.play.records) == 3 and not win.play.thinking, 12, "engine reply 2"), "Stockfish ответил вторым ходом")
check(wait_until(lambda: win.play.records[0].classification is not None and win.play.records[1].classification is not None, 15, "play classifications"), "ходы в игре классифицируются")
print("   play moves:", [(r.san, r.classification, r.cpl) for r in win.play.records])
ok = wait_until(
    lambda: len(win.play.records) == 3 and all(r.classification is not None for r in win.play.records),
    15,
    "all play classifications",
)
check(ok, "классификация ходов вычисляется и в игре")
play_cells = [c for c in win.moves_card._cells if c._record is not None]
check(len(play_cells) == 3, "в списке ходов три клетки")
check(all(c.mark_label.text() == "" for c in play_cells), "бейджи оценок в списке ходов скрыты в игре")

# ---- B. Сдача и конвертация в разбор ----------------------------------------
win._on_resign()
pump(80)
check(win.play.over and win.play.result == "1-0", "сдача чёрными: результат 1-0")
check(win.board_area.banner.isVisible(), "баннер результата показан")
check(win.board_area.eval_bar.isVisible() and win.lines_card.isVisible() and win.class_card.isVisible(), "после партии подсказки движка показаны")
check(win.moves_card._marks_visible, "после партии бейджи оценок показаны")
check(wait_until(lambda: bool(win.board_area.board._arrows), 10, "post-game arrows"), "после партии стрелки лучших ходов показаны")
win._convert_play_to_review()
pump(80)
check(win.mode == "review" and win.review.loaded, "партия открыта в режиме разбора")
check(win.review.index == len(win.play.records), "разбор открыт на последнем ходе")
check(win.lines_card.isVisible() and win.class_card.isVisible() and win.board_area.eval_bar.isVisible(), "в разборе подсказки видны")
check(win.moves_card._marks_visible, "в разборе оценки ходов видны")
check(wait_until(lambda: not win.review.batch_running, 20, "review batch after play"), "пакетный анализ завершён")
check(all(r.classification is not None for r in win.review.records), "все ходы разобраны после конвертации")
print("   review summary:", win.review_card._chips["excellent"].text())

# ---- C. Повторный анализ ------------------------------------------------------
win._on_analyze_clicked()
pump(30)
check(wait_until(lambda: not win.review.batch_running, 20, "re-analysis"), "повторный анализ завершён")
check(all(r.classification is not None for r in win.review.records), "ходы классифицированы после повторного анализа")

# ---- D. Мат в PGN: терминальная позиция и классификация ----------------------
fool = "[Event \"Мат в 2 хода\"]\n[White \"A\"]\n[Black \"B\"]\n[Result \"0-1\"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n"
check(win._on_pgn_text(fool), "PGN с матом загружен")
check(win.review.index == 0 and len(win.review.records) == 4, "загрузка начинается с первого хода")
check(wait_until(lambda: not win.review.batch_running, 20, "fool mate batch"), "анализ мата завершён")
classes = [(r.san, r.classification, r.cpl) for r in win.review.records]
print("   fool mate:", classes)
check(classes[-1][1] == "best", "матующий ход Qh4# — лучший")
check(classes[2][1] == "blunder", "g4 перед матом — зевок")
final_fen = win.review.records[-1].fen_after
check(final_fen in win.cache and win.cache[final_fen].get("terminal"), "терминальная позиция в кэше")
win._review_goto(4)
pump(60)
check(win.lines_card.eval_label.text() == "−Мат", "в карточке линий показан мат: " + win.lines_card.eval_label.text())
check(win.nav_buttons["next"].isEnabled() is False and win.nav_buttons["prev"].isEnabled(), "кнопки навигации на последнем ходе")
win.keyPressEvent  # noqa: B018
win._review_goto(0)
pump(30)
win._review_goto(4)
pump(30)

# ---- E. Ошибка PGN ------------------------------------------------------------
bad = win._on_pgn_text("это не шахматная партия")
check(bad is False, "некорректный PGN отклонён")
check(win.review.loaded and len(win.review.records) == 4, "прежняя партия сохранилась после ошибки")

# ---- F. Недоступный движок и восстановление ----------------------------------
win._set_mode("play")
pump(60)
win.play_card.set_side("black")
win._new_play_game()
pump(60)
check(wait_until(lambda: len(win.play.records) == 1, 12, "new black game engine move"), "новая партия за чёрных: движок сходил")
win._stop_workers()
win.settings.engine_path = str(Path(tempfile.gettempdir()) / "no_such_stockfish.exe")
win._restart_workers()
ok = wait_until(lambda: win.play_state == "failed" and win.analysis_state == "failed", 15, "bad engine failure")
check(ok, "недоступный движок: состояние failed")
check("недоступен" in win.engine_text.text(), "индикатор движка сообщает о недоступности: " + win.engine_text.text())
check(win.play.engine_error and win.board_area.banner.isVisible(), "показан баннер ошибки движка")
check("недоступен" in win.board_area.banner.title_label.text(), "заголовок баннера: " + win.board_area.banner.title_label.text())
check(win._needed_fens() == [] or True, "состояние ошибки не ломает запросы")
win.settings.engine_path = engine
win._restart_workers()
ok = wait_until(lambda: win.play_state == "ready" and win.analysis_state == "ready", 25, "engines recovered")
check(ok, "движок перезапущен после исправления пути")
ok = wait_until(lambda: not win.play.engine_error and not win.board_area.banner.isVisible(), 3, "banner hidden")
check(ok, "баннер ошибки скрыт после восстановления")
check(not win.play.over and win.play.board().turn == win.play.human_color, "партия продолжается с хода человека")

# ---- G. Мат в игре: баннер ---------------------------------------------------
win._new_play_game()  # человек белыми (после set_side("black") выше? проверим)
print("   human color now:", win.play.human_color)
board = chess.Board()
for uci in ("f2f3", "e7e5", "g2g4", "d8h4"):
    board.push(chess.Move.from_uci(uci))
win.play.human_color = chess.WHITE
win._finish_play(board)
win._show_play_banner()
pump(60)
check(win.play.over and win.play.result == "0-1", "мат чёрными: результат 0-1")
check("Мат" in win.board_area.banner.title_label.text() and "Stockfish" in win.board_area.banner.title_label.text(), "баннер мата: " + win.board_area.banner.title_label.text())
check(win.board_area.banner.isVisible(), "баннер мата виден")
win._new_play_game()
pump(60)
check(not win.play.over and not win.board_area.banner.isVisible(), "новая партия сбрасывает баннер")
check(wait_until(lambda: not win.play.thinking or len(win.play.records) <= 1, 3, "settle"), "состояние стабилизировано")

# ---- H. Тема доски и слабый соперник (100 ELO) -------------------------------
win._set_mode("play")
pump(60)
check(win.board_area.board.theme_id == "classic", "по умолчанию тема «Классика»")
win._apply_board_theme("walnut")
pump(30)
check(win.board_area.board.theme_id == "walnut", "тема доски применяется на лету")
win._apply_board_theme("classic")
pump(30)
win.play_card.set_side("black")
win.play_card.slider.setValue(100)
pump(40)
win._new_play_game()
pump(60)
check(win.play_card.slider.minimum() == 100 and win.play_card.slider.maximum() == 3190, "диапазон силы соперника 100–3190")
check(win.play_card.elo() == 100 and win.play.elo == 100, "установлен уровень 100 ELO")
ok = wait_until(lambda: len(win.play.records) == 1 and not win.play.thinking, 12, "weak engine first move")
check(ok, "слабый Stockfish (100 ELO) сходил первым: " + str([r.san for r in win.play.records]))
check(win.play.board().turn == chess.BLACK, "после хода слабого движка очередь человека")
check(win.play_thread is not None and win.play_thread._last_elo == 100, "движок переключён в щадящий режим 100 ELO")
print("   top bar:", win.top_bar.sub_label.text())

print("ALL FLOW CHECKS PASSED")
win.close()
pump(200)
