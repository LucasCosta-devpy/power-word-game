import * as THREE from 'three';
import { CITY_HALF, ROAD } from '../shared/constants';
import { createRng } from '../shared/rng';
import { groundTexture } from './textures';

const SUN = new THREE.Vector3(0.45, 0.75, 0.35).normalize();

function skyDome() {
  return new THREE.Mesh(
    new THREE.SphereGeometry(900, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { sun: { value: SUN } },
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `
        uniform vec3 sun; varying vec3 d;
        void main(){
          float h = clamp(d.y, 0.0, 1.0);
          vec3 c = mix(vec3(0.72,0.82,0.92), vec3(0.16,0.38,0.76), pow(h, 0.55));
          float s = max(dot(d, sun), 0.0);
          c += vec3(1.0,0.82,0.55) * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.18);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
}

export class Environment {
  readonly sun = new THREE.DirectionalLight(0xfff0d8, 2.6);

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    const sky = skyDome();
    sky.frustumCulled = false;
    scene.add(sky);
    // Mapa de ambiente tirado do próprio céu, para reflexos simples nos vidros.
    const envScene = new THREE.Scene();
    envScene.add(skyDome());
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0, 1, 1000).texture;
    scene.environmentIntensity = 0.35;
    pmrem.dispose();

    scene.fog = new THREE.Fog(0xb4cbe3, 140, 520);
    scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6253, 1.1));
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -75;
    cam.right = cam.top = 75;
    cam.near = 1;
    cam.far = 400;
    scene.add(this.sun, this.sun.target);

    const size = CITY_HALF * 2 + ROAD;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map: groundTexture(Math.min(4096, renderer.capabilities.maxTextureSize)), roughness: 0.95 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    const outskirts = new THREE.Mesh(new THREE.PlaneGeometry(2200, 2200), new THREE.MeshStandardMaterial({ color: 0x6f9a5b, roughness: 1 }));
    outskirts.rotation.x = -Math.PI / 2;
    outskirts.position.y = -0.15;
    scene.add(outskirts);

    // Morros no horizonte, além do limite jogável.
    const rng = createRng(11);
    const hills = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshStandardMaterial({ color: 0x5c8062, flatShading: true }), 60);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 + rng.range(-0.05, 0.05);
      const r = rng.range(330, 460);
      const h = rng.range(30, 90);
      m.makeScale(rng.range(50, 110), h, rng.range(50, 110)).setPosition(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
      hills.setMatrixAt(i, m);
    }
    scene.add(hills);
  }

  follow(target: THREE.Vector3) {
    // Encaixa a sombra em uma grade para não tremer ao andar.
    const x = Math.round(target.x / 2) * 2;
    const z = Math.round(target.z / 2) * 2;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(SUN, 220);
  }
}
