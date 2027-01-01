"""Генерация коротких звуковых эффектов для шахматного приложения GambitChess.

Скрипт использует только стандартную библиотеку Python и создаёт WAV-файлы
в каталоге assets/sounds. Запуск:  python tools/generate_sounds.py
"""
from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SR = 22050
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "sounds"


def _buffer(seconds: float) -> list[float]:
    return [0.0] * int(SR * seconds)


def _add(samples: list[float], start: float, func) -> None:
    offset = int(start * SR)
    for i in range(offset, len(samples)):
        t = (i - offset) / SR
        samples[i] += func(t)


def _noise_click(t: float, tau: float = 0.006, amp: float = 0.55, rng: random.Random | None = None) -> float:
    rng = rng or random
    n = rng.uniform(-1.0, 1.0)
    return amp * n * math.exp(-t / tau)


def _tone(t: float, freq: float, tau: float, amp: float = 0.6, attack: float = 0.004) -> float:
    env = (1 - math.exp(-t / attack)) * math.exp(-t / tau)
    return amp * env * math.sin(2 * math.pi * freq * t)


def _soften(samples: list[float], attack: float = 0.002, release: float = 0.02) -> None:
    n = len(samples)
    a = max(1, int(attack * SR))
    r = max(1, int(release * SR))
    for i in range(min(a, n)):
        samples[i] *= i / a
    for i in range(min(r, n)):
        samples[n - 1 - i] *= i / r


def _normalize(samples: list[float], peak: float = 0.86) -> list[float]:
    m = max((abs(x) for x in samples), default=0.0) or 1.0
    k = peak / m
    return [max(-1.0, min(1.0, x * k)) for x in samples]


def _write(name: str, samples: list[float]) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    samples = _normalize(samples)
    path = OUT_DIR / name
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(b"".join(struct.pack("<h", int(x * 32767)) for x in samples))
    print(f"  {path.relative_to(ROOT)}  ({len(samples) / SR:.2f} c)")


def make_move() -> list[float]:
    rng = random.Random(11)
    s = _buffer(0.085)
    _add(s, 0.0, lambda t: _noise_click(t, 0.005, 0.50, rng) + _tone(t, 520, 0.018, 0.55) + _tone(t, 190, 0.030, 0.30))
    _soften(s)
    return s


def make_capture() -> list[float]:
    rng = random.Random(29)
    s = _buffer(0.14)
    _add(s, 0.0, lambda t: _noise_click(t, 0.007, 0.65, rng) + _tone(t, 320, 0.022, 0.55) + _tone(t, 150, 0.045, 0.48))
    _add(s, 0.028, lambda t: _noise_click(t, 0.005, 0.30, rng) + _tone(t, 240, 0.020, 0.30))
    _soften(s)
    return s


def make_castle() -> list[float]:
    rng = random.Random(53)
    s = _buffer(0.17)
    for start, amp in ((0.0, 0.9), (0.085, 0.75)):
        _add(s, start, lambda t, a=amp: a * (_noise_click(t, 0.005, 0.42, rng) + _tone(t, 470, 0.018, 0.52) + _tone(t, 170, 0.028, 0.26)))
    _soften(s)
    return s


def make_check() -> list[float]:
    s = _buffer(0.32)
    _add(s, 0.0, lambda t: _tone(t, 880, 0.075, 0.58) + 0.20 * _tone(t, 1760, 0.045, 0.5))
    _add(s, 0.115, lambda t: _tone(t, 1174.66, 0.105, 0.62) + 0.20 * _tone(t, 2349.3, 0.055, 0.5))
    _soften(s, 0.002, 0.035)
    return s


def make_end() -> list[float]:
    s = _buffer(0.78)
    notes = ((0.00, 523.25), (0.10, 659.25), (0.20, 783.99), (0.31, 1046.50))
    for start, freq in notes:
        _add(
            s,
            start,
            lambda t, f=freq: _tone(t, f, 0.16, 0.55) + 0.22 * _tone(t, f * 2, 0.07, 0.5) + 0.12 * _tone(t, f * 3, 0.035, 0.4),
        )
    _soften(s, 0.003, 0.08)
    return s


def main() -> None:
    print("Генерация звуков…")
    _write("move.wav", make_move())
    _write("capture.wav", make_capture())
    _write("castle.wav", make_castle())
    _write("check.wav", make_check())
    _write("end.wav", make_end())
    print("Готово.")


if __name__ == "__main__":
    main()
