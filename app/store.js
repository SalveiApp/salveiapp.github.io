// Armazenamento no aparelho (IndexedDB): os cadernos ficam disponíveis sem internet.
// Registro de um caderno: { id, meta, html, fileId, rev, dirty, ver, editedAt, removed }
//   rev/fileId: versão do Drive em que este registro se baseia
//   dirty: mudou aqui e ainda não foi para o Drive · ver: aumenta a cada gravação local
//   removed: excluído aqui, falta avisar o Drive
var CadStore = (() => {
  let dbp = null;
  function db() {
    return dbp || (dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('cadernos-app', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('nb', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  }
  async function run(store, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  return {
    all: () => run('nb', 'readonly', s => s.getAll()),
    get: id => run('nb', 'readonly', s => s.get(id)),
    put: rec => run('nb', 'readwrite', s => s.put(rec)),
    del: id => run('nb', 'readwrite', s => s.delete(id)),
    getKv: k => run('kv', 'readonly', s => s.get(k)),
    setKv: (k, v) => run('kv', 'readwrite', s => s.put(v, k)),
    clear: () => Promise.all([run('nb', 'readwrite', s => s.clear()), run('kv', 'readwrite', s => s.clear())])
  };
})();
