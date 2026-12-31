/** Junta cena, câmera e atores. Só lê snapshots; nenhuma regra de jogo mora aqui. */
import * as THREE from 'three';
import { MAX_SHOTS, PITCH, PLAYER_FEET } from '../shared/constants';
import { H, PlayerMode, SHOTS_AT, SHOT_STRIDE, type InputState, type SaveData, type SimEvent } from '../shared/protocol';
import { MOON_BASE, SPAWN, isMoon, isWater, terrainHeight } from '../shared/worldgen';
import { Actors } from './actors';
import { City } from './city';
import { Effects } from './effects';
import { Environment } from './environment';
import { Hero } from './hero';
import { Horizon } from './horizon';
import { shared } from './kit';
import { ThreatViews } from './threats';
import { Orbit } from './orbit';
import { Rubble } from './rubble';

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY = {
  low: { pixelRatio: 0.8, shadows: 0, particles: 900, radius: 3, detail: 45, horizon: 18 },
  medium: { pixelRatio: 1, shadows: 2048, particles: 2000, radius: 3, detail: 52, horizon: 28 },
  high: { pixelRatio: 1.5, shadows: 4096, particles: 3200, radius: 5, detail: 90, horizon: 38 },
} as const;

/** O domo geodésico da base lunar: vidro quase invisível e a armação. */
function moonDome() {
  const group = new THREE.Group();
  const shell = new THREE.IcosahedronGeometry(100, 3);
  const edges = new THREE.EdgesGeometry(shell);
  const all = edges.getAttribute('position') as THREE.BufferAttribute;
  const top: number[] = [];
  for (let n = 0; n < all.count; n += 2) {
    if (all.getY(n) < 0 || all.getY(n + 1) < 0) continue;
    for (const k of [n, n + 1]) top.push(all.getX(k), all.getY(k), all.getZ(k));
  }
  const frame = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
  group.add(new THREE.LineSegments(frame, new THREE.LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.55 })));
  group.add(new THREE.Mesh(new THREE.SphereGeometry(99.5, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x6fb8ff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false })));
  group.position.set(MOON_BASE.x, 0, MOON_BASE.z);
  group.visible = false;
  return group;
}

export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.5, 1500);
  private environment: Environment;
  private effects: Effects;
  private scorches: { mesh: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>; age: number }[];
  private scorch = 0;
  private scorchWait = 0;
  private rubble: Rubble;
  private city!: City;
  private horizon!: Horizon;
  private actors!: Actors;
  private hero: Hero;
  private playerPos = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  private focus = new THREE.Vector3();
  private distance = 7;
  /** Velocidade suavizada: a diferença para a real empurra a câmera para trás. */
  private trail = new THREE.Vector3();
  private lag = new THREE.Vector3();
  private lift = 1.1;
  /** Só para inspeção em desenvolvimento: gira a câmera em volta do herói. */
  peek = 0;
  private baseRadius = 4;
  private ray = new THREE.Ray();
  /** Direção da mira, atualizada a cada quadro. */
  readonly aim = new THREE.Vector3(0, 0, -1);
  private eye = new THREE.Vector3();
  readonly orbit = new Orbit();
  private dome = moonDome();
  private beams: THREE.Mesh[] = [];
  private beamEnd = new THREE.Vector3();
  private beamFrom = new THREE.Vector3();
  private shots!: THREE.InstancedMesh;
  private threats!: ThreatViews;
  private shotMatrix = new THREE.Matrix4();
  private shotColor = new THREE.Color();

  private constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.environment = new Environment(this.scene, this.renderer);
    this.effects = new Effects(this.scene);
    this.rubble = new Rubble(this.scene);
    this.hero = new Hero(this.scene);
    this.shots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_SHOTS);
    this.shots.setColorAt(0, this.shotColor.set(0xffffff));
    this.shots.count = 0;
    this.shots.frustumCulled = false;
    this.scene.add(this.shots, this.dome);
    this.threats = new ThreatViews(this.scene);
    const mark = new THREE.CircleGeometry(0.16, 9);
    this.scorches = Array.from({ length: 160 }, () => {
      const mesh = new THREE.Mesh(mark, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, age: 0 };
    });
    // Dois feixes por olho: núcleo claro e halo vermelho.
    const tube = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    for (const [color, opacity] of [[0xffe0c0, 1], [0xff2a12, 0.55]] as const) {
      for (let eye = 0; eye < 2; eye++) {
        const mesh = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        this.beams.push(mesh);
      }
    }
  }

  static async create(canvas: HTMLCanvasElement, seed: number, save: SaveData | null, quality: Quality, onProgress: (v: number) => Promise<void>) {
    const view = new GameView(canvas);
    view.city = new City(view.scene, seed, save);
    view.horizon = new Horizon(view.scene, seed, view.city);
    view.actors = new Actors(view.scene, seed);
    view.setQuality(quality);
    const start = save?.player ?? SPAWN;
    view.playerPos.set(start.x, start.y, start.z);
    await view.city.prime(view.playerPos, onProgress);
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
    this.city.radius = this.baseRadius = config.radius;
    this.city.detail = config.detail;
    this.horizon.radius = config.horizon;
    this.horizon.refresh();
    this.environment.setRange(config.horizon * PITCH);
    this.resize();
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.orbit.resize(width / height);
    this.effects.resize(height * this.renderer.getPixelRatio(), this.camera.fov);
  }

  apply(events: SimEvent[]) {
    for (const e of events) {
      if (e.t === 'broken') this.rubble.burst(this.city, e.block, this.city.break(e.block, e.ids), this.playerPos);
      else if (e.t === 'unbuilt') this.city.break(e.block, e.ids);
      else if (e.t === 'built') {
        this.city.restore(e.block, e.ids);
        this.rubble.clear(this.city, e.block, e.ids);
      }
      else if (e.t === 'propDown') this.city.propDown(e.block, e.index);
      else if (e.t === 'fx') this.effects.play(e.kind, e.x, e.y, e.z, e.s, this.playerPos.distanceTo(this.focus.set(e.x, e.y, e.z)), e.dir);
      else if (e.t === 'dent') this.actors.dent(e.car, e.lx, e.ly, e.lz, e.amount);
    }
  }

  /** Liga ou desliga a capa; devolve como ficou. */
  toggleCape(choice: boolean | null = !this.hero.wearsCape) {
    this.hero.setCape(choice);
    this.orbit.setCape(choice);
    return this.hero.wearsCape;
  }

  /** Projeta a posição de um pedestre na tela, para os balões de fala. */
  projectPed(i: number, snapshot: Float32Array, out: { x: number; y: number }): boolean {
    const p = this.actors.pedPosition(i, snapshot, this.focus);
    if (p.distanceTo(this.camera.position) > 32) return false;
    p.project(this.camera);
    out.x = (p.x * 0.5 + 0.5) * window.innerWidth;
    out.y = (-p.y * 0.5 + 0.5) * window.innerHeight;
    return p.z < 1;
  }

  /** Voo pelo espaço; devolve o destino quando o herói mergulha de volta. */
  renderOrbit(input: InputState | null, time: number, dt: number) {
    const landing = this.orbit.update(dt, input, time);
    this.renderer.render(this.orbit.scene, this.orbit.camera);
    return landing;
  }

  /** Carrega com folga os arredores do destino, atrás da tela branca. */
  preload(x: number, z: number) {
    this.city.update(this.focus.set(x, 1, z), 8);
    this.horizon.update(this.focus, 1);
  }

  private updateShots(s: Float32Array) {
    const colors = [0xff7a1f, 0x8a7660, 0xbfeeff, 0x7dff6a, 0xb46bff, 0xfff0a0, 0xa49c90, 0xffb04a];
    let n = 0;
    for (let i = 0; i < MAX_SHOTS; i++) {
      const at = SHOTS_AT + i * SHOT_STRIDE;
      const kind = s[at]!;
      if (kind < 0) continue;
      const radius = s[at + 4]!;
      this.shotMatrix.makeRotationY(s[at + 1]! + s[at + 3]!).scale(this.beamFrom.setScalar(radius)).setPosition(s[at + 1]!, s[at + 2]!, s[at + 3]!);
      this.shots.setMatrixAt(n, this.shotMatrix);
      this.shots.setColorAt(n, this.shotColor.setHex(colors[kind]!));
      n++;
      if (kind !== 1 && kind !== 6) this.effects.trail(s[at + 1]!, s[at + 2]!, s[at + 3]!, colors[kind]!, radius * 1.6);
    }
    this.shots.count = n;
    this.shots.instanceMatrix.needsUpdate = true;
    this.shots.instanceColor!.needsUpdate = true;
  }

  private updateBeams(s: Float32Array, time: number) {
    const active = s[H.beam] === 1;
    this.beamEnd.set(s[H.bx]!, s[H.by]!, s[H.bz]!);
    this.beams.forEach((mesh, i) => {
      mesh.visible = active;
      if (!active) return;
      this.hero.root.updateMatrixWorld(true);
      this.hero.eye(i % 2 ? 1 : -1, this.beamFrom);
      // Em primeira pessoa o raio sai um pouco abaixo da visão.
      if (!this.hero.root.visible) this.beamFrom.y -= 0.16;
      mesh.position.copy(this.beamFrom);
      mesh.lookAt(this.beamEnd);
      const width = (i < 2 ? 0.016 : 0.05) * (1 + Math.sin(time * 60 + i) * 0.18);
      mesh.scale.set(width, width, this.beamFrom.distanceTo(this.beamEnd));
    });
    if (active) {
      this.effects.trail(this.beamEnd.x, this.beamEnd.y, this.beamEnd.z, 0xff6a1f, 0.7);
      // Brasa e fumaça onde o raio encosta, e a marca que fica esfriando.
      this.scorchWait -= 1;
      if (this.scorchWait <= 0) {
        this.scorchWait = 2;
        this.effects.play('smoke', this.beamEnd.x, this.beamEnd.y, this.beamEnd.z, 0.5, 100);
        if (Math.random() < 0.4) this.effects.play('spark', this.beamEnd.x, this.beamEnd.y, this.beamEnd.z, 1, 100);
        const scorch = this.scorches[this.scorch++ % this.scorches.length]!;
        scorch.mesh.position.copy(this.beamEnd).addScaledVector(this.beamFrom.sub(this.beamEnd).normalize(), 0.06);
        scorch.mesh.lookAt(this.hero.root.position);
        scorch.mesh.visible = true;
        scorch.age = 0;
      }
    }
  }

  private cool(dt: number) {
    for (const s of this.scorches) {
      if (!s.mesh.visible) continue;
      s.age += dt;
      // De amarelo incandescente a fuligem.
      const heat = Math.max(0, 1 - s.age / 2.5);
      s.mesh.material.color.setRGB(0.05 + heat * 1.4, 0.03 + heat * heat * 0.7, 0.02 + heat * heat * 0.1);
      s.mesh.material.opacity = Math.min(0.9, Math.max(0, 14 - s.age) / 4);
      if (s.age > 14) s.mesh.visible = false;
    }
  }

  /** Clarão do golpe supremo, para a tela; zera depois de lido. */
  takeGlare() {
    const g = this.effects.glare;
    this.effects.glare = 0;
    return g;
  }

  render(s: Float32Array, yaw: number, pitch: number, time: number, dt: number, zoom = 1) {
    shared.time.value = time;
    this.playerPos.set(s[H.px]!, s[H.py]!, s[H.pz]!);
    this.velocity.set(s[H.vx]!, s[H.vy]!, s[H.vz]!);
    const mode = s[H.mode]! as PlayerMode;
    const holding = s[H.holding] === 1;
    const speed = this.velocity.length();
    this.hero.setForm(s[H.form]!);
    this.orbit.setForm(s[H.form]!);
    const size = this.hero.form.size;
    this.hero.update(this.playerPos, s[H.yaw]!, mode, this.velocity, holding, s[H.punch]!, time, dt);
    // Nadando, só o peito e a cabeça ficam fora da água.
    if (this.playerPos.y < 2 && isWater(this.playerPos.x, this.playerPos.z)) this.hero.root.position.y -= 1.05 * size;
    this.city.hour = s[H.hour]!;
    if (speed > 24) {
      // O rastro nasce atrás do herói para não encobri-lo.
      const turbo = s[H.turbo] === 1;
      // Caindo do céu em alta velocidade, o ar incandesce.
      const color = this.velocity.y < -70 && this.playerPos.y > 70 ? 0xff7a1f : turbo ? 0xffd23c : 0x35d8ff;
      const pieces = Math.min(12, Math.ceil(speed / 14));
      for (let n = 0; n < pieces; n++) {
        const back = (1.6 + n * speed * dt / pieces) / speed;
        this.effects.trail(this.playerPos.x - this.velocity.x * back, this.playerPos.y - this.velocity.y * back, this.playerPos.z - this.velocity.z * back, color, turbo ? 0.4 : 0.22);
      }
    }
    // Do alto enxerga-se mais quarteirões detalhados e a névoa recua.
    this.city.radius = this.baseRadius + Math.max(0, Math.min(1, Math.floor((this.playerPos.y - 8) / 30)));
    const reach = this.horizon.radius * PITCH;
    this.environment.setRange(reach + Math.min(2200, Math.max(0, this.playerPos.y - 40) * 6), dt);
    this.city.update(this.playerPos, speed > 90 ? 4 : speed > 30 ? 2 : 1);
    this.horizon.update(this.playerPos, dt);
    this.updateBeams(s, time);
    this.cool(dt);
    this.updateShots(s);
    this.threats.update(s, time, dt);
    this.actors.update(s, this.camera.position, time, dt, this.aim);

    // Câmera em terceira pessoa sobre o ombro.
    this.aim.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const fov = 68 + Math.min(26, Math.max(0, speed - 16) * 0.3);
    const far = this.playerPos.y > 120 ? 7000 : this.environment.range + 200;
    if (this.camera.far !== far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    if (Math.abs(this.camera.fov - fov) > 0.1) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }
    const wanted = (holding ? 11 : mode === PlayerMode.Flying ? 8.5 + Math.min(3, speed * 0.025) : 6.5) * zoom * (1 + (size - 1) * 0.85);
    this.trail.lerp(this.velocity, Math.min(1, dt * 3.5));
    this.lag.subVectors(this.trail, this.velocity).multiplyScalar(0.07).clampLength(0, 2.4 * Math.min(1, zoom));
    this.lift += ((holding ? 2.2 : 1.1) - this.lift) * Math.min(1, dt * 5);
    this.distance += (wanted - this.distance) * Math.min(1, dt * 4);
    // Sem distância nenhuma, a câmera vai para os olhos do herói.
    const first = zoom === 0 && this.distance < 0.9;
    this.hero.root.visible = !first;
    const near = first ? 0.12 : 0.5;
    if (this.camera.near !== near) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
    if (first) this.eye.set(this.playerPos.x, this.playerPos.y - PLAYER_FEET + 1.87 * size, this.playerPos.z).addScaledVector(this.aim, 0.2);
    else {
      const side = Math.min(1, this.distance / 4);
      const shoulder = (holding ? 1.8 : 0.9) * side * size;
      const pivot = this.focus.set(this.playerPos.x - Math.cos(yaw) * shoulder, this.playerPos.y + this.lift + (size - 1) * 1.7, this.playerPos.z + Math.sin(yaw) * shoulder);
      this.ray.origin.copy(pivot);
      this.ray.direction.copy(this.aim).negate();
      const free = Math.max(0.6, this.city.raycast(this.ray, this.distance) - 0.3);
      this.eye.copy(pivot).addScaledVector(this.ray.direction, free);
      // Só atrasa em campo aberto, para nunca atravessar uma parede.
      if (free >= this.distance - 0.5) this.eye.add(this.lag);
    }
    this.eye.y = Math.max(terrainHeight(this.eye.x, this.eye.z) + 0.7, this.eye.y);
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.eye.x + this.aim.x, this.eye.y + this.aim.y, this.eye.z + this.aim.z);
    const shake = this.effects.shake;
    this.camera.position.x += (Math.random() - 0.5) * shake * 0.5;
    this.camera.position.y += (Math.random() - 0.5) * shake * 0.5;

    if (this.peek) {
      this.focus.subVectors(this.camera.position, this.playerPos).applyAxisAngle(this.camera.up, this.peek);
      this.camera.position.addVectors(this.playerPos, this.focus);
      this.camera.lookAt(this.playerPos.x, this.playerPos.y + 0.3, this.playerPos.z);
    }

    this.effects.update(dt, (x, z) => Math.hypot(x - this.playerPos.x, z - this.playerPos.z));
    this.rubble.update(dt);
    const moon = isMoon(Math.floor(this.playerPos.z / PITCH));
    this.dome.visible = moon;
    this.environment.follow(this.playerPos, this.camera.position, time, s[H.hour]!, moon);
    this.renderer.render(this.scene, this.camera);
  }
}
