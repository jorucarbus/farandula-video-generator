// Liga el bot de Telegram a TU chat (solo ese chat podrá aprobar guiones). Correr en tu terminal:
//   node -r dotenv/config scripts/telegram-vincular.js
// Antes: crea el bot con @BotFather (/newbot) y pega su token en .env como TELEGRAM_BOT_TOKEN=... (no se imprime nunca).
// El script muestra un código; mándale al bot «/vincular CÓDIGO» y queda guardado TELEGRAM_CHAT_ID en .env. Luego reinicia el gestor.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV = path.join(__dirname, '..', '.env');
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { console.error('Falta TELEGRAM_BOT_TOKEN en .env (créalo con @BotFather).'); process.exit(1); }
const llamar = async (m, c) => { const r = await fetch(`https://api.telegram.org/bot${token}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c || {}) }); const j = await r.json(); if (!j.ok) throw new Error(String(j.description).split(token).join('***')); return j.result; };

function escribirEnv(clave, valor) {
  let s = ''; try { s = fs.readFileSync(ENV, 'utf8'); } catch { /* nuevo */ }
  const linea = `${clave}=${valor}`, re = new RegExp(`^${clave}=.*$`, 'm');
  s = re.test(s) ? s.replace(re, linea) : s.replace(/\s*$/, '\n') + linea + '\n';
  fs.writeFileSync(ENV, s);
}

(async () => {
  const yo = await llamar('getMe');
  if (process.env.TELEGRAM_CHAT_ID && !process.argv.includes('--otra-vez')) {
    console.log(`El bot @${yo.username} ya está ligado a un chat. Para cambiarlo: apaga el gestor y corre con --otra-vez.`); return;
  }
  const codigo = crypto.randomInt(100000, 999999).toString();
  console.log(`Abre @${yo.username} en Telegram y mándale:\n\n   /vincular ${codigo}\n\n(Esperando hasta 5 minutos…)`);
  let offset = 0; const fin = Date.now() + 5 * 60e3;
  while (Date.now() < fin) {
    const us = await llamar('getUpdates', { offset, timeout: 20, allowed_updates: ['message'] });
    for (const u of us) {
      offset = u.update_id + 1;
      const m = u.message; if (!m || !m.text) continue;
      if (m.text.trim() === `/vincular ${codigo}` && m.chat.type === 'private') {
        escribirEnv('TELEGRAM_CHAT_ID', String(m.chat.id));
        await llamar('getUpdates', { offset, timeout: 0 }); // confirma lo leído
        await llamar('sendMessage', { chat_id: m.chat.id, text: '✔ Listo: aquí te llegarán los guiones por aprobar. Reinicia el gestor para activarlo.' });
        console.log('✔ Chat ligado y guardado en .env. Reinicia el gestor (o espera a que se reinicie) para activar el bot.');
        return;
      }
    }
  }
  console.log('No llegó el código a tiempo. Vuelve a correrlo.'); process.exitCode = 1;
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
