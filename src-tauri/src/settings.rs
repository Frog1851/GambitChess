//! Пути, настройки пользователя и вспомогательные функции.
//!
//! Формат `Документы/GambitChess/settings.json` полностью совместим с оригинальным
//! GambitChess v2.0 (вложенные ключи engine/path, engine/threads, analysis/depth и т.д.).
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub const DEFAULT_DEPTH: i32 = 14;
pub const DEFAULT_ELO: i32 = 1800;
pub const MIN_DEPTH: i32 = 10;
pub const MAX_DEPTH: i32 = 20;
pub const FALLBACK_ELO_MIN: i32 = 100;
pub const FALLBACK_ELO_MAX: i32 = 3190;

pub const DEFAULT_BOARD_THEME: &str = "classic";
pub const DEFAULT_PIECE_STYLE: &str = "classic";
pub const DEFAULT_TIME_CONTROL: &str = "none";
pub const DEFAULT_UI_THEME: &str = "dark";
pub const DEFAULT_ACCENT: &str = "green";

pub const TIME_CONTROL_IDS: &[&str] = &[
    "none", "1+0", "1+1", "2+1", "3+0", "3+2", "5+0", "5+3", "10+0", "10+5", "15+10",
];
pub const UI_THEME_IDS: &[&str] = &["dark", "amoled", "midnight", "light"];
pub const ACCENT_IDS: &[&str] = &["green", "blue", "purple", "orange"];

/// Допустимые идентификаторы тем доски (совпадает с theme.py оригинала).
pub const BOARD_THEME_IDS: &[&str] = &[
    "classic", "walnut", "ice", "slate", "4fs27", "6m5lc", "8_bit", "9rdwe", "bases", "bju81",
    "blue", "brown", "bubblegum", "burled_wood", "checkers", "dark_wood", "dash", "g715q",
    "glass", "graffiti", "icy_sea", "light", "lolz", "marble", "metal", "my2xa", "neon",
    "newspaper", "ohdxn", "orange", "parchment", "purple", "red", "sand", "sky", "stone", "tan",
    "tournament", "translucent", "z4m3d",
];

/// Допустимые идентификаторы стилей фигур (4 встроенных + 40 наборов из pieces/).
pub const PIECE_STYLE_IDS: &[&str] = &[
    "classic",
    "flat",
    "volumetric",
    "outline",
    "3d_chesskid",
    "3d_plastic",
    "3d_staunton",
    "3d_wood",
    "8qetl",
    "8_bit",
    "alpha",
    "bases",
    "book",
    "bubblegum",
    "ca09k",
    "cases",
    "classic_set",
    "club",
    "condal",
    "dash",
    "ejgfv",
    "game_room",
    "glass",
    "gothic",
    "graffiti",
    "icy_sea",
    "light",
    "lolz",
    "luca",
    "marble",
    "maya",
    "metal",
    "modern",
    "nature",
    "neon",
    "neo_wood",
    "newspaper",
    "ocean",
    "sky",
    "space",
    "tigers",
    "tournament",
    "vintage",
    "wood",
];

fn default_puzzle_rating() -> i32 {
    1000
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub engine_path: String,
    pub elo: i32,
    pub human_color: String,
    pub depth: i32,
    pub threads: i32,
    pub hash_mb: i32,
    pub sound: bool,
    pub arrows: bool,
    pub board_theme: String,
    pub piece_style: String,
    pub time_control: String,
    pub ui_theme: String,
    pub accent: String,
    #[serde(default = "default_puzzle_rating")]
    pub puzzle_rating: i32,
    #[serde(default)]
    pub puzzle_streak: i32,
    #[serde(default)]
    pub solved_puzzles: Vec<String>,
    #[serde(default)]
    pub lessons_completed: Vec<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            engine_path: String::new(),
            elo: DEFAULT_ELO,
            human_color: "white".to_string(),
            depth: DEFAULT_DEPTH,
            threads: 2,
            hash_mb: 128,
            sound: true,
            arrows: true,
            board_theme: DEFAULT_BOARD_THEME.to_string(),
            piece_style: DEFAULT_PIECE_STYLE.to_string(),
            time_control: DEFAULT_TIME_CONTROL.to_string(),
            ui_theme: DEFAULT_UI_THEME.to_string(),
            accent: DEFAULT_ACCENT.to_string(),
            puzzle_rating: default_puzzle_rating(),
            puzzle_streak: 0,
            solved_puzzles: Vec::new(),
            lessons_completed: Vec::new(),
        }
    }
}

pub fn normalize_time_control(id: &str) -> String {
    let key = id.trim().to_lowercase();
    if TIME_CONTROL_IDS.contains(&key.as_str()) {
        key
    } else {
        DEFAULT_TIME_CONTROL.to_string()
    }
}

pub fn normalize_ui_theme(id: &str) -> String {
    let key = id.trim().to_lowercase();
    if UI_THEME_IDS.contains(&key.as_str()) {
        key
    } else {
        DEFAULT_UI_THEME.to_string()
    }
}

pub fn normalize_accent(id: &str) -> String {
    let key = id.trim().to_lowercase();
    if ACCENT_IDS.contains(&key.as_str()) {
        key
    } else {
        DEFAULT_ACCENT.to_string()
    }
}

pub fn is_valid_board_theme(id: &str) -> bool {
    BOARD_THEME_IDS.contains(&id)
}

pub fn normalize_piece_style(id: &str) -> String {
    let key = id.trim().to_lowercase();
    let key = match key.as_str() {
        "minimal" | "minimalism" | "minimalist" => "flat",
        "volume" | "volume_3d" | "3d" => "volumetric",
        "contour" | "line" => "outline",
        other => other,
    };
    if PIECE_STYLE_IDS.contains(&key) {
        key.to_string()
    } else {
        DEFAULT_PIECE_STYLE.to_string()
    }
}

pub fn settings_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    home.join("Documents").join("GambitChess").join("settings.json")
}

fn app_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
}

/// Старый путь настроек: config/settings.json рядом с .exe.
fn legacy_settings_path() -> PathBuf {
    app_dir().join("config").join("settings.json")
}

fn migrate_legacy_settings() {
    let target = settings_path();
    if let Some(parent) = target.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let legacy = legacy_settings_path();
    if !target.exists() && legacy.is_file() {
        let _ = std::fs::copy(&legacy, &target);
    }
}

fn engine_file_name() -> &'static str {
    if cfg!(windows) {
        "stockfish.exe"
    } else {
        "stockfish"
    }
}

fn canonical_string(path: &Path) -> String {
    let resolved = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let text = resolved.to_string_lossy().to_string();
    // Убираем префикс расширенного пути Windows (\\?\C:\...), чтобы путь выглядел как в оригинале.
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", rest)
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text
    }
}

/// Ищет Stockfish в переменной окружения, рядом с ресурсами Tauri, рядом с .exe и в корне проекта.
pub fn default_engine_path(app: &AppHandle) -> String {
    let exe_name = engine_file_name();

    let env = std::env::var("STOCKFISH_PATH").unwrap_or_default();
    let env = env.trim().trim_matches('"');
    if !env.is_empty() && Path::new(env).is_file() {
        return canonical_string(Path::new(env));
    }

    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("engine").join(exe_name));
        candidates.push(res.join("resources").join("engine").join(exe_name));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("engine").join(exe_name));
            candidates.push(dir.join("resources").join("engine").join(exe_name));
            candidates.push(dir.join(exe_name));
        }
    }
    // Режим разработки: корень проекта рядом с src-tauri.
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest.join("..").join("engine").join(exe_name));
    candidates.push(manifest.join("..").join("..").join("engine").join(exe_name));
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("engine").join(exe_name));
    }

    for candidate in candidates {
        if candidate.is_file() {
            return canonical_string(&candidate);
        }
    }
    // Unix-системы: ищем системный stockfish в PATH и типичных каталогах пакетных менеджеров.
    #[cfg(not(target_os = "windows"))]
    {
        let mut unix_candidates: Vec<PathBuf> = vec![
            PathBuf::from("/usr/bin/stockfish"),
            PathBuf::from("/usr/games/stockfish"),
            PathBuf::from("/usr/local/bin/stockfish"),
            PathBuf::from("/opt/homebrew/bin/stockfish"),
            PathBuf::from("/opt/local/bin/stockfish"),
        ];
        if let Some(path_var) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_var) {
                unix_candidates.push(dir.join("stockfish"));
            }
        }
        for candidate in unix_candidates {
            if candidate.is_file() {
                return canonical_string(&candidate);
            }
        }
    }
    String::new()
}

fn json_get<'a>(data: &'a Value, key: &str, default: &'a Value) -> &'a Value {
    let mut node = data;
    for part in key.split('/') {
        match node.get(part) {
            Some(next) => node = next,
            None => return default,
        }
    }
    if node.is_null() {
        default
    } else {
        node
    }
}

fn json_put(data: &mut Value, key: &str, value: Value) {
    let parts: Vec<&str> = key.split('/').collect();
    if !data.is_object() {
        *data = Value::Object(Map::new());
    }
    let mut node = data;
    for (index, part) in parts.iter().enumerate() {
        if index == parts.len() - 1 {
            if let Some(obj) = node.as_object_mut() {
                obj.insert((*part).to_string(), value);
            }
            return;
        }
        let obj = node.as_object_mut().unwrap();
        let entry = obj
            .entry((*part).to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        if !entry.is_object() {
            *entry = Value::Object(Map::new());
        }
        node = entry;
    }
}

fn as_bool(value: Option<&Value>, default: bool) -> bool {
    match value {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => matches!(s.trim().to_lowercase().as_str(), "1" | "true" | "yes" | "on"),
        Some(Value::Null) | None => default,
        Some(Value::Number(n)) => n.as_f64().map(|v| v != 0.0).unwrap_or(default),
        _ => default,
    }
}

fn json_string_list(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

fn as_int(value: Option<&Value>, default: i32) -> i32 {
    match value {
        Some(Value::Number(n)) => n
            .as_i64()
            .map(|v| v as i32)
            .or_else(|| n.as_f64().map(|v| v as i32))
            .unwrap_or(default),
        Some(Value::String(s)) => s.trim().parse::<i32>().unwrap_or(default),
        Some(Value::Bool(b)) => {
            if *b {
                1
            } else {
                0
            }
        }
        _ => default,
    }
}

fn read_json_settings() -> Value {
    let path = settings_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str::<Value>(&text).unwrap_or_else(|_| Value::Object(Map::new())),
        Err(_) => Value::Object(Map::new()),
    }
}

fn write_json_settings(data: &Value) {
    let path = settings_path();
    let result = (|| -> std::io::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let tmp = path.with_file_name(format!(
            "{}.tmp",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("settings.json")
        ));
        let mut text = serde_json::to_string_pretty(data).unwrap_or_else(|_| "{}".to_string());
        text.push('\n');
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &path)?;
        Ok(())
    })();
    let _ = result;
}

/// Загружает настройки, подставляя значения по умолчанию и проверяя диапазоны.
pub fn load_settings(app: &AppHandle) -> AppSettings {
    migrate_legacy_settings();
    let data = read_json_settings();
    let null = Value::Null;

    let cpu = std::thread::available_parallelism()
        .map(|n| n.get() as i32)
        .unwrap_or(2)
        .max(1);
    let default_threads = cpu.min(2).max(1);

    let saved_path = json_get(&data, "engine/path", &null)
        .as_str()
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let auto_path = default_engine_path(app);
    let engine_path = if !saved_path.is_empty() && Path::new(&saved_path).is_file() {
        canonical_string(Path::new(&saved_path))
    } else {
        auto_path
    };

    let mut color = json_get(&data, "game/human_color", &null)
        .as_str()
        .unwrap_or("white")
        .to_string();
    if color.is_empty() {
        color = "white".to_string();
    }
    if !matches!(color.as_str(), "white" | "black" | "random") {
        color = "white".to_string();
    }

    let depth = as_int(Some(json_get(&data, "analysis/depth", &null)), DEFAULT_DEPTH)
        .clamp(MIN_DEPTH, MAX_DEPTH);
    let threads = as_int(Some(json_get(&data, "engine/threads", &null)), default_threads)
        .clamp(1, cpu);
    let hash_mb = as_int(Some(json_get(&data, "engine/hash_mb", &null)), 128).clamp(16, 2048);
    let elo = as_int(Some(json_get(&data, "game/elo", &null)), DEFAULT_ELO)
        .clamp(FALLBACK_ELO_MIN, FALLBACK_ELO_MAX);

    let mut board_theme = json_get(&data, "ui/board_theme", &null)
        .as_str()
        .unwrap_or(DEFAULT_BOARD_THEME)
        .to_string();
    if !is_valid_board_theme(&board_theme) {
        board_theme = DEFAULT_BOARD_THEME.to_string();
    }
    let piece_style = normalize_piece_style(
        json_get(&data, "ui/piece_style", &null)
            .as_str()
            .unwrap_or(DEFAULT_PIECE_STYLE),
    );

    let time_control = normalize_time_control(
        json_get(&data, "game/time_control", &null)
            .as_str()
            .unwrap_or(DEFAULT_TIME_CONTROL),
    );
    let ui_theme = normalize_ui_theme(
        json_get(&data, "ui/theme", &null)
            .as_str()
            .unwrap_or(DEFAULT_UI_THEME),
    );
    let accent = normalize_accent(
        json_get(&data, "ui/accent", &null)
            .as_str()
            .unwrap_or(DEFAULT_ACCENT),
    );

    let puzzle_rating = as_int(Some(json_get(&data, "puzzles/rating", &null)), default_puzzle_rating())
        .clamp(400, 3000);
    let puzzle_streak = as_int(Some(json_get(&data, "puzzles/streak", &null)), 0).max(0);
    let solved_puzzles = json_string_list(json_get(&data, "puzzles/solved", &null));
    let lessons_completed = json_string_list(json_get(&data, "lessons/completed", &null));

    AppSettings {
        engine_path,
        elo,
        human_color: color,
        depth,
        threads,
        hash_mb,
        sound: as_bool(Some(json_get(&data, "ui/sound", &null)), true),
        arrows: as_bool(Some(json_get(&data, "ui/arrows", &null)), true),
        board_theme,
        piece_style,
        time_control,
        ui_theme,
        accent,
        puzzle_rating,
        puzzle_streak,
        solved_puzzles,
        lessons_completed,
    }
}

fn persistable_engine_path(app: &AppHandle, engine_path: &str) -> String {
    let text = engine_path.trim();
    if text.is_empty() {
        return String::new();
    }
    let auto_path = default_engine_path(app);
    if !auto_path.is_empty() {
        let a = canonical_string(Path::new(text));
        if a.eq_ignore_ascii_case(&auto_path) {
            return String::new();
        }
    }
    text.to_string()
}

/// Сохраняет настройки в `Документы/GambitChess/settings.json` в формате оригинала.
pub fn save_settings(app: &AppHandle, settings: &AppSettings) {
    let mut data = Value::Object(Map::new());
    let values: Vec<(&str, Value)> = vec![
        (
            "engine/path",
            Value::String(persistable_engine_path(app, &settings.engine_path)),
        ),
        ("engine/threads", Value::from(settings.threads)),
        ("engine/hash_mb", Value::from(settings.hash_mb)),
        ("analysis/depth", Value::from(settings.depth)),
        ("game/elo", Value::from(settings.elo)),
        ("game/human_color", Value::String(settings.human_color.clone())),
        ("ui/sound", Value::Bool(settings.sound)),
        ("ui/arrows", Value::Bool(settings.arrows)),
        (
            "ui/board_theme",
            Value::String(if is_valid_board_theme(&settings.board_theme) {
                settings.board_theme.clone()
            } else {
                DEFAULT_BOARD_THEME.to_string()
            }),
        ),
        (
            "ui/piece_style",
            Value::String(normalize_piece_style(&settings.piece_style)),
        ),
        (
            "game/time_control",
            Value::String(normalize_time_control(&settings.time_control)),
        ),
        (
            "ui/theme",
            Value::String(normalize_ui_theme(&settings.ui_theme)),
        ),
        (
            "ui/accent",
            Value::String(normalize_accent(&settings.accent)),
        ),
        (
            "puzzles/rating",
            Value::from(settings.puzzle_rating.clamp(400, 3000)),
        ),
        ("puzzles/streak", Value::from(settings.puzzle_streak.max(0))),
        (
            "puzzles/solved",
            Value::Array(
                settings
                    .solved_puzzles
                    .iter()
                    .cloned()
                    .map(Value::String)
                    .collect(),
            ),
        ),
        (
            "lessons/completed",
            Value::Array(
                settings
                    .lessons_completed
                    .iter()
                    .cloned()
                    .map(Value::String)
                    .collect(),
            ),
        ),
    ];
    for (key, value) in values {
        json_put(&mut data, key, value);
    }
    write_json_settings(&data);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn nested_json_roundtrip() {
        let mut data = json!({});
        json_put(&mut data, "engine/path", json!(""));
        json_put(&mut data, "engine/threads", json!(4));
        json_put(&mut data, "ui/sound", json!(true));
        assert_eq!(data["engine"]["threads"], json!(4));
        assert_eq!(data["ui"]["sound"], json!(true));
        let def = json!("fallback");
        assert_eq!(json_get(&data, "game/elo", &def), &json!("fallback"));
        assert_eq!(json_get(&data, "engine/threads", &def), &json!(4));
    }

    #[test]
    fn piece_style_aliases() {
        assert_eq!(normalize_piece_style("minimal"), "flat");
        assert_eq!(normalize_piece_style("3d"), "volumetric");
        assert_eq!(normalize_piece_style("line"), "outline");
        assert_eq!(normalize_piece_style("unknown-style"), "classic");
        assert_eq!(normalize_piece_style("3d_wood"), "3d_wood");
    }

    #[test]
    fn board_theme_validation() {
        assert!(is_valid_board_theme("classic"));
        assert!(is_valid_board_theme("z4m3d"));
        assert!(!is_valid_board_theme("nope"));
        assert_eq!(BOARD_THEME_IDS.len(), 40);
        assert_eq!(PIECE_STYLE_IDS.len(), 44);
    }

    #[test]
    fn training_progress_roundtrip() {
        let mut data = json!({});
        json_put(&mut data, "puzzles/rating", json!(1230));
        json_put(&mut data, "puzzles/streak", json!(4));
        json_put(&mut data, "puzzles/solved", json!(["mate1-w-1", "fork-p-1"]));
        json_put(&mut data, "lessons/completed", json!(["castling", "en-passant"]));
        let null = json!(null);
        assert_eq!(as_int(Some(json_get(&data, "puzzles/rating", &null)), 1000), 1230);
        assert_eq!(as_int(Some(json_get(&data, "puzzles/streak", &null)), 0), 4);
        assert_eq!(
            json_string_list(json_get(&data, "puzzles/solved", &null)),
            vec!["mate1-w-1".to_string(), "fork-p-1".to_string()]
        );
        assert_eq!(
            json_string_list(json_get(&data, "lessons/completed", &null)),
            vec!["castling".to_string(), "en-passant".to_string()]
        );

        let mut value = serde_json::to_value(AppSettings::default()).unwrap();
        assert_eq!(value["puzzleRating"], json!(1000));
        value["puzzleRating"] = json!(1450);
        value["puzzleStreak"] = json!(7);
        value["solvedPuzzles"] = json!(["mate1-w-1"]);
        value["lessonsCompleted"] = json!(["pawn"]);
        let parsed: AppSettings = serde_json::from_value(value).unwrap();
        assert_eq!(parsed.puzzle_rating, 1450);
        assert_eq!(parsed.puzzle_streak, 7);
        assert_eq!(parsed.solved_puzzles, vec!["mate1-w-1".to_string()]);
        assert_eq!(parsed.lessons_completed, vec!["pawn".to_string()]);
    }

    #[test]
    fn time_control_and_appearance_validation() {
        assert_eq!(normalize_time_control("5+3"), "5+3");
        assert_eq!(normalize_time_control("15+10"), "15+10");
        assert_eq!(normalize_time_control("none"), "none");
        assert_eq!(normalize_time_control("bad"), "none");
        assert_eq!(normalize_ui_theme("amoled"), "amoled");
        assert_eq!(normalize_ui_theme("midnight"), "midnight");
        assert_eq!(normalize_ui_theme("nope"), "dark");
        assert_eq!(normalize_accent("purple"), "purple");
        assert_eq!(normalize_accent("nope"), "green");
    }
}
