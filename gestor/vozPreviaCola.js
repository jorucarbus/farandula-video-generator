// Cola de voces PREVIAS (edl/vozPrevia.js): una a la vez, aparte de la cola de videos (no la frena).
// El gestor la llama cuando un guion queda esperando tu aprobación, o cuando pides «escuchar con mis cambios».
const { spawn } = require('child_process'), path = require('path');
const VP = require('../edl/vozPrevia');

function crearCola({ RAIZ, dirNoticia, log = () => {}, alTerminar = () => {} }) {
  const cola = []; let activo = null;
  const pendiente = n => (activo && activo.n === n) || cola.some(x => x.n === n);
  function encolar(n, { script = null, motivo = '' } = {}) {
    const d = dirNoticia(n), e = VP.estado(d, script);
    if (!script && e.estado === 'lista') return { estado: 'lista' };
    const i = cola.findIndex(x => x.n === n); if (i >= 0) cola.splice(i, 1); // el pedido nuevo reemplaza al viejo
    if (activo && activo.n === n && activo.script === script) return { estado: 'haciendo' };
    cola.push({ n, script, motivo }); bombear(); return { estado: 'en cola' };
  }
  function bombear() {
    if (activo || !cola.length) return;
    const x = cola.shift(), d = dirNoticia(x.n); let prep;
    if (!x.script) { let g = null; try { g = JSON.parse(require('fs').readFileSync(path.join(d, 'guion.json'), 'utf8')); } catch { /* sin guion: preparar avisa */ } const e = VP.estado(d); if (g && e.estado === 'lista' && e.script === String(g.script || '').trim()) return bombear(); }
    try { prep = VP.preparar(d, { script: x.script }); } catch (e) { log(`Voz previa ${x.n}: ${e.message}`); return bombear(); }
    activo = { n: x.n, script: x.script }; let salida = '';
    log(`Voz previa ${x.n}: leyendo ${prep.script.length} letras con la voz gratis${x.motivo ? ' (' + x.motivo + ')' : ''}`);
    const h = spawn(process.execPath, [path.join(RAIZ, 'scripts', 'noticia-voz.js'), ...prep.args], { cwd: RAIZ, windowsHide: true, env: { ...process.env, VOZ_LOCAL: 'si', SOLO_VOZ_GRATIS: '1' } });
    const leer = c => { salida = (salida + c).slice(-3000); }; h.stdout.on('data', leer); h.stderr.on('data', leer);
    h.on('close', code => {
      let ok = false; try { ok = VP.terminar(d, code === 0, code === 0 ? null : ((salida.match(/FALLO (.+)/) || [])[1] || `código ${code}`)); } catch (e) { log(`Voz previa ${x.n}: ${e.message}`); }
      log(`Voz previa ${x.n}: ${ok ? 'lista' : 'falló — ' + ((salida.match(/FALLO (.+)/) || [])[1] || code)}`);
      activo = null; try { alTerminar(x.n, ok); } catch { /* aviso opcional */ } bombear();
    });
  }
  return { encolar, pendiente, activo: () => activo && activo.n };
}

module.exports = { crearCola };
