// Pestaña «Archivo (Telegram)»: ver qué se puede archivar en el disco de farándula, encender/apagar el disco y lanzar el
// archivado como trabajo (scripts/archivar.js). El disco se enciende solo (como el Selector) salvo que se apague a propósito.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const A = require('../archivo/archivador');

const DISCO_DIR = path.join(__dirname, '..', 'disco-farandula');
const DISCO_DATOS = process.env.DISCO_DATOS || path.join(process.env.USERPROFILE || 'C:/Users/jorucarbus', 'disco-farandula');

module.exports = function rutasArchivo(app, { DM, encolar, node, ok, mal }) {
  const F_APAGADO = path.join(DM, 'gestor', 'disco-apagado.flag');
  let ultimoArranque = 0;
  async function encender(forzar = false) {
    if (await A.salud()) return 'encendido';
    if (!forzar && fs.existsSync(F_APAGADO)) return 'apagado a propósito';
    if (!fs.existsSync(path.join(DISCO_DATOS, '.venv', 'Scripts', 'python.exe'))) return 'falta ' + DISCO_DATOS + '\\.venv';
    if (!forzar && Date.now() - ultimoArranque < 60e3) return 'arrancando';
    ultimoArranque = Date.now();
    const h = spawn('cmd.exe', ['/c', path.join(DISCO_DIR, 'servidor.bat'), path.join(DISCO_DATOS, 'servidor.log')], { detached: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, DISCO_DATOS } });
    h.unref(); console.log('Disco de Telegram encendido por el gestor (pid', h.pid + ')');
    return 'arrancando';
  }

  const enVivosSinUsar = () => {
    const dir = path.join(DM, 'en-vivos'); let ds = []; try { ds = fs.readdirSync(dir); } catch { return []; }
    return ds.filter(d => !fs.existsSync(path.join(dir, d, 'usado.json')) && fs.statSync(path.join(dir, d)).isDirectory() && require('../envivo/podcast').videosDe(path.join(dir, d)).length);
  };

  app.get('/api/archivo', async (req, res) => {
    try {
      const reg = A.registro(DM);
      ok(res, { disco: await A.salud(), apagadoAProposito: fs.existsSync(F_APAGADO), carpetas: A.CARPETAS,
        candidatos: A.candidatos(DM).map(({ clave, tipo, carpeta, titulo, tam, motivoNo, publicado }) => ({ clave, tipo, carpeta, titulo, tam, motivoNo, publicado })),
        enVivosSinUsar: enVivosSinUsar(),
        registro: Object.entries(reg).map(([clave, r]) => ({ clave, ...r })).sort((a, b) => String(b.archivado).localeCompare(a.archivado)).slice(0, 40) });
    } catch (e) { mal(res, e); }
  });
  app.post('/api/archivo/archivar', (req, res) => {
    try {
      const claves = Array.isArray(req.body.claves) ? req.body.claves.filter(c => /^(render|envivo):[^\s]{1,200}$/.test(c)) : [];
      if (!req.body.todos && !claves.length) throw new Error('elige al menos un video');
      const args = req.body.todos ? ['--todos'] : claves.flatMap(c => ['--clave', c]);
      const t = encolar(`Archivar en Telegram (${req.body.todos ? 'todos' : claves.length})`, [node('archivar.js', ...args)]);
      ok(res, { id: t.id });
    } catch (e) { mal(res, e); }
  });
  app.post('/api/archivo/disco', async (req, res) => {
    try {
      if (req.body.accion === 'encender') { try { fs.unlinkSync(F_APAGADO); } catch {} const r = await encender(true); for (let i = 0; i < 15 && !(await A.salud()); i++) await new Promise(z => setTimeout(z, 1000)); return ok(res, { disco: (await A.salud()) || r }); }
      if (req.body.accion === 'apagar') {
        fs.writeFileSync(F_APAGADO, new Date().toISOString());
        if (!(await A.salud())) return ok(res, { disco: 'apagado' });
        await A.pedirDisco('/api/apagar', {}); return ok(res, { disco: 'apagado' });
      }
      throw new Error('acción desconocida');
    } catch (e) { mal(res, e); }
  });
  app.post('/api/archivo/en-vivo-usado', (req, res) => {
    try {
      const d = path.basename(String(req.body.carpeta || '')), dir = path.join(DM, 'en-vivos', d);
      if (!d || !fs.existsSync(dir)) throw new Error('carpeta de en vivo desconocida');
      const f = path.join(dir, 'usado.json');
      if (req.body.si === false) { try { fs.unlinkSync(f); } catch {} } else fs.writeFileSync(f, JSON.stringify({ marcado: new Date().toISOString(), por: 'gestor' }));
      ok(res, { ok: true });
    } catch (e) { mal(res, e); }
  });

  return { encender };
};
