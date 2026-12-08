/**
 * Guarda respostas grandes no navegador (IndexedDB), para não baixar de novo
 * o que não mudou — o caso da árvore de pastas dos Documentos (~4 MB).
 * Tudo é opcional: sem IndexedDB (janela privada, bloqueado), lê nada e
 * guarda nada, e a tela só baixa como antes.
 */

const BANCO = 'radar';
const LOJA = 'respostas';

function abrir(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      const pedido = indexedDB.open(BANCO, 1);
      pedido.onupgradeneeded = () => { pedido.result.createObjectStore(LOJA); };
      pedido.onsuccess = () => ok(pedido.result);
      pedido.onerror = () => ok(null);
      pedido.onblocked = () => ok(null);
    } catch {
      ok(null);
    }
  });
}

export async function lerGuardado<T>(chave: string): Promise<T | null> {
  const db = await abrir();
  if (!db) return null;
  return new Promise((ok) => {
    try {
      const pedido = db.transaction(LOJA, 'readonly').objectStore(LOJA).get(chave);
      pedido.onsuccess = () => { ok((pedido.result as T | undefined) ?? null); db.close(); };
      pedido.onerror = () => { ok(null); db.close(); };
    } catch {
      ok(null);
    }
  });
}

export async function guardar(chave: string, valor: unknown): Promise<void> {
  const db = await abrir();
  if (!db) return;
  await new Promise<void>((ok) => {
    try {
      const tx = db.transaction(LOJA, 'readwrite');
      tx.objectStore(LOJA).put(valor, chave);
      tx.oncomplete = () => { ok(); db.close(); };
      tx.onerror = () => { ok(); db.close(); };
    } catch {
      ok();
    }
  });
}

/** Ao sair da conta: nada de uma pessoa fica para a próxima no mesmo navegador. */
export async function apagarGuardados(): Promise<void> {
  try { indexedDB.deleteDatabase(BANCO); } catch { /* nada a apagar */ }
}
