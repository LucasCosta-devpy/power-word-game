/** Partículas, ondas de choque, crateras e clarões. Tudo em pools fixos. */
import * as THREE from 'three';
import { CATACLYSM_RADIUS } from '../shared/constants';
import { FORMS, FormId } from '../shared/forms';
import type { FxKind } from '../shared/protocol';
import { craterTexture } from './textures';

const MAX_PARTICLES = 3200;
const UP = new THREE.Vector3(0, 1, 0);

interface Emit {
  count: number; color: number; size: number; life: number; speed: number;
  gravity?: number; up?: number; spread?: number; grow?: number; alpha?: number;
  /** Velocidade somada a todas as partículas. */
  push?: { x: number; y: number; z: number };
}

class Particles {
  private position = new Float32Array(MAX_PARTICLES * 3);
  private color = new Float32Array(MAX_PARTICLES * 3);
  private size = new Float32Array(MAX_PARTICLES);
  private alpha = new Float32Array(MAX_PARTICLES);
  private velocity = new Float32Array(MAX_PARTICLES * 3);
  private life = new Float32Array(MAX_PARTICLES);
  private maxLife = new Float32Array(MAX_PARTICLES);
  private gravity = new Float32Array(MAX_PARTICLES);
  private grow = new Float32Array(MAX_PARTICLES);
  private opacity = new Float32Array(MAX_PARTICLES);
  private cursor = 0;
  limit = MAX_PARTICLES;
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private tint = new THREE.Color();

  constructor(scene: THREE.Scene, blending: THREE.Blending) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.color, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending,
      uniforms: { scale: { value: 600 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        uniform float scale; varying vec3 c; varying float a;
        void main(){
          c = color; a = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(256.0, size * scale / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 c; varying float a;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(c, a * smoothstep(0.5, 0.15, d));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x: number, y: number, z: number, o: Emit) {
    this.tint.setHex(o.color);
    for (let n = 0; n < o.count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.limit;
      const spread = o.spread ?? 0.5;
      this.position[i * 3] = x + (Math.random() - 0.5) * spread;
      this.position[i * 3 + 1] = y + (Math.random() - 0.5) * spread;
      this.position[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const v = o.speed * (0.35 + Math.random() * 0.65);
      this.velocity[i * 3] = Math.sin(phi) * Math.cos(theta) * v + (o.push?.x ?? 0);
      this.velocity[i * 3 + 1] = Math.cos(phi) * v + (o.up ?? 0) + (o.push?.y ?? 0);
      this.velocity[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * v + (o.push?.z ?? 0);
      const shade = 0.82 + Math.random() * 0.36;
      this.color[i * 3] = this.tint.r * shade;
      this.color[i * 3 + 1] = this.tint.g * shade;
      this.color[i * 3 + 2] = this.tint.b * shade;
      this.size[i] = o.size * (0.6 + Math.random() * 0.8);
      this.life[i] = this.maxLife[i] = o.life * (0.6 + Math.random() * 0.8);
      this.gravity[i] = o.gravity ?? 0;
      this.grow[i] = o.grow ?? 0;
      this.opacity[i] = o.alpha ?? 1;
    }
  }

  update(dt: number) {
    const drag = Math.exp(-1.8 * dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i]! <= 0) { this.alpha[i] = 0; continue; }
      this.life[i]! -= dt;
      const k = i * 3;
      this.velocity[k + 1]! -= this.gravity[i]! * dt;
      this.velocity[k]! *= drag;
      this.velocity[k + 2]! *= drag;
      if (!this.gravity[i]) this.velocity[k + 1]! *= drag;
      this.position[k]! += this.velocity[k]! * dt;
      this.position[k + 1]! = Math.max(0.05, this.position[k + 1]! + this.velocity[k + 1]! * dt);
      this.position[k + 2]! += this.velocity[k + 2]! * dt;
      this.size[i]! += this.grow[i]! * dt;
      this.alpha[i] = Math.max(0, Math.min(1, (this.life[i]! / this.maxLife[i]!) * 1.6)) * this.opacity[i]!;
    }
    const g = this.points.geometry;
    for (const name of ['position', 'color', 'size', 'alpha']) g.getAttribute(name).needsUpdate = true;
  }
}

export class Effects {
  private soft: Particles;
  private glow: Particles;
  private rings: { mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; life: number; size: number }[] = [];
  private ring = 0;
  private craters: THREE.InstancedMesh;
  private crater = 0;
  private arms: { mesh: THREE.Group; tube: THREE.Mesh; fist: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; life: number }[] = [];
  private armCursor = 0;
  private span = new THREE.Vector3();
  /** Manchas de sangue no chão. */
  private stains: THREE.InstancedMesh;
  private stainCount = 0;
  private flash = new THREE.PointLight(0xffa040, 0, 60, 1.6);
  /** Intensidade do tremor de câmera. */
  shake = 0;
  /** Clarão na tela inteira (0 a 1), consumido por quem desenha a interface. */
  glare = 0;
  private dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private pillar: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private meteor: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshBasicMaterial>;
  /** Golpe supremo em andamento: o aviso e depois a explosão. */
  private omen: { x: number; z: number; form: number; time: number } | null = null;
  private blast: { x: number; z: number; form: number; time: number } | null = null;

  constructor(scene: THREE.Scene) {
    this.soft = new Particles(scene, THREE.NormalBlending);
    this.glow = new Particles(scene, THREE.AdditiveBlending);
    const geometry = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xfff2d0, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, life: 0, size: 1 });
    }
    this.craters = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: craterTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      60,
    );
    this.craters.count = 0;
    this.craters.frustumCulled = false;
    this.stains = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 11).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x5c070b, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
      160,
    );
    this.stains.count = 0;
    this.stains.frustumCulled = false;
    scene.add(this.stains);
    const sleeve = new THREE.MeshLambertMaterial({ color: 0xd9318a });
    const glove = new THREE.MeshLambertMaterial({ color: 0xffd23c });
    const tubeShape = new THREE.CylinderGeometry(0.11, 0.11, 1, 8).translate(0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Group();
      const tube = new THREE.Mesh(tubeShape, sleeve);
      const fist = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), glove);
      mesh.add(tube, fist);
      mesh.visible = false;
      scene.add(mesh);
      this.arms.push({ mesh, tube, fist, from: new THREE.Vector3(), to: new THREE.Vector3(), life: 0 });
    }
    const light = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), light());
    this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0), light());
    this.meteor = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffb060, fog: false }));
    for (const m of [this.dome, this.pillar, this.meteor]) {
      m.visible = false;
      m.frustumCulled = false;
    }
    scene.add(this.craters, this.flash, this.dome, this.pillar, this.meteor);
  }

  /** Uma poça e alguns respingos. */
  private stain(x: number, y: number, z: number, size: number) {
    const m = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      const s = i ? size * (0.12 + Math.random() * 0.22) : size;
      const reach = i ? size * (1 + Math.random() * 1.4) : 0;
      const a = Math.random() * Math.PI * 2;
      m.makeScale(s, 1, s * (0.6 + Math.random() * 0.5));
      m.setPosition(x + Math.cos(a) * reach, Math.max(0.03, y + 0.02) + Math.random() * 0.012, z + Math.sin(a) * reach);
      this.stains.setMatrixAt(this.stainCount++ % 160, m);
    }
    this.stains.count = Math.min(this.stainCount, 160);
    this.stains.instanceMatrix.needsUpdate = true;
  }

  /** Braço elástico: um tubo grosso que vai até o alvo e volta. */
  private reach(x: number, y: number, z: number, to: { x: number; y: number; z: number }) {
    const arm = this.arms[this.armCursor++ % this.arms.length]!;
    arm.from.set(x, y - 0.45, z);
    arm.to.set(to.x, to.y, to.z);
    arm.life = 0.34;
    arm.mesh.visible = true;
  }

  private animateArms(dt: number) {
    for (const arm of this.arms) {
      if (arm.life <= 0) continue;
      arm.life -= dt;
      arm.mesh.visible = arm.life > 0;
      const out = Math.sin(Math.PI * Math.max(0, 1 - arm.life / 0.34));
      const d = this.span.subVectors(arm.to, arm.from);
      const length = Math.max(0.01, d.length() * out);
      arm.mesh.position.copy(arm.from);
      arm.mesh.quaternion.setFromUnitVectors(UP, d.normalize());
      arm.tube.scale.set(1, length, 1);
      arm.fist.position.y = length;
    }
  }

  private falls(form: number) {
    return form === FormId.Brasa || form === FormId.Basalto;
  }

  /** O que antecede o golpe: um facho do céu e, nos avatares de fogo e pedra, o meteoro. */
  private animateOmen(dt: number) {
    const o = this.omen;
    this.pillar.visible = !!o;
    this.meteor.visible = !!o && this.falls(o.form);
    if (!o) return;
    o.time += dt;
    const t = Math.min(1, o.time / 1.4);
    const color = FORMS[o.form]!.color;
    this.pillar.position.set(o.x, 0, o.z);
    this.pillar.scale.set(0.4 + t * 4, 260, 0.4 + t * 4);
    this.pillar.material.color.setHex(color);
    this.pillar.material.opacity = 0.2 + t * 0.6;
    if (this.meteor.visible) {
      this.meteor.position.set(o.x + (1 - t) * 60, 4 + (1 - t * t) * 190, o.z - (1 - t) * 40);
      this.meteor.scale.setScalar(7);
      this.meteor.rotation.set(o.time * 5, o.time * 3, 0);
      this.glow.emit(this.meteor.position.x, this.meteor.position.y, this.meteor.position.z, { count: 14, color: 0xff6a1a, size: 7, life: 0.5, speed: 6, spread: 6 });
    }
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * 26;
      this.glow.emit(o.x + Math.cos(a) * r, 0.5, o.z + Math.sin(a) * r, { count: 1, color, size: 1.1, life: 0.9, speed: 0.2, up: 9 + Math.random() * 12 });
    }
    if (o.time > 1.6) this.omen = null;
  }

  /** A onda que se abre, o cogumelo de poeira e o que é próprio de cada avatar. */
  private animateBlast(dt: number, distance: (x: number, z: number) => number) {
    const b = this.blast;
    this.dome.visible = !!b && b.time < 1.8;
    if (!b) return;
    b.time += dt;
    const reach = Math.min(1, b.time / 1.5);
    const radius = 4 + CATACLYSM_RADIUS * reach;
    const color = FORMS[b.form]!.color;
    this.dome.position.set(b.x, 0, b.z);
    this.dome.scale.set(radius, radius * 0.75, radius);
    this.dome.material.color.setHex(b.form === FormId.Umbra ? 0x6a2bd0 : color);
    this.dome.material.opacity = Math.max(0, 0.42 - b.time * 0.25);
    if (b.time < 1.6) {
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const [x, z] = [b.x + Math.cos(a) * radius, b.z + Math.sin(a) * radius];
        this.soft.emit(x, 1.5, z, { count: 1, color: 0xb9ac96, size: 7, life: 3.2, speed: 2, grow: 3, alpha: 0.6, push: { x: Math.cos(a) * 12, y: 2, z: Math.sin(a) * 12 } });
        this.glow.emit(x, 1, z, { count: 1, color, size: 3, life: 0.5, speed: 6 });
      }
    }
    // Coluna de fumaça e fogo no centro, com o chapéu do cogumelo.
    if (b.time < 2.4) {
      const h = 8 + b.time * 26;
      this.soft.emit(b.x, h * Math.random(), b.z, { count: 2, color: 0x4a423c, size: 9, life: 3.5, speed: 2, up: 5, grow: 3, spread: 8, alpha: 0.75 });
      this.soft.emit(b.x, h, b.z, { count: 3, color: 0x6a5a50, size: 11, life: 3, speed: 9, grow: 3, spread: 16, alpha: 0.7 });
      this.glow.emit(b.x, h * 0.8, b.z, { count: 3, color: 0xff7a1f, size: 8, life: 0.7, speed: 8, spread: 10 });
    }
    // Raios e cascalho conforme o avatar.
    const stormy = b.form === FormId.Faisca || b.form === FormId.Vortice;
    if (b.time < 2.5 && Math.random() < (stormy ? 0.5 : 0.08)) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      const [x, z] = [b.x + Math.cos(a) * r, b.z + Math.sin(a) * r];
      this.play(stormy ? 'lightning' : b.form === FormId.Nevasca ? 'ice' : 'fire', x, 1, z, 4, distance(x, z));
    }
    this.shake = Math.max(this.shake, Math.min(1.2, 90 / (30 + distance(b.x, b.z))) * Math.max(0, 1 - b.time / 3));
    if (b.time > 3.5) this.blast = null;
  }

  setLimit(n: number) {
    this.soft.limit = this.glow.limit = Math.min(MAX_PARTICLES, n);
  }

  resize(heightPx: number, fov: number) {
    const scale = heightPx / (2 * Math.tan((fov * Math.PI) / 360));
    this.soft.material.uniforms.scale!.value = scale;
    this.glow.material.uniforms.scale!.value = scale;
  }

  trail(x: number, y: number, z: number, color = 0x35d8ff, size = 0.22) {
    this.glow.emit(x, y, z, { count: 1, color, size, life: 0.3, speed: 0.4, spread: 0.35, alpha: 0.35 });
  }

  play(kind: FxKind, x: number, y: number, z: number, s: number, distance: number, dir?: { x: number; y: number; z: number }) {
    const shake = (v: number) => (this.shake = Math.min(1.2, this.shake + v * Math.max(0, 1 - distance / 60)));
    switch (kind) {
      case 'blood':
        this.soft.emit(x, y, z, { count: Math.ceil(16 * s), color: 0x8c0f14, size: 0.16, life: 0.7, speed: 2.2 * s, spread: 0.3, gravity: 16, alpha: 0.95 });
        this.stain(x, y - 0.6, z, 0.45 * s);
        break;
      case 'stretch':
        if (dir) this.reach(x, y, z, dir);
        break;
      case 'splash':
        this.glow.emit(x, y, z, { count: Math.ceil(8 * s), color: 0xbfe6ff, size: 0.24, life: 0.5, speed: 3.5 * s, spread: 0.5, gravity: 14 });
        break;
      case 'omen':
        // Em `s` vem o avatar.
        this.omen = { x, z, form: s, time: 0 };
        break;
      case 'nova':
        this.omen = null;
        this.blast = { x, z, form: s, time: 0 };
        this.glare = Math.max(this.glare, Math.max(0.25, 1 - distance / 220));
        this.flash.position.set(x, 14, z);
        this.flash.distance = 260;
        this.flash.intensity = 9000;
        this.glow.emit(x, 3, z, { count: 220, color: 0xffe0a0, size: 3, life: 1.2, speed: 45, gravity: 8, spread: 3 });
        this.play('crater', x, 0, z, 14, distance);
        break;
      case 'fire':
        this.glow.emit(x, y, z, { count: Math.ceil(16 * Math.min(s, 6)), color: 0xff6a1a, size: 0.9, life: 0.55, speed: s * 1.6, grow: 1.2, spread: 0.8 });
        this.glow.emit(x, y, z, { count: Math.ceil(6 * Math.min(s, 6)), color: 0xffd25a, size: 0.3, life: 0.7, speed: s * 2.2, gravity: 10 });
        if (s > 6) this.play('shockwave', x, y, z, s, distance);
        shake(Math.min(0.8, s * 0.06));
        break;
      case 'ice':
        this.soft.emit(x, y, z, { count: Math.ceil(8 * Math.min(s, 5)), color: 0xd8f4ff, size: 0.5, life: 0.9, speed: s * 1.1, gravity: 4, spread: s * 0.6, alpha: 0.85 });
        this.glow.emit(x, y, z, { count: 6, color: 0x8fdcff, size: 0.35, life: 0.6, speed: 3, spread: s });
        break;
      case 'zap':
      case 'lightning': {
        const from = kind === 'zap' ? { x, y, z } : { x: x + (Math.random() - 0.5) * 8, y: y + 55, z: z + (Math.random() - 0.5) * 8 };
        const to = kind === 'zap' && dir ? dir : { x, y, z };
        const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
        const steps = Math.min(80, Math.ceil(length * 2.2));
        let [ox, oy, oz] = [0, 0, 0];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const jitter = Math.sin(t * Math.PI) * 1.4;
          if (i % 4 === 0) [ox, oy, oz] = [(Math.random() - 0.5) * jitter, (Math.random() - 0.5) * jitter, (Math.random() - 0.5) * jitter];
          this.glow.emit(from.x + (to.x - from.x) * t + ox, from.y + (to.y - from.y) * t + oy, from.z + (to.z - from.z) * t + oz,
            { count: 1, color: kind === 'zap' ? 0xfff27a : 0xbfe4ff, size: kind === 'zap' ? 0.35 : 0.9, life: 0.18, speed: 0.2, spread: 0.05 });
        }
        this.glow.emit(to.x, to.y, to.z, { count: 16, color: 0xfff6c0, size: 0.3, life: 0.35, speed: 9, gravity: 10 });
        if (kind === 'lightning') {
          this.flash.position.set(x, y + 3, z);
          this.flash.intensity = 500;
          shake(0.7);
        }
        break;
      }
      case 'tornado':
        for (let i = 0; i < 9; i++) {
          const h = Math.random() * 14;
          const r = 1 + h * 0.34;
          const a = Math.random() * Math.PI * 2;
          this.soft.emit(x + Math.cos(a) * r, h, z + Math.sin(a) * r,
            { count: 1, color: i % 3 ? 0xc9d6d4 : 0x9a8f80, size: 0.8 + h * 0.12, life: 0.45, speed: 0.3, alpha: 0.55, push: { x: -Math.sin(a) * 16, y: 3, z: Math.cos(a) * 16 } });
        }
        break;
      case 'portal':
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * Math.PI * 2;
          this.glow.emit(x + Math.cos(a) * s * 0.9, y + Math.sin(i * 1.7) * s * 0.8, z + Math.sin(a) * s * 0.9, { count: 1, color: 0xbfa4ff, size: 0.45, life: 0.6, speed: 0.6, up: 2 });
        }
        this.flash.position.set(x, y + 1, z);
        this.flash.intensity = 120;
        break;
      case 'rock':
        this.soft.emit(x, y, z, { count: Math.ceil(9 * s), color: 0x7a6a58, size: 0.5, life: 1, speed: s * 2, gravity: 20, spread: s * 0.6 });
        this.soft.emit(x, y, z, { count: Math.ceil(5 * s), color: 0xbfb4a2, size: 1.2, life: 1.2, speed: s, grow: 2, alpha: 0.5 });
        shake(s * 0.12);
        break;
      case 'dark':
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = 3 + Math.random() * 5;
          const oy = (Math.random() - 0.5) * 6;
          this.glow.emit(x + Math.cos(a) * r, y + oy, z + Math.sin(a) * r, { count: 1, color: 0x9a4dff, size: 0.5, life: 0.4, speed: 0.1, push: { x: -Math.cos(a) * r * 2.4, y: -oy * 2.4, z: -Math.sin(a) * r * 2.4 } });
        }
        this.soft.emit(x, y, z, { count: 2, color: 0x1a0f2e, size: 3, life: 0.3, speed: 0.2, alpha: 0.85 });
        break;
      case 'boom':
        for (let i = 0; i < 70; i++) {
          const a = (i / 70) * Math.PI * 2;
          this.soft.emit(x, y, z, { count: 1, color: 0xf4f8ff, size: 1.6, life: 0.7, speed: 1, grow: 3, alpha: 0.6, push: { x: Math.cos(a) * 45, y: Math.sin(a * 3) * 4, z: Math.sin(a) * 45 } });
        }
        shake(0.9);
        break;
      case 'breath':
        for (let i = 0; i < 60; i++) {
          const v = 16 + Math.random() * 16;
          const jitter = () => (Math.random() - 0.5) * 9;
          this.soft.emit(x, y, z, { count: 1, color: 0xdff4ff, size: 0.5, life: 0.65, speed: 1, grow: 3.2, alpha: 0.5, push: { x: (dir?.x ?? 0) * v + jitter(), y: (dir?.y ?? 0) * v + jitter() * 0.5, z: (dir?.z ?? 1) * v + jitter() } });
        }
        shake(0.35);
        break;
      case 'dust':
        this.soft.emit(x, y, z, { count: Math.ceil(7 * s), color: 0xbfb4a2, size: 0.9, life: 1.3, speed: 3, grow: 1.8, spread: 2, alpha: 0.65 });
        break;
      case 'glass':
        this.soft.emit(x, y, z, { count: 26, color: 0xcfeeff, size: 0.18, life: 1.6, speed: 6, gravity: 18, spread: 2.4 });
        break;
      case 'spark':
        this.glow.emit(x, y, z, { count: 14, color: 0xffc247, size: 0.2, life: 0.5, speed: 10, gravity: 12 });
        break;
      case 'punch':
        this.glow.emit(x, y, z, { count: Math.ceil(10 * s), color: 0xffd27a, size: 0.35, life: 0.25, speed: 9, spread: 0.3 });
        shake(s * 0.1);
        break;
      case 'crash':
        this.glow.emit(x, y, z, { count: 18, color: 0xffb030, size: 0.22, life: 0.5, speed: 10, gravity: 14 });
        this.soft.emit(x, y, z, { count: 8, color: 0x9a948a, size: 0.8, life: 0.9, speed: 3, grow: 1.5, alpha: 0.6 });
        shake(s * 0.2);
        break;
      case 'smoke':
        this.soft.emit(x, y, z, { count: Math.ceil(2 * s), color: 0x2e2c2b, size: 0.9, life: 2.4, speed: 0.6, up: 2.6, grow: 1.1, alpha: 0.55 });
        break;
      case 'explosion':
        this.glow.emit(x, y + 0.5, z, { count: 90, color: 0xff7a1f, size: 1.5, life: 0.65, speed: s * 2.4, grow: 1.5, spread: 1 });
        this.glow.emit(x, y + 0.5, z, { count: 50, color: 0xffe28a, size: 0.3, life: 1, speed: s * 4, gravity: 16 });
        this.soft.emit(x, y + 1, z, { count: 45, color: 0x3a3430, size: 2, life: 2.6, speed: s, up: 3, grow: 2, alpha: 0.7 });
        this.flash.position.set(x, y + 2, z);
        this.flash.intensity = 400;
        shake(1);
        break;
      case 'collapse':
        this.soft.emit(x, 1.5, z, { count: Math.ceil(50 * s), color: 0xb3a999, size: 3, life: 3.4, speed: 9, grow: 2.4, spread: 12, alpha: 0.7 });
        shake(0.8);
        break;
      case 'shockwave': {
        const r = this.rings[this.ring]!;
        this.ring = (this.ring + 1) % this.rings.length;
        r.life = 0.55;
        r.size = Math.max(2, s);
        r.mesh.position.set(x, Math.max(0.1, y - 0.1), z);
        r.mesh.visible = true;
        this.soft.emit(x, Math.max(0.3, y), z, { count: Math.ceil(5 * s), color: 0xc7bba6, size: 1, life: 1.2, speed: s * 1.3, grow: 2, alpha: 0.55 });
        shake(s * 0.09);
        // Terra e pedrisco levantados em roda.
        for (let i = 0; i < Math.ceil(5 * s); i++) {
          const a = Math.random() * Math.PI * 2;
          this.soft.emit(x + Math.cos(a), 0.3, z + Math.sin(a), { count: 1, color: 0x7a6a58, size: 0.28, life: 1.1, speed: 1, gravity: 18, up: 4 + Math.random() * 6, push: { x: Math.cos(a) * s * 1.4, y: 0, z: Math.sin(a) * s * 1.4 } });
        }
        break;
      }
      case 'crater': {
        const m = new THREE.Matrix4().makeRotationY(Math.random() * Math.PI * 2);
        m.scale(new THREE.Vector3(s, 1, s)).setPosition(x, 0.03 + (this.crater % 10) * 0.001, z);
        this.craters.setMatrixAt(this.crater, m);
        this.crater = (this.crater + 1) % 60;
        this.craters.count = Math.max(this.craters.count, this.crater || 60);
        this.craters.instanceMatrix.needsUpdate = true;
        break;
      }
    }
  }

  update(dt: number, distance: (x: number, z: number) => number = () => 30) {
    this.animateOmen(dt);
    this.animateArms(dt);
    this.animateBlast(dt, distance);
    this.soft.update(dt);
    this.glow.update(dt);
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = 1 - r.life / 0.55;
      r.mesh.scale.setScalar(0.5 + t * r.size * 1.3);
      r.mesh.material.opacity = Math.max(0, 1 - t) * 0.8;
      r.mesh.visible = r.life > 0;
    }
    this.flash.intensity *= Math.exp(-(this.blast ? 3 : 9) * dt);
    if (!this.blast) this.flash.distance = 60;
    this.shake *= Math.exp(-5 * dt);
  }
}
