// ─────────────────────────────────────────────────────────────
// MANOS
// Maneja el estado persistente de cada mano entre frames:
// posición anterior, suavizado, cursores visuales y emparejamiento.
// Depende de: config.js (CONFIG)
// ─────────────────────────────────────────────────────────────

const video  = document.getElementById('video');
const cursor = document.getElementById('cursor');  // ya no se usa solo, ahora creamos un cursor por mano
const estado = document.getElementById('estado');

// Pasa un landmark de MediaPipe (x, y de 0 a 1 sobre la imagen de la cámara)
// a píxeles del canvas, igual que se ve el video en pantalla:
//  - espejado (el video tiene transform: scaleX(-1));
//  - con object-fit: cover, que agranda el video hasta tapar todo el contenedor
//    y RECORTA lo que sobra (arriba/abajo o a los costados).
// Si no se tuviera en cuenta el recorte, el puntero quedaría corrido respecto
// del dedo (hasta ~90 px en los bordes) y el dibujo no coincidiría con la foto
// del ticket, que sí recorta igual que la pantalla.
function landmarkACanvas(p) {
  const ancho = anchoCanvas;
  const alto  = altoCanvas;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return { x: (1 - p.x) * ancho, y: p.y * alto }; // video sin datos todavía

  const escala = Math.max(ancho / vw, alto / vh); // la misma cuenta que object-fit: cover
  const anchoVisible = vw * escala;
  const altoVisible  = vh * escala;
  return {
    x: (ancho - anchoVisible) / 2 + (1 - p.x) * anchoVisible,
    y: (alto  - altoVisible)  / 2 + p.y * altoVisible,
  };
}

// Cambia el texto de estado solo si es distinto: reescribirlo con el mismo
// texto en cada frame igual obliga al navegador a recalcular y repintar.
function ponerEstado(texto) {
  if (estado.textContent !== texto) estado.textContent = texto;
}

// Mueve un elemento flotante (cursor, anillo) a la posición (x, y) del canvas.
// Se usa transform en vez de left/top: así el navegador solo recompone la
// capa y no recalcula el layout de la página en cada frame.
// centrado = true pone el CENTRO del elemento en (x, y).
function moverElemento(el, x, y, centrado) {
  el.style.transform = centrado
    ? `translate(${x}px, ${y}px) translate(-50%, -50%)`
    : `translate(${x}px, ${y}px)`;
}

/* VARIABLES DE DIBUJO: guardan la posición del dedo en el frame anterior y se usan para dibujar una línea desde ahí hasta la posición actual. Cuando son null significa que no hay trazo activo */
const last = [
  { x: null, y: null },  // mano 0
  { x: null, y: null },  // mano 1
  { x: null, y: null },  // mano 2
  { x: null, y: null },  // mano 3
];

// CURSORES POR MANO: en vez de un solo div #cursor, creamos uno por cada mano posible (hasta 4)
const cursores = [];
for (let i = 0; i < 4; i++) {
  const div = document.createElement('div');
  div.className = 'cursor-mano';
  div.style.position = 'fixed';
  div.style.left = '0'; // la posición la da moverElemento() con transform
  div.style.top  = '0';
  // x/y vienen en coordenadas del canvas, que arranca después del panel de gestos
  div.style.marginLeft = 'var(--ancho-panel)';
  div.style.width = '20px';
  div.style.height = '20px';
  div.style.borderRadius = '50%';
  div.style.border = '3px solid white';
  div.style.transform = 'translate(-50%, -50%)';
  div.style.pointerEvents = 'none';
  div.style.display = 'none';
  div.style.zIndex = '2147483647';
  document.body.appendChild(div);
  cursores.push(div);
}

// ─────────────────────────────────────────────────────────────
// FEEDBACK DE CAMBIO DE COLOR
// Cuando se toca la paleta y cambia colorActual, se muestra un
// círculo grande relleno del nuevo color con un ✓ en el centro,
// en la posición de la mano que cambió el color, durante unos
// segundos (duración en CONFIG.FEEDBACK_COLOR_MS).
// Es un elemento dedicado e independiente del cursor de dibujo,
// con z-index máximo para garantizar que SIEMPRE quede visible
// por encima de la paleta, el canvas y cualquier otro elemento.
// ─────────────────────────────────────────────────────────────
const feedbackColor = document.createElement('div');
Object.assign(feedbackColor.style, {
  position:    'fixed',
  marginLeft:  'var(--ancho-panel)', // compensa el panel de gestos
  width:       '32px',
  height:      '32px',
  borderRadius: '50%',
  display:     'none',
  zIndex:      '2147483647',
  pointerEvents: 'none',
  transform:   'translate(-50%, -50%)',
  boxShadow:   '0 0 0 3px rgba(255,255,255,0.95), 0 0 12px rgba(0,0,0,0.6)',
});
feedbackColor.innerHTML = '<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:bold;color:#fff;text-shadow:0 2px 4px rgba(0,0,0,0.5);">&#10003;</span>';
document.body.appendChild(feedbackColor);

let temporizadorFeedback = null;

function mostrarCambioColor(x, y) {
  const color = colorActual;
  const duracion = CONFIG.FEEDBACK_COLOR_MS;
  feedbackColor.style.display = 'block';
  feedbackColor.style.background = color;
  feedbackColor.style.left = x + 'px';
  feedbackColor.style.top  = y + 'px';
  clearTimeout(temporizadorFeedback);
  temporizadorFeedback = setTimeout(() => {
    feedbackColor.style.display = 'none';
  }, duracion);
  console.log('[feedback] color cambiado a', color, 'en', x, y);
}

// SUAVIZADO: guarda la posición filtrada anterior de cada mano para reducir el jitter (temblor) del modelo
const suavizado = [
  { x: null, y: null },
  { x: null, y: null },
  { x: null, y: null },
  { x: null, y: null },
];

// ─────────────────────────────────────────────────────────────
// FILTRO "ONE EURO" (suavizado adaptativo)
// Un suavizado fijo obliga a elegir: mucho suavizado = trazo prolijo pero que
// llega tarde y achica las curvas rápidas; poco = rápido pero tembloroso.
// Este filtro ajusta el suavizado según la VELOCIDAD del dedo:
//   - casi quieto → suaviza mucho (se va el temblor del modelo);
//   - rápido      → suaviza poco (el trazo sigue al dedo sin retraso).
// Parámetros en config.js (FILTRO_*). Referencia: Casiez et al., "1€ Filter".
// ─────────────────────────────────────────────────────────────
// Velocidad filtrada (px/s) e instante del último frame, por mano.
const filtroMovimiento = [];
for (let i = 0; i < 4; i++) filtroMovimiento.push({ vx: 0, vy: 0, ms: 0 });

// Cuánto se acerca la posición filtrada a la nueva en un frame (0 a 1), para
// una frecuencia de corte (Hz) y el tiempo entre frames (s). Corte más alto →
// alfa más cerca de 1 → menos suavizado.
function alfaFiltro(corteHz, dt) {
  const tau = 1 / (2 * Math.PI * corteHz);
  return 1 / (1 + tau / dt);
}

// Actualiza suavizado[slot] con la posición cruda (x, y) medida en ahoraMs.
function suavizarPosicion(slot, x, y, ahoraMs) {
  const s = suavizado[slot];
  const f = filtroMovimiento[slot];

  if (s.x === null) { // primera posición (o la mano se perdió): arranca acá
    s.x = x;
    s.y = y;
    f.vx = 0;
    f.vy = 0;
    f.ms = ahoraMs;
    return;
  }

  // Tiempo real entre frames (MediaPipe no siempre llega a los mismos fps).
  // Con un mínimo, para no dividir por cero si llegan dos frames juntos.
  const dt = Math.max((ahoraMs - f.ms) / 1000, 1 / 240);
  f.ms = ahoraMs;

  // Velocidad del dedo, también suavizada (si no, el propio temblor parecería
  // movimiento y el filtro dejaría de suavizar).
  const aV = alfaFiltro(CONFIG.FILTRO_CORTE_VELOCIDAD, dt);
  f.vx += aV * ((x - s.x) / dt - f.vx);
  f.vy += aV * ((y - s.y) / dt - f.vy);
  const velocidad = Math.hypot(f.vx, f.vy);

  // A más velocidad, más alta la frecuencia de corte → menos suavizado.
  const corte = CONFIG.FILTRO_CORTE_MIN + CONFIG.FILTRO_BETA * velocidad;
  const a = alfaFiltro(corte, dt);
  s.x += a * (x - s.x);
  s.y += a * (y - s.y);
}

// CONTADOR DE FRAMES PERDIDOS POR MANO: si una mano deja de detectarse
// por culpa de una oclusión momentánea (ej: se cruza con otra mano),
// no queremos olvidarla enseguida -> le damos un margen de unos frames
// antes de borrar su posición y "soltar" su slot.
const framesPerdidos = [0, 0, 0, 0];
const MAX_FRAMES_PERDIDOS = CONFIG.MAX_FRAMES_PERDIDOS; // ~250ms a 30fps de tolerancia

// CONTADOR DE "FALTAS" DE DIBUJO por mano: cada frame que la mano está presente
// pero NO con el gesto de dibujo se suma; si vuelve a dibujar se resetea. Sirve
// para no cortar el trazo ante un parpadeo del reconocimiento de gestos.
const faltasDibuja = [0, 0, 0, 0];
const MAX_FALTAS_DIBUJA = CONFIG.MAX_FALTAS_DIBUJA;

// CONTADOR DE "FALTAS" DEL BORRADOR por mano: igual que faltasDibuja pero para
// el gesto de puño. Evita que un parpadeo de un frame resetee la carga del borrador.
const faltasBorra = [0, 0, 0, 0];
const MAX_FALTAS_BORRA = CONFIG.MAX_FALTAS_BORRA;

// Distancia máxima (px) entre el último punto y el nuevo para empalmar el trazo
// cuando la mano se perdió y reapareció (GAP_MAX en config.js).
const GAP_MAX = CONFIG.GAP_MAX;

// Qué interrumpió el trazo desde el último punto dibujado, por mano. Decide
// el salto máximo con el que se vuelve a unir la línea:
//   null      → la mano se siguió sin cortes       → CONFIG.SALTO_MAX_CONTINUO
//   'perdida' → el modelo no la vio unos frames    → CONFIG.SALTO_MAX_CONTINUO
//               (la mano siguió moviéndose; es un parpadeo, no un corte)
//   'gesto'   → hizo otro gesto (p. ej. ✌️ para    → GAP_MAX, como siempre:
//               moverse sin dibujar)                 ese gesto es para no marcar
const INTERRUPCION_PERDIDA = 'perdida';
const INTERRUPCION_GESTO   = 'gesto';
const interrupcionTrazo = [null, null, null, null];

function saltoMaxTrazo(slot) {
  return interrupcionTrazo[slot] === INTERRUPCION_GESTO ? GAP_MAX : CONFIG.SALTO_MAX_CONTINUO;
}

// ─────────────────────────────────────────────────────────────
// TRAZO CON CURVAS
// La cámara da ~30 posiciones por segundo. Unirlas con rectas deja esquinas
// cuando la mano se mueve rápido, así que cada tramo se dibuja como una curva
// que va del punto medio del tramo anterior al punto medio del actual, usando
// el punto intermedio (last) como "imán" (curva cuadrática). Las curvas
// consecutivas empalman sin quiebres.
// Por eso cada tramo termina a mitad de camino del último punto: esa mitad
// ("la cola") se completa en el frame siguiente o, si el trazo se corta, en
// terminarTrazo().
// ─────────────────────────────────────────────────────────────
const trazos = [];
for (let i = 0; i < 4; i++) {
  // activo: hay un trazo en curso; (x, y): donde terminó la última curva;
  // color: el de ese trazo (la cola se completa con el mismo color aunque
  // justo se haya elegido otro en la paleta).
  trazos.push({ activo: false, x: 0, y: 0, color: null });
}

function aplicarEstiloTrazo(color) {
  ctx.strokeStyle = color;
  ctx.lineWidth   = CONFIG.GROSOR_TRAZO; // grosor fijo
  ctx.lineCap     = 'round';
  ctx.lineJoin    = 'round';
}

// Arranca un trazo nuevo en (x, y). No dibuja nada hasta el próximo punto.
function empezarTrazo(slot, x, y) {
  const t = trazos[slot];
  t.activo = true;
  t.x = x;
  t.y = y;
  t.color = colorActual;
}

// Agrega el punto (x, y) al trazo en curso: curva desde donde terminó la
// anterior hasta el punto medio entre last[slot] y (x, y).
function continuarTrazo(slot, x, y) {
  const t  = trazos[slot];
  const lx = last[slot].x;
  const ly = last[slot].y;
  const mx = (lx + x) / 2;
  const my = (ly + y) / 2;

  ctx.beginPath();
  ctx.moveTo(t.x, t.y);
  ctx.quadraticCurveTo(lx, ly, mx, my);
  aplicarEstiloTrazo(colorActual);
  ctx.stroke();

  t.x = mx;
  t.y = my;
  t.color = colorActual;
}

// Cierra el trazo en curso: dibuja la cola (del último punto medio hasta el
// último punto real) para que la línea termine donde estaba el dedo.
function terminarTrazo(slot) {
  const t = trazos[slot];
  if (!t.activo) return;
  t.activo = false;
  const lx = last[slot].x;
  const ly = last[slot].y;
  if (lx === null || (lx === t.x && ly === t.y)) return;

  ctx.beginPath();
  ctx.moveTo(t.x, t.y);
  ctx.lineTo(lx, ly);
  aplicarEstiloTrazo(t.color);
  ctx.stroke();
}

// Corta el trazo de esta mano: lo cierra y olvida el último punto.
function cortarTrazo(slot) {
  terminarTrazo(slot);
  last[slot].x = null;
  last[slot].y = null;
}

// Descarta los trazos en curso SIN dibujar sus colas. Se usa al limpiar el
// canvas: si no, la cola del trazo anterior aparecería sobre el canvas limpio.
function olvidarTrazos() {
  trazos.forEach(t => { t.activo = false; });
}

// ──────────────────────────────────────────────────────────────
// EMPAREJAMIENTO DE MANOS ENTRE FRAMES
// MediaPipe no garantiza que el índice de una mano se mantenga
// igual entre un frame y el siguiente. Esta función asigna cada
// mano detectada al "slot" (0-3) cuya posición anterior esté más
// cerca, para que last/suavizado no se mezclen entre manos.
// ──────────────────────────────────────────────────────────────
const UMBRAL_MAX_DISTANCIA = CONFIG.UMBRAL_MAX_DISTANCIA; // px. Si nada quedó tan cerca, se considera mano nueva

function emparejarManos(deteccionesCrudas) {
  // deteccionesCrudas: array de {x, y} en píxeles, en el orden que vino este frame
  const asignacion = new Array(deteccionesCrudas.length).fill(-1);

  // Generamos todos los pares posibles (detección, slot-vivo) con su distancia
  const candidatos = [];
  deteccionesCrudas.forEach((det, idxDet) => {
    for (let slot = 0; slot < 4; slot++) {
      if (suavizado[slot].x !== null) {
        const dist = Math.hypot(det.x - suavizado[slot].x, det.y - suavizado[slot].y);
        candidatos.push({ idxDet, slot, dist });
      }
    }
  });

  // Ordenamos por distancia ascendente: primero emparejamos lo más obvio
  candidatos.sort((a, b) => a.dist - b.dist);

  const slotsUsados       = new Set();
  const deteccionesUsadas = new Set();

  candidatos.forEach(c => {
    if (slotsUsados.has(c.slot) || deteccionesUsadas.has(c.idxDet)) return;
    if (c.dist > UMBRAL_MAX_DISTANCIA) return; // muy lejos, no es la misma mano
    asignacion[c.idxDet] = c.slot;
    slotsUsados.add(c.slot);
    deteccionesUsadas.add(c.idxDet);
  });

  // Las detecciones sin pareja (manos nuevas, o que reaparecieron lejos) reciben el primer slot libre
  deteccionesCrudas.forEach((det, idxDet) => {
    if (asignacion[idxDet] === -1) {
      for (let slot = 0; slot < 4; slot++) {
        if (!slotsUsados.has(slot)) {
          asignacion[idxDet] = slot;
          slotsUsados.add(slot);
          break;
        }
      }
    }
  });

  return { asignacion, slotsUsados };
}

// CURSOR DEL BORRADOR: un div separado que se mueve con la mano
// cuando el gesto es 'borra'. No se dibuja en el canvas,
// así no deja rastro. Se muestra/oculta desde mediapipe.js
const cursorBorrador = document.createElement('div');
cursorBorrador.id = 'cursor-borrador';
Object.assign(cursorBorrador.style, {
  position:        'fixed',
  left:            '0', // la posición la da moverElemento() con transform
  top:             '0',
  marginLeft:      'var(--ancho-panel)', // compensa el panel de gestos
  width:           (CONFIG.RADIO_BORRADO * 2) + 'px',
  height:          (CONFIG.RADIO_BORRADO * 2) + 'px',
  borderRadius:    '50%',
  background:      'rgba(255, 255, 255, 0.4)',
  border:          '2px solid rgba(255, 255, 255, 0.9)',
  transform:       'translate(-50%, -50%)',
  pointerEvents:   'none',
  display:         'none',
  zIndex:          '999',
});
document.body.appendChild(cursorBorrador);

// ANILLO DE CARGA DEL BORRADOR: cuando hacés puño no borrás al instante.
// Se muestra un anillo alrededor del puño que se va "rellenando" (se dibuja
// su borde) durante TIEMPO_CARGA_BORRADO_MS. Recién cuando el borde está
// completo, el puño se vuelve borrador. Si soltás antes, no borra nada.
// Hay uno por mano (slot), como los cursores.
const anillosCarga = [];

// Estado de la carga de la PINZA/BORRADOR por slot: start = timestamp del
// inicio de la carga, progreso = 0 (recién arrancó) a 1 (listo).
const cargaBorrador = [
  { start: null, progreso: 0 },
  { start: null, progreso: 0 },
  { start: null, progreso: 0 },
  { start: null, progreso: 0 },
];

// ANILLO DE CARGA DEL DIBUJO: el puntero de dibujo también "carga" antes de
// activarse (TIEMPO_CARGA_DIBUJO_MS), igual que el borrador pero más chico.
const anillosDibujo = [];
const RADIO_ANILLO_DIBUJO = 18; // px, un poco más grande que el cursor

// Estado de la carga del DIBUJO por slot.
const cargaDibujo = [
  { start: null, progreso: 0 },
  { start: null, progreso: 0 },
  { start: null, progreso: 0 },
  { start: null, progreso: 0 },
];

// Crea un anillo de carga SVG genérico. R = radio del anillo,
// grosor = ancho del borde. Devuelve el svg, el círculo de progreso
// y su circunferencia (para animar con dashoffset).
function crearAnillo(R, grosor) {
  const d = R * 2;
  const r = R - 4;
  const C = 2 * Math.PI * r; // circunferencia del círculo de progreso

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  Object.assign(svg.style, {
    position:      'fixed',
    left:          '0', // la posición la da moverElemento() con transform
    top:           '0',
    marginLeft:    'var(--ancho-panel)', // compensa el panel de gestos
    pointerEvents: 'none',
    display:       'none',
    zIndex:        '999',
  });
  svg.setAttribute('width', d);
  svg.setAttribute('height', d);
  svg.setAttribute('viewBox', `0 0 ${d} ${d}`);

  // Borde de fondo (tenue) para saber dónde va a quedar el anillo completo
  const fondo = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  fondo.setAttribute('cx', R);
  fondo.setAttribute('cy', R);
  fondo.setAttribute('r', r);
  fondo.setAttribute('fill', 'none');
  fondo.setAttribute('stroke', 'rgba(255, 255, 255, 0.3)');
  fondo.setAttribute('stroke-width', grosor);

  // Borde de progreso: con dasharray/dashoffset se va "rellenando"
  const progreso = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  progreso.setAttribute('cx', R);
  progreso.setAttribute('cy', R);
  progreso.setAttribute('r', r);
  progreso.setAttribute('fill', 'none');
  progreso.setAttribute('stroke', '#ffffff');
  progreso.setAttribute('stroke-width', grosor);
  progreso.setAttribute('stroke-linecap', 'round');
  progreso.setAttribute('transform', `rotate(-90 ${R} ${R})`); // arranca arriba
  progreso.setAttribute('stroke-dasharray', C);
  progreso.setAttribute('stroke-dashoffset', C); // comienza vacío

  svg.appendChild(fondo);
  svg.appendChild(progreso);
  document.body.appendChild(svg);

  return { svg, progreso, C, R };
}

for (let i = 0; i < 4; i++) {
  anillosCarga.push(crearAnillo(CONFIG.RADIO_BORRADO, 6));
  anillosDibujo.push(crearAnillo(RADIO_ANILLO_DIBUJO, 4));
}