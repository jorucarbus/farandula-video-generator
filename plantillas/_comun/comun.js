// Ayudas comunes de las plantillas (corren dentro de Edge).
window.colorDe = (d, nombre) => ({ negro: '#1b1b1b', rojo: d.colores.rojo, verde: d.colores.verde, gris: d.colores.gris })[nombre || d.color || 'negro'] || '#1b1b1b';
window.aclarar = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = s => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * k); return `rgb(${c(16)},${c(8)},${c(0)})`; };
window.$ = s => document.querySelector(s);
window.numero = (v, agrupar) => (agrupar === false ? String(Math.round(v)) : Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
// Achica la letra de `el` hasta que su alto quepa en `maxAlto` (px) o llegue a `min` px.
window.ajustar = (el, maxAlto, min = 22) => { let t = parseFloat(getComputedStyle(el).fontSize); while (el.scrollHeight > maxAlto && t > min) { t -= 2; el.style.fontSize = t + 'px'; } return t; };
// Una línea: achica hasta 68 % y si aún no cabe, corta con puntos suspensivos.
window.unaLinea = (el, maxAncho) => { const t0 = parseFloat(getComputedStyle(el).fontSize); let t = t0; el.style.whiteSpace = 'nowrap'; while (el.scrollWidth > maxAncho && t > t0 * 0.68) { t -= 1; el.style.fontSize = t + 'px'; } if (el.scrollWidth > maxAncho) { let s = el.textContent; while (s.length > 4 && el.scrollWidth > maxAncho) { s = s.slice(0, -1); el.textContent = s.trimEnd() + '…'; } } };
window.esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Encaja una foto en un círculo de lado `lado` px con la cara (foco {cx, cy, r} en fracción del ANCHO de la foto) al centro y sin bordes vacíos.
window.encajarFoto = (img, lado, foco) => new Promise(ok => {
  const listo = () => {
    const W = img.naturalWidth, H = img.naturalHeight; let s = Math.max(lado / W, lado / H), cx = 0.5 * W, cy = 0.5 * H; // sin foco: la foto ya viene recortada con la cara al centro (_circulo.jpg)
    if (foco && foco.r) { s = Math.max(s, (lado * 0.30) / (foco.r * W)); cx = foco.cx * W; cy = foco.cy * H; }
    let x = lado / 2 - cx * s, y = lado / 2 - cy * s; x = Math.min(0, Math.max(lado - W * s, x)); y = Math.min(0, Math.max(lado - H * s, y));
    Object.assign(img.style, { position: 'absolute', width: W * s + 'px', height: H * s + 'px', left: x + 'px', top: y + 'px', maxWidth: 'none' }); ok();
  };
  if (img.complete && img.naturalWidth) listo(); else { img.onload = listo; img.onerror = () => ok(); }
});
// Parte el texto de `el` en <span> por letra (cada palabra en un .pal para que no se corte a media palabra) o por palabra.
window.partir = (el, modo = 'letras') => {
  const palabras = String(el.textContent).trim().split(/\s+/), caja = el; el.textContent = ''; el = document.createElement('span'); el.className = 'bloque'; el.style.display = 'block'; el.style.maxWidth = '100%'; caja.appendChild(el);
  palabras.forEach((p, i) => {
    const w = document.createElement('span'); w.className = 'pal'; w.style.display = 'inline-block'; w.style.whiteSpace = 'nowrap';
    if (modo === 'letras') [...p].forEach(c => { const s = document.createElement('span'); s.className = 'let'; s.style.display = 'inline-block'; s.textContent = c; w.appendChild(s); }); else w.textContent = p;
    el.appendChild(w); if (i < palabras.length - 1) el.appendChild(document.createTextNode(' '));
  });
  return modo === 'letras' ? [...el.querySelectorAll('.let')] : [...el.querySelectorAll('.pal')];
};
// Azar con semilla: la misma plantilla con el mismo texto graba siempre igual (la caché depende de eso).
window.azar = semilla => { let s = 0; for (const c of String(semilla)) s = (s * 31 + c.charCodeAt(0)) >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
