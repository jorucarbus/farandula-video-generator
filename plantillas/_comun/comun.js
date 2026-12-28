// Ayudas comunes de las plantillas (corren dentro de Edge).
window.colorDe = (d, nombre) => ({ negro: '#1b1b1b', rojo: d.colores.rojo, verde: d.colores.verde, gris: d.colores.gris })[nombre || d.color || 'negro'] || '#1b1b1b';
window.aclarar = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = s => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * k); return `rgb(${c(16)},${c(8)},${c(0)})`; };
window.$ = s => document.querySelector(s);
window.numero = (v, agrupar) => (agrupar === false ? String(Math.round(v)) : Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
// Achica la letra de `el` hasta que su alto quepa en `maxAlto` (px) o llegue a `min` px.
// también el ancho: una palabra larga (nowrap) en letra grande se salía del cuadro y se cortaba («RESULTADO» sin la S, 2026-12-27)
const ancha = el => { const vw = document.documentElement.clientWidth - 24; return [...el.querySelectorAll('.pal')].some(w => w.offsetWidth > el.clientWidth + 1 || w.getBoundingClientRect().width > vw) || el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().width > vw; };
// achica la letra de un elemento hasta que su ancho quepa en `max` px
window.encajarAncho = (el, max, min = 24) => { if (!el) return; let t = parseFloat(getComputedStyle(el).fontSize); while (el.getBoundingClientRect().width > max && t > min) { t -= 2; el.style.fontSize = t + 'px'; } };
window.ajustar = (el, maxAlto, min = 22) => { let t = parseFloat(getComputedStyle(el).fontSize); while ((el.scrollHeight > maxAlto || ancha(el)) && t > min) { t -= 2; el.style.fontSize = t + 'px'; } return t; };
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
// ── KIT DE LUZ (pedido de ella, 2026-12-17: «todo con iluminación gana profundidad»). Lo aplica el grabador cuando la pieza trae
// `ambiente` (lo elige el guion visual). Nivel 1: una sola dirección de luz (sombra hacia el lado contrario), borde y resplandor del
// color del ambiente, tinte suave. Nivel 2: relieve con un foco de luz que CRUZA la pieza (filtro de iluminación del navegador sobre
// la forma de la pieza), con el comportamiento del ambiente: fiesta = luces de colores que cambian, encierro = azul con parpadeo rojo,
// escándalo = flashes de cámara, playa = sol cálido de atardecer, romance = rosado suave, noche = neón frío, tristeza = luz baja azul.
window.AMBIENTES_LUZ = {
  playa:     { luz: '#ffd08a', tinte: '#ff9a3c', borde: '#ffcf7a', fuerza: 0.85, mov: 'barrido' },
  fiesta:    { luz: '#ff5fd2', tinte: '#b04dff', borde: '#ff5fd2', fuerza: 0.95, mov: 'colores', colores: ['#ff5fd2', '#4dd8ff', '#ffe14d', '#7dff6a'] },
  encierro:  { luz: '#8fb4ff', tinte: '#2b4dff', borde: '#6f8dff', fuerza: 0.7, mov: 'sirena', alerta: '#ff2b3a' },
  escandalo: { luz: '#ffffff', tinte: '#ffffff', borde: '#ffffff', fuerza: 0.6, mov: 'flashes' },
  romance:   { luz: '#ffc2dc', tinte: '#ff6fa5', borde: '#ffb3d1', fuerza: 0.75, mov: 'barrido' },
  noche:     { luz: '#7fe7ff', tinte: '#3a2bff', borde: '#36d6ff', fuerza: 0.8, mov: 'barrido' },
  tristeza:  { luz: '#9fb7d9', tinte: '#36507a', borde: '#8aa4cc', fuerza: 0.5, mov: 'barrido' },
};
window.luz = (d, tl, sel = '.raiz') => {
  const A = AMBIENTES_LUZ[d.ambiente]; if (!A) return tl;
  const el = document.querySelector(sel), W = d.ancho || 1000, H = d.alto || 400, ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.position = 'absolute';
  svg.innerHTML = `<filter id="luzKit" x="-15%" y="-25%" width="130%" height="150%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="4" result="alto"/>
    <feDiffuseLighting in="alto" surfaceScale="5" diffuseConstant="1.15" lighting-color="${A.luz}" result="difusa"><feDistantLight azimuth="225" elevation="48"/></feDiffuseLighting>
    <feComposite in="SourceGraphic" in2="difusa" operator="arithmetic" k1="0.78" k2="0.3" k3="0" k4="0" result="sombreado"/>
    <feComposite in="sombreado" in2="SourceAlpha" operator="in" result="base"/>
    <feSpecularLighting in="alto" surfaceScale="6" specularConstant="1" specularExponent="26" lighting-color="${A.luz}" result="brillo"><fePointLight id="foco" x="${-W * 0.3}" y="${-H * 0.6}" z="${H * 0.7}"/></feSpecularLighting>
    <feComposite in="brillo" in2="SourceAlpha" operator="in" result="brilloDentro"/>
    <feComposite id="mezcla" in="base" in2="brilloDentro" operator="arithmetic" k1="0" k2="1" k3="${A.fuerza * 0.6}" k4="0"/>
  </filter>`;
  document.body.appendChild(svg);
  // borde de luz arriba-izquierda (de donde viene la luz) y sombra hacia abajo-derecha, más el resplandor del ambiente
  el.style.filter = `url(#luzKit) drop-shadow(-2px -2px 0 ${A.borde}aa) drop-shadow(0 0 22px ${A.borde}aa) drop-shadow(10px 14px 10px rgba(0,0,0,.45))`;
  const foco = svg.querySelector('#foco'), mezcla = svg.querySelector('#mezcla'), fl = svg.querySelectorAll('feSpecularLighting, feDiffuseLighting'), t0 = 0.1, dur = Math.max(1.6, tl.duration() + 0.3);
  tl.fromTo(foco, { attr: { x: -W * 0.3, y: -H * 0.6 } }, { attr: { x: W * 1.2, y: H * 0.2 }, duration: dur, ease: 'sine.inOut' }, t0);
  if (A.mov === 'colores') A.colores.forEach((c, i) => tl.set(fl, { attr: { 'lighting-color': c } }, t0 + i * (dur / A.colores.length)));
  if (A.mov === 'sirena') for (let k = 0; k < 4; k++) tl.set(fl, { attr: { 'lighting-color': A.alerta } }, t0 + 0.25 + k * 0.45).set(fl, { attr: { 'lighting-color': A.luz } }, t0 + 0.45 + k * 0.45);
  if (A.mov === 'flashes') { const r = azar(d.texto || d.etiqueta || 'flash'); for (let k = 0; k < 5; k++) { const s = t0 + 0.15 + r() * (dur - 0.3); tl.set(mezcla, { attr: { k3: 1.8 } }, s).set(mezcla, { attr: { k3: A.fuerza * 0.6 } }, s + 0.06); } }
  return tl;
};
