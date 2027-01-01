// Проигрывание MP3-звуков Chess.com (как SoundManager в resources.py).
export const SOUND_FILES: Record<string, string> = {
  'game-start': 'game-start.mp3',
  'move-self': 'move-self.mp3',
  'move-opponent': 'move-opponent.mp3',
  capture: 'capture.mp3',
  castle: 'castle.mp3',
  promote: 'promote.mp3',
  'move-check': 'move-check.mp3',
  'game-end': 'game-end.mp3',
};

export class SoundManager {
  private enabled: boolean;
  private players = new Map<string, HTMLAudioElement>();

  constructor(enabled = true) {
    this.enabled = !!enabled && import.meta.env.VITE_CHESS_NO_SOUND !== '1';
    if (typeof Audio === 'undefined') return;
    for (const [name, file] of Object.entries(SOUND_FILES)) {
      try {
        const audio = new Audio(`/assets/sounds/${file}`);
        audio.preload = 'auto';
        audio.volume = 0.6;
        this.players.set(name, audio);
      } catch {
        /* без мультимедиа приложение продолжает работать без звука */
      }
    }
  }

  set_enabled(enabled: boolean): void {
    this.enabled = !!enabled && import.meta.env.VITE_CHESS_NO_SOUND !== '1';
    if (!this.enabled) {
      for (const player of this.players.values()) {
        try {
          player.pause();
        } catch {
          /* ignore */
        }
      }
    }
  }

  play(name: string): void {
    if (!this.enabled) return;
    const player = this.players.get(name);
    if (!player) return;
    try {
      player.pause();
      player.currentTime = 0;
      const result = player.play();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      /* ignore */
    }
  }
}
