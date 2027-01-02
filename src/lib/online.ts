// Онлайн-комнаты с другом: P2P WebRTC через Trystero (MQTT-сигналинг без своего сервера).
import { joinRoom } from 'trystero/mqtt';
import type { Color } from '../types';

export type OnlineRole = 'host' | 'guest';

export type OnlineStatus =
  | 'idle'
  | 'waiting'
  | 'joining'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'disconnected';

export interface OnlineConfig {
  hostColor: Color;
  timeControl: string;
}

export type OnlineMessage =
  | { t: 'hello'; side: Color; timeControl: string }
  | { t: 'welcome' }
  | {
      t: 'move';
      from: string;
      to: string;
      promotion?: string;
      whiteMs: number;
      blackMs: number;
    }
  | { t: 'drawOffer' }
  | { t: 'drawAccept' }
  | { t: 'drawDecline' }
  | { t: 'resign'; color: Color }
  | { t: 'flag'; color: Color }
  | { t: 'rematchOffer' }
  | { t: 'rematchAccept' }
  | { t: 'rematchDecline' }
  | { t: 'chat'; id: string; text: string; ts: number }
  | { t: 'reaction'; id: string; emoji: string };

export interface OnlineConnection {
  send: (message: OnlineMessage) => void;
  leave: () => void;
  getPeers: () => string[];
}

export const ONLINE_APP_ID = 'gambitchess-v3';
export const ONLINE_RELAY_URLS = ['wss://broker.emqx.io:8084/mqtt'];

// Расширенный список публичных STUN-серверов для стабильного соединения
// между разными странами (Беларусь / Россия / СНГ и др.).
export const ONLINE_STUN_URLS = [
  'stun:stun.yandex.ru:3478',
  'stun:stun.vk.com:3478',
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
];

export function generateRoomCode(): string {
  const num = 1000 + Math.floor(Math.random() * 9000);
  return `GAMBIT-${num}`;
}

/** Приводит введённый код к виду GAMBIT-4821. Возвращает '' для некорректного кода. */
export function normalizeRoomCode(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!cleaned) return '';
  if (/^\d{4}$/.test(cleaned)) return `GAMBIT-${cleaned}`;
  if (/^GAMBIT-\d{4}$/.test(cleaned)) return cleaned;
  if (/^[A-Z0-9-]{3,24}$/.test(cleaned)) return cleaned;
  return '';
}

interface ConnectCallbacks {
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
  onMessage: (message: OnlineMessage, peerId: string) => void;
}

export function connectOnlineRoom(code: string, callbacks: ConnectCallbacks): OnlineConnection {
  const room = joinRoom(
    {
      appId: ONLINE_APP_ID,
      relayUrls: ONLINE_RELAY_URLS,
      rtcConfig: {
        iceServers: ONLINE_STUN_URLS.map((url) => ({ urls: url })),
      },
    },
    code,
  );
  const [send, get] = room.makeAction('msg');
  get((data: unknown, peerId: string) => {
    if (!data || typeof data !== 'object') return;
    callbacks.onMessage(data as OnlineMessage, peerId);
  });
  room.onPeerJoin((peerId: string) => callbacks.onPeerJoin(peerId));
  room.onPeerLeave((peerId: string) => callbacks.onPeerLeave(peerId));
  return {
    send: (message: OnlineMessage) => {
      try {
        const result = send(message) as unknown;
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch(() => {});
        }
      } catch {
        /* соединение ещё не готово */
      }
    },
    leave: () => {
      try {
        room.leave();
      } catch {
        /* ignore */
      }
    },
    getPeers: () => Object.keys(room.getPeers()),
  };
}
