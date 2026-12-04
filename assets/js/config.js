// ─────────────────────────────────────────────────────────────
// CONFIGURACIÓN GLOBAL
// Todas las constantes del proyecto en un solo lugar.
// Si necesitás ajustar algo (colores, grosor, sensibilidad),
// lo cambiás acá y afecta a todo el proyecto automáticamente.
// ─────────────────────────────────────────────────────────────

const CONFIG = {

  // ── Cámara ───────────────────────────────────────────────────
  CAMARA_ANCHO: 1280,  // resolución del stream de la cámara
  CAMARA_ALTO: 720,    // 720p es suficiente para esta etapa

  // ── MediaPipe ────────────────────────────────────────────────
  MAX_MANOS: 1, // una sola mano (detección de ambas desactivada)
  MODEL_COMPLEXITY: 1,           // 0 = más rápido pero menos preciso
                                 // 1 = más preciso pero más lento
  MIN_DETECTION_CONFIDENCE: 0.7, // confianza mínima para considerar
                                 // que detectó una mano (0 a 1)
  MIN_TRACKING_CONFIDENCE: 0.5,  // confianza mínima para seguir
                                 // trackeando una mano ya detectada

  // ── Dibujo ───────────────────────────────────────────────────
  GROSOR_TRAZO: 6, // grosor fi‍jo del trazo (siempre el mismo)

  // ──────────────────────────────────────────────────────────────
  // GROSOR DEL BORRADO: este es el número que controla qué tan grande
  // es el círculo que borra cuando hacés el gesto de puño cerrado.
  // Cuanto más grande, más "ancho" borra de un solo pase.
  // ──────────────────────────────────────────────────────────────
  RADIO_BORRADO: 50,

  // TIEMPO DE CARGA DEL BORRADOR: para borrar hay que mantener el puño cerrado
  // este tiempo (en milisegundos). Mientras carga se ve el anillo rellenándose;
  // si se abre la mano antes, no borra y sigue como si nada.
  TIEMPO_CARGA_BORRADO_MS: 500,

  // TIEMPO DE CARGA DEL DIBUJO: lo mismo para el puntero de dibujo. Hay que
  // mantener el dedo índice extendido este tiempo (en ms) para que el puntero
  // se "active"; mientras carga se ve el anillo llenándose. Si se baja el dedo
  // antes, no dibuja.
  TIEMPO_CARGA_DIBUJO_MS: 500, // 0.5 segundos

  // SUAVIZADO DEL PUNTERO (filtro "One Euro", ver manos.js): suaviza mucho
  // con el dedo casi quieto y poco cuando se mueve rápido.
  // - FILTRO_CORTE_MIN: suavizado con el dedo quieto. Más bajo = menos
  //   temblor pero el puntero "arranca" más tarde. (Hz)
  // - FILTRO_BETA: cuánto se afloja el suavizado con la velocidad. Más alto =
  //   menos retraso en movimientos rápidos, pero algo más de temblor.
  // - FILTRO_CORTE_VELOCIDAD: suavizado de la velocidad medida. (Hz)
  FILTRO_CORTE_MIN: 1.5,
  FILTRO_BETA: 0.02,
  FILTRO_CORTE_VELOCIDAD: 1.0,

  // CONTADOR DE FRAMES PERDIDOS POR MANO: si una mano deja de detectarse
  // por culpa de una oclusión momentánea (ej: se cruza con otra mano),
  // no queremos olvidarla enseguida -> le damos un margen de unos frames
  // antes de borrar su posición y "soltar" su slot.
  MAX_FRAMES_PERDIDOS: 8, // ~250ms a 30fps de tolerancia

  // Tolerancia a cortes del trazo: cuántos frames seguidos puede estar la mano
  // presente pero sin gesto de dibujo antes de cortar la línea. Evita que un
  // parpadeo del reconocimiento de gestos corte el trazo.
  MAX_FALTAS_DIBUJA: 6,

  // Tolerancia a fluctuaciones del gesto de borrado: cuántos frames seguidos puede
  // el gesto dejar de ser 'borra' sin que se resetee la carga del borrador.
  // Evita que un parpadeo de MediaPipe pierda la carga del puño.
  MAX_FALTAS_BORRA: 4,

  // Distancia máxima (px) entre el último punto y el nuevo para "empalmar" el
  // trazo cuando hubo una interrupción (la mano se perdió unos frames o hizo
  // otro gesto). Si reaparece más lejos, se empieza una línea nueva en vez de
  // unir con un garabato largo.
  GAP_MAX: 90,

  // Lo mismo pero mientras la mano se sigue SIN interrupciones: ahí un salto
  // grande es solo un movimiento rápido y se une siempre. Este límite alto solo
  // frena un error grosero del modelo (la mano "teletransportada").
  SALTO_MAX_CONTINUO: 250,

  UMBRAL_MAX_DISTANCIA: 250, // px. Si nada quedó tan cerca, se considera mano nueva

  // ── Paleta de colores ─────────────────────────────────────────
  // La paleta NO vive fija en un borde de la pantalla: aparece como un
  // anillo de colores ALREDEDOR DEL PUNTERO cuando se hace el gesto de
  // 3 dedos (índice + medio + anular). Después se elige con el mismo
  // puntero y la paleta se cierra, así el dibujo puede seguir.
  COLORES: ['red', '#e88802', 'yellow', '#65d72b', 'blue', '#50e8eb', '#f66c9c', '#9605d5'],
  PALETA_RADIO: 30,            // radio de cada círculo de color
  PALETA_RADIO_ANILLO: 130,    // distancia del puntero (centro) a cada color
  PALETA_TOLERANCIA: 14,       // margen extra para "agarrar" un color con el puntero
  PALETA_MARGEN_BORDE: 30,     // margen mínimo del anillo contra los bordes de la pantalla

  // Frames "buenos" con el gesto de 3 dedos antes de que aparezca la paleta.
  FRAMES_GESTO_PALETA: 4,

  // Tolerancia a parpadeos del gesto de 3 dedos: cuántos frames seguidos puede
  // fallar la lectura SIN perder la apertura (el contador baja de a uno, no a
  // cero). Es el mismo truco que MAX_FALTAS_DIBUJA / MAX_FALTAS_BORRA: si el
  // modelo titila entre frame y frame, sin esto la paleta nunca abriría.
  MAX_FALTAS_PALETA: 3,

  // La paleta se cierra sola si pasan estos ms sin elegir color (por ejemplo
  // si la mano se aleja o el gesto no se reconoce bien), para no quedar
  // tapando la pantalla indefinidamente.
  PALETA_TIMEOUT_MS: 6000,

  // ── Color inicial ─────────────────────────────────────────────
  COLOR_INICIAL: 'blue',

  // ── Cronómetro ───────────────────────────────────────────────
  // Cantidad de segundos por defecto del cronómetro (editable en pantalla).
  CRONOMETRO_SEGUNDOS: 60,

  // Frames seguidos que hay que mantener el gesto de pulgar arriba para que
  // arranque el cronómetro. Evita que un falso positivo de MediaPipe (una
  // "mano" detectada en el fondo por un solo frame) dispare la cuenta regresiva.
  FRAMES_PULGAR_ARRIBA: 6,

  // Qué tan recto tiene que estar el pulgar para el gesto de pulgar arriba:
  // distancia directa nudillo→punta dividida por el largo de sus dos tramos
  // (1 = perfectamente recto). Bajarlo hace el gesto más fácil de detectar pero
  // acepta pulgares más doblados.
  PULGAR_RECTITUD_MIN: 0.85,

  // Cuánto tiene que sobresalir la punta del pulgar por encima del puño, en
  // "palmas" (largo muñeca → nudillo del medio). Evita que el puño cerrado con
  // el pulgar apoyado arranque el cronómetro. Subirlo exige un pulgar más
  // levantado; bajarlo lo hace más fácil. Con ?debug se ve el valor en vivo
  // ("sobresale"): conviene que el pulgar arriba dé bastante más que esto y el
  // puño cerrado bastante menos.
  PULGAR_SOBRESALE_MIN: 0.25,

  // Frames seguidos con el gesto de "L" (pulgar arriba + índice estirado,
  // resto doblado) para frenar el cronómetro y mostrar "¡Felicitaciones!".
  // Mismo criterio anti-falsos-positivos.
  FRAMES_FELICITACION: 6,

  // Tolerancia de perpendicularidad del gesto "L": el pulgar y el índice deben
  // formar ~90° para que sea una "L" de verdad (si el pulgar queda pegado o
  // doblado, como en el gesto de solo índice, no cuenta). Es el |cos(ángulo)|
  // máximo aceptado: 0.35 ≈ entre 70° y 110°. Subirlo hace el gesto más fácil
  // de hacer pero aumenta los falsos positivos con el índice solo.
  COSENO_MAX_GESTO_L: 0.35,

  // Duración (en ms) del feedback visual al cambiar de color: se muestra
  // un círculo con el nuevo color y un ✓ durante este tiempo. Es corto a
  // propósito: la paleta ya se cerró y el puntero ya quedó del color nuevo,
  // así que el ✓ solo confirma el cambio y estorba si dura mucho.
  FEEDBACK_COLOR_MS: 700,

  // ── Ticket impreso ───────────────────────────────────────────
  // Ancho de impresión en puntos: 384 para papel de 58 mm, 576 para papel de 80 mm.
  // 384 es seguro en ambos (en 80 mm sale centrado, con márgenes); un valor mayor
  // que el del papel imprime basura.
  TICKET_ANCHO_PUNTOS: 384,
  TICKET_TITULO: 'Proyecto interactivo', // texto debajo de la foto
  TICKET_GAMMA: 0.8, // menos de 1 aclara la foto, más de 1 la oscurece

  // Palabras del botón "Nueva palabra". Salen al azar y sin repetirse hasta que
  // hayan salido todas; ahí se vuelve a empezar con la lista completa.
  PALABRAS: [
    'Perro', 'Lámpara', 'Mochila', 'Cámara', 'Auriculares', 'León', 'Tiburón',
    'Playa', 'Cactus', 'Pizza', 'Auto', 'Avión', 'Bicicleta', 'Paraguas',
    'Guitarra', 'Castillo', 'Volcán', 'Robot', 'Astronauta', 'Hamburguesa',
    'Pochoclos', 'Fogón', 'Conejo', 'Anteojos', 'Fantasma',
  ],

  // ── Audios ───────────────────────────────────────────────────
  // Carpeta donde viven los audios. Para agregar un sonido nuevo:
  // 1) ponelo en la carpeta 2) agregalo acá 3) llamá reproducirAudio('evento').
  AUDIO_CARPETA: 'assets/audio/',
  AUDIOS: {
    countdown: 'countdown.mp3', // suena cuando faltan 10 segundos en el cronómetro
    gameOver:  'gameOver.mp3',  // suena cuando se termina el tiempo
    dibujar:   'dibujar.mp3',   // suena cuando aparece "¡A dibujar!"
    win:       'win.mp3',       // suena cuando aparece "¡Felicitaciones!"
  },
};