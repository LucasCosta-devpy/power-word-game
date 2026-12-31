/** HUD em DOM: barras, poderes, dicas, balões de fala e medidor de desempenho. */
import { MAX_THREATS, blockIndex } from '../shared/constants';
import { H, Hint, PlayerMode, THREATS_AT, THREAT_STRIDE, type Card } from '../shared/protocol';
import { THREATS, type ThreatKind } from '../shared/threats';
import type { OrbitInfo } from '../render/orbit';
import { AVATARS, FORMS } from '../shared/forms';
import { MISSIONS } from '../shared/missions';
import { THEMES } from '../shared/themes';
import { isCity, nearbyCities, terrainOf, themeAt } from '../shared/worldgen';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface PerfInfo { fps: number; frameMs: number; simMs: number; calls: number; triangles: number; debris: number }

export class Hud {
  private health = $('health-fill');
  private energy = $('energy-fill');
  private hint = $('hint');
  private charge = $('charge');
  private chargeFill = $('charge-fill');
  private strength = $('power-strength');
  private flight = $('power-flight');
  private perf = $('perf');
  private toastEl = $('toast');
  private bubbles: { el: HTMLDivElement; ped: number; until: number }[] = [];
  private nextBubble = 0;
  private tagAt: { x: number; y: number } | null = null;
  private toastTimer = 0;
  private lastHealth = 100;
  private form = -1;
  private headlines: string[] = [];
  private newsUntil = 0;
  private place = '';
  private bannerTimer = 0;

  constructor() {
    const layer = $('bubbles');
    for (let i = 0; i < 8; i++) {
      const el = document.createElement('div');
      el.className = 'bubble';
      el.hidden = true;
      layer.append(el);
      this.bubbles.push({ el, ped: -1, until: 0 });
    }
  }

  show(visible: boolean) {
    $('hud').hidden = !visible;
  }

  togglePerf() {
    this.perf.hidden = !this.perf.hidden;
  }

  toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), 3200);
  }

  say(ped: number, text: string, time: number) {
    const b = this.bubbles.find((x) => x.ped === ped) ?? this.bubbles[this.nextBubble++ % this.bubbles.length]!;
    b.ped = ped;
    b.until = time + 2.6;
    b.el.textContent = text;
  }

  updateBubbles(time: number, project: (ped: number, out: { x: number; y: number }) => boolean) {
    const out = { x: 0, y: 0 };
    const placed: { x: number; y: number }[] = this.tagAt ? [this.tagAt] : [];
    for (const b of this.bubbles) {
      const visible = b.until > time && project(b.ped, out);
      b.el.hidden = !visible;
      // Balões no mesmo lugar sobem para não se cobrirem.
      if (visible) {
        for (let n = 0; n < 4 && placed.some((p) => Math.abs(p.x - out.x) < 170 && Math.abs(p.y - out.y) < 28); n++) out.y -= 30;
        placed.push({ ...out });
      }
      if (visible) b.el.style.transform = `translate(${out.x}px, ${out.y}px) translate(-50%, -100%)`;
    }
  }

  update(s: Float32Array) {
    const health = s[H.health]!;
    this.health.style.width = `${health}%`;
    this.energy.style.width = `${s[H.energy]}%`;
    $('health-value').textContent = String(Math.round(health));
    $('energy-value').textContent = String(Math.round(s[H.energy]!));
    if (health < this.lastHealth - 1) {
      const flash = $('damage');
      flash.classList.remove('on');
      void flash.offsetWidth;
      flash.classList.add('on');
    }
    this.lastHealth = health;
    const mode = s[H.mode]! as PlayerMode;
    this.flight.classList.toggle('on', mode === PlayerMode.Flying);
    this.strength.classList.toggle('on', s[H.holding] === 1 || s[H.punch]! > 0.1 || mode === PlayerMode.Slam);
    const hint = s[H.hint]! as Hint;
    const text = hint === Hint.Grab ? '<kbd>E</kbd> agarrar' : hint === Hint.Throw ? 'Segure e solte o <kbd>clique</kbd> para arremessar · <kbd>E</kbd> soltar' : '';
    if (this.hint.innerHTML !== text) this.hint.innerHTML = text;
    const charge = s[H.charge]!;
    this.charge.hidden = charge <= 0;
    this.chargeFill.style.width = `${charge * 100}%`;
  }

  /** Onde o herói está e para que lado ficam as cidades mais próximas. */
  updateWorld(x: number, z: number, yaw: number) {
    const theme = THEMES[themeAt(x, z)]!;
    const city = isCity(blockIndex(x), blockIndex(z));
    const terrain = terrainOf(blockIndex(x), blockIndex(z));
    const moon = terrain === 'lua';
    const region = terrain === 'mar' ? 'Mar' : terrain === 'rio' ? 'Rio' : terrain === 'montanha' ? 'Serra' : moon ? 'Base Lunar' : city ? theme.city : 'Interior';
    const place = `${moon ? 'Lua' : theme.country}|${region}`;
    $('compass').hidden = moon;
    if (place !== this.place) {
      this.place = place;
      $('place-country').textContent = moon ? 'Lua' : theme.country;
      $('place-city').textContent = region;
      const banner = $('banner');
      banner.querySelector('b')!.textContent = moon ? 'Base Lunar' : city ? theme.city : theme.country;
      banner.querySelector('span')!.textContent = moon ? 'Lua' : city ? theme.country : 'Estrada';
      banner.classList.add('on');
      clearTimeout(this.bannerTimer);
      this.bannerTimer = window.setTimeout(() => banner.classList.remove('on'), 3400);
    }
    const rows = $('compass').children;
    nearbyCities(x, z).filter((c) => c.distance > 220).slice(0, rows.length).forEach((c, i) => {
      const row = rows[i] as HTMLElement;
      const to = THEMES[c.theme]!;
      const angle = yaw - Math.atan2(c.x - x, c.z - z);
      row.querySelector<HTMLElement>('i')!.style.transform = `rotate(${angle}rad)`;
      row.querySelector('span')!.textContent = `${to.city}, ${to.country}`;
      row.querySelector('b')!.textContent = c.distance > 950 ? `${(c.distance / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(c.distance / 10) * 10} m`;
    });
  }

  /** Velocidade e altitude, quando fazem diferença. */
  updateFlight(speed: number, altitude: number, turbo: boolean) {
    const el = $('speed');
    const show = speed > 16 || altitude > 12;
    el.hidden = !show;
    if (show) el.textContent = `${Math.round(speed * 3.6)} km/h · ${Math.round(altitude)} m${speed > 90 ? ' · SUPERSÔNICO' : ''}`;
    $('power-speed').classList.toggle('on', turbo);
  }

  /** Quadro de missões: heróis de um lado, vilões do outro. */
  buildMissions() {
    for (const side of ['herói', 'vilão'] as const) {
      const column = $(side === 'herói' ? 'missions-hero' : 'missions-villain');
      MISSIONS.forEach((m, i) => {
        if (m.side !== side) return;
        const el = document.createElement('div');
        el.className = 'mission';
        el.innerHTML = `<kbd>${i < 10 ? (i + 1) % 10 : 'N'}</kbd><strong>${m.name}</strong><p>${m.brief}</p><small>Fama ${m.reward > 0 ? '+' : ''}${m.reward}${m.time ? ` · ${m.time} s` : ''}</small>`;
        column.append(el);
      });
    }
  }

  news(text: string) {
    this.headlines.push(text);
    if (this.headlines.length > 3) this.headlines.shift();
  }

  /** Missão em andamento, chefe na área, procurado e notícias. */
  updateStory(s: Float32Array, time: number, yaw: number) {
    const x = s[H.px]!;
    const z = s[H.pz]!;
    if (time >= this.newsUntil) {
      const next = this.headlines.shift();
      const el = $('news');
      el.hidden = !next;
      if (next) {
        $('news-text').textContent = next;
        this.newsUntil = time + 6.5;
      }
    }
    const wanted = s[H.wanted]!;
    $('wanted').textContent = wanted ? `Procurado ${'★'.repeat(wanted)}${'☆'.repeat(5 - wanted)}` : '';

    const id = s[H.mission]!;
    const tracker = $('tracker');
    tracker.hidden = id < 0;
    if (id >= 0) {
      const m = MISSIONS[id]!;
      const [done, total, left] = [s[H.mdone]!, s[H.mtotal]!, s[H.mtime]!];
      const progress = total === 100 ? `${done}%` : total > 1 ? `${done}/${total}` : '';
      $('tracker-name').textContent = m.name;
      $('tracker-goal').textContent = `${m.objective}${progress ? ` · ${progress}` : ''}`;
      $('tracker-time').textContent = m.time ? `${Math.floor(left / 60)}:${String(Math.ceil(left) % 60).padStart(2, '0')}` : '';
      const marker = s[H.marker] === 1;
      const distance = marker ? Math.hypot(s[H.mx]! - x, s[H.mz]! - z) : 0;
      $('tracker-arrow').style.transform = `rotate(${yaw - Math.atan2(s[H.mx]! - x, s[H.mz]! - z)}rad)`;
      $('tracker-distance').textContent = marker ? `${Math.round(distance)} m · ${Math.max(0, Math.round(s[H.my]! - s[H.py]!))} m acima` : '';
      $('tracker-arrow').hidden = !marker;
    }

    // A ameaça grande mais próxima ganha a barra de chefe.
    let boss: { name: string; hp: number; distance: number } | null = null;
    for (let i = 0; i < MAX_THREATS; i++) {
      const at = THREATS_AT + i * THREAT_STRIDE;
      if (!s[at]) continue;
      const def = THREATS[s[at + 1]! as ThreatKind];
      if (!def.boss || s[at + 6]! <= 0) continue;
      const distance = Math.hypot(s[at + 2]! - x, s[at + 4]! - z);
      if (distance < 400 && (!boss || distance < boss.distance)) boss = { name: def.name, hp: s[at + 6]!, distance };
    }
    $('boss').hidden = !boss;
    if (boss) {
      $('boss-name').textContent = `${boss.name} · ${Math.round(boss.distance)} m`;
      $('boss-fill').style.width = `${boss.hp * 100}%`;
    }
  }

  updateSpeed(boost: number) {
    $('gear').textContent = `Velocidade ×${boost}`;
  }

  /** A tabela de avatares, montada uma vez. */
  buildAvatars() {
    const grid = $('avatar-grid');
    FORMS.slice(0, AVATARS).forEach((f, i) => {
      const card = document.createElement('div');
      card.className = 'avatar';
      card.style.setProperty('--c', `#${f.color.toString(16).padStart(6, '0')}`);
      const bar = (label: string, v: number) => `<p class="stat"><span>${label}</span><em>${'■'.repeat(v)}<s>${'■'.repeat(5 - v)}</s></em></p>`;
      // Conteúdo fixo do próprio jogo.
      card.innerHTML = `<kbd>${(i + 1) % 10}</kbd><strong>${f.name}</strong><small>${f.title}</small>${bar('Força', f.stats[0])}${bar('Velocidade', f.stats[1])}${bar('Defesa', f.stats[2])}<p><b>V</b> ${f.primary}</p><p><b>G</b> ${f.secondary}</p><p><b>B</b> ${f.ultimate}</p><p class="fly">${f.flies ? 'Voa' : 'Não voa'}</p>`;
      grid.append(card);
    });
  }

  /** Mostra o avatar atual no painel de poderes e na tabela. */
  updateForm(id: number) {
    if (id === this.form) return;
    this.form = id;
    const f = FORMS[id]!;
    $('form-name').textContent = f.name;
    $('form-v').textContent = f.primary;
    $('form-g').textContent = f.secondary;
    $('form-b').textContent = f.ultimate;
    this.flight.hidden = !f.flies;
    [...$('avatar-grid').children].forEach((c, i) => c.classList.toggle('current', i === id));
  }

  /** Relógio e reputação. */
  updateStatus(hour: number, fame: number) {
    const clock = `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
    $('clock').textContent = `${hour >= 6 && hour < 18.5 ? '☀' : '☾'} ${clock}`;
    const title = fame >= 70 ? 'Lenda' : fame >= 35 ? 'Herói' : fame >= 10 ? 'Justiceiro' : fame > -20 ? 'Desconhecido' : fame > -45 ? 'Encrenqueiro' : fame > -75 ? 'Vilão' : 'Terror mundial';
    const el = $('fame');
    el.textContent = `${title} (${Math.round(fame)})`;
    el.className = fame >= 10 ? 'good' : fame <= -20 ? 'bad' : '';
  }

  /** Nome de quem está na mira. */
  updateTag(text: string | null, x = 0, y = 0) {
    const el = $('tag');
    el.hidden = !text;
    this.tagAt = text ? { x, y } : null;
    if (!text) return;
    if (el.textContent !== text) el.textContent = text;
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }

  /** Ficha do ser vivo observado. */
  showCard(card: Card | null) {
    const el = $('card');
    if (!card) return;
    const line = (tag: string, text: string, cls = '') => {
      const node = document.createElement(tag);
      node.textContent = text;
      if (cls) node.className = cls;
      return node;
    };
    const nodes: HTMLElement[] = [line('h3', card.title), line('p', card.subtitle, 'sub'), line('h4', 'Agora'), line('p', card.now), line('p', `“${card.thought}”`, 'thought')];
    if (card.path.length) {
      nodes.push(line('h4', 'Árvore de decisão'));
      card.path.forEach((step, i) => nodes.push(line('p', `${'   '.repeat(i)}${i ? '└ ' : ''}${step}`, i === card.path.length - 1 ? 'tree chosen' : 'tree')));
    }
    if (card.family.length) {
      nodes.push(line('h4', 'Família'));
      for (const f of card.family) nodes.push(line('p', `${f.relation}: ${f.name}, ${f.age}`));
    }
    nodes.push(line('h4', 'História'));
    for (const s of card.story) nodes.push(line('p', s));
    if (card.memory.length) {
      nodes.push(line('h4', 'Lembra de você'));
      for (const m of card.memory) nodes.push(line('p', m));
    }
    el.replaceChildren(...nodes);
  }

  /** Painel e rótulos do globo. Passe null para escondê-los. */
  updateOrbit(info: OrbitInfo | null) {
    $('orbit').hidden = !info;
    $('hud').classList.toggle('in-space', !!info);
    $('globe-labels').hidden = !info;
    if (!info) return;
    const theme = THEMES[info.theme]!;
    $('orbit-altitude').textContent = `${info.altitudeKm.toLocaleString('pt-BR')} km de altitude`;
    $('orbit-over').textContent = `Sobre ${theme.country}`;
    $('orbit-hint').innerHTML = info.lunar > 0.02 ? 'Rumo à Lua…' : info.canLand ? `Segure <kbd>C</kbd> para mergulhar em ${theme.city}`
      : info.canReachMoon ? 'Continue segurando <kbd>Espaço</kbd> para ir até a Lua' : '<kbd>C</kbd> desce até o país · <kbd>Espaço</kbd> sobe rumo à Lua';
    const labels = $('globe-labels').children;
    info.labels.forEach((label, i) => {
      const el = labels[i] as HTMLElement | undefined ?? $('globe-labels').appendChild(document.createElement('div'));
      el.hidden = !label.visible;
      el.textContent = label.text;
      el.classList.toggle('target', label.target);
      el.style.transform = `translate(${label.x}px, ${label.y}px) translate(-50%, -160%)`;
    });
  }

  updatePerf(info: PerfInfo) {
    if (this.perf.hidden) return;
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    this.perf.textContent = [
      `FPS          ${info.fps.toFixed(0)}`,
      `quadro       ${info.frameMs.toFixed(1)} ms`,
      `simulação    ${info.simMs.toFixed(1)} ms`,
      `draw calls   ${info.calls}`,
      `triângulos   ${(info.triangles / 1000).toFixed(0)} mil`,
      `escombros    ${info.debris}`,
      `memória JS   ${heap ? `${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB` : 'n/d'}`,
    ].join('\n');
  }
}
