/* Quartz Mira — front end. Vanilla JS, no external requests. */
(() => {
'use strict';

// ------------------------------------------------------------------ state
const S = {
  state: null,        // settings, categories, bills, cards, goals, deposit
  period: null,       // current pay period payload (today)
  viewPeriod: null,   // pay period shown on the Check tab
  payoff: null,
  view: 'home',
  spendTab: 'log',
  spendRange: 'check',
  catFilter: null,
  insightRange: 'check',
  debtStrategy: null,
  debtExtra: null,
  debtPreview: null,
};

// ------------------------------------------------------------------ helpers
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmt = (n) => usd.format(Number(n) || 0);
const fmt0 = (n) => usd0.format(Number(n) || 0);
const num = (v) => { const x = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return isFinite(x) ? Math.round(x * 100) / 100 : 0; };
const pd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fdate = (s, opts = {}) => { if (!s) return ''; const d = pd(s); return `${opts.dow ? DOW[d.getDay()] + ', ' : ''}${MON[d.getMonth()]} ${d.getDate()}${opts.year ? ', ' + d.getFullYear() : ''}`; };
const monthsFromNow = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return `${MON[d.getMonth()]} ${d.getFullYear()}`; };
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function dayLabel(v) { return v === 'last' ? 'Last-day' : ordinal(Number(v)); }
function checkLabel(n) {
  const s = S.state?.settings || {};
  const days = [s.pay_day_1, s.pay_day_2].map((v) => ({ v, k: v === 'last' ? 99 : Number(v) })).sort((a, b) => a.k - b.k);
  const d = days[(Number(n) || 1) - 1];
  return d ? `${dayLabel(d.v)} check` : `Check ${n}`;
}
const acctBills = () => S.state?.settings.bills_account || 'Bills account';
const acctSpend = () => S.state?.settings.spending_account || 'Spending account';
const catById = (id) => S.state?.categories.find((c) => c.id === id);
const cardById = (id) => S.state?.cards.find((c) => c.id === id);
function methodLabel(m) {
  if (!m || m === 'spending') return acctSpend();
  if (m === 'bank') return acctBills();
  if (m.startsWith('card:')) return cardById(Number(m.slice(5)))?.name || 'Card';
  return m;
}
function initials(name) { return String(name || '?').split(/\s|&/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase(); }
function moneyHTML(n) {
  const neg = n < 0; const a = Math.abs(n); const d = Math.floor(a); const c = Math.round((a - d) * 100);
  return `${neg ? '−' : ''}$${d.toLocaleString('en-US')}<span class="cents">.${String(c).padStart(2, '0')}</span>`;
}

// ------------------------------------------------------------------ icons
const P = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>',
  check: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><path d="m8.5 15 2.5 2.5 4.5-5"/>',
  spend: '<path d="M6 2.8h12v18.4l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  debt: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>',
  goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  gear: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  glance: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  tick: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  bank: '<path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20.5h18"/>',
  wallet: '<path d="M19 7V5.5A1.5 1.5 0 0 0 17.5 4h-12A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/><path d="M3 7h16a1 1 0 0 1 1 1v7h-4a2 2 0 0 1 0-4h4"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  shield: '<path d="M12 3 4.5 6v6c0 4.5 3.2 8 7.5 9 4.3-1 7.5-4.5 7.5-9V6z"/><path d="m9 12 2 2 4-4"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4"/>',
};
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// ------------------------------------------------------------------ api
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401) { location.href = '/login'; throw new Error('auth'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const GET = (u) => api('GET', u);

let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = `toast show ${kind}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = 'toast'), 2600);
}
async function guard(fn) { try { return await fn(); } catch (e) { if (e.message !== 'auth') toast(e.message, 'bad'); throw e; } }

async function loadAll() {
  const [state, period, payoff] = await Promise.all([GET('/api/state'), GET(`/api/period?date=${today()}`), GET('/api/payoff')]);
  S.state = state; S.period = period; S.payoff = payoff;
  if (!S.viewPeriod || S.viewPeriod.is_current) S.viewPeriod = period;
  else S.viewPeriod = await GET(`/api/period?date=${S.viewPeriod.period.start_date}`);
}
async function refresh() { await loadAll(); render(); }

// ------------------------------------------------------------------ nav
const VIEWS = [
  ['home', 'Home', 'home'],
  ['glance', 'Glance', 'glance'],
  ['check', 'Paycheck', 'check'],
  ['spend', 'Spending', 'spend'],
  ['debt', 'Cards', 'debt'],
  ['goals', 'Goals', 'goals'],
];
function renderNav() {
  $('#nav').innerHTML = `<div class="nav-brand"><img src="/static/icons/icon.svg" alt=""><span>Quartz Mira</span></div>` +
    VIEWS.map(([v, label, icon]) => `<button class="${S.view === v ? 'active' : ''}" onclick="App.go('${v}')">${ic(icon)}<span>${label}</span></button>`).join('') +
    `<button class="${S.view === 'settings' ? 'active' : ''} desk-only" style="display:none" onclick="App.go('settings')">${ic('gear')}<span>Settings</span></button>` +
    `<div class="nav-foot">Private · stored on your server</div>`;
  if (matchMedia('(min-width: 900px)').matches) $('.desk-only', $('#nav')).style.display = '';
}
function go(v) {
  S.view = v; history.replaceState(null, '', `#${v}`);
  window.scrollTo({ top: 0 }); render();
}

function render() {
  if (!S.state) return;
  renderNav();
  const titles = {
    home: fdate(today(), { dow: true }),
    check: 'Plan each paycheck',
    glance: 'Month by month',
    spend: 'Where the money goes',
    debt: 'Pay off the cards',
    goals: 'Save for what matters',
    settings: 'Settings',
  };
  $('#topTitle').textContent = titles[S.view] || '';
  const v = $('#view');
  v.innerHTML = ({ home: viewHome, glance: viewGlance, check: viewCheck, spend: viewSpend, debt: viewDebt, goals: viewGoals, settings: viewSettings }[S.view] || viewHome)();
  afterRender();
}
let afterHooks = [];
function after(fn) { afterHooks.push(fn); }
function afterRender() { const h = afterHooks; afterHooks = []; h.forEach((f) => f()); }

// ------------------------------------------------------------------ charts
function barChart(groups, { h = 170, colors = [], fmtTick = fmt0, highlight = -1 } = {}) {
  const W = 600, pad = { l: 46, r: 8, t: 10, b: 24 };
  const max = Math.max(1, ...groups.map((g) => g.values.reduce((a, b) => a + b, 0)));
  const nice = niceMax(max);
  const iw = W - pad.l - pad.r, ih = h - pad.t - pad.b;
  const bw = Math.min(42, (iw / groups.length) * 0.62);
  let out = `<svg class="chart" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" style="aspect-ratio:${W}/${h}">`;
  for (let i = 0; i <= 3; i++) {
    const y = pad.t + ih - (ih * i) / 3;
    out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" style="stroke:var(--grid)" stroke-width="1"/>`;
    out += `<text x="${pad.l - 8}" y="${y + 4}" text-anchor="end">${fmtTick((nice * i) / 3)}</text>`;
  }
  groups.forEach((g, gi) => {
    const cx = pad.l + (iw / groups.length) * (gi + 0.5);
    let y = pad.t + ih;
    g.values.forEach((v, vi) => {
      const bh = (v / nice) * ih;
      if (bh > 0.2) {
        y -= bh;
        const op = highlight >= 0 && gi !== highlight ? 0.45 : 1;
        out += `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${bh}" rx="${Math.min(4, bw / 4)}" fill="${colors[vi] || '#8b7cf6'}" opacity="${op}"><title>${esc(g.title || g.label)}: ${fmt(v)}</title></rect>`;
      }
    });
    if (g.label) out += `<text x="${cx}" y="${h - 6}" text-anchor="middle">${esc(g.label)}</text>`;
  });
  return out + '</svg>';
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p;
  const step = n <= 1.5 ? 1.5 : n <= 3 ? 3 : n <= 6 ? 6 : 12;
  return step * p;
}
function lineChart(series, { h = 200, xLabels = [] } = {}) {
  const W = 600, pad = { l: 52, r: 10, t: 12, b: 24 };
  const len = Math.max(...series.map((s) => s.points.length));
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.points)));
  const iw = W - pad.l - pad.r, ih = h - pad.t - pad.b;
  const x = (i) => pad.l + (len <= 1 ? 0 : (iw * i) / (len - 1));
  const y = (v) => pad.t + ih - (v / max) * ih;
  let out = `<svg class="chart" viewBox="0 0 ${W} ${h}" style="aspect-ratio:${W}/${h}">`;
  for (let i = 0; i <= 3; i++) {
    const yy = pad.t + ih - (ih * i) / 3;
    out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}" style="stroke:var(--grid)"/><text x="${pad.l - 8}" y="${yy + 4}" text-anchor="end">${fmt0((max * i) / 3)}</text>`;
  }
  xLabels.forEach(([i, t]) => { out += `<text x="${x(i)}" y="${h - 6}" text-anchor="middle">${esc(t)}</text>`; });
  series.forEach((s) => {
    const pts = s.points.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    if (s.fill) out += `<polygon points="${x(0)},${y(0)} ${pts} ${x(s.points.length - 1)},${y(0)}" fill="${s.color}" opacity=".12"/>`;
    out += `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="6 6"' : ''}/>`;
  });
  return out + '</svg>';
}
function ring(p, color, label, sub) {
  const r = 36, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, p) / 100);
  return `<svg class="ring" viewBox="0 0 88 88"><circle cx="44" cy="44" r="${r}" fill="none" style="stroke:var(--track)" stroke-width="9"/>
    <circle cx="44" cy="44" r="${r}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 44 44)"/>
    <text x="44" y="${sub ? 46 : 50}" text-anchor="middle" style="fill:var(--text)" font-size="17" font-weight="750">${label}</text>
    ${sub ? `<text x="44" y="61" text-anchor="middle" style="fill:var(--muted)" font-size="10">${sub}</text>` : ''}</svg>`;
}
function utilColor(u) { return u == null ? '#5d6878' : u <= 10 ? '#5eead4' : u <= 30 ? '#a3e635' : u <= 50 ? '#fbbf24' : '#fb7185'; }

// ------------------------------------------------------------------ shared bits
function itemRow(i) {
  const kindBadge = i.kind === 'goal' ? `<span class="badge goal">Savings</span>`
    : i.kind.startsWith('card') ? `<span class="badge card">Card payment</span>`
    : i.pay_with && i.pay_with.startsWith('card:') ? `<span class="badge card">on ${esc(methodLabel(i.pay_with))}</span>` : '';
  const due = i.due_date ? `Due ${fdate(i.due_date)}` : i.kind === 'goal' ? 'Move to savings' : i.kind === 'card_extra' ? 'Extra payment' : '';
  return `<div class="row ${i.paid ? 'done' : ''}">
    <button class="check ${i.paid ? 'on' : ''}" onclick="App.togglePaid(${i.id}, ${i.paid ? 0 : 1})" aria-label="Mark paid">${ic('tick')}</button>
    <div class="grow tap" onclick="App.editItem(${i.id})"><div class="title">${esc(i.name)}</div><div class="desc">${[due, i.paid && i.paid_date ? 'Paid ' + fdate(i.paid_date) : ''].filter(Boolean).join(' · ')} ${kindBadge}</div></div>
    <div class="amt money">${fmt(i.amount)}</div></div>`;
}
function txnRow(t) {
  const c = catById(t.category_id);
  const color = c?.color || '#94a3b8';
  return `<div class="row tap" onclick="App.editTxn(${t.id})">
    <div class="cat-ic" style="background:${color}22;color:${color}">${esc(initials(c?.name || 'Other'))}</div>
    <div class="grow"><div class="title">${esc(t.note || c?.name || 'Spending')}</div>
      <div class="desc">${t.note ? esc(c?.name || 'Uncategorized') + ' · ' : ''}${t.amount < 0 ? '<span class="badge goal">money back</span> ' : ''}<span class="badge ${t.kind}">${t.kind}</span>${t.method === 'bank' ? ` <span class="badge">${esc(acctBills())}</span>` : t.method !== 'spending' ? ` <span class="badge card">${esc(methodLabel(t.method))}</span>` : ''}</div></div>
    <div class="amt money ${t.amount < 0 ? 'good' : ''}">${t.amount < 0 ? '+' + fmt(-t.amount) : fmt(t.amount)}</div></div>`;
}
function groupByDay(txns) {
  const g = {};
  txns.forEach((t) => { (g[t.date] = g[t.date] || []).push(t); });
  return Object.keys(g).sort().reverse().map((d) => ({ date: d, items: g[d], total: g[d].reduce((a, t) => a + t.amount, 0) }));
}
function accountsBlock(p) {
  const s = S.state.settings;
  const fixed = s.deposit_mode === 'fixed' && s.bills_deposit > 0;
  const total = Math.max(1, p.to_bills + Math.max(0, p.to_spending));
  return `<div class="stack" style="gap:10px">
    <div class="split"><span style="width:${pct(p.to_bills, total)}%;background:#60a5fa"></span><span style="width:${pct(Math.max(0, p.to_spending), total)}%;background:var(--accent)"></span></div>
    <div class="acct"><div class="sw" style="background:rgba(96,165,250,.14);color:var(--badge-need)">${ic('bank')}</div>
      <div><div class="n">${esc(acctBills())}</div><div class="sub">Bills, card payments, savings</div></div>
      <div class="r"><div class="v money">${fmt(p.to_bills)}</div><div class="sub">${fixed ? 'fixed deposit' : 'deposit'}</div></div></div>
    <div class="acct"><div class="sw" style="background:rgba(139,124,246,.16);color:var(--accent-2)">${ic('wallet')}</div>
      <div><div class="n">${esc(acctSpend())}</div><div class="sub">Your free money</div></div>
      <div class="r"><div class="v money ${p.to_spending < 0 ? 'bad' : ''}">${fmt(p.to_spending)}</div><div class="sub">the rest</div></div></div>
    ${fixed ? `<div class="sub">${p.bills_cushion >= 0 ? `${fmt(p.bills_cushion)} extra stays in ${esc(acctBills())} this check as a cushion.` : `<span class="warn">This check's plan is ${fmt(-p.bills_cushion)} more than your fixed deposit — move that from ${esc(acctSpend())} or use the cushion.</span>`}</div>` : ''}
  </div>`;
}

// ------------------------------------------------------------------ HOME
function viewHome() {
  const p = S.period, st = S.state, s = st.settings, po = S.payoff;
  const leftPct = p.to_spending > 0 ? pct(p.free_left, p.to_spending) : 0;
  const tone = p.free_left < 0 ? 'bad' : leftPct < 20 ? 'warn' : '';
  const barColor = p.free_left < 0 ? 'var(--bad)' : leftPct < 20 ? 'var(--warn)' : 'linear-gradient(90deg,#7a68f0,#b4a9ff)';
  const unpaid = p.items.filter((i) => !i.paid);
  const recent = [];
  const setup = setupCard();

  after(async () => {
    const txns = await GET(`/api/transactions?limit=6`);
    const el = $('#recentList'); if (!el) return;
    el.innerHTML = txns.length ? txns.map(txnRow).join('') : `<div class="empty">Nothing logged yet. Tap <b>Log spending</b> whenever you buy something — that's the habit that makes this work.</div>`;
    S._recent = txns;
  });

  const debt = po.total_balance > 0;
  const plan = po.plan;
  return `${setup}
  <div class="grid grid-2">
    <div class="stack">
      <div class="card hero">
        <div class="label">Free to spend · ${esc(checkLabel(p.period.check_no))}</div>
        <div class="big money ${tone}">${moneyHTML(p.free_left)}</div>
        <div class="meta">of <b>${fmt(p.to_spending)}</b> in ${esc(acctSpend())} · ${p.days_left > 0 ? `<b>${plural(p.days_left, 'day')}</b> to payday` : 'payday!'}</div>
        <div class="bar" style="margin:16px 0 10px"><span style="width:${leftPct}%;background:${barColor}"></span></div>
        <div class="chips">
          <div class="stat"><div class="k">Safe per day</div><div class="v money">${fmt(p.per_day)}</div><div class="s">until ${fdate(p.next_date)}</div></div>
          <div class="stat"><div class="k">Spent this check</div><div class="v money">${fmt(p.spent)}</div><div class="s">${fmt(p.wants)} on wants</div></div>
          ${p.from_bills > 0 ? `<div class="stat"><div class="k">From ${esc(acctBills())}</div><div class="v money warn">${fmt(p.from_bills)}</div><div class="s">move it back from ${esc(acctSpend())}</div></div>` : ''}
          ${p.on_cards > 0 ? `<div class="stat"><div class="k">Put on cards</div><div class="v money warn">${fmt(p.on_cards)}</div><div class="s">already set aside — pay it off</div></div>` : ''}
        </div>
      </div>

      <div class="card">
        <h3>This check's bills <button class="link" onclick="App.go('check')">Open plan</button></h3>
        ${p.items.length ? `<div class="sub" style="margin:-4px 0 6px">${unpaid.length ? `${plural(unpaid.length, 'item')} left · ${fmt(p.unpaid)}` : `<span class="good">Everything's paid for this check.</span>`}</div>
          <div class="list">${[...unpaid, ...p.items.filter((i) => i.paid)].slice(0, 8).map(itemRow).join('')}</div>`
          : `<div class="empty">No bills on this check yet. <button class="link" onclick="App.go('settings')">Add your bills</button></div>`}
      </div>

      <div class="card">
        <h3>Recent spending <button class="link" onclick="App.go('spend')">See all</button></h3>
        <div class="list" id="recentList"><div class="empty">Loading…</div></div>
      </div>
    </div>

    <div class="stack">
      <div class="card">
        <h3>Where this paycheck goes</h3>
        ${accountsBlock(p)}
      </div>

      <div class="card">
        <h3>Credit cards <button class="link" onclick="App.go('debt')">Plan</button></h3>
        ${st.cards.length === 0 ? `<div class="empty">Add your cards to build a payoff plan. <button class="link" onclick="App.cardSheet()">Add a card</button></div>` :
          `<div style="display:flex;gap:16px;align-items:center">
            ${ring(po.utilization ?? 0, utilColor(po.utilization), po.utilization != null ? Math.round(po.utilization) + '%' : '—', 'used')}
            <div style="flex:1">
              <div class="sub">Total owed</div><div style="font-size:24px;font-weight:750" class="money">${fmt(po.total_balance)}</div>
              ${debt ? `<div class="sub">${plan.finished ? `Debt-free <b style="color:var(--good)">${monthsFromNow(plan.months)}</b> on your plan` : 'Payments don\'t cover the interest yet'}</div>
                <div class="sub">Interest costs about <b class="bad">${fmt(po.monthly_interest)}</b>/month right now</div>` : `<div class="sub good">All cards paid off. Keep it that way: pay in full every month.</div>`}
            </div>
          </div>`}
      </div>

      <div class="card">
        <h3>Goals <button class="link" onclick="App.go('goals')">All goals</button></h3>
        ${st.goals.filter((g) => g.active).length ? st.goals.filter((g) => g.active).slice(0, 4).map((g) => `
          <div style="margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;font-size:14px"><b>${esc(g.name)}</b><span class="money muted">${fmt0(g.saved)}${g.target > 0 ? ' / ' + fmt0(g.target) : ''}</span></div>
            <div class="bar thin" style="margin-top:6px"><span style="width:${g.target > 0 ? pct(g.saved, g.target) : 100}%;background:${g.color}"></span></div>
          </div>`).join('') : `<div class="empty">Start with an emergency fund — even $25 a check adds up. <button class="link" onclick="App.goalSheet()">Add a goal</button></div>`}
      </div>
    </div>
  </div>`;
}

function setupCard() {
  const st = S.state, s = st.settings;
  if (s.setup_done) return '';
  const steps = [
    ['Set your paycheck and pay days', s.paycheck > 0, "App.go('settings')"],
    ['Add the bills each check covers', st.bills.length > 0, "App.go('settings')"],
    ['Add your credit cards', st.cards.length > 0, 'App.cardSheet()'],
    ['Pick a savings goal', st.goals.length > 0, 'App.goalSheet()'],
    ['Set your direct deposit split', s.deposit_mode === 'fixed' && s.bills_deposit > 0, "App.go('settings')"],
  ];
  const done = steps.filter((x) => x[1]).length;
  return `<div class="card" style="margin-bottom:14px;border-color:rgba(139,124,246,.35)">
    <h3>Getting set up · ${done}/${steps.length} <button class="link" onclick="App.finishSetup()">Hide</button></h3>
    ${steps.map(([t, ok, act], i) => `<div class="setup-step ${ok ? 'done' : ''}"><div class="n">${ok ? ic('tick') : i + 1}</div><div style="flex:1">${t}</div>${ok ? '' : `<button class="btn sm" onclick="${act}">Start</button>`}</div>`).join('')}
  </div>`;
}

// ------------------------------------------------------------------ GLANCE
const G_PARTS = [
  ['bills', 'Bills', '#60a5fa'],
  ['cards', 'Card payments', '#f472b6'],
  ['savings', 'Savings', '#5eead4'],
  ['spending', 'Spending', '#fb923c'],
  ['free', 'Free money', '#8b7cf6'],
];
function ym(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function addMonths(v, n) { const [y, m] = v.split('-').map(Number); return ym(new Date(y, m - 1 + n, 1)); }
function monthName(v, long) { const [y, m] = v.split('-').map(Number); return `${(long ? MONTHS_LONG : MON)[m - 1]} ${y}`; }
function glanceRange() {
  let r = null;
  try { r = JSON.parse(localStorage.getItem('mira.glance') || 'null'); } catch (_) {}
  const now = ym(new Date());
  return r && r.from && r.to ? r : { from: now, to: addMonths(now, 5) };
}
function setGlance(from, to) {
  if (from > to) [from, to] = [to, from];
  try { localStorage.setItem('mira.glance', JSON.stringify({ from, to })); } catch (_) {}
  render();
}
function splitBar(o, h = 12) {
  const total = Math.max(1, o.income, o.bills + o.cards + o.savings + o.spending + Math.max(0, o.free));
  return `<div class="split" style="height:${h}px">${G_PARTS.map(([k, , c]) => {
    const v = Math.max(0, o[k]); return v > 0 ? `<span style="width:${(v / total) * 100}%;background:${c}" title="${esc(k)}: ${fmt(v)}"></span>` : '';
  }).join('')}</div>`;
}
function viewGlance() {
  const r = glanceRange(); const now = ym(new Date());
  const presets = [['This month', now, now], ['Next 3 months', now, addMonths(now, 2)], ['Next 6 months', now, addMonths(now, 5)], ['This year', `${now.slice(0, 4)}-01`, `${now.slice(0, 4)}-12`], ['Next 12 months', now, addMonths(now, 11)]];
  after(async () => {
    const d = await GET(`/api/glance?from=${r.from}&to=${r.to}`);
    const el = $('#glance'); if (el) el.innerHTML = glanceHTML(d);
  });
  return `<div class="card" style="margin-bottom:14px">
      <div class="field-row" style="margin-bottom:4px">
        <label class="field" style="margin-bottom:8px"><span>From</span><input class="input" type="month" id="gFrom" value="${r.from}" onchange="App.setGlance(this.value || '${r.from}', document.getElementById('gTo').value || '${r.to}')"></label>
        <label class="field" style="margin-bottom:8px"><span>To</span><input class="input" type="month" id="gTo" value="${r.to}" onchange="App.setGlance(document.getElementById('gFrom').value || '${r.from}', this.value || '${r.to}')"></label>
      </div>
      <div class="pills wrap">${presets.map(([l, a, b]) => `<button class="pill ${r.from === a && r.to === b ? 'on' : ''}" onclick="App.setGlance('${a}', '${b}')">${l}</button>`).join('')}</div>
    </div>
    <div id="glance"><div class="card"><div class="empty">Adding it up…</div></div></div>`;
}
function glanceHTML(d) {
  const t = d.totals; const live = d.months.filter((m) => m.tracked);
  if (!live.length) return `<div class="card"><div class="empty">No paychecks tracked in these months yet. Pick a range that includes this month or later.</div></div>`;
  const n = live.length;
  const tiles = [['income', 'Paychecks', 'var(--good)'], ...G_PARTS.slice(0, 4).map(([k, l, c]) => [k, l, c])];
  const anyProjected = live.some((m) => m.projected);
  return `<div class="grid grid-2">
    <div class="stack">
      <div class="card hero">
        <div class="label">Free money · ${n === 1 ? monthName(live[0].month, true) : `${monthName(live[0].month)} – ${monthName(live[n - 1].month)}`}</div>
        <div class="big money ${t.free < 0 ? 'bad' : ''}">${moneyHTML(t.free)}</div>
        <div class="meta">${n > 1 ? `about <b>${fmt(t.free / n)}</b> a month · ` : ''}${t.income > 0 ? `<b>${Math.round((t.free / t.income) * 100)}%</b> of your pay` : ''}</div>
        <div style="margin:16px 0 12px">${splitBar(t, 14)}</div>
        <div class="stat-row">${tiles.map(([k, l, c]) => `<div class="stat"><div class="k" style="display:flex;align-items:center;gap:6px"><i class="dot" style="background:${c};width:8px;height:8px"></i>${l}</div><div class="v money" style="font-size:18px">${fmt0(t[k])}</div>${n > 1 ? `<div class="s">${fmt0(t[k] / n)}/mo</div>` : ''}</div>`).join('')}</div>
      </div>
      ${n > 1 ? `<div class="card"><h3>Where each month's pay goes</h3>
        ${barChart(live.map((m) => ({ label: MON[Number(m.month.slice(5)) - 1], title: monthName(m.month, true), values: G_PARTS.map(([k]) => Math.max(0, m[k])) })), { colors: G_PARTS.map((x) => x[2]), h: 190 })}
        <div class="legend">${G_PARTS.map(([, l, c]) => `<span><i class="dot" style="background:${c}"></i>${l}</span>`).join('')}</div></div>` : ''}
      ${anyProjected ? `<div class="faint" style="font-size:12.5px">Future checks are projected from your current bills, cards and goals. Spending only counts what you've logged, so for future months free money is what you'll have available to spend.</div>` : ''}
    </div>
    <div class="stack">${d.months.map(monthCard).join('')}</div>
  </div>`;
}
function monthCard(m) {
  if (!m.tracked) return `<div class="card tight" style="opacity:.55"><div style="display:flex;justify-content:space-between"><b>${monthName(m.month, true)}</b><span class="sub">Not tracked</span></div></div>`;
  const badge = m.status === 'current' ? '<span class="badge accent">This month</span>' : m.status === 'future' ? '<span class="badge">Projected</span>' : '<span class="badge">Done</span>';
  return `<div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">
      <div style="display:flex;align-items:center;gap:8px"><b style="font-size:16px">${monthName(m.month, true)}</b>${badge}</div>
      <div class="money good" style="font-weight:700">${fmt(m.income)}</div>
    </div>
    ${splitBar(m, 10)}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 18px;margin-top:12px">
      ${G_PARTS.map(([k, l, c]) => `<div class="kv" style="border:0;padding:4px 0"><span style="display:flex;align-items:center;gap:6px;color:var(--muted);font-size:13px"><i class="dot" style="background:${c};width:8px;height:8px"></i>${l}</span><b class="money ${k === 'free' && m.free < 0 ? 'bad' : ''}" style="${k === 'free' ? 'color:var(--accent-2)' : ''}">${fmt0(m[k])}</b></div>`).join('')}
    </div>
    <div class="sub" style="margin-top:8px;border-top:1px dashed var(--line-soft);padding-top:8px">${m.checks.filter((c) => c.tracked).map((c) => {
      const free = c.income - c.bills - c.cards - c.savings - c.spending;
      return `<div style="display:flex;justify-content:space-between;padding:2px 0"><span>${esc(checkLabel(c.check_no))} · paid ${fdate(c.start)}</span><span class="money">${fmt0(c.income)} → <b style="color:var(--text)">${fmt0(free)}</b> free</span></div>`;
    }).join('')}</div>
  </div>`;
}

// ------------------------------------------------------------------ CHECK
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function scheduledPayday(paid, n) {
  // the payday as scheduled (e.g. the 10th), found within a few days of when the money actually lands
  const st = S.state.settings;
  const v = [st.pay_day_1, st.pay_day_2].map((x) => ({ x, k: x === 'last' ? 99 : Number(x) })).sort((a, b) => a.k - b.k)[(n || 1) - 1]?.x;
  for (const off of [0, 1, 2, 3, 4, 5, 6, 7, -1, -2, -3]) {
    const d = pd(paid); d.setDate(d.getDate() + off);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    if ((v === 'last' && d.getDate() === last) || Number(v) === d.getDate()) return d;
  }
  return pd(paid);
}
function checkHeader(p) {
  const per = p.period;
  const sched = scheduledPayday(per.start_date, per.check_no);
  const paid = pd(per.start_date);
  const moved = iso(sched) !== per.start_date;
  const title = `${MONTHS_LONG[sched.getMonth()]} ${checkLabel(per.check_no)}`;
  const paidLine = `Lands ${DOW[paid.getDay()]}, ${fdate(per.start_date)}${moved ? ` <span class="faint">· payday is ${DOW[sched.getDay()]} the ${ordinal(sched.getDate())}</span>` : ''}`;
  const nxt = pd(p.next_date);
  return `<div class="t">${esc(title)}${p.is_current ? ' <span class="badge accent" style="vertical-align:middle">Current</span>' : ''}</div>
    <div class="s">${paidLine}</div>
    <div class="s">Lasts until next check · ${DOW[nxt.getDay()]}, ${fdate(p.next_date)}</div>`;
}
function viewCheck() {
  const p = S.viewPeriod;
  const per = p.period;
  const grouped = S.state.settings.group_bills !== false;
  const bills = p.items.filter((i) => i.kind === 'bill');
  const billGroups = grouped
    ? [...S.state.bill_types.map((t) => [t, bills.filter((i) => i.bill_type === t)]),
       [S.state.bill_types.length ? 'Other bills' : 'Bills', bills.filter((i) => !i.bill_type || !S.state.bill_types.includes(i.bill_type))],
       ['One-time bills', p.items.filter((i) => i.kind === 'oneoff')]]
    : [['Bills', p.items.filter((i) => i.kind === 'bill' || i.kind === 'oneoff')]];
  const groups = [
    ...billGroups,
    ['Card payments', p.items.filter((i) => i.kind.startsWith('card'))],
    ['Savings', p.items.filter((i) => i.kind === 'goal')],
  ];
  const sum = (arr) => arr.reduce((a, i) => a + i.amount, 0);
  return `<div class="period-nav">
      <button class="icon-btn" onclick="App.shiftPeriod('${p.prev_date}')" aria-label="Previous check">${ic('left')}</button>
      <div class="mid">${checkHeader(p)}</div>
      <button class="icon-btn" onclick="App.shiftPeriod('${p.next_date}')" aria-label="Next check">${ic('right')}</button>
    </div>
    ${!p.is_current ? `<div style="text-align:center;margin:-6px 0 12px"><button class="link" onclick="App.shiftPeriod('${today()}')">Back to the current check</button></div>` : ''}
    <div class="grid grid-2">
      <div class="stack">
        <div class="card">
          <div class="row tap" onclick="App.incomeSheet()" style="border:0;padding-top:0">
            <div class="cat-ic" style="background:rgba(94,234,212,.12);color:var(--good)">${ic('trend')}</div>
            <div class="grow"><div class="title">Paycheck${per.income_actual == null && S.state.settings.raise_date && S.state.settings.raise_amount > 0 && per.end_date >= S.state.settings.raise_date ? ' <span class="badge goal">With raise</span>' : ''}</div><div class="desc">${per.income_actual != null ? 'Actual amount' : 'Expected — tap to enter the real amount'}</div></div>
            <div class="amt money good" style="font-size:18px">${fmt(p.income)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:2px 2px -2px">
          <span class="sub">Show bills</span>
          <div class="seg"><button class="${grouped ? 'on' : ''}" onclick="App.setGroupBills(true)">By type</button><button class="${grouped ? '' : 'on'}" onclick="App.setGroupBills(false)">All together</button></div>
        </div>
        ${groups.map(([name, items]) => items.length ? `<div class="card">
          <h3>${name} <span class="money" style="text-transform:none;letter-spacing:0;color:var(--text)">${fmt(sum(items))}</span></h3>
          <div class="list">${items.map(itemRow).join('')}</div></div>` : '').join('')}
        <div class="btn-row">
          <button class="btn" onclick="App.oneOffSheet()">${ic('plus')} Add one-time bill</button>
          <button class="btn ghost" onclick="App.refreshPeriod()">${ic('refresh')} Pull in new bills</button>
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <h3>Direct deposit for this check</h3>
          ${accountsBlock(p)}
        </div>
        <div class="card">
          <h3>Check summary</h3>
          <div class="kv"><span>Paycheck</span><b class="money">${fmt(p.income)}</b></div>
          <div class="kv"><span>Planned (bills, cards, savings)</span><b class="money">−${fmt(p.planned)}</b></div>
          <div class="kv"><span class="muted">Paid so far</span><span class="money muted">${fmt(p.paid)}</span></div>
          <div class="kv"><span class="muted">Still to pay</span><span class="money muted">${fmt(p.unpaid)}</span></div>
          <div class="kv"><span>Spent from free money</span><b class="money">−${fmt(p.spent)}</b></div>
          <div class="kv" style="font-size:16px"><span><b>Free money left</b></span><b class="money ${p.free_left < 0 ? 'bad' : 'good'}">${fmt(p.free_left)}</b></div>
        </div>
        ${p.from_bills > 0 ? `<div class="callout warn">${ic('bank')}<div>You spent <b>${fmt(p.from_bills)}</b> from ${esc(acctBills())} this check. That money was set aside for bills, so it's counted against your free money. Move <b>${fmt(p.from_bills)}</b> from ${esc(acctSpend())} back to ${esc(acctBills())} to keep the bills covered.</div></div>` : ''}
        ${p.on_cards > 0 ? `<div class="callout warn">${ic('info')}<div>You put <b>${fmt(p.on_cards)}</b> on cards this check. It's already counted against your free money, so pay that much to the cards (from ${esc(acctSpend())}) and the balances won't creep up.</div></div>` : ''}
      </div>
    </div>`;
}

// ------------------------------------------------------------------ SPEND
function rangeDates(r) {
  const t = new Date();
  if (r === 'check') return [S.period.period.start_date, S.period.period.end_date];
  if (r === 'month') return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), iso(new Date(t.getFullYear(), t.getMonth() + 1, 0))];
  if (r === 'lastmonth') return [iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))];
  if (r === '90') { const a = new Date(t); a.setDate(a.getDate() - 89); return [iso(a), iso(t)]; }
  return ['0000-01-01', '9999-12-31'];
}
function viewSpend() {
  const tabs = `<div class="seg" style="margin-bottom:14px"><button class="${S.spendTab === 'log' ? 'on' : ''}" onclick="App.setSpendTab('log')">Log</button><button class="${S.spendTab === 'insights' ? 'on' : ''}" onclick="App.setSpendTab('insights')">Habits</button></div>`;
  return tabs + (S.spendTab === 'log' ? spendLog() : spendInsights());
}
function spendLog() {
  const ranges = [['check', 'This check'], ['month', 'This month'], ['lastmonth', 'Last month'], ['90', '90 days'], ['all', 'All']];
  after(async () => {
    const [a, b] = rangeDates(S.spendRange);
    let txns = await GET(`/api/transactions?from=${a}&to=${b}`);
    if (S.catFilter === 'none') txns = txns.filter((t) => !t.category_id || !catById(t.category_id));
    else if (S.catFilter) txns = txns.filter((t) => t.category_id === S.catFilter);
    S._txns = txns;
    const total = txns.reduce((x, t) => x + t.amount, 0), wants = txns.filter((t) => t.kind === 'want').reduce((x, t) => x + t.amount, 0);
    $('#logSum').innerHTML = `<b class="money" style="font-size:22px">${fmt(total)}</b> <span class="muted">· ${plural(txns.filter((t) => t.amount > 0).length, 'purchase')}${txns.some((t) => t.amount < 0) ? ` · ${fmt(-txns.filter((t) => t.amount < 0).reduce((x, t) => x + t.amount, 0))} back` : ''} · ${fmt(wants)} wants</span>`;
    $('#logList').innerHTML = txns.length ? groupByDay(txns).map((d) => `<div class="day-head"><span>${fdate(d.date, { dow: true })}</span><span class="money">${fmt(d.total)}</span></div>${d.items.map(txnRow).join('')}`).join('')
      : `<div class="empty">Nothing logged in this range.</div>`;
  });
  const cats = S.state.categories.filter((c) => !c.archived);
  return `<div class="card">
    <div class="pills wrap" style="margin-bottom:10px">${ranges.map(([k, l]) => `<button class="pill ${S.spendRange === k ? 'on' : ''}" onclick="App.setSpendRange('${k}')">${l}</button>`).join('')}</div>
    <div class="pills wrap" style="margin-bottom:12px"><button class="pill ${!S.catFilter ? 'on' : ''}" onclick="App.setCat(null)">All categories</button>${cats.map((c) => `<button class="pill ${S.catFilter === c.id ? 'on' : ''}" onclick="App.setCat(${c.id})"><span class="dot" style="display:inline-block;background:${c.color};width:8px;height:8px;margin-right:6px"></span>${esc(c.name)}</button>`).join('')}<button class="pill ${S.catFilter === 'none' ? 'on' : ''}" onclick="App.setCat('none')"><span class="dot" style="display:inline-block;background:#94a3b8;width:8px;height:8px;margin-right:6px"></span>Uncategorized</button></div>
    <div id="logSum" style="margin:4px 2px 2px">&nbsp;</div>
    <div class="list" id="logList"><div class="empty">Loading…</div></div>
  </div>`;
}
function spendInsights() {
  const ranges = [['check', 'This check'], ['month', 'This month'], ['lastmonth', 'Last month'], ['90', '90 days']];
  after(async () => {
    const [a, b] = rangeDates(S.insightRange);
    const [txns, hist] = await Promise.all([GET(`/api/transactions?from=${a}&to=${b}`), GET('/api/periods/history?count=8')]);
    const el = $('#insights'); if (!el) return;
    el.innerHTML = insightsHTML(txns, hist, a, b);
  });
  return `<div class="pills wrap" style="margin-bottom:12px">${ranges.map(([k, l]) => `<button class="pill ${S.insightRange === k ? 'on' : ''}" onclick="App.setInsightRange('${k}')">${l}</button>`).join('')}</div>
    <div id="insights"><div class="card"><div class="empty">Crunching…</div></div></div>`;
}
function insightsHTML(txns, hist, a, b) {
  const total = txns.reduce((x, t) => x + t.amount, 0);
  const wants = txns.filter((t) => t.kind === 'want').reduce((x, t) => x + t.amount, 0);
  const needs = total - wants;
  const byCat = {};
  txns.forEach((t) => { const k = t.category_id || 0; byCat[k] = byCat[k] || { total: 0, n: 0 }; byCat[k].total += t.amount; if (t.amount > 0) byCat[k].n++; });
  const cats = Object.entries(byCat).map(([id, v]) => ({ c: catById(Number(id)) || { name: 'Uncategorized', color: '#94a3b8', kind: 'want' }, ...v })).sort((x, y) => y.total - x.total);
  const topCat = cats[0]?.total || 1;

  // daily / weekly totals
  const start = pd(a), end = pd(b < today() ? b : today());
  const days = Math.max(1, Math.round((end - start) / 864e5) + 1);
  const buckets = [];
  const step = days > 35 ? 7 : 1;
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + step)) {
    const s0 = iso(d); const e = new Date(d); e.setDate(e.getDate() + step - 1); const e0 = iso(e);
    const inB = txns.filter((t) => t.date >= s0 && t.date <= e0);
    buckets.push({ label: step === 1 ? String(d.getDate()) : `${MON[d.getMonth()]} ${d.getDate()}`, title: step === 1 ? fdate(s0) : `Week of ${fdate(s0)}`,
      values: [Math.max(0, inB.filter((t) => t.kind === 'need').reduce((x, t) => x + t.amount, 0)), Math.max(0, inB.filter((t) => t.kind === 'want').reduce((x, t) => x + t.amount, 0))] });
  }
  const showEvery = Math.ceil(buckets.length / 10);
  buckets.forEach((bk, i) => { if (i % showEvery) bk.label = ''; });

  // habit notes
  const notes = [];
  const wantCats = cats.filter((x) => x.c.kind === 'want');
  if (wantCats[0]) {
    const w = wantCats[0];
    notes.push(`Your biggest want is <b>${esc(w.c.name)}</b>: ${fmt(w.total)} across ${plural(w.n, 'purchase')}, about ${fmt(w.total / w.n)} each.`);
  }
  const pastChecks = hist.slice(0, -1).filter((h) => h.spent > 0);
  if (pastChecks.length >= 2) {
    const avgW = pastChecks.reduce((x, h) => x + h.wants, 0) / pastChecks.length;
    const cur = hist[hist.length - 1];
    const diff = cur.wants - avgW;
    notes.push(`This check you've spent <b>${fmt(cur.wants)}</b> on wants. Your average over the last ${pastChecks.length} checks is ${fmt(avgW)}${Math.abs(diff) > 1 ? ` — you're <b class="${diff > 0 ? 'bad' : 'good'}">${fmt(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'}</b> it so far` : ''}.`);
  }
  const eat = cats.find((x) => /eat|lunch|food|coffee|snack|restaurant/i.test(x.c.name));
  if (eat && eat.n >= 3) notes.push(`${esc(eat.c.name)} came up ${plural(eat.n, 'time')} — roughly ${fmt((eat.total / days) * 30)} a month at this pace.`);
  if (total > 0) notes.push(`${Math.round((wants / total) * 100)}% of what you spent was wants, ${Math.round((needs / total) * 100)}% needs.`);

  const hBars = hist.map((h) => ({ label: fdate(h.start).replace(' ', '\u00a0'), title: `${fdate(h.start)} – ${fdate(h.end)}`, values: [h.needs, h.wants] }));
  return `<div class="grid grid-2e">
    <div class="stack">
      <div class="card">
        <div class="stat-row">
          <div class="stat"><div class="k">Spent</div><div class="v money">${fmt(total)}</div><div class="s">${plural(txns.filter((t) => t.amount > 0).length, 'purchase')}${txns.some((t) => t.amount < 0) ? ` · net of ${fmt(-txns.filter((t) => t.amount < 0).reduce((x, t) => x + t.amount, 0))} back` : ''}</div></div>
          <div class="stat"><div class="k">Needs</div><div class="v money" style="color:var(--badge-need)">${fmt(needs)}</div></div>
          <div class="stat"><div class="k">Wants</div><div class="v money" style="color:var(--badge-want)">${fmt(wants)}</div></div>
        </div>
        <div class="split" style="margin-top:14px"><span style="width:${pct(needs, total)}%;background:#60a5fa"></span><span style="width:${pct(wants, total)}%;background:#fb923c"></span></div>
      </div>
      ${notes.length ? `<div class="callout">${ic('spark')}<div class="stack" style="gap:8px">${notes.map((n) => `<div>${n}</div>`).join('')}</div></div>` : ''}
      <div class="card"><h3>By category</h3>
        ${cats.length ? cats.map((x) => `<div class="hbar"><span style="display:flex;align-items:center;gap:8px;min-width:0"><span class="dot" style="background:${x.c.color}"></span><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.c.name)}</span></span>
          <div class="bar"><span style="width:${pct(x.total, topCat)}%;background:${x.c.color}"></span></div><b class="money">${fmt0(x.total)}</b></div>`).join('') : `<div class="empty">No spending logged in this range.</div>`}
      </div>
    </div>
    <div class="stack">
      <div class="card"><h3>${step === 1 ? 'Day by day' : 'Week by week'}</h3>
        ${barChart(buckets, { colors: ['#60a5fa', '#fb923c'] })}
        <div class="legend"><span><i class="dot" style="background:#60a5fa"></i>Needs</span><span><i class="dot" style="background:#fb923c"></i>Wants</span></div></div>
      <div class="card"><h3>Last ${hist.length} paychecks</h3>
        ${barChart(hBars, { colors: ['#60a5fa', '#fb923c'], highlight: hBars.length - 1 })}
        <div class="sub" style="margin-top:8px">Each bar is one pay period's spending from free money. The bright one is the current check.</div></div>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ DEBT
function viewDebt() {
  const st = S.state, s = st.settings;
  const po = S.debtPreview || S.payoff;
  const strategy = S.debtStrategy || s.strategy;
  const extra = S.debtExtra ?? s.extra_debt_per_check;
  const changed = strategy !== s.strategy || Number(extra) !== Number(s.extra_debt_per_check);
  const plan = po.plan;
  const live = st.cards.filter((c) => c.active);
  const order = plan.order || [];
  const cardPlan = Object.fromEntries((plan.cards || []).map((c) => [c.id, c]));
  const mins = po.minimums;
  const saveM = mins.finished && plan.finished ? mins.months - plan.months : null;
  const saveI = mins.total_interest - plan.total_interest;
  const len = Math.max(plan.timeline.length, Math.min(mins.timeline.length, Math.max(plan.timeline.length * 2, 24)));
  const pad = (arr) => { const a = arr.slice(0, len); while (a.length < len) a.push(a[a.length - 1] ?? 0); return a; };
  const xl = []; const stepM = Math.max(1, Math.ceil(len / 6));
  for (let i = 0; i < len; i += stepM) xl.push([i, monthsFromNow(i).replace(/ (\d\d)(\d\d)$/, " '$2")]);

  if (!live.length) {
    return `<div class="card"><div class="empty" style="padding:40px 10px">
      <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:6px">Add your credit cards</div>
      Balance, APR, minimum payment and limit for each card. You'll get a payoff date, the interest you'll pay, and which card to hit first.<br><br>
      <button class="btn primary" onclick="App.cardSheet()">${ic('plus')} Add a card</button></div></div>
      ${creditTips()}`;
  }

  return `<div class="grid grid-2">
    <div class="stack">
      <div class="card">
        <div class="stat-row">
          <div class="stat"><div class="k">Total owed</div><div class="v money">${fmt(po.total_balance)}</div><div class="s">across ${plural(live.filter((c) => c.balance > 0).length, 'card')}</div></div>
          <div class="stat"><div class="k">Using</div><div class="v" style="color:${utilColor(po.utilization)}">${po.utilization != null ? po.utilization + '%' : '—'}</div><div class="s">of ${fmt0(po.total_limit)} limit</div></div>
          <div class="stat"><div class="k">Interest now</div><div class="v money bad">${fmt(po.monthly_interest)}</div><div class="s">per month</div></div>
        </div>
        ${po.total_limit > 0 ? `<div class="bar" style="margin-top:14px"><span style="width:${Math.min(100, po.utilization || 0)}%;background:${utilColor(po.utilization)}"></span><i class="mark" style="left:10%"></i><i class="mark" style="left:30%"></i></div>
          <div class="sub" style="display:flex;justify-content:space-between;margin-top:6px"><span>Marks at 10% and 30% used</span><span>Lower is better for your score</span></div>` : ''}
      </div>

      <div class="card">
        <h3>Your payoff plan</h3>
        <div class="seg full" style="margin-bottom:10px">
          <button class="${strategy === 'avalanche' ? 'on' : ''}" onclick="App.setStrategy('avalanche')">Highest APR first</button>
          <button class="${strategy === 'snowball' ? 'on' : ''}" onclick="App.setStrategy('snowball')">Smallest balance first</button>
        </div>
        <div class="sub" style="margin-bottom:14px">${strategy === 'avalanche'
          ? `<b>Avalanche:</b> extra money goes to the card with the highest interest rate. Costs the least overall.`
          : `<b>Snowball:</b> extra money goes to the smallest balance first. You close cards out sooner, which can help you stay motivated.`}
          Avalanche ${po.avalanche.finished ? `${plural(po.avalanche.months, 'month')}, ${fmt0(po.avalanche.total_interest)} interest` : '—'} · Snowball ${po.snowball.finished ? `${plural(po.snowball.months, 'month')}, ${fmt0(po.snowball.total_interest)} interest` : '—'}.</div>
        <label class="field"><span>Extra toward cards, per paycheck (on top of minimums)</span>
          <div class="prefix"><input class="input" id="extraIn" inputmode="decimal" value="${extra || ''}" placeholder="0" oninput="App.previewExtra(this.value)"></div>
          <input type="range" min="0" max="500" step="5" value="${Math.min(500, extra || 0)}" oninput="App.previewExtra(this.value, true)" style="width:100%;accent-color:#8b7cf6">
        </label>
        <div class="stat-row" style="margin-bottom:12px">
          <div class="stat"><div class="k">Debt-free</div><div class="v ${plan.finished ? 'good' : 'bad'}">${plan.finished ? monthsFromNow(plan.months) : 'Not yet'}</div><div class="s">${plan.finished ? plural(plan.months, 'month') : 'raise the payments'}</div></div>
          <div class="stat"><div class="k">Interest you'll pay</div><div class="v money">${fmt0(plan.total_interest)}</div><div class="s">${saveI > 1 ? `${fmt0(saveI)} less than minimums` : 'on this plan'}</div></div>
        </div>
        ${changed ? `<button class="btn primary block" onclick="App.savePlan()">Use this plan for my paychecks</button>` : `<div class="sub">${ic('shield', '')} This plan is built into each paycheck: minimums on the check each card is assigned to, and the extra goes to the card marked 1.</div>`}
      </div>

      <div class="card"><h3>Balance over time</h3>
        ${lineChart([{ points: pad(mins.timeline), color: '#5d6878', dash: true }, { points: pad(plan.timeline), color: '#8b7cf6', fill: true }], { xLabels: xl })}
        <div class="legend"><span><i class="dot" style="background:#8b7cf6"></i>Your plan</span><span><i class="dot" style="background:#5d6878"></i>Minimums only${mins.finished ? ` (${plural(mins.months, 'month')})` : ' (never pays off)'}</span></div>
        ${saveM ? `<div class="sub" style="margin-top:8px">Your plan finishes ${plural(saveM, 'month')} sooner than paying minimums. Real minimums usually drop as balances drop, so minimums-only would take even longer than shown.</div>` : ''}
      </div>
    </div>

    <div class="stack">
      <div class="card"><h3>Cards <button class="link" onclick="App.cardSheet()">+ Add card</button></h3>
        <div class="list">${[...order.map((id) => live.find((c) => c.id === id)).filter(Boolean), ...live.filter((c) => !order.includes(c.id))].map((c) => {
          const util = c.credit_limit > 0 ? (c.balance / c.credit_limit) * 100 : null;
          const idx = order.indexOf(c.id); const cp = cardPlan[c.id];
          return `<div class="row tap" onclick="App.cardSheet(${c.id})" style="align-items:flex-start">
            <div class="order-num ${idx === 0 ? 'first' : ''}">${idx >= 0 ? idx + 1 : ic('tick')}</div>
            <div class="grow">
              <div style="display:flex;justify-content:space-between;gap:8px"><div class="title">${esc(c.name)}</div><div class="amt money">${fmt(c.balance)}</div></div>
              <div class="desc">${c.apr}% APR · min ${fmt0(c.min_payment)}${c.due_day_2 ? ' twice a month' : ''} · ${c.due_day_2 ? `due the ${ordinal(c.due_day)} & ${ordinal(c.due_day_2)}` : `${esc(checkLabel(c.effective_check ?? c.check_no))}${c.check_no === -1 ? ' (auto)' : ''}${c.due_day ? ` · due the ${ordinal(c.due_day)}` : ''}`}</div>
              ${util != null ? `<div class="bar thin" style="margin:8px 0 4px"><span style="width:${Math.min(100, util)}%;background:${utilColor(util)}"></span></div>
              <div class="desc">${Math.round(util)}% of ${fmt0(c.credit_limit)}${cp?.payoff_month ? ` · paid off ${monthsFromNow(cp.payoff_month)}` : c.balance <= 0 ? ' · paid off' : ''}</div>` : ''}
            </div></div>`;
        }).join('')}</div>
      </div>
      ${plan.finished && po.total_balance > 0 ? `<div class="callout good">${ic('trend')}<div>Once the cards are clear in <b>${monthsFromNow(plan.months)}</b>, the <b>${fmt(plan.monthly_budget)}</b> a month going to them is yours again — about ${fmt(plan.monthly_budget / 2)} a paycheck you could point at savings or a 401(k).</div></div>` : ''}
      ${creditTips()}
    </div>
  </div>`;
}
function creditTips() {
  return `<div class="card"><h3>Using cards to rebuild credit</h3>
    <div class="stack" style="gap:10px;font-size:14px">
      <div><b>Keep the balance low.</b> Scores look at how much of your limit you use. Under 30% is the usual rule of thumb; under 10% is better.</div>
      <div><b>Pay on time, every time.</b> Payment history is the biggest factor. Autopay the minimum as a safety net, then pay the rest yourself.</div>
      <div><b>Small, planned charges.</b> Gas or one bill on a card, paid off every month, builds history without building debt.</div>
      <div class="faint" style="font-size:12.5px">General info, not financial advice.</div>
    </div></div>`;
}

// ------------------------------------------------------------------ GOALS
function checksBetween(a, b) { return Math.max(1, Math.round((pd(b) - pd(a)) / 864e5 / 15.2)); }
function goalMath(g) {
  const left = Math.max(0, g.target - g.saved);
  let need = null, checks = null;
  if (g.target_date && left > 0) {
    const from = g.start_date && g.start_date > today() ? g.start_date : today();
    checks = checksBetween(from, g.target_date);
    need = left / checks;
  }
  const eta = g.per_check > 0 && left > 0 ? Math.ceil(left / g.per_check) : null;
  return { left, need, checks, eta };
}
function viewGoals() {
  const goals = S.state.goals;
  const totalPer = goals.filter((g) => g.active && g.per_check > 0 && (g.target <= 0 || g.saved < g.target)).reduce((a, g) => a + g.per_check, 0);
  if (!goals.length) {
    return `<div class="card"><div class="empty" style="padding:36px 10px">
      <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:6px">What are you saving for?</div>
      Each goal gets a set amount from every paycheck, moved into ${esc(acctBills())} with your bills.<br><br>
      <div class="btn-row" style="justify-content:center">
        <button class="btn primary" onclick="App.goalSheet(null, {name:'Emergency fund', target:1000, per_check:25, color:'#5eead4'})">Emergency fund</button>
        <button class="btn" onclick="App.goalSheet(null, {name:'Retirement starter', color:'#a78bfa'})">Retirement starter</button>
        <button class="btn" onclick="App.goalSheet(null, {name:'Something fun', color:'#f472b6'})">Something fun</button>
        <button class="btn ghost" onclick="App.goalSheet()">Custom</button>
      </div></div></div>`;
  }
  return `<div class="card" style="margin-bottom:14px;display:flex;align-items:center;gap:14px;flex-wrap:wrap">
      <div style="flex:1;min-width:200px"><div class="sub">Going to goals each paycheck</div><div style="font-size:26px;font-weight:750" class="money">${fmt(totalPer)}</div><div class="sub">${fmt(totalPer * 2)} a month · ${fmt(totalPer * 26)} over a year</div></div>
      <button class="btn primary" onclick="App.goalSheet()">${ic('plus')} New goal</button>
    </div>
    <div class="grid grid-2e">${goals.map((g) => {
      const m = goalMath(g); const p = g.target > 0 ? pct(g.saved, g.target) : null;
      return `<div class="card" style="${g.active ? '' : 'opacity:.55'}">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
          <div class="cat-ic" style="background:${g.color}22;color:${g.color}">${ic('goals')}</div>
          <div style="flex:1;min-width:0"><div class="title" style="font-weight:700;font-size:16px">${esc(g.name)}</div>
            <div class="sub">${g.per_check > 0 ? `${fmt(g.per_check)} per check` : 'No set amount per check'}${g.start_date && g.start_date > today() ? ` · starts ${fdate(g.start_date)}` : ''}${g.target_date ? ` · by ${fdate(g.target_date, { year: true })}` : ''}</div></div>
          <button class="icon-btn" onclick="App.goalSheet(${g.id})" aria-label="Edit">${ic('gear')}</button>
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between"><span style="font-size:24px;font-weight:750" class="money">${fmt(g.saved)}</span>${g.target > 0 ? `<span class="muted money">of ${fmt0(g.target)}</span>` : ''}</div>
        ${p != null ? `<div class="bar" style="margin:10px 0"><span style="width:${p}%;background:${g.color}"></span></div>` : ''}
        <div class="sub" style="min-height:20px">${g.target > 0 && m.left <= 0 ? '<span class="good">Goal reached.</span>'
          : m.need != null ? `${fmt(m.need)} per check gets you there by the date (${plural(m.checks, 'check')} left).${g.per_check > 0 && g.per_check < m.need - 0.5 ? ' <span class="warn">You\'re setting aside less than that.</span>' : ''}`
          : m.eta ? `About ${plural(m.eta, 'paycheck')} to go at this pace.` : ''}</div>
        <div class="btn-row" style="margin-top:12px"><button class="btn sm" onclick="App.goalMoney(${g.id}, 1)">${ic('plus')} Add money</button><button class="btn sm ghost" onclick="App.goalMoney(${g.id}, -1)">Take out</button></div>
      </div>`;
    }).join('')}</div>
    <div class="faint" style="font-size:12.5px;margin-top:14px">Saving toward a 401(k)? Retirement plans usually come out of your paycheck before it's deposited, so once you sign up, lower the paycheck amount in Settings to match what lands in your accounts.</div>`;
}

function billWindow(b) {
  const sc = b.schedule || {};
  const wrap = (x) => `<div class="desc" style="white-space:normal;margin-top:5px">${x}</div>`;
  if (sc.ended) return wrap(`<span class="badge">Ended ${fdate(b.end_date)}</span>`);
  const parts = [];
  if (b.start_date && b.start_date > today()) parts.push(`starts ${fdate(b.start_date)}`);
  if (b.end_date) parts.push(sc.remaining != null ? `${plural(sc.remaining, 'payment')} left, last on the ${fdate(sc.last)} check` : `ends ${fdate(b.end_date)}`);
  return parts.length ? wrap(`<span class="badge accent" style="white-space:normal">${parts.join(' · ')}</span>`) : '';
}

// ------------------------------------------------------------------ SETTINGS
function viewSettings() {
  const st = S.state, s = st.settings, d = st.deposit;
  const dayOpts = (v) => [...Array(28)].map((_, i) => i + 1).map((n) => `<option value="${n}" ${String(v) === String(n) ? 'selected' : ''}>${ordinal(n)}</option>`).join('') + `<option value="last" ${v === 'last' ? 'selected' : ''}>Last day</option>`;
  const billsBy = (n) => st.bills.filter((b) => (b.effective_check ?? b.check_no) === n);
  const groupTotal = (n) => billsBy(n).filter((b) => b.active && !b.schedule?.ended).reduce((a, b) => a + b.amount, 0);
  const cats = st.categories.filter((c) => !c.archived);
  const tp = themePref();
  return `<div class="grid grid-2e">
    <div class="stack">
      <div class="card"><h3>Appearance</h3>
        <div class="seg full">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button class="${tp === k ? 'on' : ''}" onclick="App.setTheme('${k}')">${l}</button>`).join('')}</div>
        <div class="sub" style="margin-top:8px">Saved on this device. System follows your phone or computer's setting.</div>
      </div>
      <div class="card"><h3>Paycheck</h3>
        <label class="field"><span>Take-home pay per check</span><div class="prefix"><input class="input" id="sPay" inputmode="decimal" value="${s.paycheck || ''}" placeholder="0.00"></div>
          <small>What actually lands in your accounts. Each check also lets you type the real amount.</small></label>
        <div class="field-row">
          <label class="field"><span>First payday</span><select class="input" id="sD1">${dayOpts(s.pay_day_1)}</select></label>
          <label class="field"><span>Second payday</span><select class="input" id="sD2">${dayOpts(s.pay_day_2)}</select></label>
        </div>
        <label class="field"><span>When a payday lands on a weekend</span><select class="input" id="sWk">
          <option value="before" ${s.weekend_shift === 'before' ? 'selected' : ''}>Paid the Friday before</option>
          <option value="after" ${s.weekend_shift === 'after' ? 'selected' : ''}>Paid the Monday after</option>
          <option value="none" ${s.weekend_shift === 'none' ? 'selected' : ''}>Paid on the day anyway</option></select></label>
        <label class="field"><span>Money shows up</span><select class="input" id="sEarly">
          ${[0, 1, 2, 3].map((n) => `<option value="${n}" ${Number(s.early_days || 0) === n ? 'selected' : ''}>${n === 0 ? 'On payday' : `${plural(n, 'day')} early`}</option>`).join('')}</select>
          <small>For early direct deposit. Each check starts the day the money actually lands.</small></label>
        <hr class="sep">
        <div class="field"><span>Upcoming raise</span><small>Enter your new take-home and the payday it starts. Every check from then on uses it, so you can plan ahead. On that day it becomes your regular paycheck.</small></div>
        <div class="field-row">
          <label class="field"><span>New take-home per check</span><div class="prefix"><input class="input" id="sRaise" inputmode="decimal" value="${s.raise_amount || ''}" placeholder="0.00"></div></label>
          <label class="field"><span>Starts on</span><input class="input" type="date" id="sRaiseDate" value="${s.raise_date || ''}"></label>
        </div>
        ${s.raise_date && s.raise_amount > 0 ? `<div class="callout good" style="margin-bottom:14px">${ic('trend')}<div>Checks from <b>${fdate(s.raise_date, { year: true })}</b> on will be <b>${fmt(s.raise_amount)}</b> — ${s.raise_amount >= s.paycheck ? `${fmt(s.raise_amount - s.paycheck)} more` : `${fmt(s.paycheck - s.raise_amount)} less`} per check, ${fmt((s.raise_amount - s.paycheck) * 2)} a month.</div></div>` : ''}
        <div class="btn-row"><button class="btn primary" onclick="App.savePaySettings()">Save paycheck</button>${s.raise_date ? `<button class="btn ghost" onclick="App.clearRaise()">Clear raise</button>` : ''}</div>
      </div>

      <div class="card"><h3>Accounts & direct deposit</h3>
        <div class="field-row">
          <label class="field"><span>Bills account</span><input class="input" id="sBA" value="${esc(s.bills_account)}"></label>
          <label class="field"><span>Spending account</span><input class="input" id="sSA" value="${esc(s.spending_account)}"></label>
        </div>
        <button class="btn sm ghost" onclick="App.swapAccounts()" style="margin:-4px 0 14px">${ic('swap')} Swap them</button>
        <div class="field"><span>How the split works</span>
          <div class="seg full"><button class="${s.deposit_mode !== 'fixed' ? 'on' : ''}" onclick="App.setDepositMode('auto')">Exact each check</button><button class="${s.deposit_mode === 'fixed' ? 'on' : ''}" onclick="App.setDepositMode('fixed')">Same every check</button></div>
          <small>${s.deposit_mode === 'fixed' ? `Your bills account gets the same amount from every check (easiest with payroll). Extra builds a cushion.` : `The app works out exactly what each check's bills need. You move the money yourself, or use the fixed amount below for payroll.`}</small>
        </div>
        <div class="callout" style="margin-bottom:14px">${ic('bank')}<div>
          Your ${esc(checkLabel(1))} needs <b>${fmt(d.checks[1].total)}</b> for planned stuff, and your ${esc(checkLabel(2))} needs <b>${fmt(d.checks[2].total)}</b>.
          With a ${fmt0(s.buffer)} buffer, a fixed deposit of <b>${fmt0(d.recommended_fixed)}</b> to ${esc(acctBills())} covers either one, leaving about <b>${fmt(d.free_fixed)}</b> per check for ${esc(acctSpend())}.</div></div>
        <div class="field-row">
          <label class="field"><span>Fixed deposit to bills</span><div class="prefix"><input class="input" id="sFix" inputmode="decimal" value="${s.bills_deposit || ''}" placeholder="${d.recommended_fixed}"></div></label>
          <label class="field"><span>Buffer</span><div class="prefix"><input class="input" id="sBuf" inputmode="decimal" value="${s.buffer}"></div></label>
        </div>
        <div class="btn-row"><button class="btn primary" onclick="App.saveAccounts()">Save accounts</button><button class="btn" onclick="App.useRecommended()">Use ${fmt0(d.recommended_fixed)}</button></div>
      </div>

      <div class="card"><h3>Your data</h3>
        <div class="sub" style="margin-bottom:12px">Everything lives in one SQLite file on your server. Nothing is sent anywhere else.</div>
        <div class="btn-row">
          <a class="btn" href="/api/export" download>Download backup</a>
          <a class="btn" href="/api/export/transactions.csv" download>Spending CSV</a>
          <label class="btn ghost">Restore backup<input type="file" accept=".json,application/json" hidden onchange="App.importFile(this.files[0])"></label>
        </div>
      </div>
    </div>

    <div class="stack">
      <div class="card"><h3>Bills <button class="link" onclick="App.billSheet()">+ Add bill</button></h3>
        <div class="sub" style="margin:-4px 0 8px">Pick which paycheck covers each bill. New pay periods pick these up automatically.</div>
        ${[0, 1, 2].filter((n) => n !== 0 || billsBy(0).length).map((n) => `<div class="day-head"><span>${n === 0 ? 'Every check' : esc(checkLabel(n))}</span><span class="money">${fmt(groupTotal(n))}</span></div>
          ${billsBy(n).length ? billsBy(n).map((b) => `<div class="row tap" onclick="App.billSheet(${b.id})" style="${b.active && !b.schedule?.ended ? '' : 'opacity:.5'}">
            <div class="grow"><div class="title">${esc(b.name)}${b.bill_type ? ` <span class="badge accent">${esc(b.bill_type)}</span>` : ''}${b.check_no === -1 ? ' <span class="badge">Auto</span>' : ''}</div><div class="desc">${b.check_no === 0 ? 'Paid from both checks' : b.due_day ? `Due the ${ordinal(b.due_day)}` : 'No due day'}${b.pay_with !== 'bank' ? ` · <span class="badge card">on ${esc(methodLabel(b.pay_with))}</span>` : ''}${b.active ? '' : ' · paused'}</div>${billWindow(b)}</div>
            <div class="amt money">${fmt(b.amount)}</div></div>`).join('') : `<div class="empty" style="padding:12px">No bills on this check.</div>`}`).join('')}
      </div>

      <div class="card"><h3>Spending categories <button class="link" onclick="App.catSheet()">+ Add</button></h3>
        <div class="list">${cats.map((c) => `<div class="row tap" onclick="App.catSheet(${c.id})"><span class="dot" style="background:${c.color}"></span><div class="grow"><div class="title">${esc(c.name)}</div></div><span class="badge ${c.kind}">${c.kind}</span></div>`).join('')}</div>
      </div>
      ${st.auth ? `<a class="btn ghost" href="/logout">Sign out</a>` : ''}
    </div>
  </div>`;
}

// ------------------------------------------------------------------ sheets
let sheetOnClose = null;
function openSheet(title, body, onClose) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="grab"></div><h2><span>${title}</span><button class="close" onclick="App.closeSheet()" aria-label="Close">${ic('x')}</button></h2>${body}`;
  sh.classList.add('open'); $('#backdrop').classList.add('open');
  sheetOnClose = onClose || null;
  setTimeout(() => { const f = sh.querySelector('[autofocus]'); if (f && matchMedia('(min-width: 700px)').matches) f.focus(); }, 60);
}
function closeSheet() {
  $('#sheet').classList.remove('open'); $('#backdrop').classList.remove('open');
  if (sheetOnClose) { const f = sheetOnClose; sheetOnClose = null; f(); }
}
const val = (id) => $(`#${id}`)?.value ?? '';

// quick add / edit spending
let Q = {};
function quickAdd(t) {
  const editing = !!t;
  const cats = S.state.categories.filter((c) => !c.archived);
  Q = t ? { ...t, back: t.amount < 0, amount: Math.abs(t.amount) } : { amount: '', category_id: null, kind: '', note: '', date: today(), method: 'spending', back: false };
  const cards = S.state.cards.filter((c) => c.active);
  openSheet(editing ? (Q.back ? 'Edit money back' : 'Edit purchase') : 'Log spending', `
    <div class="seg full" id="qMode" style="margin-bottom:6px">
      <button data-k="spent" class="${Q.back ? '' : 'on'}" onclick="App.qMode(false)">I spent</button>
      <button data-k="back" class="${Q.back ? 'on' : ''}" onclick="App.qMode(true)">Money back</button></div>
    <div class="amount-entry"><div class="amt-wrap"><span>$</span><input id="qAmt" inputmode="decimal" placeholder="0.00" value="${Q.amount ? Q.amount : ''}" autofocus></div>
      <div class="hint" id="qHint">${editing ? '' : `${fmt(S.period.free_left)} free this check`}</div></div>
    <div class="sub" id="qBackNote" style="margin:-6px 0 12px;${Q.back ? '' : 'display:none'}">For refunds or someone paying you back. Pick the category it was spent on (e.g. Eating out) and it comes off that spending and goes back into your free money.</div>
    <div class="cat-grid">${cats.map((c) => `<button class="cat-chip ${Q.category_id === c.id ? 'on' : ''}" style="--c:${c.color}" data-cat="${c.id}" onclick="App.qCat(${c.id})"><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</button>`).join('')}</div>
    <div class="faint" style="font-size:12px;margin:-6px 0 12px">Tap a category again to leave it uncategorized.</div>
    <div class="field"><span>Need or want?</span><div class="seg full" id="qKind">
      <button data-k="need" class="${Q.kind === 'need' ? 'on' : ''}" onclick="App.qKind('need')">Need</button>
      <button data-k="want" class="${Q.kind === 'want' ? 'on' : ''}" onclick="App.qKind('want')">Want</button></div></div>
    <label class="field"><span>What was it?</span><input class="input" id="qNote" placeholder="${Q.back ? 'Sam paid me back for lunch' : 'Lunch at …'}" value="${esc(Q.note)}"></label>
    <div class="field-row">
      <label class="field"><span id="qMethodLabel">${Q.back ? 'Went into' : 'Paid with'}</span><select class="input" id="qMethod">
        <option value="spending">${esc(acctSpend())}</option>
        <option value="bank" ${Q.method === 'bank' ? 'selected' : ''}>${esc(acctBills())}</option>
        ${cards.map((c) => `<option value="card:${c.id}" ${Q.method === 'card:' + c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Date</span><input class="input" type="date" id="qDate" value="${Q.date}"></label>
    </div>
    <div class="btn-row">${editing ? `<button class="btn danger" onclick="App.deleteTxn(${t.id})">Delete</button>` : ''}<button class="btn primary" style="flex:1" onclick="App.saveTxn()">${editing ? 'Save' : 'Log it'}</button></div>`);
  const qa = $('#qAmt');
  const size = () => { qa.style.width = `${Math.max(4, qa.value.length) + 0.3}ch`; };
  qa.addEventListener('input', size); size();
  qa.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveTxn(); });
}
function qMode(back) {
  Q.back = back;
  document.querySelectorAll('#qMode button').forEach((b) => b.classList.toggle('on', (b.dataset.k === 'back') === back));
  $('#qBackNote').style.display = back ? '' : 'none';
  $('#qMethodLabel').textContent = back ? 'Went into' : 'Paid with';
  $('#qNote').placeholder = back ? 'Sam paid me back for lunch' : 'Lunch at …';
}
function qCat(id) {
  if (Q.category_id === id) {   // tap again to clear (uncategorized)
    Q.category_id = null;
    document.querySelectorAll('.cat-chip').forEach((b) => b.classList.remove('on'));
    return;
  }
  Q.category_id = id;
  document.querySelectorAll('.cat-chip').forEach((b) => b.classList.toggle('on', Number(b.dataset.cat) === id));
  const c = catById(id); if (c) qKind(c.kind);
}
function qKind(k) { Q.kind = k; document.querySelectorAll('#qKind button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); }
async function saveTxn() {
  const amount = num(val('qAmt'));
  if (amount <= 0) { toast('Enter an amount'); $('#qAmt').focus(); return; }
  const body = { amount: Q.back ? -amount : amount, category_id: Q.category_id, kind: Q.kind || (catById(Q.category_id)?.kind ?? 'want'), note: val('qNote').trim(), date: val('qDate') || today(), method: val('qMethod') };
  await guard(() => (Q.id ? api('PUT', `/api/transactions/${Q.id}`, body) : api('POST', '/api/transactions', body)));
  const wasNew = !Q.id;
  closeSheet(); await refresh();
  toast(wasNew ? `${Q.back ? `Added ${fmt(amount)} back` : `Logged ${fmt(amount)}`} · ${fmt(S.period.free_left)} left this check` : 'Saved');
}
async function editTxn(id) {
  let t = (S._txns || []).concat(S._recent || []).find((x) => x.id === id);
  if (!t) t = (await GET('/api/transactions?limit=500')).find((x) => x.id === id);
  if (t) quickAdd(t);
}
async function deleteTxn(id) {
  if (!confirm('Delete this purchase?')) return;
  await guard(() => api('DELETE', `/api/transactions/${id}`)); closeSheet(); await refresh(); toast('Deleted');
}

// period items
function findItem(id) { return [...S.viewPeriod.items, ...S.period.items].find((i) => i.id === id); }
async function togglePaid(id, paid) {
  const r = await guard(() => api('PUT', `/api/items/${id}`, { paid: !!paid }));
  await loadAll(); if (S.viewPeriod.period.id === r.period.id) S.viewPeriod = r; render();
  if (paid) toast('Marked paid');
}
function payWithOptions(cur) {
  return `<option value="bank">${esc(acctBills())}</option>` + S.state.cards.filter((c) => c.active).map((c) => `<option value="card:${c.id}" ${cur === 'card:' + c.id ? 'selected' : ''}>${esc(c.name)} (builds credit)</option>`).join('');
}
function editItem(id) {
  const i = findItem(id); if (!i) return;
  const canPayWith = i.kind === 'bill' || i.kind === 'oneoff';
  openSheet('Edit for this check', `
    <label class="field"><span>Name</span><input class="input" id="iName" value="${esc(i.name)}"></label>
    <div class="field-row">
      <label class="field"><span>Amount</span><div class="prefix"><input class="input" id="iAmt" inputmode="decimal" value="${i.amount}"></div></label>
      <label class="field"><span>Due</span><input class="input" type="date" id="iDue" value="${i.due_date || ''}"></label>
    </div>
    ${canPayWith ? `<label class="field"><span>Pay it from</span><select class="input" id="iPay">${payWithOptions(i.pay_with)}</select>
      <small>Put a bill on a card and pay the card off to build credit. Marking it paid adds the charge to that card.</small></label>` : ''}
    <div class="sub" style="margin-bottom:14px">Changes here only affect this paycheck. To change it for every check, edit it in Settings${i.kind.startsWith('card') ? ' or on the Cards tab' : i.kind === 'goal' ? ' or on the Goals tab' : ''}.</div>
    <div class="btn-row"><button class="btn danger" onclick="App.deleteItem(${i.id})">Remove from this check</button><button class="btn primary" style="flex:1" onclick="App.saveItem(${i.id})">Save</button></div>`);
}
async function saveItem(id) {
  const body = { name: val('iName'), amount: num(val('iAmt')), due_date: val('iDue') };
  if ($('#iPay')) body.pay_with = val('iPay');
  const r = await guard(() => api('PUT', `/api/items/${id}`, body));
  closeSheet(); await loadAll(); if (S.viewPeriod.period.id === r.period.id) S.viewPeriod = r; render();
}
async function deleteItem(id) {
  const r = await guard(() => api('DELETE', `/api/items/${id}`));
  closeSheet(); await loadAll(); if (S.viewPeriod.period.id === r.period.id) S.viewPeriod = r; render();
}
function oneOffSheet() {
  openSheet('One-time bill', `
    <label class="field"><span>What is it?</span><input class="input" id="oName" placeholder="Car registration" autofocus></label>
    <div class="field-row">
      <label class="field"><span>Amount</span><div class="prefix"><input class="input" id="oAmt" inputmode="decimal"></div></label>
      <label class="field"><span>Due</span><input class="input" type="date" id="oDue"></label>
    </div>
    <label class="field"><span>Pay it from</span><select class="input" id="oPay">${payWithOptions('bank')}</select></label>
    <button class="btn primary block" onclick="App.saveOneOff()">Add to this check</button>`);
}
async function saveOneOff() {
  if (!val('oName').trim()) return toast('Give it a name');
  S.viewPeriod = await guard(() => api('POST', `/api/periods/${S.viewPeriod.period.id}/items`, { name: val('oName').trim(), amount: num(val('oAmt')), due_date: val('oDue'), pay_with: val('oPay') }));
  closeSheet(); await refresh();
}
async function refreshPeriod() {
  S.viewPeriod = await guard(() => api('POST', `/api/periods/${S.viewPeriod.period.id}/refresh`));
  await refresh(); toast('Added any missing bills, payments and savings');
}
function incomeSheet() {
  const p = S.viewPeriod;
  openSheet('This paycheck', `
    <label class="field"><span>Actual take-home</span><div class="prefix"><input class="input" id="incAmt" inputmode="decimal" value="${p.period.income_actual ?? ''}" placeholder="${p.period.income_expected}" autofocus></div>
      <small>Leave blank to use your usual ${fmt(p.period.income_expected)}.</small></label>
    <button class="btn primary block" onclick="App.saveIncome()">Save</button>`);
}
async function saveIncome() {
  const v = val('incAmt').trim();
  S.viewPeriod = await guard(() => api('PUT', `/api/periods/${S.viewPeriod.period.id}`, { income_actual: v === '' ? null : num(v) }));
  closeSheet(); await refresh();
}
async function shiftPeriod(d) { S.viewPeriod = await guard(() => GET(`/api/period?date=${d}`)); render(); }

// bills
function billSheet(id, preset = {}) {
  const b = id ? S.state.bills.find((x) => x.id === id) : { name: '', amount: '', check_no: -1, due_day: '', pay_with: 'bank', active: 1, ...preset };
  openSheet(id ? 'Edit bill' : 'New bill', `
    <div class="field-row">
      <label class="field"><span>Name</span><input class="input" id="bName" value="${esc(b.name)}" placeholder="Rent" autofocus></label>
      <label class="field"><span>Type</span><input class="input" id="bType" list="billTypes" value="${esc(b.bill_type || '')}" placeholder="Essentials" autocomplete="off"></label>
    </div>
    <datalist id="billTypes">${[...new Set([...S.state.bill_types, 'Essentials', 'Subscriptions', 'Family', 'Loans', 'Utilities', 'Insurance'])].map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <div class="field-row">
      <label class="field"><span>Amount</span><div class="prefix"><input class="input" id="bAmt" inputmode="decimal" value="${b.amount}"></div></label>
      <label class="field"><span>Due day of month</span><input class="input" id="bDue" type="number" min="1" max="31" value="${b.due_day ?? ''}" placeholder="1–31" oninput="App.billHint()"></label>
    </div>
    <label class="field"><span>Paid from which check?</span><select class="input" id="bChk" onchange="App.billHint()">
      <option value="-1" ${b.check_no === -1 ? 'selected' : ''}>Automatic (by due date)</option>
      <option value="0" ${b.check_no === 0 ? 'selected' : ''}>Every check</option>
      <option value="1" ${b.check_no === 1 ? 'selected' : ''}>${esc(checkLabel(1))}</option>
      <option value="2" ${b.check_no === 2 ? 'selected' : ''}>${esc(checkLabel(2))}</option></select>
      <small id="bHint"></small></label>
    <label class="field"><span>Pay it from</span><select class="input" id="bPay">${payWithOptions(b.pay_with)}</select></label>
    <div class="field-row">
      <label class="field"><span>Starts (optional)</span><input class="input" type="date" id="bStart" value="${b.start_date || ''}"></label>
      <label class="field"><span>Ends (optional)</span><input class="input" type="date" id="bEnd" value="${b.end_date || ''}"></label>
    </div>
    <div class="sub" style="margin:-6px 0 14px">For temporary bills. It only shows up on paychecks from the start date through the end date. Leave both blank for a bill that just keeps going. Saving updates upcoming paychecks; for the check you're on now, use <b>Pull in new bills</b> on the Paycheck tab.</div>
    <label class="field" style="display:flex;align-items:center;gap:10px"><input type="checkbox" id="bAct" ${b.active ? 'checked' : ''} style="width:20px;height:20px;accent-color:#8b7cf6"> <span style="font-size:14px;color:var(--text)">Active</span></label>
    <div class="btn-row">${id ? `<button class="btn danger" onclick="App.delThing('bills', ${id})">Delete</button>` : ''}<button class="btn primary" style="flex:1" onclick="App.saveBill(${id || 0})">Save bill</button></div>`);
  billHint();
}
function autoCheck(due) {
  const s = S.state.settings;
  const days = [s.pay_day_1, s.pay_day_2].map((v) => (v === 'last' ? 30 : Number(v))).sort((a, b) => a - b);
  const t = Number(due);
  return t >= days[1] ? 2 : t >= days[0] ? 1 : 2;
}
function goalHint() {
  const h = $('#gHint'); if (!h) return;
  const target = num(val('gTarget')), saved = num(val('gSaved')), per = num(val('gPer'));
  const start = val('gStart'), end = val('gDate');
  const from = start && start > today() ? start : today();
  const bits = [];
  if (start && start > today()) bits.push(`Savings starts on your first paycheck on or after ${fdate(start)}.`);
  if (end && target > saved) {
    const n = checksBetween(from, end); const need = (target - saved) / n;
    bits.push(`${plural(n, 'paycheck')} until ${fdate(end, { year: true })} — <b style="color:var(--accent-2)">${fmt(need)}</b> per check reaches ${fmt0(target)}.` + (per > 0 && per < need - 0.5 ? ' <span class="warn">Your amount is short of that.</span>' : ''));
  } else if (!end && target > saved && per > 0) {
    bits.push(`At ${fmt(per)} per check, about ${plural(Math.ceil((target - saved) / per), 'paycheck')} to reach ${fmt0(target)}.`);
  }
  bits.push('This amount is added to every paycheck automatically.');
  h.innerHTML = bits.join(' ');
}
function autoPhrase(due) {
  // "paid from the 25th check before it" / "paid on payday from the 25th check"
  const k = autoCheck(due); const st = S.state.settings;
  const days = [st.pay_day_1, st.pay_day_2].map((v) => (v === 'last' ? 30 : Number(v))).sort((a, b) => a - b);
  const hl = `<b style="color:var(--accent-2)">${esc(checkLabel(k))}</b>`;
  return days[k - 1] === Number(due) ? `that's payday, so it comes out of the ${hl}` : `paid from the ${hl} before it`;
}
function cardHint() {
  const h = $('#cHint'); if (!h) return;
  const mode = Number(val('cChk'));
  const dues = [Number(val('cDue')), Number(val('cDue2'))].filter((d) => d >= 1 && d <= 31);
  const hl = (t) => `<b style="color:var(--accent-2)">${esc(t)}</b>`;
  if (!dues.length) { h.innerHTML = mode === -1 ? 'Enter the due day and the minimum comes out of the latest paycheck on or before it.' : 'The minimum always comes out of this check.'; return; }
  if (dues.length === 2) {
    h.innerHTML = mode === -1
      ? `Due the ${ordinal(dues[0])} → ${autoPhrase(dues[0])}. Due the ${ordinal(dues[1])} → ${autoPhrase(dues[1])}.`
      : `Both minimums (the ${ordinal(dues[0])} and ${ordinal(dues[1])}) come out of this check.`;
    return;
  }
  h.innerHTML = mode === -1
    ? `Due the ${ordinal(dues[0])} → ${autoPhrase(dues[0])}.`
    : 'The minimum always comes out of this check.';
}
function billHint() {
  const h = $('#bHint'); if (!h) return;
  const mode = Number(val('bChk')); const due = Number(val('bDue'));
  if (mode === -1) {
    h.innerHTML = due >= 1 && due <= 31
      ? `Due the ${ordinal(due)} → ${autoPhrase(due)}.`
      : 'Enter a due day and it comes out of the latest paycheck on or before it.';
  } else if (mode === 0) h.innerHTML = 'Comes out of both paychecks. The amount is per check.';
  else h.innerHTML = 'Always paid from this check.';
}
function segPick(gid, btn) { document.querySelectorAll(`#${gid} button`).forEach((b) => b.classList.toggle('on', b === btn)); }
const segVal = (gid, attr = 'n') => $(`#${gid} button.on`)?.dataset[attr];
async function saveBill(id) {
  const body = { name: val('bName').trim(), amount: num(val('bAmt')), due_day: val('bDue'), check_no: Number(val('bChk')), pay_with: val('bPay'), active: $('#bAct').checked ? 1 : 0, start_date: val('bStart'), end_date: val('bEnd'), bill_type: val('bType').trim() };
  if (!body.name) return toast('Give it a name');
  if (body.check_no === -1 && !body.due_day) return toast('Automatic needs a due day — add one or pick a check');
  if (body.start_date && body.end_date && body.end_date < body.start_date) return toast('The end date is before the start date');
  await guard(() => (id ? api('PUT', `/api/bills/${id}`, body) : api('POST', '/api/bills', body)));
  closeSheet(); await refresh();
  toast('Bill saved · future checks updated');
}
async function delThing(kind, id) {
  if (!confirm('Delete this? This can\'t be undone.')) return;
  await guard(() => api('DELETE', `/api/${kind}/${id}`)); closeSheet(); await refresh();
}

// cards
async function cardSheet(id) {
  const c = id ? cardById(id) : { name: '', balance: '', apr: '', min_payment: '', credit_limit: '', due_day: '', check_no: -1, color: '#f472b6', active: 1 };
  const events = id ? await GET(`/api/cards/${id}/events`) : [];
  openSheet(id ? esc(c.name) : 'New card', `
    <label class="field"><span>Card name</span><input class="input" id="cName" value="${esc(c.name)}" placeholder="Capital One Platinum"></label>
    <div class="field-row">
      <label class="field"><span>Balance owed</span><div class="prefix"><input class="input" id="cBal" inputmode="decimal" value="${c.balance}"></div></label>
      <label class="field"><span>APR</span><div class="prefix pct"><input class="input" id="cApr" inputmode="decimal" value="${c.apr}" placeholder="29.99"></div></label>
    </div>
    <div class="field-row">
      <label class="field"><span>Minimum payment${c.due_day_2 ? ' (each)' : ''}</span><div class="prefix"><input class="input" id="cMin" inputmode="decimal" value="${c.min_payment}"></div></label>
      <label class="field"><span>Credit limit</span><div class="prefix"><input class="input" id="cLim" inputmode="decimal" value="${c.credit_limit}"></div></label>
    </div>
    <div class="field-row">
      <label class="field"><span>Due day</span><input class="input" id="cDue" type="number" min="1" max="31" value="${c.due_day ?? ''}" oninput="App.cardHint()"></label>
      <label class="field"><span>2nd due day (optional)</span><input class="input" id="cDue2" type="number" min="1" max="31" value="${c.due_day_2 ?? ''}" placeholder="If due twice a month" oninput="App.cardHint()"></label>
    </div>
    <label class="field"><span>Minimum paid from</span><select class="input" id="cChk" onchange="App.cardHint()">
      <option value="-1" ${c.check_no === -1 ? 'selected' : ''}>Automatic (by due date)</option>
      <option value="1" ${c.check_no === 1 ? 'selected' : ''}>${esc(checkLabel(1))}</option>
      <option value="2" ${c.check_no === 2 ? 'selected' : ''}>${esc(checkLabel(2))}</option></select></label>
    <div class="sub" id="cHint" style="margin:-6px 0 14px"></div>
    <div class="btn-row" style="margin-bottom:6px">${id ? `<button class="btn danger" onclick="App.delThing('cards', ${id})">Delete</button>` : ''}<button class="btn primary" style="flex:1" onclick="App.saveCard(${id || 0})">Save card</button></div>
    ${id ? `<hr class="sep">
      <div class="field"><span>Log a payment or charge</span>
        <div class="field-row"><div class="prefix"><input class="input" id="evAmt" inputmode="decimal" placeholder="Amount"></div>
        <select class="input" id="evType"><option value="payment">Payment</option><option value="charge">Charge</option><option value="interest">Interest / fee</option></select></div></div>
      <button class="btn block" onclick="App.cardEvent(${id})">Log it</button>
      <div class="sub" style="margin:12px 0 4px">When your statement comes, update the balance above so interest is included.</div>
      <div class="list">${events.slice(0, 15).map((e) => `<div class="row"><div class="grow"><div class="title">${esc(e.note || e.type)}</div><div class="desc">${fdate(e.date, { year: true })} · ${e.type}</div></div>
        <div class="amt money ${e.amount < 0 ? 'good' : ''}">${e.amount < 0 ? '−' : '+'}${fmt(Math.abs(e.amount))}</div></div>`).join('') || '<div class="empty">No activity yet.</div>'}</div>` : ''}`);
  cardHint();
}
async function saveCard(id) {
  const body = { name: val('cName').trim(), balance: num(val('cBal')), apr: num(val('cApr')), min_payment: num(val('cMin')), credit_limit: num(val('cLim')), due_day: val('cDue'), due_day_2: val('cDue2'), check_no: Number(val('cChk')) };
  if (body.due_day_2 && !body.due_day) { body.due_day = body.due_day_2; body.due_day_2 = ''; }
  if (!body.name) return toast('Give the card a name');
  if (body.check_no === -1 && !body.due_day) return toast('Automatic needs a due day — add one or pick a check');
  await guard(() => (id ? api('PUT', `/api/cards/${id}`, body) : api('POST', '/api/cards', body)));
  closeSheet(); S.debtPreview = null; await refresh(); toast('Card saved');
}
async function cardEvent(id) {
  const amount = num(val('evAmt')); if (amount <= 0) return toast('Enter an amount');
  await guard(() => api('POST', `/api/cards/${id}/events`, { amount, type: val('evType'), note: val('evType') === 'payment' ? 'Payment' : '' }));
  S.debtPreview = null; await refresh(); cardSheet(id); toast('Logged');
}

// debt planner
let prevTimer;
function previewExtra(v, fromRange) {
  S.debtExtra = num(v);
  if (fromRange) { const i = $('#extraIn'); if (i) i.value = S.debtExtra || ''; }
  clearTimeout(prevTimer);
  prevTimer = setTimeout(runPreview, 220);
}
async function runPreview() {
  const s = S.state.settings;
  S.debtPreview = await GET(`/api/payoff?extra=${S.debtExtra ?? s.extra_debt_per_check}&strategy=${S.debtStrategy || s.strategy}`);
  const focused = document.activeElement?.id; const pos = document.activeElement?.selectionStart;
  render();
  if (focused === 'extraIn') { const i = $('#extraIn'); i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} }
}
function setStrategy(k) { S.debtStrategy = k; runPreview(); }
async function savePlan() {
  await guard(() => api('PUT', '/api/settings', { strategy: S.debtStrategy || S.state.settings.strategy, extra_debt_per_check: S.debtExtra ?? S.state.settings.extra_debt_per_check }));
  S.debtPreview = null; S.debtStrategy = null; S.debtExtra = null;
  await refresh(); toast('Plan saved — future paychecks will include it');
}

// goals
function goalSheet(id, preset = {}) {
  const g = id ? S.state.goals.find((x) => x.id === id) : { name: '', target: '', saved: 0, per_check: '', target_date: '', start_date: '', color: '#5eead4', active: 1, ...preset };
  const colors = ['#5eead4', '#8b7cf6', '#f472b6', '#fbbf24', '#60a5fa', '#a3e635', '#fb923c'];
  openSheet(id ? 'Edit goal' : 'New goal', `
    <label class="field"><span>Goal</span><input class="input" id="gName" value="${esc(g.name)}" placeholder="Emergency fund"></label>
    <div class="field-row">
      <label class="field"><span>Target (optional)</span><div class="prefix"><input class="input" id="gTarget" inputmode="decimal" value="${g.target || ''}" oninput="App.goalHint()"></div></label>
      <label class="field"><span>Saved so far</span><div class="prefix"><input class="input" id="gSaved" inputmode="decimal" value="${g.saved || ''}" oninput="App.goalHint()"></div></label>
    </div>
    <label class="field"><span>From each paycheck</span><div class="prefix"><input class="input" id="gPer" inputmode="decimal" value="${g.per_check || ''}" oninput="App.goalHint()"></div></label>
    <div class="field-row">
      <label class="field"><span>Start saving (optional)</span><input class="input" type="date" id="gStart" value="${g.start_date || ''}" onchange="App.goalHint()"></label>
      <label class="field"><span>Goal date (optional)</span><input class="input" type="date" id="gDate" value="${g.target_date || ''}" onchange="App.goalHint()"></label>
    </div>
    <div class="sub" id="gHint" style="margin:-6px 0 14px"></div>
    <div class="field"><span>Color</span><div class="btn-row" id="gColor">${colors.map((c) => `<button data-c="${c}" class="${g.color === c ? 'on' : ''}" onclick="App.segPick('gColor', this)" style="width:34px;height:34px;border-radius:10px;border:2px solid ${g.color === c ? 'var(--text)' : 'transparent'};background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
    <label class="field" style="display:flex;align-items:center;gap:10px"><input type="checkbox" id="gAct" ${g.active ? 'checked' : ''} style="width:20px;height:20px;accent-color:#8b7cf6"> <span style="font-size:14px;color:var(--text)">Active (include in paychecks)</span></label>
    <div class="btn-row">${id ? `<button class="btn danger" onclick="App.delThing('goals', ${id})">Delete</button>` : ''}<button class="btn primary" style="flex:1" onclick="App.saveGoal(${id || 0})">Save goal</button></div>`);
  goalHint();
  document.querySelectorAll('#gColor button').forEach((b) => b.addEventListener('click', () => document.querySelectorAll('#gColor button').forEach((x) => (x.style.borderColor = x === b ? 'var(--text)' : 'transparent'))));
}
async function saveGoal(id) {
  const body = { name: val('gName').trim(), target: num(val('gTarget')), saved: num(val('gSaved')), per_check: num(val('gPer')), target_date: val('gDate'), start_date: val('gStart'), color: segVal('gColor', 'c') || '#5eead4', active: $('#gAct').checked ? 1 : 0 };
  if (!body.name) return toast('Give the goal a name');
  if (body.start_date && body.target_date && body.target_date <= body.start_date) return toast('The goal date needs to be after the start date');
  await guard(() => (id ? api('PUT', `/api/goals/${id}`, body) : api('POST', '/api/goals', body)));
  closeSheet(); await refresh(); toast('Goal saved');
}
function goalMoney(id, sign) {
  const g = S.state.goals.find((x) => x.id === id);
  openSheet(sign > 0 ? `Add to ${esc(g.name)}` : `Take out of ${esc(g.name)}`, `
    <div class="amount-entry"><div class="amt-wrap"><span>$</span><input id="gmAmt" inputmode="decimal" placeholder="0.00" autofocus style="width:6ch"></div></div>
    <label class="field"><span>Note</span><input class="input" id="gmNote" placeholder="${sign > 0 ? 'Birthday money' : 'Car repair'}"></label>
    <button class="btn primary block" onclick="App.saveGoalMoney(${id}, ${sign})">${sign > 0 ? 'Add' : 'Take out'}</button>`);
}
async function saveGoalMoney(id, sign) {
  const a = num(val('gmAmt')); if (a <= 0) return toast('Enter an amount');
  await guard(() => api('POST', `/api/goals/${id}/events`, { amount: a * sign, note: val('gmNote') }));
  closeSheet(); await refresh();
}

// categories
function catSheet(id) {
  const c = id ? catById(id) : { name: '', color: '#8b7cf6', kind: 'want' };
  openSheet(id ? 'Edit category' : 'New category', `
    <label class="field"><span>Name</span><input class="input" id="kName" value="${esc(c.name)}"></label>
    <div class="field-row">
      <label class="field"><span>Color</span><input class="input" type="color" id="kColor" value="${c.color}" style="padding:4px"></label>
      <div class="field"><span>Usually a</span><div class="seg full" id="kKind"><button data-n="need" class="${c.kind === 'need' ? 'on' : ''}" onclick="App.segPick('kKind', this)">Need</button><button data-n="want" class="${c.kind === 'want' ? 'on' : ''}" onclick="App.segPick('kKind', this)">Want</button></div></div>
    </div>
    <div class="btn-row">${id ? `<button class="btn danger" onclick="App.delThing('categories', ${id})">Hide</button>` : ''}<button class="btn primary" style="flex:1" onclick="App.saveCat(${id || 0})">Save</button></div>`);
}
async function saveCat(id) {
  const body = { name: val('kName').trim(), color: val('kColor'), kind: segVal('kKind') || 'want' };
  if (!body.name) return toast('Give it a name');
  await guard(() => (id ? api('PUT', `/api/categories/${id}`, body) : api('POST', '/api/categories', body)));
  closeSheet(); await refresh();
}

// settings actions
async function saveSettings(body, msg = 'Saved') { await guard(() => api('PUT', '/api/settings', body)); await refresh(); toast(msg); }
function clearRaise() { saveSettings({ raise_amount: 0, raise_date: '' }, 'Raise cleared'); }
function savePaySettings() { saveSettings({ raise_amount: num(val('sRaise')), raise_date: val('sRaiseDate'), paycheck: num(val('sPay')), pay_day_1: val('sD1') === 'last' ? 'last' : Number(val('sD1')), pay_day_2: val('sD2') === 'last' ? 'last' : Number(val('sD2')), weekend_shift: val('sWk'), early_days: Number(val('sEarly')) }, 'Paycheck saved'); }
function saveAccounts() { saveSettings({ bills_account: val('sBA').trim() || 'Bills', spending_account: val('sSA').trim() || 'Spending', bills_deposit: num(val('sFix')), buffer: num(val('sBuf')) }); }
function swapAccounts() { const s = S.state.settings; saveSettings({ bills_account: s.spending_account, spending_account: s.bills_account }, 'Swapped'); }
function setDepositMode(m) { saveSettings({ deposit_mode: m, ...(m === 'fixed' && !S.state.settings.bills_deposit ? { bills_deposit: S.state.deposit.recommended_fixed } : {}) }); }
function useRecommended() { saveSettings({ deposit_mode: 'fixed', bills_deposit: S.state.deposit.recommended_fixed }, `Fixed deposit set to ${fmt0(S.state.deposit.recommended_fixed)}`); }
function finishSetup() { saveSettings({ setup_done: true }, 'Setup hidden — everything is in Settings'); }
async function importFile(f) {
  if (!f) return;
  if (!confirm('Restoring replaces everything currently in the app with the backup. Continue?')) return;
  const data = JSON.parse(await f.text());
  await guard(() => api('POST', '/api/import', data)); S.viewPeriod = null; await refresh(); toast('Backup restored');
}

// ------------------------------------------------------------------ theme (saved per device)
function themePref() { try { return localStorage.getItem('mira.theme') || 'system'; } catch (_) { return 'system'; } }
function applyTheme(pref = themePref()) {
  const light = pref === 'light' || (pref === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = light ? '#f4f5f9' : '#0c0f14';
}
function setTheme(pref) {
  try { localStorage.setItem('mira.theme', pref); } catch (_) {}
  applyTheme(pref); render();
}
applyTheme();
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (themePref() === 'system') { applyTheme(); render(); } });

// ------------------------------------------------------------------ boot
window.App = {
  go, closeSheet, togglePaid, editItem, saveItem, deleteItem, oneOffSheet, saveOneOff, refreshPeriod, incomeSheet, saveIncome, shiftPeriod,
  quickAdd, qCat, qKind, qMode, saveTxn, editTxn, deleteTxn,
  billSheet, saveBill, segPick, delThing, cardSheet, saveCard, cardEvent, previewExtra, setStrategy, savePlan,
  goalSheet, saveGoal, goalMoney, saveGoalMoney, catSheet, saveCat,
  savePaySettings, clearRaise, billHint, cardHint, goalHint, saveAccounts, swapAccounts, setDepositMode, useRecommended, finishSetup, importFile,
  setGlance, setTheme,
  setGroupBills: (on) => saveSettings({ group_bills: on }, on ? 'Grouped by type' : 'Showing all bills together'),
  setSpendTab: (t) => { S.spendTab = t; render(); },
  setSpendRange: (r) => { S.spendRange = r; render(); },
  setCat: (c) => { S.catFilter = c; render(); },
  setInsightRange: (r) => { S.insightRange = r; render(); },
};

$('#fab').innerHTML = `${ic('plus')}<span>Log spending</span>`;
$('#fab').onclick = () => quickAdd();
$('#settingsBtn').innerHTML = ic('gear');
$('#settingsBtn').onclick = () => go('settings');
$('#backdrop').onclick = closeSheet;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('resize', () => renderNav());
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== S.view && ['home', 'glance', 'check', 'spend', 'debt', 'goals', 'settings'].includes(v)) go(v); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.state) refresh(); });

const start = (location.hash || '#home').slice(1);
if (['home', 'glance', 'check', 'spend', 'debt', 'goals', 'settings'].includes(start)) S.view = start;
if (new URLSearchParams(location.search).has('log')) setTimeout(() => quickAdd(), 300);
refresh().catch((e) => { $('#view').innerHTML = `<div class="card"><div class="empty">Couldn't reach the server. ${esc(e.message)}</div></div>`; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
