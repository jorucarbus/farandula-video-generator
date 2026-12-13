// Ayudas comunes de las plantillas (corren dentro de Edge).
window.colorDe = (d, nombre) => ({ negro: '#1b1b1b', rojo: d.colores.rojo, verde: d.colores.verde, gris: d.colores.gris })[nombre || d.color || 'negro'] || '#1b1b1b';
window.aclarar = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = s => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * k); return `rgb(${c(16)},${c(8)},${c(0)})`; };
window.$ = s => document.querySelector(s);
window.numero = (v, agrupar) => (agrupar === false ? String(Math.round(v)) : Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'));
