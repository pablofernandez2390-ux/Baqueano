'use strict';
const $ = s => document.querySelector(s), hueco = $('#hueco'), dir = $('#dir'), menu = $('#menu'), dlg = $('#dlg');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const svg = p => '<svg viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>';
const I = {
  atras: svg('<path d="m15 5-7 7 7 7"/>'), adelante: svg('<path d="m9 5 7 7-7 7"/>'), hist: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), mas: svg('<path d="M12 5h.01M12 12h.01M12 19h.01" stroke-width="4"/>'),
  recargar: svg('<path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6"/>'), cerrar: svg('<path d="M6 6l12 12M18 6 6 18"/>'), tel: svg('<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>'), pc: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  candado: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), suma: svg('<path d="M12 5v14M5 12h14"/>'), casa: svg('<path d="m4 11 8-7 8 7v9H4ZM10 20v-6h4v6"/>'), lupa: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
  estrella: svg('<path d="m12 4 2.5 5.2 5.6.8-4 4 1 5.7-5.100-2.7-5.100 2.7 1-5.7-4-4 5.6-.8Z"/>'), compartir: svg('<circle cx="6" cy="12" r="2.5"/><circle cx="17" cy="6" r="2.5"/><circle cx="17" cy="18" r="2.5"/><path d="m8.2 10.8 6.6-3.6M8.2 13.2l6.6 3.6"/>'),
  bajar: svg('<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'), ajustes: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'), arriba: svg('<path d="m6 15 6-6 6 6"/>'), abajo: svg('<path d="m6 9 6 6 6-6"/>')
};
const MOTORES = { google: ['Google', 'https://www.google.com/search?q='], ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q='], bing: ['Bing', 'https://www.bing.com/search?q='], brave: ['Brave Search', 'https://search.brave.com/search?q='] };

/* ---- Datos ---- */
let tabs = [], act = null, hist = [], favs = [], aj = { motor: 'google', guardar: true, terceros: false, pc: false, tema: 'auto' };
let panel = null, editando = false, seg = 'historial', filtro = '', n = 0;
const T = () => tabs.find(t => t.id === act), por = id => tabs.find(t => t.id === id);
const esperas = {};
function guardar(k) { clearTimeout(esperas[k]); esperas[k] = setTimeout(() => volcar(k), 500); }
function volcar(k) {
  clearTimeout(esperas[k]); delete esperas[k];
  const v = { pestanas: () => ({ act, tabs: tabs.map(t => ({ id: t.id, url: t.url, titulo: t.titulo, pc: t.pc })) }), historial: () => hist, favoritos: () => favs, ajustes: () => aj }[k]();
  Nav.pedir('guardar', { clave: k, valor: JSON.stringify(v) }).catch(() => avisar('No se pudieron guardar los datos'));
}
document.addEventListener('visibilitychange', () => { if (document.hidden) Object.keys(esperas).forEach(volcar); });
const leer = async (k, si) => { try { const r = await Nav.pedir('leer', { clave: k }); return r.valor ? JSON.parse(r.valor) : si; } catch (e) { return si; } };
const avisar = t => { Nav.pedir('avisar', { texto: t }); };

/* ---- Direcciones ---- */
function destino(s) {
  s = s.trim(); if (!s) return null;
  if (/^https?:\/\/\S+$/i.test(s)) return { url: s };
  const buscar = { url: MOTORES[aj.motor][1] + encodeURIComponent(s) };
  if (/\s/.test(s) || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) return buscar;
  const h = s.split(/[/?#]/)[0].replace(/:\d+$/, '');
  if (h === 'localhost' || /^(\d{1,3}\.){3}\d{1,3}$/.test(h)) return { url: 'http://' + s };
  if (/^([\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}$/u.test(h) || /^([a-z0-9-]+\.)+xn--[a-z0-9-]+$/i.test(h)) return { url: 'https://' + s, probable: true };
  return buscar;
}
const sitio = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return u; } };
const nombre = t => t.titulo || (t.url ? sitio(t.url) : 'Inicio');
const color = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 45% 36%)`; };
const inicial = u => { const s = sitio(u); return `<span class="ini" style="--c:${color(s)}" aria-hidden="true">${esc((s[0] || '•').toUpperCase())}</span>`; };

/* ---- La página ocupa el hueco solo cuando no hay otra cosa para mostrar ---- */
const verPagina = () => { const t = T(); return !!(t && (t.url || t.espera) && !t.falla && !panel && !editando && !dlg.open); };
let foco = false;
function ubicar() {
  const r = hueco.getBoundingClientRect(), f = foco; foco = false;
  Nav.pedir('ubicar', { x: r.left, y: r.top, ancho: r.width, alto: r.height, total: innerWidth, visible: verPagina(), foco: f });
}
new ResizeObserver(ubicar).observe(hueco); addEventListener('resize', ubicar);
/* Con el teclado abierto la barra de abajo se esconde para dejar más página a la vista */
const altos = {}; function teclado() { const k = innerWidth; altos[k] = Math.max(altos[k] || 0, innerHeight); document.body.classList.toggle('teclado', innerHeight < altos[k] - 160); }
addEventListener('resize', teclado); teclado();

function pintar() {
  const t = T(); if (!t) return;
  if (!editando) { dir.value = t.url ? t.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : ''; }
  const c = $('#candado'), seguro = /^https:/i.test(t.url);
  c.hidden = editando || !t.url; c.className = seguro ? '' : 'mal'; c.innerHTML = seguro ? I.candado : 'No seguro';
  dir.setAttribute('aria-description', t.url ? (seguro ? 'Conexión segura' : 'Conexión sin cifrar') : '');
  $('#bRecargar').hidden = editando || !t.url; $('#bModo').hidden = editando; $('#bCancelar').hidden = !editando; $('#bLimpiar').hidden = !editando || !dir.value;
  $('#bRecargar').innerHTML = t.carga ? I.cerrar : I.recargar; $('#bRecargar').setAttribute('aria-label', t.carga ? 'Detener' : 'Recargar');
  $('#bModo').innerHTML = t.pc ? I.pc : I.tel; $('#bModo').setAttribute('aria-pressed', !!t.pc); $('#bModo').setAttribute('aria-label', t.pc ? 'Versión de computadora. Cambiar a teléfono' : 'Versión de teléfono. Cambiar a computadora');
  $('#progreso').classList.toggle('on', !!t.carga); $('#progreso i').style.transform = `scaleX(${(t.carga ? Math.max(8, t.prog || 0) : 0) / 100})`;
  $('#nAtras').disabled = !(t.atras || t.padre || t.falla || panel || editando); $('#nAde').disabled = !t.adelante; $('#nTabs .num').textContent = tabs.length > 99 ? '99+' : tabs.length;
  $('#nTabs').setAttribute('aria-label', 'Pestañas: ' + tabs.length + ' abiertas');
  $('#nTabs').setAttribute('aria-expanded', panel === 'pestanas'); $('#nHist').setAttribute('aria-expanded', panel === 'historial'); $('#nMas').setAttribute('aria-expanded', !menu.hidden);
}
/* Dibuja lo que va en el hueco cuando no hay página */
function contenido() {
  const t = T();
  if (editando) pSugerencias(); else if (panel) ({ pestanas: pPestanas, historial: pHistorial, ajustes: pAjustes })[panel]();
  else if (t && t.falla) pFalla(t); else if (t && !t.url && !t.espera) pInicio(); else hueco.innerHTML = '';
  hueco.scrollTop = 0; pintar(); ubicar();
}
function abrirPanel(p) { cerrarMenu(); finHallar(); editando = false; dir.blur(); panel = panel === p ? null : p; filtro = ''; contenido(); if (panel) hueco.focus(); }
const cerrarMenu = () => { if (!menu.hidden) { menu.hidden = true; pintar(); } };

/* ---- Pestañas ---- */
function nueva(url, o = {}) {
  const t = { id: o.id || 't' + Date.now().toString(36) + (++n), url: url || '', titulo: '', pc: o.pc == null ? aj.pc : o.pc, padre: o.padre || null, tipeada: !!o.tipeada };
  const i = o.padre ? tabs.findIndex(x => x.id === o.padre) : -1; if (i >= 0) tabs.splice(i + 1, 0, t); else tabs.push(t);
  if (o.fondo) { pintar(); if (panel === 'pestanas') pPestanas(); } else elegir(t.id);
  guardar('pestanas'); return t;
}
function elegir(id) {
  finHallar(); act = id; const t = T(); panel = null; editando = false; cerrarMenu();
  if (t.url || t.nativa) Nav.pedir('activar', { id, url: t.url, escritorio: !!t.pc }).catch(e => { t.falla = { tipo: 'otro', texto: e.message, url: t.url }; contenido(); });
  contenido(); guardar('pestanas');
}
function cerrar(id) {
  const i = tabs.findIndex(t => t.id === id); if (i < 0) return; const t = tabs[i];
  Nav.pedir('cerrar', { id }); tabs.splice(i, 1); tabs.forEach(x => { if (x.padre === id) x.padre = null; });
  if (act === id) {
    const era = panel, sig = por(t.padre) || tabs[i] || tabs[i - 1];
    if (sig) elegir(sig.id); else nueva(); if (era === 'pestanas' && tabs.length && sig) { panel = era; contenido(); }
  } else if (panel === 'pestanas') { const y = hueco.scrollTop; pPestanas(); hueco.scrollTop = y; pintar(); }
  guardar('pestanas');
}
function ir(d, t = T()) {
  if (!d) return; if (typeof d === 'string') d = { url: d };
  const habia = !!t.url; t.url = d.url; t.titulo = ''; t.falla = null; t.tipeada = !!d.probable; t.carga = true; t.prog = 5; panel = null; editando = false; dir.blur(); foco = true;
  Nav.pedir(habia || t.nativa ? 'cargar' : 'activar', { id: t.id, url: d.url, escritorio: !!t.pc }).catch(e => { t.carga = false; t.falla = { tipo: 'otro', texto: e.message, url: t.url }; contenido(); });
  contenido(); guardar('pestanas');
}
function inicio() { const t = T(); if (!t.url) { panel = null; contenido(); return; } nueva(); }
function modo() {
  const t = T(); t.pc = !t.pc; t.falla = null; if (t.url) t.carga = true; Nav.pedir('escritorio', { id: t.id, si: t.pc }); avisar(t.pc ? 'Versión de computadora' : 'Versión de teléfono'); cerrarMenu(); contenido(); guardar('pestanas');
}
const pagDe = (l, x) => l.map(x).join('');
function pPestanas() {
  hueco.innerHTML = `<div class="cab"><h1>${tabs.length === 1 ? '1 pestaña' : tabs.length + ' pestañas'}</h1><button class="btn fuerte" data-nueva>${I.suma} Nueva</button></div>
    <div class="lista dos">${pagDe(tabs, t => `<div class="lin${t.id === act ? ' act' : ''}" data-id="${esc(t.id)}"><button data-ver ${t.id === act ? 'aria-current="true"' : ''}>${t.url ? inicial(t.url) : `<span class="ini" style="--c:#51626f">•</span>`}<span class="t"><b>${esc(nombre(t))}</b><small>${esc(t.url ? sitio(t.url) : 'Página de inicio')}${t.pc ? ' · computadora' : ''}</small></span></button><button class="ic" data-x aria-label="Cerrar ${esc(nombre(t))}">${I.cerrar}</button></div>`)}</div>
    ${tabs.length > 1 ? '<div class="fila" style="margin-top:18px"><button class="btn" data-otras>Cerrar las demás</button><button class="btn malo" data-todas>Cerrar todas</button></div>' : ''}`;
  hueco.onclick = e => {
    const l = e.target.closest('.lin'); if (e.target.closest('[data-nueva]')) return void nueva();
    if (l) { if (e.target.closest('[data-x]')) cerrar(l.dataset.id); else elegir(l.dataset.id); return; }
    if (e.target.closest('[data-otras]')) confirmar('¿Cerrar las demás pestañas?', `Se cierran ${tabs.length - 1} y queda solo la actual.`, 'Cerrar', () => { tabs.filter(t => t.id !== act).forEach(t => Nav.pedir('cerrar', { id: t.id })); tabs = [T()]; tabs[0].padre = null; guardar('pestanas'); contenido(); });
    if (e.target.closest('[data-todas]')) confirmar('¿Cerrar todas las pestañas?', 'El historial no se borra.', 'Cerrar todas', () => { tabs.forEach(t => Nav.pedir('cerrar', { id: t.id })); tabs = []; act = null; nueva(); });
  };
}

/* ---- Inicio, sugerencias y fallas ---- */
const linea = (x, q) => `<div class="lin" data-u="${esc(x.u)}"><button data-ir>${inicial(x.u)}<span class="t"><b>${esc(x.t || sitio(x.u))}</b><small>${esc(q || sitio(x.u))}</small></span></button>`;
function recientes(k) { const v = new Set(favs.map(f => f.u)), o = []; for (const h of hist) { const s = sitio(h.u); if (!v.has(h.u) && !v.has(s)) { v.add(s); o.push(h); } if (o.length >= k) break; } return o; }
function pInicio() {
  const r = recientes(6);
  hueco.innerHTML = `<h1>${favs.length ? 'Favoritos' : 'Empezá por la barra de arriba'}</h1>${favs.length ? `<div class="lista dos">${pagDe(favs, f => linea(f) + `<button class="ic" data-qf aria-label="Quitar ${esc(f.t || f.u)} de favoritos">${I.cerrar}</button></div>`)}</div>` : '<p class="nota">Escribí una dirección o lo que quieras buscar. En cualquier página, tocá Más y después Favorito para tenerla acá.</p>'}
    ${r.length ? `<h2>Visitados hace poco</h2><div class="lista dos">${pagDe(r, h => linea(h) + '</div>')}</div>` : ''}`;
  hueco.onclick = e => { const l = e.target.closest('.lin'); if (!l) return; if (e.target.closest('[data-qf]')) { favs = favs.filter(f => f.u !== l.dataset.u); guardar('favoritos'); contenido(); } else ir(l.dataset.u); };
}
const plano = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function pSugerencias() {
  const q = dir.value.trim(), t = T(), d = destino(q), p = plano(q).split(/\s+/).filter(Boolean), v = new Set(), o = [];
  const intacta = t.url && q === t.url;
  if (q && !intacta) for (const x of [...favs, ...hist]) { if (v.has(x.u)) continue; const s = plano((x.t || '') + ' ' + x.u); if (p.every(w => s.includes(w))) { v.add(x.u); o.push(x); } if (o.length >= 8) break; }
  const buscar = MOTORES[aj.motor][1] + encodeURIComponent(q);
  hueco.innerHTML = `<div class="lista" style="padding-top:12px">${q && !intacta ? (d.probable || d.url === q ? `<div class="lin" data-dir><button>${I.adelante}<span class="t"><b>Ir a ${esc(q)}</b></span></button></div>` : '') + `<div class="lin" data-u="${esc(buscar)}"><button>${I.lupa}<span class="t"><b>${esc(q)}</b><small>Buscar en ${MOTORES[aj.motor][0]}</small></span></button></div>` : ''}
    ${intacta ? `<div class="lin" data-copiar><button>${I.compartir}<span class="t"><b>Copiar esta dirección</b><small>${esc(t.url)}</small></span></button></div>` : ''}${pagDe(q && !intacta ? o : recientes(6), x => linea(x, x.u.replace(/^https?:\/\//, '')) + '</div>')}</div>`;
  hueco.onclick = e => { const l = e.target.closest('.lin'); if (!l) return; if ('copiar' in l.dataset) { Nav.pedir('copiar', { texto: t.url }); dejar(); } else ir('dir' in l.dataset ? d : l.dataset.u); };
}
function pFalla(t) {
  const f = t.falla, h = sitio(f.url || t.url), M = {
    nombre: ['No encontré ese sitio', `Revisá que “${h}” esté bien escrito y que haya internet.`], conexion: ['No hubo respuesta', `${h} no contesta, o no hay internet en este momento.`],
    certificado: ['La conexión no es segura', `${h} no pudo demostrar que es quien dice ser. Alguien podría estar en el medio, así que no se abre.`], memoria: ['La página se cerró', 'Necesitaba más memoria de la disponible.'], otro: ['No se pudo abrir la página', f.texto || '']
  }[f.tipo] || ['No se pudo abrir la página', ''];
  const sin = t.tipeada && /^https:/i.test(f.url || '') && f.tipo !== 'nombre' && f.tipo !== 'certificado';
  hueco.innerHTML = `<div class="falla"><h1>${M[0]}</h1><p>${esc(M[1])}</p><div class="fila"><button class="btn fuerte" data-r>${I.recargar} Reintentar</button>${sin ? '<button class="btn" data-h>Probar sin cifrado</button>' : `<button class="btn" data-b>Buscar “${esc(h)}”</button>`}</div>${sin ? '<p>Algunos sitios viejos solo funcionan sin cifrado. No escribas contraseñas ahí.</p>' : ''}</div>`;
  hueco.onclick = e => { if (e.target.closest('[data-r]')) recargar(); if (e.target.closest('[data-h]')) ir(f.url.replace(/^https:/i, 'http:')); if (e.target.closest('[data-b]')) ir(MOTORES[aj.motor][1] + encodeURIComponent(h)); };
}
function recargar() { const t = T(); if (t.carga) { Nav.pedir('detener', { id: t.id }); t.carga = false; pintar(); return; } t.falla = null; t.carga = true; t.prog = 5; Nav.pedir('recargar', { id: t.id }); contenido(); }

/* ---- Historial y datos ---- */
const DIA = 864e5, dia0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
function rotulo(h) { const k = Math.round((dia0(Date.now()) - dia0(h)) / DIA); return k <= 0 ? 'Hoy' : k === 1 ? 'Ayer' : new Date(h).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase()); }
function pHistorial() {
  hueco.innerHTML = `<div class="segs" role="tablist">${[['historial', 'Historial'], ['datos', 'Mis datos']].map(([k, x]) => `<button role="tab" data-s="${k}" aria-selected="${seg === k}">${x}</button>`).join('')}</div><div id="dentro"></div>`;
  const d = $('#dentro'); hueco.onclick = e => { const b = e.target.closest('[data-s]'); if (b) { seg = b.dataset.s; pHistorial(); } };
  if (seg === 'datos') { pDatos(d); return; }
  if (!hist.length) { d.innerHTML = `<p class="nota">${aj.guardar ? 'Las páginas que visites van a aparecer acá.' : 'El historial está apagado. Podés prenderlo en Mis datos.'}</p>`; return; }
  d.innerHTML = '<input class="busca" type="search" placeholder="Buscar en el historial" aria-label="Buscar en el historial" autocomplete="off"><div id="hl"></div>'; let cuantos = 150;
  const q = d.querySelector('input'), hl = $('#hl'); q.value = filtro;
  const lista = () => {
    const p = plano(filtro).split(/\s+/).filter(Boolean), l = hist.filter(h => { const s = plano((h.t || '') + ' ' + h.u); return p.every(w => s.includes(w)); }); let r = '', o = '';
    l.slice(0, cuantos).forEach(h => { const k = rotulo(h.h); if (k !== r) { o += (r ? '</div>' : '') + `<h2>${esc(k)}</h2><div class="lista">`; r = k; } o += linea(h, new Date(h.h).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) + ' · ' + sitio(h.u)) + `<button class="ic" data-h="${h.h}" aria-label="Quitar ${esc(h.t || sitio(h.u))} del historial">${I.cerrar}</button></div>`; });
    hl.innerHTML = l.length ? o + '</div>' + (l.length > cuantos ? '<div class="fila" style="margin-top:14px"><button class="btn" data-mas>Ver más</button></div>' : '') : '<p class="nota">Nada coincide con esa búsqueda.</p>';
  };
  q.oninput = () => { filtro = q.value; cuantos = 150; lista(); }; lista();
  hl.onclick = e => { const l = e.target.closest('.lin'), x = e.target.closest('[data-h]'); if (e.target.closest('[data-mas]')) { cuantos += 300; lista(); return; } if (!l) return; if (x) { hist = hist.filter(h => !(h.h === +x.dataset.h && h.u === l.dataset.u)); guardar('historial'); if (hist.length) lista(); else pHistorial(); } else ir(l.dataset.u); };
}
const chk = (id, t, s, v) => `<label class="op"><span>${t}<small>${s}</small></span><input type="checkbox" id="${id}" ${v ? 'checked' : ''}></label>`;
function pDatos(d) {
  d.innerHTML = `<h2>Qué se guarda</h2>${chk('kG', 'Guardar el historial', 'Queda solo en este teléfono', aj.guardar)}${chk('kT', 'Permitir cookies de terceros', 'Sirven para seguirte de un sitio a otro. Prendelo solo si algún sitio no funciona', aj.terceros)}
    <h2>Borrar datos</h2>${chk('bH', 'Historial', hist.length === 1 ? '1 visita' : hist.length + ' visitas', true)}<div class="op" id="fR"><span>Desde cuándo<small>Solo para el historial</small></span><select id="rango" aria-label="Desde cuándo"><option value="0">Todo</option><option value="1">Última hora</option><option value="24">Último día</option><option value="168">Última semana</option></select></div>
    ${chk('bC', 'Cookies', 'Se cierran las sesiones de todos los sitios', false)}${chk('bS', 'Datos guardados por los sitios', 'Preferencias, borradores y contenido sin conexión', false)}${chk('bK', 'Archivos temporales', 'Libera espacio. Los sitios tardan un poco más la primera vez', false)}
    <div class="fila" style="margin-top:16px"><button class="btn malo" id="borrar">Borrar lo marcado</button></div><p class="nota">Los favoritos y las descargas no se tocan.</p>`;
  const v = id => $('#' + id).checked;
  $('#kG').onchange = e => { aj.guardar = e.target.checked; guardar('ajustes'); }; $('#kT').onchange = e => { aj.terceros = e.target.checked; Nav.pedir('ajustar', { terceros: aj.terceros }); guardar('ajustes'); };
  const u = () => { $('#fR').hidden = !v('bH'); $('#borrar').disabled = !['bH', 'bC', 'bS', 'bK'].some(v); }; ['bH', 'bC', 'bS', 'bK'].forEach(k => { $('#' + k).onchange = u; }); u();
  $('#borrar').onclick = () => {
    const H = v('bH'), r = +$('#rango').value, o = { cookies: v('bC'), sitios: v('bS'), cache: v('bK'), recorrido: H && !r }, l = [H && 'el historial', o.cookies && 'las cookies', o.sitios && 'los datos de los sitios', o.cache && 'los archivos temporales'].filter(Boolean);
    confirmar('¿Borrar estos datos?', 'Se borra ' + (l.length > 1 ? l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1] : l[0]) + '. No se puede deshacer.', 'Borrar', async () => {
      if (H) { const c = Date.now() - r * 36e5; hist = r ? hist.filter(h => h.h < c) : []; volcar('historial'); }
      try { await Nav.pedir('borrar', o); avisar('Datos borrados'); } catch (e) { avisar('No se pudo borrar todo'); } if (o.recorrido) tabs.forEach(t => { t.atras = t.adelante = false; }); contenido();
    });
  };
}
function confirmar(t, x, si, f) {
  dlg.innerHTML = `<h2>${esc(t)}</h2><p>${esc(x)}</p><div class="fila"><button class="btn" data-n>Cancelar</button><button class="btn malo" data-y>${esc(si)}</button></div>`; dlg.showModal(); ubicar();
  dlg.onclick = e => { if (e.target.closest('[data-y]')) { dlg.close(); f(); } else if (e.target.closest('[data-n]') || e.target === dlg) dlg.close(); };
}
dlg.addEventListener('close', ubicar);

/* ---- Ajustes ---- */
function pAjustes() {
  const sel = (id, t, s, o, v) => `<label class="op"><span>${t}${s ? `<small>${s}</small>` : ''}</span><select id="${id}">${o.map(([k, x]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
  hueco.innerHTML = `<h1>Ajustes</h1>${sel('aM', 'Buscador', '', Object.entries(MOTORES).map(([k, x]) => [k, x[0]]), aj.motor)}${sel('aT', 'Colores', 'De la barra y los menús', [['auto', 'Como el teléfono'], ['claro', 'Claros'], ['oscuro', 'Oscuros']], aj.tema)}
    ${chk('aP', 'Abrir siempre la versión de computadora', 'Vale para las pestañas nuevas', aj.pc)}<h2>En el teléfono</h2><div class="fila"><button class="btn" id="aD">Usarlo como navegador predeterminado</button></div><p class="nota">Android abre sus ajustes: elegí “App de navegador” y después Baqueano. Desde ahí, los enlaces de tus otras apps se abren acá.</p>`;
  hueco.onclick = null; $('#aM').onchange = e => { aj.motor = e.target.value; guardar('ajustes'); }; $('#aT').onchange = e => { aj.tema = e.target.value; tema(); guardar('ajustes'); }; $('#aP').onchange = e => { aj.pc = e.target.checked; guardar('ajustes'); };
  $('#aD').onclick = () => Nav.pedir('predeterminado').catch(e => avisar(e.message));
}
const osc = matchMedia('(prefers-color-scheme:dark)');
function tema() { document.documentElement.dataset.tema = aj.tema === 'oscuro' || (aj.tema === 'auto' && osc.matches) ? 'oscuro' : 'claro'; if (Nav.Barras) Nav.Barras.setStyle({ style: 'DARK' }).catch(() => {}); }
osc.addEventListener('change', tema);

/* ---- Menú Más ---- */
function pMenu() {
  const t = T(), f = favs.some(x => x.u === t.url), h = !t.url || t.falla ? 'disabled' : '';
  menu.innerHTML = [['nueva', I.suma, 'Nueva pestaña'], ['inicio', I.casa, 'Inicio'], ['modo', t.pc ? I.tel : I.pc, t.pc ? 'Versión de teléfono' : 'Versión de computadora'], ['hallar', I.lupa, 'Buscar en la página', h], ['fav', I.estrella, f ? 'Quitar de favoritos' : 'Favorito', h], ['compartir', I.compartir, 'Compartir', h], ['descargas', I.bajar, 'Descargas'], ['ajustes', I.ajustes, 'Ajustes']]
    .map(([k, i, x, d]) => `<button data-m="${k}" ${d || ''}>${i}${x}</button>`).join('');
}
menu.onclick = e => {
  const b = e.target.closest('[data-m]'); if (!b) return; const t = T(), k = b.dataset.m; if (k !== 'modo') cerrarMenu();
  if (k === 'nueva') { nueva(); escribir(); } if (k === 'inicio') inicio(); if (k === 'modo') modo(); if (k === 'ajustes') { panel = null; abrirPanel('ajustes'); }
  if (k === 'compartir') Nav.pedir('compartir', { texto: t.url }); if (k === 'descargas') Nav.pedir('descargas').catch(x => avisar(x.message));
  if (k === 'fav') { const f = favs.some(x => x.u === t.url); favs = f ? favs.filter(x => x.u !== t.url) : [...favs, { u: t.url, t: t.titulo || sitio(t.url) }]; avisar(f ? 'Quitado de favoritos' : 'Agregado a favoritos'); guardar('favoritos'); }
  if (k === 'hallar') { if (panel) { panel = null; contenido(); } $('#barra').hidden = true; $('#hallar').hidden = false; $('#hTexto').value = ''; $('#hCuenta').textContent = ''; $('#hTexto').focus(); }
};

/* ---- Buscar en la página ---- */
const hallando = () => !$('#hallar').hidden;
function finHallar() { if (!hallando()) return; Nav.pedir('buscar', { id: act, texto: '', paso: 0 }); $('#hallar').hidden = true; $('#barra').hidden = false; $('#hTexto').blur(); }
const paso = k => { if ($('#hTexto').value) Nav.pedir('buscar', { id: act, texto: $('#hTexto').value, paso: k }); };
$('#hTexto').oninput = e => { if (!e.target.value) $('#hCuenta').textContent = ''; Nav.pedir('buscar', { id: act, texto: e.target.value, paso: 0 }); };
$('#hallar').onsubmit = e => { e.preventDefault(); paso(1); }; $('#hAnt').onclick = () => paso(-1); $('#hFin').onclick = finHallar;
Nav.al('hallados', o => { if (hallando() && $('#hTexto').value) $('#hCuenta').textContent = o.actual + ' de ' + o.total; });

/* ---- Barra de dirección ---- */
function escribir() { dir.focus(); }
function dejar() { editando = false; dir.blur(); contenido(); }
dir.addEventListener('focus', () => { if (editando) return; cerrarMenu(); panel = null; editando = true; dir.value = T().url; dir.select(); contenido(); });
dir.oninput = () => { $('#bLimpiar').hidden = !dir.value; pSugerencias(); };
$('#barra').onsubmit = e => { e.preventDefault(); const d = destino(dir.value); if (d) ir(d); };
$('#bLimpiar').onclick = () => { dir.value = ''; dir.focus(); dir.oninput(); }; $('#bCancelar').onclick = dejar; $('#bRecargar').onclick = recargar; $('#bModo').onclick = modo;

/* ---- Botones ---- */
$('#nav').innerHTML = `<button id="nAtras">${I.atras}Atrás</button><button id="nAde">${I.adelante}Adelante</button><button id="nTabs"><span class="num"></span>Pestañas</button><button id="nHist">${I.hist}Historial</button><button id="nMas">${I.mas}Más</button>`;
$('#nAde').onclick = () => { cerrarMenu(); if (panel) { panel = null; } T().falla = null; Nav.pedir('adelante', { id: act }); contenido(); };
$('#nTabs').onclick = () => abrirPanel('pestanas'); $('#nHist').onclick = () => { seg = 'historial'; abrirPanel('historial'); };
$('#nMas').onclick = () => { if (menu.hidden) { if (editando) dejar(); finHallar(); pMenu(); menu.hidden = false; } else menu.hidden = true; pintar(); };
$('#nAtras').onclick = () => atras();
/* Atrás: primero cierra lo que esté abierto, después retrocede en la página, después cierra la pestaña que abrió un enlace */
async function atras(sistema) {
  if (dlg.open) { dlg.close(); return; } if (!menu.hidden) { cerrarMenu(); if (sistema) return; }
  if (hallando()) { finHallar(); if (sistema) return; } if (editando) { dejar(); return; } if (panel) { panel = null; contenido(); return; }
  const t = T(); const r = await Nav.pedir('atras', { id: t.id });
  if (r.hecho) { if (t.falla) { t.falla = null; contenido(); } return; }
  if (t.padre && por(t.padre)) { cerrar(t.id); return; }
  if (t.falla) { t.falla = null; t.url = ''; t.titulo = ''; t.nativa = true; t.espera = false; contenido(); guardar('pestanas'); return; }
  if (sistema && Nav.App) Nav.App.minimizeApp();
}
if (Nav.App) Nav.App.addListener('backButton', () => atras(true));

/* ---- Lo que avisa Android ---- */
Nav.al('empieza', o => { const t = por(o.id); if (!t) return; t.carga = true; t.falla = null; if (t.id === act) { finHallar(); contenidoSuave(); } });
/* Refresca sin pisar un panel que la persona está usando */
function contenidoSuave() { if (panel || editando) { pintar(); return; } if (hueco.innerHTML && verPagina()) hueco.innerHTML = ''; pintar(); ubicar(); }
Nav.al('estado', o => {
  const t = por(o.id); if (!t || (t.falla && !o.url)) return; const antes = t.url + t.titulo;
  if (o.url) t.url = o.url; if (o.titulo && !/^(https?:|about:)/.test(o.titulo) && o.titulo !== t.url.replace(/^https?:\/\//, '')) { t.titulo = o.titulo; const h = hist[0] && hist.slice(0, 30).find(x => x.u === t.url); if (h && h.t !== t.titulo) { h.t = t.titulo; guardar('historial'); } }
  t.prog = o.progreso; t.carga = o.progreso < 100; t.atras = o.atras; t.adelante = o.adelante;
  if (antes !== t.url + t.titulo) { guardar('pestanas'); if (panel === 'pestanas') { const y = hueco.scrollTop; pPestanas(); hueco.scrollTop = y; } } if (t.id === act) contenidoSuave();
});
Nav.al('visita', o => {
  const t = por(o.id); if (t) t.titulo = ''; if (!aj.guardar) return;
  if (hist[0] && hist[0].u === o.url && Date.now() - hist[0].h < 6e4) return; hist.unshift({ u: o.url, t: '', h: Date.now() }); if (hist.length > 5000) hist.length = 5000; guardar('historial');
});
Nav.al('falla', o => { const t = por(o.id); if (!t) return; t.carga = false; t.falla = o; if (/^http/.test(o.url)) t.url = o.url; if (hist[0] && hist[0].u === o.url && !hist[0].t) { hist.shift(); guardar('historial'); } if (t.id === act) { if (panel || editando) pintar(); else contenido(); } });
Nav.al('ventana', o => { const t = nueva('', { id: o.id, padre: o.padre, pc: o.escritorio, fondo: true }); t.nativa = true; t.carga = true; t.espera = true; elegir(t.id); });
Nav.al('pestana', o => { nueva(o.url, { padre: o.padre, pc: o.escritorio, fondo: o.fondo }); });
Nav.al('cerrada', o => cerrar(o.id));
Nav.al('abrir', o => { if (listo) nueva(o.url); else enCola = o.url; });

/* ---- Arranque ---- */
let listo = false, enCola = '';
$('#bLimpiar').innerHTML = I.cerrar; $('#hAnt').innerHTML = I.arriba; $('#hSig').innerHTML = I.abajo; $('#hFin').innerHTML = I.cerrar;
(async () => {
  const [p, h, f, a, i] = await Promise.all([leer('pestanas', null), leer('historial', []), leer('favoritos', []), leer('ajustes', {}), Nav.pedir('inicial').catch(() => ({ url: '' }))]);
  hist = Array.isArray(h) ? h : []; favs = Array.isArray(f) ? f : []; Object.assign(aj, a); if (!MOTORES[aj.motor]) aj.motor = 'google'; tema(); Nav.pedir('ajustar', { terceros: aj.terceros });
  tabs = p && Array.isArray(p.tabs) ? p.tabs.map(t => ({ ...t, padre: null })) : []; const u = enCola || (i && i.url); listo = true;
  if (u) nueva(u); else if (tabs.length) elegir(por(p.act) ? p.act : tabs[0].id); else nueva();
})();
