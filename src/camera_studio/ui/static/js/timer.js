/**
 * Temporizador determinista de cuarto oscuro para Camera Studio.
 *
 * Calcula tiempo transcurrido, tiempo restante y fases de agitación
 * exclusivamente a partir de marcas temporales (INV-08 / NFR-003), emite
 * alertas sintetizadas offline con Web Audio API + vibración opcional y
 * gestiona Screen Wake Lock con degradación segura.
 *
 * See: REQ-037 (AC-037.2), REQ-038 (AC-038.1), REQ-039 (AC-039.1),
 *      INV-08, NFR-001, NFR-003, NFR-008
 */
(function () {
  "use strict";

  var MUTE_STORAGE_KEY = "camera_studio_timer_muted";
  var TICK_INTERVAL_MS = 200;

  var activeCleanup = null;

  function parseNumberAttr(element, attrName, fallback) {
    var raw = element.getAttribute(attrName);
    if (raw === null || raw === "") {
      return fallback;
    }
    var parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function parseOptionalNumberAttr(element, attrName) {
    var raw = element.getAttribute(attrName);
    if (raw === null || raw === "" || raw === "None" || raw === "null") {
      return null;
    }
    var parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function parseBooleanAttr(element, attrName) {
    var raw = (element.getAttribute(attrName) || "").toLowerCase();
    return raw === "true" || raw === "1" || raw === "yes";
  }

  function formatDurationMs(ms) {
    var clampedMs = Math.max(0, Math.round(ms));
    var totalSeconds = Math.round(clampedMs / 1000);
    var hours = Math.floor(totalSeconds / 3600);
    var remainder = totalSeconds % 3600;
    var minutes = Math.floor(remainder / 60);
    var seconds = remainder % 60;

    var mm = String(minutes).padStart(2, "0");
    var ss = String(seconds).padStart(2, "0");
    if (hours > 0) {
      return String(hours).padStart(2, "0") + ":" + mm + ":" + ss;
    }
    return mm + ":" + ss;
  }

  function readMutedPreference() {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === "true";
    } catch (_err) {
      return false;
    }
  }

  function writeMutedPreference(muted) {
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? "true" : "false");
    } catch (_err) {
      // Ignorar errores de almacenamiento (modo privado o restringido).
    }
  }

  /**
   * Calcula la fase de agitación siguiendo la fórmula exacta de INV-08.
   */
  function computeAgitationStatus(
    elapsedMs,
    plannedDurationMs,
    initialSeconds,
    intervalSeconds,
    durationSeconds
  ) {
    if (
      plannedDurationMs <= 0 ||
      elapsedMs >= plannedDurationMs ||
      (initialSeconds <= 0 && (intervalSeconds <= 0 || durationSeconds <= 0))
    ) {
      return {
        isAgitating: false,
        phase: "none",
        secondsUntilNext: null,
      };
    }

    var t = Math.max(0, elapsedMs) / 1000;
    var totalS = plannedDurationMs / 1000;

    if (initialSeconds > 0 && t >= 0 && t < initialSeconds) {
      return {
        isAgitating: true,
        phase: "initial",
        secondsUntilNext: Math.ceil(Math.min(initialSeconds, totalS) - t),
      };
    }

    if (intervalSeconds > 0 && durationSeconds > 0) {
      if (t < intervalSeconds) {
        return {
          isAgitating: false,
          phase: "rest",
          secondsUntilNext:
            intervalSeconds < totalS ? Math.ceil(intervalSeconds - t) : null,
        };
      }

      var cyclePos = t % intervalSeconds;
      if (cyclePos < durationSeconds) {
        return {
          isAgitating: true,
          phase: "recurring",
          secondsUntilNext: Math.ceil(
            Math.min(durationSeconds - cyclePos, totalS - t)
          ),
        };
      }

      var nextStart = t + (intervalSeconds - cyclePos);
      return {
        isAgitating: false,
        phase: "rest",
        secondsUntilNext:
          nextStart < totalS ? Math.ceil(intervalSeconds - cyclePos) : null,
      };
    }

    return {
      isAgitating: false,
      phase: "rest",
      secondsUntilNext: null,
    };
  }

  function createAudioNotifier() {
    var audioCtx = null;

    function ensureContext() {
      var AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) {
        return null;
      }
      if (!audioCtx) {
        try {
          audioCtx = new AudioCtor();
        } catch (_err) {
          return null;
        }
      }
      if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
        audioCtx.resume().catch(function () {
          // Navegador puede bloquear autoplay hasta interacción previa.
        });
      }
      return audioCtx;
    }

    function playTone(frequency, durationMs, startOffsetMs, gainPeak) {
      var ctx = ensureContext();
      if (!ctx) {
        return;
      }
      var now = ctx.currentTime + startOffsetMs / 1000;
      var durationS = durationMs / 1000;

      var oscillator = ctx.createOscillator();
      var gainNode = ctx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, now);

      gainNode.gain.setValueAtTime(0.0001, now);
      gainNode.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + durationS);

      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);

      oscillator.start(now);
      oscillator.stop(now + durationS + 0.02);
    }

    function vibrate(pattern) {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.vibrate === "function"
      ) {
        try {
          navigator.vibrate(pattern);
        } catch (_err) {
          // Degradación silenciosa si el navegador restringe vibración.
        }
      }
    }

    return {
      unlock: function () {
        ensureContext();
      },
      alertAgitationStart: function (muted) {
        if (!muted) {
          playTone(880, 140, 0, 0.22);
          playTone(1046.5, 160, 170, 0.22);
        }
        vibrate([120, 60, 120]);
      },
      alertAgitationEnd: function (muted) {
        if (!muted) {
          playTone(523.25, 180, 0, 0.18);
        }
        vibrate([80]);
      },
      alertStepComplete: function (muted) {
        if (!muted) {
          playTone(659.25, 180, 0, 0.25);
          playTone(880, 180, 220, 0.25);
          playTone(1174.66, 360, 440, 0.28);
        }
        vibrate([250, 100, 250, 100, 400]);
      },
      close: function () {
        if (audioCtx && typeof audioCtx.close === "function") {
          audioCtx.close().catch(function () {});
        }
        audioCtx = null;
      },
    };
  }

  function updateMuteButtonUI(button, muted) {
    if (!button) {
      return;
    }
    button.setAttribute("aria-pressed", muted ? "true" : "false");
    button.textContent = muted ? "Activar sonido" : "Silenciar";
  }

  function initDarkroomTimer() {
    if (typeof activeCleanup === "function") {
      activeCleanup();
      activeCleanup = null;
    }

    var root = document.querySelector("[data-darkroom-timer]");
    if (!root) {
      return;
    }

    var serverNowMs = parseNumberAttr(root, "data-server-now-ms", Date.now());
    var plannedDurationMs = parseNumberAttr(
      root,
      "data-planned-duration-ms",
      0
    );
    var segmentStartedAtMs = parseOptionalNumberAttr(
      root,
      "data-segment-started-at-ms"
    );
    var accumulatedMs = parseNumberAttr(root, "data-accumulated-ms", 0);
    var isRunning =
      parseBooleanAttr(root, "data-is-running") && segmentStartedAtMs !== null;

    var agitationInitial = Math.max(
      0,
      parseNumberAttr(root, "data-agitation-initial", 0)
    );
    var agitationInterval = Math.max(
      0,
      parseNumberAttr(root, "data-agitation-interval", 0)
    );
    var agitationDuration = Math.max(
      0,
      parseNumberAttr(root, "data-agitation-duration", 0)
    );

    var clockOffsetMs = Date.now() - serverNowMs;

    var remainingEl = root.querySelector("[data-timer-remaining]");
    var elapsedEl = root.querySelector("[data-timer-elapsed]");
    var agitationLabelEl = root.querySelector("[data-timer-agitation-label]");
    var agitationCountdownEl = root.querySelector(
      "[data-timer-agitation-countdown]"
    );
    var muteToggleBtn =
      root.querySelector("[data-timer-mute-toggle]") ||
      document.querySelector("[data-timer-mute-toggle]");

    var isMuted = readMutedPreference();
    updateMuteButtonUI(muteToggleBtn, isMuted);

    var notifier = createAudioNotifier();
    var wakeLockSentinel = null;
    var disposed = false;

    function requestWakeLock() {
      if (
        !isRunning ||
        disposed ||
        document.visibilityState !== "visible" ||
        typeof navigator === "undefined" ||
        !navigator.wakeLock ||
        typeof navigator.wakeLock.request !== "function"
      ) {
        return;
      }
      if (wakeLockSentinel) {
        return;
      }
      navigator.wakeLock
        .request("screen")
        .then(function (sentinel) {
          if (disposed || !isRunning) {
            sentinel.release().catch(function () {});
            return;
          }
          wakeLockSentinel = sentinel;
          sentinel.addEventListener("release", function () {
            if (wakeLockSentinel === sentinel) {
              wakeLockSentinel = null;
            }
          });
        })
        .catch(function () {
          // Degradación segura si el navegador rechaza o no soporta Wake Lock.
        });
    }

    function releaseWakeLock() {
      if (wakeLockSentinel) {
        var sentinel = wakeLockSentinel;
        wakeLockSentinel = null;
        sentinel.release().catch(function () {});
      }
    }

    function computeCurrentElapsedMs() {
      if (isRunning && segmentStartedAtMs !== null) {
        var serverEstimateNow = Date.now() - clockOffsetMs;
        return accumulatedMs + Math.max(0, serverEstimateNow - segmentStartedAtMs);
      }
      return accumulatedMs;
    }

    var initialElapsedMs = computeCurrentElapsedMs();
    var prevAgitation = computeAgitationStatus(
      initialElapsedMs,
      plannedDurationMs,
      agitationInitial,
      agitationInterval,
      agitationDuration
    );
    var prevOvertime =
      plannedDurationMs > 0 && initialElapsedMs >= plannedDurationMs;

    function render(emitAlerts) {
      var elapsedMs = computeCurrentElapsedMs();
      var remainingMs = Math.max(0, plannedDurationMs - elapsedMs);
      var isOvertime = plannedDurationMs > 0 && elapsedMs >= plannedDurationMs;
      var agitation = computeAgitationStatus(
        elapsedMs,
        plannedDurationMs,
        agitationInitial,
        agitationInterval,
        agitationDuration
      );

      if (remainingEl) {
        remainingEl.textContent = formatDurationMs(remainingMs);
      }
      if (elapsedEl) {
        elapsedEl.textContent = formatDurationMs(elapsedMs);
      }

      root.classList.toggle("is-agitating", agitation.isAgitating);
      root.classList.toggle("is-overtime", isOvertime);

      if (agitationLabelEl) {
        if (isOvertime) {
          agitationLabelEl.textContent = "Paso completado";
        } else if (agitation.isAgitating) {
          agitationLabelEl.textContent =
            agitation.phase === "initial"
              ? "Agitación inicial"
              : "Agitar ahora";
        } else if (agitation.phase === "rest") {
          agitationLabelEl.textContent = "Reposo";
        } else {
          agitationLabelEl.textContent = "Sin agitación programada";
        }
      }

      if (agitationCountdownEl) {
        if (agitation.secondsUntilNext !== null) {
          agitationCountdownEl.textContent = agitation.isAgitating
            ? "Detener en " + agitation.secondsUntilNext + " s"
            : "Próxima agitación en " + agitation.secondsUntilNext + " s";
        } else {
          agitationCountdownEl.textContent = "";
        }
      }

      if (emitAlerts && isRunning) {
        if (!prevOvertime && isOvertime) {
          notifier.alertStepComplete(isMuted);
        } else if (!prevAgitation.isAgitating && agitation.isAgitating) {
          notifier.alertAgitationStart(isMuted);
        } else if (prevAgitation.isAgitating && !agitation.isAgitating && !isOvertime) {
          notifier.alertAgitationEnd(isMuted);
        }
      }

      prevAgitation = agitation;
      prevOvertime = isOvertime;
    }

    function onMuteToggle() {
      isMuted = !isMuted;
      writeMutedPreference(isMuted);
      updateMuteButtonUI(muteToggleBtn, isMuted);
      if (!isMuted) {
        notifier.unlock();
      }
    }

    function onVisibilityChange() {
      render(true);
      if (document.visibilityState === "visible") {
        requestWakeLock();
      } else {
        releaseWakeLock();
      }
    }

    function onWindowFocus() {
      render(true);
      if (document.visibilityState === "visible") {
        requestWakeLock();
      }
    }

    function onBeforeUnload() {
      releaseWakeLock();
    }

    if (muteToggleBtn) {
      muteToggleBtn.addEventListener("click", onMuteToggle);
    }

    render(false);

    var intervalId = null;
    if (isRunning) {
      intervalId = window.setInterval(function () {
        render(true);
      }, TICK_INTERVAL_MS);
      requestWakeLock();
    } else {
      releaseWakeLock();
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("beforeunload", onBeforeUnload);

    activeCleanup = function cleanup() {
      disposed = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (muteToggleBtn) {
        muteToggleBtn.removeEventListener("click", onMuteToggle);
      }
      releaseWakeLock();
      notifier.close();
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDarkroomTimer);
  } else {
    initDarkroomTimer();
  }

  document.addEventListener("htmx:afterSwap", function () {
    initDarkroomTimer();
  });
})();
