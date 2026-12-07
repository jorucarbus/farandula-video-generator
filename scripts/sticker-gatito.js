// Dibuja el sticker propio del gatito (assets/stickers/gatito.png, sin fondo, borde blanco). La dueña puede poner otros PNG en esa carpeta.
const fs = require('fs'), path = require('path'), { createCanvas } = require('@napi-rs/canvas');
const N = 900, c = createCanvas(N, N), x = c.getContext('2d');
const cabeza = () => { x.beginPath(); x.moveTo(170, 420); x.lineTo(165, 165); x.quadraticCurveTo(170, 125, 210, 145); x.lineTo(375, 245); x.quadraticCurveTo(450, 228, 525, 245); x.lineTo(690, 145); x.quadraticCurveTo(730, 125, 735, 165); x.lineTo(730, 420); x.bezierCurveTo(860, 640, 690, 800, 450, 800); x.bezierCurveTo(210, 800, 40, 640, 170, 420); x.closePath(); };
const ovalo = (a, b, r, s, col, g = 0) => { x.beginPath(); x.ellipse(a, b, r, s, g, 0, 7); x.fillStyle = col; x.fill(); };
x.lineJoin = x.lineCap = 'round'; cabeza(); x.lineWidth = 90; x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = '#f6a64a'; x.fill();
x.save(); cabeza(); x.clip();
for (const m of [1, -1]) { x.save(); x.translate(450, 0); x.scale(m, 1); x.fillStyle = '#ffc9c4'; x.beginPath(); x.moveTo(-250, 330); x.lineTo(-252, 195); x.lineTo(-145, 270); x.fill(); x.fillStyle = '#d97f25'; for (const y of [520, 590]) { x.beginPath(); x.moveTo(-420, y - 22); x.lineTo(-268, y); x.lineTo(-420, y + 24); x.fill(); } x.restore(); }
x.fillStyle = '#d97f25'; for (const a of [375, 450, 525]) { x.beginPath(); x.moveTo(a - 24, 220); x.lineTo(a + 24, 220); x.lineTo(a, a === 450 ? 385 : 345); x.fill(); }
ovalo(450, 690, 190, 130, '#fff3e2'); x.restore();
for (const a of [300, 600]) { ovalo(a, 510, 60, 70, '#2b2130'); ovalo(a - 18, 484, 22, 25, '#fff'); ovalo(a + 22, 536, 10, 11, '#fff'); ovalo(a + (a < 450 ? -70 : 70), 615, 44, 25, '#ff9d94'); }
x.fillStyle = '#e8657a'; x.beginPath(); x.moveTo(418, 592); x.quadraticCurveTo(450, 578, 482, 592); x.quadraticCurveTo(474, 626, 450, 632); x.quadraticCurveTo(426, 626, 418, 592); x.fill();
x.strokeStyle = '#2b2130'; x.lineWidth = 11; x.beginPath(); x.moveTo(450, 632); x.lineTo(450, 655); x.moveTo(385, 660); x.quadraticCurveTo(420, 702, 450, 655); x.quadraticCurveTo(480, 702, 515, 660); x.stroke();
const f = path.join(__dirname, '..', 'assets', 'stickers', 'gatito.png'); fs.writeFileSync(f, c.toBuffer('image/png')); console.log(f);
