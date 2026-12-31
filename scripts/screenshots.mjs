// Joga um roteiro no Chrome instalado e grava capturas reais em docs/screenshots.
// Usa o servidor de desenvolvimento (atalhos window.__game só existem nele).
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const OUT = 'docs/screenshots';
await mkdir(OUT, { recursive: true });
const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const problems = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push(String(e)));

const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.jpg`, quality: 82 });
  console.log(name, JSON.stringify(await page.evaluate(() => window.__game.state())));
};
const look = (yaw, pitch) => page.evaluate(([y, p]) => window.__game.look(y, p), [yaw, pitch]);
const teleport = async (x, y, z) => { await page.evaluate(([a, b, c]) => window.__game.teleport(a, b, c), [x, y, z]); await wait(500); };
const tap = async (key) => { await page.keyboard.down(key); await wait(60); await page.keyboard.up(key); };
const click = async (ms = 60) => { await page.mouse.move(800, 450); await page.mouse.down(); await wait(ms); await page.mouse.up(); };
const hold = async (keys, ms) => {
  for (const k of keys) await page.keyboard.down(k);
  await wait(ms);
  for (const k of keys) await page.keyboard.up(k);
};

try {
  await page.goto('http://localhost:5199/');
  await page.waitForSelector('#btn-play', { state: 'visible' });
  console.log('GPU:', await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  }));
  await page.screenshot({ path: `${OUT}/01-menu.jpg`, quality: 82 });
  const t0 = Date.now();
  await page.click('#btn-play');
  await page.waitForSelector('#btn-start', { state: 'visible', timeout: 120000 });
  console.log('carregamento (ms):', Date.now() - t0);
  await page.click('#btn-start');
  await wait(1500);
  const locked = await page.evaluate(() => !!document.pointerLockElement);
  const before = await page.evaluate(() => window.__game.state().yaw);
  await page.mouse.move(800, 450);
  await page.mouse.move(1000, 450, { steps: 5 });
  await wait(200);
  const after = await page.evaluate(() => window.__game.state().yaw);
  console.log('ponteiro travado:', locked, '| mouse girou a câmera (rad):', (after - before).toFixed(3));
  await wait(1500);
  await look(Math.PI, -0.08);
  await wait(800);
  await shot('02-cidade');

  // Superforça: levantar e arremessar um carro.
  await teleport(2.6, 1.2, 12);
  await look(Math.PI / 2, -0.05);
  await wait(400);
  await tap('KeyE');
  await wait(1200);
  await look(Math.PI * 0.8, 0.05);
  await wait(900);
  await shot('03-levantando-carro');
  await page.mouse.move(800, 450);
  await page.mouse.down();
  await wait(1300);
  await page.mouse.up();
  await wait(450);
  await shot('04-arremesso');
  await wait(2200);
  await shot('05-impacto-do-carro');

  // Socos em uma fachada.
  await teleport(13.5, 1.2, 7.4);
  await look(0, 0.05);
  await wait(400);
  for (let i = 0; i < 7; i++) { await click(); await wait(420); }
  await wait(150);
  await shot('06-socos');

  // Impacto no chão junto à base de uma torre.
  await teleport(15, 1.2, 4);
  for (let i = 0; i < 2; i++) { await tap('KeyQ'); await wait(1500); }
  await teleport(3, 1.2, 15);
  for (let i = 0; i < 2; i++) { await tap('KeyQ'); await wait(1500); }
  await teleport(-6, 1.2, -6);
  await look(Math.atan2(15 - -6, 15 - -6), 0.28);
  await wait(500);
  await shot('07-desabamento');
  await wait(3500);
  await shot('08-escombros');

  // Voo.
  await tap('KeyF');
  await hold(['Space'], 2600);
  await look(Math.PI * 1.2, -0.42);
  await wait(1200);
  await shot('09-voo');
  await look(Math.PI * 1.35, -0.12);
  await hold(['KeyW', 'ShiftLeft'], 900);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await wait(500);
  await shot('10-voo-turbo');
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');

  // Pedestres reagindo.
  await teleport(-24, 1.2, -41);
  await tap('KeyF');
  await wait(1500);
  await look(Math.PI / 2, -0.16);
  await tap('KeyQ');
  await wait(1400);
  await shot('11-pedestres');

  // Pausa e salvamento, depois retomar após recarregar.
  await page.evaluate(() => document.exitPointerLock());
  await page.keyboard.press('Escape');
  await wait(800);
  await shot('12-pausa');
  await page.reload();
  await page.waitForSelector('#btn-continue', { state: 'visible' });
  await page.click('#btn-continue');
  await page.waitForSelector('#hud', { state: 'visible', timeout: 120000 });
  await wait(2500);
  await shot('13-retomado');
} finally {
  console.log('avisos/erros do console:', problems.length ? problems.slice(0, 12) : 'nenhum');
  await browser.close();
  await server.close();
}
