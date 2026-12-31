/** Executa a simulação em passo fixo, independente da taxa de quadros da tela. */
import RAPIER from '@dimforge/rapier3d-compat';
import { DT } from '../shared/constants';
import { SNAPSHOT_LENGTH, type FromWorker, type ToWorker } from '../shared/protocol';
import { Simulation } from '../sim/simulation';

const scope = self as unknown as {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

let sim: Simulation | null = null;
let paused = true;
let last = performance.now();
let accumulator = 0;
/** Buffers de snapshot reaproveitados (a tela os devolve). */
const pool: ArrayBuffer[] = [];

function publish() {
  if (!sim) return;
  const buffer = pool.pop() ?? new ArrayBuffer(SNAPSHOT_LENGTH * 4);
  sim.writeSnapshot(new Float32Array(buffer));
  scope.postMessage({ t: 'snapshot', buffer, events: sim.takeEvents() }, [buffer]);
}

function loop() {
  const now = performance.now();
  accumulator += Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!sim || paused) { accumulator = 0; return; }
  let steps = 0;
  while (accumulator >= DT && steps < 4) {
    sim.step();
    accumulator -= DT;
    steps++;
  }
  // Se a máquina não acompanha, o jogo desacelera em vez de acumular atraso.
  if (steps === 4) accumulator = 0;
  if (steps) publish();
}

scope.onmessage = async (e) => {
  const msg = e.data;
  try {
    switch (msg.t) {
      case 'init':
        await RAPIER.init();
        sim = await Simulation.create(RAPIER, msg.seed, msg.save, async (value) => {
          scope.postMessage({ t: 'progress', value });
          await new Promise((r) => setTimeout(r));
        });
        scope.postMessage({ t: 'ready' });
        publish();
        setInterval(loop, 4);
        break;
      case 'input':
        sim?.setInput(msg.input);
        break;
      case 'pause':
        paused = msg.paused;
        break;
      case 'save':
        if (sim) scope.postMessage({ t: 'save', data: sim.serialize() });
        break;
      case 'inspect':
        sim?.inspect(msg.target, msg.slot);
        break;
      case 'violence':
        if (sim) sim.pedestrians.violence = msg.on;
        break;
      case 'form':
        sim?.player.transform(msg.id);
        break;
      case 'mission':
        if (msg.id < 0) sim?.story.abandon();
        else sim?.story.start(msg.id);
        break;
      case 'travel':
        sim?.travel(msg.to);
        break;
      case 'debug':
        if (import.meta.env.DEV) sim?.player.teleport(msg.teleport);
        break;
      case 'buffer':
        if (pool.length < 4 && msg.buffer.byteLength === SNAPSHOT_LENGTH * 4) pool.push(msg.buffer);
        break;
    }
  } catch (error) {
    scope.postMessage({ t: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
