const EUR = new Intl.NumberFormat('es-ES', {style: 'currency', currency: 'EUR', useGrouping: 'always', maximumFractionDigits: 0});
const EUR2 = new Intl.NumberFormat('es-ES', {style: 'currency', currency: 'EUR', useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2});
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const TIPOS = {ing: 'Ingreso', gas: 'Gasto', deu: 'Deuda', cob: 'Cobro de reserva', pag: 'Pago a propietario/portal', tri: 'Traspaso (entra)', tro: 'Traspaso (sale)'};
const TIPO_CUENTA = {bank: 'Banco', cash: 'Caja', credit: 'Crédito'};
const eur = (v) => EUR.format(Math.round(v));
const eur2 = (v) => EUR2.format(v);
const fechaCorta = (s) => { const p = String(s).split('-'); return p.length === 3 ? `${+p[2]} ${MES[+p[1] - 1]} ${p[0]}` : s; };

// ---- Elegir negocio ----
for (const s of document.querySelectorAll('.mv-entidad')) {
  s.value = dash.params().entidad || 'empresa';
  s.onchange = () => dash.setParams({entidad: s.value});
}

// ---- Cargadores ----
function parseRaw(answer) {
  const t = typeof answer === 'string' ? answer : JSON.stringify(answer);
  const m = t.match(/<untrusted-data-[^>]*>\s*(\[[\s\S]*\])\s*<\/untrusted-data-/);
  if (!m) throw new Error(t.slice(0, 300));
  return JSON.parse(m[1]);
}
dash.loader('resumen', {fn: ({answer}) => parseRaw(answer).map((r) => ({...r, importe: Number(r.importe), n: Number(r.n)}))});
dash.loader('saldos', {fn: ({answer}) => parseRaw(answer).map((r) => ({...r, saldo: Number(r.saldo)}))});
dash.loader('ajustes', {fn: ({answer}) => parseRaw(answer).map((r) => ({...r, valor: Number(r.valor)}))});
dash.loader('revisar', {fn: ({answer}) => parseRaw(answer).map((r) => ({...r, importe: Number(r.importe), total: Number(r.total), total_importe: Number(r.total_importe)}))});
dash.loader('recientes', {fn: ({answer}) => parseRaw(answer).map((r) => ({...r, importe: Number(r.importe)}))});

// ---- Cálculos ----
dash.calc('caja', {
  inputs: ['saldos', 'ajustes'],
  fn: (saldos, ajustes) => {
    const r2 = (x) => Math.round(x * 100) / 100;
    const total = saldos.reduce((a, s) => a + s.saldo, 0);
    const aj = Object.fromEntries(ajustes.map((a) => [a.clave, a.valor]));
    const anticipos = aj.anticipos_2027 || 0;
    const deuda = aj.deuda_propietarios || 0;
    const sync = saldos.map((s) => s.sincronizada).filter(Boolean).sort().pop() || '';
    return [{saldo_bancos: r2(total), anticipos_2027: anticipos, deuda_propietarios: deuda, caja_propia: r2(total - anticipos - deuda), sincronizada: sync,
      pendiente_dic: aj.pendiente_dic || 0, pendiente_txt: (ajustes.find((a) => a.clave === 'pendiente_dic') || {}).nota || '', inicio27: r2(total - (aj.mov_2027 || 0) - (aj.pendiente_dic || 0))}];
  }
});
const ENT_OF = {vac: 'vacacional', lim: 'limpieza', man: 'mantenimiento'};
const neg27 = () => dash.params().neg27 || 'emp';
const entDe = (year) => (year === '2027' ? (ENT_OF[neg27()] || 'empresa') : (dash.params().entidad || 'empresa'));
for (const [suf, year] of [['', '2026'], ['27', '2027']]) {
  dash.calc('kpis' + suf, {
    inputs: ['resumen'],
    fn: (resumen) => {
      const e = entDe(year);
      const r2 = (x) => Math.round(x * 100) / 100;
      const s = {ing: 0, gas: 0, deu: 0, cob: 0, pag: 0};
      for (const r of resumen) {
        if (!String(r.mes).startsWith(year)) continue;
        if (e === 'empresa' ? r.entidad === 'personal' : r.entidad !== e) continue;
        if (s[r.tipo] !== undefined) s[r.tipo] += r.importe;
      }
      const retenido = s.cob - s.pag;
      return [{ing: r2(s.ing), gas: r2(s.gas), deu: r2(s.deu), cob: r2(s.cob), pag: r2(s.pag), retenido: r2(retenido), resultado: r2(s.ing + retenido - s.gas - s.deu)}];
    }
  });
  dash.calc('mensual' + suf, {
    inputs: ['resumen'],
    fn: (resumen) => {
      const e = entDe(year);
      const r2 = (x) => Math.round(x * 100) / 100;
      const rs = resumen.filter((r) => String(r.mes).startsWith(year));
      const meses = [...new Set(rs.map((r) => r.mes))].sort();
      const por = {};
      for (const r of rs) {
        if (e === 'empresa' ? r.entidad === 'personal' : r.entidad !== e) continue;
        const m = (por[r.mes] = por[r.mes] || {ing: 0, gas: 0, deu: 0, cob: 0, pag: 0});
        if (m[r.tipo] !== undefined) m[r.tipo] += r.importe;
      }
      let acc = 0;
      return meses.map((mes) => {
        const m = por[mes] || {ing: 0, gas: 0, deu: 0, cob: 0, pag: 0};
        const ingresos = m.ing + m.cob - m.pag;
        const gastos = m.gas + m.deu;
        acc += ingresos - gastos;
        return {mes, ingresos: r2(ingresos), gastos: r2(gastos), neto: r2(ingresos - gastos), acumulado: r2(acc)};
      });
    }
  });
  dash.calc('categorias' + suf, {
    inputs: ['resumen'],
    fn: (resumen) => {
      const e = entDe(year);
      const por = {};
      for (const r of resumen) {
        if (r.tipo !== 'gas' || !String(r.mes).startsWith(year)) continue;
        if (e === 'empresa' ? r.entidad === 'personal' : r.entidad !== e) continue;
        por[r.categoria] = (por[r.categoria] || 0) + r.importe;
      }
      return Object.entries(por).map(([categoria, importe]) => ({categoria, importe: Math.round(importe * 100) / 100}))
        .sort((a, b) => b.importe - a.importe).slice(0, 8);
    }
  });
}

// 2027: números reales con tus ajustes (solo dinero de la empresa)
const ent27ok = (r) => { const e = ENT_OF[neg27()]; return !e || r.entidad === e; };
dash.calc('kpis27', {
  inputs: ['mov27'],
  fn: (rows) => {
    const s = {ing: 0, gas: 0, deu: 0, cob: 0, pag: 0}; const r2 = (x) => Math.round(x * 100) / 100;
    for (const r of rows) { if (r.entidad === 'personal' || !ent27ok(r)) continue; if (r.tipo === 'cob') s.cob += r.original; else if (s[r.tipo] !== undefined) s[r.tipo] += r.importe_emp; }
    return [{ing: r2(s.ing), gas: r2(s.gas), deu: r2(s.deu), cob: r2(s.cob), pag: 0, retenido: r2(s.cob), resultado: r2(s.ing - s.gas - s.deu)}];
  }
});
dash.calc('mensual27', {
  inputs: ['mov27'],
  fn: (rows) => {
    const por = {}; const r2 = (x) => Math.round(x * 100) / 100;
    for (const r of rows) {
      if (r.entidad === 'personal' || !ent27ok(r)) continue;
      const k = r.fecha.slice(0, 7); const o = (por[k] = por[k] || {i: 0, g: 0});
      if (r.tipo === 'ing') o.i += r.importe_emp; else if (r.tipo === 'gas' || r.tipo === 'deu') o.g += r.importe_emp;
    }
    let acc = 0;
    return Object.keys(por).sort().map((mes) => { const o = por[mes]; acc += o.i - o.g; return {mes, ingresos: r2(o.i), gastos: r2(o.g), neto: r2(o.i - o.g), acumulado: r2(acc)}; });
  }
});
dash.calc('categorias27', {
  inputs: ['mov27'],
  fn: (rows) => {
    const por = {};
    for (const r of rows) { if (r.tipo !== 'gas' || r.entidad === 'personal' || !ent27ok(r)) continue; por[r.categoria] = (por[r.categoria] || 0) + r.importe_emp; }
    return Object.entries(por).map(([categoria, importe]) => ({categoria, importe: Math.round(importe * 100) / 100})).sort((a, b) => b.importe - a.importe).slice(0, 8);
  }
});

// ---- Dibujos ----
const okRow = (id) => { const g = dash.data(id); return {g, row: g.status === 'ok' ? g.data[0] : null}; };

for (const [name, src, field] of [
  ['s-caja', 'caja', 'caja_propia'], ['caja-total', 'caja', 'caja_propia'], ['caja-total2', 'caja', 'caja_propia'],
  ['caja-bancos', 'caja', 'saldo_bancos'], ['caja-anticipos', 'caja', 'anticipos_2027'], ['caja-deuda', 'caja', 'deuda_propietarios'],
  ['k-ing', 'kpis', 'ing'], ['k-ret', 'kpis', 'retenido'], ['k-gas', 'kpis', 'gas'], ['k-deu', 'kpis', 'deu'], ['k-res', 'kpis', 'resultado'],
  ['k-cob', 'kpis', 'cob'], ['k-pag', 'kpis', 'pag'],
  ['k27-ing', 'kpis27', 'ing'], ['k27-ret', 'kpis27', 'retenido'], ['k27-gas', 'kpis27', 'gas'], ['k27-deu', 'kpis27', 'deu'], ['k27-res', 'kpis27', 'resultado']
]) {
  dash.draw(name, (el) => {
    const {g, row} = okRow(src);
    el.classList.toggle('dash-skeleton', g.status === 'loading');
    if (!row) { el.textContent = '—'; el.classList.remove('mv-neg'); return; }
    el.textContent = eur(row[field]);
    el.classList.toggle('mv-neg', row[field] < 0 && (field === 'caja_propia' || field === 'resultado' || field === 'retenido'));
  });
}
for (const [name, src, field, fmt] of [
  ['s-rev', 'revisar', 'total', (v) => String(v)], ['rev-n', 'revisar', 'total', (v) => String(v)], ['rev-imp', 'revisar', 'total_importe', eur]
]) {
  dash.draw(name, (el) => {
    const {g, row} = okRow(src);
    el.classList.toggle('dash-skeleton', g.status === 'loading');
    if (g.status === 'ok' && !row) { el.textContent = fmt(0); return; }
    el.textContent = row ? fmt(row[field]) : '—';
  });
}

dash.draw('caja-sync', (el) => {
  const {row} = okRow('caja');
  if (!row || !row.sincronizada) { el.textContent = '—'; return; }
  const [d, h] = row.sincronizada.split(' ');
  el.textContent = `${fechaCorta(d)}, ${h} (hora de Mallorca)`;
});
dash.draw('caja-msg-ctl', () => {
  const {row} = okRow('caja');
  for (const p of document.querySelectorAll('[data-msg]')) {
    p.hidden = !row || p.dataset.msg !== (row.caja_propia < 0 ? 'neg' : 'pos');
  }
});
dash.draw('vacio-ctl', () => {
  const e = dash.params().entidad || 'empresa';
  const {g, row} = okRow('kpis');
  const vacio = g.status === 'ok' && row && !row.ing && !row.gas && !row.deu && !row.cob && !row.pag;
  for (const p of document.querySelectorAll('[data-vacio]')) {
    p.hidden = !(p.dataset.vacio === e && (vacio || e === 'limpieza'));
  }
});

dash.draw('caja-bar', (el) => {
  const {row} = okRow('caja');
  el.replaceChildren();
  if (!row) return;
  const bancos = Math.max(0, row.saldo_bancos);
  const comp = row.anticipos_2027 + row.deuda_propietarios;
  const total = Math.max(bancos, comp) || 1;
  const libre = Math.max(0, bancos - comp), cubierto = Math.min(bancos, comp), falta = Math.max(0, comp - bancos);
  const bar = document.createElement('div');
  bar.className = 'mv-bar';
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `De ${eur(bancos)} en bancos, ${eur(cubierto)} están comprometidos y faltan ${eur(falta)} para cubrirlo todo.`);
  for (const [cls, v] of [['s-ok', libre], ['s-warn', cubierto], ['s-bad', falta]]) {
    if (v <= 0) continue;
    const i = document.createElement('i');
    i.className = cls;
    i.style.width = (100 * v / total) + '%';
    bar.append(i);
  }
  const lg = document.createElement('div');
  lg.className = 'mv-legend';
  const items = [['var(--color-ok)', 'Libre', libre], ['var(--color-warn)', 'Comprometido con dinero de otros', cubierto], ['var(--color-bad)', 'Falta para cubrirlo', falta]].filter((x) => x[2] > 0);
  for (const [c, t, v] of items) {
    const s = document.createElement('span');
    const dot = document.createElement('i');
    dot.style.background = c;
    s.append(dot, `${t}: ${eur(v)}`);
    lg.append(s);
  }
  el.append(bar, lg);
});

function fillTable(el, g, rowFn, cols, emptyText) {
  el.replaceChildren();
  if (g.status === 'loading') return;
  if (g.status === 'error') {
    const tr = el.insertRow(); const td = tr.insertCell(); td.colSpan = cols; td.className = 'mv-empty'; td.textContent = 'No se pudieron cargar estos datos.'; return;
  }
  if (g.status !== 'ok') return;
  if (!g.data.length) {
    const tr = el.insertRow(); const td = tr.insertCell(); td.colSpan = cols; td.className = 'mv-empty'; td.textContent = emptyText; return;
  }
  for (const r of g.data) rowFn(el.insertRow(), r);
}
function cell(tr, text, cls) { const td = tr.insertCell(); td.textContent = text; if (cls) td.className = cls; return td; }
function money(tr, v) { const td = cell(tr, eur2(v), 'r'); if (v < 0) td.classList.add('mv-neg'); return td; }

dash.draw('t-cuentas', (el) => fillTable(el, dash.data('saldos'), (tr, r) => {
  cell(tr, r.nombre); cell(tr, TIPO_CUENTA[r.tipo] || r.tipo || ''); money(tr, r.saldo);
}, 3, 'Todavía no hay cuentas.'));

dash.draw('t-mensual', (el) => fillTable(el, dash.data('mensual'), (tr, r) => {
  const [y, m] = r.mes.split('-');
  cell(tr, `${MES[+m - 1]} ${y}`);
  money(tr, r.ingresos); money(tr, -r.gastos).textContent = eur2(r.gastos); money(tr, r.neto); money(tr, r.acumulado);
}, 5, 'Sin datos.'));

dash.draw('t-revisar', (el) => fillTable(el, dash.data('revisar'), (tr, r) => {
  cell(tr, fechaCorta(r.fecha)).style.whiteSpace = 'nowrap';
  cell(tr, r.descripcion, 'd'); money(tr, r.importe);
  const td = tr.insertCell(); const c = document.createElement('span'); c.className = 'mv-chip warn'; c.textContent = r.categoria || 'Sin clasificar'; td.append(c);
}, 4, 'No queda nada por revisar.'));

dash.draw('t-recientes', (el) => fillTable(el, dash.data('recientes'), (tr, r) => {
  cell(tr, fechaCorta(r.fecha)).style.whiteSpace = 'nowrap';
  cell(tr, r.descripcion, 'd');
  const td = tr.insertCell(); const c = document.createElement('span'); c.className = 'mv-chip'; c.textContent = TIPOS[r.tipo] || 'Sin clasificar'; td.append(c);
  money(tr, r.importe);
}, 4, 'Sin movimientos.'));

function catsDraw(el, id) {
  const g = dash.data(id);
  el.classList.toggle('dash-skeleton', g.status === 'loading');
  el.replaceChildren();
  if (g.status === 'error') { el.textContent = 'No se pudieron cargar los gastos.'; return; }
  if (g.status !== 'ok') return;
  if (!g.data.length) { const p = document.createElement('p'); p.className = 'mv-empty'; p.textContent = 'Este negocio todavía no tiene gastos.'; el.append(p); return; }
  const max = d3.max(g.data, (d) => d.importe) || 1;
  g.data.forEach((d) => {
    const row = document.createElement('div'); row.className = 'mv-cat';
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d.categoria; nm.title = d.categoria;
    const vl = document.createElement('span'); vl.className = 'vl'; vl.textContent = eur(d.importe);
    const tr = document.createElement('span'); tr.className = 'tr';
    const bar = document.createElement('i'); bar.style.width = (100 * d.importe / max) + '%'; bar.style.background = dash.colors[0];
    tr.append(bar); row.append(nm, vl, tr); el.append(row);
  });
}
dash.draw('cats', (el) => catsDraw(el, 'categorias'));
dash.draw('cats27', (el) => catsDraw(el, 'categorias27'));

dash.draw('chart-mensual', (el) => {
  const g = dash.data('mensual');
  el.classList.toggle('dash-skeleton', g.status === 'loading');
  el.replaceChildren();
  if (g.status === 'error') { el.textContent = 'No se pudo cargar el gráfico.'; return; }
  if (g.status !== 'ok' || !g.data.length) return;
  const data = g.data;
  const W = Math.max(280, el.clientWidth), H = 280, m = {t: 10, r: 8, b: 26, l: 52};
  const cIn = dash.colors[0], cOut = dash.colors[1], cAcc = dash.colors[2] || 'var(--color-fg)';
  const lg = document.createElement('div'); lg.className = 'lg';
  for (const [c, t, ln] of [[cIn, 'Ingresos', 0], [cOut, 'Gastos y deuda', 0], [cAcc, 'Acumulado del año', 1]]) {
    const s = document.createElement('span'); const i = document.createElement('i'); i.style.background = c; if (ln) i.className = 'ln'; s.append(i, t); lg.append(s);
  }
  el.append(lg);
  const x0 = d3.scaleBand().domain(data.map((d) => d.mes)).range([m.l, W - m.r]).padding(0.2);
  const x1 = d3.scaleBand().domain(['ingresos', 'gastos']).range([0, x0.bandwidth()]).padding(0.08);
  const lo = Math.min(0, d3.min(data, (d) => d.acumulado), d3.min(data, (d) => d.neto));
  const hi = Math.max(1, d3.max(data, (d) => Math.max(d.ingresos, d.gastos, d.acumulado)));
  const y = d3.scaleLinear().domain([lo, hi]).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
    .attr('role', 'img').attr('aria-label', 'Gráfico mensual de ingresos, gastos y acumulado del año');
  const kf = (v) => v === 0 ? '0' : (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('es-ES') + ' k' : String(v));
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line')
    .attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(5)).join('text')
    .attr('x', m.l - 8).attr('y', (v) => y(v) + 4).attr('text-anchor', 'end').text(kf)
    .style('fill', 'var(--cds-text-secondary)').style('font-size', 'var(--cds-font-size-caption)');
  const narrow = x0.bandwidth() < 26;
  svg.append('g').selectAll('text').data(data).join('text')
    .attr('x', (d) => x0(d.mes) + x0.bandwidth() / 2).attr('y', H - 8).attr('text-anchor', 'middle')
    .text((d) => { const n = MES[+d.mes.slice(5) - 1]; return narrow ? n[0].toUpperCase() : n; })
    .style('fill', 'var(--cds-text-secondary)').style('font-size', 'var(--cds-font-size-caption)');
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--cds-chart-axis)');
  for (const [k, col] of [['ingresos', cIn], ['gastos', cOut]]) {
    svg.append('g').selectAll('rect').data(data).join('rect')
      .attr('x', (d) => x0(d.mes) + x1(k)).attr('width', x1.bandwidth())
      .attr('y', (d) => Math.min(y(d[k]), y(0))).attr('height', (d) => Math.abs(y(d[k]) - y(0)))
      .attr('rx', 2).style('fill', col);
  }
  const cx = (d) => x0(d.mes) + x0.bandwidth() / 2;
  svg.append('path').datum(data).attr('fill', 'none').attr('stroke-width', 2.5)
    .style('stroke', cAcc).attr('d', d3.line().x(cx).y((d) => y(d.acumulado)));
  svg.append('g').selectAll('circle').data(data).join('circle')
    .attr('cx', cx).attr('cy', (d) => y(d.acumulado)).attr('r', 3.5).style('fill', cAcc);
  const tip = document.createElement('div'); tip.className = 'mv-tip'; tip.hidden = true; el.append(tip);
  const show = (d, ev) => {
    const n = MES[+d.mes.slice(5) - 1] + ' ' + d.mes.slice(0, 4);
    tip.replaceChildren();
    const t = document.createElement('b'); t.textContent = n; tip.append(t);
    for (const [lab, v] of [['Ingresos', d.ingresos], ['Gastos y deuda', d.gastos], ['Neto', d.neto], ['Acumulado', d.acumulado]]) {
      tip.append(document.createElement('br'), `${lab}: ${eur(v)}`);
    }
    tip.hidden = false;
    const box = el.getBoundingClientRect();
    const px = ev.clientX - box.left, py = ev.clientY - box.top;
    tip.style.left = Math.max(0, Math.min(px + 12, box.width - tip.offsetWidth)) + 'px';
    tip.style.top = Math.max(0, py - tip.offsetHeight - 10) + 'px';
  };
  svg.append('g').selectAll('rect').data(data).join('rect')
    .attr('x', (d) => x0(d.mes) - (x0.step() - x0.bandwidth()) / 2).attr('width', x0.step())
    .attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev, d) => show(d, ev)).on('pointerdown', (ev, d) => show(d, ev))
    .on('pointerleave', () => { tip.hidden = true; });
});

// ---- Previsión 2027 ----
dash.calc('base26', {
  inputs: ['resumen', 'ajustes', 'presup27x', 'presup27_lim', 'propiedades27', 'presup_edit'],
  fn: (resumen, ajustes, presup, lim, props, edits) => {
    const LIMP = ['Margarita Crespi Rayo', 'Jajaira Marilyn Riera Miguez', 'Sandra Maria Ceballos Osorno', 'Claudia Maria Ceballos Osorno', 'Reserva avería nave (Ifontgas)', 'Alcampo'];
    const pe = {}; for (const e of edits || []) if (e.tipo === 'prop' && e.nombre) pe[e.nombre] = e;
    const aj = Object.fromEntries(ajustes.map((a) => [a.clave, a.valor]));
    const adv = aj.anticipos_2027 || 0;
    const pend = 4500;
    const emp = resumen.filter((r) => r.entidad !== 'personal');
    const sum = (rows, t) => rows.filter((r) => r.tipo === t).reduce((a, r) => a + r.importe, 0);
    const months = Array.from({length: 12}, (_, i) => '2026-' + String(i + 1).padStart(2, '0'));
    const by = (m) => emp.filter((r) => r.mes === m);
    const cob = months.map((m) => sum(by(m), 'cob'));
    const costs = months.map((m) => sum(by(m), 'gas') + sum(by(m), 'deu'));
    const cobTot = cob.reduce((a, b) => a + b, 0);
    const pagTot = sum(emp, 'pag'), ingTot = sum(emp, 'ing');
    const gasTot = costs.reduce((a, b) => a + b, 0);
    const retReal = cobTot - pagTot - adv;
    const gross26 = cobTot - adv;
    const w = cob.slice(); w[11] = w[10];
    const wt = w.reduce((a, b) => a + b, 0);
    const c2 = costs.slice();
    c2[11] = costs.slice(0, 11).reduce((a, b) => a + b, 0) / 11;
    c2[3] += pend / 2; c2[4] += pend / 2;
    const r2 = (x) => Math.round(x * 100) / 100;
    const costs27 = months.map((m, i) => presup.filter((p) => p.mes === i + 1).reduce((a, p) => a + p.importe_2027, 0));
    const limDir = months.map((m, i) => presup.filter((p) => p.mes === i + 1 && LIMP.includes(p.proveedor)).reduce((a, p) => a + p.importe_2027, 0));
    const limSS = months.map((m, i) => lim.filter((p) => p.mes === i + 1).reduce((a, p) => a + p.ss, 0));
    const ingC = {};
    for (const r of emp) if (r.tipo === 'ing') ingC[r.categoria || 'Otros ingresos'] = (ingC[r.categoria || 'Otros ingresos'] || 0) + r.importe;
    const ingCat = Object.entries(ingC).map(([c, v]) => ({c, v: Math.round(v * 100) / 100})).filter((x) => Math.abs(x.v) > 0.5);
    return [{
      props: (props || []).map((p) => { const src = pe[p.nombre] || p; return {nombre: p.nombre, nueva: !!p.nueva, meses: Array.from({length: 12}, (_, i) => Number(src['m' + (i + 1)]) || 0)}; }), ingCat, limDir: limDir.map(r2), limSS: limSS.map(r2),
      costs27: costs27.map(r2), res26: r2(ingTot + retReal - gasTot - pend), gross26: r2(gross26), margen26: retReal / gross26,
      ing26: r2(ingTot), gas26: r2(gasTot + pend), anticipos: adv, w: w.map((x) => x / wt), costs: c2.map(r2),
      cash26: months.map((m) => r2(sum(by(m), 'cob') - sum(by(m), 'pag')))
    }];
  }
});
dash.calc('presup27x', {
  inputs: ['presup27', 'presup_edit'],
  fn: (presup, edits) => {
    const ed = {};
    for (const e of edits || []) if ((e.tipo || 'gas') === 'gas' && e.nombre) ed[e.nombre] = e;
    const out = []; const grp = {};
    for (const r of presup) {
      if (!ed[r.proveedor]) { out.push({...r, editado: 0}); continue; }
      const k = r.proveedor + '|' + r.mes;
      const o = grp[k] || (grp[k] = {categoria: r.categoria, w: -1, a26: 0});
      o.a26 += r.importe_2026;
      const w = Math.abs(r.importe_2026) + Math.abs(r.importe_2027);
      if (w > o.w) { o.w = w; o.categoria = r.categoria; }
    }
    for (const n of Object.keys(ed)) {
      let cat = '';
      for (let i = 1; i <= 12; i++) if (!cat && grp[n + '|' + i]) cat = grp[n + '|' + i].categoria;
      for (let i = 1; i <= 12; i++) {
        const o = grp[n + '|' + i];
        out.push({proveedor: n, categoria: o ? o.categoria : (cat || 'Otros gastos'), mes: i, importe_2026: o ? o.a26 : 0, importe_2027: Number(ed[n]['m' + i]) || 0, editado: 1});
      }
    }
    return out;
  }
});
dash.calc('modelo27', {
  inputs: ['base26'],
  fn: (base) => {
    const B = base[0];
    if (!B) return [];
    const ESC = [
      {escenario: 'prudente', nombre: 'Prudente', g: -0.05, dm: -0.005, c: 0.04, hires: [[18000, 3]], mant: 0},
      {escenario: 'sin_contr', nombre: 'Base sin contrataciones', g: 0.05, dm: 0, c: 0.03, hires: [], mant: 12000},
      {escenario: 'base', nombre: 'Base con el plan de equipo', g: 0.05, dm: 0, c: 0.03, hires: [[18000, 3], [9000, 1], [32000, 4]], mant: 12000},
      {escenario: 'plan', nombre: 'Plan 2027', g: 0.10, dm: 0, c: 0.03, hires: [], mant: 0, plan: true},
      {escenario: 'ambicioso', nombre: 'Ambicioso', g: 0.12, dm: 0.01, c: 0.03, hires: [[18000, 3], [9000, 1], [32000, 4]], mant: 30000}
    ];
    const VAR = 0.25;
    const r2 = (x) => Math.round(x * 100) / 100;
    const rows = [];
    for (const e of ESC) {
      let acc = 0;
      const contrAnual = e.plan ? 46566 : e.hires.reduce((a, h) => a + h[0] * (13 - h[1]) / 12, 0);
      for (let i = 0; i < 12; i++) {
        const reservas = B.gross26 * (1 + e.g) * B.w[i];
        const propM = B.props && B.props.length ? B.props.reduce((a, p) => a + (Number(p.meses[i]) || 0), 0) : null;
        const margen = propM === null ? reservas * (B.margen26 + e.dm) : (propM + 90000 * B.w[i]) * (1 + e.g - 0.10) * ((B.margen26 + e.dm) / B.margen26);
        const otros = B.ing26 * (1 + e.g) / 12;
        const gastos = B.costs27[i] * (1 + (e.c - 0.03) + VAR * (e.g - 0.10));
        const contr = e.hires.reduce((a, h) => a + (i + 1 >= h[1] ? h[0] / 12 : 0), 0);
        const mant = i + 1 >= 4 ? e.mant / 9 : 0;
        let otrosX = otros, mantX = mant, contrX = contr;
        if (e.plan) {
          const SS = 1.32;
          const bruto = i === 2 ? 1000 : (i >= 3 && i <= 9 ? 2000 : (i >= 10 ? 1000 : 0));
          const cMant = bruto * SS;
          const cLimp = (i >= 3 && i <= 9) ? 1650 * SS : 0;
          mantX = cMant;
          otrosX = B.ing26 / 12 + 90000 * 0.125 * B.w[i] + 5000 / 12;
          contrX = cMant + cLimp;
        }
        const res = margen + otrosX + mantX - gastos - contrX;
        acc += res;
        rows.push({escenario: e.escenario, nombre: e.nombre, mes: '2027-' + String(i + 1).padStart(2, '0'), g: e.g, dm: e.dm, c: e.c, contr_anual: contrAnual, mant: e.plan ? 22440 : e.mant,
          reservas: r2(reservas), margen: r2(margen), otros: r2(otrosX), mantenimiento: r2(mantX), gastos: r2(gastos), contrataciones: r2(contrX), resultado: r2(res), acumulado: r2(acc)});
      }
    }
    return rows;
  }
});
dash.calc('escenarios', {
  inputs: ['modelo27', 'base26'],
  fn: (modelo, base) => {
    const B = base[0];
    const r2 = (x) => Math.round(x * 100) / 100;
    const out = [];
    for (const id of ['prudente', 'sin_contr', 'base', 'plan', 'ambicioso']) {
      const rows = modelo.filter((r) => r.escenario === id);
      if (!rows.length || !B) continue;
      const t = (k) => r2(rows.reduce((a, r) => a + r[k], 0));
      const f = rows[0];
      out.push({escenario: id, nombre: f.nombre, g: f.g, dm: f.dm, c: f.c, contr_anual: f.contr_anual, mant: f.mant,
        reservas: t('reservas'), margen: t('margen'), otros: t('otros'), mantenimiento: t('mantenimiento'), gastos: t('gastos'), contrataciones: t('contrataciones'),
        resultado: t('resultado'), res26: B.res26, vs2026: r2(t('resultado') - B.res26)});
    }
    return out;
  }
});
const PCT = new Intl.NumberFormat('es-ES', {style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero'});
const COL_ESC = {prudente: 'var(--color-warn)', sin_contr: 'var(--color-fg-muted)', base: 'var(--color-bad)', plan: 'var(--color-accent)', ambicioso: 'var(--color-ok)'};
dash.draw('esc-cards', (el) => {
  const g = dash.data('escenarios');
  el.classList.toggle('dash-skeleton', g.status === 'loading');
  el.replaceChildren();
  if (g.status === 'error') { el.textContent = 'No se pudo calcular la previsión.'; return; }
  if (g.status !== 'ok') return;
  for (const r of g.data) {
    const c = document.createElement('div'); c.className = 'mv-ec'; c.style.setProperty('--k', COL_ESC[r.escenario] || 'var(--color-border-line)');
    const h = document.createElement('h3'); h.textContent = r.nombre;
    const lb = document.createElement('p'); lb.className = 'mv-label'; lb.textContent = 'Resultado estimado de 2027';
    const big = document.createElement('div'); big.className = 'mv-kv' + (r.resultado < 0 ? ' mv-neg' : ''); big.textContent = eur(r.resultado);
    const vs = document.createElement('p'); vs.className = 'vs';
    vs.append('Frente a 2026 ajustado (', eur(r.res26), '): ');
    const d = document.createElement('b'); d.textContent = (r.vs2026 >= 0 ? '+' : '−') + eur(Math.abs(r.vs2026)); d.className = r.vs2026 >= 0 ? 'mv-ok' : 'mv-neg';
    vs.append(d);
    const sub = document.createElement('p'); sub.className = 'vs';
    sub.textContent = `Reservas ${PCT.format(r.g)} · contrataciones ${eur(r.contr_anual)}/año · mantenimiento ${eur(r.mant)}/año`;
    c.append(h, lb, big, vs, sub); el.append(c);
  }
});
dash.draw('t-esc', (el) => fillTable(el, dash.data('escenarios'), (tr, r) => {
  cell(tr, r.nombre);
  for (const k of ['reservas', 'margen', 'otros', 'mantenimiento']) cell(tr, eur(r[k]), 'r');
  cell(tr, eur(r.gastos), 'r mv-neg'); cell(tr, eur(r.contrataciones), 'r mv-neg');
  const td = cell(tr, eur(r.resultado), 'r'); td.style.fontWeight = '600'; if (r.resultado < 0) td.classList.add('mv-neg');
}, 8, 'Sin datos.'));
dash.draw('t-sup', (el) => fillTable(el, dash.data('escenarios'), (tr, r) => {
  cell(tr, r.nombre); cell(tr, PCT.format(r.g), 'r'); cell(tr, (r.dm >= 0 ? '+' : '') + (r.dm * 100).toLocaleString('es-ES') + ' pts', 'r');
  cell(tr, PCT.format(r.c), 'r'); cell(tr, eur(r.contr_anual), 'r'); cell(tr, eur(r.mant), 'r');
}, 6, 'Sin datos.'));

dash.draw('chart-prev', (el) => {
  const g = dash.data('modelo27');
  el.classList.toggle('dash-skeleton', g.status === 'loading');
  el.replaceChildren();
  if (g.status === 'error') { el.textContent = 'No se pudo cargar el gráfico.'; return; }
  if (g.status !== 'ok' || !g.data.length) return;
  const ids = ['prudente', 'sin_contr', 'base', 'plan', 'ambicioso'];
  const series = ids.map((id) => ({id, nombre: g.data.find((r) => r.escenario === id)?.nombre || id, rows: g.data.filter((r) => r.escenario === id)}));
  const W = Math.max(280, el.clientWidth), H = 280, m = {t: 10, r: 12, b: 26, l: 52};
  const lg = document.createElement('div'); lg.className = 'lg';
  for (const s of series) { const sp = document.createElement('span'); const i = document.createElement('i'); i.className = 'ln'; i.style.background = COL_ESC[s.id]; sp.append(i, s.nombre); lg.append(sp); }
  const note = document.createElement('span'); note.textContent = 'Resultado acumulado a lo largo de 2027'; lg.append(note);
  el.append(lg);
  const meses = series[0].rows.map((r) => r.mes);
  const x = d3.scalePoint().domain(meses).range([m.l + 8, W - m.r - 8]);
  const vals = series.flatMap((s) => s.rows.map((r) => r.acumulado));
  const y = d3.scaleLinear().domain([Math.min(0, d3.min(vals)), Math.max(1, d3.max(vals))]).nice().range([H - m.b, m.t]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Resultado acumulado de 2027 por escenario');
  const kf = (v) => v === 0 ? '0' : (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('es-ES') + ' k' : String(v));
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(5)).join('text').attr('x', m.l - 8).attr('y', (v) => y(v) + 4).attr('text-anchor', 'end').text(kf).style('fill', 'var(--cds-text-secondary)').style('font-size', 'var(--cds-font-size-caption)');
  const narrow = (W - m.l - m.r) / 12 < 30;
  svg.append('g').selectAll('text').data(meses).join('text').attr('x', x).attr('y', H - 8).attr('text-anchor', 'middle').text((mm) => { const n = MES[+mm.slice(5) - 1]; return narrow ? n[0].toUpperCase() : n; }).style('fill', 'var(--cds-text-secondary)').style('font-size', 'var(--cds-font-size-caption)');
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--cds-chart-axis)');
  for (const s of series) {
    svg.append('path').datum(s.rows).attr('fill', 'none').attr('stroke-width', 2.5).style('stroke', COL_ESC[s.id]).attr('d', d3.line().x((d) => x(d.mes)).y((d) => y(d.acumulado)));
    svg.append('g').selectAll('circle').data(s.rows).join('circle').attr('cx', (d) => x(d.mes)).attr('cy', (d) => y(d.acumulado)).attr('r', 3).style('fill', COL_ESC[s.id]);
  }
  const tip = document.createElement('div'); tip.className = 'mv-tip'; tip.hidden = true; el.append(tip);
  const step = (W - m.l - m.r - 16) / 11;
  const show = (mes, ev) => {
    tip.replaceChildren();
    const t = document.createElement('b'); t.textContent = MES[+mes.slice(5) - 1] + ' 2027'; tip.append(t);
    for (const s of series) { const r = s.rows.find((q) => q.mes === mes); tip.append(document.createElement('br'), `${s.nombre}: ${eur(r.acumulado)}`); }
    tip.hidden = false;
    const box = el.getBoundingClientRect();
    tip.style.left = Math.max(0, Math.min(ev.clientX - box.left + 12, box.width - tip.offsetWidth)) + 'px';
    tip.style.top = Math.max(0, ev.clientY - box.top - tip.offsetHeight - 10) + 'px';
  };
  svg.append('g').selectAll('rect').data(meses).join('rect').attr('x', (mm) => x(mm) - step / 2).attr('width', step).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
    .on('pointermove', (ev, mm) => show(mm, ev)).on('pointerdown', (ev, mm) => show(mm, ev)).on('pointerleave', () => { tip.hidden = true; });
});

// ================= Módulos de Ingresos y Gastos =================
function parseMov(answer) { return parseRaw(answer).map((r) => ({...r, importe: Number(r.importe)})); }
dash.loader('movs_ing', {fn: ({answer}) => parseMov(answer)});
dash.loader('presup27', {fn: ({answer}) => parseMov(answer).map((r) => ({...r, mes: Number(r.mes), importe_2026: Number(r.importe_2026), importe_2027: Number(r.importe_2027)}))});
dash.loader('presup27_lim', {fn: ({answer}) => parseMov(answer).map((r) => ({mes: Number(r.mes), directos: Number(r.directos), ss: Number(r.ss)}))});
dash.loader('propiedades27', {fn: ({answer}) => parseMov(answer).map((r) => { const o = {nombre: String(r.nombre), nueva: r.nueva ? 1 : 0}; const ms = Array.isArray(r.meses) ? r.meses : []; for (let i = 0; i < 12; i++) o['m' + (i + 1)] = Number(ms[i]) || 0; return o; })});
const mvDB = async () => { if (window.MV_WEB) return window.MV_WEB.db(); throw new Error('solo-web'); };
function parseRows(answer) { return parseRaw(answer).map((r) => (r && r.data && typeof r.data === 'object' ? r.data : r)); }
dash.loader('cambios', {fn: ({answer}) => parseRows(answer)});
dash.loader('cats_extra', {fn: ({answer}) => parseRows(answer)});
dash.loader('presup_edit', {fn: ({answer}) => parseRows(answer)});
dash.loader('movs_gas', {fn: ({answer}) => parseMov(answer)});
dash.loader('movs27', {fn: ({answer}) => parseMov(answer)});
dash.loader('mov27_aj', {fn: ({answer}) => parseRows(answer)});

// ---- 2027: movimientos con tus ajustes (parte de la empresa, categoría, negocio) ----
const TIPO_AJ = [['ing', 'Ingreso de la empresa'], ['cob', 'Cobro de reserva (por repartir)'], ['gas', 'Gasto'], ['deu', 'Cuota de deuda'], ['pag', 'Pago a propietario o portal (no cuenta)'], ['tri', 'Traspaso entre cuentas (no cuenta)']];
dash.calc('mov27', {
  inputs: ['movs27', 'mov27_aj'],
  fn: (movs, ajs) => {
    const aj = {}; for (const a of ajs || []) if (a.id) aj[a.id] = a;
    return movs.map((r) => {
      const a = aj[r.id];
      const tipo = (a && a.tipo) || r.tipo || (r.importe >= 0 ? 'ing' : 'gas');
      const emp = a && a.importe_empresa !== undefined && a.importe_empresa !== null && a.importe_empresa !== '' ? Math.abs(Number(a.importe_empresa)) : Math.abs(r.importe);
      return {...r, original: r.importe, tipo, categoria: (a && a.categoria) || r.categoria, entidad: a && a.entidad !== undefined ? a.entidad : r.entidad, importe_emp: emp, ajustado: !!a, nota: (a && a.nota) || ''};
    });
  }
});
dash.calc('mov27_ing', {inputs: ['mov27'], fn: (rows) => rows.filter((r) => r.tipo === 'ing' || r.tipo === 'cob').map((r) => ({...r, importe: r.tipo === 'cob' ? r.original : r.importe_emp}))});
dash.calc('mov27_gas', {inputs: ['mov27'], fn: (rows) => rows.filter((r) => r.tipo === 'gas' || r.tipo === 'deu').map((r) => ({...r, importe: r.importe_emp}))});

const MODS = {ing: 'movs_ing', gas: 'movs_gas', ing27: 'mov27_ing', gas27: 'mov27_gas'};
const MODULOS = Object.keys(MODS);
const BASE = (p) => (p.startsWith('gas') ? 'gas' : 'ing');
const YEAR = (p) => (p.endsWith('27') ? '2027' : '2026');
const activo = (p) => { const f = F[p]; return !!(f.grupo || f.cat || f.prov || f.mes || f.q || f.banco || f.ent || f.rev || f.ver); };
const ENT_N = {vacacional: 'Vacacional', limpieza: 'Limpieza', mantenimiento: 'Mantenimiento', personal: 'Personal'};
const F = {};
function resetF(p) { F[p] = {q: '', mes: '', cat: '', grupo: '', prov: '', provAll: false, ver: false, banco: '', ent: '', tipo: BASE(p) === 'ing' ? 'ing' : '', rev: false, n: 60}; }
for (const p of MODULOS) resetF(p);
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

function cambios() {
  const g = dash.data('cambios'); const m = {};
  if (g.status === 'ok') for (const r of g.data) m[r.id] = r;
  return m;
}
const catKey = (p, r, cam) => (cam[r.id] ? cam[r.id].categoria : r.categoria) || 'Sin categoría';
const entKey = (r, cam) => (cam[r.id] ? cam[r.id].entidad : r.entidad) || '';
function rowsOf(p, skipCat, skipMes, skipProv) {
  const g = dash.data(MODS[p]);
  if (g.status !== 'ok') return [];
  const cam = cambios(); const f = F[p]; const top = p.endsWith('27') ? (ENT_OF[neg27()] || 'empresa') : (dash.params().entidad || 'empresa');
  const q = f.q.trim().toLowerCase();
  return g.data.filter((r) => {
    const e = entKey(r, cam);
    if (top === 'empresa' ? e === 'personal' : e !== top) return false;
    if (f.banco && r.banco !== f.banco) return false;
    if (f.ent && e !== f.ent) return false;
    if (f.tipo && r.tipo !== f.tipo) return false;
    if (f.rev && !r.revisar) return false;
    if (!skipMes && f.mes && r.fecha.slice(0, 7) !== f.mes) return false;
    if (!skipCat && f.cat && catKey(p, r, cam) !== f.cat) return false;
    if (!skipCat && !skipProv && f.prov && (r.proveedor || 'Sin identificar') !== f.prov) return false;
    if (!skipCat && f.grupo && (BASE(p) === 'ing' ? grupoDeI : grupoDe)(catKey(p, r, cam)).id !== f.grupo) return false;
    if (q && !(`${r.descripcion} ${catKey(p, r, cam)} ${r.banco} ${r.importe}`.toLowerCase().includes(q))) return false;
    return true;
  });
}
function catList(p) {
  const g = dash.data(MODS[p]); const s = new Set();
  if (g.status === 'ok') for (const r of g.data) s.add(r.categoria || 'Sin categoría');
  const x = dash.data('cats_extra');
  if (x.status === 'ok') for (const r of x.data) if (r.tipo === BASE(p)) s.add(r.nombre);
  const cam = cambios(); for (const k of Object.keys(cam)) if (cam[k].modulo === BASE(p)) s.add(cam[k].categoria);
  return [...s].sort((a, b) => a.localeCompare(b, 'es'));
}
function refresh(p) { for (const n of ['hero', 'grupos', 'subcats', 'chart', 'prov', 'provdet', 'lista', 'count', 'mes'].concat(BASE(p) === 'ing' ? ['tipo'] : [])) dash.draw(`${p}-${n}`); }

for (const el of document.querySelectorAll('[data-q]')) el.oninput = () => { const p = el.dataset.q; F[p].q = el.value; F[p].n = 60; refresh(p); };
for (const el of document.querySelectorAll('[data-f]')) el.onchange = () => {
  const p = el.dataset.p; F[p][el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; F[p].n = 60; refresh(p);
};
for (const el of document.querySelectorAll('[data-more]')) el.onclick = () => { const p = el.dataset.more; F[p].n += 100; refresh(p); };
for (const el of document.querySelectorAll('[data-reset]')) el.onclick = () => {
  const p = el.dataset.reset; resetF(p);
  for (const c of document.querySelectorAll(`#mod-${p} [data-q]`)) c.value = '';
  for (const c of document.querySelectorAll(`#mod-${p} [data-f]`)) { if (c.type === 'checkbox') c.checked = false; else c.value = ''; }
  refresh(p);
};
for (const el of document.querySelectorAll('[data-newcat]')) el.onclick = async () => {
  const p = el.dataset.newcat; const inp = document.querySelector(`[data-newcat-in="${p}"]`);
  const nombre = inp.value.trim(); if (!nombre) return;
  let ok = true;
  try { const db = await mvDB(); await db.doc(`data/clasif/categorias/${BASE(p)}_${slug(nombre)}`).set({id: `${BASE(p)}_${slug(nombre)}`, tipo: BASE(p), nombre}); inp.value = ''; } catch { ok = false; }
  for (const n of document.querySelectorAll(`#mod-${p} .mv-unsaved`)) n.hidden = ok;
};
// pestañas
let NEG = 'emp';
let SUB = 'dash';
const NEG_HASH = {emp: 'prevision-2027', vac: 'prevision-vacacional', lim: 'prevision-limpieza', man: 'prevision-mantenimiento'};
const SUB_HASH = {dash: '', ing: '-ingresos', gas: '-gastos'};
function irA(tab, neg, sub, n27) {
  if (tab === 'prev' && neg) { NEG = neg; SUB = neg === 'emp' ? 'dash' : (sub || 'dash'); }
  if (['r27', 'ing27', 'gas27'].includes(tab) && n27 && n27 !== neg27()) { for (const p of ['ing27', 'gas27']) resetF(p); dash.setParams({neg27: n27}); }
  const N27 = neg27();
  for (const b of document.querySelectorAll('.mv-tab')) b.setAttribute('aria-pressed', String(b.dataset.tab === tab && (tab !== 'prev' || (b.dataset.neg === NEG && (b.dataset.sub || 'dash') === SUB)) && (!b.dataset.neg27 || b.dataset.neg27 === N27)));
  for (const s of document.querySelectorAll('[data-vista]')) s.hidden = s.dataset.vista !== tab;
  const grupo = {resumen: '2026', ing: '2026', gas: '2026', r27: '2027', ing27: '2027', gas27: '2027', prev: 'prev'}[tab];
  for (const s of document.querySelectorAll('[data-grupo]')) s.hidden = s.dataset.grupo !== grupo;
  for (const s of document.querySelectorAll('[data-biz]')) s.hidden = !(tab === 'prev' && NEG === s.dataset.biz);
  for (const b of document.querySelectorAll('.mv-tab[aria-expanded]')) b.setAttribute('aria-expanded', String(({resumen: '2026', r27: '2027', prev: 'prev'})[b.dataset.tab] === grupo));
  for (const b of document.querySelectorAll('.mv-tab[data-neg]:not([data-sub]):not([aria-expanded])')) b.classList.toggle('open', tab === 'prev' && NEG === b.dataset.neg);
  const en27 = ['r27', 'ing27', 'gas27'].includes(tab);
  for (const s of document.querySelectorAll('[data-biz27]')) s.hidden = !(en27 && N27 === s.dataset.biz27);
  for (const b of document.querySelectorAll('.mv-tab[data-tab="r27"][data-neg27]:not([aria-expanded])')) b.classList.toggle('open', en27 && N27 === b.dataset.neg27);
  for (const s of document.querySelectorAll('[data-pvall]')) s.hidden = tab !== 'prev' || NEG !== 'emp';
  for (const s of document.querySelectorAll('[data-pvbiz]')) s.hidden = tab !== 'prev' || NEG === 'emp' || s.dataset.pvbiz !== SUB;
  const N27H = {emp: '', vac: '-vacacional', lim: '-limpieza', man: '-mantenimiento'}[N27];
  const LINKS = {resumen: '2026', ing: '2026-ingresos', gas: '2026-gastos', r27: '2027' + N27H, ing27: '2027' + N27H + '-ingresos', gas27: '2027' + N27H + '-gastos'};
  try { dash.setLink(LINKS[tab] || (NEG_HASH[NEG] + (NEG === 'emp' ? '' : SUB_HASH[SUB]))); } catch {}
  dash.redrawAll();
  window.scrollTo({top: 0});
}
for (const b of document.querySelectorAll('.mv-tab')) b.onclick = () => irA(b.dataset.tab, b.dataset.neg, b.dataset.sub, b.dataset.neg27);
async function guardar(p, r, cat, ent) {
  const same = cat === (r.categoria || 'Sin categoría') && ent === (r.entidad || '');
  let ok = true;
  try {
    const db = await mvDB(); const ref = db.doc(`data/clasif/cambios/${r.id}`);
    if (same) await ref.delete();
    else await ref.set({id: r.id, modulo: BASE(p), categoria: cat, entidad: ent, antes_categoria: r.categoria || '', antes_entidad: r.entidad || '', fecha: r.fecha, banco: r.banco, importe: r.importe, tipo: r.tipo, descripcion: r.descripcion, en: new Date().toISOString()});
  } catch { ok = false; }
  for (const n of document.querySelectorAll(`#mod-${p} .mv-unsaved`)) n.hidden = ok;
}
function mkSelect(opts, value, onchange) {
  const s = document.createElement('select'); s.className = 'dash-select mv-rs';
  const vals = opts.map((o) => o[0]); if (!vals.includes(value)) opts = [[value, value], ...opts];
  for (const [v, l] of opts) s.add(new Option(l, v));
  s.value = value; s.onchange = () => onchange(s.value); return s;
}

for (const p of MODULOS) {
  dash.draw(`${p}-mes`, (el) => {
    const g = dash.data(MODS[p]); const ms = new Set();
    if (g.status === 'ok') for (const r of g.data) ms.add(r.fecha.slice(0, 7));
    el.replaceChildren(new Option('Todo el año', ''), ...[...ms].sort().map((m) => new Option(`${MES[+m.slice(5) - 1]} ${m.slice(0, 4)}`, m)));
    el.value = F[p].mes; el.onchange = () => { F[p].mes = el.value; F[p].n = 60; refresh(p); };
  });
  dash.draw(`${p}-count`, (el) => {
    const g = dash.data(MODS[p]);
    const more = document.querySelector(`[data-more="${p}"]`);
    if (g.status !== 'ok') { el.textContent = '—'; if (more) more.hidden = true; return; }
    if (!activo(p)) { el.textContent = ''; if (more) more.hidden = true; return; }
    const rows = rowsOf(p, false); const n = Math.min(F[p].n, rows.length);
    el.textContent = `Mostrando ${n} de ${rows.length} movimientos`;
    if (more) more.hidden = rows.length <= F[p].n;
  });
}

// ============ Gastos: versión visual ============
const GRUPOS = [
  {id: 'equipo', n: 'Equipo y nóminas', e: '👥', cats: ['Nóminas y finiquitos', 'Seguridad Social', 'Selección de personal (ofertas de empleo)', 'Servicios de autónoma (Dhita)']},
  {id: 'impuestos', n: 'Impuestos y gestoría', e: '🏛️', cats: ['Impuestos', 'Gestoría', 'Seguros']},
  {id: 'local', n: 'Nave y alquileres', e: '🏭', cats: ['Nave y lavandería', 'Alquiler Can Baldufa']},
  {id: 'software', n: 'Software y suscripciones', e: '💻', cats: ['Suscripciones y software', 'Suministros y software']},
  {id: 'material', n: 'Material y reparaciones', e: '🛠️', cats: ['Material, reparaciones y suministros']},
  {id: 'transporte', n: 'Transporte', e: '🚗', cats: ['Combustible y transporte']},
  {id: 'propietarios', n: 'Por cuenta de propietarios', e: '🏠', cats: ['Tasas NRUA (coste del servicio a propietarios)', 'Roturas y extras pagados por cuenta de propietarios', 'Consumo eléctrico Villa Lilly', 'Devoluciones y depósitos']},
  {id: 'deuda', n: 'Deuda y bancos', e: '🏦', cats: ['Cuotas y amortizaciones', 'Cuota préstamo Vivid', 'Comisiones Renta 4']},
  {id: 'otros', n: 'Otros y por revisar', e: '🧾', cats: []}
];
const GCOL = (i) => (dash.colors && dash.colors.length ? dash.colors[i % dash.colors.length] : 'var(--color-fg-muted)');
function grupoDe(cat) {
  let i = GRUPOS.findIndex((g) => g.cats.includes(cat)); if (i < 0) i = GRUPOS.length - 1;
  return {...GRUPOS[i], i, color: GCOL(i)};
}
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const limpia = (d) => String(d).replace(/\s*TRANSFERENCIAS MALLORCA VACACIONAL S\.L\.\s*/i, ' → ').replace(/\s+/g, ' ').trim();
const statusMsg = (el, g, txt) => {
  el.classList.toggle('dash-skeleton', g.status === 'loading');
  if (g.status === 'error') { el.textContent = txt; return true; }
  return g.status !== 'ok';
};
const nb27 = (p) => (p.endsWith('27') && neg27() !== 'emp' ? ' · ' + BIZ_N[neg27()] : '');
function heroDonut(p, el) {
  const isG = BASE(p) === 'gas'; const grp = isG ? grupoDe : grupoDeI; const f = F[p]; const Y = YEAR(p);
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (statusMsg(el, g, isG ? 'No se pudieron cargar los gastos.' : 'No se pudieron cargar los ingresos.')) return;
  const rows = rowsOf(p, false); const cam = cambios();
  const tot = rows.reduce((a, r) => a + r.importe, 0);
  const left = document.createElement('div');
  const l = document.createElement('p'); l.className = 'mv-label';
  l.textContent = isG ? (f.grupo || f.mes || f.cat ? 'Gastos con la selección' : 'Gastos de ' + Y + nb27(p)) : (f.grupo || f.mes || f.cat ? 'Ingresos con la selección' : (f.tipo === 'cob' ? 'Cobros de reservas ' + Y : f.tipo === 'ing' ? 'Ingresos propios de ' + Y : 'Todo lo cobrado en ' + Y) + nb27(p));
  const big = document.createElement('p'); big.className = 'big'; big.textContent = eur(tot);
  const sub = document.createElement('p'); sub.className = 'mv-sub';
  sub.textContent = isG ? `${rows.length} movimientos · incluye nóminas, impuestos, nave, software y cuotas de deuda` : (f.tipo === 'cob' ? `${rows.length} cobros · es dinero de los propietarios, no ingreso propio` : `${rows.length} movimientos · limpiezas, facturas, servicios a propietarios e inversiones`);
  const chips = document.createElement('div'); chips.className = 'chips';
  const rev = rows.filter((r) => r.revisar).length; const props = Object.values(cam).filter((c) => c.modulo === BASE(p)).length;
  for (const [txt, cls] of [[`${rev} por revisar`, rev ? 'warn' : ''], [`${props} cambios propuestos`, props ? 'warn' : '']]) { const c = document.createElement('span'); c.className = 'mv-chip ' + cls; c.textContent = txt; chips.append(c); }
  left.append(l, big, sub, chips);
  if (!g.data.length) left.append(pvmk('p', `Todavía no hay movimientos de ${Y}. Se irán añadiendo solos cada día desde Holded.`, 'mv-note'));
  const all = rowsOf(p, true); const m = new Map();
  for (const r of all) { const gr = grp(catKey(p, r, cam)); m.set(gr.id, {...gr, v: (m.get(gr.id)?.v || 0) + r.importe}); }
  const data = [...m.values()].filter((o) => o.v > 0).sort((a, b) => b.v - a.v);
  const S = 200; const svg = d3.select(document.createElementNS('http://www.w3.org/2000/svg', 'svg')).attr('viewBox', `0 0 ${S} ${S}`).attr('width', S).attr('height', S).attr('role', 'img').attr('aria-label', 'Reparto por grupo');
  const arc = d3.arc().innerRadius(60).outerRadius(92).padAngle(0.02).cornerRadius(4);
  const pie = d3.pie().value((d) => d.v).sort(null);
  svg.append('g').attr('transform', `translate(${S / 2},${S / 2})`).selectAll('path').data(pie(data)).join('path').attr('d', arc).style('fill', (d) => d.data.color).style('cursor', 'pointer')
    .style('opacity', (d) => (f.grupo && f.grupo !== d.data.id ? 0.3 : 1))
    .on('click', (ev, d) => { f.grupo = f.grupo === d.data.id ? '' : d.data.id; f.cat = ''; f.prov = ''; f.n = 60; refresh(p); })
    .append('title').text((d) => `${d.data.n}: ${eur(d.data.v)}`);
  svg.append('text').attr('x', S / 2).attr('y', S / 2 - 2).attr('text-anchor', 'middle').style('fill', 'var(--color-fg-muted)').style('font-size', '11px').text('por grupo');
  svg.append('text').attr('x', S / 2).attr('y', S / 2 + 16).attr('text-anchor', 'middle').style('fill', 'var(--color-fg)').style('font-size', '16px').style('font-weight', '600').text(eur(all.reduce((a, r) => a + r.importe, 0)));
  el.append(left, svg.node());
}
function grupoCards(p, el) {
  const grp = BASE(p) === 'gas' ? grupoDe : grupoDeI; const f = F[p];
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (statusMsg(el, g, 'No se pudieron cargar los movimientos.')) return;
  const rows = rowsOf(p, true); const cam = cambios(); const m = new Map();
  for (const r of rows) { const gr = grp(catKey(p, r, cam)); const o = m.get(gr.id) || {...gr, v: 0, cnt: 0}; o.v += r.importe; o.cnt += 1; m.set(gr.id, o); }
  const tot = [...m.values()].reduce((a, o) => a + o.v, 0) || 1;
  for (const o of [...m.values()].sort((a, b) => b.v - a.v)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mv-gc'; b.style.setProperty('--k', o.color); b.setAttribute('aria-pressed', String(f.grupo === o.id));
    const e = document.createElement('span'); e.className = 'e'; e.textContent = o.e;
    const n = document.createElement('span'); n.className = 'n'; n.textContent = o.n;
    const v = document.createElement('span'); v.className = 'v'; v.textContent = eur(o.v);
    const pc = document.createElement('span'); pc.className = 'p'; pc.textContent = `${Math.round(o.v / tot * 100)} % · ${o.cnt} mov.`;
    b.append(e, n, v, pc);
    b.onclick = () => { f.grupo = f.grupo === o.id ? '' : o.id; f.cat = ''; f.prov = ''; f.n = 60; refresh(p); };
    el.append(b);
  }
}
function subcats(p, el) {
  const grp = BASE(p) === 'gas' ? grupoDe : grupoDeI; const LIST = BASE(p) === 'gas' ? GRUPOS : GRUPOS_I; const f = F[p];
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (g.status !== 'ok' || !f.grupo) return;
  const rows = rowsOf(p, true); const cam = cambios(); const m = new Map();
  for (const r of rows) { const k = catKey(p, r, cam); if (grp(k).id !== f.grupo) continue; m.set(k, (m.get(k) || 0) + r.importe); }
  const gr = LIST.find((x) => x.id === f.grupo);
  const h = document.createElement('span'); h.className = 'mv-sub'; h.textContent = `${gr.e} ${gr.n}:`; el.append(h);
  for (const [k, v] of [...m.entries()].sort((a, b) => b[1] - a[1])) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mv-pill'; b.setAttribute('aria-pressed', String(f.cat === k)); b.textContent = `${k} · ${eur(v)}`;
    b.onclick = () => { f.cat = f.cat === k ? '' : k; f.n = 60; refresh(p); };
    el.append(b);
  }
  const x = document.createElement('button'); x.type = 'button'; x.className = 'mv-pill'; x.textContent = '✕ Ver todos los grupos';
  x.onclick = () => { f.grupo = ''; f.cat = ''; refresh(p); }; el.append(x);
}
function stackChart(p, el) {
  const grp = BASE(p) === 'gas' ? grupoDe : grupoDeI; const LIST = BASE(p) === 'gas' ? GRUPOS : GRUPOS_I; const f = F[p];
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (statusMsg(el, g, 'No se pudo dibujar el gráfico.')) return;
  const rows = rowsOf(p, true, true); const cam = cambios();
  const meses = [...new Set(g.data.map((r) => r.fecha.slice(0, 7)))].sort();
  const ids = LIST.map((x) => x.id);
  const byM = meses.map((mm) => { const o = {mes: mm}; for (const id of ids) o[id] = 0; for (const r of rows) if (r.fecha.slice(0, 7) === mm) o[grp(catKey(p, r, cam)).id] += Math.max(0, r.importe); return o; });
  const W = Math.max(280, el.clientWidth || 600), H = 240, mg = {l: 44, r: 8, t: 10, b: 24};
  const x = d3.scaleBand().domain(meses).range([mg.l, W - mg.r]).padding(0.25);
  const mx = d3.max(byM, (o) => ids.reduce((a, id) => a + o[id], 0)) || 1;
  const y = d3.scaleLinear().domain([0, mx * 1.05]).nice().range([H - mg.b, mg.t]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Importe mensual apilado por grupo');
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', mg.l - 6).attr('y', y).attr('dy', '0.32em').attr('text-anchor', 'end').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((v) => (v >= 1000 ? Math.round(v / 1000) + ' k' : v));
  svg.append('g').selectAll('text').data(meses).join('text').attr('x', (m) => x(m) + x.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((m) => MES[+m.slice(5) - 1]);
  const stack = d3.stack().keys(ids)(byM);
  stack.forEach((layer, li) => {
    svg.append('g').selectAll('rect').data(layer).join('rect').attr('x', (d) => x(d.data.mes)).attr('width', x.bandwidth()).attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1]))).attr('rx', 2)
      .style('fill', GCOL(li)).style('opacity', (d) => (f.mes && f.mes !== d.data.mes ? 0.35 : 1));
  });
  const tip = document.createElement('div'); tip.className = 'mv-tip'; tip.hidden = true; el.style.position = 'relative'; el.append(tip);
  svg.append('g').selectAll('rect').data(byM).join('rect').attr('x', (o) => x(o.mes) - 4).attr('width', x.bandwidth() + 8).attr('y', mg.t).attr('height', H - mg.t - mg.b).attr('fill', 'transparent').style('cursor', 'pointer')
    .on('pointermove', (ev, o) => { const tot = ids.reduce((a, id) => a + o[id], 0); tip.hidden = false; tip.textContent = `${MES_LARGO[+o.mes.slice(5) - 1]}: ${eur(tot)}`; const r = el.getBoundingClientRect(); tip.style.left = Math.min(W - 140, Math.max(0, ev.clientX - r.left + 8)) + 'px'; tip.style.top = Math.max(0, ev.clientY - r.top - 30) + 'px'; })
    .on('pointerleave', () => { tip.hidden = true; })
    .on('click', (ev, o) => { f.mes = f.mes === o.mes ? '' : o.mes; f.n = 60; refresh(p); });
}
function movList(p, el) {
  const isG = BASE(p) === 'gas'; const grp = isG ? grupoDe : grupoDeI; const f = F[p];
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (statusMsg(el, g, 'No se pudieron cargar los movimientos.')) return;
  if (!g.data.length) return;
  if (!activo(p)) {
    const d = document.createElement('p'); d.className = 'mv-empty'; d.textContent = `Elige arriba un grupo, un ${isG ? 'servicio' : 'cliente'} o un mes para ver sus movimientos, o búscalo por nombre.`;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mv-btn'; b.textContent = 'Ver todos los movimientos'; b.onclick = () => { f.ver = true; refresh(p); };
    el.append(d, b); return;
  }
  const rows = rowsOf(p, false); const cam = cambios();
  if (!rows.length) { const d = document.createElement('p'); d.className = 'mv-empty'; d.textContent = 'No hay movimientos con estos filtros.'; el.append(d); return; }
  const catOpts = catList(p).map((c) => [c, c]); const entOpts = Object.entries(ENT_N);
  const totM = {}; for (const r of rows) { const k = r.fecha.slice(0, 7); totM[k] = (totM[k] || 0) + r.importe; }
  let last = '';
  for (const r of rows.slice(0, f.n)) {
    const k = r.fecha.slice(0, 7);
    if (k !== last) {
      last = k; const h = document.createElement('div'); h.className = 'mv-gm';
      const a = document.createElement('span'); a.textContent = `${MES_LARGO[+k.slice(5) - 1]} ${k.slice(0, 4)}`.replace(/^./, (c) => c.toUpperCase());
      const b = document.createElement('span'); b.textContent = eur(totM[k]); h.append(a, b); el.append(h);
    }
    const c = cam[r.id]; const curCat = c ? c.categoria : (r.categoria || 'Sin categoría'); const curEnt = c ? c.entidad : (r.entidad || '');
    const gr = grp(curCat);
    const row = document.createElement('div'); row.className = 'mv-gr' + (c ? ' mv-chg' : ''); row.style.setProperty('--k', gr.color);
    const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = gr.e; ic.title = gr.n;
    const tx = document.createElement('div'); tx.className = 'tx';
    const t1 = document.createElement('div'); t1.className = 't1'; t1.textContent = limpia(r.descripcion);
    const t2 = document.createElement('div'); t2.className = 't2';
    const dt = document.createElement('span'); dt.textContent = fechaCorta(r.fecha);
    const bk = document.createElement('span'); bk.className = 'mv-chip'; bk.textContent = r.banco;
    t2.append(dt, bk);
    if (r.tipo === 'deu') { const x = document.createElement('span'); x.className = 'mv-chip'; x.textContent = 'cuota de deuda'; t2.append(x); }
    if (r.tipo === 'cob') { const x = document.createElement('span'); x.className = 'mv-chip'; x.textContent = 'cobro de reserva'; t2.append(x); }
    if (r.revisar) { const x = document.createElement('span'); x.className = 'mv-chip warn'; x.textContent = 'revisar'; t2.append(x); }
    tx.append(t1, t2);
    const am = document.createElement('div'); am.className = 'am'; am.textContent = eur2(r.importe); if (r.importe < 0) am.classList.add(isG ? 'mv-ok' : 'mv-neg');
    const ed = document.createElement('div'); ed.className = 'ed';
    const s1 = mkSelect(catOpts, curCat, (v) => guardar(p, r, v, s2.value));
    const s2 = mkSelect(entOpts, curEnt, (v) => guardar(p, r, s1.value, v));
    s1.setAttribute('aria-label', 'Categoría'); s2.setAttribute('aria-label', 'Negocio'); ed.append(s1, s2);
    row.append(ic, tx, am, ed); el.append(row);
  }
}
function provTable(p, el) {
  const isG = BASE(p) === 'gas'; const grp = isG ? grupoDe : grupoDeI; const f = F[p];
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (statusMsg(el, g, 'No se pudieron cargar los datos.')) return;
  const rows = rowsOf(p, false, true, true); const cam = cambios();
  const meses = [...new Set(g.data.map((r) => r.fecha.slice(0, 7)))].sort();
  const m = new Map();
  for (const r of rows) {
    const k = r.proveedor || 'Sin identificar';
    const o = m.get(k) || {k, tot: 0, n: 0, por: {}, cats: {}};
    o.tot += r.importe; o.n += 1; const mm = r.fecha.slice(0, 7); o.por[mm] = (o.por[mm] || 0) + r.importe;
    const c = catKey(p, r, cam); o.cats[c] = (o.cats[c] || 0) + 1; m.set(k, o);
  }
  const arr = [...m.values()].sort((a, b) => b.tot - a.tot);
  if (!arr.length) { el.textContent = 'No hay movimientos con estos filtros.'; return; }
  const LIM = 12; const vis = f.provAll ? arr : arr.slice(0, LIM);
  if (f.prov && !vis.some((o) => o.k === f.prov)) { const sel = arr.find((o) => o.k === f.prov); if (sel) vis.push(sel); }
  const mx = Math.max(1, ...arr.flatMap((o) => Object.values(o.por).map(Math.abs)));
  const tb = document.createElement('table'); tb.className = 'mv-pm';
  const hr = tb.createTHead().insertRow(); hr.append(document.createElement('th'));
  for (const mm of meses) { const th = document.createElement('th'); th.textContent = MES[+mm.slice(5) - 1]; hr.append(th); }
  const thT = document.createElement('th'); thT.textContent = 'Total'; hr.append(thT);
  const body = tb.createTBody();
  for (const o of vis) {
    const topCat = Object.entries(o.cats).sort((a, b) => b[1] - a[1])[0][0]; const gr = grp(topCat);
    const nMes = Object.values(o.por).filter((v) => Math.abs(v) > 0).length;
    const tr = body.insertRow(); const nm = tr.insertCell(); nm.className = 'nm';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pn'; b.setAttribute('aria-pressed', String(f.prov === o.k));
    const e = document.createElement('span'); e.textContent = gr.e; const t1 = document.createElement('span'); t1.className = 't'; t1.textContent = o.k; t1.title = o.k;
    b.append(e, t1); if (nMes >= 4) { const r = document.createElement('span'); r.textContent = '🔁'; r.title = 'Se repite casi cada mes'; b.append(r); }
    b.onclick = () => { f.prov = f.prov === o.k ? '' : o.k; f.mes = ''; f.n = 60; refresh(p); };
    nm.append(b);
    for (const mm of meses) {
      const td = tr.insertCell(); td.className = 'c'; const v = o.por[mm] || 0;
      if (!v) { td.textContent = '·'; td.style.color = 'var(--color-fg-muted)'; continue; }
      const cb = document.createElement('button'); cb.type = 'button'; cb.textContent = kfmt(v);
      cb.style.background = `color-mix(in srgb, ${gr.color} ${Math.round(12 + 60 * Math.sqrt(Math.abs(v) / mx))}%, transparent)`;
      cb.setAttribute('aria-pressed', String(f.prov === o.k && f.mes === mm)); cb.title = `${o.k} · ${MES_LARGO[+mm.slice(5) - 1]}: ${eur2(v)}`;
      cb.onclick = () => { const on = f.prov === o.k && f.mes === mm; f.prov = on ? '' : o.k; f.mes = on ? '' : mm; f.n = 60; refresh(p); };
      td.append(cb);
    }
    const tt = tr.insertCell(); tt.className = 'tt'; tt.textContent = eur(o.tot);
  }
  const sr = body.insertRow(); sr.className = 'sum'; const sn = sr.insertCell(); sn.textContent = f.provAll || arr.length <= LIM ? 'Total' : 'Total de todos'; sn.className = 'nm';
  for (const mm of meses) { const td = sr.insertCell(); td.className = 'c'; td.style.padding = '6px 2px'; td.textContent = kfmt(arr.reduce((a, o) => a + (o.por[mm] || 0), 0)); }
  const st = sr.insertCell(); st.className = 'tt'; st.textContent = eur(arr.reduce((a, o) => a + o.tot, 0));
  el.append(tb);
  if (arr.length > LIM) {
    const mb = document.createElement('button'); mb.type = 'button'; mb.className = 'mv-btn'; mb.style.marginTop = '10px';
    mb.textContent = f.provAll ? 'Ver solo los 12 mayores' : `Ver los ${arr.length}`;
    mb.onclick = () => { f.provAll = !f.provAll; dash.draw(`${p}-prov`); };
    el.append(mb);
  }
}
function provDet(p, el) {
  const isG = BASE(p) === 'gas'; const f = F[p];
  const g = dash.data(MODS[p]); el.replaceChildren();
  if (g.status !== 'ok' || !f.prov) { el.className = ''; return; }
  el.className = 'mv-card';
  const all = rowsOf(p, false, true, true).filter((r) => (r.proveedor || 'Sin identificar') === f.prov);
  const tot = all.reduce((a, r) => a + r.importe, 0); const meses = new Set(all.map((r) => r.fecha.slice(0, 7)));
  const wrap = document.createElement('div'); wrap.className = 'mv-pd';
  const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = f.prov;
  const mk = (b, s) => { const d = document.createElement('div'); d.className = 'st'; const x = document.createElement('b'); x.textContent = b; const y = document.createElement('span'); y.textContent = s; d.append(x, y); return d; };
  const u = isG ? 'pago' : 'cobro';
  wrap.append(nm, mk(eur2(tot), 'total del año'), mk(String(all.length), u + 's'), mk(eur2(tot / (all.length || 1)), 'media por ' + u), mk(eur2(tot / Math.max(1, meses.size)), `media por mes (${meses.size} meses con ${u})`));
  const x = document.createElement('button'); x.type = 'button'; x.className = 'mv-btn'; x.textContent = '✕ Quitar'; x.onclick = () => { f.prov = ''; f.mes = ''; refresh(p); };
  wrap.append(x); el.append(wrap);
}

const kfmt = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + 'k' : String(Math.round(v)));
const GRUPOS_I = [
  {id: 'limpieza', n: 'Limpieza y facturas', e: '🧹', cats: ['Facturas y limpiezas cobradas', 'Servicios de limpieza']},
  {id: 'nrua', n: 'Servicios a propietarios (NRUA y tasas)', e: '🏠', cats: ['Servicios puntuales a propietarios (NRUA y tasas)']},
  {id: 'inversion', n: 'Beneficio de inversiones', e: '📈', cats: ['Beneficio de inversiones']},
  {id: 'reservas', n: 'Cobros de reservas (dinero de propietarios)', e: '🏨', cats: ['Cobro de reservas', 'Cobros directos de huéspedes', 'Cobro de tasa turística (SumUp)']},
  {id: 'otros', n: 'Cashback y otros', e: '💸', cats: ['Cashback y otros']}
];
function grupoDeI(cat) {
  let i = GRUPOS_I.findIndex((g) => g.cats.includes(cat)); if (i < 0) i = GRUPOS_I.length - 1;
  return {...GRUPOS_I[i], i, color: GCOL(i)};
}
for (const p of MODULOS) {
  dash.draw(`${p}-hero`, (el) => heroDonut(p, el));
  dash.draw(`${p}-grupos`, (el) => grupoCards(p, el));
  dash.draw(`${p}-subcats`, (el) => subcats(p, el));
  dash.draw(`${p}-chart`, (el) => stackChart(p, el));
  dash.draw(`${p}-lista`, (el) => movList(p, el));
  dash.draw(`${p}-prov`, (el) => provTable(p, el));
  dash.draw(`${p}-provdet`, (el) => provDet(p, el));
}
for (const p of ['ing', 'ing27']) dash.draw(`${p}-tipo`, (el) => {
  el.replaceChildren();
  const h = document.createElement('span'); h.className = 'mv-sub'; h.textContent = 'Ver:'; el.append(h);
  for (const [v, l] of [['ing', 'Ingresos propios'], ['cob', 'Cobros de reservas (dinero de propietarios)'], ['', 'Todo junto']]) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mv-pill'; b.setAttribute('aria-pressed', String(F[p].tipo === v)); b.textContent = l;
    b.onclick = () => { F[p].tipo = v; F[p].grupo = ''; F[p].cat = ''; F[p].prov = ''; F[p].n = 60; refresh(p); };
    el.append(b);
  }
});

// ================= Previsión 2027: caja mes a mes =================
const PV0 = {g: 10, dm: 0, limp: 12.5, c: 0, mant: true, cleaner: true, lucia: true, pm: false, buffer: 10000, loan: 0, loanMes: 3, years: 5, rate: 8};
const PV = {...PV0};
function pvModel(P) {
  const bs = dash.data('base26'); const cj = dash.data('caja');
  if (bs.status !== 'ok' || !bs.data[0] || cj.status !== 'ok' || !cj.data[0]) return null;
  const B = bs.data[0]; const C = cj.data[0]; const SS = 1.32;
  const g = P.g / 100, cc = P.c / 100, rate = B.margen26 + P.dm / 100;
  const open = C.inicio27 - B.anticipos * (1 - B.margen26);
  const r = P.rate / 100 / 12, n = P.years * 12;
  const pmt = P.loan > 0 ? (r > 0 ? P.loan * r / (1 - Math.pow(1 + r, -n)) : P.loan / n) : 0;
  const rows = []; let cajaSin = open, caja = open;
  for (let i = 0; i < 12; i++) {
    const reservas = B.gross26 * (1 + g) * B.w[i];
    const propM = B.props && B.props.length ? B.props.reduce((a, p) => a + (Number(p.meses[i]) || 0), 0) : null;
    const margen = propM === null ? reservas * rate : propM * (1 + g - 0.10) * (rate / B.margen26) + 90000 * B.w[i];
    const limpExtra = P.cleaner ? 90000 * (P.limp / 100) * B.w[i] : 0;
    const recup = P.lucia ? 5000 / 12 : 0;
    const otros = B.ing26 / 12 + limpExtra + recup;
    const bruto = i === 2 ? 1000 : (i >= 3 && i <= 9 ? 2000 : (i >= 10 ? 1000 : 0));
    const cMant = P.mant ? bruto * SS : 0;
    const cLimp = P.cleaner && i >= 3 && i <= 9 ? 1650 * SS : 0;
    const cLucia = 0;
    const cPm = P.pm && i >= 3 ? 32000 / 12 : 0;
    const equipo = cMant + cLimp + cLucia + cPm;
    const mantIng = cMant;
    const gastos = B.costs27[i] * (1 + cc + 0.25 * (g - 0.10));
    const neto = margen + otros + mantIng - gastos - equipo;
    const mes = i + 1;
    const prest = (P.loan > 0 && mes === P.loanMes ? P.loan : 0) - (P.loan > 0 && mes > P.loanMes && mes <= P.loanMes + n ? pmt : 0);
    cajaSin += neto; caja += neto + prest;
    const fct = B.costs27[i] ? gastos / B.costs27[i] : 1;
    const limB = ((B.limDir ? B.limDir[i] : 0) + (B.limSS ? B.limSS[i] : 0)) * fct;
    const limIng = 90000 * B.w[i] + limpExtra;
    const limCost = limB + cLimp;
    const vacIng = margen - 90000 * B.w[i] + B.ing26 / 12 + recup;
    const vacCost = gastos - limB + cPm + cLucia;
    const neg = {vacIng, vacCost, limIng, limCost, manIng: mantIng, manCost: cMant, fct, vacMargen: margen - 90000 * B.w[i], recup, limBase: 90000 * B.w[i], limExtra: limpExtra, cPm, cLimNew: cLimp, limSSX: (B.limSS ? B.limSS[i] : 0) * fct};
    rows.push({i, mes: MES[i], reservas, margen, otros, mantIng, gastos, equipo, neto, prest, cajaSin, caja, neg});
  }
  try {
    const part = {P, B, rows}; const adj = Array(12).fill(0);
    for (const k of ['vac', 'lim', 'man']) {
      const D = pvBiz(part, k);
      for (let i = 0; i < 12; i++) {
        const nI = D.ingM[i], nC = D.gasM[i];
        adj[i] += (nI - nC) - (rows[i].neg[k + 'Ing'] - rows[i].neg[k + 'Cost']);
        rows[i].neg[k + 'Ing'] = nI; rows[i].neg[k + 'Cost'] = nC;
      }
    }
    let cs = open, cc2 = open;
    for (let i = 0; i < 12; i++) { const r = rows[i]; r.ajuste = Math.abs(adj[i]) < 0.5 ? 0 : adj[i]; r.neto += r.ajuste; cs += r.neto; cc2 += r.neto + r.prest; r.cajaSin = cs; r.caja = cc2; }
  } catch (e) { console.error(e); for (const r of rows) r.ajuste = 0; }
  // Dinero en el banco: los huéspedes pagan antes de la estancia (no reembolsables al reservar, reembolsables 30 días antes).
  // Se reparte lo que deja cada reserva según cuándo entró de verdad el dinero en 2026 (cobros menos pagos a propietarios).
  const nb = B.cash26 || []; const nbT = nb.reduce((a, b) => a + b, 0);
  const Rst = rows.map((r) => (r.neg.vacMargen || 0) + (r.neg.limBase || 0) + (r.neg.limExtra || 0));
  const Rtot = Rst.reduce((a, b) => a + b, 0);
  let bk = C.inicio27, bkc = C.inicio27;
  for (let i = 0; i < 12; i++) {
    const r = rows[i]; const cob = nbT > 0 && nb.length === 12 ? Rtot * nb[i] / nbT : Rst[i];
    r.adelanto = cob - Rst[i]; bk += r.neto + r.adelanto; bkc += r.neto + r.adelanto + r.prest; r.banco = bk; r.bancoCon = bkc;
  }
  const minBk = rows.reduce((a, x) => (x.banco < a.banco ? x : a), rows[0]);
  const needBk = Math.max(0, P.buffer - minBk.banco);
  const minSin = rows.reduce((a, x) => (x.cajaSin < a.cajaSin ? x : a), rows[0]);
  const minCon = rows.reduce((a, x) => (x.caja < a.caja ? x : a), rows[0]);
  const total = rows.reduce((a, x) => a + x.neto, 0);
  const need = Math.max(0, P.buffer - minSin.cajaSin);
  const firstLow = rows.find((x) => x.cajaSin < P.buffer);
  return {rows, open, minSin, minCon, total, need, rec: Math.ceil(need / 5000) * 5000, firstLow, pmt, B, P,
    banco0: C.inicio27, bancoHoy: C.saldo_bancos, pend: C.pendiente_dic, pendTxt: C.pendiente_txt, minBk, needBk, recBk: Math.ceil(needBk / 5000) * 5000};
}
const pvPct = new Intl.NumberFormat('es-ES', {maximumFractionDigits: 1});
dash.draw('pv-verdict', (el) => {
  el.replaceChildren();
  const bs = dash.data('base26');
  el.classList.toggle('dash-skeleton', bs.status === 'loading');
  const m = pvModel(PV); if (!m) { if (bs.status === 'error') el.textContent = 'No se pudo calcular la previsión.'; return; }
  const low = m.minBk; const needs = low.banco < PV.buffer;
  const col = !needs ? 'var(--color-ok)' : (low.banco < 0 ? 'var(--color-bad)' : 'var(--color-warn)');
  el.style.setProperty('--k', col);
  const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = !needs ? '✅ No hace falta préstamo' : (low.banco < 0 ? '⚠️ El banco quedaría en negativo' : '🟡 Banco justo');
  const hd = document.createElement('p'); hd.className = 'hd';
  hd.textContent = !needs ? `En el banco nunca bajarás de ${eur(low.banco)} (${MES_LARGO[low.i]}).` : `Haría falta un préstamo de unos ${eur(m.recBk)} para llegar bien a ${MES_LARGO[low.i]}.`;
  const tx = document.createElement('p'); tx.className = 'tx';
  const b = (s) => { const x = document.createElement('b'); x.textContent = s; return x; };
  tx.append('Cuenta que los huéspedes pagan antes de llegar (las no reembolsables al reservar y las reembolsables 30 días antes). ');
  if (m.pend > 0) tx.append('Hoy hay ', b(eur(m.bancoHoy)), ' en el banco y faltan por pagar unos ', b(eur(m.pend)), ` de diciembre (${m.pendTxt}): 2027 empezaría con `, b(eur(m.banco0)), '. ');
  else tx.append('2027 empieza con ', b(eur(m.banco0)), ' en el banco. ');
  tx.append('Ojo: parte de ese dinero es de propietarios. Sin él, tu caja propia llegaría a ', b(eur(m.minSin.cajaSin)), ` en ${MES_LARGO[m.minSin.i]}. `);
  tx.append('El resultado del año sería de ', b(eur(m.total)), '.');
  const kp = document.createElement('div'); kp.className = 'pv-kp';
  const mk = (a, v, s, c) => { const d = document.createElement('div'); d.style.setProperty('--k', c); const x = document.createElement('span'); x.textContent = a; const y = document.createElement('b'); y.textContent = v; const z = document.createElement('span'); z.textContent = s; d.append(x, y, z); kp.append(d); };
  mk('Banco, punto más bajo', eur(low.banco), MES_LARGO[low.i], col);
  mk('Banco a 31 de diciembre', eur(m.rows[11].banco), 'con cobros anticipados', m.rows[11].banco >= 0 ? 'var(--color-ok)' : 'var(--color-bad)');
  mk('Caja propia a 31 de diciembre', eur(m.rows[11].cajaSin), 'sin dinero de propietarios', m.rows[11].cajaSin >= 0 ? 'var(--color-ok)' : 'var(--color-bad)');
  mk('Resultado de 2027', eur(m.total), 'antes de préstamos', m.total >= 0 ? 'var(--color-ok)' : 'var(--color-bad)');
  el.append(tag, hd, tx, kp);
});
dash.draw('pv-chart', (el) => {
  el.replaceChildren();
  const bs = dash.data('base26'); el.classList.toggle('dash-skeleton', bs.status === 'loading');
  const m = pvModel(PV); if (!m) return;
  const W = Math.max(300, el.clientWidth || 640), H = 300, mg = {l: 48, r: 10, t: 14, b: 26};
  const vals = m.rows.flatMap((x) => [x.cajaSin, x.banco, x.neto, 0, PV.buffer]);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const y = d3.scaleLinear().domain([lo - (hi - lo) * 0.05, hi + (hi - lo) * 0.05]).nice().range([H - mg.b, mg.t]);
  const x = d3.scaleBand().domain(m.rows.map((r) => r.mes)).range([mg.l, W - mg.r]).padding(0.25);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Caja propia mes a mes en 2027');
  const [d0] = y.domain();
  if (d0 < 0) svg.append('rect').attr('x', mg.l).attr('width', W - mg.l - mg.r).attr('y', y(0)).attr('height', y(d0) - y(0)).style('fill', 'var(--color-bad)').style('opacity', 0.08);
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(5)).join('text').attr('x', mg.l - 6).attr('y', y).attr('dy', '0.32em').attr('text-anchor', 'end').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((v) => (Math.abs(v) >= 1000 ? Math.round(v / 1000) + ' k' : v));
  svg.append('g').selectAll('text').data(m.rows).join('text').attr('x', (r) => x(r.mes) + x.bandwidth() / 2).attr('y', H - 8).attr('text-anchor', 'middle').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((r) => r.mes);
  svg.append('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--color-fg-muted)');
  if (PV.buffer > 0) {
    svg.append('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y(PV.buffer)).attr('y2', y(PV.buffer)).style('stroke', 'var(--color-warn)').attr('stroke-dasharray', '5 4');
    svg.append('text').attr('x', W - mg.r).attr('y', y(PV.buffer) - 4).attr('text-anchor', 'end').style('fill', 'var(--color-warn)').style('font-size', '11px').text('colchón mínimo');
  }
  svg.append('g').selectAll('rect').data(m.rows).join('rect').attr('x', (r) => x(r.mes)).attr('width', x.bandwidth()).attr('y', (r) => y(Math.max(0, r.neto))).attr('height', (r) => Math.abs(y(r.neto) - y(0))).attr('rx', 3).style('fill', (r) => (r.neto >= 0 ? 'var(--color-ok)' : 'var(--color-bad)')).style('opacity', 0.45);
  const line = (key) => d3.line().x((r) => x(r.mes) + x.bandwidth() / 2).y((r) => y(r[key]));
  svg.append('path').datum(m.rows).attr('fill', 'none').attr('stroke-width', 3).style('stroke', dash.colors[0]).attr('d', line('banco'));
  svg.append('g').selectAll('circle').data(m.rows).join('circle').attr('cx', (r) => x(r.mes) + x.bandwidth() / 2).attr('cy', (r) => y(r.banco)).attr('r', 3.5).style('fill', dash.colors[0]);
  svg.append('path').datum(m.rows).attr('fill', 'none').attr('stroke-width', 2).attr('stroke-dasharray', '6 4').style('stroke', 'var(--color-fg)').attr('d', line('cajaSin'));
  svg.append('g').selectAll('circle').data(m.rows).join('circle').attr('cx', (r) => x(r.mes) + x.bandwidth() / 2).attr('cy', (r) => y(r.cajaSin)).attr('r', 3.5).style('fill', (r) => (r.cajaSin < PV.buffer ? (r.cajaSin < 0 ? 'var(--color-bad)' : 'var(--color-warn)') : 'var(--color-fg)'));
  const lg = document.createElement('div'); lg.className = 'lg'; lg.style.marginTop = '6px';
  for (const [c, txt] of [[dash.colors[0], 'Dinero en el banco'], ['var(--color-fg)', 'Caja propia (sin dinero de propietarios, discontinua)'], ['var(--color-ok)', 'Mes con ganancia'], ['var(--color-bad)', 'Mes con pérdida']]) { const s = document.createElement('span'); const i = document.createElement('i'); i.style.background = c; s.append(i, txt); lg.append(s); }
  const tip = document.createElement('div'); tip.className = 'mv-tip'; tip.hidden = true; el.style.position = 'relative';
  svg.append('g').selectAll('rect').data(m.rows).join('rect').attr('x', (r) => x(r.mes) - 3).attr('width', x.bandwidth() + 6).attr('y', mg.t).attr('height', H - mg.t - mg.b).attr('fill', 'transparent')
    .on('pointermove', (ev, r) => { tip.hidden = false; tip.textContent = `${MES_LARGO[r.i]}: ${r.neto >= 0 ? '+' : ''}${eur(r.neto)} · banco ${eur(r.banco)} · caja propia ${eur(r.cajaSin)}`; const b = el.getBoundingClientRect(); tip.style.left = Math.min(W - 230, Math.max(0, ev.clientX - b.left + 8)) + 'px'; tip.style.top = Math.max(0, ev.clientY - b.top - 34) + 'px'; })
    .on('pointerleave', () => { tip.hidden = true; });
  el.append(lg, tip);
});
dash.draw('pv-tabla', (el) => {
  el.replaceChildren();
  const m = pvModel(PV); if (!m) return;
  const tb = document.createElement('table'); tb.className = 'mv-pm';
  const hr = tb.createTHead().insertRow(); hr.append(document.createElement('th'));
  for (const r of m.rows) { const th = document.createElement('th'); th.textContent = r.mes; hr.append(th); }
  const thT = document.createElement('th'); thT.textContent = 'Año'; hr.append(thT);
  const body = tb.createTBody();
  const line = (label, key, opts = {}) => {
    const tr = body.insertRow(); if (opts.sum) tr.className = 'sum';
    const nm = tr.insertCell(); nm.className = 'nm'; nm.textContent = label;
    let tot = 0;
    for (const r of m.rows) { const v = (opts.sign || 1) * r[key]; tot += v; const td = tr.insertCell(); td.className = 'c' + (v < 0 && opts.color ? ' neg' : ''); td.textContent = Math.abs(v) < 0.5 ? '·' : kfmt(v); if (opts.bold) td.classList.add('cj'); }
    const tt = tr.insertCell(); tt.className = 'tt'; tt.textContent = opts.noTotal ? '' : eur(tot);
  };
  line('Reservas cobradas', 'reservas', {});
  line('Lo que se queda la empresa', 'margen');
  line('Otros ingresos', 'otros');
  line('Mantenimiento (cubre su coste)', 'mantIng');
  line('Gastos', 'gastos', {sign: -1, color: true});
  line('Equipo nuevo', 'equipo', {sign: -1, color: true});
  if (m.rows.some((r) => r.ajuste)) line('Cambios a mano (partidas editadas o añadidas)', 'ajuste', {color: true});
  line('Neto del mes', 'neto', {sum: true, color: true, bold: true});
  line('Cobros por adelantado (+) / estancias ya cobradas (−)', 'adelanto', {color: true});
  line('Dinero en el banco a final de mes', 'banco', {sum: true, color: true, bold: true, noTotal: true});
  const tr = body.insertRow(); tr.className = 'sum'; const nm = tr.insertCell(); nm.className = 'nm'; nm.textContent = 'Caja propia a final de mes';
  for (const r of m.rows) { const v = r.cajaSin; const td = tr.insertCell(); td.className = 'c cj' + (v < 0 ? ' neg' : ''); td.textContent = kfmt(v); td.style.background = v < 0 ? 'color-mix(in srgb, var(--color-bad) 14%, transparent)' : (v < PV.buffer ? 'color-mix(in srgb, var(--color-warn) 16%, transparent)' : 'color-mix(in srgb, var(--color-ok) 14%, transparent)'); td.style.borderRadius = '6px'; td.style.padding = '6px 2px'; }
  tr.insertCell();
  el.append(tb);
});
dash.draw('pv-palancas', (el) => {
  el.replaceChildren();
  const base = pvModel(PV); if (!base) return;
  const test = (label, sub, patch) => {
    const m = pvModel({...PV, ...patch}); const d = m.total - base.total;
    const c = document.createElement('div'); const b = document.createElement('b'); b.textContent = `${d >= 0 ? '+' : '−'}${eur(Math.abs(d))}`; b.style.color = d >= 0 ? 'var(--color-ok)' : 'var(--color-bad)';
    const l = document.createElement('div'); l.textContent = label; const s = document.createElement('span'); s.textContent = sub; c.append(b, l, s); el.append(c);
  };
  test('+1 % de reservas', 'al año', {g: PV.g + 1});
  test('+1 punto de margen', 'por reserva cobrada', {dm: PV.dm + 1});
  test('−1 % de costes', 'sobre los gastos', {c: PV.c - 1});
  test(PV.pm ? 'Sin el property manager extra' : 'Con un property manager extra', 'efecto en el año', {pm: !PV.pm});
  test('Sin Lucia a jornada completa', 'efecto en el año', {lucia: !PV.lucia});
});

dash.draw('pv-presup', (el) => {
  el.replaceChildren();
  const g = dash.data('presup27x'); if (g.status !== 'ok') return;
  const rows = g.data || [];
  const by = new Map();
  for (const r of rows) { const k = r.proveedor; const o = by.get(k) || {p: k, a: 0, b: 0}; o.a += r.importe_2026; o.b += r.importe_2027; by.set(k, o); }
  const list = [...by.values()].sort((x, y) => Math.max(y.a, y.b) - Math.max(x.a, x.b));
  const ta = list.reduce((s, x) => s + x.a, 0), tb = list.reduce((s, x) => s + x.b, 0);
  const tbl = document.createElement('table'); tbl.className = 'mv-t';
  const hd = document.createElement('tr');
  for (const h of ['Proveedor', '2026', '2027', 'Cambio']) { const c = document.createElement('th'); c.textContent = h; if (h !== 'Proveedor') c.className = 'r'; hd.append(c); }
  const th = document.createElement('thead'); th.append(hd); tbl.append(th);
  const tb2 = document.createElement('tbody');
  const add = (n, a, b, bold) => {
    const tr = document.createElement('tr');
    const c0 = document.createElement('td');
    if (bold) { c0.textContent = n; c0.style.fontWeight = '700'; }
    else { const al = (peEdits('gas')[n] || {}).alias; const pb = pvmk('button', null, 'pe-pen'); pb.type = 'button'; pb.title = 'Cambiar los importes de 2027'; pb.append(al || n, ' ✏️'); if (peEdits('gas')[n]) pb.append(pvmk('span', 'cambiado', 'mv-chip warn')); pb.onclick = () => peOpen({etipo: 'gas', ename: n, n: al || n}, ['pv-presup']); c0.append(pb); }
    const c1 = document.createElement('td'); c1.className = 'r'; c1.textContent = eur(a);
    const c2 = document.createElement('td'); c2.className = 'r'; c2.textContent = b === 0 ? 'Sin gasto' : eur(b);
    const c3 = document.createElement('td'); c3.className = 'r'; const dlt = b - a; c3.textContent = (dlt > 0 ? '+' : dlt < 0 ? '−' : '') + eur(Math.abs(dlt));
    c3.style.color = dlt > 0.5 ? 'var(--color-bad)' : dlt < -0.5 ? 'var(--color-ok)' : '';
    if (bold) for (const c of [c1, c2, c3]) c.style.fontWeight = '700';
    tr.append(c0, c1, c2, c3); tb2.append(tr);
    if (!bold && PE.key === 'gas|' + n) { const er = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 4; td.append(peEditor(['pv-presup'])); er.append(td); tb2.append(er); }
  };
  add('Total costes', ta, tb, true);
  for (const x of list) add(x.p, x.a, x.b, false);
  tbl.append(tb2); el.append(tbl);
});

dash.draw('pv-neg', (el) => {
  el.replaceChildren();
  const m = pvModel(PV); if (!m) return;
  const NAMES = {vac: 'Vacacional', lim: 'Limpieza', man: 'Mantenimiento'};
  const sum = (key) => m.rows.reduce((a, r) => a + r.neg[key], 0);
  const mk = (tag, txt, cls) => { const e = document.createElement(tag); e.textContent = txt; if (cls) e.className = cls; return e; };
  const colorRes = (c, v) => { c.style.color = v > 0.5 ? 'var(--color-ok)' : v < -0.5 ? 'var(--color-bad)' : ''; };
  const tbl = document.createElement('table'); tbl.className = 'mv-t';
  const tb = document.createElement('tbody');
  const hr = tbl.createTHead().insertRow();
  for (const h of ['Negocio', 'Ingresos 2027', 'Costes 2027', 'Resultado 2027']) hr.append(mk('th', h, h === 'Negocio' ? '' : 'r'));
  let ti = 0, tc = 0;
  for (const k of ['vac', 'lim', 'man']) {
    const i = sum(k + 'Ing'), c = sum(k + 'Cost'); ti += i; tc += c;
    const tr = tb.insertRow(); tr.append(mk('td', NAMES[k]), mk('td', eur(i), 'r'), mk('td', eur(c), 'r'));
    const rc = mk('td', eur(i - c), 'r'); colorRes(rc, i - c); tr.append(rc);
  }
  const tr = tb.insertRow(); const t0 = mk('td', 'Total empresa'); t0.style.fontWeight = '700';
  const t1 = mk('td', eur(ti), 'r'), t2 = mk('td', eur(tc), 'r'), t3 = mk('td', eur(ti - tc), 'r');
  for (const c of [t1, t2, t3]) c.style.fontWeight = '700';
  colorRes(t3, ti - tc); tr.append(t0, t1, t2, t3);
  tbl.append(tb); el.append(tbl);
  el.append(mk('p', 'Elige un negocio en el menú de la izquierda para ver sus ingresos y gastos detallados. Los costes comunes van a Vacacional.', 'pv-neg-note'));
});
const BIZ_N = {vac: 'Vacacional', lim: 'Limpieza', man: 'Mantenimiento'};
const SUB_N = {dash: '', ing: ' · Ingresos', gas: ' · Gastos'};
dash.draw('pv-title', (el) => {
  el.textContent = NEG === 'emp' ? 'Previsión 2027: caja mes a mes' : `Previsión 2027 · ${BIZ_N[NEG]}${SUB_N[SUB]}`;
});
dash.draw('pv-sub', (el) => {
  el.textContent = NEG === 'emp'
    ? 'Cuánto dinero propio habrá cada mes y si hará falta un préstamo.'
    : SUB === 'ing' ? 'Todos los ingresos de este negocio en 2027, partida por partida y mes a mes.'
    : SUB === 'gas' ? 'Todos los gastos de este negocio en 2027, partida por partida y mes a mes.'
    : 'Los totales de este negocio en 2027: ingresos, gastos, resultado y lo que más pesa.';
});

// ---- Detalle de cada negocio ----
const LIM_PROV = ['Margarita Crespi Rayo', 'Jajaira Marilyn Riera Miguez', 'Sandra Maria Ceballos Osorno', 'Claudia Maria Ceballos Osorno', 'Reserva avería nave (Ifontgas)', 'Alcampo'];
const GV = {ing: true, gas: false};
const pvmk = (tag, txt, cls) => { const e = document.createElement(tag); if (txt !== undefined && txt !== null) e.textContent = txt; if (cls) e.className = cls; return e; };
const pvSign = (v) => (v < -0.5 ? '−' : '') + eur(Math.abs(v));

// ---- Editar números a mano ----
const PE = {key: '', line: null, vals: [], name: '', msg: ''};
function peAll() {
  const o = {gas: {}, prop: {}, linea: {}, nuevo: {}}; const g = dash.data('presup_edit');
  if (g.status === 'ok') for (const r of g.data) { const t = r.tipo || 'gas'; if (t === 'nuevo') { if (r.id) o.nuevo[r.id] = r; } else if (o[t] && r.nombre) o[t][r.nombre] = r; }
  return o;
}
function peEdits(tipo) { return peAll()[tipo] || {}; }
const peKey = (l) => l.etipo + '|' + l.ename;
function peOrig(tipo, n) {
  const v = Array(12).fill(0);
  if (tipo === 'gas') { const g = dash.data('presup27'); if (g.status === 'ok') for (const r of g.data) if (r.proveedor === n) v[r.mes - 1] += r.importe_2027; }
  else { const g = dash.data('propiedades27'); const r = g.status === 'ok' ? g.data.find((x) => x.nombre === n) : null; if (r) for (let i = 0; i < 12; i++) v[i] = Number(r['m' + (i + 1)]) || 0; }
  return v;
}
function peOpen(l, names) {
  const key = peKey(l);
  if (PE.key === key) PE.key = '';
  else {
    PE.key = key; PE.line = l; let v;
    if (l.etipo === 'gas' || l.etipo === 'prop') { const e = peEdits(l.etipo)[l.ename]; v = e ? Array.from({length: 12}, (_, i) => Number(e['m' + (i + 1)]) || 0) : peOrig(l.etipo, l.ename); }
    else v = (l.vals || Array(12).fill(0)).slice();
    PE.vals = v.map((x) => Math.round(x * 100) / 100); PE.name = l.n || '';
  }
  PE.msg = '';
  for (const x of names) dash.draw(x);
}
function peNew(neg, clase, names) { peOpen({etipo: 'nuevo', ename: 'nuevo_' + Date.now().toString(36), n: '', vals: Array(12).fill(0), neg, clase, isNew: true}, names); }
function peEditor(names) {
  const l = PE.line; const t = l.etipo;
  const id = t === 'nuevo' ? l.ename : t + '_' + slug(l.ename);
  const redraw = () => { for (const x of names) dash.draw(x); };
  const sumA = (a) => a.reduce((s, v) => s + v, 0);
  const E = peAll();
  const ed = t === 'nuevo' ? !l.isNew : !!(E[t] && E[t][l.ename]);
  const orig = t === 'gas' || t === 'prop' ? peOrig(t, l.ename) : (t === 'linea' ? (l.origVals || l.vals) : null);
  const origName = t === 'linea' ? l.ename.split('|').slice(2).join('|') : l.ename;
  const esIng = t === 'prop' || (t === 'linea' ? l.ename.split('|')[1] === 'ing' : t === 'nuevo' ? l.clase === 'ing' : false);
  const box = pvmk('div', null, 'mv-card pe-box');
  box.append(pvmk('p', l.isNew ? `➕ Nuevo ${l.clase === 'ing' ? 'ingreso' : 'gasto'} de ${BIZ_N[l.neg]} en 2027` : `✏️ ${esIng ? 'Ingreso' : 'Gasto'} de 2027 · ${l.n}`, 'mv-h'));
  box.append(pvmk('p', `${orig ? `Importe original: ${eur(sumA(orig))} al año.` : 'Partida añadida a mano.'}${ed && t !== 'nuevo' ? ' Ahora mismo usa un cambio guardado.' : ''} Cambia el nombre o el importe de cada mes y pulsa Guardar.`, 'mv-sub'));
  const nl = pvmk('label'); nl.style.cssText = 'display:grid;gap:4px;margin-top:10px;font-size:var(--cds-font-size-caption);color:var(--color-fg-muted)';
  const ni = pvmk('input', null, 'mv-q'); ni.type = 'text'; ni.value = PE.name; ni.placeholder = 'Nombre de la partida'; ni.oninput = () => { PE.name = ni.value; };
  nl.append(pvmk('span', 'Nombre'), ni);
  box.append(nl);
  const q = pvmk('div', null, 'mv-newcat'); q.style.marginTop = '10px';
  const qi = pvmk('input', null, 'mv-q'); qi.type = 'number'; qi.step = 'any'; qi.placeholder = 'Mismo importe cada mes (€)'; qi.setAttribute('aria-label', 'Mismo importe cada mes');
  const qb = pvmk('button', 'Poner en los 12 meses', 'mv-btn'); qb.type = 'button';
  qb.onclick = () => { if (qi.value === '' || !Number.isFinite(Number(qi.value))) return; const v = Number(qi.value); PE.vals = PE.vals.map(() => v); redraw(); };
  const zb = pvmk('button', 'Todo a 0 €', 'mv-btn'); zb.type = 'button'; zb.onclick = () => { PE.vals = PE.vals.map(() => 0); redraw(); };
  q.append(qi, qb, zb);
  const tot = pvmk('p', '', 'mv-label');
  const upd = () => { tot.textContent = `Total del año con estos importes: ${eur(sumA(PE.vals))}${orig ? ` (antes ${eur(sumA(orig))})` : ''}`; };
  const grid = pvmk('div', null, 'pe-grid');
  MES.forEach((mm, i) => {
    const lb = pvmk('label'); const inp = pvmk('input', null, 'mv-q'); inp.type = 'number'; inp.step = 'any'; inp.value = String(PE.vals[i]); inp.setAttribute('aria-label', MES_LARGO[i]);
    inp.oninput = () => { PE.vals[i] = Number(inp.value) || 0; upd(); };
    lb.append(pvmk('span', MES_LARGO[i]), inp); grid.append(lb);
  });
  upd();
  const bt = pvmk('div', null, 'mv-subs');
  const sv = pvmk('button', 'Guardar', 'mv-btn mv-primary'); sv.type = 'button';
  sv.onclick = async () => {
    const nm = PE.name.trim();
    if (!nm) { PE.msg = 'Escribe un nombre para la partida.'; redraw(); return; }
    sv.disabled = true; sv.textContent = 'Guardando…';
    const doc = {id, tipo: t, en: new Date().toISOString()}; PE.vals.forEach((v, i) => { doc['m' + (i + 1)] = v; });
    if (t === 'nuevo') { doc.neg = l.neg; doc.clase = l.clase; doc.nombre = nm; }
    else { doc.nombre = l.ename; if (nm !== origName) doc.alias = nm; }
    try { const db = await mvDB(); await db.doc(`data/presup/cambios/${id}`).set(doc); PE.key = ''; } catch { PE.msg = 'No se pudo guardar. Revisa la conexión y vuelve a intentarlo.'; }
    redraw();
  };
  bt.append(sv);
  if (ed) {
    const rv = pvmk('button', t === 'nuevo' ? 'Eliminar esta partida' : 'Volver al original', 'mv-btn'); rv.type = 'button';
    rv.onclick = async () => { try { const db = await mvDB(); await db.doc(`data/presup/cambios/${id}`).delete(); PE.key = ''; } catch { PE.msg = 'No se pudo deshacer el cambio.'; } redraw(); };
    bt.append(rv);
  }
  const cl = pvmk('button', 'Cerrar sin guardar', 'mv-btn'); cl.type = 'button'; cl.onclick = () => { PE.key = ''; redraw(); };
  bt.append(cl);
  box.append(q, grid, tot, bt);
  if (PE.msg) box.append(pvmk('p', PE.msg, 'mv-note'));
  return box;
}
function pvBiz(m, k) {
  const P = m.P; const fct = m.rows[0].neg.fct;
  const ps = dash.data('presup27x'); const prow = ps.status === 'ok' ? ps.data : [];
  const byP = new Map();
  for (const r of prow) {
    const o = byP.get(r.proveedor) || {n: r.proveedor, cats: {}, vals: Array(12).fill(0), v26: 0};
    o.vals[r.mes - 1] += r.importe_2027 * fct; o.v26 += r.importe_2026;
    o.cats[r.categoria] = (o.cats[r.categoria] || 0) + Math.abs(r.importe_2027) + Math.abs(r.importe_2026);
    byP.set(r.proveedor, o);
  }
  const catOf = (o) => (Object.entries(o.cats).sort((a, b) => b[1] - a[1])[0] || [''])[0];
  const line = (n, vals, cat, v26) => ({n, vals, cat, v26, tot: vals.reduce((a, b) => a + b, 0)});
  const gas = [], ing = [];
  if (k === 'vac') {
    for (const o of byP.values()) {
      if (LIM_PROV.includes(o.n)) continue;
      if (o.n === 'Seguridad Social (TGSS)') gas.push(line('Seguridad Social (sin la parte de limpieza)', o.vals.map((v, i) => v - m.rows[i].neg.limSSX), catOf(o), null));
      else gas.push(line(o.n, o.vals, catOf(o), o.v26));
    }
    if (P.pm) gas.push(line('Property manager extra', m.rows.map((r) => r.neg.cPm), 'Equipo nuevo', null));
    ing.push(line(m.B.props && m.B.props.length ? 'Ingresos de las propiedades' : 'Lo que se queda de las reservas (sin limpieza)', m.rows.map((r) => r.neg.vacMargen), 'Reservas', null));
    for (const c of m.B.ingCat || []) ing.push(line(c.c, m.rows.map(() => c.v / 12), 'Media mensual de 2026', c.v));
    if (P.lucia) ing.push(line('Recuperación de Lucia', m.rows.map((r) => r.neg.recup), 'Equipo', null));
  } else if (k === 'lim') {
    for (const n of LIM_PROV) { const o = byP.get(n); if (o) gas.push(line(n, o.vals, catOf(o), o.v26)); }
    gas.push(line('Seguridad Social (parte de limpieza)', m.rows.map((r) => r.neg.limSSX), 'Seguridad Social', null));
    if (P.cleaner) gas.push(line('Empleada nueva de limpieza (con Seguridad Social)', m.rows.map((r) => r.neg.cLimNew), 'Equipo nuevo', null));
    ing.push(line('Limpieza facturada (según 2026)', m.rows.map((r) => r.neg.limBase), 'Limpieza', null));
    if (P.cleaner && P.limp) ing.push(line('Aumento de limpieza facturada', m.rows.map((r) => r.neg.limExtra), 'Limpieza', null));
  } else {
    gas.push(line('Empleado de mantenimiento (sueldo + Seguridad Social)', m.rows.map((r) => r.neg.manCost), 'Equipo nuevo', null));
    ing.push(line('Servicios de mantenimiento (cubren el coste del empleado)', m.rows.map((r) => r.neg.manIng), 'Servicios', null));
  }
  const E = peAll();
  const mv = (e) => Array.from({length: 12}, (_, i) => Number(e['m' + (i + 1)]) || 0);
  const tag = (arr, clase) => {
    for (const l of arr) {
      if (l.cat === 'Reservas') continue;
      if (clase === 'gas' && l.v26 !== null && l.v26 !== undefined) { l.etipo = 'gas'; l.ename = l.n; const e = E.gas[l.n]; if (e && e.alias) l.n = e.alias; continue; }
      l.etipo = 'linea'; l.ename = k + '|' + clase + '|' + l.n; l.origVals = l.vals.slice();
      const e = E.linea[l.ename];
      if (e) { l.vals = mv(e); l.tot = l.vals.reduce((a, b) => a + b, 0); if (e.alias) l.n = e.alias; l.edited = true; }
    }
  };
  tag(ing, 'ing'); tag(gas, 'gas');
  for (const e of Object.values(E.nuevo)) {
    if (e.neg !== k) continue;
    const l = line(e.nombre || 'Nueva partida', mv(e), 'Añadida a mano', null); l.etipo = 'nuevo'; l.ename = e.id; l.clase = e.clase; l.neg = e.neg;
    (e.clase === 'gas' ? gas : ing).push(l);
  }
  const byTot = (a, b) => Math.abs(b.tot) - Math.abs(a.tot);
  gas.sort(byTot); ing.sort(byTot);
  const props = k === 'vac' ? (m.B.props || []).map((p) => { const l = line(p.nombre, p.meses, 'Propiedad', null); l.etipo = 'prop'; l.ename = p.nombre; const e = E.prop[p.nombre]; if (e && e.alias) l.n = e.alias; return l; }).sort(byTot) : null;
  const sumM = (ls) => m.rows.map((r, i) => ls.reduce((a, l) => a + l.vals[i], 0));
  const ingM = sumM(ing), gasM = sumM(gas);
  return {ing, gas, props, ingM, gasM, resM: ingM.map((v, i) => v - gasM[i])};
}
function pvBars(host, ing, gas, res) {
  const W = Math.max(300, host.clientWidth || 640), H = 280, mg = {l: 48, r: 10, t: 12, b: 26};
  const cI = dash.colors[0], cG = dash.colors[1];
  const lg = pvmk('div', null, 'lg');
  for (const [c, t, ln] of [[cI, 'Ingresos', 0], [cG, 'Gastos', 0], ['var(--color-fg)', 'Resultado acumulado', 1]]) { const s = pvmk('span'); const i = pvmk('i'); i.style.background = c; if (ln) i.className = 'ln'; s.append(i, t); lg.append(s); }
  host.append(lg);
  let acc = 0; const accs = res.map((v) => (acc += v));
  const vals = [...ing, ...gas, ...accs, 0];
  const y = d3.scaleLinear().domain([Math.min(...vals), Math.max(1, ...vals)]).nice().range([H - mg.b, mg.t]);
  const x0 = d3.scaleBand().domain(MES).range([mg.l, W - mg.r]).padding(0.2);
  const x1 = d3.scaleBand().domain(['i', 'g']).range([0, x0.bandwidth()]).padding(0.08);
  const svg = d3.select(host).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Ingresos, gastos y resultado acumulado mes a mes');
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(5)).join('text').attr('x', mg.l - 6).attr('y', y).attr('dy', '0.32em').attr('text-anchor', 'end').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((v) => (Math.abs(v) >= 1000 ? Math.round(v / 1000) + ' k' : v));
  svg.append('g').selectAll('text').data(MES).join('text').attr('x', (mm) => x0(mm) + x0.bandwidth() / 2).attr('y', H - 8).attr('text-anchor', 'middle').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((mm) => mm);
  svg.append('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--color-fg-muted)');
  const bars = (arr, key, col) => svg.append('g').selectAll('rect').data(arr).join('rect').attr('x', (v, i) => x0(MES[i]) + x1(key)).attr('width', x1.bandwidth()).attr('y', (v) => Math.min(y(v), y(0))).attr('height', (v) => Math.abs(y(v) - y(0))).attr('rx', 2).style('fill', col);
  bars(ing, 'i', cI); bars(gas, 'g', cG);
  const cx = (v, i) => x0(MES[i]) + x0.bandwidth() / 2;
  svg.append('path').datum(accs).attr('fill', 'none').attr('stroke-width', 2.5).style('stroke', 'var(--color-fg)').attr('d', d3.line().x(cx).y((v) => y(v)));
  svg.append('g').selectAll('circle').data(accs).join('circle').attr('cx', cx).attr('cy', (v) => y(v)).attr('r', 3).style('fill', 'var(--color-fg)');
  const tip = pvmk('div', null, 'mv-tip'); tip.hidden = true; host.style.position = 'relative'; host.append(tip);
  svg.append('g').selectAll('rect').data(MES).join('rect').attr('x', (mm) => x0(mm) - 4).attr('width', x0.step()).attr('y', mg.t).attr('height', H - mg.t - mg.b).attr('fill', 'transparent')
    .on('pointermove', (ev, mm) => { const i = MES.indexOf(mm); tip.hidden = false; tip.textContent = `${MES_LARGO[i]}: ingresos ${eur(ing[i])} · gastos ${eur(gas[i])} · resultado ${pvSign(res[i])}`; const b = host.getBoundingClientRect(); tip.style.left = Math.min(Math.max(0, W - 330), Math.max(0, ev.clientX - b.left + 8)) + 'px'; tip.style.top = Math.max(0, ev.clientY - b.top - 34) + 'px'; })
    .on('pointerleave', () => { tip.hidden = true; });
}
function pvTopList(title, lines, col) {
  const box = pvmk('div'); box.append(pvmk('p', title, 'mv-label'));
  const top = lines.slice(0, 5); const mx = Math.max(1, ...top.map((l) => Math.abs(l.tot)));
  const list = pvmk('div', null, 'mv-cats');
  for (const l of top) {
    const row = pvmk('div', null, 'mv-cat'); const nm = pvmk('span', l.n, 'nm'); nm.title = l.n;
    const vl = pvmk('span', eur(l.tot), 'vl'); const tr = pvmk('span', null, 'tr'); const i = pvmk('i'); i.style.width = Math.max(1, Math.abs(l.tot) / mx * 100) + '%'; i.style.background = col; tr.append(i);
    row.append(nm, vl, tr); list.append(row);
  }
  box.append(list); return box;
}
dash.draw('pv-dash', (el) => {
  el.replaceChildren();
  if (NEG === 'emp') return;
  const m = pvModel(PV); if (!m) return;
  const D = pvBiz(m, NEG);
  const ti = D.ingM.reduce((a, b) => a + b, 0), tg = D.gasM.reduce((a, b) => a + b, 0), tr = ti - tg;
  const best = D.resM.reduce((a, v, i) => (v > D.resM[a] ? i : a), 0), worst = D.resM.reduce((a, v, i) => (v < D.resM[a] ? i : a), 0);
  const kp = pvmk('div', null, 'mv-kpis');
  const mkk = (lab, val, sub, c, neg) => { const d = pvmk('div', null, 'mv-kpi'); d.style.setProperty('--k', c); const v = pvmk('div', val, 'mv-kv'); if (neg) v.classList.add('mv-neg'); d.append(pvmk('p', lab, 'mv-label'), v, pvmk('p', sub, 'mv-ks')); kp.append(d); };
  mkk('Ingresos 2027', eur(ti), `${eur(ti / 12)} de media al mes`, 'var(--color-ok)');
  mkk('Gastos 2027', eur(tg), `${eur(tg / 12)} de media al mes`, 'var(--color-bad)');
  mkk('Resultado 2027', pvSign(tr), ti ? `${pvPct.format(tr / ti * 100)} % de los ingresos` : 'Sin ingresos', tr >= 0 ? 'var(--color-ok)' : 'var(--color-bad)', tr < 0);
  mkk('Mejor mes', MES_LARGO[best], pvSign(D.resM[best]), 'var(--color-ok)');
  mkk('Peor mes', MES_LARGO[worst], pvSign(D.resM[worst]), 'var(--color-bad)', D.resM[worst] < 0);
  el.append(kp);
  const c1 = pvmk('div', null, 'mv-card'); c1.append(pvmk('p', `${BIZ_N[NEG]}: ingresos y gastos de cada mes (barras) y resultado acumulado (línea)`, 'mv-label'));
  const ch = pvmk('div', null, 'mv-chart'); c1.append(ch); el.append(c1); pvBars(ch, D.ingM, D.gasM, D.resM);
  const c2 = pvmk('div', null, 'mv-card'); const g2 = pvmk('div'); g2.style.cssText = 'display:grid;gap:var(--cds-gap-lg);grid-template-columns:repeat(auto-fit,minmax(280px,1fr))';
  g2.append(pvTopList('De dónde vienen los ingresos (5 mayores)', D.ing, 'var(--color-ok)'), pvTopList('En qué se van los gastos (5 mayores)', D.gas, 'var(--color-bad)'));
  c2.append(g2);
  const bt = pvmk('div', null, 'mv-subs'); bt.style.marginTop = '12px';
  for (const [s, t] of [['ing', 'Ver los ingresos detallados →'], ['gas', 'Ver los gastos detallados →']]) { const b = pvmk('button', t, 'mv-btn'); b.type = 'button'; b.onclick = () => irA('prev', NEG, s); bt.append(b); }
  c2.append(bt); el.append(c2);
  const c3 = pvmk('div', null, 'mv-card mv-wrap');
  const tb = pvmk('table', null, 'mv-pm'); const hr = tb.createTHead().insertRow(); hr.append(pvmk('th', BIZ_N[NEG]));
  for (const x of MES) hr.append(pvmk('th', x)); hr.append(pvmk('th', 'Año'));
  const body = tb.createTBody(); let acc = 0;
  const addRow = (label, arr, opts = {}) => {
    const r = body.insertRow(); if (opts.sum) r.className = 'sum'; const n = r.insertCell(); n.className = 'nm'; n.textContent = label;
    for (const v of arr) { const td = r.insertCell(); td.className = 'c' + (opts.color && v < -0.5 ? ' neg' : ''); td.textContent = Math.abs(v) < 0.5 ? '·' : kfmt(v); if (opts.bold) td.classList.add('cj'); }
    const t = r.insertCell(); t.className = 'tt'; t.textContent = opts.noTotal ? '' : eur(arr.reduce((a, b) => a + b, 0));
  };
  addRow('Ingresos', D.ingM); addRow('Gastos', D.gasM); addRow('Resultado del mes', D.resM, {sum: true, color: true, bold: true});
  addRow('Resultado acumulado', D.resM.map((v) => (acc += v)), {color: true, noTotal: true});
  c3.append(tb); el.append(c3);
});
function pvDetailView(el, which) {
  el.replaceChildren();
  if (NEG === 'emp') return;
  const m = pvModel(PV); if (!m) return;
  const D = pvBiz(m, NEG); const isIng = which === 'ing';
  const byProp = isIng && NEG === 'vac' && !!(D.props && D.props.length);
  const lines = byProp ? D.props.concat(D.ing.filter((l) => l.cat !== 'Reservas')).sort((a, b) => Math.abs(b.tot) - Math.abs(a.tot)) : (isIng ? D.ing : D.gas);
  const hasV26 = lines.some((l) => l.v26 !== null && l.v26 !== undefined);
  const col = isIng ? 'var(--color-ok)' : 'var(--color-bad)';
  const tot = lines.reduce((a, l) => a + l.tot, 0); const totM = m.rows.map((r, i) => lines.reduce((a, l) => a + l.vals[i], 0));
  const hi = totM.reduce((a, v, i) => (v > totM[a] ? i : a), 0), lo = totM.reduce((a, v, i) => (v < totM[a] ? i : a), 0);
  const hero = pvmk('div', null, 'mv-card'); const hl = pvmk('div');
  hl.append(pvmk('p', byProp ? `Ingresos de Vacacional en 2027 (${D.props.length} propiedades y otros ingresos)` : `${isIng ? 'Ingresos' : 'Gastos'} de ${BIZ_N[NEG]} en 2027`, 'mv-label'), pvmk('p', eur(tot), 'mv-big'));
  hl.append(pvmk('p', `${lines.length} partidas · ${eur(tot / 12)} de media al mes · mes más alto: ${MES_LARGO[hi]} (${eur(totM[hi])}) · mes más bajo: ${MES_LARGO[lo]} (${eur(totM[lo])})`, 'mv-sub'));
  const cmp = lines.filter((l) => l.v26 !== null && l.v26 !== undefined);
  if (cmp.length) { const a = cmp.reduce((s, l) => s + l.v26, 0), b = cmp.reduce((s, l) => s + l.tot, 0); hl.append(pvmk('p', `En las partidas que ya existían en 2026: ${eur(a)} en 2026 → ${eur(b)} en 2027 (${b - a >= 0 ? '+' : '−'}${eur(Math.abs(b - a))}).`, 'mv-sub')); }
  hero.append(hl); el.append(hero);
  const top = lines.slice(0, 5); const rest = lines.slice(5);
  const series = top.map((l) => ({n: l.n, vals: l.vals.map((v) => Math.max(0, v))}));
  if (rest.length) series.push({n: 'Resto de partidas', vals: m.rows.map((r, i) => rest.reduce((a, l) => a + Math.max(0, l.vals[i]), 0))});
  const cc = pvmk('div', null, 'mv-card'); cc.append(pvmk('p', `${isIng ? 'Ingresos' : 'Gastos'} de cada mes, por partidas`, 'mv-label'));
  const host = pvmk('div', null, 'mv-chart'); cc.append(host); el.append(cc);
  const W = Math.max(300, host.clientWidth || 640), H = 260, mg = {l: 48, r: 10, t: 10, b: 26};
  const lg = pvmk('div', null, 'lg'); series.forEach((s, i) => { const sp = pvmk('span'); const d = pvmk('i'); d.style.background = GCOL(i); sp.append(d, s.n); lg.append(sp); }); host.append(lg);
  const rowsD = m.rows.map((r, i) => { const o = {mes: MES[i]}; series.forEach((s, j) => { o['s' + j] = s.vals[i]; }); return o; });
  const keys = series.map((s, j) => 's' + j);
  const st = d3.stack().keys(keys)(rowsD);
  const mx = d3.max(rowsD, (o) => keys.reduce((a, k) => a + o[k], 0)) || 1;
  const y = d3.scaleLinear().domain([0, mx * 1.05]).nice().range([H - mg.b, mg.t]);
  const x = d3.scaleBand().domain(MES).range([mg.l, W - mg.r]).padding(0.25);
  const svg = d3.select(host).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Importes mensuales apilados por partida');
  svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', mg.l - 6).attr('y', y).attr('dy', '0.32em').attr('text-anchor', 'end').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((v) => (v >= 1000 ? Math.round(v / 1000) + ' k' : v));
  svg.append('g').selectAll('text').data(MES).join('text').attr('x', (mm) => x(mm) + x.bandwidth() / 2).attr('y', H - 8).attr('text-anchor', 'middle').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((mm) => mm);
  st.forEach((layer, li) => svg.append('g').selectAll('rect').data(layer).join('rect').attr('x', (d) => x(d.data.mes)).attr('width', x.bandwidth()).attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1]))).attr('rx', 2).style('fill', GCOL(li)));
  const tip = pvmk('div', null, 'mv-tip'); tip.hidden = true; host.style.position = 'relative'; host.append(tip);
  svg.append('g').selectAll('rect').data(MES).join('rect').attr('x', (mm) => x(mm) - 4).attr('width', x.bandwidth() + 8).attr('y', mg.t).attr('height', H - mg.t - mg.b).attr('fill', 'transparent')
    .on('pointermove', (ev, mm) => { const i = MES.indexOf(mm); tip.hidden = false; tip.textContent = `${MES_LARGO[i]}: ${eur(totM[i])}`; const b = host.getBoundingClientRect(); tip.style.left = Math.min(Math.max(0, W - 150), Math.max(0, ev.clientX - b.left + 8)) + 'px'; tip.style.top = Math.max(0, ev.clientY - b.top - 30) + 'px'; })
    .on('pointerleave', () => { tip.hidden = true; });
  const card = pvmk('div', null, 'mv-card mv-wrap');
  card.append(pvmk('p', `Cada partida, mes a mes${GV[which] || lines.length <= 15 ? '' : ' (las 15 mayores)'} · pulsa ✏️ en un nombre para cambiar su nombre o sus importes`, 'mv-label'));
  const addB = pvmk('button', isIng ? '+ Añadir un nuevo ingreso' : '+ Añadir un nuevo gasto', 'mv-btn'); addB.type = 'button'; addB.style.margin = '4px 0 10px'; addB.style.fontWeight = '600';
  addB.onclick = () => peNew(NEG, which, ['pv-' + which]); card.append(addB);
  if (PE.key && PE.line && PE.line.isNew && PE.line.neg === NEG && PE.line.clase === which) card.append(peEditor(['pv-' + which]));
  const vis = GV[which] ? lines : lines.slice(0, 15);
  const tb = pvmk('table', null, 'mv-pm'); const hr = tb.createTHead().insertRow(); hr.append(pvmk('th', byProp ? 'Propiedad / partida' : 'Partida'));
  for (const mm of MES) hr.append(pvmk('th', mm));
  for (const h of (hasV26 ? ['Total 2027', '2026', 'Peso'] : ['Total 2027', 'Peso'])) hr.append(pvmk('th', h));
  const body = tb.createTBody(); const mxv = Math.max(1, ...lines.flatMap((l) => l.vals.map(Math.abs)));
  for (const l of vis) {
    const r = body.insertRow(); const n = r.insertCell(); n.className = 'nm';
    const etipo = l.etipo || '';
    n.title = `${l.n} · ${l.cat}`;
    if (etipo) { const pb = pvmk('button', null, 'pn'); pb.type = 'button'; pb.title = 'Cambiar el nombre o los importes de 2027'; pb.append(pvmk('span', l.n, 't'), pvmk('span', '✏️')); const chg = l.edited || etipo === 'nuevo' || (etipo !== 'linea' && peEdits(etipo)[l.ename]); if (chg) pb.append(pvmk('span', etipo === 'nuevo' ? 'nueva' : 'cambiado', 'mv-chip warn')); pb.onclick = () => peOpen(l, ['pv-' + which]); n.append(pb); }
    else n.append(pvmk('span', l.n, 't'));
    for (const v of l.vals) {
      const td = r.insertCell(); td.className = 'c';
      if (Math.abs(v) < 0.5) { td.textContent = '·'; td.style.color = 'var(--color-fg-muted)'; continue; }
      td.textContent = kfmt(v); td.style.background = `color-mix(in srgb, ${col} ${Math.round(10 + 55 * Math.sqrt(Math.abs(v) / mxv))}%, transparent)`; td.style.borderRadius = '6px';
    }
    const tt = r.insertCell(); tt.className = 'tt'; tt.textContent = eur(l.tot);
    if (hasV26) { const t26 = r.insertCell(); t26.className = 'tt'; t26.textContent = l.v26 === null || l.v26 === undefined ? '—' : eur(l.v26); t26.style.color = 'var(--color-fg-muted)'; }
    const pc = r.insertCell(); pc.className = 'tt'; pc.textContent = tot ? `${Math.round(l.tot / tot * 100)} %` : '';
    if (etipo && PE.key === peKey(l)) { const er = body.insertRow(); const td = er.insertCell(); td.colSpan = 16; td.style.padding = '8px 0'; td.append(peEditor(['pv-' + which])); }
  }
  const sr = body.insertRow(); sr.className = 'sum'; const sn = sr.insertCell(); sn.className = 'nm'; sn.textContent = 'Total';
  for (const v of totM) { const td = sr.insertCell(); td.className = 'c'; td.style.padding = '6px 2px'; td.textContent = kfmt(v); }
  const st2 = sr.insertCell(); st2.className = 'tt'; st2.textContent = eur(tot); if (hasV26) sr.insertCell(); sr.insertCell();
  card.append(tb);
  if (lines.length > 15) { const b = pvmk('button', GV[which] ? 'Ver solo las 15 mayores' : `Ver las ${lines.length} partidas`, 'mv-btn'); b.type = 'button'; b.style.marginTop = '10px'; b.onclick = () => { GV[which] = !GV[which]; dash.draw('pv-' + which); }; card.append(b); }
  el.append(card);
  if (!lines.length) el.append(pvmk('p', 'Este negocio no tiene partidas todavía.', 'mv-empty'));
}
dash.draw('pv-ing', (el) => pvDetailView(el, 'ing'));
dash.draw('pv-gas', (el) => pvDetailView(el, 'gas'));

// ---- 2027: lista de transacciones editables ----
const TX = {id: '', n: 40, q: '', solo: ''};
const TIPO_TXT = Object.fromEntries(TIPO_AJ);
function txEditor(r, redraw) {
  const box = pvmk('div', null, 'tx-ed');
  const st = {tipo: r.tipo, emp: r.importe_emp, cat: r.categoria, ent: r.entidad || '', nota: r.nota};
  const orig = Math.abs(r.original);
  box.append(pvmk('p', `Importe original del banco: ${eur2(r.original)} · ${fechaCorta(r.fecha)} · ${r.banco}`, 'mv-sub'));
  const row1 = pvmk('div', null, 'rw');
  const lab = (t, el) => { const l = pvmk('label'); l.append(pvmk('span', t), el); return l; };
  const sT = document.createElement('select'); sT.className = 'dash-select';
  for (const [v, l] of TIPO_AJ) sT.add(new Option(l, v)); sT.value = st.tipo;
  const iE = pvmk('input', null, 'mv-q'); iE.type = 'number'; iE.step = 'any'; iE.min = '0'; iE.value = String(Math.round(st.emp * 100) / 100); iE.style.maxWidth = '150px';
  const split = pvmk('p', '', 'split');
  const upd = () => {
    const e = Number(iE.value) || 0; st.emp = e;
    const cuenta = ['ing', 'gas', 'deu'].includes(st.tipo);
    iE.disabled = !cuenta && st.tipo !== 'cob';
    split.textContent = st.tipo === 'cob' ? 'Indica la parte de la empresa y elige «Ingreso de la empresa» para que cuente. Mientras sea «Cobro de reserva», queda por repartir y no cuenta.'
      : !cuenta ? 'Este movimiento no cuenta en los números de la empresa.'
      : `De ${eur2(orig)}, ${st.tipo === 'ing' ? 'la empresa se queda' : 'la empresa paga'} ${eur2(e)}` + (orig - e > 0.005 ? ` · el resto (${eur2(orig - e)}) no es de la empresa y no cuenta.` : '.');
  };
  sT.onchange = () => { st.tipo = sT.value; upd(); };
  iE.oninput = upd;
  row1.append(lab('Qué es', sT), lab('Parte de la empresa (€)', iE));
  const row2 = pvmk('div', null, 'rw');
  const cats = [...new Set([...catList('ing27'), ...catList('gas27'), st.cat])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const sC = mkSelect(cats.map((c) => [c, c]), st.cat, (v) => { st.cat = v; });
  const sE = mkSelect([['', 'Sin negocio'], ...Object.entries(ENT_N)], st.ent, (v) => { st.ent = v; });
  const iN = pvmk('input', null, 'mv-q'); iN.type = 'text'; iN.placeholder = 'Nota (opcional)'; iN.value = st.nota; iN.oninput = () => { st.nota = iN.value; };
  row2.append(lab('Categoría', sC), lab('Negocio', sE), lab('Nota', iN));
  const bt = pvmk('div', null, 'mv-subs'); const msg = pvmk('p', '', 'mv-sub');
  const sv = pvmk('button', 'Guardar', 'mv-btn mv-primary'); sv.type = 'button';
  sv.onclick = async () => {
    sv.disabled = true; sv.textContent = 'Guardando…';
    const doc = {id: r.id, tipo: st.tipo, importe_empresa: Math.abs(Number(iE.value) || 0), categoria: st.cat, entidad: st.ent, nota: st.nota.trim(), original: r.original, fecha: r.fecha, banco: r.banco, descripcion: r.descripcion, en: new Date().toISOString()};
    try { const db = await mvDB(); await db.doc(`data/mov27/ajustes/${r.id}`).set(doc); TX.id = ''; redraw(); } catch { sv.disabled = false; sv.textContent = 'Guardar'; msg.textContent = 'No se pudo guardar. Revisa la conexión.'; msg.className = 'mv-sub err'; }
  };
  bt.append(sv);
  if (r.ajustado) { const rv = pvmk('button', 'Quitar el ajuste', 'mv-btn'); rv.type = 'button'; rv.onclick = async () => { try { const db = await mvDB(); await db.doc(`data/mov27/ajustes/${r.id}`).delete(); TX.id = ''; redraw(); } catch { msg.textContent = 'No se pudo quitar.'; } }; bt.append(rv); }
  const cl = pvmk('button', 'Cerrar', 'mv-btn'); cl.type = 'button'; cl.onclick = () => { TX.id = ''; redraw(); }; bt.append(cl);
  upd();
  box.append(row1, split, row2, bt, msg);
  return box;
}
dash.draw('r27-movs', (el) => {
  el.replaceChildren();
  const g = dash.data('mov27');
  if (g.status === 'loading') { el.append(pvmk('p', 'Cargando transacciones…', 'mv-sub')); return; }
  if (g.status !== 'ok') { el.append(pvmk('p', 'No se pudieron cargar las transacciones.', 'mv-sub')); return; }
  const redraw = () => dash.draw('r27-movs');
  const all = g.data.filter((r) => r.entidad !== 'personal' && ent27ok(r));
  const pend = all.filter((r) => r.tipo === 'cob');
  const head = pvmk('div', null, 'mv-pd'); head.style.marginBottom = '8px';
  const t = pvmk('div'); t.append(pvmk('p', 'Transacciones de 2027' + (neg27() !== 'emp' ? ' · ' + BIZ_N[neg27()] : ''), 'mv-h'), pvmk('p', 'Pulsa ✏️ para cambiar qué es, la parte de la empresa, la categoría o el negocio. El importe original del banco se guarda siempre.', 'mv-sub'));
  head.append(t); el.append(head);
  if (!all.length) { el.append(pvmk('p', 'Aquí aparecerán todas las transacciones desde el 1 de enero de 2027, en cuanto lleguen de Holded.', 'mv-empty')); return; }
  const fl = pvmk('div', null, 'mv-filters'); fl.style.marginBottom = '6px';
  const q = pvmk('input', null, 'mv-q'); q.type = 'search'; q.placeholder = 'Buscar (descripción, importe…)'; q.value = TX.q;
  q.oninput = () => { TX.q = q.value; TX.n = 40; clearTimeout(q._t); q._t = setTimeout(() => { redraw(); const nq = el.querySelector('input[type=search]'); if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); } }, 250); };
  const sel = document.createElement('select'); sel.className = 'dash-select';
  for (const [v, l] of [['', 'Todas'], ['pend', `Por repartir (${pend.length})`], ['edit', 'Editadas'], ['noedit', 'Sin editar']]) sel.add(new Option(l, v));
  sel.value = TX.solo; sel.onchange = () => { TX.solo = sel.value; TX.n = 40; redraw(); };
  fl.append(q, sel); el.append(fl);
  if (pend.length) el.append(pvmk('p', `⚠️ Hay ${pend.length} cobros de reservas por repartir (${eur(pend.reduce((a, r) => a + r.original, 0))}). Indica en cada uno cuánto es de la empresa para que cuente en tus números.`, 'mv-note'));
  const qq = TX.q.trim().toLowerCase();
  const rows = all.filter((r) => (TX.solo === 'pend' ? r.tipo === 'cob' : TX.solo === 'edit' ? r.ajustado : TX.solo === 'noedit' ? !r.ajustado : true) && (!qq || `${r.descripcion} ${r.categoria} ${r.original} ${r.banco}`.toLowerCase().includes(qq)));
  const list = pvmk('div', null, 'tx-list');
  for (const r of rows.slice(0, TX.n)) {
    const cuenta = ['ing', 'gas', 'deu'].includes(r.tipo);
    const row = pvmk('div', null, 'tx-row' + (r.tipo === 'cob' ? ' pend' : r.ajustado ? ' edit' : ''));
    const d = pvmk('div', null, 'd'); d.append(pvmk('b', limpia(r.descripcion)));
    const info = pvmk('span');
    info.append(pvmk('span', r.banco, 'mv-chip'), pvmk('span', TIPO_TXT[r.tipo] || r.tipo, 'mv-chip' + (r.tipo === 'cob' ? ' warn' : '')), pvmk('span', r.categoria), pvmk('span', ENT_N[r.entidad] || 'Sin negocio'));
    if (r.ajustado) info.append(pvmk('span', 'editada', 'mv-chip'));
    if (r.nota) info.append(pvmk('span', '📝 ' + r.nota));
    d.append(info);
    const a = pvmk('div', null, 'a');
    const sg = r.tipo === 'ing' ? 1 : -1;
    if (cuenta) {
      const v = pvmk('div', (sg > 0 ? '+' : '−') + eur2(r.importe_emp)); v.style.fontWeight = '600'; v.style.color = sg > 0 ? 'var(--color-ok)' : 'var(--color-bad)'; a.append(v);
      if (Math.abs(Math.abs(r.original) - r.importe_emp) > 0.005) a.append(pvmk('span', 'original ' + eur2(r.original), 'o'));
    } else { a.append(pvmk('div', eur2(r.original))); a.append(pvmk('span', r.tipo === 'cob' ? 'por repartir' : 'no cuenta', 'o nt')); }
    const b = pvmk('button', '✏️', 'mv-btn'); b.type = 'button'; b.title = 'Editar'; b.onclick = () => { TX.id = TX.id === r.id ? '' : r.id; redraw(); };
    row.append(pvmk('div', fechaCorta(r.fecha), 'f'), d, a, b);
    if (TX.id === r.id) row.append(txEditor(r, redraw));
    list.append(row);
  }
  el.append(list);
  el.append(pvmk('p', `Mostrando ${Math.min(TX.n, rows.length)} de ${rows.length} transacciones`, 'mv-sub'));
  if (rows.length > TX.n) { const m = pvmk('button', 'Ver más', 'mv-btn'); m.type = 'button'; m.onclick = () => { TX.n += 60; redraw(); }; el.append(m); }
});

// ---- 2027 real frente a previsto ----
function r27Rows() {
  const g = dash.data('mensual27'); const m = pvModel(PV);
  if (g.status !== 'ok') return null;
  const real = {}; for (const r of g.data) real[r.mes] = r;
  const n = neg27(); const D = m && n !== 'emp' ? pvBiz(m, n) : null;
  return MES.map((mm, i) => { const k = '2027-' + String(i + 1).padStart(2, '0'); const r = real[k]; return {i, mes: mm, real: r ? r.neto : null, prev: m ? (D ? D.resM[i] : m.rows[i].neto) : null}; });
}
dash.draw('r27-title', (el) => { el.textContent = neg27() === 'emp' ? '2027 real' : '2027 real · ' + BIZ_N[neg27()]; });
dash.draw('r27-vacio', (el) => { el.style.display = 'none'; });
dash.draw('r27-chart', (el) => {
  el.replaceChildren();
  const rows = r27Rows(); if (!rows) return;
  const W = Math.max(300, el.clientWidth || 640), H = 280, mg = {l: 48, r: 10, t: 12, b: 26};
  const cR = dash.colors[0], cP = 'var(--color-fg-muted)';
  const lg = pvmk('div', null, 'lg');
  for (const [c, t] of [[cR, 'Real'], [cP, 'Previsto']]) { const s = pvmk('span'); const i = pvmk('i'); i.style.background = c; s.append(i, t); lg.append(s); }
  el.append(lg);
  const vals = rows.flatMap((r) => [r.real || 0, r.prev || 0, 0]);
  const y = d3.scaleLinear().domain([Math.min(...vals), Math.max(1, ...vals)]).nice().range([H - mg.b, mg.t]);
  const x0 = d3.scaleBand().domain(MES).range([mg.l, W - mg.r]).padding(0.2);
  const x1 = d3.scaleBand().domain(['p', 'r']).range([0, x0.bandwidth()]).padding(0.08);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Resultado real frente a previsto por mes');
  svg.append('g').selectAll('line').data(y.ticks(5)).join('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(y.ticks(5)).join('text').attr('x', mg.l - 6).attr('y', y).attr('dy', '0.32em').attr('text-anchor', 'end').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((v) => (Math.abs(v) >= 1000 ? Math.round(v / 1000) + ' k' : v));
  svg.append('g').selectAll('text').data(MES).join('text').attr('x', (mm) => x0(mm) + x0.bandwidth() / 2).attr('y', H - 8).attr('text-anchor', 'middle').style('fill', 'var(--cds-text-secondary)').style('font-size', '11px').text((mm) => mm);
  svg.append('line').attr('x1', mg.l).attr('x2', W - mg.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--color-fg-muted)');
  const bars = (key, sub, col, op) => svg.append('g').selectAll('rect').data(rows.filter((r) => r[key] !== null)).join('rect').attr('x', (r) => x0(r.mes) + x1(sub)).attr('width', x1.bandwidth()).attr('y', (r) => Math.min(y(r[key]), y(0))).attr('height', (r) => Math.abs(y(r[key]) - y(0))).attr('rx', 2).style('fill', col).style('opacity', op);
  bars('prev', 'p', cP, 0.45); bars('real', 'r', cR, 1);
  const tip = pvmk('div', null, 'mv-tip'); tip.hidden = true; el.style.position = 'relative'; el.append(tip);
  svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x0(r.mes) - 4).attr('width', x0.step()).attr('y', mg.t).attr('height', H - mg.t - mg.b).attr('fill', 'transparent')
    .on('pointermove', (ev, r) => { tip.hidden = false; tip.textContent = `${MES_LARGO[r.i]}: real ${r.real === null ? '—' : pvSign(r.real)} · previsto ${r.prev === null ? '—' : pvSign(r.prev)}`; const b = el.getBoundingClientRect(); tip.style.left = Math.min(Math.max(0, W - 300), Math.max(0, ev.clientX - b.left + 8)) + 'px'; tip.style.top = Math.max(0, ev.clientY - b.top - 34) + 'px'; })
    .on('pointerleave', () => { tip.hidden = true; });
});
dash.draw('r27-tabla', (el) => {
  el.replaceChildren();
  const rows = r27Rows(); if (!rows) return;
  const tb = pvmk('table', null, 'mv-pm'); const hr = tb.createTHead().insertRow(); hr.append(pvmk('th', ''));
  for (const mm of MES) hr.append(pvmk('th', mm)); hr.append(pvmk('th', 'Año'));
  const body = tb.createTBody();
  const add = (label, fn, opts = {}) => {
    const r = body.insertRow(); if (opts.sum) r.className = 'sum'; const n = r.insertCell(); n.className = 'nm'; n.textContent = label; let t = 0, any = false;
    for (const x of rows) { const v = fn(x); const td = r.insertCell(); td.className = 'c' + (v !== null && v < -0.5 && opts.color ? ' neg' : ''); if (v === null) { td.textContent = '·'; td.style.color = 'var(--color-fg-muted)'; } else { td.textContent = Math.abs(v) < 0.5 ? '0' : kfmt(v); t += v; any = true; } }
    const tt = r.insertCell(); tt.className = 'tt'; tt.textContent = any ? pvSign(t) : '—';
  };
  add('Previsto', (x) => x.prev);
  add('Real', (x) => x.real, {color: true});
  add('Diferencia', (x) => (x.real === null || x.prev === null ? null : x.real - x.prev), {sum: true, color: true});
  el.append(tb);
});

// Abrir la sección que indica el enlace
{
  const h = (location.hash || '').replace('#', '');
  const TABS = {'2026': 'resumen', resumen: 'resumen', '2026-ingresos': 'ing', ingresos: 'ing', '2026-gastos': 'gas', gastos: 'gas', '2027': 'r27', '2027-ingresos': 'ing27', '2027-gastos': 'gas27'};
  const m27 = h.match(/^2027-(vacacional|limpieza|mantenimiento)(?:-(ingresos|gastos))?$/);
  if (m27) irA(m27[2] === 'ingresos' ? 'ing27' : m27[2] === 'gastos' ? 'gas27' : 'r27', null, null, {vacacional: 'vac', limpieza: 'lim', mantenimiento: 'man'}[m27[1]]);
  else if (TABS[h] || !h) irA(TABS[h] || 'resumen', null, null, h === '2027' ? 'emp' : undefined);
  else if (h === 'prevision-2027') irA('prev', 'emp');
  else {
    const mm = h.match(/^prevision-(vacacional|limpieza|mantenimiento)(?:-(ingresos|gastos))?$/);
    if (mm) irA('prev', {vacacional: 'vac', limpieza: 'lim', mantenimiento: 'man'}[mm[1]], mm[2] === 'ingresos' ? 'ing' : mm[2] === 'gastos' ? 'gas' : 'dash');
  }
}
