// Login com Google e sincronização com a mesma área escondida do Drive que a extensão usa.
// Formato idêntico ao da extensão (background.js): um arquivo caderno-<id>.json por caderno, com
// appProperties { nb, rev, at, del }. Assim, o que muda no celular aparece no computador, e vice-versa.
var CadDrive = (() => {
  const CFG = window.CADERNOS_CONFIG || {};
  const API = CFG.driveApi || 'https://www.googleapis.com/drive/v3';
  const UPLOAD = CFG.uploadApi || 'https://www.googleapis.com/upload/drive/v3';
  const USERINFO = CFG.userinfoUrl || 'https://openidconnect.googleapis.com/v1/userinfo';
  const AUTH = CFG.authUrl || 'https://accounts.google.com/o/oauth2/v2/auth';
  const SCOPES = 'https://www.googleapis.com/auth/drive.appdata email';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------------- login ----------------
  const clientId = () => (CFG.googleClientId || localStorage.getItem('cad_client') || '').trim();
  const setClientId = v => localStorage.setItem('cad_client', String(v || '').trim());
  const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
  function auth() {
    try { return JSON.parse(localStorage.getItem('cad_auth')) || {}; } catch (_) { return {}; }
  }
  const saveAuth = a => localStorage.setItem('cad_auth', JSON.stringify(a));
  const hasToken = () => { const a = auth(); return !!a.token && a.exp > Date.now(); };
  const email = () => auth().email || '';
  const everSignedIn = () => !!auth().email || !!auth().signedIn;

  // Vai para a página do Google e volta. "silent": sem mostrar nada (só funciona se já autorizou antes).
  function signIn({ silent, returnTo } = {}) {
    const state = uid();
    sessionStorage.setItem('cad_state', state);
    sessionStorage.setItem('cad_return', JSON.stringify(returnTo || {}));
    if (silent) sessionStorage.setItem('cad_silent_tried', '1');
    const p = new URLSearchParams({
      client_id: clientId(), redirect_uri: redirectUri(), response_type: 'token', scope: SCOPES,
      include_granted_scopes: 'true', state
    });
    if (silent) p.set('prompt', 'none');
    if (email()) p.set('login_hint', email());
    location.assign(AUTH + '?' + p);
  }

  // Na volta do Google: lê o token do endereço. Devolve null (não era volta de login) ou { ok, error, returnTo }.
  function handleRedirect() {
    if (!/[#&](access_token|error)=/.test(location.hash)) return null;
    const h = new URLSearchParams(location.hash.slice(1));
    let returnTo = {};
    try { returnTo = JSON.parse(sessionStorage.getItem('cad_return')) || {}; } catch (_) {}
    const expected = sessionStorage.getItem('cad_state');
    sessionStorage.removeItem('cad_state');
    history.replaceState(null, '', location.pathname + (returnTo.search || ''));
    if (!expected || h.get('state') !== expected) return { ok: false, error: 'Resposta de login inesperada. Tente de novo.', returnTo };
    if (h.get('error')) {
      const e = h.get('error');
      const silentFail = /interaction_required|login_required|consent_required|account_selection_required/.test(e);
      return { ok: false, silentFail, error: silentFail ? '' : (e === 'access_denied' ? 'O acesso não foi autorizado.' : 'Não foi possível entrar: ' + e), returnTo };
    }
    const scope = h.get('scope') || '';
    if (!/drive\.appdata/.test(scope)) {
      return { ok: false, error: 'Faltou marcar a permissão do Google Drive. Entre de novo e deixe todas as permissões marcadas.', returnTo };
    }
    const a = auth();
    a.token = h.get('access_token');
    a.exp = Date.now() + (Number(h.get('expires_in')) || 3600) * 1000 - 60000;
    a.signedIn = true;
    saveAuth(a);
    sessionStorage.removeItem('cad_silent_tried');
    return { ok: true, returnTo };
  }

  async function fetchEmail() {
    try {
      const r = await api(USERINFO);
      if (r.ok) { const e = (await r.json()).email; if (e) { const a = auth(); a.email = e; saveAuth(a); } }
    } catch (_) {}
    return email();
  }

  function signOut() {
    const a = auth();
    if (a.token) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(a.token), { method: 'POST' }).catch(() => {});
    localStorage.removeItem('cad_auth');
  }

  class AuthError extends Error { constructor() { super('É preciso entrar de novo com o Google'); this.needsAuth = true; } }

  async function api(url, init = {}) {
    const a = auth();
    if (!a.token || a.exp <= Date.now()) throw new AuthError();
    const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + a.token } });
    if (res.status === 401) { a.token = ''; saveAuth(a); throw new AuthError(); }
    return res;
  }
  async function apiError(res) {
    let msg = 'Erro do Google Drive (' + res.status + ')';
    try { const j = await res.json(); if (j.error && j.error.message) msg += ': ' + j.error.message; } catch (_) {}
    return new Error(msg);
  }
  async function apiJson(url, init) {
    const res = await api(url, init);
    if (!res.ok) throw await apiError(res);
    return res.json();
  }

  // ---------------- área escondida do app ----------------
  const CLOUD_FILE = id => `caderno-${id}.json`;

  async function listCloud() {
    const files = [];
    let pageToken = '';
    do {
      const q = encodeURIComponent("'appDataFolder' in parents and trashed = false");
      const r = await apiJson(`${API}/files?spaces=appDataFolder&q=${q}&pageSize=1000` +
        `&fields=nextPageToken,files(id,name,appProperties,modifiedTime)` + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
      files.push(...(r.files || []));
      pageToken = r.nextPageToken || '';
    } while (pageToken);
    const remote = new Map();
    for (const f of files) {
      const p = f.appProperties || {};
      if (!p.nb) continue;
      const entry = { fileId: f.id, rev: p.rev || f.modifiedTime, at: Number(p.at) || Date.parse(f.modifiedTime) || 0, deleted: p.del === '1' };
      const prev = remote.get(p.nb);
      if (!prev || entry.at > prev.at) remote.set(p.nb, entry); // repetido: vale o mais novo (a extensão limpa o outro)
    }
    return remote;
  }

  async function downloadCloud(fileId) {
    const res = await api(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);
    if (!res.ok) throw await apiError(res);
    const data = await res.json();
    if (!data || data.format !== 'cadernos-sync') throw new Error('Arquivo de sincronização inválido no Drive');
    return data;
  }

  async function uploadFile(fileId, meta, content, mime) {
    const blob = new Blob([content], { type: mime });
    const headers = { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) };
    let init = null;
    if (fileId) {
      init = await api(`${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=resumable&fields=id`, {
        method: 'PATCH', headers, body: JSON.stringify({ name: meta.name, appProperties: meta.appProperties })
      });
      if (init.status === 404) init = null;
      else if (!init.ok) throw await apiError(init);
    }
    if (!init) {
      init = await api(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
        method: 'POST', headers, body: JSON.stringify({ name: meta.name, parents: ['appDataFolder'], mimeType: mime, appProperties: meta.appProperties })
      });
      if (!init.ok) throw await apiError(init);
    }
    const location = init.headers.get('Location');
    if (!location) throw new Error('Resposta inesperada do Google Drive');
    const res = await api(location, { method: 'PUT', headers: { 'Content-Type': mime }, body: blob });
    if (!res.ok) throw await apiError(res);
    return (await res.json()).id;
  }

  async function uploadCloud(id, fileId, payload) {
    const rev = uid();
    const newId = await uploadFile(fileId, {
      name: CLOUD_FILE(id),
      appProperties: { nb: id, rev, at: String(payload.savedAt), del: payload.deleted ? '1' : '0' }
    }, JSON.stringify(payload), 'application/json');
    return { fileId: newId, rev };
  }

  // ---------------- sincronização ----------------
  const META_KEYS = ['name', 'color', 'orientation', 'lineHeight', 'paraSpacing', 'pageView', 'createdAt', 'clipCount'];
  function cleanMeta(m) {
    m = m || {};
    const out = {};
    for (const k of META_KEYS) if (m[k] !== undefined) out[k] = m[k];
    out.name = String(m.name || 'Sem título').slice(0, 60);
    if (!/^#[0-9a-f]{3,8}$/i.test(out.color || '')) delete out.color;
    return out;
  }
  const sameMeta = (a, b) => JSON.stringify(cleanMeta({ ...a, clipCount: 0 })) === JSON.stringify(cleanMeta({ ...b, clipCount: 0 }));
  function conflictName(name) {
    const when = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    return `${String(name || 'Caderno').slice(0, 36)} (conflito ${when})`;
  }
  const clean = html => CadernoSanitize.cleanDoc(String(html || ''));

  let running = null, again = false;
  const changed = new Set();   // cadernos alterados pela última sincronização (para a tela atualizar)
  function sync() {
    if (running) { again = true; return running; }
    running = (async () => {
      changed.clear();
      do { again = false; await syncOnce(); } while (again);
      await CadStore.setKv('lastSync', Date.now());
      return [...changed];
    })().finally(() => { running = null; });
    return running;
  }

  async function push(rec, fileId) {
    const ver = rec.ver;
    const payload = { format: 'cadernos-sync', version: 1, id: rec.id, deleted: false, savedAt: rec.editedAt || Date.now(), meta: rec.meta, html: rec.html };
    const up = await uploadCloud(rec.id, fileId || rec.fileId || null, payload);
    const cur = await CadStore.get(rec.id);
    if (!cur) return;
    cur.fileId = up.fileId;
    cur.rev = up.rev;
    if (cur.ver === ver) cur.dirty = false; else again = true; // mudou enquanto enviava: manda de novo
    await CadStore.put(cur);
  }

  async function pull(id, r, expectVer) {
    const data = await downloadCloud(r.fileId);
    const cur = await CadStore.get(id);
    if (data.deleted) {
      if (cur && !cur.dirty) { await CadStore.del(id); changed.add(id); }
      return;
    }
    const html = clean(data.html);
    if (expectVer !== undefined && cur && (cur.ver !== expectVer || cur.dirty)) { again = true; return; }
    await CadStore.put({ id, meta: cleanMeta(data.meta), html, fileId: r.fileId, rev: r.rev, dirty: false,
      ver: ((cur && cur.ver) || 0) + 1, editedAt: r.at || data.savedAt || Date.now(), removed: false });
    changed.add(id);
  }

  async function resolveConflict(L, r) {
    const data = await downloadCloud(r.fileId);
    if (data.deleted) { await push(L, r.fileId); return; } // excluído lá, editado aqui: volta a existir
    const remoteHtml = clean(data.html);
    const cur = await CadStore.get(L.id);
    if (!cur || cur.ver !== L.ver) { again = true; return; }
    if (remoteHtml === L.html && sameMeta(data.meta, L.meta)) {
      cur.fileId = r.fileId; cur.rev = r.rev; cur.dirty = false;
      await CadStore.put(cur);
      return;
    }
    const now = Date.now();
    const copy = { id: uid(), fileId: null, rev: null, dirty: true, ver: 1, editedAt: now, removed: false };
    if ((r.at || 0) >= (L.editedAt || 0)) {
      // o do Drive é mais novo: a versão daqui vira a cópia
      await CadStore.put({ ...copy, meta: { ...cleanMeta(L.meta), name: conflictName(L.meta.name), createdAt: now }, html: L.html });
      await CadStore.put({ id: L.id, meta: cleanMeta(data.meta), html: remoteHtml, fileId: r.fileId, rev: r.rev, dirty: false,
        ver: L.ver + 1, editedAt: r.at || now, removed: false });
    } else {
      // o daqui é mais novo: a versão do Drive vira a cópia
      await CadStore.put({ ...copy, meta: { ...cleanMeta(data.meta), name: conflictName((data.meta || {}).name || L.meta.name), createdAt: now }, html: remoteHtml });
      await push(L, r.fileId);
    }
    await push(await CadStore.get(copy.id));
    changed.add(L.id); changed.add(copy.id);
  }

  async function syncOnce() {
    const remote = await listCloud();
    const locals = await CadStore.all();
    const byId = new Map(locals.map(x => [x.id, x]));
    for (const id of new Set([...byId.keys(), ...remote.keys()])) {
      const L = byId.get(id), r = remote.get(id);
      if (L && L.removed) {
        if (r && !r.deleted && L.rev && r.rev !== L.rev) { await pull(id, r); continue; } // mudou no computador depois: volta
        if (r && !r.deleted) {
          await uploadCloud(id, r.fileId, { format: 'cadernos-sync', version: 1, id, deleted: true, savedAt: Date.now(), meta: {}, html: '' });
        }
        await CadStore.del(id);
        continue;
      }
      if (L && !r) { await push(L); changed.add(id); continue; }              // novo aqui
      if (!L && r) { if (!r.deleted) await pull(id, r); continue; }           // novo de outro aparelho
      if (r.deleted) {
        if (L.dirty) await push(L, r.fileId);                                // editado aqui depois: volta a existir
        else { await CadStore.del(id); changed.add(id); }                     // excluído em outro aparelho
        continue;
      }
      const remoteChanged = r.rev !== L.rev;
      if (L.dirty && remoteChanged) await resolveConflict(L, r);
      else if (L.dirty) await push(L, r.fileId);
      else if (remoteChanged) await pull(id, r, L.ver);
    }
  }

  const accessToken = () => (hasToken() ? auth().token : null);

  return { clientId, setClientId, redirectUri, hasToken, accessToken, email, everSignedIn, signIn, handleRedirect, fetchEmail, signOut, sync, uid, conflictName,
    isRunning: () => !!running };
})();
