"""Оценка позиций, классификация ходов и форматирование оценки.

Модуль не зависит от Qt: его можно использовать в тестах и в фоновом
потоке движка.
"""
from __future__ import annotations

import math
from typing import Any, Iterable

import chess

MATE_CP = 10_000

# Порог потери оценки (в сантипешках), начиная с которого ход попадает
# в соответствующую категорию.
INACCURACY_LOSS = 50
MISTAKE_LOSS = 100
BLUNDER_LOSS = 200
BRILLIANT_LOSS = 25

CATEGORIES: dict[str, dict[str, str]] = {
    "brilliant": {"label": "Бриллиантовый", "symbol": "!!", "color": "#1baca6"},
    "best": {"label": "Лучший", "symbol": "★", "color": "#96bc4b"},
    "excellent": {"label": "Отличный", "symbol": "!", "color": "#5c8bb0"},
    "inaccuracy": {"label": "Неточность", "symbol": "?!", "color": "#f0c15c"},
    "mistake": {"label": "Ошибка", "symbol": "?", "color": "#e6912c"},
    "blunder": {"label": "Зевок", "symbol": "??", "color": "#ca3431"},
}
CATEGORY_ORDER = ("brilliant", "best", "excellent", "inaccuracy", "mistake", "blunder")

PIECE_VALUES = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}


# ---------------------------------------------------------------------------
# Форматирование
# ---------------------------------------------------------------------------
def format_eval(score_cp: int, mate: int | None = None) -> str:
    """Оценка с точки зрения белых: +0.3, −1.2, +#4, −#2."""
    if mate is not None:
        return f"+#{mate}" if mate > 0 else f"−#{abs(mate)}"
    value = score_cp / 100.0
    if abs(value) < 0.05:
        return "0.0"
    return f"{value:+.1f}".replace("-", "−")


def format_eval_short(score_cp: int, mate: int | None = None) -> str:
    """Компактная подпись для шкалы оценки."""
    if mate is not None:
        return f"+#{mate}" if mate > 0 else f"−#{abs(mate)}"
    value = score_cp / 100.0
    if abs(value) < 0.05:
        return "0.0"
    if abs(value) >= 10:
        return f"{value:+.0f}".replace("-", "−")
    return f"{value:+.1f}".replace("-", "−")


def format_result_eval(result: dict[str, Any] | None) -> str:
    """Оценка для карточки линий с учётом терминальных позиций."""
    if result is None:
        return "0.0"
    if result.get("terminal"):
        if result.get("terminal_text") == "Мат":
            return "+Мат" if result.get("score_cp", 0) > 0 else "−Мат"
        return "Ничья"
    return format_eval(result.get("score_cp", 0), result.get("mate"))


def eval_bar_label(result: dict[str, Any] | None) -> str:
    """Короткая подпись внутри шкалы оценки."""
    if result is None:
        return "0.0"
    if result.get("terminal"):
        return "Мат" if result.get("terminal_text") == "Мат" else "½–½"
    if result.get("mate") is not None:
        m = result["mate"]
        return f"+#{m}" if m > 0 else f"−#{abs(m)}"
    return format_eval_short(result.get("score_cp", 0))


def eval_fraction(result: dict[str, Any] | None) -> float:
    """Доля белых в шкале оценки (0..1) по логистической модели Lichess."""
    if result is None:
        return 0.5
    if result.get("terminal"):
        if result.get("terminal_text") == "Мат":
            return 1.0 if result.get("score_cp", 0) > 0 else 0.0
        return 0.5
    cp = max(-MATE_CP, min(MATE_CP, int(result.get("score_cp", 0))))
    return 1.0 / (1.0 + math.exp(-0.00368208 * cp))


def format_nodes(nodes: int | None) -> str:
    if not nodes:
        return "0 узлов"
    if nodes >= 1_000_000:
        return f"{nodes / 1_000_000:.2f}M узлов"
    if nodes >= 1_000:
        return f"{nodes / 1_000:.0f}K узлов"
    return f"{nodes} узлов"


def plural_ru(n: int, one: str, few: str, many: str) -> str:
    n = abs(n) % 100
    if 11 <= n <= 19:
        return many
    n %= 10
    if n == 1:
        return one
    if 2 <= n <= 4:
        return few
    return many


def format_loss(cpl: int) -> str:
    """Текст «потеря 0.64 пешки»."""
    return f"{cpl / 100.0:.2f} пешки"


def format_move_prefix(move_number: int, turn_before: bool, san: str) -> str:
    return f"{move_number}. {san}" if turn_before == chess.WHITE else f"{move_number}... {san}"


# ---------------------------------------------------------------------------
# Классификация
# ---------------------------------------------------------------------------
def is_sacrifice(board_before: chess.Board, move: chess.Move) -> bool:
    """Евристика жертвы: фигура (не пешка и не король) отдаётся дешевле,
    чем её стоимость за вычетом взятого материала.

    Учитываются только легальные взятия этой фигуры соперником.
    """
    piece = board_before.piece_at(move.from_square)
    if piece is None or piece.piece_type in (chess.PAWN, chess.KING):
        return False
    if board_before.is_castling(move):
        return False

    captured_value = 0
    if board_before.is_capture(move):
        if board_before.is_en_passant(move):
            captured_value = PIECE_VALUES[chess.PAWN]
        else:
            captured = board_before.piece_at(move.to_square)
            if captured is None:
                return False
            captured_value = PIECE_VALUES[captured.piece_type]

    invested = PIECE_VALUES[piece.piece_type] - captured_value
    if invested <= 0:
        return False

    after = board_before.copy(stack=False)
    after.push(move)
    moved = after.piece_at(move.to_square)
    if moved is None:
        return False

    cheapest_attacker: int | None = None
    for reply in after.legal_moves:
        if reply.to_square != move.to_square:
            continue
        attacker = after.piece_at(reply.from_square)
        if attacker is None:
            continue
        value = PIECE_VALUES[attacker.piece_type]
        if cheapest_attacker is None or value < cheapest_attacker:
            cheapest_attacker = value

    if cheapest_attacker is None:
        return False
    return invested - cheapest_attacker > 0


def classify_move(
    board_before: chess.Board,
    move: chess.Move,
    before: dict[str, Any],
    after: dict[str, Any],
) -> dict[str, Any]:
    """Классифицирует сыгранный ход по оценкам до и после него.

    ``before`` и ``after`` — результаты анализа из кэша (оценка всегда
    с точки зрения белых). Потеря считается с точки зрения игрока,
    делавшего ход.
    """
    mover = board_before.turn
    sign = 1 if mover == chess.WHITE else -1
    eval_before = sign * int(before.get("score_cp", 0))
    eval_after = sign * int(after.get("score_cp", 0))
    best_uci = before.get("best_move")
    is_best = best_uci == move.uci()

    loss = max(0, eval_before - eval_after)
    if is_best:
        # Точное совпадение с лучшей линией движка — потери нет.
        loss = 0
    loss = min(loss, 2 * MATE_CP)

    sacrifice = is_sacrifice(board_before, move)
    brilliant = bool(sacrifice and loss <= BRILLIANT_LOSS and eval_after >= -80)

    if brilliant:
        classification = "brilliant"
    elif is_best:
        classification = "best"
    elif loss < INACCURACY_LOSS:
        classification = "excellent"
    elif loss < MISTAKE_LOSS:
        classification = "inaccuracy"
    elif loss < BLUNDER_LOSS:
        classification = "mistake"
    else:
        classification = "blunder"

    best_san: str | None = None
    best_label: str | None = None
    lines = before.get("lines") or []
    if lines and lines[0].get("pv_san"):
        best_san = lines[0]["pv_san"][0]
        best_label = format_move_prefix(board_before.fullmove_number, mover == chess.WHITE, best_san)

    return {
        "classification": classification,
        "cpl": int(round(loss)),
        "best_move_uci": best_uci,
        "best_move_san": best_san,
        "best_move_label": best_label,
        "sacrifice": sacrifice,
        "eval_before_cp": eval_before,
        "eval_after_cp": eval_after,
    }


def classification_description(classification: str, cpl: int, best_label: str | None) -> str:
    """Короткое пояснение к оценке хода для карточки."""
    if classification == "brilliant":
        text = "Жертва, полностью оправданная расчётом."
        if best_label:
            text += f" Лучший ход: {best_label}."
        return text
    if classification == "best":
        return "Лучший ход в позиции — точно по линии Stockfish."
    if classification == "excellent":
        if cpl <= 5:
            return "Отличный ход — почти как лучший по линии Stockfish."
        return f"Очень точный ход, потеря всего {format_loss(cpl)}."
    if classification == "inaccuracy":
        base = f"Потеря {format_loss(cpl)}."
    elif classification == "mistake":
        base = f"Серьёзная неточность: потеря {format_loss(cpl)}."
    else:
        base = f"Критическая потеря — {format_loss(cpl)}."
    if best_label:
        base += f" Лучше было: {best_label}."
    return base


def category_counts(records: Iterable[Any]) -> dict[str, int]:
    counts = {key: 0 for key in CATEGORY_ORDER}
    for record in records:
        key = getattr(record, "classification", None)
        if key in counts:
            counts[key] += 1
    return counts


# ---------------------------------------------------------------------------
# Терминальные позиции
# ---------------------------------------------------------------------------
def terminal_analysis(board: chess.Board, fen: str | None = None) -> dict[str, Any] | None:
    """Синтетический результат для мата/ничьей без обращения к движку."""
    outcome = board.outcome(claim_draw=False)
    if outcome is None:
        return None
    fen = fen or board.fen()
    termination = outcome.termination.name if outcome.termination is not None else "GAME_OVER"
    base: dict[str, Any] = {
        "fen": fen,
        "terminal": True,
        "termination": termination,
        "lines": [],
        "best_move": None,
        "depth": 0,
        "seldepth": 0,
        "nodes": 0,
        "nps": 0,
        "time": 0.0,
        "tag": "terminal",
        "kind": "terminal",
        "batch_id": 0,
    }
    if outcome.winner is None:
        base.update({"terminal_text": "Ничья", "score_cp": 0, "mate": None})
    else:
        white_won = outcome.winner == chess.WHITE
        base.update(
            {
                "terminal_text": "Мат",
                "score_cp": MATE_CP if white_won else -MATE_CP,
                "mate": 1 if white_won else -1,
            }
        )
    return base


DRAW_REASONS = {
    "STALEMATE": "Пат — у короля нет ходов, но шаха тоже нет.",
    "INSUFFICIENT_MATERIAL": "Недостаточно материала для мата.",
    "SEVENTYFIVE_MOVES": "Правило 75 ходов без взятий и ходов пешками.",
    "FIVEFOLD_REPETITION": "Пятикратное повторение позиции.",
    "FIFTY_MOVES": "Правило 50 ходов.",
    "THREEFOLD_REPETITION": "Троекратное повторение позиции.",
}


def termination_text(termination: str) -> str:
    mapping = {
        "CHECKMATE": "Мат",
        "STALEMATE": "Пат",
        "INSUFFICIENT_MATERIAL": "Недостаточно материала",
        "SEVENTYFIVE_MOVES": "Правило 75 ходов",
        "FIVEFOLD_REPETITION": "Пятикратное повторение",
        "FIFTY_MOVES": "Правило 50 ходов",
        "THREEFOLD_REPETITION": "Троекратное повторение",
    }
    return mapping.get(termination, "Партия завершена")
