//! Локальная история сыгранных партий и чтение PGN-файлов с диска.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const MAX_RECENT_GAMES: usize = 20;
const MAX_PGN_FILE_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct RecentGame {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub played_at: String,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub result: String,
    #[serde(default)]
    pub result_title: String,
    #[serde(default)]
    pub white: String,
    #[serde(default)]
    pub black: String,
    #[serde(default)]
    pub pgn: String,
}

pub fn recent_games_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("."));
    home.join("Documents")
        .join("GambitChess")
        .join("recent_games.json")
}

pub fn load_recent_games() -> Vec<RecentGame> {
    let path = recent_games_path();
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(_) => return Vec::new(),
    };
    let mut games: Vec<RecentGame> = serde_json::from_str(&text).unwrap_or_default();
    games.retain(|game| !game.pgn.trim().is_empty());
    games.truncate(MAX_RECENT_GAMES);
    games
}

pub fn save_recent_games(games: Vec<RecentGame>) {
    let path = recent_games_path();
    let result = (|| -> std::io::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let games: Vec<RecentGame> = games
            .into_iter()
            .filter(|game| !game.pgn.trim().is_empty())
            .take(MAX_RECENT_GAMES)
            .collect();
        let tmp = path.with_file_name("recent_games.json.tmp");
        let mut text = serde_json::to_string_pretty(&games).unwrap_or_else(|_| "[]".to_string());
        text.push('\n');
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &path)?;
        Ok(())
    })();
    let _ = result;
}

pub fn read_pgn_file(path: &str) -> Result<String, String> {
    let trimmed = path.trim().trim_matches('"');
    if trimmed.is_empty() {
        return Err("Файл не выбран.".to_string());
    }
    let file_path = Path::new(trimmed);
    let ext = file_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !matches!(ext.as_str(), "pgn" | "txt") {
        return Err("Выберите файл с расширением .pgn или .txt.".to_string());
    }
    let meta = std::fs::metadata(file_path)
        .map_err(|err| format!("Не удалось открыть файл: {err}"))?;
    if !meta.is_file() {
        return Err("Выбранный путь не является файлом.".to_string());
    }
    if meta.len() > MAX_PGN_FILE_BYTES {
        return Err("Файл слишком большой (максимум 8 МБ).".to_string());
    }
    let bytes = std::fs::read(file_path)
        .map_err(|err| format!("Не удалось прочитать файл: {err}"))?;
    let text = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(err) => String::from_utf8_lossy(err.as_bytes()).into_owned(),
    };
    let text = text.trim_start_matches('\u{feff}').to_string();
    if text.trim().is_empty() {
        return Err("Файл пуст — выберите другой PGN.".to_string());
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_pgn_and_strips_bom() {
        let path = std::env::temp_dir().join("gambitchess_read_pgn_test.pgn");
        std::fs::write(&path, "\u{feff}[Result \"1-0\"]\n\n1. e4 e5 1-0\n").unwrap();
        let text = read_pgn_file(path.to_str().unwrap()).unwrap();
        assert!(text.starts_with("[Result \"1-0\"]"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rejects_wrong_extension_and_empty_path() {
        assert!(read_pgn_file("").is_err());
        assert!(read_pgn_file("C:/tmp/not-a-pgn.exe").is_err());
    }

    #[test]
    fn recent_game_json_is_camel_case() {
        let game = RecentGame {
            id: "1".to_string(),
            played_at: "2026-01-01T00:00:00Z".to_string(),
            mode: "stockfish".to_string(),
            result: "1-0".to_string(),
            result_title: "Победа".to_string(),
            white: "Вы".to_string(),
            black: "Stockfish".to_string(),
            pgn: "1. e4 1-0".to_string(),
        };
        let value = serde_json::to_value(&game).unwrap();
        assert_eq!(value["playedAt"], "2026-01-01T00:00:00Z");
        assert_eq!(value["resultTitle"], "Победа");
        let parsed: RecentGame = serde_json::from_value(value).unwrap();
        assert_eq!(parsed.mode, "stockfish");
    }
}
