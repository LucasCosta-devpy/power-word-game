/**
 * Mapa da Terra desenhado em canvas a partir de contornos simplificados dos
 * continentes ([longitude, latitude]). Não usa nenhuma imagem externa.
 */
import * as THREE from 'three';
import { createRng, type Rng } from '../shared/rng';

type Shape = [number, number][];

const LAND: Shape[] = [
  // América do Norte e Central
  [[-168, 66], [-156, 71], [-128, 70], [-110, 68], [-95, 72], [-82, 67], [-94, 59], [-82, 55], [-78, 52], [-79, 62], [-70, 61], [-64, 60], [-56, 53], [-60, 47], [-66, 45], [-70, 42], [-74, 40], [-76, 35], [-81, 31], [-80, 25], [-84, 30], [-90, 29], [-97, 26], [-97, 21], [-90, 21], [-87, 21], [-88, 16], [-83, 15], [-83, 9], [-77, 8], [-80, 7], [-86, 12], [-96, 16], [-105, 20], [-112, 29], [-115, 31], [-110, 23], [-118, 34], [-124, 40], [-124, 48], [-130, 55], [-140, 60], [-150, 61], [-158, 56], [-166, 55], [-158, 59], [-166, 62]],
  // Groenlândia
  [[-52, 60], [-43, 60], [-32, 68], [-20, 71], [-18, 77], [-30, 83], [-58, 82], [-70, 78], [-55, 70]],
  // América do Sul
  [[-77, 8], [-72, 12], [-62, 10], [-52, 5], [-50, 0], [-44, -2], [-35, -6], [-39, -14], [-41, -22], [-48, -26], [-53, -34], [-58, -35], [-62, -39], [-65, -43], [-67, -46], [-66, -50], [-69, -53], [-73, -53], [-75, -47], [-73, -37], [-71, -30], [-70, -18], [-76, -14], [-81, -6], [-80, 0], [-78, 2]],
  // África
  [[-17, 15], [-16, 21], [-13, 28], [-6, 36], [3, 37], [11, 37], [10, 34], [20, 31], [25, 32], [32, 31], [34, 28], [37, 22], [43, 12], [51, 12], [51, 10], [43, 0], [39, -6], [40, -15], [35, -20], [33, -26], [27, -34], [19, -35], [15, -27], [12, -17], [14, -8], [9, -1], [9, 4], [4, 6], [-8, 4], [-13, 8], [-17, 12]],
  // Europa
  [[-10, 37], [-9, 43], [-2, 44], [-1, 46], [-5, 48], [2, 51], [8, 54], [8, 57], [11, 56], [11, 54], [19, 55], [24, 58], [30, 60], [22, 60], [21, 65], [24, 66], [18, 63], [18, 59], [14, 56], [11, 58], [5, 59], [5, 62], [12, 66], [18, 70], [28, 71], [41, 68], [45, 68], [44, 46], [38, 47], [33, 45], [28, 45], [29, 41], [23, 40], [23, 37], [20, 39], [13, 45], [18, 40], [16, 38], [12, 42], [8, 44], [3, 43], [0, 39], [-5, 36]],
  // Ásia
  [[41, 68], [68, 69], [73, 73], [105, 78], [113, 74], [140, 73], [160, 70], [180, 69], [180, 65], [170, 60], [163, 60], [156, 51], [156, 58], [142, 59], [135, 55], [141, 53], [140, 48], [131, 43], [129, 35], [126, 35], [125, 39], [121, 41], [117, 39], [122, 37], [119, 35], [122, 30], [117, 23], [110, 21], [106, 20], [109, 12], [105, 9], [100, 13], [100, 7], [104, 1], [99, 7], [98, 16], [94, 16], [91, 22], [87, 21], [80, 15], [80, 9], [77, 8], [73, 17], [72, 21], [66, 25], [57, 25], [56, 27], [50, 30], [48, 30], [52, 24], [56, 26], [59, 23], [55, 17], [45, 13], [43, 13], [39, 21], [35, 28], [34, 31], [36, 36], [30, 36], [26, 39], [29, 41], [33, 42], [41, 41], [50, 37], [54, 37], [53, 42], [50, 45], [47, 45], [44, 46], [45, 68]],
  // Grã-Bretanha, Irlanda e Islândia
  [[-5, 50], [1, 51], [2, 53], [-2, 56], [-4, 58], [-6, 57], [-5, 54], [-3, 54], [-5, 52]],
  [[-10, 52], [-6, 52], [-6, 55], [-10, 54]],
  [[-24, 65], [-14, 64], [-15, 66], [-22, 66]],
  // Japão
  [[130, 31], [132, 34], [136, 34], [141, 35], [142, 40], [141, 41], [139, 38], [136, 37], [133, 35], [130, 34]],
  [[140, 42], [145, 43], [142, 45], [141, 43]],
  // Sudeste asiático e Oceania
  [[95, 5], [106, -6], [103, -5], [98, 0]],
  [[105, -7], [114, -8], [114, -9], [106, -8]],
  [[109, 2], [117, 7], [119, 1], [116, -4], [110, -3]],
  [[131, -1], [141, -3], [151, -10], [142, -9], [138, -8]],
  [[120, 18], [122, 18], [126, 7], [122, 7]],
  [[114, -22], [122, -18], [126, -14], [132, -12], [136, -12], [137, -16], [142, -11], [146, -19], [153, -26], [150, -37], [141, -38], [137, -35], [132, -32], [124, -34], [115, -34], [113, -26]],
  [[173, -35], [178, -38], [175, -41], [173, -39]],
  [[167, -46], [174, -41], [172, -44], [169, -47]],
  // Madagascar, Sri Lanka e Cuba
  [[44, -16], [49, -12], [50, -16], [47, -25], [44, -24]],
  [[80, 10], [82, 7], [80, 6]],
  [[-85, 22], [-74, 20], [-78, 23]],
  // Antártida
  [[-180, -90], [-180, -72], [-140, -74], [-100, -72], [-70, -68], [-60, -64], [-58, -76], [-20, -72], [20, -69], [60, -67], [100, -66], [140, -67], [170, -72], [180, -72], [180, -90]],
];

/** Regiões secas: [longitude, latitude, raio em graus, intensidade]. */
const DESERTS = [[10, 23, 20, 1], [28, 24, 14, 1], [-6, 24, 12, 1], [47, 22, 12, 1], [62, 32, 10, 0.8], [85, 42, 16, 0.7], [105, 43, 12, 0.7], [132, -25, 15, 0.9], [-112, 33, 10, 0.7], [-70, -24, 6, 0.8], [20, -24, 9, 0.7], [44, 6, 8, 0.6]] as const;
const JUNGLES = [[-62, -5, 18], [22, 0, 14], [103, 3, 14], [140, -5, 10]] as const;

/** Deslocamento de ponto médio: dá aos litorais um recorte natural. */
function roughen(shape: Shape, rng: Rng, depth: number): Shape {
  if (!depth) return shape;
  const out: Shape = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length]!;
    out.push(a);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    // Bordas retas do mapa (Antártida e antimeridiano) não são recortadas.
    if (Math.abs(a[0]) === 180 && Math.abs(b[0]) === 180) return;
    const k = rng.range(-0.16, 0.16);
    out.push([(a[0] + b[0]) / 2 - dy * k, (a[1] + b[1]) / 2 + dx * k]);
  });
  return roughen(out, rng, depth - 1);
}

export function earthTexture(width = 2048): THREE.CanvasTexture {
  const height = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  const rng = createRng(2024);
  const x = (lon: number) => ((lon + 180) / 360) * width;
  const y = (lat: number) => ((90 - lat) / 180) * height;
  const unit = width / 360;

  const sea = g.createLinearGradient(0, 0, 0, height);
  for (const [at, color] of [[0, '#163a5c'], [0.28, '#12558a'], [0.5, '#0f649c'], [0.72, '#12558a'], [1, '#163a5c']] as const) sea.addColorStop(at, color);
  g.fillStyle = sea;
  g.fillRect(0, 0, width, height);

  const coasts = LAND.map((s) => roughen(s, rng, 3));
  const path = () => {
    g.beginPath();
    for (const shape of coasts) {
      shape.forEach(([lon, lat], i) => (i ? g.lineTo(x(lon), y(lat)) : g.moveTo(x(lon), y(lat))));
      g.closePath();
    }
  };
  // Águas rasas em volta dos continentes.
  g.lineJoin = 'round';
  path();
  for (const [w, color] of [[unit * 3.2, 'rgba(40,140,170,0.25)'], [unit * 1.4, 'rgba(80,185,190,0.45)']] as const) {
    g.lineWidth = w;
    g.strokeStyle = color;
    g.stroke();
  }
  path();
  g.fillStyle = '#4f8a3c';
  g.fill();

  g.save();
  path();
  g.clip();
  const blob = (lon: number, lat: number, r: number, color: string, alpha: number) => {
    const [cx, cy, radius] = [x(lon), y(lat), r * unit];
    const paint = g.createRadialGradient(cx, cy, 0, cx, cy, radius);
    paint.addColorStop(0, `rgba(${color},${alpha})`);
    paint.addColorStop(0.55, `rgba(${color},${alpha * 0.8})`);
    paint.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = paint;
    g.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  };
  for (const [lon, lat, r] of JUNGLES) blob(lon, lat, r, '30,92,42', 0.95);
  for (const [lon, lat, r, a] of DESERTS) blob(lon, lat, r, '214,184,122', a);
  // Tundra ao norte e cordilheiras.
  for (let lon = -180; lon <= 180; lon += 12) blob(lon, 70, 13, '128,132,104', 0.75);
  for (const [lon, lat, r] of [[-72, -15, 3], [-70, -28, 3], [-72, -40, 3], [-112, 45, 5], [-120, 55, 4], [78, 34, 6], [88, 31, 8], [98, 30, 5], [10, 46, 3], [44, 42, 3], [38, 9, 4]] as const) blob(lon, lat, r, '132,106,78', 0.85);
  // Granulado de relevo.
  for (let i = 0; i < width * 14; i++) {
    g.fillStyle = rng.chance(0.5) ? 'rgba(20,40,10,0.16)' : 'rgba(235,225,180,0.12)';
    const s = rng.range(1, 3.5);
    g.fillRect(rng.next() * width, rng.next() * height, s, s);
  }
  // Gelo nas calotas.
  g.fillStyle = '#eef4f8';
  g.fillRect(0, y(-64), width, height - y(-64));
  blob(-42, 75, 20, '238,244,248', 1);
  g.restore();

  // Calota do Ártico: cheia no polo, esgarçada na borda. Manchas bem largas,
  // porque perto do polo a projeção as espreme na horizontal.
  g.fillStyle = '#e8f0f6';
  g.fillRect(0, 0, width, y(83));
  for (let i = 0; i < 220; i++) {
    g.fillStyle = 'rgba(232,240,246,0.5)';
    g.beginPath();
    g.ellipse(rng.next() * width, y(rng.range(78, 84)), rng.range(30, 110), rng.range(3, 9), 0, 0, Math.PI * 2);
    g.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Ruído suave em três dimensões: calculado na esfera, não tem emenda nem pinça nos polos. */
function noise3(x: number, y: number, z: number) {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [fx, fy, fz] = [smooth(x - ix), smooth(y - iy), smooth(z - iz)];
  const at = (a: number, b: number, c: number) => {
    let h = Math.imul(ix + a, 374761393) ^ Math.imul(iy + b, 668265263) ^ Math.imul(iz + c, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const mix = (p: number, q: number, t: number) => p + (q - p) * t;
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), fx), mix(at(0, 1, 0), at(1, 1, 0), fx), fy), mix(mix(at(0, 0, 1), at(1, 0, 1), fx), mix(at(0, 1, 1), at(1, 1, 1), fx), fy), fz);
}

const fbm = (x: number, y: number, z: number, octaves: number) => {
  let value = 0;
  let amplitude = 0.5;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * noise3(x, y, z);
    [x, y, z] = [x * 2.1 + 11.3, y * 2.1 + 5.7, z * 2.1 + 2.9];
    amplitude *= 0.5;
  }
  return value;
};

/** Camada de nuvens: massas e redemoinhos, com transparência. */
export function cloudTexture(width = 768): THREE.CanvasTexture {
  const height = width / 2;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  const image = g.createImageData(width, height);
  for (let j = 0; j < height; j++) {
    const lat = (0.5 - (j + 0.5) / height) * Math.PI;
    for (let i = 0; i < width; i++) {
      const lon = (i / width) * Math.PI * 2;
      const [x, y, z] = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
      // Distorcer as coordenadas enrola o ruído em espirais; em latitude, faixas.
      const warp = fbm(x * 2.2, y * 2.2, z * 2.2, 3) * 2.6;
      const v = fbm(x * 3.1 + warp, y * 6.5 + warp * 0.6, z * 3.1 - warp, 5);
      const cover = Math.max(0, Math.min(1, (v - 0.47) * 4.2));
      const o = (j * width + i) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = 255;
      image.data[o + 3] = cover * cover * (3 - 2 * cover) * 215;
    }
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
