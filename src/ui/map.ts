/** Minimapa no canto e mapa do mundo (Tab), com o que está acontecendo. */
import { MACRO, PITCH, blockCenter, blockIndex } from '../shared/constants';
import { ANIMALS_AT, H, PEDS_AT, PED_STRIDE, PedState, SNAPSHOT_LENGTH, THREATS_AT, THREAT_STRIDE, type Incident } from '../shared/protocol';
import { THEMES } from '../shared/themes';
import { isGang, isHostile, isLaw, ThreatKind } from '../shared/threats';
import { MOON_BASE, isBase, isCity, isMoon, roadH, roadV, terrainOf, themeOf } from '../shared/worldgen';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const ICONS: Record<Incident['kind'], [string, string]> = {
  fogo: ['🔥', 'Incêndio'], assalto: ['💰', 'Assalto'], gangue: ['⚔️', 'Guerra de gangues'],
  monstro: ['👾', 'Monstro'], vilao: ['🦹', 'Vilão à solta'], invasao: ['🛸', 'Invasão'],
};

function ground(i: number, j: number): string {
  const terrain = terrainOf(i, j);
  if (terrain === 'mar') return '#1f6f96';
  if (terrain === 'rio') return '#2a89b5';
  if (terrain === 'montanha') return '#8a8272';
  if (terrain === 'lua') return isBase(i, j) ? '#c4c9d2' : '#7c7f86';
  return isCity(i, j) ? '#3b4252' : '#4f7a46';
}

/** Posições que o mapa mostra, tiradas do último estado da simulação. */
function dots(s: Float32Array) {
  const out: { x: number; z: number; color: string; size: number }[] = [];
  for (let at = THREATS_AT; at < SNAPSHOT_LENGTH; at += THREAT_STRIDE) {
    if (!s[at]) continue;
    const kind = s[at + 1]! as ThreatKind;
    const color = isLaw(kind) ? '#4aa3ff' : isGang(kind) ? '#ff8a3d' : kind === ThreatKind.Fire ? '#ffb020'
      : kind === ThreatKind.Robber ? '#c77dff' : kind === ThreatKind.Victim ? '#7ee0a0' : isHostile(kind) ? '#ff3b3b' : '#e8e8e8';
    out.push({ x: s[at + 2]!, z: s[at + 4]!, color, size: 4 });
  }
  for (let at = PEDS_AT; at < ANIMALS_AT; at += PED_STRIDE) {
    if (s[at] && s[at + 5] === PedState.Trapped) out.push({ x: s[at + 1]!, z: s[at + 3]!, color: '#ffe23c', size: 3.5 });
  }
  return out;
}

export class WorldMap {
  private mini = $<HTMLCanvasElement>('minimap');
  private full = $<HTMLCanvasElement>('worldmap-canvas');
  private incidents: Incident[] = [];
  private wait = 0;

  get open() {
    return !$('worldmap').hidden;
  }

  toggle(show = !this.open) {
    $('worldmap').hidden = !show;
    this.wait = 0;
  }

  set events(list: Incident[]) {
    this.incidents = list;
    this.wait = 0;
  }

  update(s: Float32Array, yaw: number, dt: number) {
    // Dez vezes por segundo basta.
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.1;
    this.drawMini(s, yaw);
    if (this.open) this.drawWorld(s, yaw);
  }

  private drawMini(s: Float32Array, yaw: number) {
    const c = this.mini.getContext('2d')!;
    const size = this.mini.width;
    const half = size / 2;
    const scale = half / 190;
    const [px, pz] = [s[H.px]!, s[H.pz]!];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath();
    c.arc(half, half, half - 2, 0, Math.PI * 2);
    c.clip();
    // Frente do jogador para cima.
    const [sin, cos] = [Math.sin(yaw) * scale, Math.cos(yaw) * scale];
    c.setTransform(-cos, -sin, sin, -cos, half, half);
    const [bi, bj] = [blockIndex(px), blockIndex(pz)];
    for (let i = bi - 6; i <= bi + 6; i++) {
      for (let j = bj - 6; j <= bj + 6; j++) {
        const [x, z] = [i * PITCH - px, j * PITCH - pz];
        c.fillStyle = ground(i, j);
        c.fillRect(x, z, PITCH + 0.6, PITCH + 0.6);
        c.fillStyle = '#aab1bf';
        if (roadV(i, j)) c.fillRect(x - 5, z, 10, PITCH);
        if (roadH(i, j)) c.fillRect(x, z - 5, PITCH, 10);
      }
    }
    if (isMoon(bj)) this.dome(c, MOON_BASE.x - px, MOON_BASE.z - pz, 100, 2.5 / scale);
    for (const d of dots(s)) this.dot(c, d.x - px, d.z - pz, d.size / scale, d.color);
    c.restore();

    // Ícones por cima, sempre em pé; o que está longe fica preso na borda.
    c.setTransform(1, 0, 0, 1, 0, 0);
    const place = (x: number, z: number) => {
      const [dx, dz] = [x - px, z - pz];
      let [mx, my] = [-cos * dx + sin * dz, -sin * dx - cos * dz];
      const d = Math.hypot(mx, my);
      const edge = half - 11;
      if (d > edge) [mx, my] = [(mx / d) * edge, (my / d) * edge];
      return [half + mx, half + my, d > edge] as const;
    };
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const events = isMoon(bj) ? [] : this.incidents;
    for (const e of events) {
      const [x, y, far] = place(e.x, e.z);
      c.globalAlpha = far ? 0.65 : 1;
      c.font = `${far ? 11 : 15}px system-ui`;
      c.fillText(ICONS[e.kind][0], x, y);
    }
    c.globalAlpha = 1;
    if (s[H.marker] === 1) {
      const [x, y] = place(s[H.mx]!, s[H.mz]!);
      c.font = '16px system-ui';
      c.fillStyle = '#ffd23c';
      c.fillText('★', x, y);
    }
    this.arrow(c, half, half, 0);
    // Norte.
    const [nx, ny] = [-sin * -1, cos * 1];
    const n = Math.hypot(nx, ny) || 1;
    c.fillStyle = '#fff';
    c.font = 'bold 11px system-ui';
    c.fillText('N', half + (nx / n) * (half - 9), half + (ny / n) * (half - 9));
  }

  private dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  private dome(c: CanvasRenderingContext2D, x: number, y: number, r: number, width: number) {
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.lineWidth = width;
    c.strokeStyle = '#3fa9ff';
    c.stroke();
    c.restore();
  }

  private arrow(c: CanvasRenderingContext2D, x: number, y: number, angle: number) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(6, 6);
    c.lineTo(0, 3);
    c.lineTo(-6, 6);
    c.closePath();
    c.fillStyle = '#fff';
    c.strokeStyle = '#000';
    c.stroke();
    c.fill();
    c.restore();
  }

  /** Norte para cima: três países de largura em volta do jogador. */
  private drawWorld(s: Float32Array, yaw: number) {
    const c = this.full.getContext('2d')!;
    const size = this.full.width;
    const [px, pz] = [s[H.px]!, s[H.pz]!];
    const moon = isMoon(blockIndex(pz));
    const macro = (v: number) => Math.floor((blockIndex(v) + MACRO / 2) / MACRO);
    const [mx, mz] = [macro(px), macro(pz)];
    const blocks = MACRO * 3;
    const cell = size / blocks;
    const [i0, j0] = [(mx - 1) * MACRO - MACRO / 2, (mz - 1) * MACRO - MACRO / 2];
    for (let a = 0; a < blocks; a++) {
      for (let b = 0; b < blocks; b++) {
        c.fillStyle = ground(i0 + a, j0 + b);
        c.fillRect(a * cell, b * cell, cell + 0.6, cell + 0.6);
      }
    }
    const at = (x: number, z: number) => [(x / PITCH - i0) * cell, (z / PITCH - j0) * cell] as const;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(0,0,0,0.7)';
    const label = (text: string, x: number, y: number, font: string) => {
      c.font = font;
      c.fillStyle = '#fff';
      c.strokeText(text, x, y);
      c.fillText(text, x, y);
    };
    if (moon) {
      const [x, y] = at(MOON_BASE.x, MOON_BASE.z);
      this.dome(c, x, y, (100 / PITCH) * cell, 2);
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(0,0,0,0.7)';
      label('LUA · BASE EM CONSTRUÇÃO', size / 2, 22, 'bold 16px system-ui');
      label('Domo', x, y - (100 / PITCH) * cell - 10, 'bold 12px system-ui');
    }
    else {
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const [i, j] = [(mx + a) * MACRO, (mz + b) * MACRO];
          const theme = THEMES[themeOf(i, j)]!;
          const [x, y] = at(blockCenter(i), blockCenter(j));
          label(`${theme.city}, ${theme.country}`, x, y - 8 * cell, 'bold 12px system-ui');
        }
      }
    }
    for (const d of dots(s)) {
      const [x, y] = at(d.x, d.z);
      this.dot(c, x, y, d.size * 0.8, d.color);
    }
    const events = moon ? [] : this.incidents;
    for (const e of events) {
      const [x, y] = at(e.x, e.z);
      label(ICONS[e.kind][0], x, y, '18px system-ui');
    }
    if (s[H.marker] === 1) {
      const [x, y] = at(s[H.mx]!, s[H.mz]!);
      label('★', x, y, '22px system-ui');
    }
    const [x, y] = at(px, pz);
    this.arrow(c, x, y, Math.PI - yaw);

    const list = events.map((e) => {
      const theme = THEMES[themeOf(blockIndex(e.x), blockIndex(e.z))]!;
      return `<li>${ICONS[e.kind][0]} ${ICONS[e.kind][1]} em ${theme.city} <b>${(Math.hypot(e.x - px, e.z - pz) / 1000).toFixed(1).replace('.', ',')} km</b></li>`;
    }).join('');
    const box = $('worldmap-events');
    if (box.innerHTML !== list) box.innerHTML = list;
  }
}
