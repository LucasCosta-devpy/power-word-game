/** Salvamento em IndexedDB, com versão do formato. */
import { SAVE_VERSION, type SaveData } from '../shared/protocol';
import { SPAWN } from '../shared/worldgen';

const DB = 'superpower-open-world';
const STORE = 'saves';
const KEY = 'auto';

/** Valida e migra um salvamento. Devolve null se não puder ser usado. */
export function parseSave(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  let s = raw as Partial<SaveData>;
  // A versão 2 não tinha relógio, fama nem lembranças dos moradores.
  if (s.version === 2) s = { ...s, version: 3, hour: 9, fame: 0, memories: [] };
  // As cidades foram redesenhadas nas versões 4 a 6: o estrago, os carros e os
  // moradores antigos não existem mais. Ficam a hora, a fama e o avatar.
  if (s.version !== undefined && s.version >= 3 && s.version < SAVE_VERSION && s.player) {
    s = { ...s, version: SAVE_VERSION, broken: [], props: [], cars: [], taken: [], craters: [], rubble: [], memories: [], player: { ...s.player, x: SPAWN.x, y: SPAWN.y, z: SPAWN.z, flying: false } };
  }
  if (s.version !== SAVE_VERSION) return null;
  if (!Number.isFinite(s.hour) || !Number.isFinite(s.fame) || !Array.isArray(s.memories)) return null;
  if (typeof s.seed !== 'number' || !s.player) return null;
  if (![s.broken, s.props, s.cars, s.taken, s.craters, s.rubble].every(Array.isArray)) return null;
  if (![s.player.x, s.player.y, s.player.z, s.player.health].every(Number.isFinite)) return null;
  return s as SaveData;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const writeSave = (data: SaveData) => run('readwrite', (s) => s.put(data, KEY));

export async function readSave(): Promise<SaveData | null> {
  try {
    return parseSave(await run('readonly', (s) => s.get(KEY)));
  } catch {
    // Navegação privada ou armazenamento bloqueado: segue sem salvamento.
    return null;
  }
}
