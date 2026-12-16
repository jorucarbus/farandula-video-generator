// GEMELO QUE NO SE PAREZCA (decisión de la dueña, 2026-12-16): el gemelo cuenta lo mismo con otro guion, pero las tomas y la cita
// salían iguales (47-72 % de cuadros repetidos). En el gemelo: las tomas van en ESPEJO y con un acercamiento distinto, y la cita va un
// poco más rápida y más cerca (la cita NO se voltea: el logo del programa y los letreros se leerían al revés). El video principal no cambia.
// Lo enciende noticia-a-video.js con GEMELO_VARIANTE=1 al renderizar un gemelo; GEMELO_VARIANTE=0 lo apaga a mano.
const activa = (env = process.env) => env.GEMELO_VARIANTE === '1';
const ZOOM_TOMA = 1.1, ZOOM_CITA = 1.1, VEL_CITA = 1.18;
// filtro ffmpeg para una toma del montaje (ancho W, alto H): espejo + acercamiento, que se corre un poco hacia arriba para no cortar cabezas
function filtroToma(W, H, ci = 0) {
  const w = Math.round(W * ZOOM_TOMA / 2) * 2, h = Math.round(H * ZOOM_TOMA / 2) * 2, x = [0.5, 0.3, 0.7][ci % 3];
  return `hflip,scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=${w}:${h},crop=${W}:${H}:(iw-ow)*${x}:(ih-oh)*0.3`;
}
// filtro para el cuadro ya compuesto de la cita (1080×1920): solo acercamiento, centrado y algo hacia arriba
const filtroCita = () => `scale=${Math.round(1080 * ZOOM_CITA / 2) * 2}:${Math.round(1920 * ZOOM_CITA / 2) * 2},crop=1080:1920:(iw-ow)/2:(ih-oh)*0.35`;
module.exports = { activa, filtroToma, filtroCita, ZOOM_TOMA, ZOOM_CITA, VEL_CITA };
