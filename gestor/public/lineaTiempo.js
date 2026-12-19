// LÍNEA DE TIEMPO del guion por aprobar: la voz gratis (previa), su onda, las palabras unidas al audio (clic = escuchar desde ahí;
// al reproducir se resalta la palabra que suena), las marcas de la cita ([GANCHO] [CONTEXTO] [REMATE] o [CITA]) y tus links.
// Todo se arrastra con el mouse: soltar una marca o un link sobre una palabra lo pone justo ANTES de esa palabra.
// Nada de esto es obligatorio: si apruebas sin tocarlo, el video sale como siempre.
(function () {
  const RE_MARCA = /\[(GANCHO|CONTEXTO|REMATE|CITA)\b[^\]]*\]/gi;
  const COLOR = { GANCHO: '#e5173f', CONTEXTO: '#2563eb', REMATE: '#7c3aed', CITA: '#e5173f', LINK: '#0e8a5f' };
  const NOMBRE = { GANCHO: 'Gancho', CONTEXTO: 'Contexto', REMATE: 'Remate', CITA: 'Cita' };
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const fmt = t => { t = Math.max(0, t || 0); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };

  // El texto en pantalla → marcas (con cuántas palabras de narración hay antes) y palabras de la narración (fuera de las marcas)
  function leer(texto) {
    const marcas = []; let m; RE_MARCA.lastIndex = 0;
    while ((m = RE_MARCA.exec(texto))) marcas.push({ tipo: m[1].toUpperCase(), n: Number((m[0].match(/\d/) || [1])[0]), texto: m[0], ini: m.index, fin: m.index + m[0].length });
    const pals = [], re = /\S+/g; let w;
    while ((w = re.exec(texto))) { const ini = w.index, fin = ini + w[0].length; if (marcas.some(x => ini < x.fin && fin > x.ini) || !norm(w[0])) continue; pals.push({ w: w[0], ini, fin }); }
    for (const x of marcas) x.k = pals.filter(p => p.ini < x.ini).length;
    return { marcas, pals };
  }
  const narracion = texto => texto.replace(RE_MARCA, ' ').replace(/\s+/g, ' ').trim();
  // Mueve la marca n° i para que quede antes de la palabra k (k = número de palabras: al final si k ≥ total)
  // quita la marca de la cita n y renumera las de después (igual que el servidor)
  const renumerar = (t, n) => String(t).replace(/\s*\[CITA(?:\s*(\d))?\]\s*/gi, (m, d) => { const k = Number(d || 1); return k === n ? ' ' : k > n ? ` ${k - 1 === 1 ? '[CITA]' : `[CITA ${k - 1}]`} ` : m; }).replace(/[ \t]+/g, ' ').trim();
  function moverMarca(texto, i, k) {
    const L = leer(texto), mk = L.marcas[i]; if (!mk) return texto;
    const sin = (texto.slice(0, mk.ini).replace(/\s+$/, '') + ' ' + texto.slice(mk.fin).replace(/^\s+/, '')).trim(), L2 = leer(sin), sep = mk.tipo === 'CITA' ? ' ' : '\n\n';
    if (k >= L2.pals.length) return sin.replace(/\s+$/, '') + sep + mk.texto;
    const s = L2.pals[k].ini; return (sin.slice(0, s).replace(/\s+$/, '') + sep + mk.texto + sep + sin.slice(s).replace(/^\s+/, '')).trim();
  }
  // Palabras del texto ↔ palabras de la voz (pueden diferir un poco: números, horas dichas). Devuelve [{s, e}] por palabra del texto.
  function alinear(pals, voz) {
    const T = pals.map(p => norm(p.w)), V = voz.map(v => norm(v.w)), out = new Array(pals.length).fill(null); let i = 0, j = 0;
    while (i < T.length && j < V.length) {
      if (T[i] === V[j] || (T[i].length > 3 && V[j].startsWith(T[i].slice(0, 4)))) { out[i++] = voz[j++]; continue; }
      let a = -1; for (let d = 1; d <= 4 && j + d < V.length; d++) if (V[j + d] === T[i]) { a = j + d; break; }
      if (a >= 0) { j = a; continue; }
      let b = -1; for (let d = 1; d <= 4 && i + d < T.length; d++) if (T[i + d] === V[j]) { b = i + d; break; }
      if (b >= 0) { i = b; continue; }
      out[i++] = voz[j++];
    }
    // huecos: se reparten entre los vecinos conocidos
    for (let k = 0; k < out.length; k++) if (!out[k]) { let a = k - 1; while (a >= 0 && !out[a]) a--; let b = k + 1; while (b < out.length && !out[b]) b++;
      const t0 = a >= 0 ? out[a].e : 0, t1 = b < out.length ? out[b].s : (voz.length ? voz[voz.length - 1].e : t0), n = b - a, f = (k - a) / n; out[k] = { s: t0 + (t1 - t0) * f, e: t0 + (t1 - t0) * Math.min(1, f + 1 / n), aprox: true }; }
    return out;
  }

  let estilo = false;
  function ponerEstilo() {
    if (estilo) return; estilo = true;
    document.head.append(Object.assign(document.createElement('style'), { textContent: `
      .ldt { margin:8px 0 4px; padding:8px; border:1px solid var(--borde); border-radius:10px; background:color-mix(in srgb, var(--panel) 92%, var(--c-producir)); }
      .ldt .barra { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:6px; font-size:13px; }
      .ldt audio { height:32px; flex:1; min-width:220px; }
      .ldt canvas { width:100%; height:72px; display:block; border-radius:6px; background:var(--panel); cursor:pointer; touch-action:none; }
      .ldt .pals { text-align:left; max-height:230px; overflow:auto; line-height:2.1; padding:6px 4px; margin-top:6px; background:var(--panel); border-radius:6px; font-size:15px; }
      .ldt .p { padding:1px 2px; border-radius:4px; cursor:pointer; }
      .ldt .p:hover { background:color-mix(in srgb, var(--c-producir) 18%, transparent); }
      .ldt .p.ahora { background:var(--amarillo); color:#000; }
      .ldt .p.sel { outline:2px solid var(--acento); }
      .ldt .p.encima { box-shadow:-3px 0 0 0 var(--rojo); }
      .ldt .chip-m { display:inline-block; padding:0 8px; margin:0 3px; border-radius:12px; color:#fff; font-size:12px; font-weight:600; cursor:grab; user-select:none; line-height:20px; vertical-align:middle; }
      .ldt .chip-m:active { cursor:grabbing; }
      .ldt .chip-m b { margin-left:6px; cursor:pointer; opacity:.85; }
      .ldt .fin { display:inline-block; padding:0 10px; margin-left:4px; border:1px dashed var(--borde); border-radius:10px; color:var(--suave); font-size:12px; }
      .ldt .ayuda { font-size:12px; color:var(--suave); margin-top:4px; }
      .ldt input[type=text] { flex:1; min-width:200px; } .ldt input[type=number] { width:70px; }
      .ldt .ed-link { display:flex; flex-wrap:wrap; gap:12px; margin-top:8px; padding:8px; border:2px solid #0e8a5f; border-radius:10px; background:var(--panel); }
      .ldt .ed-link video.fuente { height:260px; max-width:100%; background:#000; border-radius:8px; }
      .ldt .ed-link .ctl { flex:1; min-width:230px; display:flex; flex-direction:column; gap:8px; font-size:13px; }
      .ldt .ed-link .fila { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
      .ldt .ed-link input[type=range] { flex:1; min-width:120px; }
      .ldt .pos button { font-size:12px; padding:4px 8px; } .ldt .pos button.p { outline:2px solid #0e8a5f; }
      .ldt .telefono { position:relative; width:126px; height:224px; border-radius:12px; background:#ede8df; overflow:hidden; border:3px solid #222; flex:none; }
      .ldt .telefono .tarj { position:absolute; left:14.1%; top:23.2%; width:71.8%; height:71.8%; border-radius:6px; background:#bdb6a8; }
      .ldt .telefono .tit { position:absolute; left:10%; top:6%; width:80%; height:6%; border-radius:3px; background:#2a2a2a; opacity:.5; }
      .ldt .telefono video { position:absolute; object-fit:cover; background:#000; box-shadow:0 0 0 2px #fff; border-radius:5px; }
      .ldt .telefono video.completa { box-shadow:none; border-radius:0; }
      .ldt .telefono .rotulo { position:absolute; bottom:3px; left:0; right:0; text-align:center; font-size:10px; color:#333; }
    ` }));
  }

  // opts: { j (trabajo), g (guion de /api/guion-pendiente), ta (textarea), voz (select de la voz), api, el }
  window.lineaDeTiempo = function ({ j, g, ta, voz, api, el }) {
    ponerEstilo();
    const st = { previa: null, tiempos: [], picos: null, sel: null, links: (g.insertos || []).map(x => ({ id: x.id, url: x.url, palabra: x.palabra, desde: x.desde || 0, dura: x.dura || 2.5, pos: x.pos || 'tarjeta' })), linkSel: null, editando: null, cita: null, durs: {}, arrastre: null, timer: null, ultimaVersion: null };
    const audio = el('audio', { controls: true, preload: 'auto' }), estado = el('span', { className: 'chip gris' }, 'Voz gratis: preparando…');
    const rehacer = el('button', { className: 'b', style: 'display:none', textContent: '🔁 Escuchar con mis cambios', title: 'La voz gratis lee el texto que tienes ahora (sin aprobarlo todavía)' });
    const eleven = el('button', { className: 'b' }), aviso = el('div', { className: 'ayuda' });
    const lienzo = el('canvas', { width: 900, height: 72, title: 'Clic: escuchar desde ahí · arrastra las banderitas para mover la cita o un link' }), pals = el('div', { className: 'pals' });
    const histDiv = el('div'), url = el('input', { type: 'text', placeholder: 'Pega el link de la cita (TikTok, Instagram, YouTube…): con voces pausa la locución; si son solo imágenes va sobre la voz' }), editor = el('div');
    const agregar = el('button', { className: 'b p', textContent: '＋ Agregar cita', title: 'Se baja y se escucha (≈1 min). Yo la ubico donde mejor calza; luego la mueves y la agrandas' });
    const raiz = el('div', { className: 'ldt' },
      el('div', { className: 'barra' }, el('strong', {}, '🎧 Escúchalo antes de seguir'), estado, rehacer, eleven),
      el('div', { className: 'barra' }, audio), lienzo, pals,
      el('div', { className: 'barra', style: 'margin-top:6px' }, url, agregar), histDiv, editor,
      el('div', { className: 'ayuda' }, 'La cita (roja) entra donde está su marca y la locución se pausa mientras suena: arrástrala a otra palabra. Clic en la cita: la agrandas o achicas (más o menos de lo que dice). Las tomas sin sonido (🔗, verde) salen sobre la voz: clic para elegir la parte, la duración y la posición. Nada de esto es obligatorio.'), aviso);

    // ---- voz: gratis (ya está) o ElevenLabs (se hace al aprobar)
    const pintarEleven = () => { const v = voz ? voz.value : g.voz; eleven.textContent = v === 'eleven' ? '✨ Saldrá con ElevenLabs · volver a la gratis' : '✨ Me gusta: hacerla con ElevenLabs'; eleven.className = 'b' + (v === 'eleven' ? ' p' : ''); };
    eleven.onclick = () => { const nueva = (voz ? voz.value : g.voz) === 'eleven' ? 'gratis' : 'eleven'; api('/api/voz', { id: j.id, nombre: g.nombre, voz: nueva }).then(() => { if (voz) voz.value = nueva; g.voz = nueva; pintarEleven(); aviso.textContent = nueva === 'eleven' ? 'La voz de ElevenLabs se hace al aprobar (con este mismo texto). La gratis queda solo para escuchar.' : 'El video saldrá con esta voz gratis (no se lee de nuevo).'; }).catch(e => { aviso.textContent = '⚠ ' + e.message; }); };
    if (voz) { voz.addEventListener('change', pintarEleven); voz.addEventListener('vozcambio', pintarEleven); } pintarEleven();

    // ---- estado de la voz previa (se pide sola al gestor; aquí solo se mira)
    async function mirar() {
      if (!document.body.contains(raiz) && st.previa) { clearTimeout(st.timer); return; }
      let p; try { p = await api('/api/voz-previa?nombre=' + encodeURIComponent(g.nombre)); } catch (e) { estado.textContent = 'Voz gratis: ' + e.message; st.timer = setTimeout(mirar, 6000); return; }
      st.previa = p;
      const txt = { nada: 'Voz gratis: aún no', 'en cola': 'Voz gratis: en cola…', haciendo: 'Voz gratis: leyendo el guion… (≈1 min)', lista: `Voz gratis lista · ${fmt(p.duracion)}`, error: 'Voz gratis: falló' }[p.estado] || p.estado;
      estado.textContent = txt; estado.className = 'chip ' + (p.estado === 'lista' ? 'ok' : p.estado === 'error' ? 'r' : 'gris');
      if (p.estado === 'error') aviso.textContent = '⚠ ' + (p.error || '') + ' — pulsa «Escuchar con mis cambios» para reintentar.';
      if (p.estado === 'nada') api('/api/voz-previa', { id: j.id, nombre: g.nombre }).catch(() => {});
      if (p.estado === 'lista' && p.version !== st.ultimaVersion) { st.ultimaVersion = p.version; audio.src = p.audio; st.picos = null; cargarOnda(p.audio); }
      revisarCambios(); pintar();
      if (p.estado !== 'lista' && p.estado !== 'error') st.timer = setTimeout(mirar, 3000);
    }
    const revisarCambios = () => { const dif = st.previa && st.previa.script && norm(narracion(ta.value)) !== norm(st.previa.script); rehacer.style.display = dif || (st.previa && st.previa.estado === 'error') ? '' : 'none'; if (dif && st.previa.estado === 'lista') aviso.textContent = 'Cambiaste el texto: la voz que suena es de la versión anterior. «Escuchar con mis cambios» la vuelve a leer.'; };
    rehacer.onclick = () => { rehacer.disabled = true; api('/api/voz-previa', { id: j.id, nombre: g.nombre, guion: ta.value }).then(() => { aviso.textContent = 'Leyendo tu versión…'; clearTimeout(st.timer); st.timer = setTimeout(mirar, 1500); }).catch(e => { aviso.textContent = '⚠ ' + e.message; }).finally(() => { rehacer.disabled = false; }); };

    // ---- onda del audio
    async function cargarOnda(src) {
      try { const buf = await (await fetch(src)).arrayBuffer(), ctx = new (window.AudioContext || window.webkitAudioContext)(), a = await ctx.decodeAudioData(buf), d = a.getChannelData(0), n = 900, paso = Math.floor(d.length / n), picos = new Float32Array(n);
        for (let i = 0; i < n; i++) { let m = 0; for (let k = i * paso, f = k + paso; k < f; k += 8) { const v = Math.abs(d[k]); if (v > m) m = v; } picos[i] = m; }
        const max = Math.max(...picos) || 1; st.picos = picos.map(x => x / max); ctx.close(); dibujar();
      } catch (e) { aviso.textContent = '(no pude dibujar la onda: ' + e.message + ')'; }
    }
    const dur = () => (st.previa && st.previa.duracion) || audio.duration || 1;
    // Línea de tiempo del video: la voz se corta donde está la marca [CITA], suena la cita y la voz sigue. xDe: segundo de la voz → px; tDe: px → segundo de la voz.
    // st.durs[n]: cuánto dura la cita n ([CITA], [CITA 2]…). Cada una corta la voz donde está su marca.
    const cortes = () => { if (!st.tiempos.length) return []; return leer(ta.value).marcas.filter(x => x.tipo === 'CITA' && st.durs[x.n] > 0).map(m => ({ n: m.n, tc: tDePalabra(m.k), cd: st.durs[m.n] })).filter(c => c.tc != null).sort((a, b) => a.tc - b.tc); };
    const corte = n => cortes().find(c => c.n === (n || 1)) || null;
    const xDe = t => { const W = lienzo.width, cs = cortes(), T = dur() + cs.reduce((a, c) => a + c.cd, 0); let u = t; for (const c of cs) if (t >= c.tc - 1e-6) u += c.cd; return u / T * W; };
    const tDe = px => { const W = lienzo.width, cs = cortes(), T = dur() + cs.reduce((a, c) => a + c.cd, 0); let u = px / W * T; for (const c of cs) { if (u < c.tc) return u; if (u < c.tc + c.cd) return c.tc; u -= c.cd; } return u; };
    const xBandera = b => xDe(b.tipo === 'CITA' ? b.t - 0.001 : b.t); // la cita se dibuja desde donde corta la voz
    const tDePalabra = k => { const t = st.tiempos; if (!t.length) return null; return k >= t.length ? t[t.length - 1].e : t[k].s; };
    const banderas = () => { if (!st.tiempos.length) return []; const L = leer(ta.value), out = L.marcas.map((m, i) => ({ tipo: m.tipo, n: m.n, i, k: m.k, t: tDePalabra(m.k), color: COLOR[m.tipo], txt: NOMBRE[m.tipo] }));
      st.links.forEach((x, i) => out.push({ tipo: 'LINK', i, k: x.palabra, t: tDePalabra(x.palabra), dura: x.dura, color: COLOR.LINK, txt: '🔗' + (i + 1) })); return out; };
    function dibujar() {
      const c = lienzo, W = c.width = Math.max(300, Math.round(c.clientWidth * devicePixelRatio)), H = c.height = Math.round(72 * devicePixelRatio), x = c.getContext('2d'), css = getComputedStyle(document.body);
      x.clearRect(0, 0, W, H); const D = dur();
      if (st.picos) { x.fillStyle = css.getPropertyValue('--suave') || '#888'; const n = st.picos.length; const c = corte(), ancho = W / n * D / (D + (c ? c.cd : 0)); for (let i = 0; i < n; i++) { const h = Math.max(1, st.picos[i] * (H - 22)); x.fillRect(xDe(i / n * D), (H + 10 - h) / 2, Math.max(1, ancho - 0.5), h); } }
      else { x.fillStyle = css.getPropertyValue('--suave'); x.font = `${12 * devicePixelRatio}px sans-serif`; x.fillText(st.previa && st.previa.estado === 'lista' ? 'cargando la onda…' : 'la onda aparece cuando la voz esté lista', 10, H / 2); }
      for (const b of banderas()) { if (b.t == null) continue; const px = (st.arrastre && st.arrastre.b && st.arrastre.b.tipo === b.tipo && st.arrastre.b.i === b.i ? st.arrastre.x : xBandera(b));
        if (b.tipo === 'CITA' && st.durs[b.n]) { const c = corte(b.n), pw = c ? xDe(c.tc + 0.001) - xDe(c.tc - 0.001) : 0; x.fillStyle = st.editando === 'cita' && st.cita && st.cita.cual === b.n ? 'rgba(229,23,63,.55)' : 'rgba(229,23,63,.38)'; x.fillRect(px, 16 * devicePixelRatio, pw, H - 16 * devicePixelRatio); x.fillStyle = '#e5173f'; x.font = `${10 * devicePixelRatio}px sans-serif`; x.fillStyle = '#fff'; x.fillText(`🎤 cita${b.n > 1 ? ' ' + b.n : ''} ${st.durs[b.n].toFixed(1)} s (la voz se pausa)`, px + 5 * devicePixelRatio, H - 5 * devicePixelRatio); }
        if (b.tipo === 'LINK') { const pw = xDe(b.t + b.dura) - xDe(b.t); x.fillStyle = st.linkSel === b.i ? 'rgba(14,138,95,.38)' : 'rgba(14,138,95,.22)'; x.fillRect(px, 16 * devicePixelRatio, pw, H - 16 * devicePixelRatio); x.fillStyle = b.color; x.fillRect(px + pw - 3 * devicePixelRatio, 22 * devicePixelRatio, 6 * devicePixelRatio, H - 34 * devicePixelRatio); }
        x.fillStyle = b.color; x.fillRect(px - 1.5 * devicePixelRatio, 0, 3 * devicePixelRatio, H); x.font = `bold ${11 * devicePixelRatio}px sans-serif`; const tw = x.measureText(b.txt).width + 10 * devicePixelRatio;
        const lx = px + tw > W ? px - tw : px; x.fillRect(lx, 0, tw, 16 * devicePixelRatio); x.fillStyle = '#fff'; x.fillText(b.txt, lx + 5 * devicePixelRatio, 12 * devicePixelRatio); }
      const ph = xDe(audio.currentTime); x.fillStyle = css.getPropertyValue('--amarillo') || '#c98a00'; x.fillRect(ph - devicePixelRatio, 0, 2 * devicePixelRatio, H);
    }
    // arrastrar banderitas en la onda (pegan a la palabra más cercana); clic suelto = escuchar desde ahí
    const pxDe = ev => { const r = lienzo.getBoundingClientRect(); return (ev.clientX - r.left) * devicePixelRatio; };
    // al soltar en la onda: el fin de oración más cercano (±1,2 s), si no una pausa de la voz (±0,7 s), si no la palabra más cercana: así no se corta a media frase
    const palabraEn = t => { const T = st.tiempos, P = leer(ta.value).pals; if (!T.length) return 0; let mejor = 0, d = Infinity, pausa = -1, dp = Infinity, frase = -1, df = Infinity;
      for (let k = 0; k <= T.length; k++) { const tk = k === T.length ? T[T.length - 1].e : T[k].s, dd = Math.abs(tk - t), hueco = k === 0 || k === T.length ? 1 : T[k].s - T[k - 1].e, fin = k === 0 || k === T.length || /[.?!:;…»"]$/.test((P[k - 1] || {}).w || '');
        if (dd < d) { d = dd; mejor = k; } if (hueco >= 0.12 && dd <= 0.7 && dd < dp) { dp = dd; pausa = k; } if (fin && dd <= 1.2 && dd < df) { df = dd; frase = k; } }
      return frase >= 0 ? frase : pausa >= 0 ? pausa : mejor; };
    const palabraCercana = t => { const T = st.tiempos; let mejor = 0, d = Infinity; for (let k = 0; k < T.length; k++) { const dd = Math.abs(T[k].s - t); if (dd < d) { d = dd; mejor = k; } } return mejor; };
    lienzo.onpointerdown = ev => { const px = pxDe(ev), W = lienzo.width, D = dur(), bs = banderas();
      const fin = bs.find(b => b.tipo === 'LINK' && b.t != null && Math.abs(xDe(b.t + b.dura) - px) < 8 * devicePixelRatio);
      if (fin) { st.arrastre = { dura: fin.i }; st.linkSel = fin.i; lienzo.setPointerCapture(ev.pointerId); pintarEditor(); return; }
      const b = bs.find(b => b.t != null && Math.abs(xBandera(b) - px) < 10 * devicePixelRatio);
      if (b) { st.arrastre = { b, x: px }; if (b.tipo === 'LINK') { st.linkSel = b.i; st.editando = 'link'; pintarEditor(); } else if (b.tipo === 'CITA') abrirCita(null, b.n); lienzo.setPointerCapture(ev.pointerId); } else if (st.previa && st.previa.estado === 'lista') { audio.currentTime = tDe(px); dibujar(); } };
    lienzo.onpointermove = ev => { if (!st.arrastre) return; if (st.arrastre.dura != null) { const x = st.links[st.arrastre.dura], t = tDePalabra(x.palabra) || 0; x.dura = Math.round(Math.max(0.5, Math.min(3, tDe(pxDe(ev)) - t)) * 10) / 10; dibujar(); pintarEditor(true); return; } st.arrastre.x = pxDe(ev); dibujar(); };
    lienzo.onpointerup = ev => { if (!st.arrastre) return; if (st.arrastre.dura != null) { st.arrastre = null; guardarLinks(); return; } const { b, x } = st.arrastre; st.arrastre = null; const t = tDe(x); mover(b.tipo === 'LINK' ? { tipo: 'link', i: b.i } : { tipo: 'marca', i: b.i }, b.tipo === 'LINK' ? palabraCercana(t) : palabraEn(t)); };

    // ---- palabras (con las marcas y los links entre ellas)
    function mover(que, k) {
      if (que.tipo === 'marca') { const nuevo = moverMarca(ta.value, que.i, k); if (nuevo !== ta.value) { ta.value = nuevo; ta.dispatchEvent(new Event('input')); } }
      else if (st.links[que.i]) { st.links[que.i].palabra = k; guardarLinks(); }
      pintar();
    }
    // arrastre propio con el puntero (mouse, trackpad o dedo): la palabra bajo el puntero se marca y al soltar la marca/link queda antes de ella
    const bajo = ev => { const e = document.elementFromPoint(ev.clientX, ev.clientY); return e && e.closest && e.closest('.ldt .p, .ldt .fin'); };
    const chip = (txt, color, datos, quitar, titulo, alClic) => { const c = el('span', { className: 'chip-m', title: titulo || 'Arrástralo a otra palabra', style: `background:${color};touch-action:none` }, txt);
      c.onpointerdown = ev => { if (ev.target.tagName === 'B') return; ev.preventDefault(); c.setPointerCapture(ev.pointerId); const fant = c.cloneNode(true); Object.assign(fant.style, { position: 'fixed', pointerEvents: 'none', opacity: '.85', zIndex: 99, left: ev.clientX + 8 + 'px', top: ev.clientY - 10 + 'px' }); document.body.append(fant); let ant = null; const x0 = ev.clientX, y0 = ev.clientY;
        c.onpointermove = e2 => { fant.style.left = e2.clientX + 8 + 'px'; fant.style.top = e2.clientY - 10 + 'px'; const b = bajo(e2); if (ant && ant !== b) ant.classList.remove('encima'); if (b) b.classList.add('encima'); ant = b; };
        c.onpointerup = e2 => { c.onpointermove = c.onpointerup = null; fant.remove(); if (ant) ant.classList.remove('encima'); if (alClic && Math.abs(e2.clientX - x0) + Math.abs(e2.clientY - y0) < 6) { alClic(); return; } const b = bajo(e2); if (b && b.dataset.k != null) mover(datos, Number(b.dataset.k)); }; };
      if (quitar) c.append(el('b', { title: 'Quitar', onclick: ev => { ev.stopPropagation(); quitar(); } }, '✕')); return c; };
    const soltable = (nodo, k) => { nodo.dataset.k = k; };
    function pintar() {
      const L = leer(ta.value); st.tiempos = st.previa && st.previa.estado === 'lista' ? alinear(L.pals, st.previa.palabras || []) : [];
      const frag = [];
      const antes = k => { L.marcas.forEach((m, i) => { if (m.k === k) frag.push(chip(NOMBRE[m.tipo] + (m.tipo === 'CITA' ? (m.n > 1 ? ' ' + m.n : '') + (st.durs[m.n] ? ` · ${st.durs[m.n].toFixed(1)} s` : '') : ' de la cita'), COLOR[m.tipo], { tipo: 'marca', i }, null, m.tipo === 'CITA' ? 'Clic: agrandar o achicar la cita · arrástrala a otra palabra' : m.texto.replace(/^\[|\]$/g, '') + ' · clic: agrandar o achicar esta parte', m.tipo === 'CITA' ? () => abrirCita(null, m.n) : () => abrirCita(m.tipo.toLowerCase()))); });
        st.links.forEach((x, i) => { if (Math.min(x.palabra, L.pals.length) === k) frag.push(chip(`🔗${i + 1} ` + (x.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]) + ` · ${x.dura} s`, COLOR.LINK, { tipo: 'link', i }, () => quitarLink(i), 'Clic: editar esta toma · arrástrala a otra palabra', () => { st.linkSel = i; st.editando = 'link'; pintarEditor(); dibujar(); })); }); };
      L.pals.forEach((p, k) => { antes(k); const s = el('span', { className: 'p' + (st.sel === k ? ' sel' : ''), title: st.tiempos[k] ? fmt(st.tiempos[k].s) : '' }, p.w); s.dataset.k = k;
        s.onclick = () => { st.sel = k; if (st.tiempos[k] && audio.src) { audio.currentTime = st.tiempos[k].s; audio.play().catch(() => {}); } pintar(); }; soltable(s, k); frag.push(s, ' '); });
      antes(L.pals.length); const fin = el('span', { className: 'fin' }, 'al final'); soltable(fin, L.pals.length); frag.push(fin);
      const y = pals.scrollTop; pals.replaceChildren(...frag); pals.scrollTop = y; st.spans = [...pals.querySelectorAll('.p')]; dibujar();
    }
    // la palabra que suena se resalta (como la edición por texto de Premiere)
    let ultima = -1; const seguir = () => { const t = audio.currentTime, T = st.tiempos; let k = -1; for (let i = 0; i < T.length; i++) if (T[i].s <= t + 0.03) k = i; else break;
      if (k !== ultima && st.spans) { if (st.spans[ultima]) st.spans[ultima].classList.remove('ahora'); if (st.spans[k]) { st.spans[k].classList.add('ahora'); const r = st.spans[k].offsetTop - pals.offsetTop; if (r < pals.scrollTop || r > pals.scrollTop + pals.clientHeight - 30) pals.scrollTop = r - 40; } ultima = k; }
      if (st.links.length && st.linkSel != null) telefonoEn(t, !audio.paused); dibujar(); if (!audio.paused) requestAnimationFrame(seguir); };
    audio.onplay = () => requestAnimationFrame(seguir); audio.onseeked = seguir; audio.onloadedmetadata = dibujar; audio.onpause = () => { if (st.linkSel != null) telefonoEn(audio.currentTime, false); };

    // ---- tus links: se guardan al momento; el video se baja ya, para elegir qué parte va, cuánto dura y dónde sale
    const POSICIONES = [['tarjeta', '▣ En la tarjeta del video'], ['completa', '⬛ Pantalla completa'], ['arriba-izq', '◰ Recuadro arriba izq.'], ['arriba-der', '◳ Recuadro arriba der.']];
    const CAJA = { tarjeta: [14.1, 23.2, 71.8, 71.8], completa: [0, 0, 100, 100], 'arriba-izq': [11, 19, 30, 30], 'arriba-der': [59, 19, 30, 30] }; // % de la pantalla 9:16: izq, arriba, ancho, alto
    let tGuardar = null;
    function guardarLinks() { clearTimeout(tGuardar); tGuardar = setTimeout(() => { const L = leer(ta.value);
      api('/api/insertos', { id: j.id, nombre: g.nombre, guion: ta.value, insertos: st.links.map(x => ({ id: x.id, url: x.url, palabra: x.palabra, desde: x.desde, dura: x.dura, pos: x.pos, cerca: L.pals.slice(x.palabra, x.palabra + 4).map(p => p.w).join(' ') })) })
        .then(r => { (r.insertos || []).forEach((y, i) => { if (st.links[i]) st.links[i].id = y.id; }); aviso.textContent = st.links.length ? `🔗 ${st.links.length} link(s) guardado(s): salen en su palabra, con la parte, la duración y la posición que elegiste.` : ''; }).catch(e => { aviso.textContent = '⚠ ' + e.message; }); }, 400); }
    function bajar(x) { if (x.video || x.bajando) return; x.bajando = true; x.error = null; pintarEditor();
      api('/api/inserto-bajar', { id: j.id, nombre: g.nombre, url: x.url }).then(r => { x.video = r.video; x.duracion = r.duracion; }).catch(e => { x.error = e.message; }).finally(() => { x.bajando = false; pintarEditor(); }); }
    function quitarLink(i) { st.links.splice(i, 1); if (st.linkSel === i) st.linkSel = null; else if (st.linkSel > i) st.linkSel--; guardarLinks(); pintar(); pintarEditor(); }
    agregar.onclick = () => agregarCita({ url: url.value.trim() });
    async function agregarCita({ url: u, archivo }) { if (!archivo && !/^https?:\/\/\S+$/i.test(u || '')) { aviso.textContent = '⚠ Pega un link que empiece con https://'; return; }
      agregar.disabled = true; aviso.textContent = archivo ? '⏳ Escuchando la historia (≈30 s)…' : '⏳ Bajando y escuchando el video de la cita (≈1 min)…';
      try { const r = await api('/api/cita-link', { id: j.id, nombre: g.nombre, ...(archivo ? { archivo } : { url: u }), guion: ta.value }); if (!archivo) url.value = '';
        if (r.habla) { ta.value = r.marcado; g.script = r.visto; ta.dispatchEvent(new Event('input')); aviso.textContent = `✔ Cita${r.cual > 1 ? ' ' + r.cual : ''} lista: la ubiqué donde mejor calza. Muévela o agrándala si quieres.`; st.cita = null; await cargarDuraciones(); abrirCita(null, r.cual || 1); }
        else { st.links = r.insertos.map(x => ({ id: x.id, url: x.url, palabra: x.palabra, desde: x.desde, dura: x.dura, pos: x.pos })); st.linkSel = st.links.length - 1; st.editando = 'link'; st.links.forEach(bajar); aviso.textContent = '✔ ' + r.aviso; pintar(); pintarEditor(); }
      } catch (e) { aviso.textContent = '⚠ ' + e.message; } finally { agregar.disabled = false; } };

    // ---- la cita: su tramo (agrandar o achicar = más o menos de lo que dice), escucharla, quitarla
    async function cargarCita(parte, cual) { cual = cual || st.abriendo || (st.cita && st.cita.cual) || 1; try { const r = await api('/api/cita-info?nombre=' + encodeURIComponent(g.nombre) + '&cual=' + cual + (parte ? '&parte=' + parte : '')); st.cita = r.cita; if (r.cita && r.cita.t1 && !r.cita.partes) st.durs[cual] = r.cita.t1 - r.cita.t0; } catch { st.cita = null; } pintar(); }
    async function cargarDuraciones() { st.durs = {}; const ns = [...new Set(leer(ta.value).marcas.filter(m => m.tipo === 'CITA').map(m => m.n))]; for (const n of ns.filter(n => n > 1)) await cargarCita(null, n); if (ns.includes(1) || /\[(GANCHO|CONTEXTO|REMATE)\]/i.test(ta.value)) await cargarCita(null, 1); dibujar(); }
    async function abrirCita(parte, cual) { st.editando = 'cita'; st.linkSel = null; cual = cual || 1; st.abriendo = cual; if (!st.cita || st.cita.cual !== cual || (typeof parte === 'string' && st.cita.partes && st.cita.parte !== parte)) { st.cita = null; pintarEditor(); await cargarCita(typeof parte === 'string' ? parte : null, cual); } pintarEditor(); dibujar(); }
    let tCita = null, citaVid = null, finCita = null;
    const guardarTramo = () => { clearTimeout(tCita); tCita = setTimeout(() => api('/api/cita-tramo', { id: j.id, nombre: g.nombre, t0: st.cita.t0, t1: st.cita.t1, parte: st.cita.parte || undefined, cual: st.cita.cual }).then(r => { st.cita.texto = r.texto; if (!st.cita.partes) st.durs[st.cita.cual] = st.cita.t1 - st.cita.t0; aviso.textContent = `✔ Cita de ${(st.cita.t1 - st.cita.t0).toFixed(1)} s guardada.`; }).catch(e => { aviso.textContent = '⚠ ' + e.message; }), 400); };
    function pintarCita() {
      const c = st.cita; if (!c) { editor.replaceChildren(el('div', { className: 'ed-link', style: 'border-color:#e5173f' }, 'Cargando la cita…')); cargarCita().then(() => st.editando === 'cita' && st.cita && pintarCita()); return; }
      if (!c.palabras) { editor.replaceChildren(el('div', { className: 'ed-link', style: 'border-color:#e5173f' }, 'No encuentro la grabación de esta cita para cambiar su largo.', el('button', { className: 'b', textContent: 'Cerrar', onclick: () => { st.editando = null; pintarEditor(); } }))); return; }
      const P = c.palabras, dentro = p => (p.s + p.e) / 2 >= c.t0 && (p.s + p.e) / 2 <= c.t1, iIni = P.findIndex(dentro), iFin = P.length - 1 - [...P].reverse().findIndex(dentro);
      const fijar = (a, b) => { if (b - a < 1) return; c.t0 = +Math.max(0, a).toFixed(2); c.t1 = +b.toFixed(2); guardarTramo(); pintarCita(); pintar(); };
      const paso = (cual, d) => { if (cual === 'ini') { const k = Math.max(0, Math.min(iFin, iIni + d)); fijar(P[k].s, c.t1); } else { const k = Math.min(P.length - 1, Math.max(iIni, iFin + d)); fijar(c.t0, P[k].e); } };
      const palabrasFuente = el('div', { className: 'pals', style: 'max-height:170px' }, ...P.flatMap((p, k) => { const s = el('span', { className: 'p', title: fmt(p.s), style: dentro(p) ? 'background:rgba(229,23,63,.18);font-weight:600' : 'color:var(--suave)' }, p.w);
        s.onclick = () => { if (p.e <= c.t0) fijar(p.s, c.t1); else if (p.s >= c.t1) fijar(c.t0, p.e); else if (Math.abs(p.s - c.t0) < Math.abs(c.t1 - p.e)) fijar(p.s, c.t1); else fijar(c.t0, p.e); }; return [s, ' ']; }));
      citaVid = c.video ? el('video', { className: 'fuente', src: c.video, controls: true, preload: 'auto', playsInline: true }) : el('div', { className: 'fuente', style: 'width:146px;height:260px;display:flex;align-items:center;justify-content:center;text-align:center;background:#222;color:#ddd;border-radius:8px;font-size:12px;padding:8px' }, 'Sin video para ver aquí (se usa igual al armar)');
      if (c.video) { citaVid.onloadedmetadata = () => { citaVid.currentTime = c.t0; }; citaVid.ontimeupdate = () => { if (finCita != null && citaVid.currentTime >= finCita) { citaVid.pause(); finCita = null; } }; }
      const escuchar = el('button', { className: 'b p', textContent: '▶ Escuchar la cita', onclick: () => { if (!c.video) return; audio.pause(); citaVid.currentTime = c.t0; finCita = c.t1; citaVid.play().catch(() => {}); } });
      const soloImg = c.deLink ? el('button', { className: 'b', textContent: '🔇 Usar solo sus imágenes', title: 'Quita la cita con su audio y pone el video como toma sin sonido sobre la voz', onclick: async () => { try { const v = await api('/api/cita-quitar', { id: j.id, nombre: g.nombre, cual: c.cual }); g.script = v.visto; ta.value = renumerar(ta.value, c.cual); st.cita = null; await cargarDuraciones(); st.links.push({ url: c.link, palabra: st.sel || 0, desde: c.t0, dura: 3, pos: 'tarjeta' }); guardarLinks(); bajar(st.links[st.links.length - 1]); st.linkSel = st.links.length - 1; st.editando = 'link'; ta.dispatchEvent(new Event('input')); pintarEditor(); } catch (e) { aviso.textContent = '⚠ ' + e.message; } } }) : '';
      const quitar = c.deLink ? el('button', { className: 'b', textContent: '✕ Quitar la cita', onclick: async () => { try { const v = await api('/api/cita-quitar', { id: j.id, nombre: g.nombre, cual: c.cual }); g.script = v.visto; ta.value = renumerar(ta.value, c.cual); st.cita = null; st.editando = null; await cargarDuraciones(); ta.dispatchEvent(new Event('input')); pintarEditor(); } catch (e) { aviso.textContent = '⚠ ' + e.message; } } }) : '';
      editor.replaceChildren(el('div', { className: 'ed-link', style: 'border-color:#e5173f' }, citaVid,
        el('div', { className: 'ctl' },
          c.lista ? el('div', { className: 'fila' }, 'Parte:', ...c.lista.map(p => el('button', { className: 'b' + (p === c.parte ? ' p' : ''), textContent: { gancho: 'Gancho (abre)', contexto: 'Contexto (a la mitad)', remate: 'Remate (cierra)' }[p], onclick: () => abrirCita(p) }))) : '',
          el('div', { className: 'fila' }, el('strong', { style: 'color:#e5173f' }, '🎤 Cita' + (c.cual > 1 ? ' ' + c.cual : '')), el('span', {}, c.persona || ''), c.link ? el('a', { href: c.link, target: '_blank', rel: 'noopener', style: 'font-size:12px;word-break:break-all' }, c.link.slice(0, 60)) : ''),
          el('div', { className: 'fila' }, 'Dura:', el('strong', {}, (c.t1 - c.t0).toFixed(1) + ' s'), el('span', { className: 'ayuda' }, `(del ${fmt(c.t0)} al ${fmt(c.t1)} del video) · la locución se pausa mientras suena`)),
          el('div', { className: 'fila' }, 'Empieza:', el('button', { className: 'b', textContent: '◀ antes', onclick: () => paso('ini', -1) }), el('button', { className: 'b', textContent: 'después ▶', onclick: () => paso('ini', 1) }), ' Termina:', el('button', { className: 'b', textContent: '◀ antes', onclick: () => paso('fin', -1) }), el('button', { className: 'b', textContent: 'después ▶', onclick: () => paso('fin', 1) })),
          el('div', { className: 'ayuda' }, 'Lo que dice (en rojo, lo que entra). Clic en una palabra de afuera: la cita se agranda hasta ahí. Clic adentro: se achica hasta ahí.'), palabrasFuente,
          el('div', { className: 'fila' }, escuchar, soloImg, quitar, el('button', { className: 'b', textContent: 'Cerrar', onclick: () => { st.editando = null; if (citaVid && citaVid.pause) citaVid.pause(); pintarEditor(); dibujar(); } })))));
      const r = palabrasFuente.querySelector('[style*="font-weight"]'); if (r) palabrasFuente.scrollTop = Math.max(0, r.offsetTop - palabrasFuente.offsetTop - 30);
    }

    // teléfono de muestra: dónde sale el link; al reproducir la voz, muestra el link activo en su segundo
    const telVid = el('video', { muted: true, playsInline: true, preload: 'auto' }), telRot = el('div', { className: 'rotulo' });
    const telefono = el('div', { className: 'telefono', title: 'Así se ubica en el video (al reproducir la voz se ve en su momento)' }, el('div', { className: 'tit' }), el('div', { className: 'tarj' }), telVid, telRot);
    telVid.muted = true; let telActivo = -1;
    const ubicar = pos => { const c = CAJA[pos] || CAJA.tarjeta; Object.assign(telVid.style, { left: c[0] + '%', top: c[1] + '%', width: c[2] + '%', height: c[3] + '%' }); telVid.className = pos === 'completa' ? 'completa' : ''; };
    function telefonoEn(t, sonando) {
      let k = -1; st.links.forEach((x, i) => { const a = tDePalabra(x.palabra); if (a != null && x.video && t >= a && t < a + x.dura) k = i; });
      if (sonando && k < 0) { telVid.style.display = 'none'; telVid.pause(); telActivo = -1; telRot.textContent = ''; return; }
      const i = k >= 0 ? k : st.linkSel, x = st.links[i]; if (!x || !x.video) { telVid.style.display = 'none'; telRot.textContent = x ? 'bajando…' : ''; return; }
      if (!telVid.src.endsWith(x.video)) telVid.src = x.video;
      ubicar(x.pos); telVid.style.display = ''; telRot.textContent = '🔗' + (i + 1);
      const a = tDePalabra(x.palabra) || 0, quiere = x.desde + (k >= 0 ? t - a : 0);
      if (k >= 0 && sonando) { if (telActivo !== k || Math.abs(telVid.currentTime - quiere) > 0.3) telVid.currentTime = quiere; if (telVid.paused) telVid.play().catch(() => {}); }
      else { telVid.pause(); if (Math.abs(telVid.currentTime - quiere) > 0.05) telVid.currentTime = quiere; }
      telActivo = k;
    }

    // editor del link elegido: parte del video (desde), duración, palabra donde entra y posición
    let fuente = null, finTramo = null;
    function pintarEditor(soloNumeros) {
      if (st.editando === 'cita') { if (!soloNumeros) pintarCita(); return; }
      const i = st.linkSel, x = st.links[i]; if (!x) { editor.replaceChildren(); return; }
      if (soloNumeros && editor.firstChild) { const d = editor.querySelector('.v-dura'), r = editor.querySelector('input[type=range]'); if (d) d.textContent = x.dura + ' s'; if (r) r.value = x.dura; telefonoEn(audio.currentTime, !audio.paused); return; }
      const L = leer(ta.value), pal = L.pals[Math.min(x.palabra, L.pals.length - 1)], t = tDePalabra(x.palabra);
      if (!x.video && !x.bajando && !x.error) bajar(x);
      fuente = x.video ? el('video', { className: 'fuente', src: x.video, controls: true, preload: 'auto', playsInline: true }) : el('div', { className: 'fuente', style: 'width:146px;height:260px;display:flex;align-items:center;justify-content:center;text-align:center;background:#222;color:#ddd;border-radius:8px;font-size:12px;padding:8px' }, x.error ? '⚠ ' + x.error : 'Bajando el video del link…');
      if (x.video) { fuente.onloadedmetadata = () => { if (fuente.currentTime < 0.01) fuente.currentTime = x.desde; }; fuente.ontimeupdate = () => { if (finTramo != null && fuente.currentTime >= finTramo) { fuente.pause(); finTramo = null; } }; }
      const desdeIn = el('input', { type: 'number', min: 0, step: 0.1, value: x.desde, title: 'Segundo del video del link donde empieza la parte que va' });
      desdeIn.onchange = () => { x.desde = Math.max(0, Math.round((Number(desdeIn.value) || 0) * 10) / 10); if (x.duracion) x.desde = Math.min(x.desde, Math.max(0, x.duracion - 0.5)); desdeIn.value = x.desde; if (fuente.currentTime != null) fuente.currentTime = x.desde; guardarLinks(); telefonoEn(audio.currentTime, false); };
      const marcar = el('button', { className: 'b', textContent: '⏺ Empieza aquí', title: 'La parte que va empieza donde está el video ahora (páusalo en el momento justo)', onclick: () => { if (!x.video) return; desdeIn.value = Math.round(fuente.currentTime * 10) / 10; desdeIn.onchange(); } });
      const verTramo = el('button', { className: 'b', textContent: '▶ Ver la parte', onclick: () => { if (!x.video) return; fuente.currentTime = x.desde; finTramo = x.desde + x.dura; fuente.play().catch(() => {}); } });
      const rango = el('input', { type: 'range', min: 0.5, max: 3, step: 0.1, value: x.dura }), vd = el('strong', { className: 'v-dura' }, x.dura + ' s');
      rango.oninput = () => { x.dura = Number(rango.value); vd.textContent = x.dura + ' s'; dibujar(); }; rango.onchange = () => guardarLinks();
      const correr = d => { x.palabra = Math.max(0, Math.min(L.pals.length - 1, x.palabra + d)); guardarLinks(); pintar(); pintarEditor(); };
      const probar = el('button', { className: 'b p', textContent: '▶ Probar con la voz', title: 'Suena la voz un poco antes y el teléfono muestra cómo entra', onclick: () => { if (t == null || !audio.src) return; audio.currentTime = Math.max(0, t - 2); audio.play().catch(() => {}); } });
      editor.replaceChildren(el('div', { className: 'ed-link' },
        fuente,
        el('div', { className: 'ctl' },
          el('div', { className: 'fila' }, el('strong', {}, `🔗${i + 1} `), el('a', { href: x.url, target: '_blank', rel: 'noopener', style: 'font-size:12px;word-break:break-all' }, x.url.slice(0, 70))),
          el('div', { className: 'fila' }, 'Parte del video: desde', desdeIn, 's', marcar, verTramo, x.duracion ? el('span', { className: 'ayuda' }, `(dura ${x.duracion.toFixed(1)} s)`) : ''),
          el('div', { className: 'fila' }, 'Cuánto dura:', rango, vd, el('span', { className: 'ayuda' }, 'máx. 3 s (clip ajeno)')),
          el('div', { className: 'fila' }, 'Entra en:', el('button', { className: 'b', textContent: '◀', title: 'Una palabra antes', onclick: () => correr(-1) }), el('strong', {}, '«' + (pal ? pal.w : '—') + '»'), el('button', { className: 'b', textContent: '▶', title: 'Una palabra después', onclick: () => correr(1) }), el('span', { className: 'ayuda' }, t != null ? fmt(t) + (t % 1 ? '.' + Math.floor((t % 1) * 10) : '') : ''), el('span', { className: 'ayuda' }, '(o arrastra el 🔗 a otra palabra)')),
          el('div', { className: 'fila pos' }, 'Posición:', ...POSICIONES.map(([v, txt]) => el('button', { className: 'b' + (x.pos === v ? ' p' : ''), textContent: txt, onclick: () => { x.pos = v; guardarLinks(); pintarEditor(); } }))),
          el('div', { className: 'fila' }, probar, el('button', { className: 'b', textContent: '✕ Quitar link', onclick: () => quitarLink(i) }), el('button', { className: 'b', textContent: 'Cerrar', onclick: () => { st.linkSel = null; pintarEditor(); dibujar(); } }))),
        telefono));
      telefonoEn(audio.currentTime, !audio.paused);
    }

    let tTexto = null; ta.addEventListener('input', () => { clearTimeout(tTexto); tTexto = setTimeout(() => { revisarCambios(); pintar(); }, 250); });
    window.addEventListener('resize', dibujar);
    // Historias de Instagram que el vigía ya guardó de las personas del guion: un clic y entran como cita (o como toma si no hablan)
    api('/api/historias-guardadas?nombre=' + encodeURIComponent(g.nombre)).then(r => { if (!r.historias.length) return;
      histDiv.replaceChildren(el('div', { className: 'ayuda', style: 'margin:6px 0 3px' }, (r.menciona ? '📸 La noticia habla de una historia. ' : '📸 ') + 'Historias guardadas de las personas del guion (clic para usarla como cita):'),
        el('div', { style: 'display:flex;gap:6px;overflow-x:auto;padding-bottom:4px' }, ...r.historias.map(h => { const v = el('video', { src: h.video + '#t=0.5', preload: 'metadata', muted: true, playsInline: true, style: 'height:110px;border-radius:6px;background:#111' });
          v.onmouseenter = () => v.play().catch(() => {}); v.onmouseleave = () => v.pause();
          return el('div', { title: 'Usar esta historia como cita', style: 'cursor:pointer;text-align:center;font-size:11px;flex:none', onclick: () => agregarCita({ archivo: h.f }) }, v, el('div', {}, '@' + h.usuario), el('div', { style: 'color:var(--suave)' }, new Date(h.hora).toLocaleString('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))); }))); }).catch(() => {});
    pintar(); mirar(); st.links.forEach(bajar); if (/\[(CITA|GANCHO|CONTEXTO|REMATE)\b/i.test(ta.value)) cargarDuraciones();
    return raiz;
  };
  window.lineaDeTiempo.interno = { leer, moverMarca, alinear, narracion };
})();
