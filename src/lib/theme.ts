// Тёмная тема приложения: палитра, темы доски и стили фигур (порт theme.py).

export const BG = '#0A0E14';
export const SURFACE = '#111823';
export const SURFACE_2 = '#17212E';
export const SURFACE_3 = '#1D2A3A';
export const BORDER = '#223041';
export const BORDER_SOFT = '#1A2533';
export const TEXT = '#EAF0F7';
export const MUTED = '#8C9BAB';
export const DIM = '#5E6E82';
export const ACCENT = '#3DDC97';
export const ACCENT_HOVER = '#58E7AB';
export const ACCENT_PRESSED = '#2BC485';
export const ON_ACCENT = '#06130E';
export const BLUE = '#5AA9FF';
export const AMBER = '#F4B740';
export const ORANGE = '#FF8A4C';
export const RED = '#FF5D6C';
export const CYAN = '#4CC9F0';
export const VIOLET = '#B79CFF';

export const ARROW_BEST = '#3DDC97';
export const ARROW_SECOND = '#5AA9FF';

// ---------------------------------------------------------------------------
// Темы интерфейса и акцентные цвета (значения CSS-переменных заданы в index.css)
// ---------------------------------------------------------------------------
export interface UiThemeOption {
  id: string;
  title: string;
  preview: {
    bg: string;
    surface: string;
    surface2: string;
    border: string;
    text: string;
    muted: string;
  };
}

export const UI_THEMES: UiThemeOption[] = [
  {
    id: 'dark',
    title: 'Тёмная (Chess.com)',
    preview: { bg: '#302E2B', surface: '#262421', surface2: '#3A3835', border: '#4A4743', text: '#F5F3EF', muted: '#B8B4AC' },
  },
  {
    id: 'amoled',
    title: 'AMOLED Чёрная',
    preview: { bg: '#000000', surface: '#0A0A0A', surface2: '#151515', border: '#262626', text: '#F2F2F2', muted: '#9A9A9A' },
  },
  {
    id: 'midnight',
    title: 'Полуночный синий',
    preview: { bg: '#070D1A', surface: '#0D1628', surface2: '#152340', border: '#24395C', text: '#E8F0FF', muted: '#8FA3C4' },
  },
  {
    id: 'light',
    title: 'Светлая классика',
    preview: { bg: '#F1EFEA', surface: '#FFFFFF', surface2: '#F5F3EF', border: '#D5D0C8', text: '#23211F', muted: '#6B665F' },
  },
];

export const DEFAULT_UI_THEME = 'dark';
export const UI_THEME_IDS = UI_THEMES.map((t) => t.id);

export function normalizeUiTheme(id: string | null | undefined): string {
  const key = String(id ?? '').trim().toLowerCase();
  return UI_THEME_IDS.includes(key) ? key : DEFAULT_UI_THEME;
}

export interface AccentOption {
  id: string;
  title: string;
  color: string;
  hover: string;
  pressed: string;
  onAccent: string;
}

export const ACCENT_COLORS: AccentOption[] = [
  { id: 'green', title: 'Зелёный', color: '#3DDC97', hover: '#58E7AB', pressed: '#2BC485', onAccent: '#06130E' },
  { id: 'blue', title: 'Синий', color: '#5AA9FF', hover: '#79B9FF', pressed: '#428FE8', onAccent: '#04101F' },
  { id: 'purple', title: 'Фиолетовый', color: '#B79CFF', hover: '#C9B4FF', pressed: '#9E80F0', onAccent: '#120A26' },
  { id: 'orange', title: 'Оранжевый', color: '#FF9A4C', hover: '#FFB06E', pressed: '#E88436', onAccent: '#1F0E02' },
];

export const DEFAULT_ACCENT = 'green';
export const ACCENT_IDS = ACCENT_COLORS.map((a) => a.id);

export function normalizeAccent(id: string | null | undefined): string {
  const key = String(id ?? '').trim().toLowerCase();
  return ACCENT_IDS.includes(key) ? key : DEFAULT_ACCENT;
}

export interface BoardTheme {
  id: string;
  title: string;
  light: string;
  dark: string;
  wood?: boolean;
  image?: string;
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'classic', title: 'Классика', light: '#EBECD0', dark: '#739552' },
  { id: 'walnut', title: 'Орех', light: '#D2B48C', dark: '#8B5A2B', wood: true, image: 'walnut.png' },
  { id: 'ice', title: 'Лёд', light: '#DEE3E6', dark: '#8CA2AD' },
  { id: 'slate', title: 'Графит', light: '#4B4E53', dark: '#2C2E33' },
  { id: '4fs27', title: 'Синяя', light: '#F2F6FA', dark: '#5596F2', image: '4fs27.png' },
  { id: '6m5lc', title: 'Небо и море', light: '#9EC8D3', dark: '#1F5A86', image: '6m5lc.png' },
  { id: '8_bit', title: '8 бит', light: '#F3F3F4', dark: '#6A9B41', image: '8_bit.png' },
  { id: '9rdwe', title: 'Зелёная', light: '#EBECD0', dark: '#739552', image: '9rdwe.png' },
  { id: 'bases', title: 'Основания', light: '#F0CCA1', dark: '#C26B37', image: 'bases.png' },
  { id: 'bju81', title: 'Турнир памяти Народицкого', light: '#FBFAE9', dark: '#CEA861', image: 'bju81.png' },
  { id: 'blue', title: 'Тёмно-синяя', light: '#EAE9D2', dark: '#4B7399', image: 'blue.png' },
  { id: 'brown', title: 'Коричневая', light: '#EDD6B0', dark: '#B88762', image: 'brown.png' },
  { id: 'bubblegum', title: 'Бабл-гам', light: '#FEFFFE', dark: '#FBD9E1', image: 'bubblegum.png' },
  { id: 'burled_wood', title: 'Каповое дерево', light: '#E2BC96', dark: '#7F492B', image: 'burled_wood.png' },
  { id: 'checkers', title: 'Шашечная', light: '#C64D52', dark: '#333333', image: 'checkers.png' },
  { id: 'dark_wood', title: 'Тёмное дерево', light: '#C7A872', dark: '#845C39', image: 'dark_wood.png' },
  { id: 'dash', title: 'Штрих', light: '#BF9359', dark: '#6F3B28', image: 'dash.png' },
  { id: 'g715q', title: 'Розовая', light: '#F5F0F1', dark: '#EC94A4', image: 'g715q.png' },
  { id: 'glass', title: 'Стекло', light: '#717B8E', dark: '#29303D', image: 'glass.png' },
  { id: 'graffiti', title: 'Граффити', light: '#A3A3A3', dark: '#AC9172', image: 'graffiti.png' },
  { id: 'icy_sea', title: 'Ледяное море', light: '#D4E0E5', dark: '#799CB1', image: 'icy_sea.png' },
  { id: 'light', title: 'Светлая', light: '#D8D9D8', dark: '#A8A9A8', image: 'light.png' },
  { id: 'lolz', title: 'Забава', light: '#E3EBEB', dark: '#A3ABAA', image: 'lolz.png' },
  { id: 'marble', title: 'Мрамор', light: '#C4BEA8', dark: '#6A6560', image: 'marble.png' },
  { id: 'metal', title: 'Металл', light: '#DDDDDD', dark: '#747474', image: 'metal.png' },
  { id: 'my2xa', title: 'Шахматный мюзикл', light: '#D7D4D4', dark: '#807B76', image: 'my2xa.png' },
  { id: 'neon', title: 'Неон', light: '#CACBCB', dark: '#685F5C', image: 'neon.png' },
  { id: 'newspaper', title: 'Газета', light: '#CFCEC5', dark: '#92918B', image: 'newspaper.png' },
  { id: 'ohdxn', title: 'Школьный оркестр', light: '#EADBB2', dark: '#858487', image: 'ohdxn.png' },
  { id: 'orange', title: 'Оранжевая', light: '#FAE4AE', dark: '#D18815', image: 'orange.png' },
  { id: 'parchment', title: 'Пергамент', light: '#DDD8B9', dark: '#BBA46D', image: 'parchment.png' },
  { id: 'purple', title: 'Фиолетовая', light: '#F0F1F0', dark: '#8476BA', image: 'purple.png' },
  { id: 'red', title: 'Красная', light: '#F5DBC3', dark: '#BB5746', image: 'red.png' },
  { id: 'sand', title: 'Песок', light: '#D9C9BB', dark: '#C6B09C', image: 'sand.png' },
  { id: 'sky', title: 'Небо', light: '#F0F1F0', dark: '#C4D8E4', image: 'sky.png' },
  { id: 'stone', title: 'Камень', light: '#B2AEA7', dark: '#4E4C4A', image: 'stone.png' },
  { id: 'tan', title: 'Бежевая', light: '#EDCBA5', dark: '#D8A46D', image: 'tan.png' },
  { id: 'tournament', title: 'Турнирная', light: '#EAE9E6', dark: '#32674B', image: 'tournament.png' },
  { id: 'translucent', title: 'Прозрачная', light: '#EFEFEF', dark: '#ABABAB', image: 'translucent.png' },
  { id: 'z4m3d', title: 'Кубок мира по киберспорту 2026', light: '#F7F7F7', dark: '#CCAA6C', image: 'z4m3d.png' },
];

export const BOARD_THEME_MAP: Record<string, BoardTheme> = Object.fromEntries(
  BOARD_THEMES.map((t) => [t.id, t]),
);
export const DEFAULT_BOARD_THEME = BOARD_THEMES[0].id;

export function is_valid_board_theme(id: string | null | undefined): boolean {
  return !!id && id in BOARD_THEME_MAP;
}

export function get_board_theme(id: string | null | undefined): BoardTheme {
  return BOARD_THEME_MAP[id || ''] || BOARD_THEME_MAP[DEFAULT_BOARD_THEME];
}

export interface PieceStyle {
  id: string;
  title: string;
  /** Подпапка в pieces/; пустая строка — встроенный процедурный стиль. */
  folder: string;
}

export const PIECE_STYLES: PieceStyle[] = [
  { id: 'classic', title: 'Классический', folder: '' },
  { id: 'flat', title: 'Плоский минимализм', folder: '' },
  { id: 'volumetric', title: 'Объёмный', folder: '' },
  { id: 'outline', title: 'Контурный', folder: '' },
  { id: '3d_chesskid', title: '3D — Юный шахматист', folder: '3d_chesskid' },
  { id: '3d_plastic', title: '3D — Пластик', folder: '3d_plastic' },
  { id: '3d_staunton', title: '3D — Стаунтон', folder: '3d_staunton' },
  { id: '3d_wood', title: '3D — Дерево', folder: '3d_wood' },
  { id: '8qetl', title: 'Нео — Угол', folder: '8qetl' },
  { id: '8_bit', title: '8 бит', folder: '8_bit' },
  { id: 'alpha', title: 'Альфа', folder: 'alpha' },
  { id: 'bases', title: 'Основания', folder: 'bases' },
  { id: 'book', title: 'Книга', folder: 'book' },
  { id: 'bubblegum', title: 'Бабл-гам', folder: 'bubblegum' },
  { id: 'ca09k', title: 'Школьный оркестр', folder: 'ca09k' },
  { id: 'cases', title: 'Кейс', folder: 'cases' },
  { id: 'classic_set', title: 'Классика', folder: 'classic' },
  { id: 'club', title: 'Клуб', folder: 'club' },
  { id: 'condal', title: 'Кондаль', folder: 'condal' },
  { id: 'dash', title: 'Штрих', folder: 'dash' },
  { id: 'ejgfv', title: 'Нео', folder: 'ejgfv' },
  { id: 'game_room', title: 'Игровая комната', folder: 'game_room' },
  { id: 'glass', title: 'Стекло', folder: 'glass' },
  { id: 'gothic', title: 'Готика', folder: 'gothic' },
  { id: 'graffiti', title: 'Граффити', folder: 'graffiti' },
  { id: 'icy_sea', title: 'Ледяное море', folder: 'icy_sea' },
  { id: 'light', title: 'Свет', folder: 'light' },
  { id: 'lolz', title: 'Забава', folder: 'lolz' },
  { id: 'luca', title: 'Лука', folder: 'luca' },
  { id: 'marble', title: 'Мрамор', folder: 'marble' },
  { id: 'maya', title: 'Майя', folder: 'maya' },
  { id: 'metal', title: 'Металл', folder: 'metal' },
  { id: 'modern', title: 'Модерн', folder: 'modern' },
  { id: 'nature', title: 'Природа', folder: 'nature' },
  { id: 'neon', title: 'Неон', folder: 'neon' },
  { id: 'neo_wood', title: 'Нео-дерево', folder: 'neo_wood' },
  { id: 'newspaper', title: 'Газета', folder: 'newspaper' },
  { id: 'ocean', title: 'Океан', folder: 'ocean' },
  { id: 'sky', title: 'Небо', folder: 'sky' },
  { id: 'space', title: 'Космос', folder: 'space' },
  { id: 'tigers', title: 'Тигры', folder: 'tigers' },
  { id: 'tournament', title: 'Турнир', folder: 'tournament' },
  { id: 'vintage', title: 'Винтаж', folder: 'vintage' },
  { id: 'wood', title: 'Дерево', folder: 'wood' },
];

export const PIECE_STYLE_MAP: Record<string, PieceStyle> = Object.fromEntries(
  PIECE_STYLES.map((s) => [s.id, s]),
);
export const DEFAULT_PIECE_STYLE = PIECE_STYLES[0].id;

const PIECE_STYLE_ALIASES: Record<string, string> = {
  minimal: 'flat',
  minimalism: 'flat',
  minimalist: 'flat',
  volume: 'volumetric',
  volume_3d: 'volumetric',
  '3d': 'volumetric',
  contour: 'outline',
  line: 'outline',
};

export function normalize_piece_style(styleId: string | null | undefined): string {
  const raw = String(styleId ?? '').trim().toLowerCase();
  const key = PIECE_STYLE_ALIASES[raw] || raw;
  return key in PIECE_STYLE_MAP ? key : DEFAULT_PIECE_STYLE;
}

export function get_piece_style(styleId: string | null | undefined): PieceStyle {
  return PIECE_STYLE_MAP[normalize_piece_style(styleId)];
}

export const FONT_FAMILY = 'Segoe UI';
export const MONO_FAMILY = 'Cascadia Mono';
export const SYMBOL_FAMILY = 'Segoe UI Symbol';

/** #RRGGBB + alpha (0..255) -> rgba(r, g, b, a). */
export function rgba(hexColor: string, alpha: number): string {
  const h = hexColor.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${(alpha / 255).toFixed(4)})`;
}

/** Относительная яркость цвета (#RRGGBB) по sRGB. */
export function luminance(hexColor: string): number {
  const h = hexColor.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const [r, g, b] = channels.map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
