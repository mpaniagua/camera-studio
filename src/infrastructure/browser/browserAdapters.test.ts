// src/infrastructure/browser/browserAdapters.test.ts

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrowserFileTransferAdapter,
  BrowserWakeLockAdapter,
  CryptoIdGenerator,
  SystemClock,
  WebAudioAlertAdapter,
} from './browserAdapters';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createMockAudioContext() {
  const oscillators: Array<{
    type: string;
    frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const gains: Array<{
    gain: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
  }> = [];

  const destination = { id: 'destination' };
  const resume = vi.fn().mockResolvedValue(undefined);

  const AudioContextMock = vi.fn(function (this: Record<string, unknown>) {
    this.currentTime = 10;
    this.state = 'suspended';
    this.destination = destination;
    this.resume = resume;
    this.createOscillator = vi.fn(() => {
      const osc = {
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    });
    this.createGain = vi.fn(() => {
      const gain = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    });
  });

  return { AudioContextMock, oscillators, gains, destination, resume };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SystemClock', () => {
  it('returns epoch ms, ISO 8601 UTC timestamp and local year', () => {
    const fixedDate = new Date('2026-12-28T20:10:22.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(fixedDate);

    try {
      const clock = new SystemClock();
      expect(clock.nowMs()).toBe(fixedDate.getTime());
      expect(clock.nowIso()).toBe('2026-12-28T20:10:22.000Z');
      expect(clock.nowIso().endsWith('Z')).toBe(true);
      expect(clock.currentLocalYear()).toBe(fixedDate.getFullYear());
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('CryptoIdGenerator', () => {
  it('generates unique UUIDs via crypto.randomUUID', () => {
    const generator = new CryptoIdGenerator();
    const id1 = generator.generateId();
    const id2 = generator.generateId();

    expect(id1).toMatch(UUID_V4_REGEX);
    expect(id2).toMatch(UUID_V4_REGEX);
    expect(id1).not.toBe(id2);
  });

  it('falls back to getRandomValues when randomUUID is unavailable', () => {
    const getRandomValues = vi.fn((arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i += 1) {
        arr[i] = i + 1;
      }
      return arr;
    });

    vi.stubGlobal('crypto', { getRandomValues });

    const generator = new CryptoIdGenerator();
    const id = generator.generateId();

    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(id).toMatch(UUID_V4_REGEX);
  });

  it('falls back safely when crypto is completely unavailable', () => {
    vi.stubGlobal('crypto', undefined);

    const generator = new CryptoIdGenerator();
    const id1 = generator.generateId();
    const id2 = generator.generateId();

    expect(id1).toMatch(UUID_V4_REGEX);
    expect(id2).toMatch(UUID_V4_REGEX);
    expect(id1).not.toBe(id2);
  });
});

describe('WebAudioAlertAdapter', () => {
  it('synthesizes distinct tones for agitation start, end and step complete', () => {
    const { AudioContextMock, oscillators, gains, destination, resume } =
      createMockAudioContext();
    vi.stubGlobal('AudioContext', AudioContextMock);

    const adapter = new WebAudioAlertAdapter();
    expect(adapter.isMuted()).toBe(false);

    adapter.playAgitationStart();
    expect(AudioContextMock).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(oscillators).toHaveLength(2);
    expect(oscillators[0]?.frequency.setValueAtTime).toHaveBeenCalledWith(880, 10);
    expect(oscillators[1]?.frequency.setValueAtTime).toHaveBeenCalledWith(880, 10.16);
    expect(gains[0]?.connect).toHaveBeenCalledWith(destination);

    adapter.playAgitationEnd();
    expect(oscillators).toHaveLength(3);
    expect(oscillators[2]?.frequency.setValueAtTime).toHaveBeenCalledWith(520, 10);

    adapter.playStepComplete();
    expect(oscillators).toHaveLength(6);
    expect(oscillators[3]?.frequency.setValueAtTime).toHaveBeenCalledWith(660, 10);
    expect(oscillators[4]?.frequency.setValueAtTime).toHaveBeenCalledWith(880, 10.22);
    expect(oscillators[5]?.frequency.setValueAtTime).toHaveBeenCalledWith(1046.5, 10.44);
  });

  it('suppresses both audio and vibration immediately when muted (AC-038.1) and restores on unmute', () => {
    const { AudioContextMock, oscillators } = createMockAudioContext();
    const vibrateMock = vi.fn().mockReturnValue(true);

    vi.stubGlobal('AudioContext', AudioContextMock);
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const adapter = new WebAudioAlertAdapter();
    adapter.setMuted(true);
    expect(adapter.isMuted()).toBe(true);

    adapter.playAgitationStart();
    adapter.playAgitationEnd();
    adapter.playStepComplete();
    adapter.vibrate([100, 50, 100]);

    expect(oscillators).toHaveLength(0);
    expect(AudioContextMock).not.toHaveBeenCalled();
    expect(vibrateMock).not.toHaveBeenCalled();

    adapter.setMuted(false);
    expect(adapter.isMuted()).toBe(false);

    adapter.playAgitationStart();
    adapter.vibrate([100, 50]);

    expect(oscillators).toHaveLength(2);
    expect(vibrateMock).toHaveBeenCalledWith([100, 50]);
  });

  it('gracefully no-ops when AudioContext and navigator.vibrate are missing or throw', () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    vi.stubGlobal('navigator', {});

    const adapter = new WebAudioAlertAdapter();
    expect(() => adapter.playAgitationStart()).not.toThrow();
    expect(() => adapter.playAgitationEnd()).not.toThrow();
    expect(() => adapter.playStepComplete()).not.toThrow();
    expect(() => adapter.vibrate(200)).not.toThrow();

    vi.stubGlobal(
      'AudioContext',
      vi.fn(() => {
        throw new Error('Blocked');
      }),
    );
    vi.stubGlobal('navigator', {
      vibrate: vi.fn(() => {
        throw new Error('Unsupported');
      }),
    });

    const throwingAdapter = new WebAudioAlertAdapter();
    expect(() => throwingAdapter.playStepComplete()).not.toThrow();
    expect(() => throwingAdapter.vibrate([50, 50])).not.toThrow();
  });
});

describe('BrowserFileTransferAdapter', () => {
  it('reads text file via file.text() when available', async () => {
    const adapter = new BrowserFileTransferAdapter();
    const file = new File(['{"ok":true}'], 'backup.json', {
      type: 'application/json',
    });

    await expect(adapter.readTextFile(file)).resolves.toBe('{"ok":true}');
  });

  it('falls back to FileReader when file.text() is unavailable', async () => {
    class MockFileReader {
      result: string | ArrayBuffer | null = null;
      error: DOMException | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      readAsText(_blob: Blob, _encoding?: string) {
        this.result = '{"fallback":true}';
        this.onload?.();
      }
    }

    vi.stubGlobal('FileReader', MockFileReader);

    const adapter = new BrowserFileTransferAdapter();
    const fakeFile = { name: 'legacy.json' } as unknown as File;

    await expect(adapter.readTextFile(fakeFile)).resolves.toBe('{"fallback":true}');
  });

  it('downloads JSON using a temporary anchor and revokes object URL', () => {
    const click = vi.fn();
    const remove = vi.fn();
    const appendChild = vi.fn();
    const createObjectURL = vi.fn().mockReturnValue('blob:camera-studio-test');
    const revokeObjectURL = vi.fn();

    const anchor = {
      href: '',
      download: '',
      click,
      remove,
    };

    const createElement = vi.fn().mockReturnValue(anchor);

    vi.stubGlobal('document', {
      createElement,
      body: { appendChild },
    });
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const adapter = new BrowserFileTransferAdapter();
    adapter.downloadJson('camera-studio-backup.json', '{"schemaVersion":1}');

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createElement).toHaveBeenCalledWith('a');
    expect(anchor.href).toBe('blob:camera-studio-test');
    expect(anchor.download).toBe('camera-studio-backup.json');
    expect(appendChild).toHaveBeenCalledWith(anchor);
    expect(click).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:camera-studio-test');
  });

  it('no-ops gracefully on downloadJson when document is unavailable', () => {
    vi.stubGlobal('document', undefined);
    const adapter = new BrowserFileTransferAdapter();

    expect(() =>
      adapter.downloadJson('backup.json', '{}'),
    ).not.toThrow();
  });
});

describe('BrowserWakeLockAdapter', () => {
  it('acquires and releases screen wake lock idempotently without duplicate concurrent locks', async () => {
    const releaseFn = vi.fn().mockResolvedValue(undefined);
    const addEventListener = vi.fn();
    const sentinel = {
      released: false,
      release: releaseFn,
      addEventListener,
    };
    const requestFn = vi.fn().mockResolvedValue(sentinel);

    vi.stubGlobal('navigator', {
      wakeLock: { request: requestFn },
    });

    const adapter = new BrowserWakeLockAdapter();

    await adapter.acquire();
    await adapter.acquire();

    expect(requestFn).toHaveBeenCalledTimes(1);
    expect(requestFn).toHaveBeenCalledWith('screen');
    expect(addEventListener).toHaveBeenCalledWith('release', expect.any(Function));

    await adapter.release();
    await adapter.release();

    expect(releaseFn).toHaveBeenCalledTimes(1);
  });

  it('degrades gracefully when wakeLock API is missing or rejects', async () => {
    vi.stubGlobal('navigator', {});
    const unsupportedAdapter = new BrowserWakeLockAdapter();
    await expect(unsupportedAdapter.acquire()).resolves.toBeUndefined();
    await expect(unsupportedAdapter.release()).resolves.toBeUndefined();

    const rejectingRequest = vi.fn().mockRejectedValue(new Error('Low battery'));
    vi.stubGlobal('navigator', {
      wakeLock: { request: rejectingRequest },
    });

    const rejectingAdapter = new BrowserWakeLockAdapter();
    await expect(rejectingAdapter.acquire()).resolves.toBeUndefined();
    await expect(rejectingAdapter.release()).resolves.toBeUndefined();
    expect(rejectingRequest).toHaveBeenCalledTimes(1);
  });
});
