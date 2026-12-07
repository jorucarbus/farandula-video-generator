// El Python que tiene mediapipe y opencv (rostros locales). El `python` del PATH puede ser otro más nuevo sin esas librerías: el paso
// fallaba callado y los videos salían con los rostros que adivina el modelo. Orden: PYTHON_ROSTROS, py -3.13, python.
const { spawnSync } = require('child_process');
let elegido;
function pyRostros() {
  if (elegido) return elegido;
  for (const [cmd, ...pre] of [process.env.PYTHON_ROSTROS && [process.env.PYTHON_ROSTROS], ['py', '-3.13'], ['python']].filter(Boolean)) {
    const r = spawnSync(cmd, [...pre, '-c', 'import sys,importlib.util as u;sys.exit(0 if u.find_spec("cv2") and u.find_spec("mediapipe") else 1);'], { windowsHide: true, timeout: 30000 });
    if (r.status === 0) return (elegido = { cmd, pre });
  }
  return (elegido = { cmd: 'python', pre: [] });
}
module.exports = { pyRostros };
