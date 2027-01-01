"""Фоновые потоки для работы с Stockfish через UCI (python-chess.engine).

* ``AnalysisWorker`` — один процесс Stockfish для анализа позиций, оценки
  ходов и разбора партий. Умеет прерывать текущий поиск и обрабатывать
  срочные запросы (навигация по партии) впереди пакетного анализа.
* ``PlayWorker`` — отдельный процесс Stockfish для игры против человека.
  Для ELO 1320–3190 уровень задаётся через UCI_LimitStrength / UCI_Elo,
  а ниже 1320 сила ослабляется программно: малая глубина (1–3), минимальное
  время и случайный ход из лучших линий MultiPV (3–5).
"""
from __future__ import annotations

import random
import subprocess
import sys
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Any

import chess
import chess.engine
from PyQt6.QtCore import QThread, pyqtSignal

from .analysis import MATE_CP, terminal_analysis
from .config import FALLBACK_ELO_MAX, FALLBACK_ELO_MIN, STOCKFISH_ELO_MIN

MULTIPV = 2
PV_MAX_PLIES = 12
# Человеческая пауза перед ходом Stockfish в игре (секунды).
BOT_DELAY_MIN = 0.6
BOT_DELAY_MAX = 1.5


def bot_think_delay() -> float:
    """Случайная задержка «раздумий» бота: от 0.6 до 1.5 секунды."""
    return random.uniform(BOT_DELAY_MIN, BOT_DELAY_MAX)


def weak_play_params(elo: int) -> dict[str, Any]:
    """Параметры «новичкового» поиска для ELO ниже штатного минимума Stockfish.

    Возвращает глубину (1..3), число линий MultiPV (3..5) и минимальный
    лимит времени в секундах. Чем ниже ELO, тем меньше глубина и больше
    случайности при выборе хода из лучших линий.
    """
    elo = max(FALLBACK_ELO_MIN, min(STOCKFISH_ELO_MIN - 1, int(elo)))
    span = max(1, STOCKFISH_ELO_MIN - FALLBACK_ELO_MIN)
    t = (elo - FALLBACK_ELO_MIN) / float(span)
    if t < 0.4:
        depth, multipv = 1, 5
    elif t < 0.75:
        depth, multipv = 2, 4
    else:
        depth, multipv = 3, 3
    movetime = max(0.02, min(0.08, 0.02 + 0.06 * t))
    return {"depth": int(depth), "multipv": int(multipv), "movetime": float(movetime)}


# ---------------------------------------------------------------------------
# Общие помощники
# ---------------------------------------------------------------------------
def engine_popen_kwargs() -> dict[str, Any]:
    """Аргументы ``subprocess.Popen`` для процесса Stockfish.

    В оконной (``--windowed``) сборке PyInstaller у приложения нет консоли,
    поэтому дочерний консольный ``stockfish.exe`` без ``CREATE_NO_WINDOW``
    открывает собственное чёрное окно. Флаг запускает движок полностью
    в фоновом режиме.
    """
    if sys.platform == "win32":
        return {"creationflags": int(getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000))}
    return {}


def _engine_info(engine: chess.engine.SimpleEngine) -> dict[str, Any]:
    raw_id = dict(engine.id or {})
    name = str(raw_id.get("name") or "Stockfish").strip()
    info: dict[str, Any] = {"name": name, "author": raw_id.get("author", "")}
    elo_min, elo_max = STOCKFISH_ELO_MIN, FALLBACK_ELO_MAX
    option = engine.options.get("UCI_Elo")
    if option is not None:
        try:
            if option.min is not None:
                elo_min = int(option.min)
            if option.max is not None:
                elo_max = int(option.max)
        except (TypeError, ValueError):
            pass
    info["elo_min"] = elo_min
    info["elo_max"] = elo_max
    return info


def _friendly_open_error(path: str, exc: Exception) -> str:
    return f"Не удалось запустить Stockfish по пути «{path}»: {exc}"


def _pv_to_san(board: chess.Board, moves: list[chess.Move], limit: int = PV_MAX_PLIES) -> list[str]:
    replay = board.copy(stack=False)
    result: list[str] = []
    for move in moves[:limit]:
        try:
            if move not in replay.legal_moves:
                break
            result.append(replay.san(move))
            replay.push(move)
        except Exception:
            break
    return result


@dataclass
class _Task:
    fen: str
    depth: int
    time_limit: float
    tag: str = "live"
    kind: str = "live"
    batch_id: int = 0


# ---------------------------------------------------------------------------
# Анализ
# ---------------------------------------------------------------------------
class AnalysisWorker(QThread):
    ready = pyqtSignal(dict)
    failed = pyqtSignal(str)
    analysis_ready = pyqtSignal(dict)
    analysis_failed = pyqtSignal(str, str)
    batch_progress = pyqtSignal(int, int, int)  # batch_id, done, total
    batch_finished = pyqtSignal(int)

    def __init__(self, path: str, hash_mb: int = 128, threads: int = 2, parent=None) -> None:
        super().__init__(parent)
        self._path = path
        self._hash_mb = int(hash_mb)
        self._threads = int(threads)
        self._cond = threading.Condition()
        self._priority: deque[_Task] = deque()
        self._batch: deque[_Task] = deque()
        self._batch_id = 0
        self._batch_total = 0
        self._batch_done = 0
        self._cancel_current = False
        self._stop = False
        self._engine: chess.engine.SimpleEngine | None = None
        self._engine_dead = False
        self._inflight: _Task | None = None

    # ---- управление из главного потока -----------------------------------
    def request_live(self, fens: list[str], depth: int, time_limit: float, tag: str = "live") -> None:
        """Срочный анализ (текущая позиция / необходимые для классификации FEN)."""
        tasks = [_Task(fen=fen, depth=int(depth), time_limit=float(time_limit), tag=tag, kind="live") for fen in fens]
        if not tasks:
            return
        with self._cond:
            self._priority.clear()
            self._priority.extend(tasks)
            self._cancel_current = True
            self._cond.notify_all()

    def start_batch(self, fens: list[str], depth: int, time_limit: float, tag: str = "batch") -> int:
        """Запускает последовательный анализ списка позиций. Возвращает batch_id."""
        with self._cond:
            self._batch_id += 1
            bid = self._batch_id
            self._batch = deque(
                _Task(fen=fen, depth=int(depth), time_limit=float(time_limit), tag=tag, kind="batch", batch_id=bid)
                for fen in fens
            )
            self._batch_total = len(self._batch)
            self._batch_done = 0
            self._priority.clear()
            self._cancel_current = True
            self._cond.notify_all()
            return bid

    def cancel_all(self) -> None:
        with self._cond:
            self._batch_id += 1
            self._priority.clear()
            self._batch.clear()
            self._batch_total = 0
            self._batch_done = 0
            self._cancel_current = True
            self._cond.notify_all()

    def shutdown(self) -> None:
        with self._cond:
            self._stop = True
            self._batch_id += 1
            self._priority.clear()
            self._batch.clear()
            self._cancel_current = True
            self._cond.notify_all()

    # ---- поток ------------------------------------------------------------
    def run(self) -> None:  # noqa: C901 — линейный жизненный цикл воркера
        try:
            engine = chess.engine.SimpleEngine.popen_uci(self._path, **engine_popen_kwargs())
        except Exception as exc:  # noqa: BLE001
            self.failed.emit(_friendly_open_error(self._path, exc))
            return
        self._engine = engine
        try:
            engine.configure({"Threads": self._threads, "Hash": self._hash_mb})
        except Exception:
            pass
        self.ready.emit(_engine_info(engine))

        try:
            while True:
                with self._cond:
                    while not self._stop and not self._priority and not self._batch:
                        self._cond.wait(timeout=0.25)
                    if self._stop:
                        break
                    from_batch = False
                    if self._priority:
                        task = self._priority.popleft()
                    elif self._batch:
                        task = self._batch.popleft()
                        from_batch = True
                    else:
                        continue
                    self._cancel_current = False
                    self._inflight = task

                result = self._analyze(task)
                if self._engine_dead:
                    break

                if result is None:
                    with self._cond:
                        self._inflight = None
                        # Прерванную задачу пакета возвращаем в начало очереди,
                        # если пакет всё ещё актуален.
                        if from_batch and not self._stop and task.batch_id == self._batch_id:
                            self._batch.appendleft(task)
                    continue

                self.analysis_ready.emit(result)

                finished = False
                bid = done = total = 0
                with self._cond:
                    self._inflight = None
                    if from_batch and task.batch_id == self._batch_id:
                        self._batch_done += 1
                        bid, done, total = self._batch_id, self._batch_done, self._batch_total
                        finished = done >= total
                if from_batch and bid:
                    self.batch_progress.emit(bid, done, total)
                    if finished:
                        self.batch_finished.emit(bid)
                        with self._cond:
                            if self._batch_id == bid:
                                self._batch.clear()
        finally:
            self._engine = None
            try:
                engine.quit()
            except Exception:
                try:
                    engine.close()
                except Exception:
                    pass

    @staticmethod
    def _failure_result(task: _Task, message: str) -> dict[str, Any]:
        """Результат-заглушка: задача считается завершённой, но оценка не кэшируется."""
        return {
            "fen": task.fen,
            "failed": True,
            "error": message,
            "terminal": False,
            "lines": [],
            "best_move": None,
            "score_cp": 0,
            "mate": None,
            "depth": 0,
            "seldepth": 0,
            "nodes": 0,
            "nps": 0,
            "time": 0.0,
            "tag": task.tag,
            "kind": task.kind,
            "batch_id": task.batch_id,
        }

    def _analyze(self, task: _Task) -> dict[str, Any] | None:
        engine = self._engine
        if engine is None:
            return None
        try:
            board = chess.Board(task.fen)
        except Exception as exc:  # noqa: BLE001
            message = f"Некорректная позиция: {exc}"
            self.analysis_failed.emit(task.fen, message)
            return self._failure_result(task, message)

        terminal = terminal_analysis(board, task.fen)
        if terminal is not None:
            terminal.update({"tag": task.tag, "kind": task.kind, "batch_id": task.batch_id})
            return terminal

        limit = chess.engine.Limit(depth=task.depth, time=task.time_limit)
        lines_by_mpv: dict[int, dict[str, Any]] = {}
        try:
            with engine.analysis(board, limit, multipv=MULTIPV) as analysis:
                for info in analysis:
                    if info.get("score") is not None and info.get("pv"):
                        mpv = int(info.get("multipv", 1) or 1)
                        lines_by_mpv[mpv] = info
                    with self._cond:
                        cancelled = self._cancel_current or self._stop
                    if cancelled:
                        analysis.stop()
                        return None
        except chess.engine.EngineTerminatedError as exc:
            self._engine_dead = True
            self.failed.emit(f"Движок неожиданно завершил работу: {exc}")
            return None
        except Exception as exc:  # noqa: BLE001
            message = str(exc) or "Ошибка анализа позиции"
            self.analysis_failed.emit(task.fen, message)
            return self._failure_result(task, message)

        if not lines_by_mpv:
            message = "Движок не вернул оценку позиции."
            self.analysis_failed.emit(task.fen, message)
            return self._failure_result(task, message)

        lines: list[dict[str, Any]] = []
        for mpv in sorted(lines_by_mpv)[:MULTIPV]:
            info = lines_by_mpv[mpv]
            pov_score = info["score"].pov(chess.WHITE)
            mate = pov_score.mate()
            if mate is not None:
                cp = MATE_CP if mate > 0 else -MATE_CP
            else:
                cp = max(-MATE_CP, min(MATE_CP, int(pov_score.score())))
            pv_moves = list(info.get("pv") or [])
            pv_uci = [m.uci() for m in pv_moves[:PV_MAX_PLIES]]
            pv_san = _pv_to_san(board, pv_moves, PV_MAX_PLIES)
            lines.append({"mpv": mpv, "cp": cp, "mate": mate, "pv_uci": pv_uci, "pv_san": pv_san})

        if not lines:
            self.analysis_failed.emit(task.fen, "Движок не вернул оценку позиции.")
            return None

        depth = seldepth = nodes = nps = 0
        elapsed_ms = 0
        for info in lines_by_mpv.values():
            try:
                depth = max(depth, int(info.get("depth") or 0))
                seldepth = max(seldepth, int(info.get("seldepth") or 0))
                nodes = max(nodes, int(info.get("nodes") or 0))
                nps = max(nps, int(info.get("nps") or 0))
                elapsed_ms = max(elapsed_ms, int(info.get("time") or 0))
            except (TypeError, ValueError):
                continue

        top = lines[0]
        return {
            "fen": task.fen,
            "terminal": False,
            "score_cp": top["cp"],
            "mate": top["mate"],
            "best_move": top["pv_uci"][0] if top["pv_uci"] else None,
            "lines": lines,
            "depth": depth,
            "seldepth": seldepth,
            "nodes": nodes,
            "nps": nps,
            "time": elapsed_ms / 1000.0 if elapsed_ms else 0.0,
            "tag": task.tag,
            "kind": task.kind,
            "batch_id": task.batch_id,
        }


# ---------------------------------------------------------------------------
# Игра против Stockfish
# ---------------------------------------------------------------------------
class PlayWorker(QThread):
    ready = pyqtSignal(dict)
    failed = pyqtSignal(str)
    move_ready = pyqtSignal(int, str)  # request_id, move_uci
    thinking = pyqtSignal(int)

    def __init__(self, path: str, hash_mb: int = 64, parent=None) -> None:
        super().__init__(parent)
        self._path = path
        self._hash_mb = int(hash_mb)
        self._cond = threading.Condition()
        self._pending: dict[str, Any] | None = None
        self._stop = False
        self._last_elo: int | None = None
        self._engine: chess.engine.SimpleEngine | None = None

    def request_play(self, request_id: int, fen: str, elo: int, time_limit: float = 0.8) -> None:
        with self._cond:
            self._pending = {
                "request_id": int(request_id),
                "fen": fen,
                "elo": int(elo),
                "time_limit": float(time_limit),
            }
            self._cond.notify_all()

    def shutdown(self) -> None:
        with self._cond:
            self._stop = True
            self._pending = None
            self._cond.notify_all()

    def _wait_before_move(self, deadline: float) -> bool:
        """Ждёт паузу перед ходом; False — если поток остановлен или запрос устарел."""
        with self._cond:
            while True:
                if self._stop or self._pending is not None:
                    return False
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return True
                self._cond.wait(timeout=remaining)

    def _set_elo(self, elo: int) -> None:
        engine = self._engine
        if engine is None:
            return
        elo = max(FALLBACK_ELO_MIN, min(FALLBACK_ELO_MAX, int(elo)))
        if self._last_elo == elo:
            return
        if elo < STOCKFISH_ELO_MIN:
            # Программное ослабление: штатный ограничитель силы выключаем,
            # а глубину/время/случайность контролируем сами.
            params = weak_play_params(elo)
            options = {"UCI_LimitStrength": False, "MultiPV": int(params["multipv"])}
            try:
                engine.configure(options)
            except Exception:
                for fallback in ({"UCI_LimitStrength": False}, {"MultiPV": int(params["multipv"])}):
                    try:
                        engine.configure(fallback)
                    except Exception:
                        pass
        else:
            try:
                engine.configure({"UCI_LimitStrength": True, "UCI_Elo": int(elo), "MultiPV": 1})
            except Exception:
                # Запасной вариант, если конкретная сборка не поддерживает UCI_Elo.
                elo_min, elo_max = STOCKFISH_ELO_MIN, FALLBACK_ELO_MAX
                skill = round((max(elo_min, min(elo_max, elo)) - elo_min) / (elo_max - elo_min) * 20)
                for fallback in ({"Skill Level": int(max(0, min(20, skill)))}, {"UCI_LimitStrength": False}):
                    try:
                        engine.configure(fallback)
                    except Exception:
                        pass
        self._last_elo = elo

    def run(self) -> None:
        try:
            engine = chess.engine.SimpleEngine.popen_uci(self._path, **engine_popen_kwargs())
        except Exception as exc:  # noqa: BLE001
            self.failed.emit(_friendly_open_error(self._path, exc))
            return
        self._engine = engine
        try:
            engine.configure({"Threads": 1, "Hash": self._hash_mb})
        except Exception:
            pass
        self.ready.emit(_engine_info(engine))

        try:
            while True:
                with self._cond:
                    while not self._stop and self._pending is None:
                        self._cond.wait(timeout=0.25)
                    if self._stop:
                        break
                    task = self._pending
                    self._pending = None
                if task is None:
                    continue
                request_id = task["request_id"]
                self.thinking.emit(request_id)
                # Пауза имитирует раздумья человека; считаем её от начала хода,
                # чтобы вместе с расчётом движка ход занимал 0.6–1.5 с.
                move_deadline = time.monotonic() + bot_think_delay()
                try:
                    board = chess.Board(task["fen"])
                    elo = int(task["elo"])
                    self._set_elo(elo)
                    if elo < STOCKFISH_ELO_MIN:
                        params = weak_play_params(elo)
                        movetime = min(float(task["time_limit"]), float(params["movetime"]))
                        limit = chess.engine.Limit(depth=int(params["depth"]), time=movetime)
                        infos = engine.analyse(board, limit, multipv=int(params["multipv"]))
                        entries = infos if isinstance(infos, list) else [infos]
                        candidates: list[chess.Move] = []
                        for entry in entries:
                            pv = entry.get("pv") or []
                            if not pv:
                                continue
                            move = pv[0]
                            if move in board.legal_moves and move not in candidates:
                                candidates.append(move)
                        if not candidates:
                            self.failed.emit("Движок не нашёл допустимого хода в этой позиции.")
                            continue
                        chosen_uci = random.choice(candidates).uci()
                    else:
                        limit = chess.engine.Limit(time=task["time_limit"])
                        play_result = engine.play(board, limit, info=chess.engine.INFO_NONE)
                        if play_result.move is None:
                            self.failed.emit("Движок не нашёл допустимого хода в этой позиции.")
                            continue
                        chosen_uci = play_result.move.uci()
                except chess.engine.EngineTerminatedError as exc:
                    self.failed.emit(f"Движок неожиданно завершил работу: {exc}")
                    break
                except Exception as exc:  # noqa: BLE001
                    self.failed.emit(f"Stockfish не смог выбрать ход: {exc}")
                    continue
                if self._stop:
                    break
                if not self._wait_before_move(move_deadline):
                    # Поток закрывается или пришёл новый запрос — старый ход не нужен.
                    continue
                self.move_ready.emit(request_id, chosen_uci)
        finally:
            self._engine = None
            try:
                engine.quit()
            except Exception:
                try:
                    engine.close()
                except Exception:
                    pass


def wait_thread(thread: QThread | None, timeout_ms: int = 6000) -> None:
    """Аккуратно дожидается завершения потока, не роняя приложение."""
    if thread is None:
        return
    try:
        if thread.isRunning():
            thread.quit()
            if not thread.wait(timeout_ms):
                thread.terminate()
                thread.wait(1000)
    except RuntimeError:
        pass
