// Встроенная база тактических задач GambitChess (65 проверенных позиций, 800–2200).
// Каждая последовательность проверена движком и chess.js: ходы игрока — на чётных индексах.
export type PuzzleTheme =
  | 'mate1'
  | 'mate2'
  | 'mate3'
  | 'fork'
  | 'pin'
  | 'double'
  | 'smothered'
  | 'deflection';

export interface Puzzle {
  id: string;
  fen: string;
  /** SAN-ходы решения: игрок, ответ соперника, снова игрок… */
  solution: string[];
  rating: number;
  theme: PuzzleTheme;
  title: string;
}

export const PUZZLE_THEME_LABELS: Record<PuzzleTheme, string> = {
  mate1: 'Мат в 1 ход',
  mate2: 'Мат в 2 хода',
  mate3: 'Мат в 3 хода',
  fork: 'Вилка',
  pin: 'Связка',
  double: 'Двойной удар',
  smothered: 'Спёртый мат',
  deflection: 'Отвлечение',
};

export const PUZZLES: Puzzle[] = [
  {
    "id": "mate1-w-1",
    "theme": "mate1",
    "rating": 800,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/8/8/1K4Q1/8/k7 w - - 0 1",
    "solution": [
      "Qe1#"
    ]
  },
  {
    "id": "mate1-w-2",
    "theme": "mate1",
    "rating": 827,
    "title": "Мат в 1 ход",
    "fen": "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1",
    "solution": [
      "Qe8#"
    ]
  },
  {
    "id": "mate1-b-1",
    "theme": "mate1",
    "rating": 850,
    "title": "Мат в 1 ход",
    "fen": "6K1/8/6k1/8/8/8/3q4/8 b - - 0 1",
    "solution": [
      "Qd8#"
    ]
  },
  {
    "id": "mate1-w-3",
    "theme": "mate1",
    "rating": 855,
    "title": "Мат в 1 ход",
    "fen": "8/8/5Q2/8/8/3K4/8/3k4 w - - 0 1",
    "solution": [
      "Qa1#"
    ]
  },
  {
    "id": "mate1-w-4",
    "theme": "mate1",
    "rating": 883,
    "title": "Мат в 1 ход",
    "fen": "3k4/8/3K4/8/8/8/8/Q7 w - - 0 1",
    "solution": [
      "Qa8#"
    ]
  },
  {
    "id": "mate1-b-2",
    "theme": "mate1",
    "rating": 891,
    "title": "Мат в 1 ход",
    "fen": "6K1/8/6k1/2q5/8/8/8/8 b - - 0 1",
    "solution": [
      "Qc8#"
    ]
  },
  {
    "id": "fork-p-1",
    "theme": "fork",
    "rating": 900,
    "title": "Пешка: вилка",
    "fen": "8/1kpr4/8/1KP5/8/8/8/7R w - - 0 1",
    "solution": [
      "c6+",
      "Kc8",
      "cxd7+"
    ]
  },
  {
    "id": "mate1-w-5",
    "theme": "mate1",
    "rating": 911,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/Q7/8/8/8/5K1k w - - 0 1",
    "solution": [
      "Qh5#"
    ]
  },
  {
    "id": "mate1-b-3",
    "theme": "mate1",
    "rating": 933,
    "title": "Мат в 1 ход",
    "fen": "5K2/8/5k2/8/8/8/8/7q b - - 0 1",
    "solution": [
      "Qh8#"
    ]
  },
  {
    "id": "mate1-w-6",
    "theme": "mate1",
    "rating": 938,
    "title": "Мат в 1 ход",
    "fen": "5k2/8/4K3/4Q3/8/8/8/8 w - - 0 1",
    "solution": [
      "Qh8#"
    ]
  },
  {
    "id": "fork-p-3",
    "theme": "fork",
    "rating": 950,
    "title": "Пешка: вилка",
    "fen": "8/1kpn4/8/1KP5/8/8/8/7R w - - 0 1",
    "solution": [
      "c6+",
      "Kb8",
      "cxd7"
    ]
  },
  {
    "id": "pin-r-1",
    "theme": "pin",
    "rating": 950,
    "title": "Связка: возьмите связанную фигуру",
    "fen": "4k3/4n3/3K4/8/8/8/8/4R3 w - - 0 1",
    "solution": [
      "Rxe7+"
    ]
  },
  {
    "id": "mate1-w-7",
    "theme": "mate1",
    "rating": 966,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/8/8/8/2Q5/k1K5 w - - 0 1",
    "solution": [
      "Qb1#"
    ]
  },
  {
    "id": "mate1-b-4",
    "theme": "mate1",
    "rating": 975,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/K1k5/8/4q3/8/8 b - - 0 1",
    "solution": [
      "Qa3#"
    ]
  },
  {
    "id": "mate1-w-8",
    "theme": "mate1",
    "rating": 994,
    "title": "Мат в 1 ход",
    "fen": "6k1/8/3Q2K1/8/8/8/8/8 w - - 0 1",
    "solution": [
      "Qd8#"
    ]
  },
  {
    "id": "fork-p-2",
    "theme": "fork",
    "rating": 1000,
    "title": "Пешка: вилка",
    "fen": "8/3kpr2/8/3KP3/8/8/8/7R w - - 0 1",
    "solution": [
      "e6+",
      "Ke8",
      "Rc1"
    ]
  },
  {
    "id": "pin-b-1",
    "theme": "pin",
    "rating": 1000,
    "title": "Связка по диагонали",
    "fen": "7k/6n1/6K1/8/8/8/1B6/8 w - - 0 1",
    "solution": [
      "Bxg7+"
    ]
  },
  {
    "id": "mate1-b-5",
    "theme": "mate1",
    "rating": 1016,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/8/8/1k4q1/8/1K6 b - - 0 1",
    "solution": [
      "Qe1#"
    ]
  },
  {
    "id": "mate1-w-9",
    "theme": "mate1",
    "rating": 1022,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/8/8/5K2/4Q3/7k w - - 0 1",
    "solution": [
      "Qg2#"
    ]
  },
  {
    "id": "mate1-w-10",
    "theme": "mate1",
    "rating": 1050,
    "title": "Мат в 1 ход",
    "fen": "5Q2/7k/5K2/8/8/8/8/8 w - - 0 1",
    "solution": [
      "Qg7#"
    ]
  },
  {
    "id": "pin-r-2",
    "theme": "pin",
    "rating": 1050,
    "title": "Связка: возьмите связанную фигуру",
    "fen": "4k3/4b3/3K4/8/8/8/8/4R3 w - - 0 1",
    "solution": [
      "Rxe7+"
    ]
  },
  {
    "id": "mate1-b-6",
    "theme": "mate1",
    "rating": 1058,
    "title": "Мат в 1 ход",
    "fen": "8/8/8/8/8/K7/2kq4/8 b - - 0 1",
    "solution": [
      "Qa5#"
    ]
  },
  {
    "id": "double-q-r1",
    "theme": "double",
    "rating": 1100,
    "title": "Ферзь: двойной удар",
    "fen": "1r5k/8/8/8/4Q3/8/8/7K w - - 0 1",
    "solution": [
      "Qe5+",
      "Kh7",
      "Qxb8"
    ]
  },
  {
    "id": "mate1-b-7",
    "theme": "mate1",
    "rating": 1100,
    "title": "Мат в 1 ход",
    "fen": "3q4/8/8/8/8/8/2k5/K7 b - - 0 1",
    "solution": [
      "Qa5#"
    ]
  },
  {
    "id": "mate2-w-1",
    "theme": "mate2",
    "rating": 1100,
    "title": "Мат в 2 хода",
    "fen": "3k4/1Q6/8/3K4/8/8/8/8 w - - 0 1",
    "solution": [
      "Ke6",
      "Ke8",
      "Qe7#"
    ]
  },
  {
    "id": "pin-b-2",
    "theme": "pin",
    "rating": 1100,
    "title": "Связка по диагонали",
    "fen": "7k/6r1/6K1/8/8/8/1B6/8 w - - 0 1",
    "solution": [
      "Bxg7+"
    ]
  },
  {
    "id": "double-q-r2",
    "theme": "double",
    "rating": 1150,
    "title": "Ферзь: двойной удар",
    "fen": "1r5k/8/8/8/8/8/4Q3/7K w - - 0 1",
    "solution": [
      "Qe5+",
      "Kg8",
      "Qxb8+"
    ]
  },
  {
    "id": "fork-n-r1",
    "theme": "fork",
    "rating": 1150,
    "title": "Конь: вилка на ладью",
    "fen": "3r3k/8/8/6N1/8/8/8/R5K1 w - - 0 1",
    "solution": [
      "Nf7+",
      "Kg7",
      "Nxd8"
    ]
  },
  {
    "id": "mate2-b-1",
    "theme": "mate2",
    "rating": 1150,
    "title": "Мат в 2 хода",
    "fen": "2k5/8/K7/8/7q/8/8/8 b - - 0 1",
    "solution": [
      "Qb4",
      "Ka7",
      "Qb7#"
    ]
  },
  {
    "id": "mate2-w-2",
    "theme": "mate2",
    "rating": 1150,
    "title": "Мат в 2 хода",
    "fen": "7k/8/8/7K/1Q6/8/8/8 w - - 0 1",
    "solution": [
      "Kg6",
      "Kg8",
      "Qb8#"
    ]
  },
  {
    "id": "pin-r-3",
    "theme": "pin",
    "rating": 1150,
    "title": "Связка: возьмите связанную фигуру",
    "fen": "4k3/4r3/3K4/8/8/8/8/4R3 w - - 0 1",
    "solution": [
      "Rxe7+"
    ]
  },
  {
    "id": "double-b-1",
    "theme": "double",
    "rating": 1200,
    "title": "Слон: двойной удар",
    "fen": "1k6/6r1/8/8/8/2r1B2P/2P3P1/R5K1 w - - 0 1",
    "solution": [
      "Bd4",
      "Rcc7",
      "Bxg7"
    ]
  },
  {
    "id": "fork-n-r2",
    "theme": "fork",
    "rating": 1200,
    "title": "Конь: вилка на ладью",
    "fen": "3r3k/8/7N/8/8/8/8/R6K w - - 0 1",
    "solution": [
      "Nf7+",
      "Kg7",
      "Nxd8"
    ]
  },
  {
    "id": "mate2-b-2",
    "theme": "mate2",
    "rating": 1200,
    "title": "Мат в 2 хода",
    "fen": "6q1/8/8/5k2/8/7K/8/8 b - - 0 1",
    "solution": [
      "Qg1",
      "Kh4",
      "Qg4#"
    ]
  },
  {
    "id": "mate2-w-3",
    "theme": "mate2",
    "rating": 1200,
    "title": "Мат в 2 хода",
    "fen": "5Q2/8/8/8/8/8/4K3/7k w - - 0 1",
    "solution": [
      "Kf2",
      "Kh2",
      "Qh6#"
    ]
  },
  {
    "id": "double-b-2",
    "theme": "double",
    "rating": 1250,
    "title": "Слон: двойной удар",
    "fen": "1k6/6r1/8/2B5/8/2r4P/2P3P1/R5K1 w - - 0 1",
    "solution": [
      "Bd4",
      "Rgc7",
      "Bxc3"
    ]
  },
  {
    "id": "double-q-r3",
    "theme": "double",
    "rating": 1250,
    "title": "Ферзь: двойной удар",
    "fen": "6k1/2r5/8/8/8/8/8/1Q5K w - - 0 1",
    "solution": [
      "Qb8+",
      "Kf7",
      "Qxc7+"
    ]
  },
  {
    "id": "fork-n-r3",
    "theme": "fork",
    "rating": 1250,
    "title": "Конь: вилка на ладью",
    "fen": "3r3k/8/8/4N3/8/8/8/KR6 w - - 0 1",
    "solution": [
      "Nf7+",
      "Kg7",
      "Nxd8"
    ]
  },
  {
    "id": "mate2-b-3",
    "theme": "mate2",
    "rating": 1250,
    "title": "Мат в 2 хода",
    "fen": "8/5k1K/8/8/8/6P1/q2P4/8 b - - 0 1",
    "solution": [
      "Qb1+",
      "d3",
      "Qh1#"
    ]
  },
  {
    "id": "mate2-w-4",
    "theme": "mate2",
    "rating": 1250,
    "title": "Мат в 2 хода",
    "fen": "6k1/4K3/8/8/7Q/8/8/8 w - - 0 1",
    "solution": [
      "Kf6",
      "Kf8",
      "Qh8#"
    ]
  },
  {
    "id": "double-q-r4",
    "theme": "double",
    "rating": 1300,
    "title": "Ферзь: двойной удар",
    "fen": "6k1/2r5/8/8/8/8/1Q6/K7 w - - 0 1",
    "solution": [
      "Qb8+",
      "Kf7",
      "Qxc7+"
    ]
  },
  {
    "id": "mate2-b-4",
    "theme": "mate2",
    "rating": 1300,
    "title": "Мат в 2 хода",
    "fen": "7K/8/8/2q3k1/8/8/8/8 b - - 0 1",
    "solution": [
      "Kg6",
      "Kg8",
      "Qc8#"
    ]
  },
  {
    "id": "mate2-w-5",
    "theme": "mate2",
    "rating": 1300,
    "title": "Мат в 2 хода",
    "fen": "4k3/8/4K3/8/8/8/4Q3/8 w - - 0 1",
    "solution": [
      "Qe5",
      "Kf8",
      "Qh8#"
    ]
  },
  {
    "id": "mate2-b-5",
    "theme": "mate2",
    "rating": 1350,
    "title": "Мат в 2 хода",
    "fen": "1K6/8/8/k7/8/7q/8/8 b - - 0 1",
    "solution": [
      "Kb6",
      "Ka8",
      "Qc8#"
    ]
  },
  {
    "id": "mate2-w-6",
    "theme": "mate2",
    "rating": 1350,
    "title": "Мат в 2 хода",
    "fen": "k7/8/3K4/8/6Q1/8/8/8 w - - 0 1",
    "solution": [
      "Kc7",
      "Ka7",
      "Qa4#"
    ]
  },
  {
    "id": "mate2-b-6",
    "theme": "mate2",
    "rating": 1400,
    "title": "Мат в 2 хода",
    "fen": "K7/8/3k4/8/8/8/8/3q4 b - - 0 1",
    "solution": [
      "Kc7",
      "Ka7",
      "Qa1#"
    ]
  },
  {
    "id": "pin-r-4",
    "theme": "pin",
    "rating": 1400,
    "title": "Связка: возьмите связанную фигуру",
    "fen": "4k3/4q3/3K4/8/8/8/8/4R3 w - - 0 1",
    "solution": [
      "Rxe7+"
    ]
  },
  {
    "id": "pin-b-3",
    "theme": "pin",
    "rating": 1450,
    "title": "Связка по диагонали",
    "fen": "7k/6q1/6K1/8/8/8/1B6/8 w - - 0 1",
    "solution": [
      "Bxg7+"
    ]
  },
  {
    "id": "fork-n-q1",
    "theme": "fork",
    "rating": 1500,
    "title": "Конь: вилка на ферзя",
    "fen": "3q3k/8/8/6N1/8/8/8/R5K1 w - - 0 1",
    "solution": [
      "Nf7+",
      "Kg7",
      "Nxd8"
    ]
  },
  {
    "id": "fork-n-q2",
    "theme": "fork",
    "rating": 1550,
    "title": "Конь: вилка на ферзя",
    "fen": "3q3k/8/7N/8/8/8/8/R6K w - - 0 1",
    "solution": [
      "Nf7+",
      "Kg7",
      "Nxd8"
    ]
  },
  {
    "id": "fork-n-q3",
    "theme": "fork",
    "rating": 1600,
    "title": "Конь: вилка на ферзя",
    "fen": "3q3k/8/8/4N3/8/8/8/KR6 w - - 0 1",
    "solution": [
      "Nf7+",
      "Kg7",
      "Nxd8"
    ]
  },
  {
    "id": "mate3-w-1",
    "theme": "mate3",
    "rating": 1700,
    "title": "Мат в 3 хода",
    "fen": "8/7Q/1K6/8/k7/8/8/8 w - - 0 1",
    "solution": [
      "Qb1",
      "Ka3",
      "Kc5",
      "Ka4",
      "Qb4#"
    ]
  },
  {
    "id": "mate3-b-1",
    "theme": "mate3",
    "rating": 1800,
    "title": "Мат в 3 хода",
    "fen": "1K6/8/8/3k3q/8/8/8/8 b - - 0 1",
    "solution": [
      "Qh7",
      "Kc8",
      "Kc6",
      "Kd8",
      "Qd7#"
    ]
  },
  {
    "id": "smother-1",
    "theme": "smothered",
    "rating": 1800,
    "title": "Спёртый мат",
    "fen": "5r1k/6pp/7N/8/8/1Q6/8/K7 w - - 0 1",
    "solution": [
      "Qg8+",
      "Rxg8",
      "Nf7#"
    ]
  },
  {
    "id": "mate3-w-2",
    "theme": "mate3",
    "rating": 1816,
    "title": "Мат в 3 хода",
    "fen": "1K2k3/7Q/8/8/8/8/8/8 w - - 0 1",
    "solution": [
      "Kc7",
      "Kf8",
      "Kd6",
      "Ke8",
      "Qg8#"
    ]
  },
  {
    "id": "smother-2",
    "theme": "smothered",
    "rating": 1850,
    "title": "Спёртый мат",
    "fen": "5r1k/6pp/7N/8/2Q5/8/8/K7 w - - 0 1",
    "solution": [
      "Qg8+",
      "Rxg8",
      "Nf7#"
    ]
  },
  {
    "id": "smother-3",
    "theme": "smothered",
    "rating": 1900,
    "title": "Спёртый мат",
    "fen": "5r1k/6pp/4Q2N/8/8/8/8/7K w - - 0 1",
    "solution": [
      "Qg8+",
      "Rxg8",
      "Nf7#"
    ]
  },
  {
    "id": "mate3-b-2",
    "theme": "mate3",
    "rating": 1933,
    "title": "Мат в 3 хода",
    "fen": "2K5/8/8/1k6/8/8/4q3/8 b - - 0 1",
    "solution": [
      "Qe7",
      "Kb8",
      "Kb6",
      "Kc8",
      "Qc7#"
    ]
  },
  {
    "id": "mate3-w-3",
    "theme": "mate3",
    "rating": 1933,
    "title": "Мат в 3 хода",
    "fen": "8/Q7/8/7k/8/8/5K2/8 w - - 0 1",
    "solution": [
      "Qg7",
      "Kh4",
      "Qg6",
      "Kh3",
      "Qg3#"
    ]
  },
  {
    "id": "deflect-1",
    "theme": "deflection",
    "rating": 1950,
    "title": "Отвлечение защитника",
    "fen": "3q2k1/5ppp/8/8/Q7/8/8/4R1K1 w - - 0 1",
    "solution": [
      "Re8+",
      "Qxe8",
      "Qxe8#"
    ]
  },
  {
    "id": "deflect-2",
    "theme": "deflection",
    "rating": 2000,
    "title": "Отвлечение защитника",
    "fen": "3q2k1/5ppp/8/1Q6/8/8/8/4R1K1 w - - 0 1",
    "solution": [
      "Re8+",
      "Qxe8",
      "Qxe8#"
    ]
  },
  {
    "id": "mate3-w-4",
    "theme": "mate3",
    "rating": 2050,
    "title": "Мат в 3 хода",
    "fen": "4Q3/8/8/8/3K4/8/k7/8 w - - 0 1",
    "solution": [
      "Qb8",
      "Ka1",
      "Kc3",
      "Ka2",
      "Qb2#"
    ]
  },
  {
    "id": "mate3-b-3",
    "theme": "mate3",
    "rating": 2066,
    "title": "Мат в 3 хода",
    "fen": "8/8/8/5q2/1k6/8/8/K7 b - - 0 1",
    "solution": [
      "Qf2",
      "Kb1",
      "Kb3",
      "Ka1",
      "Qe1#"
    ]
  },
  {
    "id": "deflect-3",
    "theme": "deflection",
    "rating": 2100,
    "title": "Отвлечение защитника",
    "fen": "4r1k1/8/8/q7/8/8/5PPP/3Q2K1 b - - 0 1",
    "solution": [
      "Re1+",
      "Qxe1",
      "Qxe1#"
    ]
  },
  {
    "id": "mate3-b-4",
    "theme": "mate3",
    "rating": 2200,
    "title": "Мат в 3 хода",
    "fen": "7K/8/8/4k3/5q2/8/8/8 b - - 0 1",
    "solution": [
      "Qg4",
      "Kh7",
      "Kf6",
      "Kh8",
      "Qg7#"
    ]
  }
];
