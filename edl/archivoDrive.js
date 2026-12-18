// Pedido de la dueña (2026-12-17): cada carpeta de canal en Drive «para publicar» tiene una subcarpeta «archivo».
// Al marcar un video como publicado en la superapp, el video (y su portada/miniatura/texto) se MUEVE ahí; el id y el link no cambian.
// Al desmarcarlo vuelve a la carpeta del canal. El registro es el <nombre>.drive.json que dejó la subida.
const fs = require('fs'), path = require('path');
const DM = process.env.DATA_MOTOR_DIR || path.join(__dirname, '..', 'data-motor');
const NOMBRE = 'archivo';

const registro = (nombre, dm = DM) => { const n = String(nombre).replace(/\.mp4$/i, ''); return /^compilado-/.test(n) ? path.join(dm, 'compilados', n, `${n}.drive.json`) : path.join(dm, 'renders', `${n}.drive.json`); };
const leer = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const archivos = m => [m.driveId, m.portadaId, m.miniaturaId, m.textoId].filter(Boolean);

const cache = {};
async function carpetaArchivo(cliente, carpetaId) {
  if (!cache[carpetaId]) cache[carpetaId] = require('../scripts/publicar-en-drive').asegurarCarpeta(cliente, NOMBRE, carpetaId).then(c => c.id).catch(e => { delete cache[carpetaId]; throw e; });
  return cache[carpetaId];
}
async function mover(cliente, ids, de, a) {
  let movidos = 0; const fallos = [];
  for (const fileId of ids) { try { await cliente.files.update({ fileId, addParents: a, removeParents: de, fields: 'id', supportsAllDrives: true }); movidos++; } catch (e) { fallos.push(`${fileId}: ${String(e.message).slice(0, 80)}`); } }
  return { movidos, fallos };
}
const clienteDrive = () => { const d = require('../drive'); return d.getDriveOAuth() || d.getDrive(); };

async function archivar(nombre, { cliente = null, dm = DM } = {}) {
  const f = registro(nombre, dm), m = leer(f);
  if (!m || !m.driveId || !m.carpetaId) return { movidos: 0, motivo: 'no está en Drive' };
  if (m.archivado) return { movidos: 0, motivo: 'ya estaba en el archivo' };
  cliente = cliente || clienteDrive();
  const destino = await carpetaArchivo(cliente, m.carpetaId), r = await mover(cliente, archivos(m), m.carpetaId, destino);
  if (r.movidos) { m.archivado = { carpetaId: destino, fecha: new Date().toISOString() }; fs.writeFileSync(f, JSON.stringify(m, null, 2)); }
  return { ...r, carpeta: `${m.carpeta}/${NOMBRE}` };
}
async function desarchivar(nombre, { cliente = null, dm = DM } = {}) {
  const f = registro(nombre, dm), m = leer(f);
  if (!m || !m.archivado) return { movidos: 0, motivo: 'no estaba en el archivo' };
  cliente = cliente || clienteDrive();
  const r = await mover(cliente, archivos(m), m.archivado.carpetaId, m.carpetaId);
  if (r.movidos) { delete m.archivado; fs.writeFileSync(f, JSON.stringify(m, null, 2)); }
  return { ...r, carpeta: m.carpeta };
}
module.exports = { NOMBRE, registro, archivar, desarchivar, carpetaArchivo };
