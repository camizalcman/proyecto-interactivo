// ─────────────────────────────────────────────────────────────
// CANVAS
// Maneja el elemento canvas: tamaño, dibujo de trazos y borrado.
// Hay DOS capas:
//   - ctx  → el dibujo del usuario (persiste entre frames)
//   - octx → la capa de interfaz (la paleta), que se borra y se dibuja
//            de cero en cada frame. Por eso la paleta no se va "pintando"
//            encima del dibujo cada vez que se abre.
// Depende de nada; lo usan paleta.js y mediapipe.js.
// ─────────────────────────────────────────────────────────────

const canvas = document.getElementById('canvas');
const ctx    = canvas.getContext('2d');

// CANVAS SUPERPUESTO: capa de interfaz para la paleta de colores. Está
// arriba del canvas de dibujo pero no intercepta el mouse.
// OJO con el nombre: cronometro.js ya usa una variable global "overlay"
// para su contador, así que esta se llama canvasOverlay para no chocar.
const canvasOverlay = document.getElementById('overlay');
const octx          = canvasOverlay.getContext('2d');

// AJUSTAR LOS CANVAS AL TAMAÑO DEL CONTENEDOR
// (no a toda la ventana: a la derecha está el panel fijo de gestos)
const contenedor = document.getElementById('contenedor');

// TAMAÑO LÓGICO vs. PÍXELES REALES
// En pantallas con escala (Windows al 125 %, 150 %…, o el zoom del navegador)
// cada píxel "de CSS" son varios píxeles reales (devicePixelRatio). Si el
// canvas tuviera solo los píxeles de CSS, el navegador lo estiraría y el trazo
// se vería borroso. Por eso el canvas tiene ancho × escala píxeles reales y el
// contexto se escala: TODO el código dibuja en píxeles de CSS, como siempre.
// Para medir el área de dibujo se usan anchoCanvas / altoCanvas (en píxeles de
// CSS), nunca canvas.width / canvas.height (que son los píxeles reales).
let anchoCanvas  = 0;
let altoCanvas   = 0;
let escalaCanvas = 1; // devicePixelRatio con el que se armó el canvas

// Cambiarle el tamaño a un canvas lo borra entero. Para no perder el dibujo
// (por ejemplo al poner pantalla completa con F11 en medio de una partida), se
// copia antes y se vuelve a pegar en la misma posición. La capa de interfaz no
// hace falta copiarla: se redibuja en cada frame.
function ajustarCanvas() {
  const ancho  = contenedor.clientWidth;
  const alto   = contenedor.clientHeight;
  const escala = window.devicePixelRatio || 1;
  if (ancho === anchoCanvas && alto === altoCanvas && escala === escalaCanvas) return;

  let copia = null;
  if (canvas.width > 0 && canvas.height > 0) {
    copia = document.createElement('canvas');
    copia.width  = canvas.width;
    copia.height = canvas.height;
    copia.getContext('2d').drawImage(canvas, 0, 0);
  }
  const escalaAnterior = escalaCanvas;

  [canvas, canvasOverlay].forEach(c => {
    c.width  = Math.round(ancho * escala);
    c.height = Math.round(alto  * escala);
    // Cambiar el tamaño también resetea la escala del contexto: se vuelve a poner.
    c.getContext('2d').setTransform(escala, 0, 0, escala, 0, 0);
  });
  anchoCanvas  = ancho;
  altoCanvas   = alto;
  escalaCanvas = escala;

  // Se pega en píxeles de CSS: el dibujo queda en el mismo lugar y del mismo
  // tamaño aunque haya cambiado la escala (por ejemplo, con el zoom).
  if (copia) {
    ctx.drawImage(copia, 0, 0, copia.width / escalaAnterior, copia.height / escalaAnterior);
  }
}

ajustarCanvas();
window.addEventListener('resize', ajustarCanvas);

// Borra la capa de interfaz. Se llama en cada frame, antes de dibujar la paleta.
function limpiarOverlay() {
  octx.clearRect(0, 0, anchoCanvas, altoCanvas);
}

// BOTÓN LIMPIAR
document.getElementById('limpiar').addEventListener('click', limpiarCanvas);

// Borra todo el dibujo del canvas. También lo usa cronometro.js al celebrar.
function limpiarCanvas() {
  ctx.clearRect(0, 0, anchoCanvas, altoCanvas);
  olvidarTrazos(); // (manos.js) que la cola del trazo anterior no reaparezca
}