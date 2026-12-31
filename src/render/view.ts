/** Junta cena, câmera e atores. Só lê snapshots; nenhuma regra de jogo mora aqui. */
import * as THREE from 'three';
import { H, PlayerMode, type SimEvent } from '../shared/protocol';
import type { WorldDef } from '../shared/worldgen';
import { Actors } from './actors';
import { City } from './city';
import { Effects } from './effects';
import { Environment } from './environment';
import { Hero } from './hero';

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY = {
  low: { pixelRatio: 0.8, shadows: 0, particles: 900 },
  medium: { pixelRatio: 1.25, shadows: 2048, particles: 2000 },
  high: { pixelRatio: 2, shadows: 4096, particles: 3200 },
} as const;

export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.3, 1200);
  private environment: Environment;
  private effects: Effects;
  private city!: City;
  private actors!: Actors;
  private hero: Hero;
  private playerPos = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private distance = 7;
  private ray = new THREE.Ray();
  /** Direção da mira, atualizada a cada quadro. */
  readonly aim = new THREE.Vector3(0, 0, -1);
  private eye = new THREE.Vector3();

  private constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.environment = new Environment(this.scene, this.renderer);
    this.effects = new Effects(this.scene);
    this.hero = new Hero(this.scene);
  }

  static async create(canvas: HTMLCanvasElement, def: WorldDef, onProgress: (v: number) => Promise<void>) {
    const view = new GameView(canvas);
    view.city = await City.create(view.scene, def, onProgress);
    view.actors = new Actors(view.scene, def, view.city.colors);
    return view;
  }

  setQuality(q: Quality) {
    const config = QUALITY[q];
    this.renderer.setPixelRatio(q === 'low' ? config.pixelRatio : Math.min(window.devicePixelRatio, config.pixelRatio));
    const sun = this.environment.sun;
    const shadows = config.shadows > 0;
    this.renderer.shadowMap.enabled = shadows;
    sun.castShadow = shadows;
    if (shadows && sun.shadow.mapSize.x !== config.shadows) {
      sun.shadow.mapSize.set(config.shadows, config.shadows);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) m.needsUpdate = true;
    });
    this.effects.setLimit(config.particles);
    this.resize();
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.effects.resize(height * this.renderer.getPixelRatio(), this.camera.fov);
  }

  apply(events: SimEvent[]) {
    for (const e of events) {
      if (e.t === 'broken') this.city.break(e.ids);
      else if (e.t === 'fx') this.effects.play(e.kind, e.x, e.y, e.z, e.s, this.playerPos.distanceTo(this.focus.set(e.x, e.y, e.z)));
      else if (e.t === 'dent') this.actors.dent(e.car, e.lx, e.ly, e.lz, e.amount);
      else if (e.t === 'burnt') this.actors.burn(e.car);
    }
  }

  /** Projeta a posição de um pedestre na tela, para os balões de fala. */
  projectPed(i: number, snapshot: Float32Array, out: { x: number; y: number }): boolean {
    const p = this.actors.pedPosition(i, snapshot, this.focus);
    if (p.distanceTo(this.camera.position) > 45) return false;
    p.project(this.camera);
    out.x = (p.x * 0.5 + 0.5) * window.innerWidth;
    out.y = (-p.y * 0.5 + 0.5) * window.innerHeight;
    return p.z < 1;
  }

  render(s: Float32Array, yaw: number, pitch: number, time: number, dt: number) {
    this.city.flush();
    this.playerPos.set(s[H.px]!, s[H.py]!, s[H.pz]!);
    this.velocity.set(s[H.vx]!, s[H.vy]!, s[H.vz]!);
    const mode = s[H.mode]! as PlayerMode;
    const holding = s[H.holding] === 1;
    const speed = this.velocity.length();
    this.hero.update(this.playerPos, s[H.yaw]!, mode, this.velocity, holding, s[H.punch]!, time, dt);
    if (speed > 24) {
      // O rastro nasce atrás do herói para não encobri-lo.
      const back = 1.6 / speed;
      this.effects.trail(this.playerPos.x - this.velocity.x * back, this.playerPos.y - this.velocity.y * back, this.playerPos.z - this.velocity.z * back);
    }
    this.actors.update(s, time, dt);

    // Câmera em terceira pessoa sobre o ombro.
    this.aim.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const fov = 68 + Math.min(18, Math.max(0, speed - 16) * 0.55);
    if (Math.abs(this.camera.fov - fov) > 0.1) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }
    const wanted = holding ? 11 : mode === PlayerMode.Flying ? 8.5 : 6.5;
    this.distance += (wanted - this.distance) * Math.min(1, dt * 4);
    const shoulder = holding ? 1.8 : 0.9;
    const pivot = this.focus.set(this.playerPos.x - Math.cos(yaw) * shoulder, this.playerPos.y + (holding ? 2.2 : 1.1), this.playerPos.z + Math.sin(yaw) * shoulder);
    this.ray.origin.copy(pivot);
    this.ray.direction.copy(this.aim).negate();
    const free = Math.max(1.2, this.city.raycast(this.ray, this.distance) - 0.3);
    this.eye.copy(pivot).addScaledVector(this.ray.direction, free);
    this.eye.y = Math.max(0.4, this.eye.y);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.eye.x + this.aim.x, this.eye.y + this.aim.y, this.eye.z + this.aim.z);
    const shake = this.effects.shake;
    this.camera.position.x += (Math.random() - 0.5) * shake * 0.5;
    this.camera.position.y += (Math.random() - 0.5) * shake * 0.5;

    this.effects.update(dt);
    this.environment.follow(this.playerPos);
    this.renderer.render(this.scene, this.camera);
  }
}
