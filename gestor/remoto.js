// La PC se conecta al puente de Railway (remoto/servidor.js) y atiende los pedidos que llegan por ahí contra la Superapp local.
// Solo si el .env tiene REMOTO_URL (wss://…/_pc) y REMOTO_TOKEN. La conexión sale de la PC: no se abre ningún puerto.
// Videos y audios no se mandan: el puente es solo control (se ven por Telegram o Drive).
const MAX = 20 * 1048576, BLOQUEADO = /^(video|audio)\//i;

function conectar({ url, token, puerto, log = () => {}, WS = globalThis.WebSocket }) {
  if (!url || !token) return null;
  let ws = null, espera = 2000, vivo = true, latido = null, avisado = false;
  async function atender(m) {
    const responder = (estado, cab, cuerpo = Buffer.alloc(0)) => { try { ws.send(JSON.stringify({ t: 'respuesta', id: m.id, estado, cab, cuerpo: cuerpo.toString('base64') })); } catch { /* se cayó */ } };
    try {
      if (!/^\/(?!\/)/.test(m.ruta)) return responder(400, {}); // solo rutas de la Superapp, nunca otro sitio
      const r = await fetch(`http://127.0.0.1:${puerto}${m.ruta}`, { method: m.metodo, headers: { ...m.cab, 'x-remoto': '1' }, body: ['GET', 'HEAD'].includes(m.metodo) ? undefined : Buffer.from(m.cuerpo || '', 'base64'), redirect: 'manual' });
      const cab = {}; r.headers.forEach((v, k) => { cab[k] = v; });
      if (BLOQUEADO.test(cab['content-type'] || '')) { r.body && r.body.cancel().catch(() => {}); return responder(403, { 'content-type': cab['content-type'] }); }
      if (Number(cab['content-length']) > MAX) { r.body && r.body.cancel().catch(() => {}); return responder(413, { 'content-type': 'text/plain; charset=utf-8' }, Buffer.from('Demasiado grande para el control remoto.')); }
      const cuerpo = Buffer.from(await r.arrayBuffer()); if (cuerpo.length > MAX) return responder(413, { 'content-type': 'text/plain; charset=utf-8' }, Buffer.from('Demasiado grande para el control remoto.'));
      responder(r.status, cab, cuerpo);
    } catch (e) { responder(502, { 'content-type': 'text/plain; charset=utf-8' }, Buffer.from('La Superapp no respondió: ' + e.message)); }
  }
  function abrir() {
    if (!vivo) return;
    try { ws = new WS(url); } catch (e) { log('Remoto: ' + e.message); return setTimeout(abrir, espera); }
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hola', token }));
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      if (m.t === 'listo') { espera = 2000; if (!avisado) log('Remoto: conectado al puente de Railway'); avisado = true; clearInterval(latido); latido = setInterval(() => { try { ws.send('{"t":"latido"}'); } catch { /* se cae solo */ } }, 25000); }
      else if (m.t === 'pedido') atender(m);
    };
    ws.onclose = () => { clearInterval(latido); if (!vivo) return; if (avisado) log('Remoto: se cortó la conexión; reintentando'); avisado = false; setTimeout(abrir, espera); espera = Math.min(espera * 2, 60000); };
    ws.onerror = () => {};
  }
  abrir();
  return { parar: () => { vivo = false; clearInterval(latido); try { ws.close(); } catch { /* ya cerrado */ } }, conectado: () => Boolean(ws && ws.readyState === 1 && avisado) };
}

module.exports = { conectar };
