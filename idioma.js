// Idioma do site: na primeira visita, quem não usa o navegador em português vai para a versão no idioma dele (ou em inglês).
// Depois que a pessoa escolhe no menu de idiomas, vale a escolha dela.
(function () {
  var INICIO = { en: '/en/', es: '/es/', fr: '/fr/', de: '/de/', it: '/it/', id: '/id/', ja: '/ja/' };
  var PAGINAS = {
    '/': INICIO,
    '/index.html': INICIO,
    '/privacidade.html': { en: '/en/privacy.html', es: '/es/privacidad.html', fr: '/fr/confidentialite.html', de: '/de/datenschutz.html',
      it: '/it/privacy.html', id: '/id/privasi.html', ja: '/ja/privacy.html' }
  };
  var CHAVE = 'salvei.idioma';
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.langs a[data-lang]');
    if (a) { try { localStorage.setItem(CHAVE, a.getAttribute('data-lang')); } catch (_) {} }
    // fecha o menu ao clicar fora dele
    document.querySelectorAll('details.langs[open]').forEach(function (d) { if (!d.contains(e.target)) d.removeAttribute('open'); });
  });
  var destino = PAGINAS[location.pathname];
  if (!destino) return;                       // só as páginas em português redirecionam
  var escolhido = null;
  try { escolhido = localStorage.getItem(CHAVE); } catch (_) {}
  var nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'pt';
  var cod = nav.toLowerCase().split('-')[0];
  if (cod === 'in') cod = 'id';                // código antigo do indonésio
  var idioma = escolhido || (cod === 'pt' ? 'pt' : (INICIO[cod] ? cod : 'en'));
  if (idioma !== 'pt' && destino[idioma]) location.replace(destino[idioma] + location.hash);
})();
