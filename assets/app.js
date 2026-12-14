/* CAFJ – application (JS natif, sans dépendance) */
'use strict';

/* ======================= Réglages métier (seuils du club) ======================= */
const SEUILS = {
  hauteur: { mini: 0.75, intermediaire: 3.0, maxi: 3.15 },          // mètres
  debit: { fort: 150, tresFort: 220 },                             // m³/s
  vent: { modere: 20, fort: 50, violent: 80 },                     // km/h
  temp: { fraiche: 10, froide: 5, gel: 0 },                        // °C
  visibilite: { epais: 50, dense: 100 },                           // mètres
};
const SEANCES = [
  { nom: 'Entraînement du samedi après-midi', jour: 6, heure: 15 }, // 0 = dimanche … 6 = samedi
  { nom: 'Entraînement du dimanche matin', jour: 0, heure: 10 },
];
const REFRESH_MS = 5 * 60 * 1000;
const TZ = 'Europe/Paris';

const NOMS_PHENOMENES = {
  1: 'vent', 2: 'pluie', 3: 'orages', 4: 'crues', 5: 'neige / verglas',
  6: 'canicule', 7: 'grand froid', 8: 'avalanches', 9: 'vagues submersion',
};
const NIVEAUX = {
  1: { feu: 'vert', txt: 'Pas de vigilance particulière' },
  2: { feu: 'jaune', txt: 'Soyez attentif' },
  3: { feu: 'orange', txt: 'Soyez très vigilant' },
  4: { feu: 'rouge', txt: 'Vigilance absolue' },
};
const COULEURS = { vert: '#1fe07a', jaune: '#ffd23f', orange: '#ff8a1f', rouge: '#ff3b4e' };

/* ============================== Utilitaires ============================== */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 1) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const kmh = (ms) => ms * 3.6;
const heure = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const jourHeure = (d) => new Date(d).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: TZ });
const iconUrl = (i) => `https://openweathermap.org/img/wn/${encodeURIComponent(i)}@2x.png`;

async function getJSON(res) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`api/data.php?r=${res}`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

/* ================================= État ================================= */
const state = { hauteur: undefined, debit: undefined, vigilance: undefined, meteo: undefined, maj: null };
// undefined = en chargement, null = indisponible, objet = données

async function charger() {
  const btn = $('#refresh');
  btn.classList.add('spin');
  const jobs = ['hauteur', 'debit', 'vigilance', 'meteo'].map(async (k) => {
    try { state[k] = await getJSON(k); } catch { state[k] = state[k] || null; }
    renderAll();
  });
  await Promise.all(jobs);
  state.maj = new Date();
  btn.classList.remove('spin');
  renderAll();
}

/* ========================= Évaluation des feux ========================= */
// Chaque évaluation renvoie { feu: 'vert|jaune|orange|rouge', msg } ou null si indisponible.
function evalHauteur(h) {
  const s = SEUILS.hauteur;
  if (h <= s.mini) return { feu: 'rouge', msg: 'Le ponton est couché sur la vase et ne permet plus un appontement dans de bonnes conditions.' };
  if (h <= s.intermediaire) return { feu: 'vert', msg: 'Le ponton est accessible dans de bonnes conditions.' };
  if (h <= s.maxi) return { feu: 'orange', msg: 'Il faut mettre les pieds dans l’eau pour accéder au ponton.' };
  return { feu: 'rouge', msg: 'Le ponton est inaccessible.' };
}
function evalDebit(q) {
  const s = SEUILS.debit;
  if (q <= s.fort) return { feu: 'vert', msg: 'Le débit permet de pratiquer l’aviron dans de bonnes conditions.' };
  if (q <= s.tresFort) return { feu: 'orange', msg: 'Un équipage aguerri est requis.' };
  return { feu: 'rouge', msg: 'Il n’est pas raisonnable de sortir. Pour votre sécurité, le CAFJ interdit toutes les sorties.' };
}
function evalVigilance(v) {
  const n = NIVEAUX[v.max] || NIVEAUX[4];
  return { feu: n.feu, msg: n.txt };
}
function evalVent(v) {
  const s = SEUILS.vent;
  if (v < s.modere) return { feu: 'vert', msg: 'Peu de vent.' };
  if (v < s.fort) return { feu: 'jaune', msg: 'Vent modéré, bateaux courts autorisés avec un équipage aguerri.' };
  if (v < s.violent) return { feu: 'orange', msg: 'Vent fort, seules les sorties en yolette sont autorisées.' };
  return { feu: 'rouge', msg: 'Vent violent.' };
}
function evalTemp(t) {
  const s = SEUILS.temp;
  if (t > s.fraiche) return { feu: 'vert', msg: 'Température clémente.' };
  if (t > s.froide) return { feu: 'jaune', msg: 'Température fraîche, bateaux courts autorisés avec un équipage aguerri.' };
  if (t >= s.gel) return { feu: 'orange', msg: 'Température froide, seules les sorties en yolette sont autorisées.' };
  return { feu: 'rouge', msg: 'Température négative, seul un équipage aguerri et sur yolette est autorisé à sortir.' };
}

function evalVisibilite(v) {
  const s = SEUILS.visibilite;
  if (v < s.epais) return { feu: 'rouge', msg: 'Brouillard épais, sorties interdites.' };
  if (v < s.dense) return { feu: 'orange', msg: 'Brouillard dense, sorties autorisées avec prudence.' };
  return { feu: 'vert', msg: 'Bonne visibilité, sorties autorisées.' };
}
const fmtVisibilite = (m) => (m >= 1000 ? { v: fmt(m / 1000, m % 1000 ? 1 : 0), u: 'km' } : { v: fmt(m, 0), u: 'm' });

function feux() {
  const h = state.hauteur?.points, q = state.debit?.points, m = state.meteo?.current;
  const lastH = h?.length ? h[h.length - 1].v : null;
  const lastQ = q?.length ? q[q.length - 1].v : null;
  return {
    hauteur: lastH === null ? null : { val: lastH, ...evalHauteur(lastH) },
    debit: lastQ === null ? null : { val: lastQ, ...evalDebit(lastQ) },
    vigilance: state.vigilance ? { val: state.vigilance.max, ...evalVigilance(state.vigilance) } : null,
    vent: m ? { val: kmh(m.wind_speed), ...evalVent(kmh(m.wind_speed)) } : null,
    temp: m ? { val: m.temp, ...evalTemp(m.temp) } : null,
    visibilite: m && m.visibility != null ? { val: m.visibility, ...evalVisibilite(m.visibility) } : null,
  };
}

function verdict(f) {
  const all = Object.values(f);
  if (all.some((x) => x && x.feu === 'rouge')) {
    return { cls: 'rouge', tag: 'Stop', titre: 'Sorties interdites', txt: 'Des ergomètres sont à votre disposition au club.' };
  }
  if (all.every((x) => x && x.feu === 'vert')) {
    return { cls: 'vert', tag: 'Go', titre: 'Tous les feux sont au vert', txt: 'Conditions réunies pour une pratique de l’aviron en toute sécurité.' };
  }
  const manque = all.some((x) => !x);
  return {
    cls: 'jaune', tag: 'Attention', titre: 'Décision de l’encadrant',
    txt: manque ? 'Informations manquantes : les sorties se feront sur décision de l’encadrant sur place.'
      : 'Les sorties se feront sur décision de l’encadrant sur place.',
  };
}

/* ============================== Composants ============================== */
function gauge(val, min, max, zones) {
  // zones : [{ to, c }] triées ; la dernière zone va jusqu'à max
  let prev = min; const stops = [];
  zones.forEach((z) => {
    const a = ((prev - min) / (max - min)) * 100, b = (((z.to ?? max) - min) / (max - min)) * 100;
    stops.push(`${COULEURS[z.c]} ${a}% ${b}%`); prev = z.to ?? max;
  });
  const pos = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
  return `<div class="gauge" style="background:linear-gradient(90deg,${stops.join(',')})"><i style="left:${pos}%"></i></div>
    <div class="gauge-scale"><span>${min}</span><span>${max}</span></div>`;
}

function carteFeu({ nom, ico, f, valeur, unite, g }) {
  if (f === undefined) return '<div class="card skeleton"></div>';
  if (f === null) {
    return `<div class="card feu feu--na"><div class="feu__head"><span class="feu__name">${ico} ${nom}</span><span class="feu__light"></span></div>
      <div class="feu__value">Indisponible</div><p class="feu__msg">Donnée non disponible pour le moment.</p></div>`;
  }
  return `<div class="card feu feu--${f.feu}">
    <div class="feu__head"><span class="feu__name">${ico} ${nom}</span><span class="feu__light"></span></div>
    <div class="feu__value">${valeur}<small>${unite}</small></div>
    <p class="feu__msg">${esc(f.msg)}</p>${g || ''}</div>`;
}

/* --------- graphique SVG (courbe + aire + tendance + seuils) --------- */
function chart({ pts, unit, lignes, minPad, dec }) {
  const W = 360, H = 210, L = 38, R = 10, T = 12, B = 26;
  const vals = pts.map((p) => p.v);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max((hi - lo) * 0.6, minPad);
  const y0 = lo - pad, y1 = hi + pad;
  const x = (i) => L + (i / Math.max(1, pts.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);

  // régression linéaire (tendance)
  const n = pts.length, mx = (n - 1) / 2, my = vals.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  vals.forEach((v, i) => { num += (i - mx) * (v - my); den += (i - mx) ** 2; });
  const pente = den ? num / den : 0, ord = my - pente * mx;

  const ligne = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const aire = `${ligne}L${x(n - 1).toFixed(1)},${H - B}L${x(0).toFixed(1)},${H - B}Z`;
  const yTicks = [0, 1, 2, 3].map((k) => y0 + ((y1 - y0) * k) / 3);
  const grid = yTicks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="#243350" stroke-width="1"/>
    <text x="${L - 5}" y="${y(t) + 4}" text-anchor="end" fill="#8fa0c2" font-size="10">${fmt(t, dec)}</text>`).join('');
  const xl = pts.map((p, i) => (i % 6 === 0 || i === n - 1) ? `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === n - 1 ? 'end' : 'middle'}" fill="#8fa0c2" font-size="10">${heure(p.t)}</text>` : '').join('');
  const seuils = lignes.filter((l) => l.v > y0 && l.v < y1).map((l) =>
    `<line x1="${L}" x2="${W - R}" y1="${y(l.v)}" y2="${y(l.v)}" stroke="${COULEURS[l.c]}" stroke-width="1.6" stroke-dasharray="5 4"/>`).join('');
  const last = pts[n - 1];
  const id = 'g' + Math.random().toString(36).slice(2, 7);

  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution sur 6 heures">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2fd4ff" stop-opacity=".45"/><stop offset="1" stop-color="#2fd4ff" stop-opacity="0"/></linearGradient></defs>
    ${grid}${xl}${seuils}
    <path d="${aire}" fill="url(#${id})"/>
    <path d="${ligne}" fill="none" stroke="#2fd4ff" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
    <line x1="${x(0)}" y1="${y(ord)}" x2="${x(n - 1)}" y2="${y(ord + pente * (n - 1))}" stroke="#1fe07a" stroke-width="1.8" stroke-dasharray="1 0"/>
    <g class="cursor" style="display:none"><line y1="${T}" y2="${H - B}" stroke="#fff" stroke-opacity=".5"/><circle r="5" fill="#fff" stroke="#2fd4ff" stroke-width="2.5"/></g>
    <circle class="lastdot" cx="${x(n - 1)}" cy="${y(last.v)}" r="5" fill="#fff" stroke="#2fd4ff" stroke-width="2.5"/>
  </svg>`;

  const leg = lignes.map((l) => `<span style="--c:${COULEURS[l.c]}">${esc(l.nom)} : ${fmt(l.v, dec)} ${unit}</span>`).join('') + '<span class="trend" style="--c:#1fe07a">tendance</span>';
  return { svg, leg, last, x, y, pts, dec, unit, tendance: pente };
}

function brancherChart(box, c) {
  const svg = $('svg', box), cur = $('.cursor', svg), dot = $('.lastdot', svg), ro = $('.chart__readout', box);
  const montrer = (i) => {
    const p = c.pts[i];
    ro.innerHTML = `<span>${heure(p.t)}</span><b>${fmt(p.v, c.dec)} ${c.unit}</b>`;
    cur.style.display = ''; dot.style.display = 'none';
    $('line', cur).setAttribute('x1', c.x(i)); $('line', cur).setAttribute('x2', c.x(i));
    $('circle', cur).setAttribute('cx', c.x(i)); $('circle', cur).setAttribute('cy', c.y(p.v));
  };
  const fin = () => { montrer(c.pts.length - 1); cur.style.display = 'none'; dot.style.display = ''; };
  const move = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * 360;
    let best = 0, d = Infinity;
    c.pts.forEach((_, i) => { const dd = Math.abs(c.x(i) - px); if (dd < d) { d = dd; best = i; } });
    montrer(best);
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', fin);
  svg.addEventListener('pointerup', () => setTimeout(fin, 1800));
  fin();
}

/* ================================ Pages ================================ */
function renderAccueil() {
  const f = feux();
  const chargement = [state.hauteur, state.debit, state.vigilance, state.meteo].some((v) => v === undefined);
  const v = chargement ? null : verdict(f);
  const ban = v
    ? `<div class="verdict verdict--${v.cls}"><span class="verdict__tag"><span class="verdict__dot"></span>${v.tag}</span><h1>${v.titre}</h1><p>${v.txt}</p></div>`
    : '<div class="verdict skeleton"></div>';
  const F = (cle, fk) => (state[cle] === undefined ? undefined : f[fk]);
  const C = carteFeu;
  $('#page-accueil').innerHTML = ban + '<div class="grid">' + [
    C({ nom: 'Hauteur de la Marne', ico: '🌊', f: F('hauteur', 'hauteur'), valeur: f.hauteur ? fmt(f.hauteur.val, 2) : '', unite: 'm',
      g: f.hauteur && gauge(f.hauteur.val, 0, 3.5, [{ to: 0.75, c: 'rouge' }, { to: 3, c: 'vert' }, { to: 3.15, c: 'orange' }, { c: 'rouge' }]) }),
    C({ nom: 'Débit de la Marne', ico: '💧', f: F('debit', 'debit'), valeur: f.debit ? fmt(f.debit.val, 0) : '', unite: 'm³/s',
      g: f.debit && gauge(f.debit.val, 0, 260, [{ to: 150, c: 'vert' }, { to: 220, c: 'orange' }, { c: 'rouge' }]) }),
    C({ nom: 'Vigilance météo', ico: '🚨', f: F('vigilance', 'vigilance'), valeur: f.vigilance ? ['', 'Verte', 'Jaune', 'Orange', 'Rouge'][f.vigilance.val] || '' : '', unite: '' }),
    C({ nom: 'Vent', ico: '🚩', f: F('meteo', 'vent'), valeur: f.vent ? fmt(f.vent.val, 0) : '', unite: 'km/h',
      g: f.vent && gauge(f.vent.val, 0, 100, [{ to: 20, c: 'vert' }, { to: 50, c: 'jaune' }, { to: 80, c: 'orange' }, { c: 'rouge' }]) }),
    C({ nom: 'Température', ico: '🌡️', f: F('meteo', 'temp'), valeur: f.temp ? fmt(f.temp.val, 1) : '', unite: '°C',
      g: f.temp && gauge(f.temp.val, -5, 25, [{ to: 0, c: 'rouge' }, { to: 5, c: 'orange' }, { to: 10, c: 'jaune' }, { c: 'vert' }]) }),
    C({ nom: 'Visibilité', ico: '👁️', f: F('meteo', 'visibilite'), valeur: f.visibilite ? fmtVisibilite(f.visibilite.val).v : '', unite: f.visibilite ? fmtVisibilite(f.visibilite.val).u : '',
      g: f.visibilite && gauge(f.visibilite.val, 0, 300, [{ to: 50, c: 'rouge' }, { to: 100, c: 'orange' }, { c: 'vert' }]) }),
  ].join('') + '</div>';
}

function renderMarne() {
  const page = $('#page-marne');
  const blocs = [
    { cle: 'hauteur', titre: '🌊 Hauteur de la Marne · 6 h', unit: 'm', dec: 2, minPad: 0.15,
      lignes: [{ v: SEUILS.hauteur.mini, c: 'orange', nom: 'Hauteur mini' }, { v: SEUILS.hauteur.intermediaire, c: 'orange', nom: 'Pieds dans l’eau' }, { v: SEUILS.hauteur.maxi, c: 'rouge', nom: 'Hauteur maxi' }] },
    { cle: 'debit', titre: '💧 Débit de la Marne · 6 h', unit: 'm³/s', dec: 0, minPad: 8,
      lignes: [{ v: SEUILS.debit.fort, c: 'orange', nom: 'Débit fort' }, { v: SEUILS.debit.tresFort, c: 'rouge', nom: 'Débit très fort' }] },
  ];
  page.innerHTML = '';
  const charts = [];
  blocs.forEach((b) => {
    const box = document.createElement('div');
    box.className = 'card chart';
    const d = state[b.cle];
    if (d === undefined) box.classList.add('skeleton');
    else if (!d || !d.points?.length) box.innerHTML = `<h2 class="card__title">${b.titre}</h2><p class="error">Service indisponible</p>`;
    else {
      const c = chart({ pts: d.points.slice(-25), unit: b.unit, lignes: b.lignes, minPad: b.minPad, dec: b.dec });
      const sens = Math.abs(c.tendance) < (b.cle === 'hauteur' ? 0.002 : 0.2) ? 'stable' : c.tendance > 0 ? 'en hausse ↗' : 'en baisse ↘';
      box.innerHTML = `<h2 class="card__title">${b.titre}</h2><div class="chart__readout"></div>${c.svg}<div class="legend">${c.leg}</div><p class="note">Tendance : <b>${sens}</b>. Touchez le graphique pour lire une valeur.</p>`;
      charts.push([box, c]);
    }
    page.appendChild(box);
  });
  charts.forEach(([box, c]) => brancherChart(box, c));
}

function renderAlertes() {
  const page = $('#page-alertes');
  const v = state.vigilance;
  let html = '<h2 class="card__title">Alertes Météo-France · Seine-et-Marne</h2>';
  if (v === undefined) html += '<div class="card skeleton"></div>';
  else if (v === null) html += '<div class="card"><p class="error">Service indisponible</p></div>';
  else {
    const actives = v.items.filter((i) => i.level > 1);
    if (!actives.length) html += '<div class="alert alert--vert"><span class="alert__ico">✅</span><b>Aucune alerte météo signalée</b></div>';
    actives.forEach((i) => {
      const n = NIVEAUX[i.level] || NIVEAUX[4];
      const ico = { jaune: '⚠️', orange: '🟠', rouge: '🔴' }[n.feu];
      html += `<div class="alert alert--${n.feu}"><span class="alert__ico">${ico}</span><div>Alerte <b>${esc(NOMS_PHENOMENES[i.id] || 'autre')}</b><br>${n.txt}</div></div>`;
    });
  }
  html += `<div class="card"><h2 class="card__title">Carte de vigilance</h2><img class="carte" src="api/data.php?r=carte" alt="Carte nationale de vigilance Météo-France" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('p'),{className:'error',textContent:'Service indisponible'}))"></div>`;
  if (page.dataset.rendu !== html) { page.innerHTML = html; page.dataset.rendu = html; }
}

function prochaine({ jour, heure: h }) {
  const d = new Date(); d.setHours(h, 0, 0, 0);
  while (d.getDay() !== jour || d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  return d;
}

function statVisibilite(o) {
  if (o.visibility == null) return '';
  const { v, u } = fmtVisibilite(o.visibility), e = evalVisibilite(o.visibility);
  return `<div class="stat"><span>Visibilité</span><b style="color:${COULEURS[e.feu]}">${v}</b> <small>${u}</small></div>`;
}

function bloc(o) {
  return `<div class="row"><img src="${iconUrl(o.icon)}" alt="" width="64" height="64" loading="lazy"><div>
    <b style="font-size:1.8rem;font-style:italic;font-weight:900">${fmt(o.temp, 1)} °C</b>
    <div class="now__desc">${esc(o.description)}</div></div></div>
    <div class="stats">
      <div class="stat"><span>Vent</span><b>${fmt(kmh(o.wind_speed), 0)}</b> <small>km/h</small></div>
      <div class="stat"><span>Rafales</span><b>${fmt(kmh(o.wind_gust), 0)}</b> <small>km/h</small></div>
      <div class="stat"><span>Ressenti</span><b>${fmt(o.feels_like, 1)}</b> <small>°C</small></div>
      ${statVisibilite(o)}
    </div>`;
}

function renderMeteo() {
  const page = $('#page-meteo'), m = state.meteo;
  if (m === undefined) { page.innerHTML = '<div class="card skeleton"></div><div class="card skeleton"></div>'; return; }
  if (m === null) { page.innerHTML = '<div class="card"><p class="error">Service indisponible</p></div>'; return; }
  const c = m.current, h0 = m.hourly[0], h1 = m.hourly[1] || h0;
  const dT = h1.temp - h0.temp, dV = kmh(h1.wind_speed) - kmh(h0.wind_speed);
  const delta = (d, u, inv) => `<small class="${d === 0 ? '' : (d > 0) === inv ? 'delta--up' : 'delta--down'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${fmt(Math.abs(d), 1)} ${u}</small>`;
  let html = `<div class="card"><h2 class="card__title">Météo du jour</h2>
    <div class="now"><img src="${iconUrl(c.icon)}" alt="" width="96" height="96"><div><div class="now__temp">${fmt(c.temp, 1)}°</div><div class="now__desc">${esc(c.description)}</div></div></div>
    <div class="stats">
      <div class="stat"><span>Vent</span><b>${fmt(kmh(c.wind_speed), 0)}</b> <small>km/h</small><br>${delta(dV, 'km/h', true)}</div>
      <div class="stat"><span>Rafales</span><b>${fmt(kmh(c.wind_gust), 0)}</b> <small>km/h</small></div>
      <div class="stat"><span>Température</span><b>${fmt(c.temp, 1)}</b> <small>°C</small><br>${delta(dT, '°C', false)}</div>
      <div class="stat"><span>Ressenti</span><b>${fmt(c.feels_like, 1)}</b> <small>°C</small></div>
      ${statVisibilite(c)}
    </div></div>`;

  html += '<div class="card"><h2 class="card__title">Prochaines heures</h2><div class="strip">' +
    m.hourly.slice(1, 25).map((o) => `<div class="hour"><small>${heure(o.dt * 1000)}</small><img src="${iconUrl(o.icon)}" alt="" width="44" height="44" loading="lazy"><b>${fmt(o.temp, 0)}°</b><span class="w">${fmt(kmh(o.wind_speed), 0)} km/h</span></div>`).join('') +
    '</div></div>';

  SEANCES.forEach((s) => {
    const quand = prochaine(s), ts = quand.getTime();
    const o = m.hourly.find((x) => x.dt * 1000 >= ts);
    html += `<div class="card session"><h3>${s.nom}</h3><div class="when">${jourHeure(quand)}</div>` +
      (o ? bloc(o) : '<p class="note">Prévision disponible à moins de 48 h de la séance.</p>') + '</div>';
  });
  page.innerHTML = html;
}

function renderAll() {
  renderAccueil(); renderMarne(); renderAlertes(); renderMeteo();
  $('#updated').textContent = state.maj ? `Mis à jour à ${heure(state.maj)}` : 'Chargement…';
}

/* ============================ Navigation & PWA ============================ */
function route() {
  const tab = (location.hash || '#accueil').slice(1);
  const ok = document.getElementById('page-' + tab) ? tab : 'accueil';
  document.querySelectorAll('.page').forEach((p) => { p.hidden = p.id !== 'page-' + ok; });
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === ok));
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', route);
$('#refresh').addEventListener('click', charger);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (!state.maj || Date.now() - state.maj > REFRESH_MS)) charger();
});
setInterval(() => { if (document.visibilityState === 'visible') charger(); }, REFRESH_MS);

route(); renderAll(); charger();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
