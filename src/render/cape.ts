/**
 * Capa de tecido: uma grade de pontos ligados (integração de Verlet) que sente
 * gravidade, vento e rajadas, presa aos ombros e sem atravessar o corpo.
 * Os pontos vivem em eixos do mundo, relativos aos ombros: assim a capa se
 * atrasa nas curvas e nas freadas sem explodir em alta velocidade.
 */
import * as THREE from 'three';

const COLS = 9;
const ROWS = 13;
const COUNT = COLS * ROWS;
const STEP = 1 / 90;
const MAX_WIND = 34;
const ANCHOR = new THREE.Vector3(0, 1.56, -0.18);

interface Link { a: number; b: number; rest: number; stiffness: number }

export class Cape {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private rest: THREE.Vector3[] = [];
  private pos = new Float32Array(COUNT * 3);
  private prev = new Float32Array(COUNT * 3);
  private pins = new Float32Array(COLS * 3);
  private links: Link[] = [];
  private tether = new Float32Array(COUNT);
  private origin = new THREE.Vector3();
  private inverse = new THREE.Matrix4();
  private body = new THREE.Matrix4();
  private point = new THREE.Vector3();
  private scale = 0;
  private clock = 0;
  private wind = new THREE.Vector3();
  /** Para onde apontam as costas, no mundo: o ar descola o tecido para lá. */
  private back = new THREE.Vector3();
  private floor = 0;

  constructor() {
    const color: number[] = [];
    const index: number[] = [];
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const u = c / (COLS - 1) - 0.5;
        const width = 0.56 + 0.42 * t;
        // Nos ombros a capa abraça o corpo; embaixo cai reta, com pregas leves.
        const wrap = 0.09 * (4 * u * u) * (1 - t) * (1 - t);
        this.rest.push(new THREE.Vector3(u * width, 1.575 - t * 1.34, -0.185 + wrap - Math.sin(u * Math.PI * 4) * 0.025 * t));
        const shade = 1 - (r === ROWS - 1 ? 0.3 : 0.12 * t);
        color.push(shade, shade, shade);
        if (r && c) {
          const i = r * COLS + c;
          index.push(i - COLS - 1, i - 1, i, i - COLS - 1, i, i - COLS);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.setIndex(index);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.72, side: THREE.DoubleSide, vertexColors: true });
    // O forro é mais escuro que o lado de fora.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  if (gl_FrontFacing) diffuseColor.rgb *= 0.55;');
    };
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  set color(hex: number) {
    this.mesh.material.color.setHex(hex);
  }

  /** Monta o tecido em repouso e mede os comprimentos, na escala atual do corpo. */
  private reset(body: THREE.Matrix4) {
    const world = this.rest.map((p) => p.clone().applyMatrix4(body));
    this.origin.copy(ANCHOR).applyMatrix4(body);
    world.forEach((p, i) => {
      p.sub(this.origin).toArray(this.pos, i * 3);
      p.toArray(this.prev, i * 3);
    });
    this.links = [];
    const link = (a: number, b: number, stiffness: number) => this.links.push({ a, b, rest: world[a]!.distanceTo(world[b]!), stiffness });
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        if (c < COLS - 1) link(i, i + 1, 1);
        if (r < ROWS - 1) link(i, i + COLS, 1);
        if (r < ROWS - 1 && c < COLS - 1) { link(i, i + COLS + 1, 0.5); link(i + 1, i + COLS, 0.5); }
        if (c < COLS - 2) link(i, i + 2, 0.25);
        if (r < ROWS - 2) link(i, i + COLS * 2, 0.2);
        this.tether[i] = world[i]!.distanceTo(world[c]!) * 1.03;
      }
    }
  }

  private simulate(h: number, gravity: THREE.Vector3) {
    const { pos, prev, wind } = this;
    this.clock += h;
    const speed = wind.length();
    const gust = 0.8 + speed * 0.5;
    for (let i = COLS; i < COUNT; i++) {
      const r = Math.floor(i / COLS);
      const c = i % COLS;
      const at = i * 3;
      for (let k = 0; k < 3; k++) {
        const velocity = (pos[at + k]! - prev[at + k]!) / h;
        const air = wind.getComponent(k) - velocity;
        const flutter = Math.sin(this.clock * (8.5 + k * 2.3) - r * 0.85 + c * 0.6 + k * 2) * gust * (r / ROWS);
        // Arrasto cresce com a velocidade: caminhando a capa quase só balança.
        const drag = Math.min(1.7, 0.12 + speed * 0.045);
        const lift = this.back.getComponent(k) * speed * 0.55 * (r / ROWS);
        const acceleration = gravity.getComponent(k) + air * drag + flutter + lift;
        prev[at + k] = pos[at + k]!;
        pos[at + k] = pos[at + k]! + velocity * h * 0.985 + acceleration * h * h;
      }
    }
    pos.set(this.pins, 0);
    for (let pass = 0; pass < 5; pass++) {
      for (const l of this.links) {
        const a = l.a * 3;
        const b = l.b * 3;
        const dx = pos[b]! - pos[a]!;
        const dy = pos[b + 1]! - pos[a + 1]!;
        const dz = pos[b + 2]! - pos[a + 2]!;
        const length = Math.hypot(dx, dy, dz) || 1e-6;
        const free = l.a < COLS ? 0 : 1;
        const share = ((length - l.rest) / length) * l.stiffness * (free ? 0.5 : 1);
        if (free) { pos[a] = pos[a]! + dx * share; pos[a + 1] = pos[a + 1]! + dy * share; pos[a + 2] = pos[a + 2]! + dz * share; }
        if (l.b >= COLS) { pos[b] = pos[b]! - dx * share; pos[b + 1] = pos[b + 1]! - dy * share; pos[b + 2] = pos[b + 2]! - dz * share; }
      }
    }
    // Nenhum ponto se afasta do ombro mais que o comprimento do tecido.
    for (let i = COLS; i < COUNT; i++) {
      const at = i * 3;
      const pin = (i % COLS) * 3;
      const dx = pos[at]! - this.pins[pin]!;
      const dy = pos[at + 1]! - this.pins[pin + 1]!;
      const dz = pos[at + 2]! - this.pins[pin + 2]!;
      const length = Math.hypot(dx, dy, dz);
      if (length <= this.tether[i]!) continue;
      const k = this.tether[i]! / length;
      pos[at] = this.pins[pin]! + dx * k;
      pos[at + 1] = this.pins[pin + 1]! + dy * k;
      pos[at + 2] = this.pins[pin + 2]! + dz * k;
    }
  }

  /** `body` é a matriz do corpo no mundo; `wind`, o ar em relação ao herói. */
  update(body: THREE.Matrix4, wind: THREE.Vector3, gravity: THREE.Vector3, dt: number, floor = 0.03) {
    this.floor = floor;
    if (!this.mesh.visible) { this.scale = 0; return; }
    const scale = this.point.setFromMatrixColumn(body, 1).length();
    if (Math.abs(scale - this.scale) > 0.001) {
      this.scale = scale;
      this.reset(body);
    }
    this.origin.copy(ANCHOR).applyMatrix4(body);
    this.body.copy(body);
    this.inverse.copy(body).invert();
    for (let c = 0; c < COLS; c++) this.point.copy(this.rest[c]!).applyMatrix4(body).sub(this.origin).toArray(this.pins, c * 3);
    this.wind.copy(wind).clampLength(0, MAX_WIND);
    this.back.setFromMatrixColumn(body, 2).normalize().negate();

    const steps = Math.min(5, Math.ceil(dt / STEP));
    for (let s = 0; s < steps; s++) {
      this.simulate(dt / steps, gravity);
      this.collide();
    }

    const attribute = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < COUNT; i++) {
      this.point.fromArray(this.pos, i * 3).add(this.origin).applyMatrix4(this.inverse);
      attribute.setXYZ(i, this.point.x, this.point.y, this.point.z);
    }
    attribute.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  /** Mantém o tecido atrás das costas e das pernas, e acima do chão. */
  private collide() {
    for (let i = COLS; i < COUNT; i++) {
      const p = this.point.fromArray(this.pos, i * 3).add(this.origin);
      const floor = p.y < this.floor;
      if (floor) p.y = this.floor;
      p.applyMatrix4(this.inverse);
      const behind = p.y > 0.05 && p.y < 1.75 && Math.abs(p.x) < 0.42 && p.z > -0.19;
      if (behind) p.z = -0.19;
      if (!behind && !floor) continue;
      p.applyMatrix4(this.body).sub(this.origin).toArray(this.pos, i * 3);
    }
  }
}
