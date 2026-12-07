// Corre un programa SIN ventanas negras y sobrevive al gestor. En Windows, un proceso `detached` no tiene consola, y cada programa de
// consola que él abre (py, yt-dlp, ffmpeg, Whisper) saca su propia ventana. Aquí lo separado del gestor es este script, y el programa
// va con consola OCULTA, que heredan todos sus hijos. Ojo: windowsHide solo oculta la consola si ninguna salida se hereda; por eso hay tuberías.
// Uso: require('./lanzar-oculto').lanzarOculto(cmd, args, { cwd, env, salida })  → proceso (su pid sirve para vigilarlo y matar el árbol)
const { spawn } = require('child_process');

function lanzarOculto(cmd, args = [], { cwd, env = process.env, salida = 'ignore' } = {}) {
  const h = spawn(process.execPath, [__filename, cmd, ...args], { cwd, env, detached: true, windowsHide: true, stdio: ['ignore', salida, salida] });
  h.on('error', e => console.log('No pude lanzar', cmd, e.message)); h.unref(); return h;
}
module.exports = { lanzarOculto };

if (require.main === module) {
  const [cmd, ...args] = process.argv.slice(2);
  const h = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  h.stdout.pipe(process.stdout, { end: false }); h.stderr.pipe(process.stderr, { end: false });
  h.on('error', e => { console.error('No pude abrir', cmd, e.message); process.exitCode = 1; });
  h.on('exit', c => { process.exitCode = c == null ? 1 : c; });
}
