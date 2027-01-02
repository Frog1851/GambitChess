//! GambitChess v2.0 — бэкенд Tauri: Stockfish в скрытом фоне, настройки, команды.
mod engine;
mod recent;
mod settings;

use engine::EngineState;
use recent::RecentGame;
use settings::AppSettings;
use std::path::Path;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
fn load_settings(app: AppHandle, state: State<'_, EngineState>) -> AppSettings {
    let mut loaded = settings::load_settings(&app);
    // При первом запуске список потоков по умолчанию ограничен числом ядер.
    let cpu = std::thread::available_parallelism()
        .map(|n| n.get() as i32)
        .unwrap_or(2)
        .max(1);
    loaded.threads = loaded.threads.clamp(1, cpu);
    *state
        .last_settings
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(loaded.clone());
    loaded
}

#[tauri::command]
fn save_settings(app: AppHandle, state: State<'_, EngineState>, settings: AppSettings) {
    settings::save_settings(&app, &settings);
    *state
        .last_settings
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = Some(settings);
}

#[tauri::command]
fn start_analysis_engine(
    app: AppHandle,
    state: State<'_, EngineState>,
    path: String,
    threads: i32,
    hash_mb: i32,
) {
    let path = resolve_engine_path(&app, &path);
    state.start_analysis(app, path, threads.clamp(1, 64), hash_mb.clamp(16, 2048));
}

#[tauri::command]
fn start_play_engine(
    app: AppHandle,
    state: State<'_, EngineState>,
    path: String,
    hash_mb: i32,
) {
    let path = resolve_engine_path(&app, &path);
    state.start_play(app, path, hash_mb.clamp(16, 2048));
}

fn resolve_engine_path(app: &AppHandle, path: &str) -> String {
    let trimmed = path.trim().trim_matches('"');
    if !trimmed.is_empty() && Path::new(trimmed).is_file() {
        return trimmed.to_string();
    }
    settings::default_engine_path(app)
}

#[tauri::command]
fn analyze_live(
    state: State<'_, EngineState>,
    fens: Vec<String>,
    depth: i32,
    time_limit: f64,
    tag: Option<String>,
) {
    state.analyze_live(
        fens,
        depth.clamp(1, 40),
        time_limit.max(0.0),
        tag.as_deref().unwrap_or("live"),
    );
}

#[tauri::command]
fn start_batch(
    state: State<'_, EngineState>,
    fens: Vec<String>,
    depth: i32,
    time_limit: f64,
    tag: Option<String>,
) -> u64 {
    state.start_batch(
        fens,
        depth.clamp(1, 40),
        time_limit.max(0.0),
        tag.as_deref().unwrap_or("batch"),
    )
}

#[tauri::command]
fn cancel_analysis(state: State<'_, EngineState>) {
    state.cancel_analysis();
}

#[tauri::command]
fn request_play_move(
    state: State<'_, EngineState>,
    request_id: u64,
    fen: String,
    elo: i32,
    time_limit: f64,
    max_delay: Option<f64>,
) {
    state.request_play(
        request_id,
        fen,
        elo,
        time_limit.max(0.01),
        max_delay.map(|d| d.clamp(0.05, 1.5)),
    );
}

#[tauri::command]
fn shutdown_engines(state: State<'_, EngineState>) {
    state.shutdown_all();
}

#[tauri::command]
fn file_exists(path: String) -> bool {
    let trimmed = path.trim().trim_matches('"');
    !trimmed.is_empty() && Path::new(trimmed).is_file()
}

#[tauri::command]
fn read_pgn_file(path: String) -> Result<String, String> {
    recent::read_pgn_file(&path)
}

#[tauri::command]
fn load_recent_games() -> Vec<RecentGame> {
    recent::load_recent_games()
}

#[tauri::command]
fn save_recent_games(games: Vec<RecentGame>) {
    recent::save_recent_games(games);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(EngineState::default())
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            start_analysis_engine,
            start_play_engine,
            analyze_live,
            start_batch,
            cancel_analysis,
            request_play_move,
            shutdown_engines,
            file_exists,
            read_pgn_file,
            load_recent_games,
            save_recent_games
        ])
        .build(tauri::generate_context!())
        .expect("ошибка при сборке приложения Tauri")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                let state = app_handle.state::<EngineState>();
                state.shutdown_all();
                // Как closeEvent оригинала: сохраняем актуальные настройки при выходе.
                let last = state
                    .last_settings
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .clone();
                if let Some(settings) = last {
                    settings::save_settings(app_handle, &settings);
                }
            }
        });
}
