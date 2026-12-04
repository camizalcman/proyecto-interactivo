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

// Cambiarle el tamaño a un canvas lo borra entero. Para no perder el dibujo
// (por ejemplo al poner pantalla completa con F11 en medio de una partida), se
// copia antes y se vuelve a pegar en la misma posición. La capa de interfaz no
// hace falta copiarla: se redibuja en cada frame.
function ajustarCanvas() {
  const ancho = contenedor.clientWidth;
  const alto  = contenedor.clientHeight;
  if (canvas.width === ancho && canvas.height === alto) return;

  let copia = null;
  if (canvas.width > 0 && canvas.height > 0) {
    copia = document.createElement('canvas');
    copia.width  = canvas.width;
    copia.height = canvas.height;
    copia.getContext('2d').drawImage(canvas, 0, 0);
  }

  [canvas, canvasOverlay].forEach(c => {
    c.width  = ancho;
    c.height = alto;
  });

  if (copia) ctx.drawImage(copia, 0, 0);
}

ajustarCanvas();
window.addEventListener('resize', ajustarCanvas);

// Borra la capa de interfaz. Se llama en cada frame, antes de dibujar la paleta.
function limpiarOverlay() {
  octx.clearRect(0, 0, canvasOverlay.width, canvasOverlay.height);
}

// BOTÓN LIMPIAR
document.getElementById('limpiar').addEventListener('click', limpiarCanvas);

// Borra todo el dibujo del canvas. También lo usa cronometro.js al celebrar.
function limpiarCanvas() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  olvidarTrazos(); // (manos.js) que la cola del trazo anterior no reaparezca
}