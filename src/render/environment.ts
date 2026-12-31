/** Céu com nuvens, sol, neblina e o chão que se estende até o horizonte. */
import * as THREE from 'three';
import { earthTexture } from './earth';
import { CITY_RADIUS, CLOUD_ALT, MACRO, PITCH, ROAD, SIDEWALK, SPACE_ALT } from '../shared/constants';
import { createRng } from '../shared/rng';
import { THEMES } from '../shared/themes';

const SUN = new THREE.Vector3(0.48, 0.62, 0.42).normalize();
const HORIZON = 0xbcd3ea;

function skyMaterial(time: { value: number }, space: { value: number }, night = { value: 0 }, dusk = { value: 0 }, moon = { value: 0 }) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: { sun: { value: SUN }, horizon: { value: new THREE.Color(HORIZON) }, time, space, night, dusk, moon },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 sun; uniform vec3 horizon; uniform float time; uniform float space; uniform float night; uniform float dusk; uniform float moon; varying vec3 d;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
      void main(){
        vec3 v = normalize(d);
        float up = clamp(v.y, 0.0, 1.0);
        vec3 c = mix(horizon, vec3(0.09, 0.27, 0.66), pow(up, 0.6));
        float s = max(dot(v, sun), 0.0);
        c += vec3(1.0, 0.8, 0.52) * (pow(s, 900.0) * 4.0 + pow(s, 60.0) * 0.35 + pow(s, 6.0) * 0.12);
        if (v.y > 0.0) {
          vec2 p = v.xz / (v.y + 0.12) * 1.3 + vec2(time * 0.008, time * 0.003);
          float shape = fbm(p);
          float cover = smoothstep(0.5, 0.74, shape) * smoothstep(0.0, 0.16, v.y);
          float light = fbm(p + sun.xz * 0.18);
          vec3 cloud = mix(vec3(1.0, 0.98, 0.95), vec3(0.6, 0.68, 0.82), smoothstep(0.45, 0.85, light));
          c = mix(c, cloud, cover * 0.92 * (1.0 - space));
        }
        // Duas serras ao longe, esmaecidas pelo ar; somem quando se sobe.
        vec2 around = normalize(v.xz + 1e-5);
        if (v.y < 0.07 && space < 0.35) for (int k = 0; k < 2; k++) {
          float ridge = fbm(around * (3.2 + float(k) * 2.6) + float(k) * 11.0);
          float top = (0.006 + 0.085 * max(0.0, ridge - 0.34)) * (1.0 - float(k) * 0.42);
          float inside = (1.0 - smoothstep(top - 0.0015, top + 0.0015, v.y)) * (1.0 - smoothstep(0.02, 0.35, space));
          c = mix(c, mix(horizon, vec3(0.2, 0.33, 0.52), 0.34 + float(k) * 0.2), inside);
        }
        // Fim de tarde alaranjado e noite estrelada.
        c = mix(c, vec3(1.0, 0.5, 0.26), dusk * pow(1.0 - up, 4.0) * 0.75);
        if (night > 0.0) {
          vec3 dark = mix(horizon, vec3(0.008, 0.016, 0.055), smoothstep(0.0, 0.5, up));
          vec3 at = floor(v * 240.0);
          dark += vec3(step(0.996, h(at.xy + at.z * 37.0)) * smoothstep(0.05, 0.3, v.y) * 0.8);
          dark += vec3(0.85, 0.9, 1.0) * (pow(s, 1600.0) * 2.0 + pow(s, 40.0) * 0.08);
          c = mix(c, dark, night);
        }
        // Subindo, o azul se apaga e as estrelas aparecem.
        vec3 deep = mix(vec3(0.16, 0.36, 0.72), vec3(0.004, 0.008, 0.025), smoothstep(-0.12, 0.3, v.y));
        // Sem ar, o céu da Lua é preto até o chão.
        deep = mix(deep, vec3(0.002, 0.003, 0.008), moon);
        deep += vec3(1.0, 0.9, 0.7) * pow(s, 900.0) * 4.0;
        vec3 cell = floor(v * 260.0);
        float star = step(0.9965, h(cell.xy + cell.z * 37.0)) * max(smoothstep(0.02, 0.25, v.y), moon * step(0.0, v.y));
        deep += vec3(star * (0.4 + 0.6 * h(cell.yz)));
        c = mix(c, deep, space);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

const CLOUD_CELL = 420;
const CLOUD_REACH = 6;
const PUFFS = 7;

function cloudPuffs(time: { value: number }) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time },
    vertexShader: `
      varying vec2 p; varying float fade; varying float seed;
      void main(){
        p = position.xy * 2.0;
        seed = fract(instanceMatrix[3].x * 0.013 + instanceMatrix[3].z * 0.017);
        vec4 center = viewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
        fade = (1.0 - smoothstep(1500.0, 2500.0, -center.z)) * smoothstep(8.0, 90.0, -center.z);
        center.xy += position.xy * vec2(instanceMatrix[0].x, instanceMatrix[1].y);
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: `
      uniform float time; varying vec2 p; varying float fade; varying float seed;
      float h(vec2 q){ return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
      void main(){
        vec2 q = p * 2.2 + seed * 40.0 + vec2(time * 0.02, 0.0);
        float detail = n(q) * 0.65 + n(q * 2.6) * 0.35;
        float a = smoothstep(1.0, 0.15, length(p) + (detail - 0.5) * 0.8) * fade * 0.62;
        if (a < 0.01) discard;
        gl_FragColor = vec4(mix(vec3(0.74, 0.8, 0.9), vec3(1.0, 0.99, 0.97), smoothstep(-0.6, 0.7, p.y + (detail - 0.5))), a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, 900);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Chão até o horizonte: desenha as mesmas ruas, calçadas e o mesmo contorno de
 * cidade usados de perto, e uma colcha de lavouras no campo.
 */
function groundMaterial(moon: { value: number }) {
  // Lambert: este chão ocupa meia tela e precisa ser barato.
  const material = new THREE.MeshLambertMaterial();
  const colors = THEMES.map((t) => new THREE.Color(t.ground));
  material.onBeforeCompile = (shader) => {
    shader.uniforms.country = { value: colors };
    shader.uniforms.moon = moon;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      uniform vec3 country[${THEMES.length}]; uniform float moon; varying vec3 vGround;
      float patchHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float cityAt(vec2 block, vec2 macro){
        vec2 l = block - macro * ${MACRO.toFixed(1)};
        float a = atan(l.y, l.x + 1e-4);
        float r = min(${CITY_RADIUS.toFixed(1)}, 10.0 + 1.8 * sin(3.0 * a + macro.x * 1.7 + macro.y * 2.3) + 1.2 * sin(5.0 * a + macro.x * 3.1 - macro.y * 1.3));
        return step(dot(l, l), r * r);
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 block = floor(vGround.xz / ${PITCH.toFixed(1)});
        vec2 local = vGround.xz - block * ${PITCH.toFixed(1)};
        vec2 macro = floor((block + ${(MACRO / 2).toFixed(1)}) / ${MACRO.toFixed(1)});
        vec2 cell = block - macro * ${MACRO.toFixed(1)};
        int theme = int(mod(macro.x + 2.0 * macro.y, ${THEMES.length.toFixed(1)}));
        vec3 base = country[theme];
        float blur = clamp(max(fwidth(vGround.x), fwidth(vGround.z)) / 9.0, 0.0, 1.0);
        float edge = min(min(local.x, ${PITCH.toFixed(1)} - local.x), min(local.y, ${PITCH.toFixed(1)} - local.y));
        float city = cityAt(block, macro);
        vec3 water = vec3(0.025, 0.21, 0.36);
        bool sea = cell.y >= 12.0;
        bool river = cell.x == 7.0;
        vec3 color;
        if (sea || river) {
          bool bridge = sea ? cell.x == 0.0 && local.x < 6.0 : mod(cell.y, 4.0) == 0.0 && local.y < 6.0;
          color = bridge ? vec3(0.08, 0.085, 0.1) : water;
        } else if (cell.x <= -13.0 && cell.y != 0.0 && cell.y != -1.0) {
          color = mix(base * 0.7, vec3(0.16, 0.15, 0.13), patchHash(floor(vGround.xz / 16.0)));
        } else if (city > 0.5) {
          vec3 asphalt = vec3(0.07, 0.075, 0.095);
          vec3 lot = mix(vec3(0.3, 0.28, 0.25), base, step(0.62, patchHash(floor(vGround.xz / 12.0))) * 0.8);
          vec3 sharp = edge < ${(ROAD / 2).toFixed(1)} ? asphalt : edge < ${(ROAD / 2 + SIDEWALK).toFixed(1)} ? vec3(0.42, 0.4, 0.37) : lot;
          color = mix(sharp, mix(lot, asphalt, 0.3), blur);
        } else {
          float pick = patchHash(block * 2.0 + floor(local / 24.0));
          vec3 field = base * (0.82 + pick * 0.36);
          if (pick > 0.8) field = mix(base, vec3(0.62, 0.48, 0.18), 0.6);
          else if (pick < 0.12) field = mix(base, vec3(0.3, 0.17, 0.09), 0.55);
          color = mix(field, base, blur * 0.5);
          // Rodovias que ligam as cidades.
          bool road = (cell.x == 0.0 && local.x < 6.0) || (cell.y == 0.0 && local.y < 6.0)
            || (mod(block.x + 1.0 + ${(MACRO / 2).toFixed(1)}, ${MACRO.toFixed(1)}) == ${(MACRO / 2).toFixed(1)} && local.x > 42.0)
            || (mod(block.y + 1.0 + ${(MACRO / 2).toFixed(1)}, ${MACRO.toFixed(1)}) == ${(MACRO / 2).toFixed(1)} && local.y > 42.0);
          if (road) color = mix(vec3(0.08, 0.085, 0.1), color, blur * 0.6);
        }
        // Na Lua só há poeira cinza, com manchas de cratera.
        if (moon > 0.5) color = vec3(0.26, 0.27, 0.29) * (0.97 + 0.06 * patchHash(floor(vGround.xz / 31.0)) * (1.0 - blur));
        diffuseColor.rgb = color;
      }`);
  };
  return material;
}

export class Environment {
  readonly sun = new THREE.DirectionalLight(0xffecc9, 2.7);
  private sky: THREE.Mesh;
  private ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  private puffs: THREE.InstancedMesh;
  private cell = '';
  private fog = new THREE.Fog(HORIZON, 200, 1300);
  private time = { value: 0 };
  private tone = new THREE.Color();
  private matrix = new THREE.Matrix4();
  private space = { value: 0 };
  private night = { value: 0 };
  private moon = { value: 0 };
  private earth: THREE.Mesh;
  private dusk = { value: 0 };
  private hemisphere = new THREE.HemisphereLight(0xcfe3ff, 0x8a7a63, 1.05);
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    const geometry = new THREE.SphereGeometry(700, 32, 20);
    this.scene = scene;
    this.sky = new THREE.Mesh(geometry, skyMaterial(this.time, this.space, this.night, this.dusk, this.moon));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    scene.add(this.sky);

    // Mapa de ambiente tirado do próprio céu, para reflexos nos vidros e na pintura.
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(geometry, skyMaterial(this.time, { value: 0 })));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(600, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6b6f5e }));
    floor.position.y = -20;
    envScene.add(floor);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0, 1, 900).texture;
    scene.environmentIntensity = 0.45;
    pmrem.dispose();

    scene.fog = this.fog;
    scene.add(this.hemisphere);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -60;
    cam.right = cam.top = 60;
    cam.near = 1;
    cam.far = 420;
    scene.add(this.sun, this.sun.target);

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), groundMaterial(this.moon));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.4;
    scene.add(this.ground);

    this.puffs = cloudPuffs(this.time);
    scene.add(this.puffs);

    // A Terra no céu da Lua.
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(34, 48, 32), new THREE.MeshBasicMaterial({ map: earthTexture(), fog: false }));
    this.earth.visible = false;
    scene.add(this.earth);
  }

  /** A névoa dá profundidade: começa leve e só fecha perto do fim do horizonte. */
  setRange(metres: number, dt = 1) {
    const far = this.fog.far + (metres - this.fog.far) * Math.min(1, dt * 1.5);
    this.fog.near = Math.min(260, far * 0.14);
    this.fog.far = far;
  }

  get range() {
    return this.fog.far;
  }

  /** Luz, céu e neblina conforme a hora do jogo. */
  private daylight(hour: number) {
    const step = THREE.MathUtils.smoothstep;
    const day = step(hour, 5, 7.5) - step(hour, 17.5, 20);
    const dusk = Math.max(0, 1 - Math.abs(hour - 6.2) / 1.4) + Math.max(0, 1 - Math.abs(hour - 18.6) / 1.6);
    this.night.value = 1 - day;
    this.dusk.value = dusk * 0.9;
    this.sun.intensity = 0.7 + 2 * day;
    this.sun.color.set(0x9db4e8).lerp(this.tone.set(0xffecc9), day).lerp(this.tone.set(0xff9a52), dusk * 0.6);
    this.hemisphere.intensity = 0.65 + 0.4 * day;
    this.scene.environmentIntensity = 0.18 + 0.27 * day;
    this.fog.color.set(0x1d2a4a).lerp(this.tone.set(HORIZON), day).lerp(this.tone.set(0xe8a27a), dusk * 0.45);
    ((this.sky.material as THREE.ShaderMaterial).uniforms.horizon!.value as THREE.Color).copy(this.fog.color);
  }

  /** Nuvens soltas em lugares fixos do céu: atravessa-se entre elas. */
  private placeClouds(camera: THREE.Vector3) {
    const [ci, cj] = [Math.floor(camera.x / CLOUD_CELL), Math.floor(camera.z / CLOUD_CELL)];
    const cell = `${ci},${cj}`;
    if (cell === this.cell) return;
    this.cell = cell;
    let n = 0;
    for (let i = ci - CLOUD_REACH; i <= ci + CLOUD_REACH; i++) {
      for (let j = cj - CLOUD_REACH; j <= cj + CLOUD_REACH; j++) {
        const rng = createRng((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0);
        if (!rng.chance(0.4)) continue;
        const x = (i + rng.next()) * CLOUD_CELL;
        const z = (j + rng.next()) * CLOUD_CELL;
        const y = CLOUD_ALT + rng.range(-45, 70);
        const width = rng.range(60, 150);
        for (let p = 0; p < PUFFS && n < this.puffs.instanceMatrix.count; p++, n++) {
          const size = width * rng.range(0.35, 0.65) * (1 - Math.abs(p / PUFFS - 0.5) * 0.7);
          this.matrix.makeScale(size, size * 0.58, size).setPosition(x + (p / PUFFS - 0.5) * width * 1.6 + rng.range(-10, 10), y + rng.range(-8, 14), z + rng.range(-width, width) * 0.35);
          this.puffs.setMatrixAt(n, this.matrix);
        }
      }
    }
    this.puffs.count = n;
    this.puffs.instanceMatrix.needsUpdate = true;
  }

  follow(target: THREE.Vector3, camera: THREE.Vector3, time: number, hour = 12, moon = false) {
    this.moon.value = moon ? 1 : 0;
    this.daylight(moon ? 12 : hour);
    this.time.value = time;
    this.space.value = moon ? 1 : THREE.MathUtils.smoothstep(camera.y, CLOUD_ALT, SPACE_ALT);
    this.puffs.visible = this.earth.visible = false;
    this.puffs.visible = !moon;
    this.earth.visible = moon;
    if (moon) {
      this.fog.color.set(0x020308);
      this.scene.environmentIntensity = 0.2;
      this.earth.position.set(camera.x - 190, camera.y + 150, camera.z - 420);
      this.earth.rotation.y = time * 0.02;
    }
    this.placeClouds(camera);
    this.sky.position.copy(camera);
    this.ground.position.set(target.x, -0.4, target.z);
    // Encaixa a sombra em uma grade para não tremer ao andar.
    const x = Math.round(target.x / 2) * 2;
    const z = Math.round(target.z / 2) * 2;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(SUN, 220);
  }
}
