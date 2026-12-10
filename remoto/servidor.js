// Puente de la Superapp en Railway: muestra la Superapp de la PC detrás de una contraseña.
//  - La PC se conecta HACIA aquí (gestor/remoto.js) por WebSocket: no se abre ningún puerto en la casa.
//  - Cada pedido del navegador viaja por ese túnel a la PC y vuelve. Aquí no se guarda nada.
//  - Videos y audios NO pasan: se ven por Telegram o por Drive (lo decide el usuario: Railway es solo control).
// Variables: CLAVE (la contraseña para entrar), TOKEN_PC (lo mismo que REMOTO_TOKEN en el .env de la PC), PORT.
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const MAX_PEDIDO = 30 * 1048576, MAX_RESPUESTA = 20 * 1048576, ESPERA = 180e3, SESION = 7 * 864e5;
const BLOQUEADO = /^(video|audio)\//i;
const iguales = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function crearPuente({ clave, token, ahora = () => Date.now(), log = (...a) => console.log(new Date().toISOString(), ...a) }) {
  if (!clave || clave.length < 10) throw new Error('falta CLAVE (mínimo 10 caracteres)');
  if (!token || token.length < 32) throw new Error('falta TOKEN_PC (mínimo 32 caracteres)');
  const secreto = crypto.createHash('sha256').update('sesion:' + token + ':' + clave).digest(); // cambiar la clave cierra todas las sesiones
  const firmar = exp => `${exp}.${crypto.createHmac('sha256', secreto).update(String(exp)).digest('base64url')}`;
  const sesionValida = c => { const m = /(?:^|;\s*)s=(\d+)\.([\w-]+)/.exec(c || ''); return Boolean(m && Number(m[1]) > ahora() && iguales(firmar(m[1]), `${m[1]}.${m[2]}`)); };

  // ---- intentos fallidos: 5 por IP → 15 min fuera; 30 en una hora entre todas → 1 h sin poder entrar nadie
  const fallos = new Map(); let globales = [];
  const bloqueo = ip => { const f = fallos.get(ip); globales = globales.filter(t => ahora() - t < 3600e3); if (globales.length >= 30) return 'Demasiados intentos fallidos. Espera una hora.'; return f && f.n >= 5 && ahora() - f.t < 900e3 ? 'Demasiados intentos. Espera 15 minutos.' : null; };
  const fallar = ip => { const f = fallos.get(ip); const n = f && ahora() - f.t < 900e3 ? f.n + 1 : 1; fallos.set(ip, { n, t: ahora() }); globales.push(ahora()); };

  let pc = null, siguiente = 1; const pendientes = new Map();
  const pagina = (res, estado, titulo, cuerpo) => { res.writeHead(estado, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-frame-options': 'DENY' }); res.end(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title><body style="font-family:system-ui;max-width:420px;margin:12vh auto;padding:0 20px;color:#222"><h2>${titulo}</h2>${cuerpo}</body></html>`); };
  const formulario = (res, aviso = '', estado = 200) => pagina(res, estado, 'Superapp', `${aviso ? `<p style="color:#b00">${aviso}</p>` : ''}<form method="post" action="/_entrar"><input type="password" name="clave" autofocus autocomplete="current-password" placeholder="Contraseña" style="width:100%;padding:10px;font-size:16px;box-sizing:border-box"><button style="margin-top:10px;padding:10px 18px;font-size:16px">Entrar</button></form>`);
  const ipDe = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const leerCuerpo = (req, max) => new Promise((ok, no) => { const partes = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(new Error('demasiado grande')); req.destroy(); } else partes.push(d); }); req.on('end', () => ok(Buffer.concat(partes))); req.on('error', no); });

  async function atender(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/_salud') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, pc: Boolean(pc) })); }
    if (url.pathname === '/_entrar' && req.method === 'POST') {
      const ip = ipDe(req), b = bloqueo(ip); if (b) return formulario(res, b, 429);
      let clv = ''; try { clv = new URLSearchParams((await leerCuerpo(req, 4096)).toString()).get('clave') || ''; } catch { /* vacío */ }
      if (!iguales(clv, clave)) { fallar(ip); log('entrada fallida desde', ip); return formulario(res, 'Contraseña incorrecta.', 401); }
      fallos.delete(ip); log('entrada correcta desde', ip);
      res.writeHead(303, { location: '/', 'set-cookie': `s=${firmar(ahora() + SESION)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESION / 1000}`, 'cache-control': 'no-store' }); return res.end();
    }
    if (url.pathname === '/_salir') { res.writeHead(303, { location: '/', 'set-cookie': 's=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' }); return res.end(); }
    if (!sesionValida(req.headers.cookie)) { if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return formulario(res); res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: 'la sesión venció: recarga la página y entra otra vez' })); }
    if (!pc) return pagina(res, 503, 'La PC no está conectada', '<p>Revisa que la PC esté encendida y la Superapp abierta. Se conecta sola en cuanto arranca.</p><p><a href="">Reintentar</a></p>');
    let cuerpo; try { cuerpo = ['GET', 'HEAD'].includes(req.method) ? Buffer.alloc(0) : await leerCuerpo(req, MAX_PEDIDO); } catch { return pagina(res, 413, 'Demasiado grande', '<p>El archivo pesa más de 30 MB.</p>'); }
    const id = siguiente++, cab = {}; for (const h of ['content-type', 'accept', 'if-none-match', 'if-modified-since']) if (req.headers[h]) cab[h] = req.headers[h];
    const r = await new Promise(ok => {
      const reloj = setTimeout(() => { pendientes.delete(id); ok({ estado: 504, cab: { 'content-type': 'text/plain; charset=utf-8' }, cuerpo: Buffer.from('La PC tardó demasiado en responder.') }); }, ESPERA);
      pendientes.set(id, x => { clearTimeout(reloj); pendientes.delete(id); ok(x); });
      pc.send(JSON.stringify({ t: 'pedido', id, metodo: req.method, ruta: url.pathname + url.search, cab, cuerpo: cuerpo.toString('base64') }));
    });
    const tipo = String(r.cab['content-type'] || '');
    if (BLOQUEADO.test(tipo)) return pagina(res, 403, 'Los videos no se ven por aquí', '<p>Usa «Enviar a Telegram» o «Pasar a Drive».</p>');
    const salida = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }; for (const h of ['content-type', 'location', 'content-disposition', 'etag', 'last-modified']) if (r.cab[h]) salida[h] = r.cab[h];
    if (salida.location && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(salida.location)) salida.location = salida.location.replace(/^https?:\/\/[^/]+/i, '');
    res.writeHead(r.estado, salida); res.end(req.method === 'HEAD' ? undefined : r.cuerpo);
  }

  const servidor = http.createServer((req, res) => atender(req, res).catch(e => { log('error:', e.message); if (!res.headersSent) pagina(res, 500, 'Error', '<p>Algo falló en el puente.</p>'); else res.end(); }));
  const wss = new WebSocketServer({ server: servidor, path: '/_pc', maxPayload: MAX_RESPUESTA * 1.4 });
  wss.on('connection', (ws, req) => {
    let conocida = false; const fuera = setTimeout(() => ws.terminate(), 5000);
    ws.on('message', datos => {
      let m; try { m = JSON.parse(datos); } catch { return ws.terminate(); }
      if (!conocida) { // primer mensaje: el token de la PC
        if (m.t !== 'hola' || !iguales(m.token, token)) { log('conexión de PC rechazada desde', ipDe(req)); return ws.terminate(); }
        clearTimeout(fuera); conocida = true; if (pc) pc.terminate(); pc = ws; log('PC conectada'); return ws.send(JSON.stringify({ t: 'listo' }));
      }
      if (m.t === 'respuesta' && pendientes.has(m.id)) pendientes.get(m.id)({ estado: Number(m.estado) || 502, cab: m.cab || {}, cuerpo: Buffer.from(m.cuerpo || '', 'base64') });
    });
    ws.on('close', () => { clearTimeout(fuera); if (pc === ws) { pc = null; log('PC desconectada'); for (const f of [...pendientes.values()]) f({ estado: 502, cab: { 'content-type': 'text/plain; charset=utf-8' }, cuerpo: Buffer.from('La PC se desconectó.') }); } });
    ws.on('error', () => {});
  });
  return { servidor, conectada: () => Boolean(pc) };
}

if (require.main === module) {
  const p = crearPuente({ clave: process.env.CLAVE, token: process.env.TOKEN_PC || process.env.REMOTO_TOKEN });
  p.servidor.listen(Number(process.env.PORT) || 8080, () => console.log('Puente listo'));
}

module.exports = { crearPuente };
