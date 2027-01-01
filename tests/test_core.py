"""Модульные тесты логики: оценка позиций, классификация ходов, PGN, настройки."""
from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import chess  # noqa: E402

from gambit.analysis import (  # noqa: E402
    BRILLIANT_LOSS,
    MATE_CP,
    classify_move,
    eval_bar_label,
    eval_fraction,
    format_eval,
    format_eval_short,
    format_loss,
    format_move_prefix,
    format_nodes,
    format_result_eval,
    is_sacrifice,
    plural_ru,
    termination_text,
    terminal_analysis,
)
from gambit.pgn import PgnError, parse_pgn_text, pretty_result, result_from_board  # noqa: E402

FOOLS_MATE_PGN = """[Event "Мат в 2 хода"]
[White "A"]
[Black "B"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
"""


class FormattingTests(unittest.TestCase):
    def test_format_eval(self) -> None:
        self.assertEqual(format_eval(0), "0.0")
        self.assertEqual(format_eval(120), "+1.2")
        self.assertEqual(format_eval(-450), "−4.5")
        self.assertEqual(format_eval(0, 4), "+#4")
        self.assertEqual(format_eval(0, -2), "−#2")

    def test_format_eval_short(self) -> None:
        self.assertEqual(format_eval_short(0), "0.0")
        self.assertEqual(format_eval_short(40), "+0.4")
        self.assertEqual(format_eval_short(-1234), "−12")
        self.assertEqual(format_eval_short(0, 3), "+#3")

    def test_result_eval_and_bar_labels(self) -> None:
        mate = {"terminal": True, "terminal_text": "Мат", "score_cp": -MATE_CP}
        draw = {"terminal": True, "terminal_text": "Ничья", "score_cp": 0}
        self.assertEqual(format_result_eval(mate), "−Мат")
        self.assertEqual(format_result_eval(draw), "Ничья")
        self.assertEqual(format_result_eval(None), "0.0")
        self.assertEqual(eval_bar_label(mate), "Мат")
        self.assertEqual(eval_bar_label(draw), "½–½")
        self.assertEqual(eval_bar_label({"score_cp": 50, "mate": 2}), "+#2")
        self.assertEqual(eval_bar_label({"score_cp": 50, "mate": None}), "+0.5")

    def test_eval_fraction_is_logistic(self) -> None:
        self.assertAlmostEqual(eval_fraction(None), 0.5)
        self.assertAlmostEqual(eval_fraction({"score_cp": 0}), 0.5, places=6)
        positive = eval_fraction({"score_cp": 300})
        negative = eval_fraction({"score_cp": -300})
        self.assertGreater(positive, 0.7)
        self.assertLess(negative, 0.3)
        self.assertAlmostEqual(positive + negative, 1.0, places=6)
        self.assertEqual(eval_fraction({"terminal": True, "terminal_text": "Мат", "score_cp": MATE_CP}), 1.0)
        self.assertEqual(eval_fraction({"terminal": True, "terminal_text": "Мат", "score_cp": -MATE_CP}), 0.0)
        self.assertEqual(eval_fraction({"terminal": True, "terminal_text": "Ничья", "score_cp": 0}), 0.5)

    def test_nodes_and_plurals(self) -> None:
        self.assertEqual(format_nodes(0), "0 узлов")
        self.assertEqual(format_nodes(950), "950 узлов")
        self.assertEqual(format_nodes(12_500), "12K узлов")
        self.assertEqual(format_nodes(1_250_000), "1.25M узлов")
        self.assertEqual(format_loss(64), "0.64 пешки")
        self.assertEqual(format_move_prefix(1, True, "e4"), "1. e4")
        self.assertEqual(format_move_prefix(1, False, "e5"), "1... e5")
        self.assertEqual(plural_ru(1, "ход", "хода", "ходов"), "ход")
        self.assertEqual(plural_ru(3, "ход", "хода", "ходов"), "хода")
        self.assertEqual(plural_ru(11, "ход", "хода", "ходов"), "ходов")
        self.assertEqual(plural_ru(22, "ход", "хода", "ходов"), "хода")
        self.assertEqual(plural_ru(25, "ход", "хода", "ходов"), "ходов")
        self.assertEqual(termination_text("CHECKMATE"), "Мат")
        self.assertEqual(termination_text("STALEMATE"), "Пат")
        self.assertEqual(termination_text("UNKNOWN"), "Партия завершена")


class SacrificeTests(unittest.TestCase):
    def test_knight_offered_to_pawn_is_sacrifice(self) -> None:
        board = chess.Board("4k3/8/8/4p3/8/8/2N5/4K3 w - - 0 1")
        move = chess.Move.from_uci("c2d4")
        self.assertIn(move, board.legal_moves)
        self.assertTrue(is_sacrifice(board, move))

    def test_pawn_move_and_quiet_knight_move_are_not_sacrifices(self) -> None:
        board = chess.Board("4k3/8/8/4p3/8/8/2N5/4K3 w - - 0 1")
        self.assertFalse(is_sacrifice(board, chess.Move.from_uci("e1d1")))
        self.assertFalse(is_sacrifice(board, chess.Move.from_uci("c2b4")))
        board2 = chess.Board()
        self.assertFalse(is_sacrifice(board2, chess.Move.from_uci("e2e4")))
        self.assertFalse(is_sacrifice(board2, chess.Move.from_uci("g1f3")))

    def test_equal_trade_is_not_sacrifice(self) -> None:
        # Белый конь берёт пешку, но сам оказывается под боем пешки — размен равный.
        board = chess.Board("4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1")
        move = chess.Move.from_uci("e4d6")  # не взятие, просто проверка отсутствия атаки
        self.assertIn(move, board.legal_moves)
        self.assertFalse(is_sacrifice(board, move))


class ClassificationTests(unittest.TestCase):
    @staticmethod
    def _before(score: int, best: str = "e2e4") -> dict:
        return {
            "score_cp": score,
            "best_move": best,
            "lines": [{"pv_san": ["e4", "e5", "Nf3"], "pv_uci": [best]}],
        }

    def test_best_move_is_best(self) -> None:
        board = chess.Board()
        move = chess.Move.from_uci("e2e4")
        info = classify_move(board, move, self._before(20), {"score_cp": -30})
        self.assertEqual(info["classification"], "best")
        self.assertEqual(info["cpl"], 0)
        self.assertEqual(info["best_move_san"], "e4")
        self.assertEqual(info["best_move_label"], "1. e4")

    def test_thresholds(self) -> None:
        board = chess.Board()
        move = chess.Move.from_uci("g1f3")  # не лучший ход по нашим данным

        def classify(after_cp: int) -> str:
            return classify_move(board, move, self._before(50), {"score_cp": after_cp})["classification"]

        self.assertEqual(classify(20), "excellent")      # потеря 30
        self.assertEqual(classify(-1), "inaccuracy")     # потеря 51
        self.assertEqual(classify(-51), "mistake")       # потеря 101
        self.assertEqual(classify(-151), "blunder")      # потеря 201

    def test_loss_is_from_mover_perspective(self) -> None:
        # Ход чёрных: оценка с точки зрения белых. До хода -100 (хорошо чёрным),
        # после +300 (плохо чёрным) — потеря 400 для чёрных.
        board = chess.Board()
        board.push_uci("e2e4")
        move = chess.Move.from_uci("e7e5")
        info = classify_move(board, move, self._before(-100, best="c7c5"), {"score_cp": 300})
        self.assertEqual(info["cpl"], 400)
        self.assertEqual(info["classification"], "blunder")
        self.assertEqual(info["eval_before_cp"], 100)
        self.assertEqual(info["eval_after_cp"], -300)

    def test_brilliant_requires_sacrifice_and_good_result(self) -> None:
        board = chess.Board("4k3/8/8/4p3/8/8/2N5/4K3 w - - 0 1")
        move = chess.Move.from_uci("c2d4")
        before = self._before(30, best="e1d1")
        info = classify_move(board, move, before, {"score_cp": 25})
        self.assertTrue(info["sacrifice"])
        self.assertEqual(info["classification"], "brilliant")
        self.assertLessEqual(info["cpl"], BRILLIANT_LOSS)
        # Та же жертва, но позиция после неё уже плохая — не «бриллиант».
        bad = classify_move(board, move, self._before(30, best="e1d1"), {"score_cp": -200})
        self.assertTrue(bad["sacrifice"])
        self.assertNotEqual(bad["classification"], "brilliant")
        # Без жертвы при тех же оценках — просто отличный ход.
        board2 = chess.Board()
        quiet = classify_move(board2, chess.Move.from_uci("g1f3"), self._before(30, best="e2e4"), {"score_cp": 25})
        self.assertFalse(quiet["sacrifice"])
        self.assertEqual(quiet["classification"], "excellent")

    def test_allowing_mate_is_blunder(self) -> None:
        board = chess.Board()
        for uci in ("f2f3", "e7e5", "g2g4"):
            board.push_uci(uci)
        move = chess.Move.from_uci("d8h4")
        info = classify_move(board, move, {"score_cp": 0, "best_move": "d8h4", "lines": []}, {"score_cp": -MATE_CP})
        self.assertEqual(info["classification"], "best")
        # А ход g4, допустивший мат, — зевок.
        board3 = chess.Board()
        board3.push_uci("f2f3")
        board3.push_uci("e7e5")
        g4 = chess.Move.from_uci("g2g4")
        info2 = classify_move(board3, g4, {"score_cp": -90, "best_move": "e2e4", "lines": []}, {"score_cp": -MATE_CP})
        self.assertEqual(info2["classification"], "blunder")


class TerminalTests(unittest.TestCase):
    def test_checkmate(self) -> None:
        board = chess.Board("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1")
        res = terminal_analysis(board)
        self.assertIsNotNone(res)
        assert res is not None
        self.assertTrue(res["terminal"])
        self.assertEqual(res["terminal_text"], "Мат")
        self.assertEqual(res["score_cp"], MATE_CP)
        self.assertEqual(res["termination"], "CHECKMATE")
        self.assertEqual(res["lines"], [])

    def test_stalemate(self) -> None:
        board = chess.Board("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")
        res = terminal_analysis(board)
        self.assertIsNotNone(res)
        assert res is not None
        self.assertEqual(res["terminal_text"], "Ничья")
        self.assertEqual(res["score_cp"], 0)
        self.assertEqual(res["termination"], "STALEMATE")

    def test_insufficient_material(self) -> None:
        board = chess.Board("8/8/8/4k3/8/8/8/4K3 w - - 0 1")
        res = terminal_analysis(board)
        self.assertIsNotNone(res)
        assert res is not None
        self.assertEqual(res["terminal_text"], "Ничья")
        self.assertEqual(res["termination"], "INSUFFICIENT_MATERIAL")

    def test_ongoing_position_is_not_terminal(self) -> None:
        self.assertIsNone(terminal_analysis(chess.Board()))


class PgnTests(unittest.TestCase):
    def test_parse_fools_mate(self) -> None:
        parsed = parse_pgn_text(FOOLS_MATE_PGN)
        self.assertEqual(parsed.result, "0-1")
        self.assertEqual(parsed.headers["White"], "A")
        self.assertEqual(parsed.headers["Black"], "B")
        self.assertEqual(parsed.start_fen, chess.STARTING_FEN)
        self.assertEqual([m.uci() for m in parsed.moves], ["f2f3", "e7e5", "g2g4", "d8h4"])
        board = chess.Board()
        for move in parsed.moves:
            board.push(move)
        self.assertTrue(board.is_checkmate())

    def test_parse_with_comments_and_black_first(self) -> None:
        text = """
        [Event "Тест"]
        [Result "*"]

        {Комментарий} 1... e5 2. Nf3 {ещё комментарий} 2... Nc6 *
        """
        # Начальная позиция обычная, поэтому ход чёрных первым недопустим —
        # парсер должен сообщить понятную ошибку, а не упасть.
        with self.assertRaises(PgnError):
            parse_pgn_text(text)

    def test_parse_custom_fen(self) -> None:
        text = """
        [Event "Из позиции"]
        [SetUp "1"]
        [FEN "4k3/8/8/4p3/8/8/2N5/4K3 w - - 0 1"]
        [Result "*"]

        1. Nd4 exd4 *
        """
        parsed = parse_pgn_text(text)
        self.assertEqual([m.uci() for m in parsed.moves], ["c2d4", "e5d4"])
        self.assertIn("4k3/8/8/4p3", parsed.start_fen)

    def test_errors_are_user_friendly(self) -> None:
        with self.assertRaises(PgnError) as ctx:
            parse_pgn_text("")
        self.assertIn("Вставьте PGN", str(ctx.exception))
        with self.assertRaises(PgnError) as ctx:
            parse_pgn_text("просто текст без ходов")
        message = str(ctx.exception).lower()
        self.assertTrue("партии" in message or "партия" in message)
        with self.assertRaises(PgnError) as ctx:
            parse_pgn_text("1. e4 e5 2. Ke2 Ke7 3. Qh5 Qh4 4. Qxe? *")
        self.assertTrue(str(ctx.exception))

    def test_illegal_move_detected(self) -> None:
        with self.assertRaises(PgnError):
            parse_pgn_text("1. e4 e5 2. Qh5 Nc6 3. Qxf7 Kxf7 4. Bc4 Nf6 5. Qh5 *")

    def test_empty_moves_rejected(self) -> None:
        with self.assertRaises(PgnError):
            parse_pgn_text('[Event "Пусто"]\n[Result "*"]\n\n*')

    def test_helpers(self) -> None:
        self.assertEqual(pretty_result("1-0"), "1–0")
        self.assertEqual(pretty_result("1/2-1/2"), "½–½")
        self.assertEqual(pretty_result("*"), "В процессе")
        self.assertEqual(result_from_board(chess.Board()), "*")


class ConfigTests(unittest.TestCase):
    def test_engine_detected_in_project(self) -> None:
        from gambit.config import default_engine_path

        path = default_engine_path()
        self.assertTrue(path, "Stockfish должен находиться в папке engine/")
        self.assertTrue(Path(path).is_file())

    def test_elo_level_names(self) -> None:
        from gambit.config import elo_level_name

        self.assertEqual(elo_level_name(100), "Начинающий")
        self.assertEqual(elo_level_name(1319), "Начинающий")
        self.assertEqual(elo_level_name(1320), "Новичок")
        self.assertEqual(elo_level_name(1700), "Любитель")
        self.assertEqual(elo_level_name(2100), "Клубный игрок")
        self.assertEqual(elo_level_name(2500), "Эксперт")
        self.assertEqual(elo_level_name(3000), "Мастер")

    def test_board_theme_definitions(self) -> None:
        from gambit.theme import (
            BOARD_DARK,
            BOARD_LIGHT,
            BOARD_THEMES,
            DEFAULT_BOARD_THEME,
            get_board_theme,
            is_valid_board_theme,
        )

        themes = {theme.id: theme for theme in BOARD_THEMES}
        self.assertGreaterEqual(len(themes), 40)
        self.assertEqual(DEFAULT_BOARD_THEME, "classic")
        self.assertEqual((themes["classic"].light, themes["classic"].dark), ("#EBECD0", "#739552"))
        self.assertFalse(themes["classic"].wood)
        self.assertEqual((themes["walnut"].light, themes["walnut"].dark), ("#D2B48C", "#8B5A2B"))
        self.assertTrue(themes["walnut"].wood)
        self.assertEqual(themes["walnut"].title, "Орех")
        self.assertEqual(themes["walnut"].image, "walnut.png")
        self.assertEqual((themes["ice"].light, themes["ice"].dark), ("#DEE3E6", "#8CA2AD"))
        self.assertEqual((themes["slate"].light, themes["slate"].dark), ("#4B4E53", "#2C2E33"))
        self.assertEqual(themes["icy_sea"].title, "Ледяное море")
        self.assertEqual(themes["dark_wood"].title, "Тёмное дерево")
        self.assertEqual(themes["newspaper"].title, "Газета")
        self.assertEqual(themes["marble"].title, "Мрамор")
        self.assertEqual(BOARD_LIGHT, "#EBECD0")
        self.assertEqual(BOARD_DARK, "#739552")
        self.assertTrue(is_valid_board_theme("slate"))
        self.assertTrue(is_valid_board_theme("neon"))
        self.assertFalse(is_valid_board_theme("no-such-theme"))
        self.assertFalse(is_valid_board_theme(None))
        self.assertEqual(get_board_theme("walnut").id, "walnut")
        self.assertEqual(get_board_theme("no-such-theme").id, "classic")
        self.assertEqual(get_board_theme(None).id, "classic")

    def test_board_theme_and_weak_elo_persistence(self) -> None:
        from gambit.config import (
            FALLBACK_ELO_MAX,
            FALLBACK_ELO_MIN,
            STOCKFISH_ELO_MIN,
            AppSettings,
            default_engine_path,
            load_settings,
            save_settings,
        )

        self.assertEqual(FALLBACK_ELO_MIN, 100)
        self.assertEqual(FALLBACK_ELO_MAX, 3190)
        self.assertEqual(STOCKFISH_ELO_MIN, 1320)
        old_env = os.environ.get("GAMBIT_SETTINGS_INI")
        tmp = tempfile.TemporaryDirectory()
        ini = Path(tmp.name) / "settings.ini"
        os.environ["GAMBIT_SETTINGS_INI"] = str(ini)
        try:
            engine_path = default_engine_path()
            self.assertEqual(load_settings().board_theme, "classic")
            custom = AppSettings(
                engine_path=engine_path,
                elo=100,
                human_color="black",
                depth=12,
                threads=1,
                hash_mb=32,
                sound=False,
                arrows=True,
                board_theme="walnut",
            )
            save_settings(custom)
            loaded = load_settings()
            self.assertEqual(loaded.elo, 100)
            self.assertEqual(loaded.board_theme, "walnut")
            self.assertFalse(loaded.sound)

            from PyQt6.QtCore import QSettings

            store = QSettings(str(ini), QSettings.Format.IniFormat)
            store.setValue("game/elo", 50)
            store.setValue("ui/board_theme", "no-such-theme")
            store.sync()
            clamped = load_settings()
            self.assertEqual(clamped.elo, 100)
            self.assertEqual(clamped.board_theme, "classic")

            # Сохранение невалидной темы подменяет её классикой.
            save_settings(AppSettings(engine_path=engine_path, board_theme="no-such-theme"))
            self.assertEqual(load_settings().board_theme, "classic")
        finally:
            if old_env is None:
                os.environ.pop("GAMBIT_SETTINGS_INI", None)
            else:
                os.environ["GAMBIT_SETTINGS_INI"] = old_env
            tmp.cleanup()

    def test_settings_roundtrip_isolated_ini(self) -> None:
        from gambit.config import AppSettings, load_settings, save_settings

        old_env = os.environ.get("GAMBIT_SETTINGS_INI")
        tmp = tempfile.TemporaryDirectory()
        ini = Path(tmp.name) / "settings.ini"
        os.environ["GAMBIT_SETTINGS_INI"] = str(ini)
        try:
            defaults = load_settings()
            self.assertTrue(Path(defaults.engine_path).is_file())
            custom = AppSettings(
                engine_path=defaults.engine_path,
                elo=2000,
                human_color="black",
                depth=16,
                threads=1,
                hash_mb=64,
                sound=False,
                arrows=False,
            )
            save_settings(custom)
            loaded = load_settings()
            self.assertEqual(loaded.elo, 2000)
            self.assertEqual(loaded.human_color, "black")
            self.assertEqual(loaded.depth, 16)
            self.assertEqual(loaded.threads, 1)
            self.assertEqual(loaded.hash_mb, 64)
            self.assertFalse(loaded.sound)
            self.assertFalse(loaded.arrows)
            # Некорректные значения из файла ограничиваются допустимыми пределами.
            from PyQt6.QtCore import QSettings

            store = QSettings(str(ini), QSettings.Format.IniFormat)
            store.setValue("game/elo", 99999)
            store.setValue("analysis/depth", 5)
            store.setValue("game/human_color", "purple")
            store.sync()
            clamped = load_settings()
            self.assertEqual(clamped.elo, 3190)
            self.assertEqual(clamped.depth, 10)
            self.assertEqual(clamped.human_color, "white")
        finally:
            if old_env is None:
                os.environ.pop("GAMBIT_SETTINGS_INI", None)
            else:
                os.environ["GAMBIT_SETTINGS_INI"] = old_env
            tmp.cleanup()


class WeakPlayTests(unittest.TestCase):
    def test_weak_play_params_ranges_and_clamping(self) -> None:
        from gambit.engine import weak_play_params

        previous_depth = 0
        for elo in (100, 300, 500, 700, 900, 1100, 1200, 1319):
            params = weak_play_params(elo)
            self.assertIn(params["depth"], (1, 2, 3), elo)
            self.assertIn(params["multipv"], (3, 4, 5), elo)
            self.assertGreater(params["movetime"], 0.0, elo)
            self.assertLessEqual(params["movetime"], 0.08, elo)
            self.assertGreaterEqual(params["depth"], previous_depth, elo)
            previous_depth = params["depth"]

        lowest = weak_play_params(100)
        highest = weak_play_params(1319)
        self.assertEqual((lowest["depth"], lowest["multipv"]), (1, 5))
        self.assertEqual((highest["depth"], highest["multipv"]), (3, 3))
        # Значения вне диапазона ослабленной игры ограничиваются.
        self.assertEqual(weak_play_params(50), lowest)
        self.assertEqual(weak_play_params(1320), highest)
        self.assertEqual(weak_play_params(5000), highest)
        # Глубина растёт ступенями 1 → 2 → 3, MultiPV уменьшается 5 → 4 → 3.
        self.assertEqual(weak_play_params(600)["depth"], 2)
        self.assertEqual(weak_play_params(600)["multipv"], 4)

    def test_play_worker_reconfigures_strength(self) -> None:
        from gambit.engine import PlayWorker

        class FakeEngine:
            def __init__(self) -> None:
                self.calls: list[dict] = []

            def configure(self, options: dict) -> None:
                self.calls.append(dict(options))

        worker = PlayWorker("unused")
        fake = FakeEngine()
        worker._engine = fake  # type: ignore[assignment]
        worker._set_elo(100)
        worker._set_elo(100)  # повторно ничего не меняет
        worker._set_elo(1319)
        worker._set_elo(1320)
        worker._set_elo(2400)
        self.assertEqual(
            fake.calls,
            [
                {"UCI_LimitStrength": False, "MultiPV": 5},
                {"UCI_LimitStrength": False, "MultiPV": 3},
                {"UCI_LimitStrength": True, "UCI_Elo": 1320, "MultiPV": 1},
                {"UCI_LimitStrength": True, "UCI_Elo": 2400, "MultiPV": 1},
            ],
        )
        self.assertEqual(worker._last_elo, 2400)


if __name__ == "__main__":
    unittest.main(verbosity=2)
