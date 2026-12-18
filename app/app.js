// Salvei no celular: lista, leitura, edição e "Compartilhar → Salvei".
// Os dados ficam no aparelho (IndexedDB) e sincronizam com o Drive da pessoa (drive.js).
const $ = s => document.querySelector(s);
const COLORS = ['#e8590c', '#1971c2', '#2f9e44', '#9c36b5', '#c2255c', '#f08c00', '#0c8599', '#5f3dc4'];
const esc = CadernoSanitize.escapeHtml;
const norm = s => String(s || '').normalize('NFC').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let list = [];          // cadernos (sem os excluídos)
let current = null;     // caderno aberto
let editing = false;
let saveTimer = null, syncTimer = null;
let syncError = '';
let installPrompt = null;
const textCache = new Map();

// ---------------- preferências de leitura ----------------
const prefs = Object.assign({ fs: 18, font: 'serif', theme: 'auto' }, (() => { try { return JSON.parse(localStorage.getItem('cad_prefs')) || {}; } catch (_) { return {}; } })());
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyPrefs() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && darkQuery.matches);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.classList.toggle('sans', prefs.font === 'sans');
  root.style.setProperty('--fs', prefs.fs + 'px');
  $('meta[name="theme-color"]').content = dark ? '#17181a' : '#faf9f6';
}
darkQuery.addEventListener('change', applyPrefs);
function savePrefs() { localStorage.setItem('cad_prefs', JSON.stringify(prefs)); applyPrefs(); }

// ---------------- utilidades ----------------
function show(id) {
  for (const s of ['scrSetup', 'scrLogin', 'scrList', 'scrRead']) $('#' + s).hidden = s !== id;
  document.body.classList.toggle('editing', id === 'scrRead' && editing);
}
let toastTimer = null;
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
const fmtTime = ts => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function textOf(rec) {
  const key = rec.ver + ':' + (rec.html || '').length;
  const c = textCache.get(rec.id);
  if (c && c.key === key) return c.text;
  const d = new DOMParser().parseFromString(rec.html || '', 'text/html');
  d.querySelectorAll('.clip-src').forEach(e => e.remove());
  d.querySelectorAll('p, li, h1, h2, h3, h4, div, br').forEach(e => e.append(' '));
  const text = (d.body.textContent || '').replace(/\s+/g, ' ').trim().normalize('NFC');
  textCache.set(rec.id, { key, text });
  return text;
}

function ask(title, value) {
  return new Promise(resolve => {
    const d = $('#askDlg');
    $('#askTitle').textContent = title;
    $('#askInput').value = value || '';
    d.returnValue = '';
    d.addEventListener('close', () => resolve(d.returnValue === 'ok' ? $('#askInput').value.trim() : null), { once: true });
    d.showModal();
    setTimeout(() => $('#askInput').focus(), 60);
  });
}
$('#askInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#askDlg').close('ok'); } });

function openSheet(build) {
  const s = $('#sheet');
  s.textContent = '';
  build(s);
  s.hidden = false;
  $('#sheetBack').hidden = false;
}
function closeSheet() { $('#sheet').hidden = true; $('#sheetBack').hidden = true; }
$('#sheetBack').addEventListener('click', closeSheet);
function sheetItem(parent, label, sub, fn, danger) {
  const b = document.createElement('button');
  b.className = 'item' + (danger ? ' danger' : '');
  b.innerHTML = `<span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>`;
  b.addEventListener('click', () => { closeSheet(); fn(); });
  parent.append(b);
}
function sheetTitle(parent, text) { const h = document.createElement('h3'); h.textContent = text; parent.append(h); }
function sheetSeg(parent, options, value, fn) {
  const row = document.createElement('div');
  row.className = 'seg';
  for (const [label, v] of options) {
    const b = document.createElement('button');
    b.textContent = label;
    if (v === value) b.className = 'on';
    b.addEventListener('click', () => { row.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); fn(v); });
    row.append(b);
  }
  parent.append(row);
}

// ---------------- lista ----------------
async function loadList() {
  list = (await CadStore.all()).filter(r => !r.removed).sort((a, b) => (b.editedAt || 0) - (a.editedAt || 0));
  renderList();
}

function renderList() {
  const q = norm($('#search').value.trim());
  const ul = $('#nbList');
  ul.textContent = '';
  let shown = 0;
  for (const rec of list) {
    const name = rec.meta.name || 'Sem título';
    const text = textOf(rec);
    let sub;
    if (q) {
      const i = norm(text).indexOf(q);
      if (i < 0 && !norm(name).includes(q)) continue;
      if (i >= 0) {
        const s = Math.max(0, i - 40);
        sub = (s ? '…' : '') + esc(text.slice(s, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length, i + q.length + 120));
      } else sub = esc(text.slice(0, 160));
    } else sub = esc(text.slice(0, 160)) || '<i>vazio</i>';
    shown++;
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.innerHTML = `<span class="dot" style="background:${esc(rec.meta.color || COLORS[0])}"></span><span class="txt">` +
      `<span class="nm"><span>${esc(name)}</span>${rec.dirty ? '<em class="pending">• não enviado</em>' : ''}</span><span class="sub">${sub}</span></span>`;
    b.addEventListener('click', () => openNotebook(rec.id));
    li.append(b);
    ul.append(li);
  }
  const empty = $('#emptyList');
  empty.hidden = shown > 0;
  empty.textContent = list.length ? 'Nada encontrado.' : 'Nenhum caderno ainda. Toque em + para criar um, ou salve trechos pela extensão no computador.';
  updateStatus();
}
$('#search').addEventListener('input', renderList);

async function updateStatus() {
  const el = $('#syncStatus');
  const pending = list.filter(r => r.dirty).length;
  const btn = $('#syncBtn');
  btn.classList.toggle('busy', CadDrive.isRunning());
  btn.classList.toggle('err', !!syncError);
  let t = '';
  if (!navigator.onLine) t = 'Sem internet: mostrando o que está salvo no celular';
  else if (syncError) t = 'Não foi possível sincronizar: ' + syncError;
  else if (CadDrive.isRunning()) t = 'Sincronizando…';
  else {
    const last = await CadStore.getKv('lastSync');
    if (last) t = 'Sincronizado às ' + fmtTime(last);
  }
  if (pending) t += (t ? ' · ' : '') + `${pending} caderno${pending > 1 ? 's' : ''} com alterações para enviar`;
  el.textContent = t;
  $('#authBar').hidden = !(CadDrive.everSignedIn() && !CadDrive.hasToken() && navigator.onLine);
}

// ---------------- abrir / ler ----------------
function readHtml(html) {
  return String(html || '').replace(/\scontenteditable="[^"]*"/g, '');
}

function renderDoc() {
  const doc = $('#doc');
  const rec = current;
  $('#nbTitle').textContent = rec.meta.name || 'Sem título';
  $('#nbDot').style.background = rec.meta.color || COLORS[0];
  doc.style.setProperty('--nb', rec.meta.color || COLORS[0]);
  if (editing) {
    doc.innerHTML = rec.html || '<p><br></p>';
    doc.contentEditable = 'true';
  } else {
    const empty = !textOf(rec) && !/<img/i.test(rec.html || '');
    doc.innerHTML = empty ? '<p class="doc-empty">Caderno vazio. Toque em Editar para escrever.</p>' : readHtml(rec.html);
    doc.contentEditable = 'false';
    doc.querySelectorAll('a[href]').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
  }
  doc.classList.toggle('editing', editing);
  $('#editBtn').querySelector('.lbl').textContent = editing ? 'Concluir' : 'Editar';
  $('#editBtn').title = editing ? 'Concluir' : 'Editar';
  $('#editBtn').classList.toggle('on', editing);
  $('#editbar').hidden = !editing;
  document.body.classList.toggle('editing', editing);
}

async function openNotebook(id, { push = true, scroll = 0, edit = false } = {}) {
  const rec = await CadStore.get(id);
  if (!rec || rec.removed) return;
  current = rec;
  editing = !!edit;
  renderDoc();
  show('scrRead');
  window.scrollTo(0, scroll);
  if (push) history.pushState({ nb: id }, '');
  localStorage.setItem('cad_last', id);
}

async function closeNotebook() {
  if (editing) await finishEdit();
  current = null;
  editing = false;
  show('scrList');
  await loadList();
}
$('#backBtn').addEventListener('click', () => { if (history.state && history.state.nb) history.back(); else closeNotebook(); });
window.addEventListener('popstate', e => {
  closeSheet();
  if (e.state && e.state.nb) openNotebook(e.state.nb, { push: false });
  else if (current) closeNotebook();
});

// ---------------- editar ----------------
function startEdit() {
  const y = scrollY;
  editing = true;
  renderDoc();
  window.scrollTo(0, y);
}
async function finishEdit() {
  await saveNow();
  editing = false;
  const y = scrollY;
  if (current) renderDoc();
  window.scrollTo(0, y);
  scheduleSync(800);
}
$('#editBtn').addEventListener('click', () => (editing ? finishEdit() : startEdit()));
$('#doc').addEventListener('input', () => { if (editing) { fixNestedBlocks($('#doc')); scheduleSave(); } });

// O Chrome às vezes cria a lista dentro do parágrafo vazio (<p><ul>…</ul></p>): desfaz o parágrafo "embrulho".
const BLOCK_CHILD = 'p > ol, p > ul, p > p, p > div, p > h1, p > h2, p > h3, p > h4, p > blockquote, p > pre, p > table';
function fixNestedBlocks(root) {
  for (let i = 0; i < 20; i++) {
    const inner = root.querySelector(BLOCK_CHILD);
    if (!inner) break;
    const p = inner.parentElement;
    p.replaceWith(...p.childNodes);
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 800);
}
async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!current || !editing) return;
  const doc = $('#doc');
  const html = doc.innerHTML;
  if (html === current.html) return;
  const stored = await CadStore.get(current.id);
  if (stored && stored.ver !== current.ver && !stored.removed) {
    // chegou uma versão do computador enquanto você editava: ela fica guardada como cópia
    const now = Date.now();
    await CadStore.put({ ...stored, id: CadDrive.uid(), meta: { ...stored.meta, name: CadDrive.conflictName(stored.meta.name), createdAt: now },
      fileId: null, rev: null, dirty: true, ver: 1, editedAt: now });
    toast('O caderno mudou em outro aparelho: a outra versão ficou salva como cópia.');
  }
  const rec = stored || current;
  rec.html = html;
  rec.ver = (rec.ver || 0) + 1;
  rec.dirty = true;
  rec.removed = false;
  rec.editedAt = Date.now();
  rec.meta = { ...rec.meta, clipCount: doc.querySelectorAll('.clip').length };
  await CadStore.put(rec);
  current = rec;
  scheduleSync(4000);
}

function inDoc() {
  const sel = getSelection();
  return sel.rangeCount && $('#doc').contains(sel.anchorNode) ? sel : null;
}
function placeCaretEnd(el) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
function toggleNote() {
  const sel = inDoc();
  if (!sel) return toast('Toque no texto primeiro.');
  const doc = $('#doc');
  const node = sel.anchorNode;
  const el = node.nodeType === 1 ? node : node.parentElement;
  const clip = el.closest('.clip');
  if (clip) {   // num recorte: comentário amarelo dentro dele
    const body = clip.querySelector('.clip-body') || clip;
    let note = body.querySelector('.clip-note');
    if (!note) { note = document.createElement('div'); note.className = 'clip-note'; note.innerHTML = '<p><br></p>'; body.append(note); }
    placeCaretEnd(note);
    return;
  }
  const box = el.closest('.clip-note');
  if (box && box.parentElement === doc) { box.replaceWith(...box.childNodes); return; }   // já é caixinha: desfaz
  let top = el;
  while (top && top.parentElement !== doc) top = top.parentElement;
  if (!top || top === doc) return;
  const note = document.createElement('div');
  note.className = 'clip-note';
  top.replaceWith(note);
  note.append(top);
  placeCaretEnd(top);
}
$('#editbar').addEventListener('pointerdown', e => e.preventDefault());   // não tira o cursor do texto
$('#editbar').addEventListener('mousedown', e => e.preventDefault());
$('#editbar').addEventListener('click', e => {
  const b = e.target.closest('button[data-cmd]');
  if (!b) return;
  const cmd = b.dataset.cmd;
  if (cmd !== 'undo' && !inDoc()) { toast('Toque no texto primeiro.'); return; }
  if (cmd === 'undo') document.execCommand('undo');
  else if (cmd === 'hilite') {
    let v = '';
    try { v = document.queryCommandValue('hiliteColor') || ''; } catch (_) {}
    const on = v && !/transparent|rgba\(0, 0, 0, 0\)/.test(v);
    document.execCommand('styleWithCSS', false, true);
    document.execCommand('hiliteColor', false, on ? 'transparent' : '#ffec99');
  } else if (cmd === 'h2') {
    const v = String(document.queryCommandValue('formatBlock') || '');
    document.execCommand('formatBlock', false, /h2/i.test(v) ? 'p' : 'h2');
  } else if (cmd === 'ul') { document.execCommand('insertUnorderedList'); fixNestedBlocks($('#doc')); }
  else if (cmd === 'note') toggleNote();
  else document.execCommand(cmd);
  scheduleSave();
});
// barra de edição logo acima do teclado (iPhone)
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fix = () => {
    const off = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    $('#editbar').style.transform = off ? `translateY(${-off}px)` : '';
  };
  vv.addEventListener('resize', fix);
  vv.addEventListener('scroll', fix);
}

// ---------------- plano (limite de cadernos grátis) ----------------
// O app não vende nada: só respeita o limite e a compra feita na extensão (ligada à conta Google).
function getPlano() {
  try { return { cobranca: true, limite: 5, ilimitado: false, ...(JSON.parse(localStorage.getItem('cad_plano')) || {}) }; }
  catch (_) { return { cobranca: true, limite: 5, ilimitado: false }; }
}
async function refreshPlano() {
  const api = String((window.CADERNOS_CONFIG || {}).planoApi || '').replace(/\/$/, '');
  if (!api || !navigator.onLine) return;
  const atual = getPlano();
  try {
    const token = CadDrive.accessToken();
    const r = await fetch(api + (token ? '/status' : '/config'), { headers: token ? { Authorization: 'Bearer ' + token } : {}, cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json();
    const novo = { ...atual, cobranca: d.cobranca !== false, limite: d.limite };
    if (token) {
      if (d.ilimitado) { novo.ilimitado = true; novo.liberadoPor = d.email; }
      else if (atual.liberadoPor && atual.liberadoPor !== d.email) novo.ilimitado = true;
      else { novo.ilimitado = false; novo.liberadoPor = null; }
    }
    localStorage.setItem('cad_plano', JSON.stringify(novo));
  } catch (_) { /* sem conexão: fica o último plano conhecido */ }
}
function podeCriar() {
  const p = getPlano();
  if (!p.cobranca || p.ilimitado || list.length < p.limite) return true;
  toast(`Você está usando os ${p.limite} cadernos da versão grátis. Se já desbloqueou os ilimitados, entre com a mesma conta Google.`, 6000);
  return false;
}

// ---------------- novo / renomear / cor / excluir ----------------
async function createNotebook(name) {
  const now = Date.now();
  const rec = { id: CadDrive.uid(), meta: { name: name.slice(0, 60), color: COLORS[list.length % COLORS.length], createdAt: now, clipCount: 0 },
    html: '<p><br></p>', fileId: null, rev: null, dirty: true, ver: 1, editedAt: now, removed: false };
  await CadStore.put(rec);
  await loadList();
  return rec;
}
$('#newBtn').addEventListener('click', async () => {
  if (!podeCriar()) return;
  const name = await ask('Novo caderno', '');
  if (!name) return;
  const rec = await createNotebook(name);
  await openNotebook(rec.id, { edit: true });
  scheduleSync(1500);
});

async function changeMeta(patch) {
  await saveNow();
  const rec = await CadStore.get(current.id);
  rec.meta = { ...rec.meta, ...patch };
  rec.ver = (rec.ver || 0) + 1;
  rec.dirty = true;
  rec.editedAt = Date.now();
  await CadStore.put(rec);
  current = rec;
  const y = scrollY;
  renderDoc();
  window.scrollTo(0, y);
  scheduleSync(1500);
}

$('#nbMenuBtn').addEventListener('click', () => openSheet(s => {
  sheetItem(s, 'Renomear', '', async () => {
    const name = await ask('Renomear caderno', current.meta.name);
    if (name) changeMeta({ name: name.slice(0, 60) });
  });
  sheetItem(s, 'Mudar a cor', '', () => openSheet(c => {
    sheetTitle(c, 'Cor do caderno');
    const row = document.createElement('div');
    row.className = 'colors';
    for (const col of COLORS) {
      const b = document.createElement('button');
      b.style.background = col;
      if (col === current.meta.color) b.className = 'on';
      b.addEventListener('click', () => { closeSheet(); changeMeta({ color: col }); });
      row.append(b);
    }
    c.append(row);
  }));
  sheetItem(s, 'Excluir caderno', 'Some também nos computadores', async () => {
    if (!confirm(`Excluir o caderno “${current.meta.name}”? Ele some também nos outros aparelhos.`)) return;
    await saveNow();
    const rec = await CadStore.get(current.id);
    editing = false;
    if (!rec.fileId && !rec.rev) await CadStore.del(rec.id);   // nunca foi para o Drive
    else { rec.removed = true; rec.dirty = true; await CadStore.put(rec); }
    current = null;
    if (history.state && history.state.nb) history.back(); else closeNotebook();
    toast('Caderno excluído.');
    scheduleSync(800);
  }, true);
}));

$('#fontBtn').addEventListener('click', () => openSheet(s => {
  sheetTitle(s, 'Tamanho da letra');
  sheetSeg(s, [['A−', -2], ['A', 0], ['A+', 2]], null, d => { prefs.fs = d ? Math.min(28, Math.max(14, prefs.fs + d)) : 18; savePrefs(); });
  sheetTitle(s, 'Letra');
  sheetSeg(s, [['Com serifa', 'serif'], ['Sem serifa', 'sans']], prefs.font, v => { prefs.font = v; savePrefs(); });
  sheetTitle(s, 'Tema');
  sheetSeg(s, [['Automático', 'auto'], ['Claro', 'light'], ['Escuro', 'dark']], prefs.theme, v => { prefs.theme = v; savePrefs(); });
}));

$('#menuBtn').addEventListener('click', () => openSheet(s => {
  sheetItem(s, 'Sincronizar agora', '', () => syncNow());
  if (installPrompt) sheetItem(s, 'Instalar na tela inicial', 'Abre como um app, sem a barra do navegador', async () => { installPrompt.prompt(); installPrompt = null; });
  else if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) {
    sheetItem(s, 'Instalar na tela inicial', 'No Safari: Compartilhar › Adicionar à Tela de Início', () => {});
  }
  sheetItem(s, 'Letra e tema', '', () => $('#fontBtn').click());
  sheetItem(s, 'Política de privacidade', '', () => { location.href = '../privacidade.html'; });
  sheetItem(s, 'Sair da conta', CadDrive.email() || '', signOut, true);
}));

async function signOut() {
  const pending = (await CadStore.all()).filter(r => r.dirty).length;
  const msg = pending
    ? `Há ${pending} caderno(s) com alterações que ainda não foram para o Drive e serão perdidas. Sair mesmo assim?`
    : 'Sair da conta? Os cadernos saem deste aparelho, mas continuam no seu Drive e nos computadores.';
  if (!confirm(msg)) return;
  await CadStore.clear();
  CadDrive.signOut();
  list = []; current = null; editing = false;
  showLogin();
}

// ---------------- sincronizar ----------------
function scheduleSync(ms) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow({ quiet: true }), ms);
}

async function syncNow({ quiet } = {}) {
  clearTimeout(syncTimer);
  if (!CadDrive.hasToken()) { updateStatus(); if (!quiet && navigator.onLine) toast('Entre com o Google para sincronizar.'); return; }
  if (!navigator.onLine) { updateStatus(); if (!quiet) toast('Sem internet agora.'); return; }
  await saveNow();
  const p = CadDrive.sync();
  updateStatus();
  try {
    const changed = await p;
    syncError = '';
    refreshPlano();
    await afterSync(changed);
  } catch (e) {
    syncError = e.needsAuth ? '' : (e.message || String(e));
    if (!quiet && syncError) toast('Não foi possível sincronizar.');
  }
  if (!current) await loadList(); else { list = (await CadStore.all()).filter(r => !r.removed); updateStatus(); }
}

async function afterSync(changed) {
  if (!current) return;
  if (!changed.includes(current.id) && !(await CadStore.get(current.id))) changed.push(current.id);
  if (!changed.includes(current.id)) {
    const fresh = await CadStore.get(current.id);
    if (fresh) current = { ...current, rev: fresh.rev, fileId: fresh.fileId, dirty: fresh.dirty };
    return;
  }
  const fresh = await CadStore.get(current.id);
  if (!fresh || fresh.removed) {
    toast('Este caderno foi excluído em outro aparelho.');
    editing = false;
    current = null;
    if (history.state && history.state.nb) history.back(); else closeNotebook();
    return;
  }
  if (editing && $('#doc').innerHTML !== current.html) return;   // está digitando: a gravação cuida (guarda as duas versões)
  current = fresh;
  const y = scrollY;
  renderDoc();
  window.scrollTo(0, y);
}

$('#syncBtn').addEventListener('click', () => syncNow());
$('#reauthBtn').addEventListener('click', async () => { await saveNow(); CadDrive.signIn({ returnTo: returnState() }); });
window.addEventListener('online', () => syncNow({ quiet: true }));
window.addEventListener('offline', updateStatus);
setInterval(() => { if (!document.hidden) syncNow({ quiet: true }); }, 60000);
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { await saveNow(); if (CadDrive.hasToken() && list.some(r => r.dirty)) syncNow({ quiet: true }); return; }
  if (!CadDrive.hasToken()) {
    // a sessão do Google dura 1 hora: renova sem mostrar nada (volta para onde estava)
    if (CadDrive.everSignedIn() && navigator.onLine && !editing && !sessionStorage.getItem('cad_silent_tried')) {
      CadDrive.signIn({ silent: true, returnTo: returnState() });
    } else updateStatus();
    return;
  }
  syncNow({ quiet: true });
});

function returnState() {
  return { openId: current ? current.id : null, scroll: Math.round(scrollY) };
}

// ---------------- "Compartilhar → Salvei" (Android) ----------------
function captureShare() {
  const p = new URLSearchParams(location.search);
  if (!p.has('share') && !p.has('text') && !p.has('url')) return;
  sessionStorage.setItem('cad_share', JSON.stringify({ title: p.get('title') || '', text: p.get('text') || '', url: p.get('url') || '' }));
  history.replaceState(null, '', location.pathname);
}

async function processShare() {
  let data = null;
  try { data = JSON.parse(sessionStorage.getItem('cad_share')); } catch (_) {}
  sessionStorage.removeItem('cad_share');
  if (!data) return;
  let { title, text, url } = data;
  // o Chrome do Android costuma mandar o endereço junto com o texto
  const m = text.match(/\s*(https?:\/\/\S+)\s*$/);
  if (m) { if (!url) url = m[1]; text = text.slice(0, m.index); }
  text = text.trim().replace(/^"(.*)"$/s, '$1');
  $('#shareQuote').value = text;
  $('#shareNote').value = '';
  $('#shareSrc').textContent = title ? '· ' + title : (url ? '· ' + url : '');
  const sel = $('#shareNb');
  sel.textContent = '';
  const last = localStorage.getItem('cad_lastShare');
  for (const rec of list) {
    const o = document.createElement('option');
    o.value = rec.id;
    o.textContent = rec.meta.name;
    sel.append(o);
  }
  const o = document.createElement('option');
  o.value = '__new';
  o.textContent = '+ Novo caderno…';
  sel.append(o);
  if (list.some(r => r.id === last)) sel.value = last;
  const d = $('#shareDlg');
  d.dataset.title = title;
  d.dataset.url = url;
  d.showModal();
}
$('#shareCancel').addEventListener('click', () => $('#shareDlg').close());
$('#shareSave').addEventListener('click', async () => {
  const d = $('#shareDlg');
  const quote = $('#shareQuote').value.trim();
  const note = $('#shareNote').value.trim();
  if (!quote && !note) { toast('Escreva um trecho ou um comentário.'); return; }
  let id = $('#shareNb').value;
  if (id === '__new') {
    if (!podeCriar()) return;
    const name = await ask('Novo caderno', '');
    if (!name) return;
    id = (await createNotebook(name)).id;
  }
  const rec = await CadStore.get(id);
  const href = CadernoSanitize.safeUrl(d.dataset.url || '', null, false) || '';
  const clip = CadernoRender.clipMarkup({ note, url: href, title: d.dataset.title || '', ts: Date.now() }, quote ? CadernoSanitize.textToHtml(quote) : '');
  rec.html = String(rec.html || '').replace(/(<p><br><\/p>\s*)+$/, '') + clip + '<p><br></p>';
  rec.ver = (rec.ver || 0) + 1;
  rec.dirty = true;
  rec.editedAt = Date.now();
  rec.meta = { ...rec.meta, clipCount: (rec.html.match(/class="clip[ "]/g) || []).length };
  await CadStore.put(rec);
  localStorage.setItem('cad_lastShare', id);
  d.close();
  await loadList();
  await openNotebook(id);
  window.scrollTo(0, document.body.scrollHeight);
  toast('✓ Salvo em ' + rec.meta.name);
  scheduleSync(500);
});

// ---------------- entrar ----------------
function showLogin(error) {
  $('#loginErr').textContent = error || '';
  show('scrLogin');
}
function showSetup() {
  $('#originHint').textContent = location.origin;
  $('#redirectHint').textContent = CadDrive.redirectUri();
  $('#clientInput').value = CadDrive.clientId();
  show('scrSetup');
}
$('#clientOk').addEventListener('click', () => {
  const v = $('#clientInput').value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(v)) { toast('O ID termina com .apps.googleusercontent.com'); return; }
  CadDrive.setClientId(v);
  showLogin();
});
$('#changeClient').addEventListener('click', showSetup);
$('#loginBtn').addEventListener('click', () => {
  if (!navigator.onLine) { $('#loginErr').textContent = 'Sem internet agora.'; return; }
  CadDrive.signIn({ returnTo: {} });
});

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });

// ---------------- início ----------------
(async function start() {
  applyPrefs();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  captureShare();
  const back = CadDrive.handleRedirect();
  if (!CadDrive.clientId()) return showSetup();
  if (!CadDrive.hasToken()) {
    if (!CadDrive.everSignedIn()) return showLogin(back && back.error);
    // já entrou antes: renova a sessão do Google sem mostrar nada (uma vez por abertura do app)
    if (navigator.onLine && !sessionStorage.getItem('cad_silent_tried') && !(back && back.silentFail)) {
      return CadDrive.signIn({ silent: true, returnTo: back ? back.returnTo : {} });
    }
  }
  await loadList();
  show('scrList');
  history.replaceState(null, '');
  const ret = (back && back.returnTo) || {};
  if (ret.openId) await openNotebook(ret.openId, { scroll: ret.scroll || 0 });
  if (back && back.error) toast(back.error, 5000);
  await processShare();
  refreshPlano();
  if (CadDrive.hasToken()) {
    if (!CadDrive.email()) CadDrive.fetchEmail();
    await syncNow({ quiet: true });
    if (!list.length) renderList();
  } else updateStatus();
})();
