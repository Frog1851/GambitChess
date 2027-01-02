//! Фоновые потоки для работы со Stockfish через UCI.
//!
//! * `AnalysisHandle` — один процесс Stockfish для анализа позиций, оценки ходов и
//!   разбора партий. Умеет прерывать текущий поиск и обрабатывать срочные запросы
//!   (навигация по партии) впереди пакетного анализа.
//! * `PlayHandle` — отдельный процесс Stockfish для игры против человека.
//!   Для ELO 1320–3190 уровень задаётся через UCI_LimitStrength / UCI_Elo, а ниже
//!   1320 сила ослабляется программно: малая глубина (1–3), минимальное время и
//!   случайный ход из лучших линий MultiPV (3–5).
//!
//! Дочерний процесс запускается с флагом CREATE_NO_WINDOW — без консольных окон.
use rand::Rng;
use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub const MULTIPV: usize = 2;
pub const PV_MAX_PLIES: usize = 12;
pub const MATE_CP: i32 = 10_000;
/// Человеческая пауза перед ходом Stockfish в игре (секунды).
pub const BOT_DELAY_MIN: f64 = 0.6;
pub const BOT_DELAY_MAX: f64 = 1.5;

pub const FALLBACK_ELO_MIN: i32 = 100;
pub const FALLBACK_ELO_MAX: i32 = 3190;
/// Нижняя граница штатного UCI_Elo Stockfish; ниже неё сила ослабляется программно.
pub const STOCKFISH_ELO_MIN: i32 = 1320;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

// ---------------------------------------------------------------------------
// Параметры «новичкового» поиска
// ---------------------------------------------------------------------------
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WeakParams {
    pub depth: i32,
    pub multipv: i32,
    pub movetime: f64,
}

/// Параметры «новичкового» поиска для ELO ниже штатного минимума Stockfish.
/// Чем ниже ELO, тем меньше глубина и больше случайности при выборе хода.
pub fn weak_play_params(elo: i32) -> WeakParams {
    let elo = elo.clamp(FALLBACK_ELO_MIN, STOCKFISH_ELO_MIN - 1);
    let span = (STOCKFISH_ELO_MIN - FALLBACK_ELO_MIN).max(1) as f64;
    let t = (elo - FALLBACK_ELO_MIN) as f64 / span;
    let (depth, multipv) = if t < 0.4 {
        (1, 5)
    } else if t < 0.75 {
        (2, 4)
    } else {
        (3, 3)
    };
    let movetime = (0.02 + 0.06 * t).clamp(0.02, 0.08);
    WeakParams {
        depth,
        multipv,
        movetime,
    }
}

// ---------------------------------------------------------------------------
// Процесс Stockfish
// ---------------------------------------------------------------------------
#[derive(Serialize, Clone, Debug)]
pub struct EngineInfo {
    pub name: String,
    pub author: String,
    pub elo_min: i32,
    pub elo_max: i32,
}

struct EngineProc {
    child: Child,
    stdin: Arc<Mutex<ChildStdin>>,
    stdout: BufReader<ChildStdout>,
    info: EngineInfo,
}

impl EngineProc {
    fn launch(path: &str, threads: i32, hash_mb: i32) -> Result<EngineProc, String> {
        let mut cmd = Command::new(path);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = cmd.spawn().map_err(|e| {
            format!(
                "Не удалось запустить Stockfish по пути «{}»: {}",
                path, e
            )
        })?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Не удалось открыть stdin Stockfish".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Не удалось открыть stdout Stockfish".to_string())?;
        let mut engine = EngineProc {
            child,
            stdin: Arc::new(Mutex::new(stdin)),
            stdout: BufReader::new(stdout),
            info: EngineInfo {
                name: "Stockfish".to_string(),
                author: String::new(),
                elo_min: STOCKFISH_ELO_MIN,
                elo_max: FALLBACK_ELO_MAX,
            },
        };

        engine.send("uci")?;
        let lines = engine.read_until("uciok")?;
        for line in &lines {
            if let Some(rest) = line.strip_prefix("id name ") {
                engine.info.name = rest.trim().to_string();
            } else if let Some(rest) = line.strip_prefix("id author ") {
                engine.info.author = rest.trim().to_string();
            } else if line.starts_with("option name UCI_Elo ") {
                let tokens: Vec<&str> = line.split_whitespace().collect();
                for pair in tokens.windows(2) {
                    if pair[0] == "min" {
                        if let Ok(v) = pair[1].parse::<i32>() {
                            engine.info.elo_min = v;
                        }
                    } else if pair[0] == "max" {
                        if let Ok(v) = pair[1].parse::<i32>() {
                            engine.info.elo_max = v;
                        }
                    }
                }
            }
        }
        if engine.info.name.is_empty() {
            engine.info.name = "Stockfish".to_string();
        }
        engine.set_option("Threads", &threads.to_string());
        engine.set_option("Hash", &hash_mb.to_string());
        engine.sync()?;
        Ok(engine)
    }

    fn send(&self, line: &str) -> Result<(), String> {
        Self::send_shared(&self.stdin, line)
    }

    fn send_shared(stdin: &Arc<Mutex<ChildStdin>>, line: &str) -> Result<(), String> {
        let mut handle = stdin.lock().unwrap_or_else(|e| e.into_inner());
        writeln!(handle, "{}", line).map_err(|e| format!("Не удалось отправить команду Stockfish: {}", e))?;
        handle
            .flush()
            .map_err(|e| format!("Не удалось отправить команду Stockfish: {}", e))
    }

    fn read_line(&mut self) -> Result<String, String> {
        let mut buf = String::new();
        let n = self
            .stdout
            .read_line(&mut buf)
            .map_err(|e| format!("Ошибка чтения ответа Stockfish: {}", e))?;
        if n == 0 {
            return Err("Движок неожиданно завершил работу".to_string());
        }
        Ok(buf.trim_end_matches(['\r', '\n']).to_string())
    }

    fn read_until(&mut self, token: &str) -> Result<Vec<String>, String> {
        let mut lines = Vec::new();
        loop {
            let line = self.read_line()?;
            let done = line.trim() == token;
            lines.push(line);
            if done {
                return Ok(lines);
            }
        }
    }

    fn set_option(&self, name: &str, value: &str) {
        let _ = self.send(&format!("setoption name {} value {}", name, value));
    }

    fn sync(&mut self) -> Result<(), String> {
        self.send("isready")?;
        self.read_until("readyok").map(|_| ())
    }

    fn close(mut self) {
        let _ = self.send("quit");
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

// ---------------------------------------------------------------------------
// Разбор строк info / go
// ---------------------------------------------------------------------------
#[derive(Debug, Clone, Default)]
struct RawInfo {
    mpv: usize,
    cp: Option<i32>,
    mate: Option<i32>,
    pv: Vec<String>,
    depth: i32,
    seldepth: i32,
    nodes: u64,
    nps: u64,
    time_ms: u64,
}

fn parse_info(line: &str) -> Option<RawInfo> {
    let tokens: Vec<&str> = line.split_whitespace().collect();
    if tokens.first().copied() != Some("info") {
        return None;
    }
    let mut info = RawInfo {
        mpv: 1,
        ..Default::default()
    };
    let mut i = 1usize;
    while i < tokens.len() {
        match tokens[i] {
            "depth" => {
                if let Some(v) = tokens.get(i + 1).and_then(|s| s.parse().ok()) {
                    info.depth = v;
                }
                i += 2;
            }
            "seldepth" => {
                if let Some(v) = tokens.get(i + 1).and_then(|s| s.parse().ok()) {
                    info.seldepth = v;
                }
                i += 2;
            }
            "multipv" => {
                if let Some(v) = tokens.get(i + 1).and_then(|s| s.parse().ok()) {
                    if v > 0 {
                        info.mpv = v;
                    }
                }
                i += 2;
            }
            "nodes" => {
                if let Some(v) = tokens.get(i + 1).and_then(|s| s.parse().ok()) {
                    info.nodes = v;
                }
                i += 2;
            }
            "nps" => {
                if let Some(v) = tokens.get(i + 1).and_then(|s| s.parse().ok()) {
                    info.nps = v;
                }
                i += 2;
            }
            "time" => {
                if let Some(v) = tokens.get(i + 1).and_then(|s| s.parse().ok()) {
                    info.time_ms = v;
                }
                i += 2;
            }
            "score" => {
                let kind = tokens.get(i + 1).copied();
                let value = tokens.get(i + 2).and_then(|s| s.parse::<i32>().ok());
                if let Some(value) = value {
                    match kind {
                        Some("cp") => info.cp = Some(value),
                        Some("mate") => info.mate = Some(value),
                        _ => {}
                    }
                }
                i += 3;
            }
            "pv" => {
                for token in &tokens[i + 1..] {
                    info.pv.push((*token).to_string());
                }
                break;
            }
            "string" => break,
            _ => i += 1,
        }
    }
    if info.pv.is_empty() || (info.cp.is_none() && info.mate.is_none()) {
        return None;
    }
    Some(info)
}

fn parse_bestmove(line: &str) -> Option<String> {
    if !line.starts_with("bestmove") {
        return None;
    }
    line.split_whitespace()
        .nth(1)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "(none)" && s != "0000")
}

fn plausible_fen(fen: &str) -> bool {
    let parts: Vec<&str> = fen.split_whitespace().collect();
    if parts.len() < 4 {
        return false;
    }
    let ranks: Vec<&str> = parts[0].split('/').collect();
    if ranks.len() != 8 {
        return false;
    }
    for rank in ranks {
        let mut count = 0;
        for ch in rank.chars() {
            if let Some(d) = ch.to_digit(10) {
                if d == 0 || d > 8 {
                    return false;
                }
                count += d as i32;
            } else if "pnbrqkPNBRQK".contains(ch) {
                count += 1;
            } else {
                return false;
            }
        }
        if count != 8 {
            return false;
        }
    }
    true
}

// ---------------------------------------------------------------------------
// Анализ
// ---------------------------------------------------------------------------
#[derive(Clone, Debug)]
struct AnalysisTask {
    fen: String,
    depth: i32,
    time_limit: f64,
    tag: String,
    kind: String,
    batch_id: u64,
}

#[derive(Default)]
struct AnalysisShared {
    priority: VecDeque<AnalysisTask>,
    batch: VecDeque<AnalysisTask>,
    batch_id: u64,
    batch_total: usize,
    batch_done: usize,
    cancel_current: bool,
    stop: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct AnalysisLine {
    pub mpv: usize,
    pub cp: i32,
    pub mate: Option<i32>,
    pub pv_uci: Vec<String>,
    pub pv_san: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct AnalysisResult {
    pub fen: String,
    pub failed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub terminal: bool,
    pub lines: Vec<AnalysisLine>,
    pub best_move: Option<String>,
    pub score_cp: i32,
    pub mate: Option<i32>,
    pub depth: i32,
    pub seldepth: i32,
    pub nodes: u64,
    pub nps: u64,
    pub time: f64,
    pub tag: String,
    pub kind: String,
    pub batch_id: u64,
}

#[derive(Serialize, Clone, Debug)]
struct AnalysisFailedPayload {
    fen: String,
    message: String,
}

#[derive(Serialize, Clone, Debug)]
struct BatchProgressPayload {
    batch_id: u64,
    done: usize,
    total: usize,
}

enum SearchOutcome {
    Cancelled,
    Finished(AnalysisResult),
    EngineDead(String),
}

pub struct AnalysisHandle {
    shared: Arc<(Mutex<AnalysisShared>, Condvar)>,
    stdin: Arc<Mutex<Option<Arc<Mutex<ChildStdin>>>>>,
}

impl AnalysisHandle {
    fn write_to_engine(&self, line: &str) {
        let stdin = self
            .stdin
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if let Some(stdin) = stdin {
            let _ = EngineProc::send_shared(&stdin, line);
        }
    }

    /// Срочный анализ (текущая позиция / необходимые для классификации FEN).
    pub fn request_live(&self, fens: Vec<String>, depth: i32, time_limit: f64, tag: &str) {
        if fens.is_empty() {
            return;
        }
        let (lock, cv) = &*self.shared;
        let mut shared = lock.lock().unwrap_or_else(|e| e.into_inner());
        shared.priority.clear();
        for fen in fens {
            shared.priority.push_back(AnalysisTask {
                fen,
                depth,
                time_limit,
                tag: tag.to_string(),
                kind: "live".to_string(),
                batch_id: 0,
            });
        }
        shared.cancel_current = true;
        // Пишем stop, пока держим shared: воркер не успеет взять новую задачу
        // до того, как прерывание старого поиска отправлено движку.
        self.write_to_engine("stop");
        cv.notify_all();
    }

    /// Запускает последовательный анализ списка позиций. Возвращает batch_id.
    pub fn start_batch(&self, fens: Vec<String>, depth: i32, time_limit: f64, tag: &str) -> u64 {
        let (lock, cv) = &*self.shared;
        let mut shared = lock.lock().unwrap_or_else(|e| e.into_inner());
        shared.batch_id = shared.batch_id.wrapping_add(1).max(1);
        let bid = shared.batch_id;
        shared.batch = fens
            .into_iter()
            .map(|fen| AnalysisTask {
                fen,
                depth,
                time_limit,
                tag: tag.to_string(),
                kind: "batch".to_string(),
                batch_id: bid,
            })
            .collect();
        shared.batch_total = shared.batch.len();
        shared.batch_done = 0;
        shared.priority.clear();
        shared.cancel_current = true;
        self.write_to_engine("stop");
        cv.notify_all();
        bid
    }

    pub fn cancel_all(&self) {
        let (lock, cv) = &*self.shared;
        let mut shared = lock.lock().unwrap_or_else(|e| e.into_inner());
        shared.batch_id = shared.batch_id.wrapping_add(1).max(1);
        shared.priority.clear();
        shared.batch.clear();
        shared.batch_total = 0;
        shared.batch_done = 0;
        shared.cancel_current = true;
        self.write_to_engine("stop");
        cv.notify_all();
    }

    pub fn shutdown(&self) {
        let (lock, cv) = &*self.shared;
        let mut shared = lock.lock().unwrap_or_else(|e| e.into_inner());
        shared.stop = true;
        shared.batch_id = shared.batch_id.wrapping_add(1).max(1);
        shared.priority.clear();
        shared.batch.clear();
        shared.cancel_current = true;
        self.write_to_engine("stop");
        self.write_to_engine("quit");
        cv.notify_all();
    }
}

fn failure_result(task: &AnalysisTask, message: &str) -> AnalysisResult {
    AnalysisResult {
        fen: task.fen.clone(),
        failed: true,
        error: Some(message.to_string()),
        terminal: false,
        lines: Vec::new(),
        best_move: None,
        score_cp: 0,
        mate: None,
        depth: 0,
        seldepth: 0,
        nodes: 0,
        nps: 0,
        time: 0.0,
        tag: task.tag.clone(),
        kind: task.kind.clone(),
        batch_id: task.batch_id,
    }
}

fn analyze_task(
    engine: &mut EngineProc,
    task: &AnalysisTask,
    shared: &Arc<(Mutex<AnalysisShared>, Condvar)>,
) -> SearchOutcome {
    if !plausible_fen(&task.fen) {
        return SearchOutcome::Finished(failure_result(task, "Некорректная позиция"));
    }

    if let Err(err) = engine.send(&format!("position fen {}", task.fen)) {
        return SearchOutcome::EngineDead(err);
    }
    let time_ms = (task.time_limit.max(0.0) * 1000.0).round() as u64;
    let go = if time_ms > 0 {
        format!("go depth {} movetime {}", task.depth.max(1), time_ms)
    } else {
        format!("go depth {}", task.depth.max(1))
    };
    if let Err(err) = engine.send(&go) {
        return SearchOutcome::EngineDead(err);
    }

    let mut lines_by_mpv: BTreeMap<usize, RawInfo> = BTreeMap::new();
    loop {
        let line = match engine.read_line() {
            Ok(line) => line,
            Err(err) => return SearchOutcome::EngineDead(err),
        };
        if line.starts_with("info ") {
            if let Some(info) = parse_info(&line) {
                lines_by_mpv.insert(info.mpv, info);
            }
        } else if line.starts_with("bestmove") {
            break;
        }
    }

    let cancelled = {
        let (lock, _) = &**shared;
        let shared = lock.lock().unwrap_or_else(|e| e.into_inner());
        shared.cancel_current || shared.stop
    };
    if cancelled {
        return SearchOutcome::Cancelled;
    }

    if lines_by_mpv.is_empty() {
        return SearchOutcome::Finished(failure_result(task, "Движок не вернул оценку позиции."));
    }

    let side_white = task
        .fen
        .split_whitespace()
        .nth(1)
        .map(|s| s == "w")
        .unwrap_or(true);

    let mut lines: Vec<AnalysisLine> = Vec::new();
    for (mpv, info) in lines_by_mpv.iter().take(MULTIPV) {
        let (cp, mate) = if let Some(m) = info.mate {
            let white_mate = if side_white { m } else { -m };
            (
                if white_mate > 0 { MATE_CP } else { -MATE_CP },
                Some(white_mate),
            )
        } else {
            let raw = info.cp.unwrap_or(0);
            let white_cp = if side_white { raw } else { -raw };
            (white_cp.clamp(-MATE_CP, MATE_CP), None)
        };
        lines.push(AnalysisLine {
            mpv: *mpv,
            cp,
            mate,
            pv_uci: info.pv.iter().take(PV_MAX_PLIES).cloned().collect(),
            pv_san: Vec::new(),
        });
    }

    let depth = lines_by_mpv.values().map(|i| i.depth).max().unwrap_or(0);
    let seldepth = lines_by_mpv.values().map(|i| i.seldepth).max().unwrap_or(0);
    let nodes = lines_by_mpv.values().map(|i| i.nodes).max().unwrap_or(0);
    let nps = lines_by_mpv.values().map(|i| i.nps).max().unwrap_or(0);
    let time_ms = lines_by_mpv.values().map(|i| i.time_ms).max().unwrap_or(0);

    let top = &lines[0];
    let best_move = top.pv_uci.first().cloned();

    SearchOutcome::Finished(AnalysisResult {
        fen: task.fen.clone(),
        failed: false,
        error: None,
        terminal: false,
        score_cp: top.cp,
        mate: top.mate,
        best_move,
        lines,
        depth,
        seldepth,
        nodes,
        nps,
        time: time_ms as f64 / 1000.0,
        tag: task.tag.clone(),
        kind: task.kind.clone(),
        batch_id: task.batch_id,
    })
}

fn analysis_worker_main(
    app: AppHandle,
    path: String,
    threads: i32,
    hash_mb: i32,
    shared: Arc<(Mutex<AnalysisShared>, Condvar)>,
    stdin_slot: Arc<Mutex<Option<Arc<Mutex<ChildStdin>>>>>,
) {
    let mut engine = match EngineProc::launch(&path, threads, hash_mb) {
        Ok(engine) => engine,
        Err(message) => {
            let _ = app.emit("analysis-engine-failed", message);
            return;
        }
    };
    engine.set_option("MultiPV", &MULTIPV.to_string());
    if let Err(message) = engine.sync() {
        let _ = app.emit("analysis-engine-failed", message);
        engine.close();
        return;
    }
    *stdin_slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(engine.stdin.clone());
    let _ = app.emit("analysis-engine-ready", engine.info.clone());

    loop {
        let (task, from_batch) = {
            let (lock, cv) = &*shared;
            let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
            while !state.stop && state.priority.is_empty() && state.batch.is_empty() {
                let (guard, _) = cv
                    .wait_timeout(state, Duration::from_millis(250))
                    .unwrap_or_else(|e| e.into_inner());
                state = guard;
            }
            if state.stop {
                break;
            }
            if let Some(task) = state.priority.pop_front() {
                state.cancel_current = false;
                (task, false)
            } else if let Some(task) = state.batch.pop_front() {
                state.cancel_current = false;
                (task, true)
            } else {
                continue;
            }
        };

        match analyze_task(&mut engine, &task, &shared) {
            SearchOutcome::EngineDead(message) => {
                let _ = app.emit("analysis-engine-failed", message);
                break;
            }
            SearchOutcome::Cancelled => {
                if from_batch {
                    let (lock, _) = &*shared;
                    let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
                    if !state.stop && task.batch_id == state.batch_id {
                        state.batch.push_front(task);
                    }
                }
                continue;
            }
            SearchOutcome::Finished(result) => {
                if result.failed {
                    let _ = app.emit(
                        "analysis-failed",
                        AnalysisFailedPayload {
                            fen: result.fen.clone(),
                            message: result
                                .error
                                .clone()
                                .unwrap_or_else(|| "Ошибка анализа позиции".to_string()),
                        },
                    );
                }
                let _ = app.emit("analysis-ready", result);
            }
        }

        if from_batch {
            let mut progress: Option<(u64, usize, usize, bool)> = None;
            {
                let (lock, _) = &*shared;
                let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
                if task.batch_id == state.batch_id {
                    state.batch_done += 1;
                    let finished = state.batch_done >= state.batch_total;
                    progress = Some((state.batch_id, state.batch_done, state.batch_total, finished));
                }
            }
            if let Some((batch_id, done, total, finished)) = progress {
                let _ = app.emit(
                    "batch-progress",
                    BatchProgressPayload {
                        batch_id,
                        done,
                        total,
                    },
                );
                if finished {
                    let _ = app.emit("batch-finished", batch_id);
                    let (lock, _) = &*shared;
                    let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
                    if state.batch_id == batch_id {
                        state.batch.clear();
                    }
                }
            }
        }
    }

    *stdin_slot.lock().unwrap_or_else(|e| e.into_inner()) = None;
    engine.close();
}

fn spawn_analysis_worker(
    app: AppHandle,
    path: String,
    threads: i32,
    hash_mb: i32,
) -> AnalysisHandle {
    let shared = Arc::new((Mutex::new(AnalysisShared::default()), Condvar::new()));
    let stdin_slot: Arc<Mutex<Option<Arc<Mutex<ChildStdin>>>>> = Arc::new(Mutex::new(None));
    {
        let shared = shared.clone();
        let stdin_slot = stdin_slot.clone();
        thread::spawn(move || {
            analysis_worker_main(app, path, threads, hash_mb, shared, stdin_slot);
        });
    }
    AnalysisHandle {
        shared,
        stdin: stdin_slot,
    }
}

// ---------------------------------------------------------------------------
// Игра против Stockfish
// ---------------------------------------------------------------------------
#[derive(Clone)]
struct PlayTask {
    request_id: u64,
    fen: String,
    elo: i32,
    time_limit: f64,
    /// Верхняя граница паузы «раздумья» для пули/блица (None — обычная 0.6–1.5 с).
    max_delay: Option<f64>,
}

#[derive(Default)]
struct PlayShared {
    pending: Option<PlayTask>,
    stop: bool,
}

pub struct PlayHandle {
    shared: Arc<(Mutex<PlayShared>, Condvar)>,
    stdin: Arc<Mutex<Option<Arc<Mutex<ChildStdin>>>>>,
}

impl PlayHandle {
    pub fn request_play(
        &self,
        request_id: u64,
        fen: String,
        elo: i32,
        time_limit: f64,
        max_delay: Option<f64>,
    ) {
        let (lock, cv) = &*self.shared;
        let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
        state.pending = Some(PlayTask {
            request_id,
            fen,
            elo,
            time_limit,
            max_delay,
        });
        cv.notify_all();
    }

    pub fn shutdown(&self) {
        let (lock, cv) = &*self.shared;
        let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
        state.stop = true;
        state.pending = None;
        let stdin = self
            .stdin
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if let Some(stdin) = stdin {
            let _ = EngineProc::send_shared(&stdin, "stop");
            let _ = EngineProc::send_shared(&stdin, "quit");
        }
        cv.notify_all();
    }
}

#[derive(Serialize, Clone, Debug)]
struct PlayMoveReadyPayload {
    request_id: u64,
    uci: String,
}

struct SearchErr {
    message: String,
    fatal: bool,
}

impl SearchErr {
    fn from_io(message: String) -> Self {
        if message == "Движок неожиданно завершил работу" {
            SearchErr {
                message,
                fatal: true,
            }
        } else {
            SearchErr {
                message: format!("Stockfish не смог выбрать ход: {}", message),
                fatal: false,
            }
        }
    }

    fn play(message: String) -> Self {
        SearchErr {
            message,
            fatal: false,
        }
    }
}

fn start_go(engine: &mut EngineProc, fen: &str, go: &str) -> Result<(), SearchErr> {
    engine
        .send(&format!("position fen {}", fen))
        .map_err(SearchErr::from_io)?;
    engine.send(go).map_err(SearchErr::from_io)
}

fn search_strong(engine: &mut EngineProc, fen: &str, movetime: f64) -> Result<String, SearchErr> {
    let ms = ((movetime * 1000.0).round() as u64).max(1);
    start_go(engine, fen, &format!("go movetime {}", ms))?;
    loop {
        let line = engine.read_line().map_err(SearchErr::from_io)?;
        if line.starts_with("bestmove") {
            return match parse_bestmove(&line) {
                Some(uci) => Ok(uci),
                None => Err(SearchErr::play(
                    "Движок не нашёл допустимого хода в этой позиции.".to_string(),
                )),
            };
        }
    }
}

fn search_weak(
    engine: &mut EngineProc,
    fen: &str,
    params: WeakParams,
    movetime: f64,
) -> Result<String, SearchErr> {
    let ms = ((movetime * 1000.0).round() as u64).max(1);
    start_go(
        engine,
        fen,
        &format!("go depth {} movetime {}", params.depth.max(1), ms),
    )?;
    let mut lines_by_mpv: BTreeMap<usize, RawInfo> = BTreeMap::new();
    let best: Option<String> = loop {
        let line = engine.read_line().map_err(SearchErr::from_io)?;
        if line.starts_with("info ") {
            if let Some(info) = parse_info(&line) {
                lines_by_mpv.insert(info.mpv, info);
            }
        } else if line.starts_with("bestmove") {
            break parse_bestmove(&line);
        }
    };
    let mut candidates: Vec<String> = Vec::new();
    for info in lines_by_mpv.values() {
        if let Some(first) = info.pv.first() {
            if !candidates.contains(first) {
                candidates.push(first.clone());
            }
        }
    }
    if candidates.is_empty() {
        if let Some(best) = best {
            candidates.push(best);
        }
    }
    if candidates.is_empty() {
        return Err(SearchErr::play(
            "Движок не нашёл допустимого хода в этой позиции.".to_string(),
        ));
    }
    let index = rand::thread_rng().gen_range(0..candidates.len());
    Ok(candidates[index].clone())
}

fn play_worker_main(
    app: AppHandle,
    path: String,
    hash_mb: i32,
    shared: Arc<(Mutex<PlayShared>, Condvar)>,
    stdin_slot: Arc<Mutex<Option<Arc<Mutex<ChildStdin>>>>>,
) {
    let mut engine = match EngineProc::launch(&path, 1, hash_mb) {
        Ok(engine) => engine,
        Err(message) => {
            let _ = app.emit("play-engine-failed", message);
            return;
        }
    };
    *stdin_slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(engine.stdin.clone());
    let _ = app.emit("play-engine-ready", engine.info.clone());

    let mut last_elo: Option<i32> = None;
    loop {
        let task = {
            let (lock, cv) = &*shared;
            let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
            while !state.stop && state.pending.is_none() {
                let (guard, _) = cv
                    .wait_timeout(state, Duration::from_millis(250))
                    .unwrap_or_else(|e| e.into_inner());
                state = guard;
            }
            if state.stop {
                break;
            }
            state.pending.take()
        };
        let Some(task) = task else { continue };

        let _ = app.emit("play-thinking", task.request_id);
        // Пауза имитирует раздумья человека; считаем её от начала хода,
        // чтобы вместе с расчётом движка ход занимал 0.6–1.5 с.
        // В пуле и блице пауза пропорционально сокращается вместе с остатком времени.
        let mut delay = rand::thread_rng().gen_range(BOT_DELAY_MIN..BOT_DELAY_MAX);
        if let Some(cap) = task.max_delay {
            let scale = (cap / BOT_DELAY_MAX).clamp(0.04, 1.0);
            delay *= scale;
        }
        let deadline = Instant::now() + Duration::from_secs_f64(delay);

        let elo = task.elo.clamp(FALLBACK_ELO_MIN, FALLBACK_ELO_MAX);
        if last_elo != Some(elo) {
            if elo < STOCKFISH_ELO_MIN {
                // Программное ослабление: штатный ограничитель силы выключаем,
                // а глубину/время/случайность контролируем сами.
                let params = weak_play_params(elo);
                engine.set_option("UCI_LimitStrength", "false");
                engine.set_option("MultiPV", &params.multipv.to_string());
            } else {
                engine.set_option("UCI_LimitStrength", "true");
                engine.set_option("UCI_Elo", &elo.to_string());
                engine.set_option("MultiPV", "1");
            }
            if let Err(message) = engine.sync() {
                let _ = app.emit("play-engine-failed", message);
                break;
            }
            last_elo = Some(elo);
        }

        let outcome = if elo < STOCKFISH_ELO_MIN {
            let params = weak_play_params(elo);
            let movetime = task.time_limit.min(params.movetime).max(0.01);
            search_weak(&mut engine, &task.fen, params, movetime)
        } else {
            search_strong(&mut engine, &task.fen, task.time_limit.max(0.05))
        };

        let uci = match outcome {
            Ok(uci) => uci,
            Err(err) => {
                let _ = app.emit("play-engine-failed", err.message);
                if err.fatal {
                    break;
                }
                last_elo = None;
                continue;
            }
        };

        // Ждём паузу перед ходом; если пришёл новый запрос или поток закрывается —
        // старый ход не нужен.
        let keep = {
            let (lock, cv) = &*shared;
            let mut state = lock.lock().unwrap_or_else(|e| e.into_inner());
            loop {
                if state.stop || state.pending.is_some() {
                    break false;
                }
                let now = Instant::now();
                if now >= deadline {
                    break true;
                }
                let (guard, _) = cv
                    .wait_timeout(state, deadline - now)
                    .unwrap_or_else(|e| e.into_inner());
                state = guard;
            }
        };
        if !keep {
            continue;
        }
        let _ = app.emit(
            "play-move-ready",
            PlayMoveReadyPayload {
                request_id: task.request_id,
                uci,
            },
        );
    }

    *stdin_slot.lock().unwrap_or_else(|e| e.into_inner()) = None;
    engine.close();
}

fn spawn_play_worker(app: AppHandle, path: String, hash_mb: i32) -> PlayHandle {
    let shared = Arc::new((Mutex::new(PlayShared::default()), Condvar::new()));
    let stdin_slot: Arc<Mutex<Option<Arc<Mutex<ChildStdin>>>>> = Arc::new(Mutex::new(None));
    {
        let shared = shared.clone();
        let stdin_slot = stdin_slot.clone();
        thread::spawn(move || {
            play_worker_main(app, path, hash_mb, shared, stdin_slot);
        });
    }
    PlayHandle {
        shared,
        stdin: stdin_slot,
    }
}

// ---------------------------------------------------------------------------
// Состояние движков, управляемое командами Tauri
// ---------------------------------------------------------------------------
#[derive(Default)]
pub struct EngineState {
    analysis: Mutex<Option<AnalysisHandle>>,
    play: Mutex<Option<PlayHandle>>,
    /// Последние настройки из фронтенда: сохраняются при выходе, как closeEvent в оригинале.
    pub last_settings: Mutex<Option<crate::settings::AppSettings>>,
}

impl EngineState {
    pub fn start_analysis(&self, app: AppHandle, path: String, threads: i32, hash_mb: i32) {
        let mut slot = self.analysis.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(old) = slot.take() {
            old.shutdown();
            // Даём старому процессу завершиться, чтобы не держать лишний Stockfish.
            drop(slot);
            thread::sleep(Duration::from_millis(60));
            slot = self.analysis.lock().unwrap_or_else(|e| e.into_inner());
        }
        *slot = Some(spawn_analysis_worker(app, path, threads, hash_mb));
    }

    pub fn start_play(&self, app: AppHandle, path: String, hash_mb: i32) {
        let mut slot = self.play.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(old) = slot.take() {
            old.shutdown();
            drop(slot);
            thread::sleep(Duration::from_millis(60));
            slot = self.play.lock().unwrap_or_else(|e| e.into_inner());
        }
        *slot = Some(spawn_play_worker(app, path, hash_mb));
    }

    pub fn analyze_live(&self, fens: Vec<String>, depth: i32, time_limit: f64, tag: &str) {
        let slot = self.analysis.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = slot.as_ref() {
            handle.request_live(fens, depth, time_limit, tag);
        }
    }

    pub fn start_batch(&self, fens: Vec<String>, depth: i32, time_limit: f64, tag: &str) -> u64 {
        let slot = self.analysis.lock().unwrap_or_else(|e| e.into_inner());
        match slot.as_ref() {
            Some(handle) => handle.start_batch(fens, depth, time_limit, tag),
            None => 0,
        }
    }

    pub fn cancel_analysis(&self) {
        let slot = self.analysis.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = slot.as_ref() {
            handle.cancel_all();
        }
    }

    pub fn request_play(
        &self,
        request_id: u64,
        fen: String,
        elo: i32,
        time_limit: f64,
        max_delay: Option<f64>,
    ) {
        let slot = self.play.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = slot.as_ref() {
            handle.request_play(request_id, fen, elo, time_limit, max_delay);
        }
    }

    pub fn shutdown_all(&self) {
        {
            let mut slot = self.analysis.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(handle) = slot.take() {
                handle.shutdown();
            }
        }
        {
            let mut slot = self.play.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(handle) = slot.take() {
                handle.shutdown();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_info_line() {
        let line = "info depth 12 seldepth 18 multipv 2 score cp -34 nodes 12345 nps 67890 time 182 pv e2e4 e7e5 g1f3";
        let info = parse_info(line).expect("info must parse");
        assert_eq!(info.depth, 12);
        assert_eq!(info.seldepth, 18);
        assert_eq!(info.mpv, 2);
        assert_eq!(info.cp, Some(-34));
        assert_eq!(info.mate, None);
        assert_eq!(info.nodes, 12345);
        assert_eq!(info.time_ms, 182);
        assert_eq!(info.pv, vec!["e2e4", "e7e5", "g1f3"]);
    }

    #[test]
    fn parse_info_mate_and_bounds() {
        let line = "info depth 20 seldepth 25 multipv 1 score mate -3 lowerbound nodes 99 nps 1000 time 42 pv h7h8q a1a2";
        let info = parse_info(line).unwrap();
        assert_eq!(info.mate, Some(-3));
        assert_eq!(info.mpv, 1);
        assert!(parse_info("info string NNUE evaluation using nn-abc.nnue").is_none());
    }

    #[test]
    fn weak_params_tiers() {
        let low = weak_play_params(100);
        assert_eq!(low.depth, 1);
        assert_eq!(low.multipv, 5);
        let mid = weak_play_params(700);
        assert_eq!(mid.depth, 2);
        assert_eq!(mid.multipv, 4);
        let high = weak_play_params(1200);
        assert_eq!(high.depth, 3);
        assert_eq!(high.multipv, 3);
        let clamped = weak_play_params(5000);
        assert_eq!(clamped.depth, high.depth);
        assert_eq!(clamped.multipv, high.multipv);
        assert_eq!(weak_play_params(20).depth, 1);
    }

    #[test]
    fn plausible_fens() {
        assert!(plausible_fen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"));
        assert!(plausible_fen("8/8/8/8/8/8/8/K6k w - - 0 1"));
        assert!(!plausible_fen("not a fen"));
        assert!(!plausible_fen("8/8/8/8/8/8/8/9 w - - 0 1"));
        assert!(!plausible_fen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1"));
    }

    #[test]
    fn stockfish_analysis_startpos() {
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("engine")
            .join("stockfish.exe");
        if !path.is_file() {
            eprintln!("Stockfish не найден: {:?}, тест пропущен", path);
            return;
        }
        let mut engine = EngineProc::launch(path.to_string_lossy().as_ref(), 2, 32).expect("launch");
        engine.set_option("MultiPV", "2");
        engine.sync().expect("sync");
        assert!(!engine.info.name.is_empty());
        let shared = Arc::new((Mutex::new(AnalysisShared::default()), Condvar::new()));
        let task = AnalysisTask {
            fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1".to_string(),
            depth: 10,
            time_limit: 1.2,
            tag: "live".to_string(),
            kind: "live".to_string(),
            batch_id: 0,
        };
        match analyze_task(&mut engine, &task, &shared) {
            SearchOutcome::Finished(result) => {
                assert!(!result.failed, "analysis failed: {:?}", result.error);
                assert!(!result.lines.is_empty());
                assert!(result.best_move.is_some());
                assert!(result.score_cp.abs() < 300);
                assert!(result.depth >= 8, "depth = {}", result.depth);
                assert!(result.nodes > 0);
                println!("Stockfish: {} | score {} | best {:?}", engine.info.name, result.score_cp, result.best_move);
            }
            SearchOutcome::Cancelled => panic!("unexpected cancel"),
            SearchOutcome::EngineDead(msg) => panic!("engine dead: {}", msg),
        }
        // Проверка оценки с точки зрения белых из позиции, где ходят чёрные.
        let task_black = AnalysisTask {
            fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1".to_string(),
            depth: 8,
            time_limit: 1.0,
            tag: "live".to_string(),
            kind: "live".to_string(),
            batch_id: 0,
        };
        match analyze_task(&mut engine, &task_black, &shared) {
            SearchOutcome::Finished(result) => {
                assert!(!result.failed);
                assert!(result.lines.len() <= 2);
                assert!(result.best_move.is_some());
            }
            _ => panic!("unexpected outcome"),
        }
        engine.close();
    }
}
