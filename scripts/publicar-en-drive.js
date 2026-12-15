// Sube un video terminado a Drive: carpeta "para publicar" → subcarpeta de SU canal. El video va suelto (sin subcarpeta) y su portada JPG al lado con el MISMO nombre base,
// que es la convención de la app de farándula (el publicador empareja .mp4 y .jpg por nombre).
// Uso: node scripts/publicar-en-drive.js <nombre> --canal "<canal>" [--forzar]     (lee data-motor/renders/<nombre>.mp4 y data-motor/noticias/<nombre>/guion.json)
// Deja data-motor/renders/<nombre>.drive.json con los ids; si ya existe, no vuelve a subir (salvo --forzar). Nunca borra nada.
require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path');
const RAIZ = path.join(__dirname, '..'), DM = path.join(RAIZ, 'data-motor');
const PUBLICAR_ID = process.env.GOOGLE_DRIVE_PUBLICAR_FOLDER_ID || '1Zni4Algee1RJTO7qt7BvGV7TwJfTZt1t'; // carpeta "para publicar" (una subcarpeta por canal)
const normCanal = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const nombreSeguro = t => String(t || 'video').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);

// Subcarpeta del canal dentro de "para publicar" (por nombre normalizado). `cliente` es el Drive de googleapis.
async function carpetaDelCanal(cliente, canal, padre = PUBLICAR_ID) {
  const r = await cliente.files.list({ q: `'${padre}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`, fields: 'files(id,name)', pageSize: 200, includeItemsFromAllDrives: true, supportsAllDrives: true });
  const c = (r.data.files || []).find(f => normCanal(f.name) === normCanal(canal));
  return c || null;
}

async function publicar(nombre, canal, { forzar = false, log = console.log, cliente = null, subir = null } = {}) {
  const mp4 = path.join(DM, 'renders', `${nombre}.mp4`), marca = path.join(DM, 'renders', `${nombre}.drive.json`);
  if (!fs.existsSync(mp4)) throw new Error('no existe el video: ' + mp4);
  if (fs.existsSync(marca) && !forzar) { log('Ya estaba en Drive:', JSON.parse(fs.readFileSync(marca, 'utf8')).nombreArchivo); return JSON.parse(fs.readFileSync(marca, 'utf8')); }
  // poca variedad (una toma casi todo el video): no se sube sola; ella lo revisa y lo sube con «Corregir» (que pasa --forzar)
  const fVar = path.join(DM, 'renders', `${nombre}.variedad.json`);
  if (!forzar && fs.existsSync(fVar)) { let vr = null; try { vr = JSON.parse(fs.readFileSync(fVar, 'utf8')); } catch { /* ilegible: se sube */ } if (vr && vr.repetida) throw new Error(`no lo subo: una sola toma ocupa el ${Math.round(vr.peso * 100)} % del video (faltan tomas de la persona). Revísalo y súbelo con Corregir`); }
  const drive = require('../drive'); cliente = cliente || drive.getDriveOAuth() || drive.getDrive(); subir = subir || drive.subirVideo;
  const carpeta = await carpetaDelCanal(cliente, canal);
  if (!carpeta) throw new Error(`no encuentro la subcarpeta de "${canal}" dentro de "para publicar"`);
  let g = {}; try { g = JSON.parse(fs.readFileSync(path.join(DM, 'noticias', nombre, 'guion.json'), 'utf8')); } catch { /* sin guion: nombre por defecto */ }
  // Nombre como la app vieja: "<fecha> <Protagonista> - <Secundario> - <hecho corto>" (sale de la crónica que ya se leyó: sin llamadas extra)
  const leerJ = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } }, NA = require('../edl/nombreArchivo');
  const lec = leerJ(path.join(DM, 'noticias', nombre, 'lectura.json')), rj = leerJ(path.join(DM, 'noticias', nombre, 'render.json'));
  const previa = fs.existsSync(marca) ? leerJ(marca) : null, version = previa ? (previa.version || 1) + 1 : 1; // al subir otra vez el mismo video, la copia nueva lleva "v2", "v3"… para no confundirla con la anterior
  const base0 = nombreSeguro(NA.nombreCompleto(nombre, lec.cronica && (lec.cronica.protagonista || lec.cronica.accion) ? lec.cronica : { titulo: g.titulo || nombre }, { carpeta: rj.carpeta }));
  const base = version > 1 ? `${base0} v${version}` : base0;
  log(`Subiendo a "para publicar/${carpeta.name}": ${base}.mp4`);
  const v = await subir(mp4, `${base}.mp4`, carpeta.id);
  let portadaId = null; const jpg = path.join(DM, 'renders', `${nombre}.portada.jpg`);
  if (fs.existsSync(jpg)) { try { portadaId = (await subir(jpg, `${base}.jpg`, carpeta.id, 'image/jpeg')).id; } catch (e) { log('  la portada no subió: ' + String(e.message).slice(0, 100)); } }
  const out = { version, nombreArchivo: `${base}.mp4`, driveId: v.id, link: v.webViewLink || null, portadaId, carpeta: carpeta.name, carpetaId: carpeta.id, subido: new Date().toISOString() };
  fs.writeFileSync(marca, JSON.stringify(out, null, 2)); log('Listo en Drive:', out.link || out.driveId);
  return out;
}

// Subcarpeta que se crea si falta (la de los canales de YouTube: "YouTube La Naple", "YouTube Supe Lupe").
async function asegurarCarpeta(cliente, nombre, padre = PUBLICAR_ID) {
  const c = await carpetaDelCanal(cliente, nombre, padre); if (c) return c;
  const r = await cliente.files.create({ requestBody: { name: nombre, mimeType: 'application/vnd.google-apps.folder', parents: [padre] }, fields: 'id, name', supportsAllDrives: true });
  return r.data;
}
// Los compilados de YouTube van a "para publicar/YouTube <canal de YouTube>": el prefijo los separa de las carpetas de TikTok
// (hay un TikTok "Supe Lupe" y un YouTube "Supe Lupe"; sin el prefijo se mezclarían).
const carpetaYoutube = youtube => `YouTube ${String(youtube || '').trim()}`;

// Uso: publicar-en-drive.js <nombre-del-compilado> --compilado   (lee data-motor/compilados/<nombre>/<nombre>.mp4 y su guion.json)
async function publicarCompilado(nombre, { forzar = false, log = console.log, cliente = null, subir = null } = {}) {
  const dir = path.join(DM, 'compilados', nombre), mp4 = path.join(dir, `${nombre}.mp4`), marca = path.join(dir, `${nombre}.drive.json`);
  if (!fs.existsSync(mp4)) throw new Error('no existe el compilado: ' + mp4);
  if (fs.existsSync(marca) && !forzar) { log('Ya estaba en Drive:', JSON.parse(fs.readFileSync(marca, 'utf8')).nombreArchivo); return JSON.parse(fs.readFileSync(marca, 'utf8')); }
  let g = {}; try { g = JSON.parse(fs.readFileSync(path.join(dir, 'guion.json'), 'utf8')); } catch { /* sin guion */ }
  if (!g.youtube) throw new Error('el guion del compilado no dice a qué canal de YouTube va');
  const drive = require('../drive'); cliente = cliente || drive.getDriveOAuth() || drive.getDrive(); subir = subir || drive.subirVideo;
  const carpeta = await asegurarCarpeta(cliente, carpetaYoutube(g.youtube));
  const previa = fs.existsSync(marca) ? JSON.parse(fs.readFileSync(marca, 'utf8')) : null, version = previa ? (previa.version || 1) + 1 : 1;
  const base0 = nombreSeguro(`${g.fecha || ''} Resumen ${g.youtube} - ${g.titulo || nombre}`), base = version > 1 ? `${base0} v${version}` : base0;
  log(`Subiendo a "para publicar/${carpeta.name}": ${base}.mp4`);
  const v = await subir(mp4, `${base}.mp4`, carpeta.id);
  let miniaturaId = null; const jpg = [path.join(dir, `${nombre}.miniatura.jpg`), path.join(dir, `${nombre}.portada.jpg`)].find(f => fs.existsSync(f));
  if (jpg) { try { miniaturaId = (await subir(jpg, `${base}.jpg`, carpeta.id, 'image/jpeg')).id; } catch (e) { log('  la miniatura no subió: ' + String(e.message).slice(0, 100)); } }
  // título y descripción al lado, para copiar y pegar en YouTube
  let textoId = null; const txt = path.join(dir, `${nombre}.youtube.txt`);
  try { fs.writeFileSync(txt, `${g.titulo || ''}\n\n${g.descripcion || ''}\n`); textoId = (await subir(txt, `${base}.txt`, carpeta.id, 'text/plain')).id; } catch { /* opcional */ }
  const out = { version, nombreArchivo: `${base}.mp4`, driveId: v.id, link: v.webViewLink || null, miniaturaId, textoId, carpeta: carpeta.name, carpetaId: carpeta.id, subido: new Date().toISOString() };
  fs.writeFileSync(marca, JSON.stringify(out, null, 2)); log('Listo en Drive:', out.link || out.driveId);
  return out;
}

module.exports = { publicar, publicarCompilado, asegurarCarpeta, carpetaYoutube, carpetaDelCanal, nombreSeguro, normCanal };

if (require.main === module) {
  const a = process.argv.slice(2), nombre = a.find(x => !x.startsWith('--')), i = a.indexOf('--canal'), canal = i >= 0 ? a[i + 1] : '';
  if (nombre && a.includes('--compilado')) { publicarCompilado(nombre, { forzar: a.includes('--forzar') }).catch(e => { console.error('FALLO', e.message); process.exit(1); }); }
  else {
    if (!nombre || !canal) { console.error('Uso: publicar-en-drive.js <nombre> --canal "<canal>" [--forzar]   |   publicar-en-drive.js <compilado> --compilado [--forzar]'); process.exit(1); }
    publicar(nombre, canal, { forzar: a.includes('--forzar') }).catch(e => { console.error('FALLO', e.message); process.exit(1); });
  }
}
