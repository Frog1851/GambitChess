// Чтение PGN (в том числе из Chess.com) и вспомогательные функции (порт pgn.py).
import { Chess, validateFen } from 'chess.js';
import type { ParsedGame } from '../types';
import { START_FEN } from '../types';

export class PgnError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PgnError';
  }
}

function dedent(text: string): string {
  const lines = text.split('\n');
  let minIndent: number | null = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = line.match(/^[ \t]*/);
    const indent = match ? match[0].length : 0;
    if (minIndent === null || indent < minIndent) minIndent = indent;
  }
  if (!minIndent) return text;
  return lines.map((line) => (line.trim() ? line.slice(minIndent!) : line)).join('\n');
}

function normalizePgn(text: string): string {
  let value = (text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  value = dedent(value);
  return value.trim();
}

function unescapeTag(value: string): string {
  return value.replace(/\\(["\\])/g, '$1');
}

function extractFirstGame(normalized: string): { tagText: string; movetext: string } {
  const lines = normalized.split('\n');
  const tagLines: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }
    if (line.startsWith('[')) {
      tagLines.push(line);
      i++;
      continue;
    }
    break;
  }
  const moveLines: string[] = [];
  let seenMoveText = false;
  for (; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('%')) continue;
    if (seenMoveText && /^\[\s*[A-Za-z0-9_]+\s+"/.test(trimmed)) break;
    if (trimmed) seenMoveText = true;
    moveLines.push(lines[i]);
  }
  return { tagText: tagLines.join('\n'), movetext: moveLines.join('\n') };
}

/** Убирает комментарии {…}, варианты (…), строковые комментарии ;… */
function stripCommentsAndVariations(text: string): string {
  let out = '';
  let braceDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) braceDepth--;
      if (braceDepth === 0) out += ' ';
      continue;
    }
    if (braceDepth > 0) continue;
    if (ch === ';') {
      while (i < text.length && text[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--;
      if (parenDepth === 0) out += ' ';
      continue;
    }
    if (parenDepth > 0) continue;
    out += ch;
  }
  return out;
}

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

interface TokenizeResult {
  tokens: string[];
  resultToken: string | null;
}

function tokenizeMovetext(movetext: string): TokenizeResult {
  const cleaned = stripCommentsAndVariations(movetext);
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  let resultToken: string | null = null;
  for (let raw of rawTokens) {
    let token = raw;
    if (RESULTS.has(token)) {
      resultToken = token;
      break;
    }
    // Номера ходов: «1.», «1...», «1.e4», «34...Qe5».
    token = token.replace(/^\d+\.+/, '');
    if (!token) continue;
    if (token.startsWith('$')) continue;
    if (/^\d+\.*$/.test(token)) continue;
    if (/^e\.?p\.?$/i.test(token)) continue;
    // NAG-аннотации и восклицательные знаки в конце SAN.
    token = token.replace(/\$\d+/g, '').replace(/[!?]+$/g, '');
    if (!token) continue;
    if (RESULTS.has(token)) {
      resultToken = token;
      break;
    }
    tokens.push(token);
  }
  return { tokens, resultToken };
}

function looksLikeMove(token: string): boolean {
  return /^([NBRQK][a-h]?[1-8]?x?[a-h][1-8]|[a-h](x[a-h])?[1-8](=[NBRQ])?|O-O(-O)?|[a-h][1-8]=[NBRQ])[+#]?$/.test(token);
}

/** Разбирает первую партию из PGN. Бросает PgnError с понятным текстом. */
export function parsePgnText(text: string): ParsedGame {
  const normalized = normalizePgn(text || '');
  if (!normalized) {
    throw new PgnError('Вставьте PGN-партию в поле ниже.');
  }

  const { tagText, movetext } = extractFirstGame(normalized);
  const headers: Record<string, string> = {};
  const tagRe = /\[\s*([A-Za-z0-9_+#=:-]+)\s+"((?:\\.|[^"\\])*)"\s*\]/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(tagText))) {
    headers[match[1]] = unescapeTag(match[2]);
  }
  const hasHeaders = Object.keys(headers).length > 0;

  const { tokens, resultToken } = tokenizeMovetext(movetext);

  if (!hasHeaders && !tokens.length) {
    throw new PgnError('В тексте не найдена шахматная партия. Проверьте, что вставлен полный PGN.');
  }
  if (!tokens.length) {
    throw new PgnError('В партии нет ходов — проверьте текст PGN.');
  }

  let startFen = START_FEN;
  if (headers.SetUp === '1' && headers.FEN) {
    startFen = headers.FEN;
    const validity = validateFen(startFen);
    if (!validity.ok) {
      throw new PgnError(`Некорректная начальная позиция (FEN): ${validity.error || 'ошибка FEN'}`);
    }
  }

  let board: Chess;
  try {
    board = new Chess(startFen);
  } catch (error) {
    throw new PgnError(`Некорректная начальная позиция (FEN): ${(error as Error).message}`);
  }

  const moves: { from: string; to: string; promotion?: string }[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    try {
      const moved = board.move(token);
      if (!moved) throw new Error('invalid');
      moves.push({
        from: moved.from,
        to: moved.to,
        ...(moved.promotion ? { promotion: moved.promotion } : {}),
      });
    } catch {
      if (!hasHeaders && index === 0 && !looksLikeMove(token)) {
        throw new PgnError('В тексте не найдена шахматная партия. Проверьте, что вставлен полный PGN.');
      }
      throw new PgnError(`Ошибка в записи PGN: недопустимый ход «${token}».`);
    }
  }

  if (!moves.length) {
    throw new PgnError('В партии нет ходов — проверьте текст PGN.');
  }

  let result = headers.Result && RESULTS.has(headers.Result.trim()) ? headers.Result.trim() : '*';
  if (!headers.Result && resultToken && RESULTS.has(resultToken)) {
    result = resultToken;
  }
  headers.Result = result;

  return {
    headers,
    moves,
    startFen,
    result,
    raw: normalized,
    errors: [],
  };
}

export const SAMPLE_PGN = `[Event "Париж (Опера)"]
[Site "Париж, Франция"]
[Date "1858.??.??"]
[White "Пол Морфи"]
[Black "Герцог Карл и граф Изуар"]
[Result "1-0"]
[ECO "C41"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5
6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6
15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0
`;
