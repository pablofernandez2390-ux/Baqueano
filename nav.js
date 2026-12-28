'use strict';
/* Puente con la parte Android. Fuera del APK solo guarda datos y abre los enlaces en el navegador de siempre. */
const Nav = (() => {
  const C = window.Capacitor, P = C && C.isNativePlatform && C.isNativePlatform() ? C.Plugins : null, N = P && P.Nav;
  const nada = async () => ({});
  const web = {
    leer: async o => { try { return { valor: localStorage.getItem('nav-' + o.clave) || '' }; } catch (e) { return { valor: '' }; } },
    guardar: async o => { try { localStorage.setItem('nav-' + o.clave, o.valor); } catch (e) { /* sin lugar */ } },
    inicial: async () => ({ url: '' }), atras: async () => ({ hecho: false }),
    activar: async o => { if (o.url) window.open(o.url, '_blank', 'noopener'); }, cargar: async o => { window.open(o.url, '_blank', 'noopener'); }
  };
  return {
    es: !!N, App: P && P.App, Barras: P && P.SystemBars,
    al: (n, f) => { if (N) N.addListener(n, f); },
    pedir: (m, o = {}) => (N ? N[m](o) : (web[m] || nada)(o))
  };
})();
