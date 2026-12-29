// src/infrastructure/browser/browserAdapters.ts

import type { EntityId, IsoTimestamp } from '../../domain/types';
import type {
  AudioAlertPort,
  ClockPort,
  FileTransferPort,
  IdGeneratorPort,
  WakeLockPort,
} from '../ports';

interface ToneSpec {
  readonly frequencyHz: number;
  readonly startOffsetSec: number;
  readonly durationSec: number;
  readonly peakGain: number;
}

interface GlobalWithWebkitAudio {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinel>;
  };
}

/**
 * Implementación de reloj real basada en APIs estándar de JavaScript.
 * Emite timestamps en formato ISO 8601 UTC para portabilidad temporal.
 *
 * @see REQ-038 (AC-038.1), REQ-042 (AC-042.1), REQ-043, NFR-001, NFR-003, NFR-009
 */
export class SystemClock implements ClockPort {
  nowMs(): number {
    return Date.now();
  }

  nowIso(): IsoTimestamp {
    return new Date().toISOString();
  }

  currentLocalYear(): number {
    return new Date().getFullYear();
  }
}

/**
 * Generador de identificadores únicos de entidad mediante Web Crypto API
 * con respaldo RFC 4122 v4 seguro cuando `crypto.randomUUID` no está disponible.
 *
 * @see REQ-038 (AC-038.1), REQ-042 (AC-042.1), REQ-043, NFR-001, NFR-003, NFR-009
 */
export class CryptoIdGenerator implements IdGeneratorPort {
  generateId(): EntityId {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
      return cryptoApi.randomUUID();
    }

    const bytes = new Uint8Array(16);
    if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
      cryptoApi.getRandomValues(bytes);
    } else {
      const seed = Date.now();
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor((Math.random() * 256 + (seed >> (i % 8))) % 256);
      }
    }

    const byte6 = bytes[6] ?? 0;
    const byte8 = bytes[8] ?? 0;
    bytes[6] = (byte6 & 0x0f) | 0x40;
    bytes[8] = (byte8 & 0x3f) | 0x80;

    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }
}

/**
 * Adaptador de alertas sonoras y hápticas para cuarto oscuro.
 * Sintetiza tonos 100 % offline con Web Audio API (sin archivos MP3 ni red)
 * y degrada silenciosamente si el navegador no soporta audio o vibración.
 *
 * @see REQ-038 (AC-038.1), REQ-042 (AC-042.1), REQ-043, NFR-001, NFR-003, NFR-009
 */
export class WebAudioAlertAdapter implements AudioAlertPort {
  private muted = false;
  private audioContext: AudioContext | null = null;

  playAgitationStart(): void {
    this.playSequence([
      { frequencyHz: 880, startOffsetSec: 0, durationSec: 0.12, peakGain: 0.2 },
      { frequencyHz: 880, startOffsetSec: 0.16, durationSec: 0.12, peakGain: 0.2 },
    ]);
  }

  playAgitationEnd(): void {
    this.playSequence([
      { frequencyHz: 520, startOffsetSec: 0, durationSec: 0.2, peakGain: 0.18 },
    ]);
  }

  playStepComplete(): void {
    this.playSequence([
      { frequencyHz: 660, startOffsetSec: 0, durationSec: 0.18, peakGain: 0.22 },
      { frequencyHz: 880, startOffsetSec: 0.22, durationSec: 0.18, peakGain: 0.22 },
      { frequencyHz: 1046.5, startOffsetSec: 0.44, durationSec: 0.32, peakGain: 0.24 },
    ]);
  }

  vibrate(pattern: number | readonly number[]): void {
    if (this.muted) {
      return;
    }

    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return;
    }

    try {
      const vibrateArg: VibratePattern =
        typeof pattern === 'number' ? pattern : [...pattern];
      navigator.vibrate(vibrateArg);
    } catch {
      // Degradación elegante si el entorno bloquea vibración.
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private getAudioContext(): AudioContext | null {
    if (this.audioContext) {
      return this.audioContext;
    }

    const scope = globalThis as unknown as GlobalWithWebkitAudio;
    const AudioContextCtor = scope.AudioContext ?? scope.webkitAudioContext;
    if (typeof AudioContextCtor !== 'function') {
      return null;
    }

    try {
      this.audioContext = new AudioContextCtor();
      return this.audioContext;
    } catch {
      return null;
    }
  }

  private playSequence(tones: readonly ToneSpec[]): void {
    if (this.muted) {
      return;
    }

    const ctx = this.getAudioContext();
    if (!ctx) {
      return;
    }

    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void Promise.resolve(ctx.resume()).catch(() => undefined);
      }

      const baseTime = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
      for (const tone of tones) {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = baseTime + tone.startOffsetSec;
        const end = start + tone.durationSec;

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(tone.frequencyHz, start);

        gain.gain.setValueAtTime(0.0001, start);
        if (typeof gain.gain.linearRampToValueAtTime === 'function') {
          gain.gain.linearRampToValueAtTime(tone.peakGain, start + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, end);
        } else {
          gain.gain.setValueAtTime(tone.peakGain, start);
          gain.gain.setValueAtTime(0.0001, end);
        }

        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(start);
        oscillator.stop(end);
      }
    } catch {
      // Degradación elegante si Web Audio API falla o está restringida.
    }
  }
}

/**
 * Adaptador de descarga y lectura de archivos locales JSON para respaldos.
 *
 * @see REQ-038 (AC-038.1), REQ-042 (AC-042.1), REQ-043, NFR-001, NFR-003, NFR-009
 */
export class BrowserFileTransferAdapter implements FileTransferPort {
  downloadJson(filename: string, content: string): void {
    if (
      typeof document === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }

    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;

    try {
      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(anchor);
      }
      anchor.click();
    } finally {
      if (typeof anchor.remove === 'function') {
        anchor.remove();
      } else if (document.body && typeof document.body.removeChild === 'function') {
        document.body.removeChild(anchor);
      }
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    }
  }

  async readTextFile(file: File): Promise<string> {
    if (typeof file.text === 'function') {
      return file.text();
    }

    if (typeof FileReader === 'undefined') {
      throw new Error('El navegador no soporta la lectura de archivos locales.');
    }

    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : '');
      };
      reader.onerror = () => {
        reject(reader.error ?? new Error('No se pudo leer el archivo seleccionado.'));
      };
      reader.readAsText(file, 'utf-8');
    });
  }
}

/**
 * Adaptador de Screen Wake Lock API con degradación elegante si el dispositivo
 * o navegador no soporta bloqueo de pantalla o rechaza la solicitud.
 *
 * @see REQ-038 (AC-038.1), REQ-042 (AC-042.1), REQ-043, NFR-001, NFR-003, NFR-009
 */
export class BrowserWakeLockAdapter implements WakeLockPort {
  private sentinel: WakeLockSentinel | null = null;
  private acquiring = false;

  async acquire(): Promise<void> {
    if (this.sentinel && !this.sentinel.released) {
      return;
    }

    if (this.acquiring) {
      return;
    }

    if (typeof navigator === 'undefined') {
      return;
    }

    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
      return;
    }

    this.acquiring = true;
    try {
      const nextSentinel = await nav.wakeLock.request('screen');
      this.sentinel = nextSentinel;

      if (typeof nextSentinel.addEventListener === 'function') {
        nextSentinel.addEventListener('release', () => {
          if (this.sentinel === nextSentinel) {
            this.sentinel = null;
          }
        });
      }
    } catch {
      this.sentinel = null;
    } finally {
      this.acquiring = false;
    }
  }

  async release(): Promise<void> {
    const active = this.sentinel;
    this.sentinel = null;
    if (!active) {
      return;
    }

    try {
      await active.release();
    } catch {
      // Ignora errores si el bloqueo ya fue liberado por el navegador.
    }
  }
}
