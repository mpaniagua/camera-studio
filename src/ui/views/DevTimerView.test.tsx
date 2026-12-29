// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../../application/appServices';
import { useCameraStudioStore } from '../../application/store';
import { IndexedDbRepository } from '../../infrastructure/db/indexedDbRepository';
import type { AudioAlertPort, ClockPort, WakeLockPort } from '../../infrastructure/ports';
import { DevTimerView } from './DevTimerView';

interface FakeClockHandle {
  readonly clock: ClockPort;
  advanceBy(ms: number): void;
  setNow(ms: number): void;
}

function createFakeClock(initialMs: number): FakeClockHandle {
  let currentMs = initialMs;
  return {
    clock: {
      nowMs: () => currentMs,
      nowIso: () => new Date(currentMs).toISOString(),
      currentLocalYear: () => new Date(currentMs).getFullYear(),
    },
    advanceBy(ms: number) {
      currentMs += ms;
    },
    setNow(ms: number) {
      currentMs = ms;
    },
  };
}

interface AudioAlertSpy {
  readonly port: AudioAlertPort;
  readonly playAgitationStart: ReturnType<typeof vi.fn>;
  readonly playAgitationEnd: ReturnType<typeof vi.fn>;
  readonly playStepComplete: ReturnType<typeof vi.fn>;
  readonly vibrate: ReturnType<typeof vi.fn>;
  readonly setMuted: ReturnType<typeof vi.fn>;
}

function createAudioAlertSpy(): AudioAlertSpy {
  let muted = false;
  const playAgitationStart = vi.fn();
  const playAgitationEnd = vi.fn();
  const playStepComplete = vi.fn();
  const vibrate = vi.fn();
  const setMuted = vi.fn((next: boolean) => {
    muted = next;
  });

  return {
    port: {
      playAgitationStart,
      playAgitationEnd,
      playStepComplete,
      vibrate,
      setMuted,
      isMuted: () => muted,
    },
    playAgitationStart,
    playAgitationEnd,
    playStepComplete,
    vibrate,
    setMuted,
  };
}

async function setupTimerFixture() {
  const clockHandle = createFakeClock(Date.parse('2026-12-28T20:00:00.000Z'));
  const audioSpy = createAudioAlertSpy();
  const idbFactory = new IDBFactory();
  const repository = new IndexedDbRepository({
    idbFactory,
    dbName: `camera-studio-timer-test-${Math.random().toString(36).slice(2)}`,
  });
  let seq = 0;
  const wakeLock: WakeLockPort = {
    acquire: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };

  const deps: AppDependencies = {
    repository,
    clock: clockHandle.clock,
    idGenerator: {
      generateId: () => `test-id-${++seq}`,
    },
    audioAlert: audioSpy.port,
    fileTransfer: {
      downloadJson: vi.fn(),
      readTextFile: vi.fn(async () => ''),
    },
    wakeLock,
  };

  await useCameraStudioStore.getState().initialize(deps);
  const store = useCameraStudioStore.getState();

  const format35 = store.dataset.negativeFormats.find((f) => f.category === '35mm');
  const mount = store.dataset.lensMounts[0];
  const bnProcess = store.dataset.devProcesses.find((p) => p.name.includes('B&N')) ??
    store.dataset.devProcesses[0];
  const filmStock = store.dataset.filmStocks.find(
    (s) => s.recommendedProcessId === bnProcess?.id,
  ) ?? store.dataset.filmStocks[0];

  if (!format35 || !mount || !filmStock || !bnProcess) {
    throw new Error('Semilla incompleta para el fixture de DevTimerView.');
  }

  const formulaResult = await store.saveDevFormula({
    name: 'Rodinal Test 1+50',
    processId: bnProcess.id,
    preparationNotes: 'Mezcla fresca a 20 °C.',
    baseDilution: '1+50',
    targetTempC: 20,
    steps: [
      {
        name: 'Revelador',
        durationSeconds: 300,
        agitationNotes: '30 s iniciales, luego 10 s cada minuto.',
        agitationConfig: {
          initialSeconds: 30,
          intervalSeconds: 60,
          durationSeconds: 10,
        },
      },
      {
        name: 'Fijador',
        durationSeconds: 240,
        agitationNotes: 'Agitación suave cada minuto.',
        agitationConfig: {
          initialSeconds: 30,
          intervalSeconds: 60,
          durationSeconds: 10,
        },
      },
    ],
  });
  if (!formulaResult.record) {
    throw new Error('No se pudo crear la fórmula de prueba.');
  }

  const bodyResult = await store.saveCameraBody({
    brand: 'Nikon',
    model: 'FM2',
    nickname: 'FM2 Prueba',
    serialNumber: 'SN-1',
    cameraType: 'SLR',
    technology: 'Analógica',
    compatibleFormatIds: [format35.id],
    interchangeableLens: true,
    mountId: mount.id,
    fixedLens: null,
    notes: '',
  });

  const lensResult = await store.saveLens({
    brand: 'Nikon',
    model: '50mm f/1.4',
    focalLengthMinMm: 50,
    focalLengthMaxMm: 50,
    maxAperture: 1.4,
    minAperture: 16,
    mountId: mount.id,
    focusType: 'MF',
    filterDiameterMm: 52,
    notes: '',
  });

  const kitResult = await store.saveKit({
    name: 'Kit FM2',
    bodyId: bodyResult.record.id,
    defaultLensId: lensResult.record.id,
    additionalLensIds: [],
    accessoryIds: [],
    notes: '',
  });

  const { roll } = await store.createFilmRoll({
    filmStockId: filmStock.id,
    formatId: format35.id,
    expectedExposures: 36,
    plannedEffectiveIso: filmStock.nominalIso,
    holderLabel: '',
    notes: '',
  });

  const { session: photoSession } = await store.startPhotoSession({
    title: 'Sesión de prueba',
    kitId: kitResult.record.id,
    filmRollId: roll.id,
    frameFormatId: format35.id,
    location: 'Estudio',
    notes: '',
  });

  await store.finishPhotoSession(photoSession.id);

  const { devSession } = await store.createDevSession({
    mode: 'Temporizador',
    filmRollIds: [roll.id],
    processId: bnProcess.id,
    formulaId: formulaResult.record.id,
    dilution: '1+50',
    actualTempC: 20,
    pushPullStops: 0,
    chemistryPrepNotes: '',
    crossProcessConfirmed: false,
    steps: formulaResult.record.steps.map((step) => ({
      name: step.name,
      plannedDurationSeconds: step.durationSeconds,
      agitationNotes: step.agitationNotes,
      agitationConfig: step.agitationConfig,
    })),
    resultNotes: '',
  });

  return {
    devSessionId: devSession.id,
    rollId: roll.id,
    rollCode: roll.code,
    clockHandle,
    audioSpy,
    repository,
  };
}

describe('DevTimerView', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renderiza paso activo, cuenta regresiva y códigos de rollos en la tanda', async () => {
    const fixture = await setupTimerFixture();

    render(<DevTimerView devSessionId={fixture.devSessionId} />);

    expect(screen.getByText('Rodinal Test 1+50')).toBeTruthy();
    expect(screen.getByText('Paso 1 de 2')).toBeTruthy();
    expect(screen.getByText(fixture.rollCode)).toBeTruthy();
    expect(screen.getByTestId('timer-countdown').textContent).toBe('05:00');
    expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy();

    fixture.repository.close();
  });

  it('muestra Agitar ahora en t=0, Reposo en t=35s y permite silenciar (AC-038.1)', async () => {
    const fixture = await setupTimerFixture();

    render(<DevTimerView devSessionId={fixture.devSessionId} />);

    expect(screen.getByTestId('agitation-banner').textContent).toContain('Agitar ahora');

    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    });
    expect(fixture.audioSpy.playAgitationStart).toHaveBeenCalledTimes(1);
    expect(fixture.audioSpy.vibrate).toHaveBeenCalledWith([200, 100, 200]);

    fixture.clockHandle.advanceBy(35_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('agitation-banner').textContent).toContain('Reposo');
    });
    expect(fixture.audioSpy.playAgitationEnd).toHaveBeenCalledTimes(1);
    expect(fixture.audioSpy.vibrate).toHaveBeenCalledWith(150);

    fixture.clockHandle.advanceBy(25_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('agitation-banner').textContent).toContain('Agitar ahora');
    });
    expect(fixture.audioSpy.playAgitationStart).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Silenciar' }));
    expect(fixture.audioSpy.setMuted).toHaveBeenCalledWith(true);
    expect(screen.getByRole('button', { name: 'Activar sonido' })).toBeTruthy();

    fixture.repository.close();
  });

  it('sincroniza de inmediato el tiempo restante tras visibilitychange (+185s) (AC-037.2)', async () => {
    const fixture = await setupTimerFixture();

    render(<DevTimerView devSessionId={fixture.devSessionId} />);

    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    });

    fixture.clockHandle.advanceBy(185_000);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('timer-countdown').textContent).toBe('01:55');
    });

    fixture.repository.close();
  });

  it('ejecuta Iniciar → Pausar → Reanudar → Siguiente paso → Finalizar revelado con notas (AC-037.1, AC-041.1)', async () => {
    const fixture = await setupTimerFixture();

    render(<DevTimerView devSessionId={fixture.devSessionId} />);

    // Iniciar
    fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    });

    // Avanzar 10s y Pausar
    fixture.clockHandle.advanceBy(10_000);
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Reanudar' })).toBeTruthy();
    });

    // Reanudar
    fireEvent.click(screen.getByRole('button', { name: 'Reanudar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
    });

    // Siguiente paso
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente paso' }));
    await waitFor(() => {
      expect(screen.getByText('Paso 2 de 2')).toBeTruthy();
    });
    expect(screen.getByTestId('timer-countdown').textContent).toBe('04:00');

    // Finalizar revelado
    fireEvent.click(screen.getByRole('button', { name: 'Finalizar revelado' }));
    const notesInput = screen.getByLabelText('Notas del resultado (opcional)');
    fireEvent.change(notesInput, {
      target: { value: 'Negativo limpio y con buen contraste.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y finalizar' }));

    await waitFor(() => {
      const state = useCameraStudioStore.getState();
      const completedSession = state.dataset.devSessions.find(
        (s) => s.id === fixture.devSessionId,
      );
      expect(completedSession?.status).toBe('Completada');
      expect(completedSession?.resultNotes).toBe('Negativo limpio y con buen contraste.');

      const roll = state.dataset.filmRolls.find((r) => r.id === fixture.rollId);
      expect(roll?.status).toBe('Revelado');
    });

    fixture.repository.close();
  });
});
