/** Texturas geradas em canvas: o jogo não baixa nenhum arquivo de imagem. */
import * as THREE from 'three';
import { BLOCK, CITY_HALF, GRID, PITCH, ROAD, SIDEWALK, blockCenter, roadCoord } from '../shared/constants';
import { createRng } from '../shared/rng';
import { blockKind } from '../shared/worldgen';

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function speckle(g: CanvasRenderingContext2D, s: number, count: number, alpha: number) {
  const rng = createRng(7);
  for (let i = 0; i < count; i++) {
    g.fillStyle = rng.chance(0.5) ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    g.fillRect(rng.next() * s, rng.next() * s, 2, 2);
  }
}

/** Módulo de fachada com janela. O canto inferior esquerdo fica liso para as bordas. */
export const windowWallTexture = () => canvasTexture(128, (g, s) => {
  g.fillStyle = '#f2f0ea';
  g.fillRect(0, 0, s, s);
  speckle(g, s, 500, 0.06);
  g.fillStyle = '#ffffff';
  g.fillRect(30, 28, 68, 68);
  const glass = g.createLinearGradient(34, 32, 94, 92);
  glass.addColorStop(0, '#5f86a6');
  glass.addColorStop(0.5, '#2c4660');
  glass.addColorStop(1, '#1c2d40');
  g.fillStyle = glass;
  g.fillRect(34, 32, 60, 60);
  g.fillStyle = '#e8e6e0';
  g.fillRect(62, 32, 4, 60);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(28, 96, 72, 5);
});

export const concreteTexture = () => canvasTexture(128, (g, s) => {
  g.fillStyle = '#e8e6e1';
  g.fillRect(0, 0, s, s);
  speckle(g, s, 900, 0.09);
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, s - 3, s - 3);
});

export const glassTexture = () => canvasTexture(128, (g, s) => {
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, '#bfe4ff');
  grad.addColorStop(0.45, '#6fa8d6');
  grad.addColorStop(0.55, '#a6d2f2');
  grad.addColorStop(1, '#4d80ad');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#35475a';
  g.fillRect(0, 0, s, 5);
  g.fillRect(0, s - 5, s, 5);
  g.fillRect(0, 0, 4, s);
  g.fillRect(s - 4, 0, 4, s);
  g.fillRect(s / 2 - 2, 0, 4, s);
});

export const craterTexture = () => canvasTexture(256, (g, s) => {
  const c = s / 2;
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(20,16,12,0.7)');
  grad.addColorStop(0.4, 'rgba(38,30,22,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const rng = createRng(3);
  g.strokeStyle = 'rgba(14,11,9,0.6)';
  for (let i = 0; i < 14; i++) {
    let angle = (i / 14) * Math.PI * 2 + rng.range(-0.2, 0.2);
    let x = c;
    let y = c;
    g.lineWidth = rng.range(1, 2.5);
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      angle += rng.range(-0.5, 0.5);
      x += Math.cos(angle) * rng.range(12, 28);
      y += Math.sin(angle) * rng.range(12, 28);
      g.lineTo(x, y);
    }
    g.stroke();
  }
});

/** Ruas, calçadas, faixas e gramados da cidade em uma única textura. */
export function groundTexture(size: number) {
  return canvasTexture(size, (g, s) => {
    const scale = s / (CITY_HALF * 2 + ROAD);
    const origin = -CITY_HALF - ROAD / 2;
    const rect = (x: number, z: number, w: number, d: number, color: string) => {
      g.fillStyle = color;
      g.fillRect((x - origin) * scale, (z - origin) * scale, w * scale, d * scale);
    };
    g.fillStyle = '#4a4d55';
    g.fillRect(0, 0, s, s);
    speckle(g, s, s * 8, 0.08);
    for (let i = 0; i <= GRID; i++) {
      const c = roadCoord(i);
      for (let t = -CITY_HALF; t < CITY_HALF; t += 5) {
        if (Math.abs((((t + CITY_HALF) % PITCH) + PITCH) % PITCH) < 9 || ((t + CITY_HALF) % PITCH) > PITCH - 11) continue;
        rect(c - 0.12, t, 0.24, 2.6, '#f2c94c');
        rect(t, c - 0.12, 2.6, 0.24, '#f2c94c');
      }
    }
    // Faixas de pedestres nas quatro entradas de cada cruzamento.
    for (let i = 0; i <= GRID; i++) {
      for (let j = 0; j <= GRID; j++) {
        const x = roadCoord(i);
        const z = roadCoord(j);
        for (let k = -5; k <= 4.5; k += 1.5) {
          rect(x + k, z - ROAD / 2 - 2.4, 0.7, 2.2, '#d9dbe0');
          rect(x + k, z + ROAD / 2 + 0.2, 0.7, 2.2, '#d9dbe0');
          rect(x - ROAD / 2 - 2.4, z + k, 2.2, 0.7, '#d9dbe0');
          rect(x + ROAD / 2 + 0.2, z + k, 2.2, 0.7, '#d9dbe0');
        }
      }
    }
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = blockCenter(i) - BLOCK / 2;
        const z = blockCenter(j) - BLOCK / 2;
        const kind = blockKind(i, j);
        rect(x, z, BLOCK, BLOCK, '#b9b6ae');
        for (let k = 0; k < BLOCK; k += 2) {
          rect(x + k, z, 0.08, BLOCK, 'rgba(0,0,0,0.12)');
          rect(x, z + k, BLOCK, 0.08, 'rgba(0,0,0,0.12)');
        }
        const inner = BLOCK - SIDEWALK * 2;
        const fill = kind === 'parque' ? '#5f9e4e' : kind === 'residencial' ? '#7aa862' : kind === 'escola' ? '#c99b6a' : '#8f8d88';
        rect(x + SIDEWALK, z + SIDEWALK, inner, inner, fill);
        if (kind === 'parque') {
          rect(x + BLOCK / 2 - 1.5, z + SIDEWALK, 3, inner, '#d8c59a');
          rect(x + SIDEWALK, z + BLOCK / 2 - 1.5, inner, 3, '#d8c59a');
        }
        if (kind === 'hospital') {
          rect(x + BLOCK / 2 - 1.4, z + 4.5, 2.8, 7, '#e5484d');
          rect(x + BLOCK / 2 - 3.5, z + 6.6, 7, 2.8, '#e5484d');
        }
      }
    }
  });
}
