import { crearPaila } from './paila.js';
import { crearCono } from './cono.js';

const SABORES = {
  mora:       { nombre: 'mora',       jugo: [.90, .04, .44], crema: [1, .26, .62], bola: [.72, .06, .36], pepas: .5 },
  maracuya:   { nombre: 'maracuyá',   jugo: [1, .76, .02],   crema: [1, .90, .30],   bola: [1, .70, .08],   pepas: .35 },
  naranjilla: { nombre: 'naranjilla', jugo: [.62, .80, .04], crema: [.80, .95, .28], bola: [.62, .74, .10], pepas: .15 },
  taxo:       { nombre: 'taxo',       jugo: [1, .42, .08],   crema: [1, .62, .34],   bola: [1, .42, .16],   pepas: .3 },
  guanabana:  { nombre: 'guanábana',  jugo: [.90, .90, .76], crema: [.99, .97, .90], bola: [.98, .95, .84], pepas: .1 },
};
const PRECIOS = [0, 1.5, 2.25, 3]; // de ejemplo, por número de bolas
const MAX_BOLAS = 3;

const $ = (id) => document.getElementById(id);
const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const dinero = (n) => '$' + n.toFixed(2);
const acotar = (n, a, b) => Math.min(b, Math.max(a, n));

/* ---------- Color que inunda la sección ---------- */
const mareas = new WeakMap();
function inundar(seccion, sabor, x, y) {
  if (seccion.dataset.sabor === sabor) return;
  const marea = seccion.querySelector('.marea');
  const anterior = getComputedStyle(seccion).getPropertyValue('--fondo');
  mareas.get(seccion)?.cancel();
  seccion.dataset.sabor = sabor;
  if (seccion === portada) {
    const estilo = getComputedStyle(seccion);
    document.documentElement.style.setProperty('--tinta-cabecera', estilo.getPropertyValue('--tinta'));
    document.querySelector('meta[name=theme-color]').content = estilo.getPropertyValue('--fondo').trim();
  }
  if (quieto.matches) return;
  seccion.style.background = anterior;
  marea.style.cssText = 'visibility:visible;background:var(--fondo)';
  const caja = seccion.getBoundingClientRect();
  const centro = `${x - caja.left}px ${y - caja.top}px`;
  const radio = Math.hypot(caja.width, caja.height);
  const anim = marea.animate(
    { clipPath: [`circle(0 at ${centro})`, `circle(${radio}px at ${centro})`] },
    { duration: 850, easing: 'cubic-bezier(.5,0,.3,1)' });
  mareas.set(seccion, anim);
  anim.onfinish = anim.oncancel = () => { seccion.style.background = ''; marea.style.cssText = ''; };
}
const centroDe = (el) => { const c = el.getBoundingClientRect(); return [c.left + c.width / 2, c.top + c.height / 2]; };
const icono = (id) => `<svg aria-hidden="true"><use href="#f-${id}"/></svg><span>${SABORES[id].nombre}</span>`;

/* ---------- Paila ---------- */
const portada = $('paila'), escenario = $('escenario'), lienzoPaila = $('lienzo-paila');
const paila = crearPaila(lienzoPaila);
let pailaLista = false; // mientras compila se ve la paila dibujada en CSS

const giro = { sabor: 'mora', angulo: 0, velocidad: 0, cuajado: 0, tiempo: 0 };
const mezcla = { jugo: [...SABORES.mora.jugo], crema: [...SABORES.mora.crema], pepas: SABORES.mora.pepas };
let calidad = Math.min(devicePixelRatio, 1.5), lentos = 0;

$('frutas').insertAdjacentHTML('beforeend', Object.keys(SABORES).map((id) =>
  `<label class="fruta"><input type="radio" name="fruta" value="${id}" ${id === 'mora' ? 'checked' : ''}>${icono(id)}</label>`).join(''));

$('frutas').addEventListener('change', (e) => {
  const id = e.target.value;
  const soltar = () => {
    giro.sabor = id;
    giro.cuajado = 0;
    giro.velocidad += quieto.matches ? 0 : 3;
    inundar(portada, id, ...centroDe(escenario));
    $('proceso').dataset.sabor = id;
    contarEstado();
    encender();
  };
  if (quieto.matches) return soltar();
  // La fruta salta del botón a la paila y al caer cambia el color
  const [x0, y0] = centroDe(e.target), [x1, y1] = centroDe(escenario);
  const fruta = document.createElement('div');
  fruta.className = 'cayendo';
  fruta.innerHTML = `<svg width="100%" height="100%"><use href="#f-${id}"/></svg>`;
  document.body.append(fruta);
  const en = (x, y, r, s) => `translate(${x - 40}px,${y - 40}px) rotate(${r}deg) scale(${s})`;
  fruta.animate([
    { transform: en(x0, y0, 0, 1), easing: 'cubic-bezier(.2,.7,.5,1)' },
    { transform: en((x0 + x1) / 2, Math.min(y0, y1) - 90, 200, 1.7), easing: 'cubic-bezier(.5,0,.9,.4)' },
    { transform: en(x1, y1, 420, .5) },
  ], { duration: 620 }).onfinish = () => { fruta.remove(); if (e.target.checked) soltar(); };
});

let estadoPrevio = '';
function contarEstado() {
  const { cuajado: c, sabor } = giro, n = SABORES[sabor].nombre;
  const texto = c >= 1 ? `¡Cuajó! Helado de ${n}` : c > .66 ? 'Ya casi, sigue' : c > .3 ? 'Se está escarchando' : `Jugo de ${n}`;
  $('avance').value = c;
  if (texto === estadoPrevio) return; // evita que el lector de pantalla repita
  estadoPrevio = $('estado').textContent = texto;
  $('girar').textContent = c >= 1 ? 'Servir en mi cono' : 'Girar la paila';
}

$('girar').addEventListener('click', () => {
  if (giro.cuajado >= 1) {
    servir(giro.sabor);
    giro.cuajado = 0;
    contarEstado();
    $('cono').scrollIntoView();
    $('pedir').focus({ preventScroll: true });
    return;
  }
  $('pista').classList.add('vista');
  if (quieto.matches) { giro.angulo += .9; giro.cuajado = Math.min(1, giro.cuajado + .2); contarEstado(); }
  else giro.velocidad = Math.min(12, giro.velocidad + 6);
  encender();
});

let arrastre = null;
const anguloDe = (e) => { const [x, y] = centroDe(escenario); return Math.atan2(e.clientY - y, e.clientX - x); };
escenario.addEventListener('pointerdown', (e) => {
  escenario.setPointerCapture(e.pointerId);
  arrastre = { a: anguloDe(e), t: e.timeStamp };
  $('pista').classList.add('vista');
});
escenario.addEventListener('pointermove', (e) => {
  if (!arrastre) return;
  const a = anguloDe(e), dt = Math.max(8, e.timeStamp - arrastre.t) / 1000;
  const d = Math.atan2(Math.sin(a - arrastre.a), Math.cos(a - arrastre.a));
  giro.velocidad += (acotar(d / dt, -12, 12) - giro.velocidad) * .25;
  arrastre = { a, t: e.timeStamp };
  encender();
});
for (const fin of ['pointerup', 'pointercancel']) escenario.addEventListener(fin, () => { arrastre = null; });

let cuadro = 0, previo = 0, portadaVisible = true;
function encender() { if (!cuadro && portadaVisible) { previo = performance.now(); cuadro = requestAnimationFrame(pintar); } }
function pintar(ahora) {
  cuadro = 0;
  const real = Math.max(0, ahora - previo), dt = Math.min(real / 1000, .05);
  previo = ahora;
  // Si el equipo no llega, baja la resolución antes que la fluidez
  // (los fotogramas largos de la compilación no cuentan)
  lentos = pailaLista && real > 26 && real < 250 ? lentos + 1 : Math.max(0, lentos - 1);
  if (lentos > 24 && calidad > .6) { calidad *= .75; lentos = 0; medirPaila(); }

  const reposo = quieto.matches ? 0 : .55;
  giro.velocidad += (reposo * (Math.sign(giro.velocidad) || 1) - giro.velocidad) * Math.min(1, dt * .9);
  giro.angulo += giro.velocidad * dt;
  giro.tiempo += dt;
  const batido = Math.abs(giro.velocidad) - 1.2;
  if (batido > 0 && giro.cuajado < 1) { giro.cuajado = Math.min(1, giro.cuajado + batido * dt * .035); contarEstado(); }

  const meta = SABORES[giro.sabor], k = quieto.matches ? 1 : Math.min(1, dt * 4);
  let cambia = false;
  for (const c of ['jugo', 'crema']) meta[c].forEach((v, i) => { const d = v - mezcla[c][i]; if (Math.abs(d) > .002) cambia = true; mezcla[c][i] += d * k; });
  mezcla.pepas += (meta.pepas - mezcla.pepas) * k;

  if (paila) {
    paila.setSabor(mezcla);
    pailaLista = paila.dibujar({ ...giro, velocidad: Math.abs(giro.velocidad) });
    lienzoPaila.classList.toggle('lista', pailaLista);
  }
  $('cuchara').style.transform = `rotate(${24 + Math.sin(giro.angulo * 1.3) * Math.min(9, 1.5 + Math.abs(giro.velocidad))}deg)`;
  if (!quieto.matches || cambia || (paila && !pailaLista) || Math.abs(giro.velocidad) > .02) encenderSiguiente();
}
function encenderSiguiente() { if (portadaVisible) cuadro = requestAnimationFrame(pintar); }
function medirPaila() { paila?.redimensionar(escenario.clientWidth, escenario.clientHeight, calidad); }
new ResizeObserver(() => { medirPaila(); encender(); }).observe(escenario);
new IntersectionObserver(([e]) => { portadaVisible = e.isIntersecting; encender(); }).observe(escenario);
lienzoPaila.addEventListener('webglcontextrestored', encender);

/* ---------- Corte del proceso, movido por el scroll ---------- */
const capas = [...document.querySelectorAll('.capa')], pasos = [...document.querySelectorAll('.pasos li')];
{ // Paja y hielo con posiciones fijas repetibles
  let s = 7; const azar = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let paja = '', hielo = '';
  for (let i = 0; i < 90; i++) { const x = 105 + azar() * 380, y = 390 + azar() * 34; paja += `<path d="M${x} ${y}l${10 + azar() * 30} ${azar() * 24 - 12}" stroke="${azar() > .5 ? '#ffd25e' : '#d99a22'}" stroke-width="4" stroke-linecap="round"/>`; }
  for (let y = 196; y < 392; y += 22) for (let x = 96 + (y - 190) * .11; x < 500 - (y - 190) * .11; x += 25) {
    hielo += `<rect x="${x + azar() * 8 - 4}" y="${y + azar() * 8 - 4}" width="${20 + azar() * 9}" height="${19 + azar() * 7}" rx="4" fill="${['#fff', '#d8f5ff', '#8ed8f2', '#5bbfe6'][azar() * 4 | 0]}" transform="rotate(${azar() * 50 - 25} ${x + 12} ${y + 11})"/>`;
    if (azar() > .6) hielo += `<circle cx="${x + azar() * 20}" cy="${y + azar() * 20}" r="2.6" fill="#0d3350"/>`;
  }
  $('paja').innerHTML = paja; $('hielo').innerHTML = hielo;
}
$('proceso').dataset.sabor = 'mora';
function moverProceso() {
  const alto = innerHeight, caja = $('proceso').getBoundingClientRect();
  if (caja.top > alto || caja.bottom < 0) return;
  const avances = pasos.map((p, i) => quieto.matches || i === 0 ? 1 : acotar((alto * .98 - p.getBoundingClientRect().top) / (alto * .4), 0, 1));
  for (const capa of capas) {
    const i = +capa.dataset.paso; if (i === 0) continue;
    const e = 1 - (1 - avances[i]) ** 3;
    if (i !== 2) capa.setAttribute('transform', `translate(0 ${(1 - e) * -480})`);
  }
  // El jugo sube y la superficie ondea con el scroll
  const nivel = 356 - 116 * avances[2], fase = scrollY / 45, onda = quieto.matches ? 0 : 7;
  const semi = 164 * Math.sqrt(Math.max(0, 1 - ((nivel - 176) / 184) ** 2));
  let d = `M${300 - semi} ${nivel}`;
  for (let x = -semi; x <= semi; x += 8) d += `L${300 + x} ${nivel + Math.sin(x / 26 + fase) * onda * (1 - (x / semi) ** 2)}`;
  d += `L${300 + semi} ${nivel}`;
  for (let a = nivel; a <= 360; a += 6) d += `L${300 + 164 * Math.sqrt(Math.max(0, 1 - ((a - 176) / 184) ** 2))} ${a}`;
  for (let a = 360; a >= nivel; a -= 6) d += `L${300 - 164 * Math.sqrt(Math.max(0, 1 - ((a - 176) / 184) ** 2))} ${a}`;
  $('jugo').setAttribute('d', avances[2] > 0 ? d + 'Z' : '');
  const chorro = avances[2] > 0 && avances[2] < 1;
  $('gotas').innerHTML = chorro ? `<path d="M286 -20h26l-6 ${nivel + 20}h-14Z"/>` : '';
  $('cuchara-corte').setAttribute('transform', `rotate(${avances[3] >= 1 && !quieto.matches ? Math.sin(scrollY / 60) * 7 : 0} 360 40)`);
}
let pendiente = false;
const alMover = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(() => { pendiente = false; moverProceso(); dibujarCono(); }); } };
addEventListener('scroll', alMover, { passive: true });
addEventListener('resize', alMover);

/* ---------- Cono y pedido ---------- */
const armado = $('cono'), vitrina = document.querySelector('.vitrina'), lienzoCono = $('lienzo-cono');
let cono, bolas = ['mora'], conos = 1, intacto = true, caida = 1, inicioCaida = 0, giroCono = .4;

$('agregar').innerHTML = Object.keys(SABORES).map((id) =>
  `<button type="button" class="fruta" data-id="${id}" aria-label="Agregar bola de ${SABORES[id].nombre}">${icono(id)}</button>`).join('');
$('agregar').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) servir(b.dataset.id); });
$('bolas').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  intacto = false;
  bolas.splice(+b.dataset.i, 1);
  actualizarPedido();
  $('ayuda-cono').textContent = 'Toca una fruta para poner una bola. Caben tres.';
  ($('bolas').querySelector('button') ?? $('agregar').querySelector('button')).focus();
});
$('menos').addEventListener('click', () => { conos = Math.max(1, conos - 1); actualizarPedido(); });
$('mas').addEventListener('click', () => { conos = Math.min(20, conos + 1); actualizarPedido(); });

function servir(id) {
  if (intacto) bolas = [];                       // la bola de muestra se cambia por la primera elegida
  if (bolas.length === MAX_BOLAS) bolas.pop();   // desde la paila, reemplaza la de arriba
  intacto = false;
  bolas.push(id);
  if (!quieto.matches) { caida = 0; inicioCaida = performance.now(); }
  inundar(armado, id, ...centroDe(vitrina));
  actualizarPedido();
}

export function mensajePedido(lista, cantidad) {
  const nombres = lista.map((id) => SABORES[id].nombre);
  const frutas = nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres[0];
  return `Hola, Remolino. Quiero ${cantidad} ${cantidad === 1 ? 'cono' : 'conos'} de ${lista.length} ${lista.length === 1 ? 'bola' : 'bolas'}, de abajo hacia arriba: ${frutas}. Total: ${dinero(PRECIOS[lista.length] * cantidad)}`;
}

function actualizarPedido() {
  $('bolas').innerHTML = bolas.map((id, i) =>
    `<li data-sabor="${id}" style="--tinta:currentColor"><i></i>${SABORES[id].nombre}${bolas.length > 1 ? `<button type="button" data-i="${i}" aria-label="Quitar bola ${i + 1}, ${SABORES[id].nombre}">Quitar</button>` : ''}</li>`).reverse().join('');
  const lleno = bolas.length === MAX_BOLAS;
  for (const b of $('agregar').children) b.disabled = lleno;
  if (lleno) $('ayuda-cono').textContent = 'Ya tiene tres bolas. Quita una para cambiarla.';
  $('cantidad').textContent = conos;
  $('total').textContent = dinero(PRECIOS[bolas.length] * conos);
  $('pedir').href = 'https://wa.me/?text=' + encodeURIComponent(mensajePedido(bolas, conos));
  lienzoCono.setAttribute('aria-label', `Cono con ${bolas.map((b) => SABORES[b].nombre).join(', ')}`);
  cono?.setBolas(bolas.map((b) => SABORES[b].bola));
  dibujarCono();
}

let conoVisible = false, cuadroCono = 0;
function dibujarCono() { if (cono && conoVisible && !cuadroCono) cuadroCono = requestAnimationFrame(pintarCono); }
function pintarCono(ahora) {
  cuadroCono = 0;
  if (caida < 1) caida = acotar((ahora - inicioCaida) / 700, 0, 1);
  const vaiven = quieto.matches ? 0 : vitrina.getBoundingClientRect().top / innerHeight;
  cono.dibujar({ giro: giroCono + vaiven * 1.6, caida });
  if (caida < 1) dibujarCono();
}
// El cono se crea al acercarse: su shader no debe frenar la primera carga
new IntersectionObserver(([e]) => {
  conoVisible = e.isIntersecting;
  if (conoVisible && cono === undefined) {
    cono = crearCono(lienzoCono);
    if (!cono) vitrina.hidden = true;
    else { cono.redimensionar(vitrina.clientWidth, vitrina.clientHeight, Math.min(devicePixelRatio, 1.5)); actualizarPedido(); }
  }
  if (conoVisible && caida < 1) inicioCaida = performance.now();
  dibujarCono();
}, { rootMargin: '30% 0px' }).observe(vitrina);
new ResizeObserver(() => { cono?.redimensionar(vitrina.clientWidth, vitrina.clientHeight, Math.min(devicePixelRatio, 1.5)); dibujarCono(); }).observe(vitrina);
lienzoCono.addEventListener('webglcontextrestored', dibujarCono);
vitrina.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'mouse') { giroCono += e.movementX * .012; dibujarCono(); } });

actualizarPedido();
moverProceso();
