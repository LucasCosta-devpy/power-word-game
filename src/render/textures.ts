/** Texturas geradas em canvas: o jogo não baixa nenhum arquivo de imagem. */
import * as THREE from 'three';
import { createRng } from '../shared/rng';

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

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
