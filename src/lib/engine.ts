// Мост к Rust-бэкенду Tauri: команды и события движка.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AppSettings, EngineInfo, RecentGame } from '../types';

export const api = {
  loadSettings: () => invoke<AppSettings>('load_settings'),
  saveSettings: (settings: AppSettings) => invoke<void>('save_settings', { settings }),
  startAnalysisEngine: (path: string, threads: number, hashMb: number) =>
    invoke<void>('start_analysis_engine', { path, threads, hashMb }),
  startPlayEngine: (path: string, hashMb: number) =>
    invoke<void>('start_play_engine', { path, hashMb }),
  analyzeLive: (fens: string[], depth: number, timeLimit: number, tag = 'live') =>
    invoke<void>('analyze_live', { fens, depth, timeLimit, tag }),
  startBatch: (fens: string[], depth: number, timeLimit: number, tag = 'batch') =>
    invoke<number>('start_batch', { fens, depth, timeLimit, tag }),
  cancelAnalysis: () => invoke<void>('cancel_analysis'),
  requestPlayMove: (
    requestId: number,
    fen: string,
    elo: number,
    timeLimit: number,
    maxDelay: number | null = null,
  ) => invoke<void>('request_play_move', { requestId, fen, elo, timeLimit, maxDelay }),
  shutdownEngines: () => invoke<void>('shutdown_engines'),
  fileExists: (path: string) => invoke<boolean>('file_exists', { path }),
  readPgnFile: (path: string) => invoke<string>('read_pgn_file', { path }),
  loadRecentGames: () => invoke<RecentGame[]>('load_recent_games'),
  saveRecentGames: (games: RecentGame[]) => invoke<void>('save_recent_games', { games }),
};

export interface AnalysisFailedPayload {
  fen: string;
  message: string;
}

export interface BatchProgressPayload {
  batch_id: number;
  done: number;
  total: number;
}

export interface PlayMoveReadyPayload {
  request_id: number;
  uci: string;
}

export interface EngineListeners {
  onAnalysisEngineReady: (info: EngineInfo) => void;
  onAnalysisEngineFailed: (message: string) => void;
  onPlayEngineReady: (info: EngineInfo) => void;
  onPlayEngineFailed: (message: string) => void;
  onAnalysisReady: (result: unknown) => void;
  onAnalysisFailed: (payload: AnalysisFailedPayload) => void;
  onBatchProgress: (payload: BatchProgressPayload) => void;
  onBatchFinished: (batchId: number) => void;
  onPlayThinking: (requestId: number) => void;
  onPlayMoveReady: (payload: PlayMoveReadyPayload) => void;
}

/** Подписывается на события движка. Возвращает функцию отписки. */
export async function subscribeEngineEvents(handlers: EngineListeners): Promise<() => void> {
  const unlisteners: UnlistenFn[] = [];
  let stopped = false;
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    for (const unlisten of unlisteners.splice(0)) {
      try {
        unlisten();
      } catch {
        /* ignore */
      }
    }
  };
  const add = async <T,>(event: string, cb: (payload: T) => void) => {
    const unlisten = await listen<T>(event, (e) => cb(e.payload));
    if (stopped) {
      try {
        unlisten();
      } catch {
        /* ignore */
      }
      return;
    }
    unlisteners.push(unlisten);
  };
  try {
    await Promise.all([
      add<EngineInfo>('analysis-engine-ready', handlers.onAnalysisEngineReady),
      add<string>('analysis-engine-failed', handlers.onAnalysisEngineFailed),
      add<EngineInfo>('play-engine-ready', handlers.onPlayEngineReady),
      add<string>('play-engine-failed', handlers.onPlayEngineFailed),
      add<unknown>('analysis-ready', handlers.onAnalysisReady),
      add<AnalysisFailedPayload>('analysis-failed', handlers.onAnalysisFailed),
      add<BatchProgressPayload>('batch-progress', handlers.onBatchProgress),
      add<number>('batch-finished', handlers.onBatchFinished),
      add<number>('play-thinking', handlers.onPlayThinking),
      add<PlayMoveReadyPayload>('play-move-ready', handlers.onPlayMoveReady),
    ]);
  } catch (err) {
    // Если одна подписка упала — снимаем уже созданные, чтобы не копить слушателей.
    dispose();
    throw err;
  }
  return dispose;
}
