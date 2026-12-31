/** Salvamento em IndexedDB, com versão do formato. */
import { SAVE_VERSION, type SaveData } from '../shared/protocol';

const DB = 'superpower-open-world';
const STORE = 'saves';
const KEY = 'auto';

/** Valida e migra um salvamento. Devolve null se não puder ser usado. */
export function parseSave(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<SaveData>;
  // Migrações de versões antigas entram aqui quando o formato mudar.
  if (s.version !== SAVE_VERSION) return null;
  if (typeof s.seed !== 'number' || !s.player || !Array.isArray(s.broken) || !Array.isArray(s.cars) || !Array.isArray(s.props) || !Array.isArray(s.craters)) return null;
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
