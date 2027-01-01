"""Модели данных партии: ходы и состояния режимов."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import chess


@dataclass
class MoveRecord:
    move: chess.Move
    san: str
    fen_before: str
    fen_after: str
    turn_before: bool
    move_number: int

    classification: str | None = None
    cpl: int | None = None
    best_move_uci: str | None = None
    best_move_san: str | None = None
    best_move_label: str | None = None
    sacrifice: bool = False
    eval_before_cp: int | None = None
    eval_after_cp: int | None = None

    @property
    def is_white(self) -> bool:
        return self.turn_before == chess.WHITE

    @property
    def uci(self) -> str:
        return self.move.uci()


@dataclass
class PlaySession:
    human_color: bool = chess.WHITE
    elo: int = 1800
    records: list[MoveRecord] = field(default_factory=list)
    over: bool = False
    thinking: bool = False
    result: str | None = None
    result_title: str = ""
    result_subtitle: str = ""
    result_kind: str = "info"
    engine_error: bool = False
    request_id: int = 0

    @property
    def engine_color(self) -> bool:
        return not self.human_color

    def board(self) -> chess.Board:
        board = chess.Board()
        for rec in self.records:
            board.push(rec.move)
        return board


@dataclass
class ReviewSession:
    records: list[MoveRecord] = field(default_factory=list)
    headers: dict[str, str] = field(default_factory=dict)
    result: str = "*"
    start_fen: str = chess.STARTING_FEN
    index: int = 0
    loaded: bool = False
    batch_id: int = 0
    batch_running: bool = False
    batch_done: int = 0
    batch_total: int = -1
    batch_error: bool = False

    def board(self, index: int | None = None) -> chess.Board:
        idx = self.index if index is None else index
        return build_board(self.start_fen, self.records, idx)

    def positions(self) -> list[str]:
        fens = [self.start_fen]
        fens.extend(rec.fen_after for rec in self.records)
        return fens


def reset_classifications(records: list[MoveRecord]) -> None:
    """Сбрасывает оценки ходов (например, после смены глубины анализа)."""
    for rec in records:
        rec.classification = None
        rec.cpl = None
        rec.best_move_uci = None
        rec.best_move_san = None
        rec.best_move_label = None
        rec.sacrifice = False
        rec.eval_before_cp = None
        rec.eval_after_cp = None


def build_board(start_fen: str, records: list[MoveRecord], index: int) -> chess.Board:
    if not records:
        return chess.Board(start_fen)
    if index <= 0:
        return chess.Board(records[0].fen_before)
    if index >= len(records):
        if records:
            return chess.Board(records[-1].fen_after)
    # Индекс — количество сделанных ходов (1..len(records)).
    return chess.Board(records[index - 1].fen_after)


def make_record(board: chess.Board, move: chess.Move) -> MoveRecord:
    """Создаёт запись хода, НЕ изменяя переданную доску."""
    fen_before = board.fen()
    san = board.san(move)
    move_number = board.fullmove_number
    turn_before = board.turn
    after = board.copy(stack=False)
    after.push(move)
    return MoveRecord(
        move=move,
        san=san,
        fen_before=fen_before,
        fen_after=after.fen(),
        turn_before=turn_before,
        move_number=move_number,
    )


def unique_in_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


def analysis_arrows(result: dict[str, Any] | None) -> list[tuple[int, int, str]]:
    """До двух стрелок лучших ходов из результата анализа."""
    if not result:
        return []
    arrows: list[tuple[int, int, str]] = []
    lines = result.get("lines") or []
    for i, line in enumerate(lines[:2]):
        pv = line.get("pv_uci") or []
        if not pv:
            continue
        try:
            move = chess.Move.from_uci(pv[0])
        except ValueError:
            continue
        if move.from_square == move.to_square:
            continue
        arrows.append((move.from_square, move.to_square, "best" if i == 0 else "second"))
    return arrows


def format_pv(fullmove: int, turn_white: bool, sans: list[str], max_plies: int = 12) -> str:
    """Нотация варианта с номерами ходов: «1. e4 e5 2. Nf3 Nc6 …»."""
    if not sans:
        return ""
    parts: list[str] = []
    move_no = int(fullmove)
    white_to_move = bool(turn_white)
    limit = min(len(sans), max_plies)
    for i in range(limit):
        san = sans[i]
        if white_to_move:
            parts.append(f"{move_no}. {san}")
        elif i == 0:
            parts.append(f"{move_no}... {san}")
        else:
            parts.append(san)
        if not white_to_move:
            move_no += 1
        white_to_move = not white_to_move
    text = " ".join(parts)
    if len(sans) > limit:
        text += " …"
    return text
