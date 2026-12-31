/**
 * Vista do espaço: a Terra redonda, com continentes, nuvens, atmosfera e
 * estrelas. O herói sobrevoa o globo e escolhe onde descer.
 */
import * as THREE from 'three';
import { MACRO, PLAYER_FEET, blockCenter } from '../shared/constants';
import { clamp, lerp } from '../shared/math';
import { PlayerMode, type InputState } from '../shared/protocol';
import { createRng } from '../shared/rng';
import { THEMES } from '../shared/themes';
import { themeAt } from '../shared/worldgen';
import { cloudTexture, earthTexture } from './earth';
import { Hero } from './hero';

const R = 100;
/** [longitude, latitude] de cada cidade, na ordem de THEMES. */
const CITY_GEO: [number, number][] = [[-47, -16], [139.7, 35.7], [2.3, 48.8], [30, 29], [-74, 40.7]];
/** Macrorregião onde fica a cidade principal de cada país. */
const HOME = [0, 1, 2, 3, -1];
const RAD = Math.PI / 180;

const onSphere = (lon: number, lat: number, radius: number) =>
  new THREE.Vector3(Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.sin(lat * RAD), -Math.cos(lat * RAD) * Math.sin(lon * RAD)).multiplyScalar(radius);

function glow(radius: number, side: THREE.Side, color: number, fragment: string) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 48),
    new THREE.ShaderMaterial({
      side,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec3 n; varying vec3 v; void main(){ n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); v = -normalize(mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform vec3 color; varying vec3 n; varying vec3 v; void main(){ ${fragment} }`,
    }),
  );
}

export interface OrbitInfo {
  altitudeKm: number;
  /** País sob o herói (índice do mais próximo). */
  theme: number;
  canLand: boolean;
  labels: { text: string; x: number; y: number; visible: boolean; target: boolean }[];
}

export class Orbit {
  active = false;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.5, 4000);
  readonly info: OrbitInfo = { altitudeKm: 0, theme: 0, canLand: false, labels: THEMES.map((t) => ({ text: `${t.city}, ${t.country}`, x: 0, y: 0, visible: false, target: false })) };
  private globe = new THREE.Group();
  private clouds: THREE.Mesh;
  private holder = new THREE.Group();
  private lamp = new THREE.PointLight(0xfff0dc, 90, 22, 2);
  private hero: Hero;
  private lat = 0;
  private lon = 0;
  private height = 0;
  private age = 0;
  private origin = { x: 0, z: 0, theme: 0 };
  private velocity = new THREE.Vector3();

  constructor() {
    this.scene.background = new THREE.Color(0x02040b);

    const rng = createRng(5);
    const stars = new Float32Array(3000 * 3);
    for (let i = 0; i < 3000; i++) {
      const v = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize().multiplyScalar(1600);
      v.toArray(stars, i * 3);
    }
    const points = new THREE.BufferGeometry();
    points.setAttribute('position', new THREE.BufferAttribute(stars, 3));
    this.scene.add(new THREE.Points(points, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false })));

    const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 64), new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 0.82 }));
    this.globe.add(earth);
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.012, 72, 48), new THREE.MeshStandardMaterial({ map: cloudTexture(), transparent: true, depthWrite: false, roughness: 1 }));
    this.globe.add(this.clouds);
    const dot = new THREE.MeshBasicMaterial({ color: 0xffb03a });
    for (const [lon, lat] of CITY_GEO) {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), dot);
      marker.position.copy(onSphere(lon, lat, R * 1.015));
      this.globe.add(marker);
    }
    this.scene.add(this.globe);
    // Halo da atmosfera: por dentro do disco e além da borda.
    this.scene.add(glow(R * 1.016, THREE.FrontSide, 0x4aa8ff, 'float f = pow(1.0 - max(dot(n, v), 0.0), 2.6); gl_FragColor = vec4(color, f * 0.85);'));
    this.scene.add(glow(R * 1.07, THREE.BackSide, 0x3d8dff, 'float f = clamp(-dot(n, v) / 0.36, 0.0, 1.0); gl_FragColor = vec4(color, f * f * 0.9);'));

    const sun = new THREE.DirectionalLight(0xfff4e0, 2.9);
    sun.position.set(-0.5, 0.55, 1);
    // Luz própria do herói, curta o bastante para não alcançar o planeta.
    this.scene.add(sun, new THREE.AmbientLight(0x6f86b8, 0.55), this.lamp);

    this.hero = new Hero(this.holder);
    this.scene.add(this.holder);
  }

  /** O avatar acompanha o herói também no espaço. */
  setForm(id: number) {
    this.hero.setForm(id);
    // No globo o herói tem sempre o mesmo tamanho.
    this.hero.root.scale.setScalar(1);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Sai da atmosfera sobre o país em que o herói estava. */
  enter(x: number, z: number) {
    this.active = true;
    this.origin = { x, z, theme: themeAt(x, z) };
    [this.lon, this.lat] = CITY_GEO[this.origin.theme]!;
    this.height = 0;
    this.age = 0;
  }

  private nearest() {
    const here = onSphere(this.lon, this.lat, 1);
    let best = 0;
    let angle = Infinity;
    CITY_GEO.forEach(([lon, lat], i) => {
      const a = here.angleTo(onSphere(lon, lat, 1));
      if (a < angle) { angle = a; best = i; }
    });
    return best;
  }

  /** Avança o voo orbital. Devolve o ponto do mundo quando o herói mergulha de volta. */
  update(dt: number, input: InputState | null, time: number): { x: number; z: number } | null {
    this.age += dt;
    const moveX = input?.moveX ?? 0;
    const moveZ = input?.moveZ ?? 0;
    const rise = Number(input?.up ?? false) - Number(input?.down ?? false);
    this.height = clamp(this.height + rise * dt * (input?.sprint ? 0.9 : 0.4), 0, 1);
    const speed = lerp(16, 48, this.height) * (input?.sprint ? 2.6 : 1);
    this.lat = clamp(this.lat + moveZ * speed * dt, -78, 78);
    this.lon = ((this.lon + (moveX * speed * dt) / Math.cos(this.lat * RAD) + 540) % 360) - 180;

    this.globe.rotation.set(this.lat * RAD, -Math.PI / 2 - this.lon * RAD, 0, 'XYZ');
    this.clouds.rotation.y = time * 0.004;

    // Perto: olhando o horizonte curvo. Longe: o planeta inteiro.
    const t = this.height * this.height * (3 - 2 * this.height);
    const c = this.camera;
    c.position.set(0, lerp(-58, 0, t), lerp(116, 340, t));
    const a = (Math.PI / 2) * t;
    c.up.set(0, Math.sin(a), Math.cos(a));
    c.lookAt(0, lerp(52, 0, t), lerp(84, 0, t));
    c.updateMatrixWorld();

    // O herói flutua um pouco à frente da câmera.
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion);
    this.holder.position.copy(c.position).addScaledVector(forward, 9).addScaledVector(up, -3.4 + Math.sin(time * 1.4) * 0.06);
    this.lamp.position.copy(c.position).addScaledVector(forward, 4).addScaledVector(up, 1.5);
    this.holder.quaternion.copy(c.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    const moving = moveX !== 0 || moveZ !== 0;
    this.velocity.set(0, rise * 6, moving ? (input?.sprint ? 45 : 22) : 0);
    this.hero.update(new THREE.Vector3(0, PLAYER_FEET, 0), Math.atan2(-moveX, Math.max(0.01, moveZ)) * (moving ? 0.5 : 0), PlayerMode.Flying, this.velocity, false, 0, time, dt);

    const theme = this.nearest();
    this.info.theme = theme;
    this.info.altitudeKm = Math.round((160 + this.height * this.height * 20000) / 10) * 10;
    this.info.canLand = this.height <= 0.001 && this.age > 1;
    this.globe.updateMatrixWorld();
    CITY_GEO.forEach(([lon, lat], i) => {
      const p = onSphere(lon, lat, R * 1.02).applyMatrix4(this.globe.matrixWorld);
      // Só rotula o que está no lado visível do planeta.
      const facing = p.clone().normalize().dot(c.position.clone().sub(p).normalize()) > 0.08;
      p.project(c);
      const label = this.info.labels[i]!;
      label.visible = facing && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
      label.x = (p.x * 0.5 + 0.5) * window.innerWidth;
      label.y = (-p.y * 0.5 + 0.5) * window.innerHeight;
      label.target = i === theme;
    });

    if (!(this.info.canLand && input?.down)) return null;
    this.active = false;
    if (theme === this.origin.theme) return { x: this.origin.x, z: this.origin.z };
    return { x: blockCenter(HOME[theme]! * MACRO), z: blockCenter(0) + 14 };
  }
}
