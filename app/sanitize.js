// Limpa o HTML de um recorte: mantém só a estrutura útil (parágrafos, listas,
// títulos, links, imagens, tabelas...) e remove scripts, estilos e atributos.
// Usado tanto pelo content script quanto pela página dos cadernos.
var CadernoSanitize = (() => {
  const KEEP = new Set([
    'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS', 'MARK',
    'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE',
    'CODE', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION',
    'SUB', 'SUP', 'HR', 'FIGURE', 'FIGCAPTION', 'DIV', 'DL', 'DT', 'DD'
  ]);
  const DROP = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT',
    'BUTTON', 'SELECT', 'TEXTAREA', 'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'TEMPLATE',
    'LINK', 'META', 'HEAD', 'TITLE', 'BASE', 'DIALOG'
  ]);
  const BLOCKISH = new Set([
    'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'ADDRESS', 'DETAILS', 'SUMMARY', 'CENTER'
  ]);
  const ATTRS = {
    A: ['href'],
    IMG: ['src', 'alt', 'width', 'height'],
    TD: ['colspan', 'rowspan'],
    TH: ['colspan', 'rowspan'],
    OL: ['start', 'type', 'reversed'],
    LI: ['value']
  };
  // Modo documento (importar backup): mantém também a formatação feita no editor.
  const DOC_KEEP = new Set(['SPAN', 'FONT']);
  const DOC_CLASSES = new Set(['clip', 'clip-body', 'clip-src', 'clip-note', 'note-only']);
  const DOC_STYLES = new Set(['color', 'background-color', 'text-align', 'margin-left', 'margin', 'padding', 'border', 'font-weight', 'font-style', 'text-decoration']);
  const MAX_DATA_URL = 12 * 1024 * 1024; // imagens embutidas no caderno

  function safeUrl(value, base, forImage) {
    if (!value) return null;
    const v = value.trim();
    if (forImage && /^data:image\/(png|jpe?g|gif|webp|avif);/i.test(v)) {
      return v.length <= MAX_DATA_URL ? v : null;
    }
    try {
      const u = new URL(v, base || undefined);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
      if (!forImage && u.protocol === 'mailto:') return u.href;
    } catch (_) { /* URL inválida */ }
    return null;
  }

  function pickImageSrc(img, base) {
    const candidates = [
      img.getAttribute('src'),
      img.getAttribute('data-src'),
      img.getAttribute('data-lazy-src'),
      img.getAttribute('data-original')
    ];
    const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset');
    if (srcset) {
      const parts = srcset.split(',').map(s => s.trim().split(/\s+/)[0]).filter(Boolean);
      candidates.push(parts[parts.length - 1]);
    }
    for (const c of candidates) {
      if (!c || /^data:image\/gif;base64,R0lGOD/i.test(c)) continue; // pixel transparente de lazy-load
      const s = safeUrl(c, base, true);
      if (s) return s;
    }
    return null;
  }

  function cleanStyle(value) {
    return String(value || '').split(';').map(d => d.trim()).filter(Boolean).filter(d => {
      const i = d.indexOf(':');
      if (i < 1) return false;
      const prop = d.slice(0, i).trim().toLowerCase();
      const val = d.slice(i + 1).trim();
      return DOC_STYLES.has(prop) && !/url\s*\(|expression|javascript:|[<>]/i.test(val);
    }).join('; ');
  }

  function walk(parent, base, docMode) {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) continue;
      if (node.nodeType !== Node.ELEMENT_NODE) { node.remove(); continue; }
      const tag = node.tagName.toUpperCase();
      if (DROP.has(tag) || node.getAttribute('aria-hidden') === 'true' && !node.textContent.trim()) {
        node.remove();
        continue;
      }

      let imgSrc = null;
      if (tag === 'IMG') {
        imgSrc = pickImageSrc(node, base);
        if (!imgSrc) { node.remove(); continue; }
      }

      walk(node, base, docMode);

      if (!KEEP.has(tag) && !(docMode && DOC_KEEP.has(tag))) {
        if (BLOCKISH.has(tag)) {
          const div = node.ownerDocument.createElement('div');
          while (node.firstChild) div.appendChild(node.firstChild);
          node.replaceWith(div);
        } else {
          node.replaceWith(...Array.from(node.childNodes));
        }
        continue;
      }

      const allowed = ATTRS[tag] || [];
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        if (allowed.includes(name)) continue;
        if (docMode && name === 'class') {
          const cls = attr.value.split(/\s+/).filter(c => DOC_CLASSES.has(c)).join(' ');
          if (cls) { node.setAttribute('class', cls); continue; }
        }
        if (docMode && name === 'style') {
          const st = cleanStyle(attr.value);
          if (st) { node.setAttribute('style', st); continue; }
        }
        if (docMode && tag === 'FONT' && name === 'color' && /^#?[0-9a-z]{3,20}$/i.test(attr.value)) continue;
        node.removeAttribute(attr.name);
      }
      if (tag === 'A') {
        const href = safeUrl(node.getAttribute('href'), base, false);
        if (href) node.setAttribute('href', href); else node.removeAttribute('href');
      }
      if (tag === 'IMG') node.setAttribute('src', imgSrc);
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function textToHtml(text) {
    return String(text || '')
      .split(/\n{2,}/)
      .map(p => p.trim())
      .filter(Boolean)
      .map(p => '<p>' + escapeHtml(p).replace(/\n/g, '<br>') + '</p>')
      .join('');
  }

  function clean(html, base, docMode) {
    if (!html) return '';
    const doc = new DOMParser().parseFromString('<!DOCTYPE html><body>' + html + '</body>', 'text/html');
    walk(doc.body, base, !!docMode);
    const hasContent = doc.body.textContent.trim() || doc.body.querySelector('img');
    if (!hasContent) return '';
    return doc.body.innerHTML.trim();
  }

  const cleanDoc = html => clean(html, null, true);

  return { clean, cleanDoc, safeUrl, escapeHtml, textToHtml };
})();
