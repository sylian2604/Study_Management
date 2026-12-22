'use strict';

const pomodoroLengths = {focus: 25 * 60, rest: 5 * 60};
const timerKey = 'sm-pomodoro';
const defaultTimerSeconds = 25 * 60;
const maxTimerSeconds = 999 * 60 + 59;
let timer = readTimer();

function timerDuration(state) {
  return (state.mode === 'pomodoro' ? pomodoroLengths[state.phase] : state.customSeconds) * 1000;
}

function newTimer(mode = 'timer', customSeconds = defaultTimerSeconds) {
  const state = {mode, customSeconds, phase: 'focus', endsAt: null};
  return {...state, remainingMs: timerDuration(state)};
}

function readTimer() {
  try {
    const saved = JSON.parse(localStorage.getItem(timerKey));
    if (saved && ['timer', 'pomodoro'].includes(saved.mode) &&
        Number.isInteger(saved.customSeconds) && saved.customSeconds > 0 && saved.customSeconds <= maxTimerSeconds &&
        Object.hasOwn(pomodoroLengths, saved.phase) && (saved.mode === 'pomodoro' || saved.phase === 'focus') &&
        Number.isFinite(saved.remainingMs) && saved.remainingMs >= 0 && saved.remainingMs <= timerDuration(saved) &&
        (saved.endsAt === null || Number.isFinite(saved.endsAt))) return saved;

    // Keep existing Pomodoro sessions that were running, paused, or about to rest.
    if (saved && Object.hasOwn(pomodoroLengths, saved.phase) && Number.isFinite(saved.remaining) &&
        saved.remaining > 0 && saved.remaining <= pomodoroLengths[saved.phase] &&
        (saved.ends === null || Number.isFinite(saved.ends)) &&
        (saved.ends !== null || saved.phase === 'rest' || saved.remaining < pomodoroLengths.focus)) {
      return {...newTimer('pomodoro'), phase: saved.phase, endsAt: saved.ends, remainingMs: saved.remaining * 1000};
    }
  } catch {}
  return newTimer();
}

function saveTimer() {
  try { localStorage.setItem(timerKey, JSON.stringify(timer)); } catch {}
}

function timerPanel() {
  return `<section class="panel stack timer-panel"><div class="section-heading"><h2>Timer</h2>
      <button type="button" class="plain-button" data-timer="mode">Use Pomodoro</button></div>
    <div class="timer-display" data-clock role="timer">25:00</div>
    <div class="timer-progress" aria-hidden="true"><span data-timer-bar></span></div>
    <span data-clock-phase class="muted" role="status">Ready</span>
    <div class="timer-fields" data-timer-fields>
      <label>Minutes<input type="number" data-timer-minutes min="0" max="999" step="1" inputmode="numeric" value="${Math.floor(timer.customSeconds / 60)}"></label>
      <label>Seconds<input type="number" data-timer-seconds min="0" max="59" step="1" inputmode="numeric" value="${timer.customSeconds % 60}"></label>
    </div>
    <div class="actions"><button type="button" data-timer="start">Start</button>
    <button type="button" class="plain-button" data-timer="reset">Reset</button></div>
  </section>`;
}

function setTimerText(selector, value) {
  for (const element of document.querySelectorAll(selector)) {
    if (element.textContent !== value) element.textContent = value;
  }
}

function syncTimerInputs() {
  const minutes = document.querySelector('[data-timer-minutes]');
  const seconds = document.querySelector('[data-timer-seconds]');
  if (!minutes || !seconds) return;
  minutes.value = Math.floor(timer.customSeconds / 60);
  seconds.value = timer.customSeconds % 60;
  minutes.setCustomValidity('');
}

function readTimerInputs(fields) {
  const minutes = fields.querySelector('[data-timer-minutes]');
  const seconds = fields.querySelector('[data-timer-seconds]');
  minutes.setCustomValidity('');
  const total = Number(minutes.value) * 60 + Number(seconds.value);
  if (minutes.validity.valid && seconds.validity.valid && total === 0) {
    minutes.setCustomValidity('Enter a time greater than zero.');
  }
  const invalid = [minutes, seconds].find(input => !input.validity.valid);
  return {total, invalid};
}

let alarmAudio;
// Browsers only allow sound and permission prompts after a click, so this runs on Start.
function prepareTimerAlert() {
  try {
    alarmAudio ||= new AudioContext();
    void alarmAudio.resume();
  } catch {}
  if ('Notification' in window && Notification.permission === 'default') {
    void Promise.resolve(Notification.requestPermission()).catch(() => {});
  }
}

function announceTimerEnd(message) {
  if (alarmAudio?.state === 'running') {
    for (const delay of [0, .35, .7]) {
      const start = alarmAudio.currentTime + delay;
      const tone = alarmAudio.createOscillator();
      const volume = alarmAudio.createGain();
      tone.frequency.value = 880;
      volume.gain.setValueAtTime(.25, start);
      volume.gain.exponentialRampToValueAtTime(.001, start + .3);
      tone.connect(volume).connect(alarmAudio.destination);
      tone.start(start);
      tone.stop(start + .3);
    }
  }
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification("Syl's Space", {body: message, tag: 'sm-timer'});
    }
  } catch {} // Some mobile browsers only allow notifications from a service worker.
}

function updatePomodoroDisplay() {
  let remainingMs = timer.endsAt === null ? timer.remainingMs : timer.endsAt - Date.now();
  if (timer.endsAt !== null && remainingMs <= 0) {
    // Stay quiet for a timer that ended while the site was closed, or that another tab already handled.
    const announce = remainingMs > -120_000 && readTimer().endsAt === timer.endsAt;
    const message = timer.mode !== 'pomodoro' ? 'Time is up.' :
      timer.phase === 'focus' ? 'Focus session finished. Time for a break.' : 'Break is over. Ready to focus?';
    if (timer.mode === 'pomodoro') {
      const phase = timer.phase === 'focus' ? 'rest' : 'focus';
      timer = {...timer, phase, endsAt: null};
      timer.remainingMs = timerDuration(timer);
    } else {
      timer.endsAt = null;
      timer.remainingMs = 0;
    }
    remainingMs = timer.remainingMs;
    saveTimer();
    if (announce) announceTimerEnd(message);
  }
  const seconds = Math.ceil(remainingMs / 1000);
  const display = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  const running = timer.endsAt !== null;
  const hasElapsed = timer.remainingMs < timerDuration(timer);
  const label = timer.mode === 'pomodoro' ? (timer.phase === 'focus' ? 'Focus' : 'Short break') :
    seconds === 0 ? 'Time is up' : running ? 'Counting down' : hasElapsed ? 'Paused' : 'Ready';
  setTimerText('[data-clock]', display);
  const elapsed = 1 - Math.max(0, remainingMs) / Math.max(1, timerDuration(timer));
  for (const bar of document.querySelectorAll('[data-timer-bar]')) {
    bar.style.transform = `scaleX(${elapsed.toFixed(4)})`;
    bar.classList.toggle('running', running);
  }
  setTimerText('[data-clock-phase]', label);
  setTimerText('[data-timer="start"]', running ? 'Pause' : hasElapsed && seconds ? 'Resume' : 'Start');
  setTimerText('[data-timer="mode"]', timer.mode === 'timer' ? 'Use Pomodoro' : 'Use timer');
  const fields = document.querySelector('[data-timer-fields]');
  if (fields) {
    fields.hidden = timer.mode === 'pomodoro';
    for (const input of fields.querySelectorAll('input')) input.disabled = running;
  }
  const modeButton = document.querySelector('[data-timer="mode"]');
  if (modeButton) modeButton.disabled = running;

  document.querySelector('#floating-clock').hidden =
    Boolean(document.querySelector('.timer-panel')) || (!running && !hasElapsed && timer.phase !== 'rest');
}

document.addEventListener('input', event => {
  const fields = event.target.closest('[data-timer-fields]');
  if (!fields || timer.mode !== 'timer' || timer.endsAt !== null) return;
  const {total, invalid} = readTimerInputs(fields);
  if (invalid || total === timer.customSeconds) return;
  timer = newTimer('timer', total);
  saveTimer();
  updatePomodoroDisplay();
});

document.addEventListener('click', event => {
  const action = event.target.closest('[data-timer]')?.dataset.timer;
  if (!action) return;
  const wasRunning = timer.endsAt !== null;
  updatePomodoroDisplay();
  if (action === 'reset') {
    timer = newTimer(timer.mode, timer.customSeconds);
    syncTimerInputs();
  } else if (action === 'mode') {
    timer = newTimer(timer.mode === 'timer' ? 'pomodoro' : 'timer', timer.customSeconds);
    syncTimerInputs();
  } else if (timer.endsAt !== null) {
    timer.remainingMs = Math.min(timerDuration(timer), Math.max(1, timer.endsAt - Date.now()));
    timer.endsAt = null;
  } else if (!wasRunning) {
    const fields = document.querySelector('[data-timer-fields]:not([hidden])');
    const invalid = fields && readTimerInputs(fields).invalid;
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    prepareTimerAlert();
    timer.remainingMs ||= timerDuration(timer);
    timer.endsAt = Date.now() + timer.remainingMs;
  }
  saveTimer();
  updatePomodoroDisplay();
});

window.addEventListener('storage', event => {
  if (event.key !== timerKey) return;
  timer = readTimer();
  syncTimerInputs();
  updatePomodoroDisplay();
});
setInterval(updatePomodoroDisplay, 250);
