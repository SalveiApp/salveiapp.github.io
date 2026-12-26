// Textos do app em vários idiomas (textos.js é gerado de i18n/textos.json por ferramentas/gerar_idiomas.py).
// Mesmo jeito de usar da extensão: t('chave', valores…), tn() para plural e data-i18n* no HTML.
var SalveiI18n = (() => {
  const T = window.SALVEI_TEXTOS || {};
  const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  const code = nav.toLowerCase().split('-')[0];
  const dict = T[code] || T.en || {};
  const lang = T[code] ? nav : 'en';
  function t(key, ...subs) {
    const s = dict[key] != null ? dict[key] : (T.en || {})[key];
    if (s == null) { console.warn('Salvei: texto sem tradução:', key); return key; }
    return s.replace(/\$(\d)/g, (m, n) => (subs[n - 1] != null ? String(subs[n - 1]) : m));
  }
  const tn = (key, n, ...subs) => t(n === 1 ? key + '_1' : key + '_n', n, ...subs);
  function apply(root = document) {
    for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
    for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = t(el.dataset.i18nHtml);
    for (const a of ['title', 'placeholder', 'aria-label', 'alt']) {
      for (const el of root.querySelectorAll('[data-i18n-' + a + ']')) el.setAttribute(a, t(el.getAttribute('data-i18n-' + a)));
    }
    if (root === document) document.documentElement.lang = t('lang');
  }
  return { t, tn, apply, lang };
})();
var t = SalveiI18n.t, tn = SalveiI18n.tn;
SalveiI18n.apply();
