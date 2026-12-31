/** Partículas, ondas de choque, crateras e clarões. Tudo em pools fixos. */
import * as THREE from 'three';
import type { FxKind } from '../shared/protocol';
import { craterTexture } from './textures';

const MAX_PARTICLES = 3200;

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
  private flash = new THREE.PointLight(0xffa040, 0, 60, 1.6);
  /** Intensidade do tremor de câmera. */
  shake = 0;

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
    scene.add(this.craters, this.flash);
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

  update(dt: number) {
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
    this.flash.intensity *= Math.exp(-9 * dt);
    this.shake *= Math.exp(-5 * dt);
  }
}
