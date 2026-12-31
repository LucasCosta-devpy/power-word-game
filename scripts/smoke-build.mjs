// Confere se o build de produção (dist/) carrega e roda no Chrome, sem erros.
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const server = await preview({ preview: { port: 5198, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const problems = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(String(e)));
  for (const quality of ['low', 'medium', 'high']) {
    await page.goto('http://localhost:5198/');
    await page.waitForSelector('#btn-play', { state: 'visible' });
    await page.selectOption('#menu select.quality', quality);
    await page.click('#btn-play');
    await page.waitForSelector('#btn-start', { state: 'visible', timeout: 120000 });
    await page.click('#btn-start');
    await page.waitForTimeout(6000);
    const perf = await page.textContent('#perf');
    console.log(`--- qualidade ${quality}\n${perf}`);
    if (await page.evaluate(() => '__game' in window)) problems.push('atalhos de desenvolvimento presentes no build');
    // Apaga o salvamento para a próxima rodada começar do zero.
    await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('superpower-open-world'); q.onsuccess = q.onerror = q.onblocked = r; }));
  }
} finally {
  console.log('avisos/erros do console:', problems.length ? problems : 'nenhum');
  await browser.close();
  await server.close();
  if (problems.length) process.exitCode = 1;
}
