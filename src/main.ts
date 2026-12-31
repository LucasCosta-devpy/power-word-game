import * as THREE from 'three';
import { Sfx } from './audio/audio';
import { Input } from './input/input';
import { GameView, type Quality } from './render/view';
import { readSave, writeSave } from './save/storage';
import { DEFAULT_SEED, DT } from './shared/constants';
import { lerp, lerpAngle } from './shared/math';
import {
  CAR_STRIDE, DEBRIS_STRIDE, H, PED_STRIDE, PROP_STRIDE, snapshotLayout,
  type FromWorker, type SaveData, type SimEvent, type ToWorker,
} from './shared/protocol';
import { generateWorld } from './shared/worldgen';
import { Hud } from './ui/hud';
import './style.css';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const input = new Input(canvas);
const sfx = new Sfx();
const hud = new Hud();

const settings = {
  quality: (localStorage.getItem('quality') as Quality | null) ?? 'medium',
  volume: Number(localStorage.getItem('volume') ?? 0.6),
};

let worker: Worker;
let view: GameView;
let layout: ReturnType<typeof snapshotLayout>;
let prev: Float32Array | null = null;
let curr: Float32Array | null = null;
let blended: Float32Array;
let receivedAt = 0;
let interval = DT;
let playing = false;
const events: SimEvent[] = [];

const send = (msg: ToWorker, transfer: Transferable[] = []) => worker.postMessage(msg, transfer);

/** Interpola entre os dois últimos snapshots para o movimento ficar suave em qualquer FPS. */
function blend(a: Float32Array, b: Float32Array, t: number) {
  blended.set(b);
  const mix = (from: number, count: number) => {
    // Saltos grandes (teleporte, escombro reciclado) não são interpolados.
    if (Math.abs(a[from]! - b[from]!) > 6 || Math.abs(a[from + 1]! - b[from + 1]!) > 6 || Math.abs(a[from + 2]! - b[from + 2]!) > 6) return;
    for (let i = from; i < from + count; i++) blended[i] = lerp(a[i]!, b[i]!, t);
  };
  const mixQuat = (from: number) => {
    const sign = a[from]! * b[from]! + a[from + 1]! * b[from + 1]! + a[from + 2]! * b[from + 2]! + a[from + 3]! * b[from + 3]! < 0 ? -1 : 1;
    for (let i = from; i < from + 4; i++) blended[i] = lerp(a[i]! * sign, b[i]!, t);
  };
  mix(H.px, 3);
  blended[H.yaw] = lerpAngle(a[H.yaw]!, b[H.yaw]!, t);
  for (let at = layout.carsAt; at < layout.pedsAt; at += CAR_STRIDE) { mix(at, 3); mixQuat(at + 3); }
  for (let at = layout.pedsAt; at < layout.propsAt; at += PED_STRIDE) { mix(at, 3); blended[at + 3] = lerpAngle(a[at + 3]!, b[at + 3]!, t); }
  for (let at = layout.propsAt; at < layout.debrisAt; at += PROP_STRIDE) if (a[at] === 1 && b[at] === 1) { mix(at + 1, 3); mixQuat(at + 4); }
  for (let at = layout.debrisAt; at < layout.length; at += DEBRIS_STRIDE) if (a[at] === b[at] && b[at]! >= 0) { mix(at + 1, 3); mixQuat(at + 4); }
  return blended;
}

function setLoading(value: number, label: string) {
  $('loading-fill').style.width = `${Math.round(value * 100)}%`;
  $('loading-label').textContent = label;
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r));

async function load(save: SaveData | null) {
  $('menu-buttons').hidden = true;
  $('loading').hidden = false;
  setLoading(0.02, 'Iniciando a simulação…');
  const seed = save?.seed ?? DEFAULT_SEED;
  const def = generateWorld(seed);
  layout = snapshotLayout(def.cars.length, def.peds.length, def.props.length);
  blended = new Float32Array(layout.length);

  let simProgress = 0;
  let renderProgress = 0;
  const report = () => setLoading(0.05 + simProgress * 0.55 + renderProgress * 0.4, 'Construindo a cidade…');

  worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });
  const ready = new Promise<void>((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message || 'falha ao iniciar o worker'));
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.t === 'progress') { simProgress = data.value; report(); }
      else if (data.t === 'ready') resolve();
      else if (data.t === 'snapshot') {
        const now = performance.now();
        interval = Math.min(0.1, Math.max(DT, (now - receivedAt) / 1000));
        receivedAt = now;
        const old = prev;
        prev = curr;
        curr = new Float32Array(data.buffer);
        if (old) send({ t: 'buffer', buffer: old.buffer as ArrayBuffer }, [old.buffer]);
        events.push(...data.events);
      } else if (data.t === 'save') {
        void writeSave(data.data).catch(() => hud.toast('Não foi possível salvar neste navegador.'));
      } else if (data.t === 'error') {
        reject(new Error(data.message));
        fail(data.message);
      }
    };
  });
  send({ t: 'init', seed, save });
  view = await GameView.create(canvas, def, async (v) => { renderProgress = v; report(); await nextFrame(); });
  await ready;
  view.setQuality(settings.quality);
  setLoading(1, 'Pronto!');
  if (save) input.yaw = Math.PI;
}

function fail(message: string) {
  $('menu').hidden = false;
  $('loading').hidden = false;
  setLoading(0, `Erro: ${message}`);
}

function lockPointer() {
  // O navegador pode recusar o travamento logo após sair dele; basta clicar de novo.
  void Promise.resolve(canvas.requestPointerLock()).catch(() => {});
}

function resume() {
  $('menu').hidden = true;
  $('pause').hidden = true;
  $('tutorial').hidden = true;
  hud.show(true);
  playing = true;
  input.enabled = true;
  sfx.start();
  sfx.setVolume(settings.volume);
  send({ t: 'pause', paused: false });
  lockPointer();
}

function pause() {
  if (!playing) return;
  playing = false;
  input.enabled = false;
  input.clear();
  send({ t: 'pause', paused: true });
  send({ t: 'save' });
  sfx.suspend();
  $('pause').hidden = false;
}

async function start(save: SaveData | null) {
  sfx.start();
  try {
    await load(save);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return;
  }
  requestAnimationFrame(frame);
  if (save) resume();
  else {
    $('menu').hidden = true;
    $('tutorial').hidden = false;
  }
}

let last = performance.now();
let time = 0;
let fps = 60;
let perfTimer = 0;

function frame(now: number) {
  requestAnimationFrame(frame);
  const elapsed = (now - last) / 1000;
  const dt = Math.min(0.1, elapsed);
  last = now;
  if (elapsed > 0) fps = lerp(fps, 1 / elapsed, 0.05);
  if (!curr) return;
  if (playing) time += dt;

  for (const e of events) {
    if (e.t === 'say') hud.say(e.ped, e.text, time);
    else if (e.t === 'toast') hud.toast(e.text);
    else if (e.t === 'fx') sfx.play(e.kind, Math.hypot(e.x - curr[H.px]!, e.y - curr[H.py]!, e.z - curr[H.pz]!));
  }
  view.apply(events);
  events.length = 0;

  const s = prev ? blend(prev, curr, Math.min(1, (performance.now() - receivedAt) / 1000 / interval)) : curr;
  view.render(s, input.yaw, input.pitch, time, playing ? dt : 0);
  if (playing) send({ t: 'input', input: input.read(view.camera.position, view.aim) });

  hud.update(s);
  hud.updateBubbles(time, (ped, out) => view.projectPed(ped, s, out));
  sfx.setWind(Math.hypot(s[H.vx]!, s[H.vy]!, s[H.vz]!));
  perfTimer += dt;
  if (perfTimer > 0.25) {
    perfTimer = 0;
    const info = view.renderer.info;
    hud.updatePerf({ fps, frameMs: 1000 / fps, simMs: s[H.simMs]!, calls: info.render.calls, triangles: info.render.triangles, debris: s[H.debris]! });
  }
}

// ---------- Menus ----------

function bindSettings() {
  for (const select of document.querySelectorAll<HTMLSelectElement>('select.quality')) {
    select.value = settings.quality;
    select.addEventListener('change', () => {
      settings.quality = select.value as Quality;
      localStorage.setItem('quality', select.value);
      document.querySelectorAll<HTMLSelectElement>('select.quality').forEach((s) => (s.value = select.value));
      view?.setQuality(settings.quality);
    });
  }
  const volume = $<HTMLInputElement>('volume');
  volume.value = String(settings.volume);
  volume.addEventListener('input', () => {
    settings.volume = Number(volume.value);
    localStorage.setItem('volume', volume.value);
    sfx.setVolume(settings.volume);
  });
}

const toggleFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen();
};

async function boot() {
  bindSettings();
  const save = await readSave();
  const newGame = $('btn-play');
  const resumeGame = $('btn-continue');
  resumeGame.hidden = !save;
  newGame.textContent = save ? 'NOVO JOGO' : 'JOGAR';
  newGame.addEventListener('click', () => void start(null), { once: true });
  resumeGame.addEventListener('click', () => void start(save), { once: true });
  $('menu-buttons').hidden = false;

  $('btn-start').addEventListener('click', resume);
  $('btn-resume').addEventListener('click', resume);
  $('btn-save').addEventListener('click', () => { send({ t: 'save' }); hud.toast('Jogo salvo.'); });
  $('btn-help').addEventListener('click', () => { $('pause').hidden = true; $('tutorial').hidden = false; });
  $('btn-fullscreen').addEventListener('click', toggleFullscreen);
  $('btn-restart').addEventListener('click', () => {
    if (!confirm('Começar um novo jogo? O salvamento atual será substituído.')) return;
    sessionStorage.setItem('new-game', '1');
    location.reload();
  });
  if (sessionStorage.getItem('new-game')) {
    sessionStorage.removeItem('new-game');
    void start(null);
  }

  window.addEventListener('resize', () => view?.resize());
  canvas.addEventListener('click', () => { if (playing) lockPointer(); });
  let locked = false;
  document.addEventListener('pointerlockchange', () => {
    const now = document.pointerLockElement === canvas;
    if (locked && !now) pause();
    locked = now;
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP') hud.togglePerf();
    // Com o ponteiro travado, o próprio navegador usa o Esc para soltá-lo.
    if (e.code === 'Escape' && playing && !document.pointerLockElement) pause();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  setInterval(() => { if (playing) send({ t: 'save' }); }, 10_000);
}

if (import.meta.env.DEV) {
  Object.assign(window, {
    __game: {
      look: (yaw: number, pitch: number) => { input.yaw = yaw; input.pitch = pitch; },
      teleport: (x: number, y: number, z: number) => send({ t: 'debug', teleport: new THREE.Vector3(x, y, z) }),
      state: () => curr && { x: curr[H.px]!, y: curr[H.py]!, z: curr[H.pz]!, mode: curr[H.mode]!, holding: curr[H.holding]!, debris: curr[H.debris]!, simMs: curr[H.simMs]!, fps, yaw: input.yaw },
    },
  });
}

void boot();
