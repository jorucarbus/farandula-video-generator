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
    while ((m = RE_MARCA.exec(texto))) marcas.push({ tipo: m[1].toUpperCase(), texto: m[0], ini: m.index, fin: m.index + m[0].length });
    const pals = [], re = /\S+/g; let w;
    while ((w = re.exec(texto))) { const ini = w.index, fin = ini + w[0].length; if (marcas.some(x => ini < x.fin && fin > x.ini) || !norm(w[0])) continue; pals.push({ w: w[0], ini, fin }); }
    for (const x of marcas) x.k = pals.filter(p => p.ini < x.ini).length;
    return { marcas, pals };
  }
  const narracion = texto => texto.replace(RE_MARCA, ' ').replace(/\s+/g, ' ').trim();
  // Mueve la marca n° i para que quede antes de la palabra k (k = número de palabras: al final si k ≥ total)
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
    ` }));
  }

  // opts: { j (trabajo), g (guion de /api/guion-pendiente), ta (textarea), voz (select de la voz), api, el }
  window.lineaDeTiempo = function ({ j, g, ta, voz, api, el }) {
    ponerEstilo();
    const st = { previa: null, tiempos: [], picos: null, sel: null, links: (g.insertos || []).map(x => ({ url: x.url, palabra: x.palabra, desde: x.desde || 0 })), arrastre: null, timer: null, ultimaVersion: null };
    const audio = el('audio', { controls: true, preload: 'auto' }), estado = el('span', { className: 'chip gris' }, 'Voz gratis: preparando…');
    const rehacer = el('button', { className: 'b', style: 'display:none', textContent: '🔁 Escuchar con mis cambios', title: 'La voz gratis lee el texto que tienes ahora (sin aprobarlo todavía)' });
    const eleven = el('button', { className: 'b' }), aviso = el('div', { className: 'ayuda' });
    const lienzo = el('canvas', { width: 900, height: 72, title: 'Clic: escuchar desde ahí · arrastra las banderitas para mover la cita o un link' }), pals = el('div', { className: 'pals' });
    const url = el('input', { type: 'text', placeholder: 'Pega un link (TikTok, Instagram, YouTube…) para mostrar ese video en una palabra' }), desde = el('input', { type: 'number', min: 0, step: 1, value: 0, title: 'Desde qué segundo del video' });
    const agregar = el('button', { className: 'b', textContent: '＋ Link aquí', title: 'Se pone en la palabra marcada (clic en una palabra) o al comienzo; luego lo puedes arrastrar' });
    const raiz = el('div', { className: 'ldt' },
      el('div', { className: 'barra' }, el('strong', {}, '🎧 Escúchalo antes de seguir'), estado, rehacer, eleven),
      el('div', { className: 'barra' }, audio), lienzo, pals,
      el('div', { className: 'barra', style: 'margin-top:6px' }, url, el('span', { style: 'font-size:12px;color:var(--suave)' }, 'desde s'), desde, agregar),
      el('div', { className: 'ayuda' }, 'Arrastra las marcas de la cita o tus links (🔗) sobre otra palabra: quedan justo antes de ella. Clic en una palabra: escuchas desde ahí. Nada de esto es obligatorio.'), aviso);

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
    const tDePalabra = k => { const t = st.tiempos; if (!t.length) return null; return k >= t.length ? t[t.length - 1].e : t[k].s; };
    const banderas = () => { if (!st.tiempos.length) return []; const L = leer(ta.value), out = L.marcas.map((m, i) => ({ tipo: m.tipo, i, k: m.k, t: tDePalabra(m.k), color: COLOR[m.tipo], txt: NOMBRE[m.tipo] }));
      st.links.forEach((x, i) => out.push({ tipo: 'LINK', i, k: x.palabra, t: tDePalabra(x.palabra), color: COLOR.LINK, txt: '🔗' })); return out; };
    function dibujar() {
      const c = lienzo, W = c.width = Math.max(300, Math.round(c.clientWidth * devicePixelRatio)), H = c.height = Math.round(72 * devicePixelRatio), x = c.getContext('2d'), css = getComputedStyle(document.body);
      x.clearRect(0, 0, W, H); const D = dur();
      if (st.picos) { x.fillStyle = css.getPropertyValue('--suave') || '#888'; const n = st.picos.length; for (let i = 0; i < n; i++) { const h = Math.max(1, st.picos[i] * (H - 22)); x.fillRect(i / n * W, (H + 10 - h) / 2, Math.max(1, W / n - 1), h); } }
      else { x.fillStyle = css.getPropertyValue('--suave'); x.font = `${12 * devicePixelRatio}px sans-serif`; x.fillText(st.previa && st.previa.estado === 'lista' ? 'cargando la onda…' : 'la onda aparece cuando la voz esté lista', 10, H / 2); }
      for (const b of banderas()) { if (b.t == null) continue; const px = (st.arrastre && st.arrastre.b.tipo === b.tipo && st.arrastre.b.i === b.i ? st.arrastre.x : b.t / D * W);
        x.fillStyle = b.color; x.fillRect(px - 1.5 * devicePixelRatio, 0, 3 * devicePixelRatio, H); x.font = `bold ${11 * devicePixelRatio}px sans-serif`; const tw = x.measureText(b.txt).width + 10 * devicePixelRatio;
        const lx = px + tw > W ? px - tw : px; x.fillRect(lx, 0, tw, 16 * devicePixelRatio); x.fillStyle = '#fff'; x.fillText(b.txt, lx + 5 * devicePixelRatio, 12 * devicePixelRatio); }
      const ph = audio.currentTime / D * W; x.fillStyle = css.getPropertyValue('--amarillo') || '#c98a00'; x.fillRect(ph - devicePixelRatio, 0, 2 * devicePixelRatio, H);
    }
    // arrastrar banderitas en la onda (pegan a la palabra más cercana); clic suelto = escuchar desde ahí
    const pxDe = ev => { const r = lienzo.getBoundingClientRect(); return (ev.clientX - r.left) * devicePixelRatio; };
    // al soltar en la onda: el fin de oración más cercano (±1,2 s), si no una pausa de la voz (±0,7 s), si no la palabra más cercana: así no se corta a media frase
    const palabraEn = t => { const T = st.tiempos, P = leer(ta.value).pals; if (!T.length) return 0; let mejor = 0, d = Infinity, pausa = -1, dp = Infinity, frase = -1, df = Infinity;
      for (let k = 0; k <= T.length; k++) { const tk = k === T.length ? T[T.length - 1].e : T[k].s, dd = Math.abs(tk - t), hueco = k === 0 || k === T.length ? 1 : T[k].s - T[k - 1].e, fin = k === 0 || k === T.length || /[.?!:;…»"]$/.test((P[k - 1] || {}).w || '');
        if (dd < d) { d = dd; mejor = k; } if (hueco >= 0.12 && dd <= 0.7 && dd < dp) { dp = dd; pausa = k; } if (fin && dd <= 1.2 && dd < df) { df = dd; frase = k; } }
      return frase >= 0 ? frase : pausa >= 0 ? pausa : mejor; };
    lienzo.onpointerdown = ev => { const px = pxDe(ev), W = lienzo.width, D = dur(); const b = banderas().find(b => b.t != null && Math.abs(b.t / D * W - px) < 10 * devicePixelRatio);
      if (b) { st.arrastre = { b, x: px }; lienzo.setPointerCapture(ev.pointerId); } else if (st.previa && st.previa.estado === 'lista') { audio.currentTime = px / W * D; dibujar(); } };
    lienzo.onpointermove = ev => { if (!st.arrastre) return; st.arrastre.x = pxDe(ev); dibujar(); };
    lienzo.onpointerup = ev => { if (!st.arrastre) return; const { b, x } = st.arrastre; st.arrastre = null; const k = palabraEn(x / lienzo.width * dur()); mover(b.tipo === 'LINK' ? { tipo: 'link', i: b.i } : { tipo: 'marca', i: b.i }, k); };

    // ---- palabras (con las marcas y los links entre ellas)
    function mover(que, k) {
      if (que.tipo === 'marca') { const nuevo = moverMarca(ta.value, que.i, k); if (nuevo !== ta.value) { ta.value = nuevo; ta.dispatchEvent(new Event('input')); } }
      else if (st.links[que.i]) { st.links[que.i].palabra = k; guardarLinks(); }
      pintar();
    }
    // arrastre propio con el puntero (mouse, trackpad o dedo): la palabra bajo el puntero se marca y al soltar la marca/link queda antes de ella
    const bajo = ev => { const e = document.elementFromPoint(ev.clientX, ev.clientY); return e && e.closest && e.closest('.ldt .p, .ldt .fin'); };
    const chip = (txt, color, datos, quitar, titulo) => { const c = el('span', { className: 'chip-m', title: titulo || 'Arrástralo a otra palabra', style: `background:${color};touch-action:none` }, txt);
      c.onpointerdown = ev => { if (ev.target.tagName === 'B') return; ev.preventDefault(); c.setPointerCapture(ev.pointerId); const fant = c.cloneNode(true); Object.assign(fant.style, { position: 'fixed', pointerEvents: 'none', opacity: '.85', zIndex: 99, left: ev.clientX + 8 + 'px', top: ev.clientY - 10 + 'px' }); document.body.append(fant); let ant = null;
        c.onpointermove = e2 => { fant.style.left = e2.clientX + 8 + 'px'; fant.style.top = e2.clientY - 10 + 'px'; const b = bajo(e2); if (ant && ant !== b) ant.classList.remove('encima'); if (b) b.classList.add('encima'); ant = b; };
        c.onpointerup = e2 => { c.onpointermove = c.onpointerup = null; fant.remove(); if (ant) ant.classList.remove('encima'); const b = bajo(e2); if (b && b.dataset.k != null) mover(datos, Number(b.dataset.k)); }; };
      if (quitar) c.append(el('b', { title: 'Quitar', onclick: ev => { ev.stopPropagation(); quitar(); } }, '✕')); return c; };
    const soltable = (nodo, k) => { nodo.dataset.k = k; };
    function pintar() {
      const L = leer(ta.value); st.tiempos = st.previa && st.previa.estado === 'lista' ? alinear(L.pals, st.previa.palabras || []) : [];
      const frag = [];
      const antes = k => { L.marcas.forEach((m, i) => { if (m.k === k) frag.push(chip(NOMBRE[m.tipo] + (m.tipo === 'CITA' ? '' : ' de la cita'), COLOR[m.tipo], { tipo: 'marca', i }, null, m.texto.replace(/^\[|\]$/g, ''))); });
        st.links.forEach((x, i) => { if (Math.min(x.palabra, L.pals.length) === k) frag.push(chip('🔗 ' + (x.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]) + (x.desde ? ` · ${x.desde}s` : ''), COLOR.LINK, { tipo: 'link', i }, () => { st.links.splice(i, 1); guardarLinks(); pintar(); }, x.url)); }); };
      L.pals.forEach((p, k) => { antes(k); const s = el('span', { className: 'p' + (st.sel === k ? ' sel' : ''), title: st.tiempos[k] ? fmt(st.tiempos[k].s) : '' }, p.w); s.dataset.k = k;
        s.onclick = () => { st.sel = k; if (st.tiempos[k] && audio.src) { audio.currentTime = st.tiempos[k].s; audio.play().catch(() => {}); } pintar(); }; soltable(s, k); frag.push(s, ' '); });
      antes(L.pals.length); const fin = el('span', { className: 'fin' }, 'al final'); soltable(fin, L.pals.length); frag.push(fin);
      const y = pals.scrollTop; pals.replaceChildren(...frag); pals.scrollTop = y; st.spans = [...pals.querySelectorAll('.p')]; dibujar();
    }
    // la palabra que suena se resalta (como la edición por texto de Premiere)
    let ultima = -1; const seguir = () => { const t = audio.currentTime, T = st.tiempos; let k = -1; for (let i = 0; i < T.length; i++) if (T[i].s <= t + 0.03) k = i; else break;
      if (k !== ultima && st.spans) { if (st.spans[ultima]) st.spans[ultima].classList.remove('ahora'); if (st.spans[k]) { st.spans[k].classList.add('ahora'); const r = st.spans[k].offsetTop - pals.offsetTop; if (r < pals.scrollTop || r > pals.scrollTop + pals.clientHeight - 30) pals.scrollTop = r - 40; } ultima = k; }
      dibujar(); if (!audio.paused) requestAnimationFrame(seguir); };
    audio.onplay = () => requestAnimationFrame(seguir); audio.onseeked = seguir; audio.onloadedmetadata = dibujar;

    // ---- tus links (se guardan al momento)
    let tGuardar = null;
    function guardarLinks() { clearTimeout(tGuardar); tGuardar = setTimeout(() => { const L = leer(ta.value);
      api('/api/insertos', { id: j.id, nombre: g.nombre, guion: ta.value, insertos: st.links.map(x => ({ ...x, cerca: L.pals.slice(x.palabra, x.palabra + 4).map(p => p.w).join(' ') })) }).then(() => { aviso.textContent = st.links.length ? `🔗 ${st.links.length} link(s) guardado(s): se bajan al hacer el video y salen en esa palabra (máx. 3 s cada uno).` : ''; }).catch(e => { aviso.textContent = '⚠ ' + e.message; }); }, 400); }
    agregar.onclick = () => { const u = url.value.trim(); if (!/^https?:\/\/\S+$/i.test(u)) { aviso.textContent = '⚠ Pega un link que empiece con https://'; return; }
      st.links.push({ url: u, palabra: st.sel == null ? 0 : st.sel, desde: Math.max(0, Number(desde.value) || 0) }); url.value = ''; desde.value = 0; guardarLinks(); pintar(); };

    let tTexto = null; ta.addEventListener('input', () => { clearTimeout(tTexto); tTexto = setTimeout(() => { revisarCambios(); pintar(); }, 250); });
    window.addEventListener('resize', dibujar);
    pintar(); mirar();
    return raiz;
  };
  window.lineaDeTiempo.interno = { leer, moverMarca, alinear, narracion };
})();
