import * as THREE from 'three';
import { Sfx } from './audio/audio';
import { Input, lockPointer } from './input/input';
import { GameView, type Quality } from './render/view';
import { readSave, writeSave } from './save/storage';
import { DEFAULT_SEED, DT, MAX_CARS, MAX_PEDS, SPACE_ALT, blockIndex } from './shared/constants';
import { lerp, lerpAngle } from './shared/math';
import {
  ANIMALS_AT, ANIMAL_STRIDE, CARS_AT, CAR_STRIDE, DEBRIS_AT, DEBRIS_STRIDE, FALLEN_AT, FALLEN_STRIDE, H,
  PEDS_AT, PedState, PED_STRIDE, SHOTS_AT, SHOT_STRIDE, SNAPSHOT_LENGTH, THREATS_AT, THREAT_STRIDE, emptyInput, type FromWorker, type SaveData, type SimEvent, type ToWorker,
} from './shared/protocol';
import { MissionId } from './shared/missions';
import { findPerson, fullName } from './shared/society';
import { isCity, isMoon } from './shared/worldgen';
import { Hud } from './ui/hud';
import { WorldMap } from './ui/map';
import './style.css';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const input = new Input(canvas);
const sfx = new Sfx();
const hud = new Hud();
const map = new WorldMap();

const settings = {
  quality: (localStorage.getItem('quality') as Quality | null) ?? 'medium',
  volume: Number(localStorage.getItem('volume') ?? 0.6),
  // Vozes e rua começam desligadas: quem quiser liga no menu de pausa.
  sound: localStorage.getItem('sound') !== 'off',
  voices: localStorage.getItem('voices') === 'on',
  ambient: localStorage.getItem('ambient') === 'on',
  violence: localStorage.getItem('violence') !== 'off',
};

let worker: Worker;
let view: GameView;
let prev: Float32Array | null = null;
let curr: Float32Array | null = null;
const blended = new Float32Array(SNAPSHOT_LENGTH);
let receivedAt = 0;
let interval = DT;
let playing = false;
const events: SimEvent[] = [];
/** Mergulho de volta do espaço: destino e tempo já decorrido. */
let diving: { x: number; z: number; time: number } | null = null;
let flash = 0;
/** O clarão atual é de explosão, não da saída da atmosfera. */
let blinded = false;
let seed = DEFAULT_SEED;
/** Ser vivo na mira e ficha aberta. */
let aimed: { target: 'ped' | 'animal'; slot: number } | null = null;
let inspecting = false;
let askTimer = 0;
const probe = new THREE.Vector3();

/** Acha quem está mais perto do centro da tela, até uns 25 m. */
function findAimed(s: Float32Array) {
  let best: typeof aimed = null;
  let bestScore = 0.09;
  const camera = view.camera.position;
  const consider = (target: 'ped' | 'animal', slot: number, x: number, y: number, z: number) => {
    probe.set(x, y, z).sub(camera);
    const distance = probe.length();
    if (distance > 30 || distance < 0.5) return;
    const angle = probe.angleTo(view.aim) + distance * 0.0007;
    if (angle < bestScore) { bestScore = angle; best = { target, slot }; }
  };
  for (let at = PEDS_AT, i = 0; at < ANIMALS_AT; at += PED_STRIDE, i++) if (s[at]) consider('ped', i, s[at + 1]!, 1.2, s[at + 3]!);
  for (let at = ANIMALS_AT, i = 0; at < FALLEN_AT; at += ANIMAL_STRIDE, i++) if (s[at]) consider('animal', i, s[at + 2]!, s[at + 3]! + 0.3, s[at + 4]!);
  return best as typeof aimed;
}

function updateInspection(s: Float32Array, dt: number) {
  const found = findAimed(s);
  if (found) aimed = found;
  let text: string | null = null;
  const at = found?.target === 'ped' ? PEDS_AT + found.slot * PED_STRIDE : 0;
  if (at && s[at]) {
    const person = findPerson(seed, s[at + 6]!);
    if (person) text = `${fullName(person)}, ${person.age}${inspecting ? '' : ' · I'}`;
  }
  const screen = { x: 0, y: 0 };
  if (text && view.projectPed(found!.slot, s, screen)) hud.updateTag(text, screen.x, screen.y - 6);
  else hud.updateTag(null);
  askTimer -= dt;
  if (inspecting && aimed && askTimer <= 0) {
    askTimer = 0.5;
    send({ t: 'inspect', ...aimed });
  }
}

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
  // Só interpola a vaga que continua com o mesmo dono nos dois quadros.
  for (let at = CARS_AT; at < CARS_AT + MAX_CARS * CAR_STRIDE; at += CAR_STRIDE) if (a[at] === b[at] && b[at]) { mix(at + 3, 3); mixQuat(at + 6); }
  for (let at = PEDS_AT; at < ANIMALS_AT; at += PED_STRIDE) if (a[at] === b[at] && b[at]) { mix(at + 1, 3); blended[at + 4] = lerpAngle(a[at + 4]!, b[at + 4]!, t); }
  for (let at = ANIMALS_AT; at < FALLEN_AT; at += ANIMAL_STRIDE) if (a[at] === b[at] && b[at]) { mix(at + 2, 3); blended[at + 5] = lerpAngle(a[at + 5]!, b[at + 5]!, t); }
  for (let at = FALLEN_AT; at < DEBRIS_AT; at += FALLEN_STRIDE) if (a[at] === b[at] && b[at]! >= 0) { mix(at + 1, 3); mixQuat(at + 4); }
  for (let at = SHOTS_AT; at < THREATS_AT; at += SHOT_STRIDE) if (a[at] === b[at] && b[at]! >= 0) mix(at + 1, 3);
  for (let at = THREATS_AT; at < SNAPSHOT_LENGTH; at += THREAT_STRIDE) if (a[at] === b[at] && b[at]) { mix(at + 2, 3); blended[at + 5] = lerpAngle(a[at + 5]!, b[at + 5]!, t); }
  for (let at = DEBRIS_AT; at < SHOTS_AT; at += DEBRIS_STRIDE) if (a[at] === b[at] && b[at]! >= 0) { mix(at + 1, 3); mixQuat(at + 4); }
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
  seed = save?.seed ?? DEFAULT_SEED;

  let simProgress = 0;
  let renderProgress = 0;
  const report = () => setLoading(0.05 + simProgress * 0.45 + renderProgress * 0.5, 'Construindo o mundo…');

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
  void ready.then(() => send({ t: 'violence', on: settings.violence }));
  view = await GameView.create(canvas, seed, save, settings.quality, async (v) => { renderProgress = v; report(); await nextFrame(); });
  await ready;
  const cape = localStorage.getItem('cape');
  if (cape) view.toggleCape(cape === 'on');
  setLoading(1, 'Pronto!');
  if (save) input.yaw = Math.PI;
}

function fail(message: string) {
  $('menu').hidden = false;
  $('loading').hidden = false;
  setLoading(0, `Erro: ${message}`);
}


function resume() {
  $('menu').hidden = true;
  $('pause').hidden = true;
  $('tutorial').hidden = true;
  hud.show(true);
  playing = true;
  input.enabled = true;
  sfx.configure(settings);
  sfx.start();
  sfx.setVolume(settings.volume);
  send({ t: 'pause', paused: false });
  void lockPointer(canvas);
}

function pause() {
  if (!playing) return;
  playing = false;
  input.enabled = false;
  input.clear();
  // Devolve o mouse ao computador.
  if (document.pointerLockElement) document.exitPointerLock();
  send({ t: 'pause', paused: true });
  send({ t: 'save' });
  sfx.suspend();
  $('pause').hidden = false;
}

async function start(save: SaveData | null) {
  sfx.configure(settings);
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
    if (e.t === 'say') {
      hud.say(e.ped, e.text, time);
      const at = PEDS_AT + e.ped * PED_STRIDE;
      sfx.say(e.text, e.voice, curr[at + 1]!, curr[at + 3]!);
    } else if (e.t === 'toast') hud.toast(e.text);
    else if (e.t === 'card') hud.showCard(e.card);
    else if (e.t === 'news') hud.news(e.text);
    else if (e.t === 'incidents') map.events = e.list;
    else if (e.t === 'fx') sfx.play(e.kind, e.x, e.y, e.z);
    else if (e.t === 'sound') sfx.animal(e.kind, e.x, e.y, e.z);
  }
  view.apply(events);
  events.length = 0;

  const s = prev ? blend(prev, curr, Math.min(1, (performance.now() - receivedAt) / 1000 / interval)) : curr;
  const keys = playing ? input.read(view.camera.position, view.aim) : null;
  flash = Math.max(0, flash - dt * 0.9);
  const glare = view.takeGlare();
  if (glare > 0) { flash = glare; blinded = true; }
  if (flash === 0) blinded = false;

  // Acima da atmosfera o jogo troca para o globo; a simulação só mantém o herói pairando.
  if (playing && !view.orbit.active && !diving && s[H.py]! >= SPACE_ALT) {
    view.orbit.enter(s[H.px]!, s[H.pz]!);
    flash = 1;
  }
  if (view.orbit.active) {
    const landing = view.renderOrbit(keys, time, playing ? dt : 0);
    if (playing) send({ t: 'input', input: emptyInput() });
    if (landing) {
      diving = { ...landing, time: 0 };
      // Na Lua o herói chega baixo, já sobre o domo.
      send({ t: 'travel', to: { x: landing.x, y: isMoon(blockIndex(landing.z)) ? 130 : SPACE_ALT - 100, z: landing.z } });
      input.pitch = -0.75;
      input.yaw = Math.PI;
    }
    hud.updateOrbit(view.orbit.active ? view.orbit.info : null);
    sfx.silence();
  } else {
    view.render(s, input.yaw, input.pitch, time, playing ? dt : 0, input.zoom);
    if (playing && keys) send({ t: 'input', input: diving ? emptyInput() : keys });
    hud.updateOrbit(null);
  }
  if (diving) {
    diving.time += dt;
    view.preload(diving.x, diving.z);
    flash = 1;
    const arrived = Math.hypot(s[H.px]! - diving.x, s[H.pz]! - diving.z) < 30;
    if (arrived && diving.time > 1.2) diving = null;
  }
  // Escurece aos poucos na saída da atmosfera e clareia na reentrada.
  const leaving = view.orbit.active ? 0 : THREE.MathUtils.smoothstep(s[H.py]!, SPACE_ALT - 40, SPACE_ALT) * (diving ? 0 : 1);
  const moonTrip = view.orbit.active ? THREE.MathUtils.smoothstep(view.orbit.info.lunar, 0.6, 1) : 0;
  const arriving = view.orbit.active ? Math.max(THREE.MathUtils.smoothstep(view.orbit.info.dive, 0.6, 1), moonTrip) : 0;
  const skyward = diving ? !isMoon(blockIndex(diving.z)) : arriving > 0 && moonTrip === 0;
  $('fade').style.background = blinded ? '#fff1d6' : skyward ? '#dcebfa' : '#04081a';
  $('fade').style.opacity = String(Math.max(flash, leaving, arriving));
  if (view.orbit.active) return;

  hud.update(s);
  // Primeiro o nome na mira: os balões se afastam dele.
  updateInspection(s, dt);
  hud.updateBubbles(time, (ped, out) => view.projectPed(ped, s, out));
  const [x, z] = [s[H.px]!, s[H.pz]!];
  hud.updateWorld(x, z, input.yaw);
  hud.updateStatus(s[H.hour]!, s[H.fame]!);
  hud.updateForm(s[H.form]!);
  hud.updateStory(s, time, input.yaw);
  map.update(s, input.yaw, dt);
  let people = 0;
  let panic = 0;
  for (let at = PEDS_AT; at < ANIMALS_AT; at += PED_STRIDE) {
    if (!s[at]) continue;
    const d = Math.hypot(s[at + 1]! - x, s[at + 3]! - z);
    const state = s[at + 5]!;
    if (state === PedState.Flee || state === PedState.Cower) { if (d < 35) panic++; }
    else if (d < 18) people++;
  }
  const camera = view.camera.position;
  hud.updateFlight(Math.hypot(s[H.vx]!, s[H.vy]!, s[H.vz]!), s[H.py]! - 1, s[H.turbo] === 1);
  sfx.update(s, { x: camera.x, y: camera.y, z: camera.z, yaw: input.yaw }, { city: isCity(blockIndex(x), blockIndex(z)), people, panic });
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
  const violence = $<HTMLInputElement>('violence');
  violence.checked = settings.violence;
  violence.addEventListener('change', () => {
    settings.violence = violence.checked;
    localStorage.setItem('violence', violence.checked ? 'on' : 'off');
    send({ t: 'violence', on: settings.violence });
  });
  const volume = $<HTMLInputElement>('volume');
  volume.value = String(settings.volume);
  volume.addEventListener('input', () => {
    settings.volume = Number(volume.value);
    localStorage.setItem('volume', volume.value);
    sfx.setVolume(settings.volume);
  });
  for (const key of ['sound', 'voices', 'ambient'] as const) {
    const box = $<HTMLInputElement>(key);
    box.checked = settings[key];
    box.addEventListener('change', () => {
      settings[key] = box.checked;
      localStorage.setItem(key, box.checked ? 'on' : 'off');
      sfx.configure(settings);
    });
  }
}

const toggleFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen();
};

function showSettings() {
  $('btn-speed').textContent = `Velocidade ×${input.boost}`;
}

function changeSpeed() {
  hud.toast(`Velocidade de voo e corrida ×${input.cycleBoost()}`);
  hud.updateSpeed(input.boost);
  showSettings();
}

function toggleCape() {
  if (!view) return;
  const on = view.toggleCape();
  localStorage.setItem('cape', on ? 'on' : 'off');
  $<HTMLInputElement>('cape').checked = on;
  hud.toast(on ? 'Capa colocada' : 'Capa retirada');
}

async function boot() {
  bindSettings();
  hud.buildAvatars();
  hud.buildMissions();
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
  $('btn-speed').addEventListener('click', changeSpeed);
  $<HTMLInputElement>('cape').checked = localStorage.getItem('cape') !== 'off';
  $('cape').addEventListener('change', toggleCape);
  showSettings();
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
  canvas.addEventListener('click', () => { if (playing) void lockPointer(canvas); });
  let locked = false;
  document.addEventListener('pointerlockchange', () => {
    const now = document.pointerLockElement === canvas;
    if (locked && !now) pause();
    locked = now;
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP') hud.togglePerf();
    if (e.code === 'KeyZ' && playing) changeSpeed();
    if (e.code === 'KeyK' && playing) toggleCape();
    // J cala tudo na hora, sem abrir o menu.
    if (e.code === 'KeyJ' && playing) {
      const box = $<HTMLInputElement>('sound');
      box.click();
      if (box.checked) sfx.start();
      hud.toast(box.checked ? 'Som ligado' : 'Som desligado');
    }
    if (e.code === 'Tab' && playing) {
      e.preventDefault();
      map.toggle();
    }
    if (e.code === 'KeyH' && playing) $('commands').hidden = !$('commands').hidden;
    if (e.code === 'KeyT' && playing) {
      $('avatars').hidden = !$('avatars').hidden;
      $('missions').hidden = true;
    }
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (digit && playing && !view.orbit.active) {
      const index = (Number(digit[1]) + 9) % 10;
      if (!$('missions').hidden) {
        send({ t: 'mission', id: index });
        $('missions').hidden = true;
      } else if (index < 10) {
        send({ t: 'form', id: index });
        $('avatars').hidden = true;
      }
    }
    if (e.code === 'KeyM' && playing) {
      $('missions').hidden = !$('missions').hidden;
      $('avatars').hidden = true;
    }
    if (e.code === 'KeyN' && playing && !$('missions').hidden) {
      send({ t: 'mission', id: MissionId.Gangues });
      $('missions').hidden = true;
    }
    if (e.code === 'KeyX' && playing && !$('missions').hidden) {
      send({ t: 'mission', id: -1 });
      $('missions').hidden = true;
    }
    if (e.code === 'KeyI' && playing) {
      inspecting = !inspecting;
      $('card').hidden = !inspecting;
      askTimer = 0;
      if (inspecting) $('card').replaceChildren(document.createTextNode('Mire em uma pessoa ou animal.'));
    }
    // Com o ponteiro travado, o próprio navegador usa o Esc para soltá-lo.
    if (e.code === 'Escape' && playing && !document.pointerLockElement) pause();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  // Trocar de janela (Alt+Tab, outro programa) também pausa e solta o mouse.
  window.addEventListener('blur', pause);
  setInterval(() => { if (playing) send({ t: 'save' }); }, 10_000);
}

if (import.meta.env.DEV) {
  Object.assign(window, {
    __game: {
      look: (yaw: number, pitch: number) => { input.yaw = yaw; input.pitch = pitch; },
      teleport: (x: number, y: number, z: number) => send({ t: 'debug', teleport: new THREE.Vector3(x, y, z) }),
      orbit: () => view.orbit.active && { theme: view.orbit.info.theme, km: view.orbit.info.altitudeKm, canLand: view.orbit.info.canLand },
      zoom: (steps: number) => input.zoomBy(steps),
      peek: (angle: number) => (view.peek = angle),
      form: (id: number) => send({ t: 'form', id }),
      mission: (id: number) => send({ t: 'mission', id }),
      threats: () => {
        const out: { kind: number; x: number; y: number; z: number; hp: number }[] = [];
        for (let at = THREATS_AT; curr && at < SNAPSHOT_LENGTH; at += THREAT_STRIDE) if (curr[at]) out.push({ kind: curr[at + 1]!, x: curr[at + 2]!, y: curr[at + 3]!, z: curr[at + 4]!, hp: curr[at + 6]! });
        return out;
      },
      people: () => Array.from({ length: MAX_PEDS }, (_, i) => PEDS_AT + i * PED_STRIDE).filter((at) => curr && curr[at]).map((at) => ({ x: curr![at + 1]!, y: curr![at + 2]!, z: curr![at + 3]!, state: curr![at + 5]! })),
      state: () => curr && { x: curr[H.px]!, y: curr[H.py]!, z: curr[H.pz]!, mode: curr[H.mode]!, holding: curr[H.holding]!, debris: curr[H.debris]!, simMs: curr[H.simMs]!, fps, yaw: input.yaw },
    },
  });
}

void boot();
