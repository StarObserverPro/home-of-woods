import type { EntryWarmup, WarmupPhase } from '../app/entry-warmup.ts';
import { mountTimberTheme } from './timber/mount.ts';

const SLIDES = ['morning-clearing', 'after-rain', 'golden-ridge'] as const;
const SLIDE_KEY = 'how-entry-slide';
const FIRST_ART_BUDGET_MS = 2500;
const SLIDE_DURATION_MS = 5600;
const PORTRAIT = '(max-width: 700px) and (orientation: portrait)';

const STAGES = {
  artwork: [0, 6, '正在进入山谷'],
  module: [6, 20, '正在进入山谷'],
  world: [20, 27, '正在读取进度'],
  campModels: [27, 47, '正在布置营地'],
  wildlifeModels: [47, 54, '正在布置营地'],
  terrain: [54, 62, '正在铺开山谷'],
  valley: [62, 69, '正在铺开山谷'],
  forest: [69, 76, '正在铺开山谷'],
  camp: [76, 83, '正在布置营地'],
  lighting: [83, 89, '山谷正在醒来'],
  spawn: [89, 92, '山谷正在醒来'],
  reflectionShaders: [92, 95, '山谷正在醒来'],
  sceneShaders: [95, 98, '山谷正在醒来'],
  frame: [98, 100, '正在绘制山谷'],
} as const;
type Stage = WarmupPhase | 'artwork' | 'module';

export interface EntryAttempt extends EntryWarmup {
  artwork: Promise<void>;
  loadModule(): Promise<void>;
  countdown(): Promise<void>;
  finish(): void;
  fail(message: string, retry: () => void): void;
  cancel(): void;
}

function startingSlide() {
  try {
    const saved = Number(localStorage.getItem(SLIDE_KEY));
    const index = Number.isInteger(saved) && saved >= 0 && saved < SLIDES.length ? saved : 0;
    localStorage.setItem(SLIDE_KEY, String((index + 1) % SLIDES.length));
    return index;
  } catch {
    return 0;
  }
}

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => { window.clearTimeout(timer); reject(signal.reason); };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function afterPaint(signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const clear = () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    };
    const done = () => { clear(); resolve(); };
    const cancel = () => { clear(); reject(signal.reason); };
    let frame = window.requestAnimationFrame(() => { frame = window.requestAnimationFrame(done); });
    // Hidden tabs can suspend animation-frame callbacks.
    const timer = window.setTimeout(done, 180);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

export function createEntryScreen(screen: HTMLElement) {
  const art = screen.querySelector<HTMLElement>('.entry-art')!;
  const label = screen.querySelector<HTMLElement>('[data-entry-status]')!;
  const value = screen.querySelector<HTMLElement>('[data-entry-value]')!;
  const bar = screen.querySelector<HTMLProgressElement>('progress')!;
  const error = screen.querySelector<HTMLElement>('.entry-error')!;
  const retryButton = screen.querySelector<HTMLButtonElement>('.entry-retry')!;

  return {
    begin(): EntryAttempt {
      const abort = new AbortController();
      const { signal } = abort;
      const portrait = matchMedia(PORTRAIT).matches;
      let stage: Stage = 'artwork';
      let rotating = true;
      let rotation = 0;
      let crossfade = 0;
      let index = startingSlide();

      if (!screen.isConnected) document.body.append(screen);
      art.replaceChildren();
      error.hidden = retryButton.hidden = true;
      retryButton.onclick = null;
      bar.hidden = value.hidden = false;
      const unmountTheme = mountTimberTheme(screen);

      function progress(fraction: number) {
        const [start, end] = STAGES[stage];
        const next = Math.floor(start + Math.max(0, Math.min(1, fraction)) * (end - start));
        bar.value = Math.max(bar.value, next);
        value.textContent = `${bar.value}%`;
      }
      async function showStage(next: Stage) {
        signal.throwIfAborted();
        stage = screen.dataset.entryPhase = next;
        label.textContent = STAGES[next][2];
        progress(0);
        await afterPaint(signal);
      }
      function queueSlide() {
        if (!rotating) return;
        rotation = window.setTimeout(() => {
          index = (index + 1) % SLIDES.length;
          void showSlide('low').then(queueSlide);
        }, SLIDE_DURATION_MS);
      }
      async function showSlide(priority: 'high' | 'low') {
        const image = new Image();
        image.alt = '';
        image.fetchPriority = priority;
        const suffix = portrait ? '-portrait' : '';
        image.src = `${import.meta.env.BASE_URL}assets/entry/${SLIDES[index]}${suffix}.webp`;
        try { await image.decode(); } catch { return; }
        if (!rotating || signal.aborted) return;
        const previous = art.lastElementChild;
        if (previous) image.className = 'entry-art-next';
        art.append(image);
        screen.dataset.entryArtwork = SLIDES[index];
        if (previous) crossfade = window.setTimeout(() => previous.remove(), 480);
      }
      function stopRotation() {
        rotating = false;
        window.clearTimeout(rotation);
      }
      function finish() {
        if (signal.aborted) return;
        stopRotation();
        window.clearTimeout(crossfade);
        abort.abort();
        retryButton.onclick = null;
        unmountTheme();
        screen.remove();
        art.replaceChildren();
        delete screen.dataset.entryArtwork;
      }

      screen.dataset.entryPhase = stage;
      label.textContent = STAGES.artwork[2];
      bar.value = 0;
      progress(0);
      const firstSlide = showSlide('high').then(queueSlide);
      const artwork = Promise.race([firstSlide, wait(FIRST_ART_BUDGET_MS, signal)]);

      return {
        signal,
        artwork,
        loadModule: () => showStage('module'),
        stage: showStage,
        progress,
        paint: () => afterPaint(signal),
        async countdown() {
          signal.throwIfAborted();
          stopRotation();
          screen.dataset.entryPhase = 'countdown';
          label.textContent = '即将进入山谷';
          bar.value = 100;
          const deadline = performance.now() + 3000;
          for (let seconds = 3; seconds > 0; seconds = Math.ceil((deadline - performance.now()) / 1000)) {
            value.textContent = `${seconds} 秒`;
            await wait(Math.max(0, deadline - performance.now() - (seconds - 1) * 1000), signal);
          }
        },
        fail(message, retry) {
          if (signal.aborted) return;
          stopRotation();
          screen.dataset.entryPhase = 'error';
          label.textContent = '山谷暂时没能打开';
          bar.hidden = value.hidden = true;
          error.textContent = stage==='frame'&&!import.meta.env.DEV ? '画面没能准备好，请重新进入。' : message;
          error.hidden = retryButton.hidden = false;
          retryButton.onclick = retry;
          retryButton.focus();
        },
        finish,
        cancel: finish,
      };
    },
  };
}

export type GameEntry = {
  screen: ReturnType<typeof createEntryScreen>;
  firstAttempt: EntryAttempt;
};
