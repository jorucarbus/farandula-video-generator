// Foto del círculo desde el INSTAGRAM OFICIAL de la persona (tercer recurso: foto a mano → su carpeta → Instagram → Wikipedia).
//
// 1) La cuenta: búsqueda web con Gemini (con citas reales). Solo se acepta si el nombre del perfil o el usuario comparten
//    una palabra con el nombre de la noticia: con homónimos es preferible no poner círculo a poner a otra persona.
// 2) Las fotos: scripts/ig-perfil.py, que usa el Selector y la sesión de Instagram del Firefox de la superapp (pocas fotos, con pausas).
// 3) La cara: Gemini dice dónde está el rostro (sin identificar a nadie) y se elige la foto con UNA persona nítida y la cara más grande.
// Todo queda guardado en data-motor/instagram-personas.json: cada persona se busca UNA vez (también los "no tiene cuenta", por 60 días).
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');

const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
const ARCHIVO = path.join(DM, 'instagram-personas.json'), DIR = path.join(DM, 'personas'), DIAS_NEGATIVO = 60;
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const slug = n => norm(n).replace(/ /g, '-');
const cargar = (f = ARCHIVO) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
const guardar = (reg, f = ARCHIVO) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(reg, null, 1)); };

// ¿el perfil es de esa persona? Alguna palabra (3+ letras: "Ana", "Río") del nombre de la noticia está en el nombre del perfil o en el usuario.
function coincide(nombre, { usuario = '', nombrePerfil = '' } = {}) {
  const pal = norm(nombre).split(' ').filter(w => w.length >= 3), cuenta = norm(nombrePerfil + ' ' + String(usuario).replace(/[._]/g, ' ')), pegado = norm(usuario).replace(/ /g, '');
  return pal.some(w => cuenta.split(' ').includes(w) || pegado.includes(w));
}

// Usuario de Instagram en un texto: instagram.com/<usuario> o @usuario. Se descartan rutas de Instagram que no son perfiles.
function usuarioEnTexto(texto) {
  const NO = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'about', 'developer', 'instagram']);
  for (const m of String(texto || '').matchAll(/instagram\.com\/([A-Za-z0-9._]{2,30})/g)) if (!NO.has(m[1].toLowerCase())) return m[1].replace(/\.$/, '');
  const a = String(texto || '').match(/@([A-Za-z0-9._]{2,30})/); return a ? a[1].replace(/\.$/, '') : null;
}

async function buscarCuentaWeb(nombre, { contexto = '' } = {}) {
  const g = require('../gemini');
  const { texto, grounding } = await g.callGemini('Eres investigador de farándula latina. Busca en la web la cuenta OFICIAL de Instagram de la persona (la verificada o la que ella misma usa). Responde en una línea: el enlace instagram.com/<usuario> y su nombre visible. Si no la encuentras con certeza, responde NINGUNA. No inventes.',
    `Persona: "${nombre}".${contexto ? ' Contexto: ' + contexto.slice(0, 300) : ''}`, g.TAREAS.contexto, {}, [{ google_search: {} }]);
  if (!(grounding && (grounding.groundingChunks || []).length) || /NINGUNA/i.test(texto)) return null;
  return usuarioEnTexto(texto);
}

// Python con gallery-dl (el del Selector). null si no hay: el paso se salta sin romper el video.
let pythonCache;
function python() {
  if (pythonCache !== undefined) return pythonCache;
  for (const p of [process.env.PYTHON_SELECTOR, 'py', 'python'].filter(Boolean)) {
    try { execFileSync(p, ['-c', 'import gallery_dl, yt_dlp'], { stdio: 'ignore', timeout: 20000 }); return (pythonCache = p); } catch { /* siguiente */ }
  }
  return (pythonCache = null);
}
function bajarFotos(usuario, { salida, cuantas = 4 } = {}) {
  const py = python(); if (!py) return { ok: false, error: 'no hay Python con gallery-dl (instala Python y corre INSTALAR.bat del Selector)' };
  try { return JSON.parse(execFileSync(py, [path.join(__dirname, '..', 'scripts', 'ig-perfil.py'), usuario, salida, String(cuantas)], { encoding: 'utf8', timeout: 360000 }).trim().split('\n').pop()); } catch (e) { return { ok: false, error: String(e.message).slice(0, 160) }; }
}

// → { ruta, fuente, an } con la foto lista para personas.prepararCirculo, o null. Dependencias inyectables (pruebas).
async function fotoDeInstagram(persona, { contexto = '', reg = null, archivo = ARCHIVO, buscar = buscarCuentaWeb, bajar = bajarFotos, analizar = null, log = () => {}, hoy = Date.now() } = {}) {
  const k = norm(persona.nombre); if (!k) return null;
  reg = reg || cargar(archivo); const previo = reg[k];
  if (previo && previo.foto && fs.existsSync(previo.foto)) return { ruta: previo.foto, fuente: `instagram @${previo.usuario}`, an: previo.an };
  if (previo && (!previo.usuario || previo.foto === null) && hoy - Date.parse(previo.fecha) < DIAS_NEGATIVO * 864e5) return null; // ya se buscó: sin cuenta, o sin foto útil
  if (bajar === bajarFotos && !python()) return null; // sin Python/gallery-dl no se gasta ni la búsqueda
  const anotar = d => { reg[k] = { ...d, fecha: new Date(hoy).toISOString().slice(0, 10) }; guardar(reg, archivo); };
  let usuario = previo && previo.usuario;
  if (!usuario) { try { usuario = await buscar(persona.nombre, { contexto: [persona.rol, contexto].filter(Boolean).join('. ') }); } catch { return null; } } // sin internet: se reintenta otro día
  if (!usuario) { anotar({ usuario: null }); log(`  ${persona.nombre}: sin cuenta de Instagram confiable`); return null; }
  const dirTmp = path.join(DM, 'tmp', 'ig-' + slug(persona.nombre)), r = bajar(usuario, { salida: dirTmp });
  if (!r || !r.ok) { anotar({ usuario }); log(`  ${persona.nombre}: Instagram @${usuario} no dio fotos (${(r && r.error) || 'error'})`); return null; } // se guarda la cuenta (no se vuelve a buscar) pero no la falta de foto: puede ser la sesión o un bloqueo pasajero
  if (!coincide(persona.nombre, { usuario, nombrePerfil: r.nombre })) { anotar({ usuario: null, descartada: usuario }); log(`  ${persona.nombre}: @${usuario} (${r.nombre || 's/n'}) no parece su cuenta; no se usa`); return null; }
  analizar = analizar || require('./personas').analizarFoto;
  let mejor = null;
  for (const f of (r.fotos || []).slice(0, 4)) {
    const an = await analizar(f).catch(() => null);
    if (!an || an.una_persona === false || an.nitida === false || !an.rostro) continue;
    if (an.rostro.r > 0.3) an.rostro.r *= 0.85; // selfie muy pegada: igual sirve, pero se abre menos
    if (!mejor || an.rostro.r > mejor.an.rostro.r) mejor = { f, an };
  }
  if (!mejor) { anotar({ usuario, foto: null }); log(`  ${persona.nombre}: @${usuario} no tiene una foto con su cara sola y nítida`); return null; }
  fs.mkdirSync(DIR, { recursive: true }); const final = path.join(DIR, `${slug(persona.nombre)}_ig.jpg`); fs.copyFileSync(mejor.f, final);
  anotar({ usuario, nombrePerfil: r.nombre || '', foto: final, an: { rostro: mejor.an.rostro, mira: mejor.an.mira } });
  return { ruta: final, fuente: `instagram @${usuario}`, an: mejor.an };
}

module.exports = { fotoDeInstagram, coincide, usuarioEnTexto, buscarCuentaWeb, bajarFotos, python, ARCHIVO };
