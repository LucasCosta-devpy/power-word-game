/** Céu com nuvens, sol, neblina e o chão que se estende até o horizonte. */
import * as THREE from 'three';
import { CLOUD_ALT, SPACE_ALT } from '../shared/constants';
import { THEMES } from '../shared/themes';
import { themeAt } from '../shared/worldgen';

const SUN = new THREE.Vector3(0.48, 0.62, 0.42).normalize();
const HORIZON = 0xbcd3ea;

function skyMaterial(time: { value: number }, space: { value: number }, night = { value: 0 }, dusk = { value: 0 }) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: { sun: { value: SUN }, horizon: { value: new THREE.Color(HORIZON) }, time, space, night, dusk },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 sun; uniform vec3 horizon; uniform float time; uniform float space; uniform float night; uniform float dusk; varying vec3 d;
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
        deep += vec3(1.0, 0.9, 0.7) * pow(s, 900.0) * 4.0;
        vec3 cell = floor(v * 260.0);
        float star = step(0.9965, h(cell.xy + cell.z * 37.0)) * smoothstep(0.02, 0.25, v.y);
        deep += vec3(star * (0.4 + 0.6 * h(cell.yz)));
        c = mix(c, deep, space);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

export class Environment {
  readonly sun = new THREE.DirectionalLight(0xffecc9, 2.7);
  private sky: THREE.Mesh;
  private ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private fog = new THREE.Fog(HORIZON, 110, 220);
  private time = { value: 0 };
  private tone = new THREE.Color();
  private space = { value: 0 };
  private night = { value: 0 };
  private dusk = { value: 0 };
  private hemisphere = new THREE.HemisphereLight(0xcfe3ff, 0x8a7a63, 1.05);
  private scene: THREE.Scene;
  private deck: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    const geometry = new THREE.SphereGeometry(700, 32, 20);
    this.scene = scene;
    this.sky = new THREE.Mesh(geometry, skyMaterial(this.time, this.space, this.night, this.dusk));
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

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ color: THEMES[0]!.ground, roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.4;
    scene.add(this.ground);

    // Mar de nuvens: esconde a cidade quando se sobe muito.
    this.deck = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { time: this.time, opacity: { value: 0 }, eye: { value: new THREE.Vector3() } },
        vertexShader: 'varying vec3 w; void main(){ w = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w,1.0); }',
        fragmentShader: `
          uniform float time; uniform float opacity; uniform vec3 eye; varying vec3 w;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
          void main(){
            vec2 p = w.xz * 0.0045 + vec2(time * 0.01, 0.0);
            float v = n(p) * 0.55 + n(p * 2.7) * 0.28 + n(p * 7.3) * 0.17;
            float far = 1.0 - smoothstep(1400.0, 4000.0, distance(w.xz, eye.xz));
            float a = smoothstep(0.34, 0.66, v) * far * opacity;
            gl_FragColor = vec4(mix(vec3(0.72, 0.78, 0.88), vec3(1.0, 0.99, 0.96), smoothstep(0.45, 0.8, v)), a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.deck.position.y = CLOUD_ALT;
    this.deck.frustumCulled = false;
    this.deck.visible = false;
    scene.add(this.deck);
  }

  /** A neblina esconde a borda do mundo carregado. */
  setRange(metres: number, dt = 1) {
    const far = this.fog.far + (metres - this.fog.far) * Math.min(1, dt * 1.5);
    this.fog.near = far * 0.5;
    this.fog.far = far;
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

  follow(target: THREE.Vector3, camera: THREE.Vector3, time: number, dt: number, hour = 12) {
    this.daylight(hour);
    this.time.value = time;
    this.space.value = THREE.MathUtils.smoothstep(camera.y, CLOUD_ALT, SPACE_ALT);
    const deck = this.deck;
    deck.visible = camera.y > 70;
    deck.material.uniforms.opacity!.value = THREE.MathUtils.smoothstep(camera.y, 70, CLOUD_ALT - 40);
    (deck.material.uniforms.eye!.value as THREE.Vector3).copy(camera);
    deck.position.x = camera.x;
    deck.position.z = camera.z;
    this.sky.position.copy(camera);
    this.ground.position.set(target.x, -0.4, target.z);
    this.tone.set(THEMES[themeAt(target.x, target.z)]!.ground);
    this.ground.material.color.lerp(this.tone, Math.min(1, dt * 1.5));
    // Encaixa a sombra em uma grade para não tremer ao andar.
    const x = Math.round(target.x / 2) * 2;
    const z = Math.round(target.z / 2) * 2;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(SUN, 220);
  }
}
