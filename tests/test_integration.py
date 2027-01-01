"""Интеграционные тесты: окно, доска, движок, разбор PGN, диалоги."""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

os.environ["QT_QPA_PLATFORM"] = "offscreen"
os.environ["CHESS_NO_SOUND"] = "1"

import chess  # noqa: E402
from PyQt6.QtCore import QEventLoop, QPoint, QTimer, Qt  # noqa: E402
from PyQt6.QtTest import QTest  # noqa: E402
from PyQt6.QtWidgets import QApplication  # noqa: E402

from gambit.app import create_application  # noqa: E402
import gambit.main_window as mw  # noqa: E402
from gambit.config import AppSettings, default_engine_path, load_settings  # noqa: E402
from gambit.dialogs import PgnDialog, PromotionDialog, SettingsDialog  # noqa: E402
from gambit.main_window import MainWindow  # noqa: E402

FOOLS_MATE_PGN = """[Event "Мат в 2 хода"]
[White "A"]
[Black "B"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
"""

MINI_PGN = """[Event "Мини-партия"]
[Site "?"]
[Date "2026.01.01"]
[White "Игрок А"]
[Black "Игрок Б"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4
8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 Bxa1 11. Bxf7+ Kf8 12. Bg5 Ne7 1-0
"""


class IntegrationTest(unittest.TestCase):
    app: QApplication
    win: MainWindow
    engine: str

    # ---- инфраструктура -----------------------------------------------------
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.mkdtemp(prefix="gambit_test_")
        os.environ["GAMBIT_SETTINGS_INI"] = str(Path(cls.tmp) / "settings.ini")
        mw.LIVE_TIME_LIMIT = 0.4
        mw.NAV_TIME_LIMIT = 0.3
        mw.BATCH_TIME_LIMIT = 0.15
        mw.ENGINE_MOVE_TIME = 0.25
        cls.engine = default_engine_path()
        if not cls.engine or not Path(cls.engine).is_file():
            raise unittest.SkipTest("Stockfish не найден в engine/")
        cls.app = create_application([])
        settings = AppSettings(
            engine_path=cls.engine,
            depth=10,
            threads=1,
            hash_mb=32,
            sound=False,
            arrows=True,
            elo=1500,
            human_color="white",
        )
        cls.win = MainWindow(settings)
        cls.win.resize(1420, 900)
        cls.win.show()
        cls.pump(80)
        # Стартовый экран: запускаем первую партию, чтобы перейти в обычный игровой режим.
        cls.win.play_card.new_btn.click()
        cls.wait(lambda: not cls.win._intro_animating, 3.0)
        cls.pump(80)

    @classmethod
    def tearDownClass(cls) -> None:
        try:
            cls.win.close()
            cls.pump(150)
        finally:
            shutil.rmtree(cls.tmp, ignore_errors=True)

    @classmethod
    def pump(cls, ms: int = 40) -> None:
        loop = QEventLoop()
        QTimer.singleShot(ms, loop.quit)
        loop.exec()
        cls.app.processEvents()

    @classmethod
    def wait(cls, cond, timeout: float = 20.0) -> bool:
        deadline = time.time() + timeout
        while time.time() < deadline:
            cls.app.processEvents()
            if cond():
                return True
            cls.pump(25)
        return bool(cond())

    def _click_square(self, square: int) -> None:
        board_widget = self.win.board_area.board
        center = board_widget._square_rect(square).center()
        QTest.mouseClick(
            board_widget,
            Qt.MouseButton.LeftButton,
            Qt.KeyboardModifier.NoModifier,
            QPoint(int(round(center.x())), int(round(center.y()))),
        )
        self.pump(20)

    def _wait_human_turn(self, timeout: float = 15.0) -> None:
        play = self.win.play
        ok = self.wait(
            lambda: not play.thinking and not play.over and play.board().turn == play.human_color,
            timeout,
        )
        self.assertTrue(ok, "не дождались хода человека")

    # ---- 1. Запуск движков --------------------------------------------------
    def test_01_engines_ready(self) -> None:
        win = self.win
        ok = self.wait(lambda: win.analysis_state == "ready" and win.play_state == "ready", 30)
        self.assertTrue(ok, f"движки не запустились: {win.analysis_state}/{win.play_state} {win.analysis_error} {win.play_error}")
        self.assertIn("готов", win.engine_text.text())
        self.assertEqual(win.windowTitle(), "GambitChess — шахматы со Stockfish")
        self.assertEqual(win.play_card.slider.minimum(), 100)
        self.assertEqual(win.play_card.slider.maximum(), 3190)
        self.assertTrue(win.board_area.board._interactive, "в начале партии доска должна принимать ход человека")
        self.assertEqual(win.mode, "play")
        ok = self.wait(lambda: win.cache.get(chess.STARTING_FEN) is not None, 12)
        self.assertTrue(ok, "нет стартовой оценки позиции")
        # В активной игре против Stockfish все подсказки движка скрыты.
        self.assertFalse(win.board_area.eval_bar.isVisible(), "шкала оценки скрыта в игре")
        self.assertFalse(win.lines_card.isVisible(), "карточка линий скрыта в игре")
        self.assertFalse(win.class_card.isVisible(), "карточка оценки хода скрыта в игре")
        self.assertEqual(win.board_area.board._arrows, [], "стрелки движка скрыты в игре")
        self.assertEqual(win.board_area.board.theme_id, "classic")

    # ---- 2. Ходы мышью и ответ движка ---------------------------------------
    def test_02_click_move_and_engine_reply(self) -> None:
        win = self.win
        self._wait_human_turn()
        self._click_square(chess.E2)
        self.assertEqual(win.board_area.board.selected_square, chess.E2)
        self.assertIn(chess.E4, win.board_area.board.legal_targets)
        self._click_square(chess.E4)
        self.assertEqual(len(win.play.records), 1)
        self.assertEqual(win.play.records[0].san, "e4")
        self.assertTrue(win.play.thinking, "после хода человека движок должен думать")
        self.assertFalse(win.board_area.board._interactive, "пока движок думает, ходы человека запрещены")

        ok = self.wait(lambda: len(win.play.records) == 2 and not win.play.thinking, 15)
        self.assertTrue(ok, "Stockfish не ответил")
        self.assertEqual(win.play.board().turn, win.play.human_color)
        self.assertEqual(win.play.records[-1].move.from_square in range(64), True)

        ok = self.wait(lambda: all(r.classification is not None for r in win.play.records), 15)
        self.assertTrue(ok, f"ходы не классифицированы: {[(r.san, r.classification) for r in win.play.records]}")
        self.assertTrue(win.board_area.board._interactive, "после ответа движка снова ход человека")
        self.assertIn("ход", win.moves_card.count_label.text())
        # Оценки посчитаны, но в активной игре не показываются.
        self.assertTrue(win.class_card.isHidden())
        self.assertTrue(win.lines_card.isHidden())
        self.assertTrue(win.board_area.eval_bar.isHidden())
        self.assertEqual(win.board_area.board._arrows, [])
        marked_cells = [c for c in win.moves_card._cells if c._record is not None]
        self.assertEqual(len(marked_cells), 2)
        self.assertTrue(all(c._record.classification is not None for c in marked_cells))
        self.assertTrue(all(c.mark_label.text() == "" for c in marked_cells), "бейджи ходов скрыты в активной игре")

        # Переворот доски кнопкой и клавишей F.
        before = win._orientation
        win.flip_btn.click()
        self.assertNotEqual(win._orientation, before)
        self.assertEqual(win._orientation, win.board_area.board._orientation)
        win.flip_btn.click()
        self.assertEqual(win._orientation, before)
        QTest.keyClick(win, Qt.Key.Key_F)
        self.assertNotEqual(win._orientation, before)
        QTest.keyClick(win, Qt.Key.Key_F)
        self.assertEqual(win._orientation, before)

    # ---- 3. Сдача, конвертация в разбор, навигация --------------------------
    def test_03_resign_convert_and_navigate(self) -> None:
        win = self.win
        self._wait_human_turn()
        win._on_resign()
        self.pump(60)
        self.assertTrue(win.play.over)
        self.assertEqual(win.play.result, "0-1")
        self.assertEqual(win.play.result_kind, "lose")
        self.assertTrue(win.board_area.banner.isVisible())
        self.assertIn("сдались", win.board_area.banner.title_label.text().lower())
        self.assertEqual(win.play_card.secondary_btn.text(), "Разобрать")
        self.assertFalse(win.board_area.board._interactive, "после конца партии доска неактивна")
        # После окончания партии подсказки движка становятся видимыми.
        self.assertTrue(win.board_area.eval_bar.isVisible(), "после партии шкала оценки видна")
        self.assertTrue(win.lines_card.isVisible(), "после партии линии Stockfish видны")
        self.assertTrue(win.class_card.isVisible(), "после партии оценка хода видна")
        ok = self.wait(lambda: win.lines_card.eval_label.text() != "—", 10)
        self.assertTrue(ok, "после партии должна отобразиться оценка позиции")
        self.assertTrue(win.board_area.board._arrows, "после партии стрелки лучших ходов видны")
        self.assertTrue(
            any(c.mark_label.text() for c in win.moves_card._cells if c._record is not None),
            "после партии бейджи оценок в списке ходов видны",
        )

        win.play_card.secondary_btn.click()
        self.pump(80)
        self.assertEqual(win.mode, "review")
        self.assertTrue(win.review.loaded)
        self.assertEqual(win.review.index, len(win.play.records))
        self.assertTrue(win.nav_bar.isVisible())
        self.assertFalse(win.play_card.isVisible())
        self.assertTrue(win.review_card.isVisible())
        self.assertTrue(win.lines_card.isVisible(), "в разборе линии Stockfish видны")
        self.assertTrue(win.class_card.isVisible(), "в разборе оценка хода видна")
        self.assertTrue(win.board_area.eval_bar.isVisible(), "в разборе шкала оценки видна")
        self.assertTrue(
            any(c.mark_label.text() for c in win.moves_card._cells if c._record is not None),
            "в разборе бейджи оценок видны",
        )
        self.assertFalse(win.board_area.banner.isVisible(), "в режиме разбора баннер скрыт")
        ok = self.wait(lambda: not win.review.batch_running and win.review.batch_total > 0, 20)
        self.assertTrue(ok, "пакетный анализ не завершился")
        self.assertTrue(all(r.classification is not None for r in win.review.records))
        total = len(win.review.records)

        # Кнопки навигации.
        win.nav_buttons["first"].click()
        self.pump(30)
        self.assertEqual(win.review.index, 0)
        self.assertFalse(win.nav_buttons["first"].isEnabled())
        self.assertFalse(win.nav_buttons["prev"].isEnabled())
        self.assertTrue(win.nav_buttons["next"].isEnabled())
        self.assertEqual(win.nav_label.text(), f"Ход 0 из {total}")
        self.assertEqual(win.class_card.title.text(), "Начальная позиция")
        self.assertTrue(win.board_area.board._last_move is None)

        win.nav_buttons["next"].click()
        self.pump(30)
        self.assertEqual(win.review.index, 1)
        self.assertEqual(win.board_area.board._last_move, (chess.E2, chess.E4))
        self.assertIn("e4", win.class_card.caption.text())
        self.assertNotEqual(win.class_card.badge.text(), "–")
        self.assertTrue(win.nav_buttons["prev"].isEnabled())

        win.nav_buttons["last"].click()
        self.pump(30)
        self.assertEqual(win.review.index, total)
        self.assertFalse(win.nav_buttons["next"].isEnabled())
        self.assertFalse(win.nav_buttons["last"].isEnabled())
        win.nav_buttons["prev"].click()
        self.pump(30)
        self.assertEqual(win.review.index, total - 1)

        # Клавиатура.
        QTest.keyClick(win, Qt.Key.Key_Home)
        self.pump(30)
        self.assertEqual(win.review.index, 0)
        QTest.keyClick(win, Qt.Key.Key_Right)
        self.pump(30)
        self.assertEqual(win.review.index, 1)
        QTest.keyClick(win, Qt.Key.Key_End)
        self.pump(30)
        self.assertEqual(win.review.index, total)
        self.assertTrue(win.nav_buttons["prev"].isEnabled())

        # Клик по ячейке хода в списке.
        cell = win.moves_card._cells[0]
        QTest.mouseClick(cell, Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier, QPoint(10, 10))
        self.pump(40)
        self.assertEqual(win.review.index, 1)
        self.assertEqual(cell.property("selected"), "true")
        self.assertEqual(win.moves_card._cells[1].property("selected"), "false")

        # Пакетный анализ возобновляется после возврата из игры.
        win._set_mode("play")
        self.pump(50)
        self.assertEqual(win.mode, "play")
        self.assertTrue(win.board_area.banner.isVisible(), "баннер завершённой партии снова виден")
        self.assertTrue(win.lines_card.isVisible(), "для завершённой партии подсказки остаются видны")
        self.assertTrue(win.board_area.eval_bar.isVisible())
        win._set_mode("review")
        self.pump(50)
        self.assertEqual(win.mode, "review")
        self.assertFalse(win.review.batch_running)
        self.assertTrue(win.review_card.progress_label.text().startswith("Анализ завершён"))

    # ---- 4. PGN: загрузка, ошибки, повторный анализ --------------------------
    def test_04_pgn_and_reanalysis(self) -> None:
        win = self.win
        self.assertTrue(win._on_pgn_text(FOOLS_MATE_PGN))
        self.pump(50)
        self.assertEqual(win.mode, "review")
        self.assertEqual(len(win.review.records), 4)
        self.assertEqual(win.review.index, 0)
        self.assertEqual(win.review.records[0].san, "f3")
        self.assertEqual(win.review.headers["White"], "A")
        self.assertEqual(win.review.result, "0-1")

        ok = self.wait(lambda: not win.review.batch_running and win.review.batch_done >= 1, 20)
        self.assertTrue(ok, "анализ PGN не завершился")
        records = win.review.records
        self.assertTrue(all(r.classification is not None for r in records), [(r.san, r.classification) for r in records])
        self.assertEqual(records[-1].san, "Qh4#")
        self.assertEqual(records[-1].classification, "best")
        self.assertEqual(records[-2].classification, "blunder")
        final_fen = records[-1].fen_after
        self.assertIn(final_fen, win.cache)
        self.assertTrue(win.cache[final_fen]["terminal"])
        self.assertTrue(win.review_card.progress_label.text().startswith("Анализ завершён"))
        self.assertIn("4 хода", win.review_card.meta_label.text())
        counts = {key: 0 for key in ("brilliant", "best", "excellent", "inaccuracy", "mistake", "blunder")}
        for rec in records:
            counts[rec.classification] += 1
        for key, chip in win.review_card._chips.items():
            self.assertTrue(chip.text().endswith(str(counts[key])), f"{key}: {chip.text()} vs {counts}")

        win._review_goto(4)
        self.pump(60)
        self.assertEqual(win.lines_card.eval_label.text(), "−Мат")
        self.assertEqual(win.board_area.eval_bar.label, "Мат")
        self.assertIn("Qh4#", win.class_card.caption.text())
        self.assertIn("Мат", win.lines_card.meta_label.text())
        self.assertEqual(win.board_area.board._arrows, [])

        # Некорректный PGN не должен портить текущую партию.
        self.assertFalse(win._on_pgn_text("совсем не PGN"))
        self.assertTrue(win.review.loaded)
        self.assertEqual(len(win.review.records), 4)
        self.assertEqual(win.review.records[-1].san, "Qh4#")
        self.assertTrue(win.toast.isVisible())

        # Если в тексте несколько партий, берётся первая.
        self.assertTrue(win._on_pgn_text(FOOLS_MATE_PGN + "\n\n" + MINI_PGN))
        self.pump(40)
        self.assertEqual(len(win.review.records), 4)
        self.assertEqual(win.review.headers["White"], "A")
        self.assertTrue(self.wait(lambda: not win.review.batch_running, 20))

        # Повторный анализ сбрасывает и заново считает оценки.
        win._review_goto(0)
        self.pump(30)
        win.review_card.analyze_btn.click()
        self.pump(30)
        self.assertTrue(win.review.batch_running or win.review.batch_done == len(win.review.records))
        ok = self.wait(lambda: not win.review.batch_running and win.review.batch_done >= len(win.review.records), 20)
        self.assertTrue(ok, "повторный анализ не завершился")
        self.assertTrue(all(r.classification is not None for r in win.review.records))

        # Более длинная партия: переключение в игру и обратно возобновляет анализ.
        self.assertTrue(win._on_pgn_text(MINI_PGN))
        self.pump(60)
        self.assertEqual(len(win.review.records), 24)
        self.assertEqual(win.review.result, "1-0")
        self.assertEqual(win.review.index, 0)
        self.assertEqual(win.review.headers["White"], "Игрок А")
        self.assertTrue(win.review.batch_running)
        win._set_mode("play")
        self.pump(60)
        self.assertFalse(win.review.batch_running, "при уходе в игру пакетный анализ останавливается")
        win._set_mode("review")
        self.pump(60)
        self.assertTrue(
            self.wait(
                lambda: not win.review.batch_running
                and win.review.batch_total >= 1
                and win.review.batch_done == win.review.batch_total,
                40,
            ),
            "пакетный анализ не возобновился после возврата в разбор",
        )
        self.assertTrue(all(r.classification is not None for r in win.review.records), "не все ходы разобраны после возобновления")
        blunders = [r for r in win.review.records if r.classification == "blunder"]
        self.assertTrue(blunders, "в мини-партии должен найтись хотя бы один зевок (Bxa1)")

        # Навигация во время анализа не ломает оценку хода.
        win._review_goto(12)
        self.pump(40)
        ok = self.wait(lambda: win.review.records[11].classification is not None, 10)
        self.assertTrue(ok, "ход на позиции 12 не оценён после навигации")
        self.assertIn("Bb4+", win.class_card.caption.text())

    # ---- 5. Игра чёрными, ELO, сбой движка и восстановление ------------------
    def test_05_play_black_elo_failure_recovery(self) -> None:
        win = self.win
        win._set_mode("play")
        self.pump(60)
        win.play_card._side_buttons["black"].click()
        self.pump(60)
        self.assertEqual(win.play.human_color, chess.BLACK)
        self.assertEqual(win._orientation, chess.BLACK)
        ok = self.wait(lambda: len(win.play.records) == 1 and not win.play.thinking, 15)
        self.assertTrue(ok, "Stockfish (белые) не сделал первый ход")
        self.assertEqual(win.play.board().turn, chess.BLACK)
        self.assertTrue(win.board_area.board._interactive)
        self.assertEqual(win.play.records[0].move.uci(), win.play.board().peek().uci())
        play = win.play
        self.assertTrue(self.wait(lambda: play.records[0].classification is not None, 12), "первый ход движка не оценён")

        legal = list(win.play.board().legal_moves)
        win._on_human_move(legal[0])
        self.pump(30)
        self.assertEqual(len(win.play.records), 2)
        ok = self.wait(lambda: len(win.play.records) == 3 and not win.play.thinking, 15)
        self.assertTrue(ok, "Stockfish не ответил на ход чёрных")

        # После переворота доски панели игроков меняются местами.
        self.assertEqual(win.bottom_bar.name_label.text(), "Вы")
        win.flip_btn.click()
        self.pump(30)
        self.assertEqual(win._orientation, chess.WHITE)
        self.assertEqual(win.bottom_bar.name_label.text(), "Stockfish")
        self.assertEqual(win.top_bar.name_label.text(), "Вы")
        win.flip_btn.click()
        self.pump(30)
        self.assertEqual(win._orientation, chess.BLACK)

        # Изменение ELO применяется и сохраняется.
        win.play_card.slider.setValue(2000)
        self.pump(40)
        self.assertEqual(win.settings.elo, 2000)
        self.assertEqual(win.play.elo, 2000)
        self.assertIn("2000", win.top_bar.sub_label.text())
        self.pump(600)
        self.assertEqual(load_settings().elo, 2000)
        win.play_card.slider.setValue(1500)
        self.pump(600)

        # Сбой движка: недоступный путь.
        win._stop_workers()
        win.settings.engine_path = str(Path(self.tmp) / "no_such_stockfish.exe")
        win._restart_workers()
        ok = self.wait(lambda: win.play_state == "failed" and win.analysis_state == "failed", 20)
        self.assertTrue(ok, "не зафиксирована ошибка запуска движка")
        self.assertIn("недоступен", win.engine_text.text())
        self.assertTrue(win.play.engine_error)
        self.assertTrue(win.board_area.banner.isVisible())
        self.assertIn("Stockfish недоступен", win.board_area.banner.title_label.text())
        self.assertEqual(win.board_area.banner.new_btn.text(), "Настройки")
        self.assertFalse(win.board_area.board._interactive)
        self.assertFalse(win.play_card.secondary_btn.isEnabled())

        # Исправление пути и восстановление партии.
        win.settings.engine_path = self.engine
        win._restart_workers()
        ok = self.wait(lambda: win.play_state == "ready" and win.analysis_state == "ready", 30)
        self.assertTrue(ok, "движок не перезапустился")
        ok = self.wait(lambda: not win.play.engine_error and not win.board_area.banner.isVisible(), 5)
        self.assertTrue(ok, "баннер ошибки не скрылся после восстановления")
        self.assertEqual(win.play_card.secondary_btn.text(), "Сдаться")
        ok = self.wait(lambda: win.play.board().turn == win.play.human_color and not win.play.thinking, 5)
        self.assertTrue(ok, "после восстановления ход не вернулся человеку")
        self.assertEqual(len(win.play.records), 3, "сыгранные ходы должны сохраниться")

    # ---- 6. Баннер результата партии -----------------------------------------
    def test_06_result_banners(self) -> None:
        win = self.win
        win._set_mode("play")
        self.pump(40)
        win.play_card._side_buttons["white"].click()
        self.pump(60)
        self.assertEqual(win.play.human_color, chess.WHITE)
        self.assertEqual(len(win.play.records), 0)
        self.assertFalse(win.play.over)

        # Мат белым (человек играет белыми) — поражение.
        board = chess.Board()
        for uci in ("f2f3", "e7e5", "g2g4", "d8h4"):
            board.push_uci(uci)
        win._finish_play(board)
        self.pump(60)
        self.assertTrue(win.play.over)
        self.assertEqual(win.play.result, "0-1")
        self.assertEqual(win.play.result_kind, "lose")
        self.assertIn("Мат", win.play.result_title)
        self.assertIn("Stockfish", win.play.result_title)
        self.assertTrue(win.board_area.banner.isVisible())
        self.assertEqual(win.board_area.banner.new_btn.text(), "Новая партия")
        self.assertFalse(win.board_area.banner.review_btn.isEnabled(), "без ходов разбирать нечего")
        self.assertEqual(win.play_card.secondary_btn.text(), "Разобрать")
        self.assertFalse(win.board_area.board._interactive)

        # Новая партия сбрасывает результат.
        win.board_area.banner.new_btn.click()
        self.pump(80)
        self.assertFalse(win.play.over)
        self.assertEqual(win.play.result, None)
        self.assertEqual(len(win.play.records), 0)
        self.assertFalse(win.board_area.banner.isVisible())
        self.assertTrue(win.board_area.board._interactive)
        self.assertEqual(win.play_card.secondary_btn.text(), "Сдаться")
        self.assertTrue(win.lines_card.isHidden(), "в новой активной партии подсказки снова скрыты")
        self.assertTrue(win.class_card.isHidden())
        self.assertTrue(win.board_area.eval_bar.isHidden())
        self.assertEqual(win.board_area.board._arrows, [])

        # Победа человека: белые ставят мат, человек играет белыми.
        win.play.human_color = chess.WHITE
        win._orientation = chess.WHITE
        win.play.records = []
        board = chess.Board()
        for uci in ("e2e4", "e7e5", "f1c4", "b8c6", "d1h5", "g8f6", "h5f7"):
            board.push_uci(uci)
        win._finish_play(board)
        self.pump(60)
        self.assertEqual(win.play.result, "1-0")
        self.assertEqual(win.play.result_kind, "win")
        self.assertTrue(win.play.result_title.startswith("Мат! Вы победили"))
        self.assertTrue(win.board_area.banner.isVisible())
        win._new_play_game()
        self.pump(80)
        self.assertFalse(win.play.over)
        self.assertFalse(win.board_area.banner.isVisible())

        # Недоступный движок в новой партии: снова показываем баннер ошибки.
        win._stop_workers()
        win.settings.engine_path = str(Path(self.tmp) / "missing.exe")
        win._restart_workers()
        self.assertTrue(self.wait(lambda: win.play_state == "failed" and win.analysis_state == "failed", 20))
        win._new_play_game()
        self.pump(80)
        self.assertTrue(win.play.engine_error)
        self.assertTrue(win.board_area.banner.isVisible())
        win._stop_workers()
        win.settings.engine_path = self.engine
        win._restart_workers()
        self.assertTrue(self.wait(lambda: win.play_state == "ready" and win.analysis_state == "ready", 30))
        self.assertTrue(self.wait(lambda: not win.play.engine_error and not win.board_area.banner.isVisible(), 5))

    # ---- 7. Диалоги -----------------------------------------------------------
    def test_07_dialogs(self) -> None:
        win = self.win
        # PGN-диалог: пустой текст и мусор отклоняются, пример загружается.
        dlg = PgnDialog(win)
        dlg.show()
        self.pump(40)
        dlg.editor.setPlainText("")
        dlg._try_load()
        self.assertIsNone(dlg.parsed)
        self.assertTrue(dlg.error_label.isVisible())
        dlg.editor.setPlainText("не партия")
        dlg._try_load()
        self.assertIsNone(dlg.parsed)
        dlg._insert_sample()
        self.assertIn("Морфи", dlg.editor.toPlainText())
        dlg._try_load()
        self.assertIsNotNone(dlg.parsed)
        assert dlg.parsed is not None
        self.assertEqual(dlg.parsed.result, "1-0")
        self.assertEqual(len(dlg.parsed.moves), 33)
        self.assertEqual(dlg.result(), 1)
        dlg.close()

        # Настройки: проверка пути и применение параметров.
        sdlg = SettingsDialog(win.settings, win)
        sdlg.show()
        self.pump(40)
        sdlg.path_edit.setText(str(Path(self.tmp) / "nope.exe"))
        sdlg._try_accept()
        self.assertTrue(sdlg.error_label.isVisible())
        self.assertEqual(sdlg.result(), 0)
        sdlg.path_edit.setText(self.engine)
        sdlg.depth_slider.setValue(12)
        sdlg.threads_slider.setValue(1)
        sdlg.arrows_check.setChecked(False)
        sdlg._try_accept()
        self.assertEqual(sdlg.result(), 1)
        result = sdlg.result_settings()
        self.assertEqual(Path(result.engine_path), Path(self.engine).resolve())
        self.assertEqual(result.depth, 12)
        self.assertEqual(result.threads, 1)
        self.assertFalse(result.arrows)
        self.assertEqual(result.elo, win.settings.elo)
        sdlg.close()

        # Диалог превращения пешки: выбор возвращается в choose().
        promo = PromotionDialog(None, chess.WHITE)
        QTimer.singleShot(80, lambda: promo._choose(chess.KNIGHT))
        self.assertEqual(promo.choose(), chess.KNIGHT)
        promo2 = PromotionDialog(None, chess.BLACK)
        QTimer.singleShot(80, lambda: promo2.reject())
        self.assertIsNone(promo2.choose())

        # Доска + диалог превращения: клик a7 -> a8 вызывает выбор фигуры.
        from gambit.board import BoardWidget

        widget = BoardWidget()
        widget.resize(480, 480)
        widget.show()
        widget.set_board(chess.Board("4k3/P7/8/8/8/8/8/4K3 w - - 0 1"), None, True, chess.WHITE)
        chosen: list[chess.Move] = []
        widget.moveRequested.connect(chosen.append)
        self.pump(40)

        def pick_queen() -> None:
            modal = QApplication.activeModalWidget()
            if isinstance(modal, PromotionDialog):
                modal._choose(chess.QUEEN)

        QTimer.singleShot(120, pick_queen)
        for square in (chess.A7, chess.A8):
            center = widget._square_rect(square).center()
            QTest.mouseClick(
                widget,
                Qt.MouseButton.LeftButton,
                Qt.KeyboardModifier.NoModifier,
                QPoint(int(round(center.x())), int(round(center.y()))),
            )
            self.pump(20)
        self.assertEqual([m.uci() for m in chosen], ["a7a8q"])
        widget.close()

    # ---- 8. Пометки правой кнопкой мыши и темы доски -------------------------
    def test_08_board_marks_and_themes(self) -> None:
        from gambit.board import BoardWidget, board_texture_source
        from gambit.theme import BOARD_THEMES

        widget = BoardWidget()
        widget.resize(480, 480)
        widget.show()
        widget.set_board(chess.Board(), None, True, chess.WHITE)
        self.pump(50)

        def point(square: int) -> QPoint:
            center = widget._square_rect(square).center()
            return QPoint(int(round(center.x())), int(round(center.y())))

        def right_click(square: int) -> None:
            QTest.mouseClick(widget, Qt.MouseButton.RightButton, Qt.KeyboardModifier.NoModifier, point(square))
            self.pump(15)

        def right_drag(frm: int, to: int) -> None:
            QTest.mousePress(widget, Qt.MouseButton.RightButton, Qt.KeyboardModifier.NoModifier, point(frm))
            QTest.mouseMove(widget, point(to), 20)
            QTest.mouseRelease(widget, Qt.MouseButton.RightButton, Qt.KeyboardModifier.NoModifier, point(to))
            self.pump(15)

        def left_click(square: int) -> None:
            QTest.mouseClick(widget, Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier, point(square))
            self.pump(15)

        # --- Темы доски ---
        self.assertEqual(widget.theme_id, "classic")
        for theme in BOARD_THEMES:
            widget.set_theme(theme.id)
            self.assertEqual(widget.theme_id, theme.id)
            self.assertEqual(widget.theme.light, theme.light)
            self.pump(20)
            image = widget.grab().toImage()
            light_center = widget._square_center(chess.D5)
            dark_center = widget._square_center(chess.E5)
            light_px = image.pixelColor(int(light_center.x()), int(light_center.y()))
            dark_px = image.pixelColor(int(dark_center.x()), int(dark_center.y()))
            if theme.image:
                # Текстура доски из boards/ должна загружаться и различать клетки.
                self.assertIsNotNone(board_texture_source(theme.image), f"нет текстуры {theme.image}")
                self.assertNotEqual(light_px.rgb(), dark_px.rgb(), f"текстура темы {theme.id} не отрисована")
                if theme.wood:
                    # У «Ореха» на светлой клетке заметна древесная текстура.
                    rect = widget._square_rect(chess.D5)
                    colors = set()
                    for gx in range(8):
                        for gy in range(8):
                            x = int(rect.left() + rect.width() * (0.25 + 0.5 * gx / 7))
                            y = int(rect.top() + rect.height() * (0.25 + 0.5 * gy / 7))
                            colors.add(image.pixelColor(x, y).rgb())
                    self.assertGreater(len(colors), 3, "на светлой клетке темы «Орех» должна быть текстура")
            else:
                self.assertEqual(
                    dark_px.name(),
                    theme.dark.lower(),
                    f"цвет тёмной клетки темы {theme.id}",
                )
                if theme.wood:
                    # У «Ореха» на светлой клетке заметна древесная текстура.
                    rect = widget._square_rect(chess.D5)
                    colors = set()
                    for gx in range(8):
                        for gy in range(8):
                            x = int(rect.left() + rect.width() * (0.25 + 0.5 * gx / 7))
                            y = int(rect.top() + rect.height() * (0.25 + 0.5 * gy / 7))
                            colors.add(image.pixelColor(x, y).rgb())
                    self.assertGreater(len(colors), 3, "на светлой клетке темы «Орех» должна быть текстура")
                else:
                    self.assertEqual(
                        light_px.name(),
                        theme.light.lower(),
                        f"цвет светлой клетки темы {theme.id}",
                    )
        widget.set_theme("unknown-theme")
        self.assertEqual(widget.theme_id, "classic")
        widget.set_theme("classic")

        # --- Подсветка правой кнопкой: повторный клик снимает ---
        right_click(chess.E4)
        self.assertEqual(widget.user_highlights, {chess.E4})
        right_click(chess.E4)
        self.assertEqual(widget.user_highlights, set())
        right_click(chess.D5)
        right_click(chess.F6)
        self.assertEqual(widget.user_highlights, {chess.D5, chess.F6})

        # --- Стрелка правой кнопкой (в том числе ход коня) ---
        right_drag(chess.G1, chess.F3)
        self.assertEqual(widget.user_arrows, [(chess.G1, chess.F3)])
        self.pump(30)
        # Оранжевые пиксели (#FFA500, ~75% непрозрачности) присутствуют на доске.
        image = widget.grab().toImage()
        orange = 0
        for y in range(0, image.height(), 2):
            for x in range(0, image.width(), 2):
                color = image.pixelColor(x, y)
                if color.red() > 190 and 105 < color.green() < 205 and color.blue() < 90:
                    orange += 1
        self.assertGreater(orange, 10, "стрелка пользователя должна рисоваться оранжевым")
        # Повторная та же стрелка удаляет её.
        right_drag(chess.G1, chess.F3)
        self.assertEqual(widget.user_arrows, [])
        # Прямая стрелка.
        right_drag(chess.E2, chess.E4)
        self.assertEqual(widget.user_arrows, [(chess.E2, chess.E4)])
        self.assertEqual(widget.user_highlights, {chess.D5, chess.F6})

        # --- Любой клик ЛКМ очищает пометки ---
        left_click(chess.H4)
        self.assertEqual(widget.user_highlights, set())
        self.assertEqual(widget.user_arrows, [])

        # --- Смена позиции очищает пометки, переворот — сохраняет ---
        right_click(chess.E4)
        right_drag(chess.E2, chess.E4)
        board_after = chess.Board()
        board_after.push_uci("e2e4")
        widget.set_board(board_after, (chess.E2, chess.E4), True, chess.WHITE)
        self.assertEqual(widget.user_highlights, set())
        self.assertEqual(widget.user_arrows, [])
        widget.set_board(chess.Board(), None, True, chess.WHITE)
        right_click(chess.E4)
        widget.set_board(chess.Board(), None, True, chess.BLACK)
        self.assertEqual(widget.user_highlights, {chess.E4}, "переворот доски не должен стирать пометки")
        widget.close()

    # ---- 9. Настройки: живой предпросмотр темы и сохранение ------------------
    def test_09_settings_theme_live_apply_and_persist(self) -> None:
        from dataclasses import replace

        win = self.win
        self.assertEqual(win.board_area.board.theme_id, win.settings.board_theme)
        # Диалог игнорирует неизвестную тему из настроек.
        check = SettingsDialog(replace(win.settings, board_theme="no-such-theme"), win)
        self.assertEqual(check._theme_id, "classic")
        check.close()

        observed: dict = {}

        def drive_accept() -> None:
            modal = QApplication.activeModalWidget()
            if not isinstance(modal, SettingsDialog):
                return
            opt = modal.theme_options["slate"]
            modal.scroll.ensureWidgetVisible(opt)
            self.pump(20)
            QTest.mouseClick(
                opt,
                Qt.MouseButton.LeftButton,
                Qt.KeyboardModifier.NoModifier,
                QPoint(opt.width() // 2, opt.height() // 2),
            )
            observed["preview"] = win.board_area.board.theme_id
            observed["selected"] = opt.property("selected")
            observed["classic_selected"] = modal.theme_options["classic"].property("selected")
            modal._try_accept()

        QTimer.singleShot(150, drive_accept)
        win._open_settings()
        self.pump(80)
        self.assertEqual(observed.get("preview"), "slate", "тема должна применяться сразу при выборе")
        self.assertEqual(observed.get("selected"), "true")
        self.assertEqual(observed.get("classic_selected"), "false")
        self.assertEqual(win.settings.board_theme, "slate")
        self.assertEqual(win.board_area.board.theme_id, "slate")
        self.assertEqual(load_settings().board_theme, "slate")

        # Живой предпросмотр + отмена возвращают прежнюю тему и не сохраняют новую.
        observed.clear()

        def drive_cancel() -> None:
            modal = QApplication.activeModalWidget()
            if not isinstance(modal, SettingsDialog):
                return
            opt = modal.theme_options["ice"]
            modal.scroll.ensureWidgetVisible(opt)
            self.pump(20)
            QTest.mouseClick(
                opt,
                Qt.MouseButton.LeftButton,
                Qt.KeyboardModifier.NoModifier,
                QPoint(opt.width() // 2, opt.height() // 2),
            )
            observed["preview_cancel"] = win.board_area.board.theme_id
            modal.reject()

        QTimer.singleShot(150, drive_cancel)
        win._open_settings()
        self.pump(80)
        self.assertEqual(observed.get("preview_cancel"), "ice")
        self.assertEqual(win.board_area.board.theme_id, "slate")
        self.assertEqual(win.settings.board_theme, "slate")
        self.assertEqual(load_settings().board_theme, "slate")

        # Программный перебор всех тем и сохранение выбранной.
        dlg = SettingsDialog(win.settings, win)
        dlg.themePreviewRequested.connect(win._apply_board_theme)
        dlg.show()
        self.pump(30)
        for theme in ("walnut", "ice", "slate", "classic"):
            dlg.select_theme(theme)
            self.assertEqual(win.board_area.board.theme_id, theme)
        dlg.select_theme("walnut")
        self.assertEqual(dlg.theme_options["walnut"].property("selected"), "true")
        self.assertEqual(dlg.theme_options["classic"].property("selected"), "false")
        dlg._try_accept()
        self.assertEqual(dlg.result_settings().board_theme, "walnut")
        self.assertEqual(dlg.result(), 1)
        dlg.close()

        # Возвращаем классику и сохраняем, чтобы не влиять на следующие сценарии.
        win.settings.board_theme = "classic"
        from gambit.config import save_settings

        save_settings(win.settings)
        win._apply_board_theme("classic")
        self.assertEqual(win.board_area.board.theme_id, "classic")

    # ---- 10. Скрытие подсказок в игре и слабый соперник -----------------------
    def test_10_play_hints_hidden_and_weak_elo(self) -> None:
        win = self.win
        win._set_mode("play")
        self.pump(60)
        # Новая активная партия белыми.
        win.play_card.set_side("white")
        win.play_card.slider.setValue(1000)
        self.pump(30)
        win._on_side_changed("white")
        self.pump(80)
        self.assertFalse(win.play.over)
        self.assertEqual(win.play_card.slider.minimum(), 100)
        self.assertFalse(win.board_area.eval_bar.isVisible())
        self.assertTrue(win.lines_card.isHidden())
        self.assertTrue(win.class_card.isHidden())
        self.assertEqual(win.board_area.board._arrows, [])

        self._wait_human_turn()
        self._click_square(chess.E2)
        self._click_square(chess.E4)
        ok = self.wait(lambda: len(win.play.records) == 2 and not win.play.thinking, 15)
        self.assertTrue(ok, "Stockfish не ответил в партии с ELO 1000")
        ok = self.wait(lambda: all(r.classification is not None for r in win.play.records), 15)
        self.assertTrue(ok, "ходы не классифицированы")
        self.assertTrue(self.wait(lambda: win.cache.get(win._current_fen()) is not None, 10))
        self.assertFalse(win.play.over)
        self.assertTrue(win.lines_card.isHidden(), "линии Stockfish скрыты в активной игре")
        self.assertTrue(win.class_card.isHidden(), "карточка оценки хода скрыта в активной игре")
        self.assertTrue(win.board_area.eval_bar.isHidden(), "шкала оценки скрыта в активной игре")
        self.assertEqual(win.board_area.board._arrows, [], "стрелки движка скрыты в активной игре")
        cells = [c for c in win.moves_card._cells if c._record is not None]
        self.assertEqual(len(cells), 2)
        self.assertTrue(all(c._record.classification is not None for c in cells))
        self.assertTrue(all(c.mark_label.text() == "" for c in cells), "бейджи ходов скрыты в активной игре")
        self.assertFalse(win.moves_card._marks_visible)

        # После окончания партии подсказки появляются.
        win._on_resign()
        self.pump(80)
        self.assertTrue(win.play.over)
        self.assertTrue(win.board_area.eval_bar.isVisible())
        self.assertTrue(win.lines_card.isVisible())
        self.assertTrue(win.class_card.isVisible())
        ok = self.wait(lambda: win.lines_card.eval_label.text() != "—", 10)
        self.assertTrue(ok, "после партии оценка должна отобразиться")
        self.assertTrue(win.board_area.board._arrows, "после партии стрелки лучших ходов видны")
        self.assertTrue(any(c.mark_label.text() for c in win.moves_card._cells if c._record is not None))
        self.assertTrue(win.moves_card._marks_visible)

        # В разборе той же партии подсказки тоже видны.
        win._convert_play_to_review()
        self.pump(100)
        self.assertEqual(win.mode, "review")
        self.assertTrue(win.lines_card.isVisible())
        self.assertTrue(win.class_card.isVisible())
        self.assertTrue(win.board_area.eval_bar.isVisible())
        self.assertTrue(any(c.mark_label.text() for c in win.moves_card._cells if c._record is not None))
        ok = self.wait(lambda: not win.review.batch_running, 20)
        self.assertTrue(ok, "пакетный анализ после конвертации не завершился")

        # Слабый соперник: ELO 100, движок ходит первым за белых (человек — чёрные).
        win._set_mode("play")
        self.pump(60)
        win.play_card.set_side("black")
        win.play_card.slider.setValue(100)
        self.pump(30)
        self.assertEqual(win.play_card.elo(), 100)
        self.assertEqual(win.play.elo, 100)
        self.assertEqual(win.settings.elo, 100)
        win._on_side_changed("black")
        self.pump(80)
        self.assertEqual(win.play.elo, 100)
        ok = self.wait(lambda: len(win.play.records) == 1 and not win.play.thinking, 20)
        self.assertTrue(ok, "слабый Stockfish (100 ELO) не сделал первый ход")
        self.assertIn(win.play.records[0].move, chess.Board().legal_moves)
        self.assertEqual(win.play.board().turn, chess.BLACK)
        worker = win.play_thread
        self.assertIsNotNone(worker)
        assert worker is not None
        self.assertEqual(worker._last_elo, 100)
        self.assertIn("100", win.top_bar.sub_label.text())
        self.assertIn("Начинающий", win.top_bar.sub_label.text())
        self.pump(600)
        self.assertEqual(load_settings().elo, 100)
        # Возвращаем нормальный уровень.
        win.play_card.slider.setValue(1500)
        self.pump(600)
        self.assertEqual(load_settings().elo, 1500)

    # ---- 11. Плавная и одновременная анимация отмены хода (Undo) -----------
    def test_11_undo_animation_and_locking(self) -> None:
        from PyQt6.QtCore import QEasingCurve
        from gambit.models import PlaySession, make_record

        win = self.win
        win._set_mode("play")
        win.play_card.set_side("white")
        win._new_play_game()
        self.pump(60)
        self._wait_human_turn()

        # 1) Обычная отмена 2 полуходов: e2->e4 (игрок) и e7->e5 (бот) скользят одновременно.
        b0 = chess.Board()
        r1 = make_record(b0, chess.Move.from_uci("e2e4"))
        b1 = b0.copy(stack=False)
        b1.push(r1.move)
        r2 = make_record(b1, chess.Move.from_uci("e7e5"))
        win.play = PlaySession(human_color=chess.WHITE, elo=1500, records=[r1, r2])
        win._refresh_all(rebuild=True)
        self.pump(30)

        win._on_undo()
        board_widget = win.board_area.board
        self.assertTrue(win._undo_animating)
        self.assertTrue(board_widget.is_animating())
        self.assertEqual(board_widget._anim.easingCurve().type(), QEasingCurve.Type.OutCubic)
        self.assertGreaterEqual(board_widget._anim.duration(), 180)
        self.assertLessEqual(board_widget._anim.duration(), 220)
        # Обе фигуры анимируются одновременно в одном списке _anim_parts.
        self.assertEqual(
            set(board_widget._anim_parts),
            {(chess.E5, chess.E7, "p"), (chess.E4, chess.E2, "P")},
        )
        # Во время анимации доска и кнопка Undo заблокированы.
        self.assertFalse(board_widget._interactive)
        self.assertFalse(win.play_card.undo_btn.isEnabled())
        self._click_square(chess.E2)
        self.assertIsNone(board_widget.selected_square)

        ok = self.wait(lambda: not win._undo_animating and not board_widget.is_animating(), 3)
        self.assertTrue(ok, "обратная анимация не завершилась")
        self.assertTrue(board_widget._interactive)
        self.assertEqual(win.play.board().fen(), chess.STARTING_FEN)

        # 2) Крайний случай: бот сбил ту самую фигуру, которой походил игрок:
        # 1. e4 d5 2. exd5 (игрок пошёл пешкой на d5) Qxd5 (бот сбил её ферзём).
        seq = ["e2e4", "d7d5", "e4d5", "d8d5"]
        b_cur = chess.Board()
        recs = []
        for uci in seq:
            rec = make_record(b_cur, chess.Move.from_uci(uci))
            recs.append(rec)
            b_cur.push(rec.move)
        win.play = PlaySession(human_color=chess.WHITE, elo=1500, records=recs)
        win._refresh_all(rebuild=True)
        self.pump(30)

        win._on_undo()
        self.assertTrue(win._undo_animating)
        # Этап 1: сначала возвращается ферзь бота d5 -> d8, а пешка игрока на e4 и сбитая пешка на d5 скрыты.
        self.assertEqual(board_widget._anim_parts, [(chess.D5, chess.D8, "q")])
        self.assertEqual(board_widget._anim_hidden, {chess.E4, chess.D5})
        self.assertEqual(len(board_widget._anim_queue), 1)
        # Ждём перехода ко 2-му этапу (возврат пешки игрока d5 -> e4, сбитая d5 всё ещё скрыта).
        ok_stage2 = self.wait(
            lambda: board_widget._anim_parts == [(chess.D5, chess.E4, "P")],
            3,
        )
        self.assertTrue(ok_stage2, "второй этап обратной анимации не запустился")
        self.assertEqual(board_widget._anim_hidden, {chess.D5})
        ok_done = self.wait(lambda: not win._undo_animating and not board_widget.is_animating(), 3)
        self.assertTrue(ok_done)
        self.assertEqual(board_widget._anim_hidden, set())
        self.assertEqual(win.play.board().piece_at(chess.E4), chess.Piece(chess.PAWN, chess.WHITE))
        self.assertEqual(win.play.board().piece_at(chess.D5), chess.Piece(chess.PAWN, chess.BLACK))
        self.assertEqual(win.play.board().piece_at(chess.D8), chess.Piece(chess.QUEEN, chess.BLACK))

        # 3) Рокировка + восстановление сбитой фигуры после анимации.
        castle_seq = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1"]
        b_cas = chess.Board()
        cas_recs = []
        for uci in castle_seq:
            rec = make_record(b_cas, chess.Move.from_uci(uci))
            cas_recs.append(rec)
            b_cas.push(rec.move)
        win.play = PlaySession(human_color=chess.WHITE, elo=1500, records=cas_recs)
        win._refresh_all(rebuild=True)
        self.pump(30)
        win._on_undo()
        self.assertEqual(
            set(board_widget._anim_parts),
            {(chess.G1, chess.E1, "K"), (chess.F1, chess.H1, "R")},
        )
        self.assertTrue(self.wait(lambda: not win._undo_animating, 3))

        # Взятие (1 полуход): 1. e4 d5 2. exd5; при отмене d5 скрыта до конца анимации.
        cap_seq = ["e2e4", "d7d5", "e4d5"]
        b_cap = chess.Board()
        cap_recs = []
        for uci in cap_seq:
            rec = make_record(b_cap, chess.Move.from_uci(uci))
            cap_recs.append(rec)
            b_cap.push(rec.move)
        win.play = PlaySession(human_color=chess.WHITE, elo=1500, records=cap_recs)
        win._refresh_all(rebuild=True)
        self.pump(30)
        win._on_undo()
        self.assertEqual(board_widget._anim_parts, [(chess.D5, chess.E4, "P")])
        self.assertIn(chess.D5, board_widget._anim_hidden)
        self.assertTrue(self.wait(lambda: not win._undo_animating, 3))
        self.assertEqual(board_widget._anim_hidden, set())
        self.assertEqual(win.play.board().piece_at(chess.D5), chess.Piece(chess.PAWN, chess.BLACK))


if __name__ == "__main__":
    unittest.main(verbosity=2)
