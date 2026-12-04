// ─────────────────────────────────────────────────────────────
// MEDIAPIPE
// Inicialización de MediaPipe Hands y la cámara.
// onResults conecta todos los módulos: recibe los datos de
// MediaPipe y llama a las funciones de manos.js, paleta.js,
// gestos.js y canvas.js para que cada uno haga su parte.
// Depende de: todos los archivos anteriores.
// ─────────────────────────────────────────────────────────────

/* FUNCIÓN onResults: MediaPipe la llama automáticamente en cada frame del video (aproximadamente 30 veces por segundo), recibe un objeto "results" con toda la información detectada */

// Estado por slot para detectar el "pulgar arriba" como flanco (disparo único):
// el cronómetro solo arranca si el gesto se mantiene varios frames seguidos
// (CONFIG.FRAMES_PULGAR_ARRIBA), así un falso positivo de un solo frame no lo activa
// y tampoco se reinicia continuamente mientras se mantiene el gesto.
const thumbsupFrames = [0, 0, 0, 0];

// Frames seguidos con el gesto de "L" (índice estirado + pulgar arriba) antes
// de frenar el cronómetro (CONFIG.FRAMES_FELICITACION). Mismo criterio
// anti-falsos-positivos.
let felicitacionesFrames = 0;

// Disparo único estilo "pulgar arriba": la celebración se dispara una sola vez
// y no se vuelve a disparar hasta que la mano vuelva a bajar (elemento
// rearmado). Si no, con la mano sostenida el mensaje nunca se iría.
let felicitacionDisparada = false;

// Para diagnóstico: sólo logueamos cuando cambia el estado de detección,
// no en cada frame.
let ultimoLogFinalizar = null;

// ─────────────────────────────────────────────────────────────
// DEBUG DE GESTOS (opcional)
// Abrí la página con ?debug al final (ej.: index.html?debug) y abajo a la
// izquierda aparece, en vivo, qué dedos ve extendidos MediaPipe y qué gesto
// queda detectado:  dedos 1010 pulgar 0 → tresDedos
// Sirve para ver POR QUÉ un gesto no se dispara, en vez de adivinar.
// Los mismos datos van a la consola (solo cuando cambian, no cada frame).
// ─────────────────────────────────────────────────────────────
const DEBUG_GESTOS = /(^|[?&])debug/.test(location.search);
let debugUltimaLinea = '';
let debugGestos = null;      // línea de los dedos y el gesto
let debugRendimiento = null; // línea de fps y tiempos por frame

if (DEBUG_GESTOS) {
  const panelDebug = document.createElement('div');
  debugGestos      = document.createElement('div');
  debugRendimiento = document.createElement('div');
  panelDebug.append(debugRendimiento, debugGestos);
  Object.assign(panelDebug.style, {
    position:      'fixed',
    left:          'calc(var(--ancho-panel) + 10px)', // a la derecha del panel de gestos
    bottom:        '10px',
    padding:       '6px 10px',
    background:    'rgba(0, 0, 0, 0.75)',
    color:         '#7CFC00',
    font:          '12px monospace',
    whiteSpace:    'pre',
    pointerEvents: 'none',
    zIndex:        '2147483647',
  });
  document.body.appendChild(panelDebug);
}

// ─────────────────────────────────────────────────────────────
// MEDICIÓN DE RENDIMIENTO (solo con ?debug)
// Una vez por segundo muestra, arriba de la línea de los dedos:
//   fps        → cuántos frames procesó MediaPipe en el último segundo
//   mediapipe  → ms promedio de hands.send (detección + onResults)
//   onResults  → ms promedio de nuestra lógica (gestos + dibujo)
// Sirve para comparar el antes y el después de cada optimización.
// ─────────────────────────────────────────────────────────────
const INTERVALO_MEDICION_MS = 1000;
const medicion = { frames: 0, msMediapipe: 0, msLogica: 0, inicio: performance.now() };

function registrarMedicion(msMediapipe, msLogica) {
  medicion.frames++;
  medicion.msMediapipe += msMediapipe;
  medicion.msLogica    += msLogica;

  const ahora = performance.now();
  const transcurrido = ahora - medicion.inicio;
  if (transcurrido < INTERVALO_MEDICION_MS) return;

  const n = medicion.frames;
  const linea = `fps ${(n * 1000 / transcurrido).toFixed(1)}  `
    + `mediapipe ${(medicion.msMediapipe / n).toFixed(1)} ms  `
    + `onResults ${(medicion.msLogica / n).toFixed(2)} ms`;
  debugRendimiento.textContent = linea;
  console.log('[rendimiento]', linea);

  medicion.frames = 0;
  medicion.msMediapipe = 0;
  medicion.msLogica = 0;
  medicion.inicio = ahora;
}

// Envuelve onResults para medir cuánto tarda nuestra lógica en cada frame.
let msUltimoOnResults = 0;
function onResultsMedido(results) {
  const inicio = performance.now();
  onResults(results);
  msUltimoOnResults = performance.now() - inicio;
}

function actualizarDebugGestos(landmarks, gestoActual) {
  if (!DEBUG_GESTOS) return;
  const d = dedosExtendidos(landmarks);
  // Se muestran los datos que deciden el gesto de pulgar arriba: extender los
  // dedos, que el pulgar esté estirado y que apunte hacia arriba. Con eso se
  // ve al tiro por qué NO se arrancó el cronómetro.
  const linea = `dedos ${d.map(v => v ? 1 : 0).join('')}  `
    + `doblados ${dedosClaramenteDoblados(landmarks).map(v => v ? 1 : 0).join('')}  `
    + `estirado ${pulgarEstirado(landmarks) ? 1 : 0}  `
    + `arriba ${pulgarApuntaArriba(landmarks) ? 1 : 0}  `
    + `->  ${gestoActual}`;
  if (linea === debugUltimaLinea) return; // sólo escribo si cambió algo
  debugUltimaLinea = linea;
  debugGestos.textContent = linea;
  console.log('[dedos]', linea);
}

// Slots (manos) que NO recibieron detección este frame. Lo visual se esconde
// enseguida, pero el trazo y la carga del puntero se conservan unos frames
// (MAX_FRAMES_PERDIDOS): si la mano reaparece enseguida, la línea sigue.
function actualizarSlotsSinDeteccion(slotsUsados) {
  for (let slot = 0; slot < 4; slot++) {
    if (!slotsUsados.has(slot)) {
      cursores[slot].style.display = 'none';
      // Sacamos los anillos de carga (borrador y dibujo) y cancelamos la carga
      // del borrador si la mano dejó de verse antes de completarla.
      anillosCarga[slot].svg.style.display = 'none';
      cargaBorrador[slot].start    = null;
      cargaBorrador[slot].progreso = 0;
      faltasBorra[slot] = 0;
      anillosDibujo[slot].svg.style.display = 'none';

      framesPerdidos[slot]++;
      // Un gesto de pausa previo manda: ese no se pisa con 'perdida'.
      if (interrupcionTrazo[slot] !== INTERRUPCION_GESTO) interrupcionTrazo[slot] = INTERRUPCION_PERDIDA;
      // Solo si pasó MUCHO tiempo sin verla, recién ahí cortamos el trazo y
      // la "olvidamos" de verdad (así su slot queda libre para otra mano).
      // Por unos frames no cortamos: así un parpadeo del modelo no parte la línea.
      if (framesPerdidos[slot] > MAX_FRAMES_PERDIDOS) {
        last[slot].x = null;
        last[slot].y = null;
        suavizado[slot].x = null;
        suavizado[slot].y = null;
        // También hay que volver a cargar el puntero para dibujar.
        cargaDibujo[slot].start    = null;
        cargaDibujo[slot].progreso = 0;
        // La mano se fue de verdad: los frames de pulgar arriba no se acumulan
        // de un gesto a otro (si no, dos gestitos cortos distintos arrancan).
        thumbsupFrames[slot] = 0;
      }
    } else {
      // Se la volvió a ver tras perderla: el suavizado arranca de nuevo desde
      // la posición real, así no "arrastra" el puntero desde donde se perdió.
      if (framesPerdidos[slot] > 0) {
        suavizado[slot].x = null;
        suavizado[slot].y = null;
      }
      framesPerdidos[slot] = 0;
    }
  }
}

function onResults(results) {
  // La capa de interfaz (paleta) se borra entera en cada frame y se vuelve a
  // dibujar: así no queda "pintada" encima del dibujo de los frames anteriores.
  limpiarOverlay();

  redibujarPlantillaActiva(); 
  dibujarMenu();              

  if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
    // Ningún slot recibió mano: el trazo NO se corta en el acto, pasa por la
    // misma tolerancia de frames perdidos que con varias manos. Así un parpadeo
    // de un frame del modelo no deja un hueco en la línea.
    actualizarSlotsSinDeteccion(new Set());
    cursorBorrador.style.display = 'none';
    cerrarPaleta(); // sin mano no hay puntero: el anillo tampoco queda colgado
    felicitacionesFrames = 0;
    felicitacionDisparada = false;
    thumbsupFrames.fill(0); // sin mano, el pulgar arriba vuelve a cero
    ponerEstado('Mostrá tu mano a la cámara');
    if (DEBUG_GESTOS) { debugGestos.textContent = 'sin manos'; debugUltimaLinea = ''; }
    return;
  }

  // GESTO DE FINALIZAR: el gesto de "L" (índice estirado + pulgar arriba,
  // resto doblado) frenan el cronómetro, borran el dibujo y muestran
  // "¡Felicitaciones!". El contador tolera parpadeos: si un frame no se lee
  // el gesto, baja de a uno en vez de resetear a cero (mismo criterio que las
  // "faltas" de dibujar/borrar).
  const gestoLDetectado = results.multiHandLandmarks.some(gestoL);

  const logFinalizar = `${results.multiHandLandmarks.length}:${gestoLDetectado}`;
  if (ultimoLogFinalizar !== logFinalizar) {
    ultimoLogFinalizar = logFinalizar;
    console.log('[finalizar] manos detectadas:', results.multiHandLandmarks.length,
      '| gesto L detectado:', gestoLDetectado);
  }

  if (gestoLDetectado) {
    // Solo se dispara con el flanco (gesto recién levantado), una sola vez.
    // Mientras se mantenga el gesto no se vuelve a activar ni reinicia los 5 s.
    if (!felicitacionDisparada) {
      felicitacionesFrames = Math.min(felicitacionesFrames + 1, CONFIG.FRAMES_FELICITACION * 2);
      if (felicitacionesFrames === CONFIG.FRAMES_FELICITACION) {
        felicitacionDisparada = true;
        console.log('[finalizar] gesto L detectado: freno el cronómetro');
        frenarCronometro();
      }
    }
  } else {
    // Mano bajada (o gesto distinto): se rearma el disparo y el contador.
    felicitacionesFrames = 0;
    felicitacionDisparada = false;
  }

  // 1) Calculamos la posición cruda (en píxeles) de cada mano detectada este frame
  const deteccionesCrudas = results.multiHandLandmarks.map(landmarks => {
    const indice = landmarks[8];
    return {
      x: (1 - indice.x) * canvas.width,
      y: indice.y * canvas.height
    };
  });

  // 2) Emparejamos cada detección con el slot (mano persistente) correspondiente
  const { asignacion, slotsUsados } = emparejarManos(deteccionesCrudas);

  // 3) Slots que NO recibieron detección este frame
  actualizarSlotsSinDeteccion(slotsUsados);

  // 4) Procesamos cada mano detectada usando su SLOT, no su índice crudo de MediaPipe
  results.multiHandLandmarks.forEach((landmarks, idxDet) => {
    const slot = asignacion[idxDet];
    const { x: xCrudo, y: yCrudo } = deteccionesCrudas[idxDet];

    // SUAVIZADO
    if (suavizado[slot].x === null) {
      suavizado[slot].x = xCrudo;
      suavizado[slot].y = yCrudo;
    } else {
      suavizado[slot].x = suavizado[slot].x * FACTOR_SUAVIZADO + xCrudo * (1 - FACTOR_SUAVIZADO);
      suavizado[slot].y = suavizado[slot].y * FACTOR_SUAVIZADO + yCrudo * (1 - FACTOR_SUAVIZADO);
    }

    const x = suavizado[slot].x;
    const y = suavizado[slot].y;

    cursores[slot].style.display = 'block';
    moverElemento(cursores[slot], x, y, true);
    cursores[slot].style.borderColor = colorActual;

    // Si hay un gesto de "L" (finalizar), ningún dedo acciona dibujar/borrar:
    // es el momento de celebración, no de limpiar el canvas.
    let gestoActual = gestoLDetectado ? 'pausa' : gesto(landmarks);

    // Durante la cuenta regresiva (3, 2, 1, ¡A dibujar!) no se dibuja, no se
    // borra ni se abre la paleta: esos gestos se toman como pausa, así tampoco
    // quedan cargando los anillos para cuando arranque el cronómetro. Si la
    // paleta ya estaba abierta (la cuenta la arrancó otra mano), se cierra.
    if (countdownActivo) {
      if (gestoActual === 'dibuja' || gestoActual === 'borra' || gestoActual === 'tresDedos') {
        gestoActual = 'pausa';
      }
      if (paletaVisible) cerrarPaleta();
    }

    // Muestra (solo con ?debug) qué dedos se ven extendidos y qué se detectó.
    actualizarDebugGestos(landmarks, gestoActual);

// ── PALETA DE COLORES ALREDEDOR DEL PUNTERO ────────────────
    // Con el gesto de 3 dedos (índice + medio + anular) aparece un anillo
    // de colores clavado en el punto donde se hizo el gesto. Después elige
    // el mismo puntero: en cuanto pisa un color, lo elige, el anillo
    // desaparece y el dibujo sigue (sin volver a esperar la carga).
    actualizarPaleta(gestoActual, x, y);

    if (paletaVisible) {
      // Con la paleta abierta la mano no dibuja ni borra: solo elige color.
      cursorBorrador.style.display = 'none';
      anillosCarga[slot].svg.style.display  = 'none';
      anillosDibujo[slot].svg.style.display = 'none';
      cargaBorrador[slot].start    = null; // el borrador no queda a medio cargar
      cargaBorrador[slot].progreso = 0;

      // El puntero queda blanco y visible: es el cursor de la paleta.
      cursores[slot].style.borderColor = 'white';
      cursores[slot].style.opacity = '1';

      // En cuanto el puntero pisa un color: se elige y se cierra la paleta.
      const elegido = seleccionarColorPaleta(x, y);
      if (elegido) {
        cerrarPaleta();
        if (elegido !== colorActual) {
          colorActual = elegido;
          mostrarCambioColor(x, y); // círculo relleno + ✓ en la posición de la mano
        }
      }

      // Cortamos el trazo para que al volver a dibujar no aparezca un
      // garabato largo desde el punto anterior hasta el actual.
      last[slot].x = null;
      last[slot].y = null;
return; // este frame la mano se dedicó a la paleta
    }

    // PULGAR ARRIBA → arranca el cronómetro. Solo arranca si el gesto se
    // mantiene FRAMES_PULGAR_ARRIBA frames seguidos; al soltarlo el contador
    // vuelve a cero y queda listo para volver a arrancarlo.
    if (gestoActual === 'thumbsup') {
      thumbsupFrames[slot]++;
      if (thumbsupFrames[slot] >= CONFIG.FRAMES_PULGAR_ARRIBA) {
        thumbsupFrames[slot] = CONFIG.FRAMES_PULGAR_ARRIBA; // dispara una sola vez
        iniciarCronometro();
      }
    } else {
      thumbsupFrames[slot] = 0;
    }

    // Si el gesto NO es de borrar, cancelamos la carga del borrador:
    // toleramos unos frames de fluctuación (faltasBorra) antes de resetear,
    // así un parpadeo del reconocimiento no corta la carga.
    if (gestoActual !== 'borra') {
      faltasBorra[slot]++;
      if (faltasBorra[slot] > MAX_FALTAS_BORRA) {
        anillosCarga[slot].svg.style.display = 'none';
        cargaBorrador[slot].start    = null;
        cargaBorrador[slot].progreso = 0;
      }
    } else {
      faltasBorra[slot] = 0; // volvió el borrador, resetea el contador de faltas
    }

    // El anillo de carga del DIBUJO solo se muestra mientras se dibuja.
    // No reseteamos su progreso acá: eso pasa recién cuando la mano dejó
    // de dibujar de verdad (tras la tolerancia de cortes, en el else), así
    // un parpadeo de un frame no obliga a recargar todo el tiempo.
    if (gestoActual !== 'dibuja') {
      anillosDibujo[slot].svg.style.display = 'none';
    }

    if (gestoActual === 'dibuja') {
      // Al volver a dibujar nos aseguramos de ocultar el cursor del borrador
      // (si veníamos de borrar), para no confundir los dos modos.
      cursorBorrador.style.display = 'none';
      faltasDibuja[slot] = 0; // está dibujando, reseteamos el contador de faltas

      // ── CARGA DEL PUNTERO DE DIBUJO ──────────────────────────
      // El puntero también "carga" antes de activarse, como el borrador:
      // hay que mantener el índice extendido TIEMPO_CARGA_DIBUJO_MS.
      const ahoraD = performance.now();
      if (cargaDibujo[slot].start === null) {
        cargaDibujo[slot].start = ahoraD;
      }
      const TD = CONFIG.TIEMPO_CARGA_DIBUJO_MS;
      cargaDibujo[slot].progreso = Math.min(1, (ahoraD - cargaDibujo[slot].start) / TD);

      // Anillo de carga (más chico que el del borrador), con el color actual
      const anilloD = anillosDibujo[slot];
      anilloD.svg.style.display = 'block';
      moverElemento(anilloD.svg, x - anilloD.R, y - anilloD.R, false);
      anilloD.progreso.setAttribute('stroke', colorActual);
      anilloD.progreso.setAttribute('stroke-dashoffset', anilloD.C * (1 - cargaDibujo[slot].progreso));

      if (cargaDibujo[slot].progreso >= 1) {
        // Activado: ya se puede dibujar
        anilloD.svg.style.display = 'none';
        cursores[slot].style.borderColor = colorActual;
        cursores[slot].style.opacity = '1';
        if (last[slot].x !== null) {
          const salto = Math.hypot(last[slot].x - x, last[slot].y - y);
          // Si la mano volvió MUY lejos de donde estaba, no unimos con un
          // garabato largo: empezamos una línea nueva donde está ahora. El
          // límite depende de qué interrumpió el trazo (ver saltoMaxTrazo).
          if (salto <= saltoMaxTrazo(slot)) {
            ctx.beginPath();
            ctx.moveTo(last[slot].x, last[slot].y);
            ctx.lineTo(x, y);
            ctx.strokeStyle = colorActual;
            ctx.lineWidth   = CONFIG.GROSOR_TRAZO; // grosor fijo
            ctx.lineCap     = 'round';
            ctx.lineJoin    = 'round';
            ctx.stroke();
          }
        }
        last[slot].x = x;
        last[slot].y = y;
        interrupcionTrazo[slot] = null;
      } else {
        // Cargando: NO dibuja todavía y corta el trazo para no unir puntos.
        cursores[slot].style.opacity = '0.5';
        last[slot].x = null;
        last[slot].y = null;
      }

    } else if (gestoActual === 'borra') {
      // ── BORRAR CON CARGA ─────────────────────────────────────
      // La mano abierta no borra al instante: hay que mantenerla abierta hasta que
      // el anillo se llene (TIEMPO_CARGA_BORRADO_MS). Si se cierra antes,
      // se cancela la carga y no se borra nada.
      cursores[slot].style.display = 'none'; // en borrador no se muestra el puntero
      // Al pasar a borrador, el puntero de dibujo vuelve a necesitar cargar
      // la próxima vez que se quiera dibujar.
      cargaDibujo[slot].start    = null;
      cargaDibujo[slot].progreso = 0;
      const ahora = performance.now();
      if (cargaBorrador[slot].start === null) {
        cargaBorrador[slot].start = ahora;
      }
      const T = CONFIG.TIEMPO_CARGA_BORRADO_MS;
      cargaBorrador[slot].progreso = Math.min(1, (ahora - cargaBorrador[slot].start) / T);

      // Movemos el anillo de carga con la mano y actualizamos el relleno
      const anillo = anillosCarga[slot];
      anillo.svg.style.display = 'block';
      moverElemento(anillo.svg, x - CONFIG.RADIO_BORRADO, y - CONFIG.RADIO_BORRADO, false);
      anillo.progreso.setAttribute('stroke-dashoffset', anillo.C * (1 - cargaBorrador[slot].progreso));

      // ¿Se completó la carga? Recién acá se vuelve borrador de verdad
      if (cargaBorrador[slot].progreso >= 1) {
        anillo.svg.style.display = 'none';
        cursores[slot].style.display = 'none';
        cursorBorrador.style.display = 'block';
        moverElemento(cursorBorrador, x, y, true);

        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(x, y, CONFIG.RADIO_BORRADO, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        last[slot].x = x;
        last[slot].y = y;
      } else {
        // Todavía cargando: NO borra y cortamos el trazo.
        last[slot].x = null;
        last[slot].y = null;
      }

    } else {
      cursorBorrador.style.display = 'none';
      // (La cancelación del anillo de cargas ya se hizo arriba)
      anillosDibujo[slot].svg.style.display = 'none'; // p. ej. con gesto de pausa

      // Puntero INACTIVO: cuando la mano está extendida (o el gesto no es
      // dibujar/borrar), el puntero se ve blanco y casi transparente.
      cursores[slot].style.borderColor = 'white';
      cursores[slot].style.opacity = '0.3';
      interrupcionTrazo[slot] = INTERRUPCION_GESTO; // al volver a dibujar, el empalme usa GAP_MAX

      // No cortamos la línea de golpe: toleramos unos frames con otro gesto
      // (parpadeo del reconocimiento). Recién tras MAX_FALTAS_DIBUJA cortamos
      // y, además, reseteamos la carga del puntero.
      faltasDibuja[slot]++;
      if (faltasDibuja[slot] > MAX_FALTAS_DIBUJA) {
        last[slot].x = null;
        last[slot].y = null;
        cargaDibujo[slot].start    = null;
        cargaDibujo[slot].progreso = 0;
      }
    }

    // La selección de color la maneja la paleta radial de más arriba
  // (se abre con el gesto de 3 dedos y se elige con el puntero).

  verificarDwellMenu(x, y); 
  });

  // La paleta se dibuja sobre la capa de interfaz, que ya quedó limpia arriba:
  // así queda por encima de los trazos y nunca se acumula.
  dibujarPaleta();

  ponerEstado(paletaVisible ? 'Elegí un color' : 'Dibujando...');
}

// INICIALIZAR MEDIAPIPE HANDS
const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
});

hands.setOptions({
  maxNumHands: CONFIG.MAX_MANOS,
  modelComplexity: CONFIG.MODEL_COMPLEXITY,           // 0 = más rápido pero menos preciso
                                                      // 1 = más preciso pero más lento
  minDetectionConfidence: CONFIG.MIN_DETECTION_CONFIDENCE,  // confianza mínima para considerar
                                                            // que detectó una mano (0 a 1)
  minTrackingConfidence: CONFIG.MIN_TRACKING_CONFIDENCE     // confianza mínima para seguir
                                                            // trackeando una mano ya detectada
});

// Sin ?debug se usa onResults directo: la medición no agrega nada al juego normal.
hands.onResults(DEBUG_GESTOS ? onResultsMedido : onResults);

// INICIALIZAR LA CÁMARA CON CAMERA UTILS
const camera = new Camera(video, {
  onFrame: async () => {
    if (!DEBUG_GESTOS) {
      await hands.send({ image: video });
      return;
    }
    const inicio = performance.now();
    await hands.send({ image: video });
    registrarMedicion(performance.now() - inicio, msUltimoOnResults);
  },
  width: CONFIG.CAMARA_ANCHO,   // resolución del stream de la cámara
  height: CONFIG.CAMARA_ALTO    // 720p es suficiente para esta etapa
});

camera.start()
  .then(() => {
    ponerEstado('Mostrá tu mano a la cámara');
  })
  .catch((err) => {
    ponerEstado('Error: ' + err.message);
    console.error('Error al iniciar la cámara:', err);
  });