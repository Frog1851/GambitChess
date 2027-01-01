"""Чтение PGN (в том числе из Chess.com) и вспомогательные функции."""
from __future__ import annotations

import io
import textwrap
from dataclasses import dataclass, field

import chess
import chess.pgn


class PgnError(ValueError):
    """Понятная пользователю ошибка разбора PGN."""


@dataclass
class ParsedGame:
    headers: dict[str, str]
    moves: list[chess.Move]
    start_fen: str
    result: str
    raw: str = ""
    errors: list[str] = field(default_factory=list)


def _normalize_pgn(text: str) -> str:
    text = text.replace("\ufeff", "").replace("\r\n", "\n").replace("\r", "\n")
    # PGN иногда копируют из документации с общим отступом — убираем его,
    # иначе парсер не распознаёт теги в начале строки.
    text = textwrap.dedent(text)
    return text.strip()


def parse_pgn_text(text: str) -> ParsedGame:
    """Разбирает первую партию из PGN. Бросает PgnError с понятным текстом."""
    normalized = _normalize_pgn(text or "")
    if not normalized:
        raise PgnError("Вставьте PGN-партию в поле ниже.")

    try:
        game = chess.pgn.read_game(io.StringIO(normalized))
    except Exception as exc:  # noqa: BLE001 — любые ошибки парсера показываем пользователю
        raise PgnError(f"Не удалось разобрать PGN: {exc}") from exc

    if game is None:
        raise PgnError("В тексте не найдена шахматная партия. Проверьте, что вставлен полный PGN.")

    try:
        board = game.board()
    except Exception as exc:  # noqa: BLE001
        raise PgnError(f"Некорректная начальная позиция (FEN): {exc}") from exc

    start_fen = board.fen()
    moves: list[chess.Move] = []
    replay = board.copy(stack=False)
    for move in game.mainline_moves():
        if move not in replay.legal_moves:
            raise PgnError(f"Недопустимый ход {replay.san(move) if move else '?'} в записи партии.")
        moves.append(move)
        replay.push(move)

    errors = [str(e) for e in getattr(game, "errors", []) if str(e)]
    if errors:
        raise PgnError(f"Ошибка в записи PGN: {errors[0]}")
    if not moves:
        raise PgnError("В партии нет ходов — проверьте текст PGN.")

    headers = {str(k): str(v) for k, v in game.headers.items()}
    result = headers.get("Result", "*").strip() or "*"
    if result not in ("1-0", "0-1", "1/2-1/2", "*"):
        result = "*"

    return ParsedGame(
        headers=headers,
        moves=moves,
        start_fen=start_fen,
        result=result,
        raw=normalized,
        errors=errors,
    )


def pretty_result(result: str) -> str:
    return {
        "1-0": "1–0",
        "0-1": "0–1",
        "1/2-1/2": "½–½",
        "*": "В процессе",
    }.get(result, result or "*")


def result_description(result: str) -> str:
    return {
        "1-0": "Победа белых",
        "0-1": "Победа чёрных",
        "1/2-1/2": "Ничья",
        "*": "Партия не завершена",
    }.get(result, "")


def result_from_board(board: chess.Board) -> str:
    outcome = board.outcome(claim_draw=True)
    if outcome is None:
        return "*"
    if outcome.winner is None:
        return "1/2-1/2"
    return "1-0" if outcome.winner == chess.WHITE else "0-1"
