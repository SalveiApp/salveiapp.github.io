// Monta o HTML dos recortes e os arquivos exportados (pasta do computador, Google Drive, backup).
// Usado pela página dos cadernos e pelo service worker (sem DOM: só strings).
var CadernoRender = (() => {
  const esc = s => CadernoSanitize.escapeHtml(s == null ? '' : s);
  // textos traduzidos (extensão e app têm um t() com as mesmas chaves); sem ele, português
  const tx = (key, pt, ...subs) => (typeof t === 'function' ? t(key, ...subs) : pt.replace(/\$(\d)/g, (_, n) => subs[n - 1]));
  const lang = () => (typeof SalveiI18n !== 'undefined' ? SalveiI18n.lang : 'pt-BR');

  function sourceLine(c) {
    const href = CadernoSanitize.safeUrl(c.url || '', null, false);
    let label = c.title || '';
    if (!label && href) { try { label = new URL(href).hostname; } catch (_) {} }
    const when = new Date(c.ts || Date.now()).toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' });
    if (href) return `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(label || href)}</a> · ${esc(when)}`;
    return label ? `${esc(label)} · ${esc(when)}` : esc(when);
  }

  // body: HTML já limpo do recorte (pode ser vazio quando é só anotação)
  function clipMarkup(c, body) {
    const note = c.note ? `<div class="clip-note">${CadernoSanitize.textToHtml(c.note)}</div>` : '';
    if (!body && !note) return '';
    const cls = body ? 'clip' : 'clip note-only';
    // o recorte é um bloco protegido; só o conteúdo (clip-body) é editável
    return `<div class="${cls}" contenteditable="false"><div class="clip-body" contenteditable="true">${body || ''}${note}</div>` +
      `<p class="clip-src">${sourceLine(c)}</p></div>`;
  }

  // No service worker não há DOMParser: o HTML já chega limpo pelo content script.
  function inboxItemMarkup(c) {
    return clipMarkup(c, c.html || CadernoSanitize.textToHtml(c.text));
  }

  function mergeInbox(docHtml, inbox) {
    if (!inbox || !inbox.length) return docHtml || '';
    return (docHtml || '') + inbox.map(inboxItemMarkup).join('') + '<p><br></p>';
  }

  function fileName(name) {
    let n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
    n = n.replace(/^\.+/, '').replace(/[. ]+$/, '');
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = '_' + n;
    return (n || tx('bg_caderno', 'Caderno')).slice(0, 80);
  }

  // Nomes de arquivo únicos, mesmo com cadernos de nomes iguais.
  function fileNames(notebooks) {
    const used = new Map();
    const out = {};
    for (const nb of [...notebooks].sort((a, b) => a.createdAt - b.createdAt)) {
      let base = fileName(nb.name);
      const key = base.toLowerCase();
      const n = (used.get(key) || 0) + 1;
      used.set(key, n);
      if (n > 1) base += ` (${n})`;
      out[nb.id] = base;
    }
    return out;
  }

  const EXPORT_CSS = `
    body{margin:0;background:#f1f0ec;color:#1f2328;font:17px/1.65 Charter,"Iowan Old Style",Georgia,serif}
    main{max-width:820px;margin:32px auto;background:#fff;padding:48px 64px;border-radius:6px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
    header h1{font:700 28px/1.2 system-ui,sans-serif;margin:0 0 6px}
    header p{line-height:1.4}
    header p{font:13px system-ui,sans-serif;color:#6a737d;margin:0 0 24px;padding-bottom:14px;border-bottom:2px solid var(--nb)}
    h1,h2,h3,h4{font-family:system-ui,sans-serif;line-height:1.25}
    blockquote{margin:1em 0;padding:.2em 0 .2em 1em;border-left:3px solid #ced4da;color:#495057;font-style:italic}
    pre{background:#f6f8fa;border-radius:8px;padding:12px 14px;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap}
    img{max-width:100%;height:auto;border-radius:4px}
    table{border-collapse:collapse}td,th{border:1px solid #dee2e6;padding:6px 10px}
    a{color:#1971c2}
    .clip{border-left:3px solid var(--nb);padding:2px 0 2px 18px;margin:1.1em 0}
    .clip-src{font:12.5px/1.4 system-ui,sans-serif;color:#6a737d;margin:.6em 0 0}
    .clip-src a{color:#6a737d}
    .clip-note{font:15px/1.55 system-ui,sans-serif;color:#343a40;background:#fff9db;border-radius:8px;padding:10px 14px;margin:.8em 0 0}
    .clip-note p{margin:0 0 .5em}.clip-note p:last-child{margin:0}
    @media print{body{background:#fff}main{box-shadow:none;margin:0;padding:0;max-width:none}}
  `;

  // Arquivo HTML independente: abre em qualquer navegador, com as imagens embutidas.
  function exportDocument(nb, html) {
    const color = /^#[0-9a-f]{3,8}$/i.test(nb.color || '') ? nb.color : '#e8590c';
    const when = new Date().toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' });
    const body = String(html || '').replace(/\scontenteditable="[^"]*"/g, '');
    const landscape = nb.orientation === 'landscape';
    const lh = Number(nb.lineHeight) || 1.5;
    const ps = nb.paraSpacing == null ? 0.8 : Number(nb.paraSpacing);
    const layout = `main{max-width:${landscape ? 1160 : 820}px;line-height:${lh}}main p,main ul,main ol{margin:0 0 ${ps}em}` +
      `@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:18mm 16mm}`;
    return `<!DOCTYPE html>
<html lang="${lang()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: http: https:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="cadernos" content="${esc(JSON.stringify({ format: 'cadernos-caderno', version: 1, name: nb.name, color, orientation: landscape ? 'landscape' : 'portrait', lineHeight: lh, paraSpacing: ps, pageView: nb.pageView === 'paged' ? 'paged' : 'continuous' }))}">
<title>${esc(nb.name)}</title>
<style>:root{--nb:${color}}${EXPORT_CSS}${layout}</style></head>
<body><main><header><h1>${esc(nb.name)}</h1><p>${esc(tx('rd_exportado', 'Caderno exportado pelo Salvei · atualizado em $1.', when))}
${esc(tx('rd_como_abrir', 'Para abrir na extensão: Salvar, Drive e backup › Importar backup ou caderno.'))}</p></header>
<div class="cadernos-conteudo">
${body}
</div>
</main></body></html>`;
  }

  function metaOf(nb) {
    const color = /^#[0-9a-f]{3,8}$/i.test(nb.color || '') ? nb.color : '#e8590c';
    const landscape = nb.orientation === 'landscape';
    const lh = Number(nb.lineHeight) || 1.5;
    const ps = nb.paraSpacing == null ? 0.8 : Number(nb.paraSpacing);
    return { name: nb.name, color, orientation: landscape ? 'landscape' : 'portrait', lineHeight: lh, paraSpacing: ps,
      pageView: nb.pageView === 'paged' ? 'paged' : 'continuous' };
  }

  // Vários cadernos num documento só. Cada um começa numa folha nova, com a orientação e o espaçamento dele.
  // Usado no .html "um arquivo só" (que a extensão também sabe importar) e na impressão em lote.
  const MANY_CSS = `
    .cad-nb{--lh:1.5;--ps:.8em;line-height:var(--lh)}
    .cad-nb p,.cad-nb ul,.cad-nb ol{margin:0 0 var(--ps)}
    .cad-nb.land{max-width:1160px}
    @page{size:A4 portrait;margin:18mm 16mm}
    @page land{size:A4 landscape;margin:18mm 16mm}
    @media print{.cad-nb{break-before:page}.cad-nb:first-of-type{break-before:auto}.cad-nb.land{page:land}}
  `;
  function sectionsMarkup(items) {
    const when = new Date().toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' });
    return items.map(({ nb, html }) => {
      const m = metaOf(nb);
      const body = String(html || '').replace(/\scontenteditable="[^"]*"/g, '');
      return `<main class="cad-nb${m.orientation === 'landscape' ? ' land' : ''}" style="--nb:${m.color};--lh:${m.lineHeight};--ps:${m.paraSpacing}em" data-cadernos="${esc(JSON.stringify(m))}">` +
        `<header><h1>${esc(nb.name)}</h1><p>${esc(tx('rd_atualizado', 'Atualizado em $1', when))}</p></header>\n<div class="cadernos-conteudo">\n${body}\n</div></main>`;
    }).join('\n');
  }
  function exportMany(items, title) {
    return `<!DOCTYPE html>
<html lang="${lang()}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: http: https:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="cadernos" content="${esc(JSON.stringify({ format: 'cadernos-varios', version: 1, count: items.length }))}">
<title>${esc(title || tx('pr_cadernos', 'Cadernos'))}</title>
<style>${EXPORT_CSS}${MANY_CSS}</style></head>
<body>
<!-- ${items.length} notebooks exported by Salvei. -->
${sectionsMarkup(items)}
</body></html>`;
  }

  return { clipMarkup, inboxItemMarkup, mergeInbox, fileName, fileNames, exportDocument, exportMany, sectionsMarkup,
    EXPORT_CSS, MANY_CSS };
})();
