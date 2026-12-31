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
  await look(Math.PI, -0.04);
  await wait(2500);
  await shot('02-praca');
  await teleport(18, 1.2, 33);
  await look(Math.PI * 1.12, -0.12);
  await wait(1500);
  await shot('03-pessoas');

  // Superforça: levantar e arremessar um carro.
  await teleport(2.6, 1.2, 36);
  await look(Math.PI / 2, -0.05);
  await wait(400);
  await tap('KeyE');
  await wait(1200);
  await look(Math.PI * 0.85, 0.05);
  await wait(900);
  await shot('04-levantando-carro');
  await page.mouse.move(800, 450);
  await page.mouse.down();
  await wait(1300);
  await page.mouse.up();
  await wait(450);
  await shot('05-arremesso');

  // Socos e impactos em um prédio do centro.
  await teleport(13.5, 1.2, -7.6);
  await look(Math.PI, 0.05);
  await wait(800);
  await shot('06-rua');
  for (let i = 0; i < 7; i++) { await click(); await wait(420); }
  await wait(150);
  await shot('07-socos');
  for (const [x, z] of [[15, -8], [12, -8], [18, -8]]) { await teleport(x, 1.2, z); await tap('KeyQ'); await wait(1500); }
  await teleport(2, 1.2, 8);
  await look(Math.atan2(13, -23), 0.3);
  await wait(900);
  await shot('08-destruicao');

  // Voo.
  await teleport(24, 1.2, 30);
  await tap('KeyF');
  await hold(['Space'], 2600);
  await look(Math.PI * 1.2, -0.38);
  await wait(1500);
  await shot('09-voo');
  await look(Math.PI / 2, -0.12);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await wait(1800);
  await shot('10-voo-turbo');
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await tap('KeyF');

  // Estrada, campo e os outros países.
  const visit = async (name, x, z, yaw, pitch) => {
    await teleport(x, 1.2, z);
    await look(yaw, pitch);
    await wait(7000);
    await shot(name);
  };
  await visit('11-estrada', 456, 3, Math.PI / 2, -0.06);
  await visit('12-japao', 888, 38, Math.PI, 0.02);
  await visit('13-franca', 1752, 38, Math.PI, 0.02);
  await visit('14-egito', 2616, 38, Math.PI, 0.02);
  await visit('15-estados-unidos', -840, 38, Math.PI, 0.1);
  await visit('16-japao-rua', 888 + 30, -3, Math.PI / 2, 0.02);

  // Poderes novos.
  await teleport(456, 1.2, 3);
  await look(Math.PI / 2, -0.08);
  await wait(4000);
  await tap('KeyR');
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await wait(1300);
  await shot('19-supervelocidade');
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  await tap('KeyR');
  await teleport(13.5, 1.2, 2);
  await look(Math.PI, 0.06);
  await wait(4000);
  await page.keyboard.down('KeyV');
  await wait(500);
  await shot('20-visao-de-calor');
  await wait(900);
  await page.keyboard.up('KeyV');
  await teleport(24, 1.2, 38);
  await look(Math.PI, -0.06);
  await wait(1500);
  await tap('KeyG');
  await wait(280);
  await shot('21-super-sopro');

  // Até o espaço, até outro continente e de volta.
  await wait(2000);
  await tap('KeyF');
  await look(Math.PI, -0.35);
  await page.keyboard.down('Space');
  await wait(2600);
  await shot('22-acima-das-nuvens');
  await page.waitForFunction(() => window.__game.orbit(), null, { timeout: 30000 });
  await page.keyboard.up('Space');
  await wait(1500);
  await shot('23-orbita-baixa');
  await hold(['Space'], 2600);
  await wait(800);
  await shot('24-terra-inteira');
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await wait(900);
  await page.keyboard.up('KeyD');
  await wait(550);
  await page.keyboard.up('KeyW');
  await wait(600);
  await shot('25-sobre-a-europa');
  console.log('globo:', JSON.stringify(await page.evaluate(() => window.__game.orbit())));
  await page.keyboard.down('KeyC');
  await page.waitForFunction(() => !window.__game.orbit(), null, { timeout: 30000 });
  await page.keyboard.up('KeyC');
  await wait(2500);
  await shot('26-reentrada');
  await look(Math.PI, -0.9);
  await page.keyboard.down('KeyC');
  await wait(1700);
  await shot('27-mergulho');
  await wait(3500);
  await page.keyboard.up('KeyC');
  await wait(2500);
  await look(Math.PI, -0.1);
  await wait(800);
  await shot('28-pouso');

  // Pausa e salvamento, depois retomar após recarregar.
  await page.evaluate(() => document.exitPointerLock());
  await page.keyboard.press('Escape');
  await wait(800);
  await shot('17-pausa');
  await page.reload();
  await page.waitForSelector('#btn-continue', { state: 'visible' });
  await page.click('#btn-continue');
  await page.waitForSelector('#hud', { state: 'visible', timeout: 120000 });
  await wait(2500);
  await shot('18-retomado');
} finally {
  console.log('avisos/erros do console:', problems.length ? problems.slice(0, 12) : 'nenhum');
  await browser.close();
  await server.close();
}
