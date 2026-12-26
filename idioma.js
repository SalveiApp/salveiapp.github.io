// Idioma do site: na primeira visita, quem não usa o navegador em português vai para a versão em inglês ou espanhol.
// Depois que a pessoa escolhe no seletor (PT · EN · ES), vale a escolha dela.
(function () {
  var PAGINAS = {
    '/': { en: '/en/', es: '/es/' },
    '/index.html': { en: '/en/', es: '/es/' },
    '/privacidade.html': { en: '/en/privacy.html', es: '/es/privacidad.html' }
  };
  var CHAVE = 'salvei.idioma';
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.langs a[data-lang]');
    if (a) { try { localStorage.setItem(CHAVE, a.getAttribute('data-lang')); } catch (_) {} }
  });
  var destino = PAGINAS[location.pathname];
  if (!destino) return;                       // só as páginas em português redirecionam
  var escolhido = null;
  try { escolhido = localStorage.getItem(CHAVE); } catch (_) {}
  var nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'pt';
  var idioma = escolhido || (/^pt/i.test(nav) ? 'pt' : /^es/i.test(nav) ? 'es' : 'en');
  if (idioma !== 'pt' && destino[idioma]) location.replace(destino[idioma] + location.hash);
})();
