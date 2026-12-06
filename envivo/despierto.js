// Mantener la PC despierta mientras haya agenda o grabaciones (Windows: SetThreadExecutionState desde un PowerShell que queda
// vivo; al cerrarlo, Windows vuelve a su configuración de suspensión). La pantalla sí se puede apagar.
const { spawn } = require('child_process');

const SCRIPT = "Add-Type -Name P -Namespace W -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; " +
  "[W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null; while ($true) { Start-Sleep -Seconds 60; [W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null }";

function crearDespierto({ lanzar = () => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, stdio: 'ignore' }), log = () => {} } = {}) {
  let hijo = null;
  return {
    activo: () => Boolean(hijo),
    poner(si) {
      if (si && !hijo) { hijo = lanzar(); hijo.on('exit', () => { hijo = null; }); log('PC: se mantiene despierta (hay agenda o grabaciones)'); }
      else if (!si && hijo) { try { hijo.kill(); } catch { /* ya no estaba */ } hijo = null; log('PC: puede suspenderse otra vez'); }
      return Boolean(hijo);
    },
  };
}

module.exports = { crearDespierto, SCRIPT };
