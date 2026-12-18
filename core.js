/* Klientdesk – delad logik.
   Används av webbappen (index.html) och av måndagsjobbet (automation/monday.mjs),
   så att det som postas automatiskt ser exakt ut som förhandsvisningen i appen. */
(function (root) {
  'use strict';

  const STATUSES = ['Att göra', 'Pågår', 'Klar'];
  const DAYS = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
  const DAYS_LONG = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];
  const MONTHS = ['jan', 'feb', 'mars', 'apr', 'maj', 'juni', 'juli', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const MONTHS_LONG = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
  const AGENDA_POINTS = ['Inledning och mål för mötet', 'Genomgång av öppna åtgärder', 'Uppdateringar sedan sist', 'Beslut som behövs', 'Nästa steg, ansvariga och datum'];
  const DEFAULT_INTRO = 'Hej! Här är veckans läge för {kund} (vecka {vecka}).';
  const DEFAULT_OUTRO = 'Svara här i tråden om något saknas eller har ändrats.';

  /* ---------- datum (lokal tid) ---------- */
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const pYmd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return addD(x, -((x.getDay() + 6) % 7)); };
  const isoThursday = d => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return t; };
  const isoWeek = d => { const t = isoThursday(d); return Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 864e5 + 1) / 7); };
  const weekKey = m => `${isoThursday(m).getUTCFullYear()}-V${pad(isoWeek(m))}`;
  const fD = d => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const fDM = d => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const fT = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const fLong = d => `${DAYS_LONG[d.getDay()]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
  const range = m => { const f = addD(m, 4); return m.getMonth() === f.getMonth() ? `${m.getDate()}–${f.getDate()} ${MONTHS[f.getMonth()]}` : `${fDM(m)} – ${fDM(f)}`; };
  const weekLabel = m => `Vecka ${isoWeek(m)} · ${range(m)}`;
  const dueText = (s, now = today()) => {
    if (!s) return '';
    const d = pYmd(s), diff = Math.round((d - now) / 864e5);
    if (diff === 0) return 'idag';
    if (diff === 1) return 'imorgon';
    if (diff === -1) return 'igår';
    if (diff > 1 && diff < 7) return DAYS_LONG[d.getDay()];
    return fDM(d);
  };
  const isLate = (i, now = today()) => i.status !== 'Klar' && !!i.due && pYmd(i.due) < now;
  const doneDate = i => i.completed || i.modified || '';
  const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || String(a.title).localeCompare(String(b.title), 'sv');

  /* ---------- tid (Fortnox) ---------- */
  const monthKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const monthName = d => MONTHS_LONG[d.getMonth()];
  const fH = h => String(Math.round((h || 0) * 10) / 10).replace('.', ',') + ' h';
  /* Andel av månadens vardagar som har passerat till och med d (för att se om tiden går i takt). */
  function workdayShare(d) {
    const y = d.getFullYear(), m = d.getMonth(), last = new Date(y, m + 1, 0).getDate();
    let all = 0, done = 0;
    for (let i = 1; i <= last; i++) { const wd = new Date(y, m, i).getDay(); if (wd > 0 && wd < 6) { all++; if (i <= d.getDate()) done++; } }
    return all ? done / all : 0;
  }
  /* Vilka Fortnox-kundnummer hör till kunden: angivna i inställningarna, annars gissade på namnet. */
  function fortnoxNumbers(client, tid) {
    const set = (client.fortnox || []).map(String).filter(Boolean);
    if (set.length) return { numbers: set, auto: false };
    const n = fold(client.name).replace(/\b(ab|aktiebolag|group|sverige|sweden)\b/g, '').trim();
    if (n.length < 3) return { numbers: [], auto: false };
    const hit = ((tid && tid.customers) || []).filter(x => { const f = fold(x.name); return f === n || f.startsWith(n + ' ') || f.startsWith(n) || n.startsWith(f.replace(/\b(ab|aktiebolag)\b/g, '').trim() || '\u0000'); });
    return { numbers: hit.length === 1 ? [String(hit[0].number)] : [], auto: hit.length === 1 };
  }
  function timeSummary(tid, numbers, budget, now) {
    now = now || new Date();
    const months = (tid && tid.months) || {}, prevD = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const sum = m => {
      let hours = 0, charge = 0; const users = {};
      for (const n of numbers) {
        const x = m && m.customers && m.customers[n]; if (!x) continue;
        hours += x.hours || 0; charge += x.charge || 0;
        for (const [u, v] of Object.entries(x.users || {})) users[u] = (users[u] || 0) + (v.hours || 0);
      }
      return { hours, charge, users };
    };
    const cur = sum(months[monthKey(now)]), prev = sum(months[monthKey(prevD)]);
    const b = +budget || 0, pace = b * workdayShare(now);
    const status = !b ? '' : cur.hours > b ? 'over' : cur.hours > pace * 1.1 + 1 ? 'ahead' : 'ok';
    return {
      month: monthName(now), prevMonth: monthName(prevD), hours: cur.hours, charge: cur.charge, budget: b,
      left: b ? b - cur.hours : null, pace, status, prevHours: prev.hours, hasData: !!months[monthKey(now)],
      users: Object.entries(cur.users).map(([name, hours]) => ({ name, hours })).sort((a, z) => z.hours - a.hours),
    };
  }

  /* ---------- text ---------- */
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const slug = s => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kund';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = s => String(s ?? '').replace(/([\\*_\[\]`])/g, '\\$1');
  const cleanName = s => String(s).replace(/["*:<>?/\\|#%~&{}]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 80) || 'Möte';
  const fill = (s, client, week) => String(s || '').replace(/\{(kund|client)\}/g, client).replace(/\{(vecka|week)\}/g, week);

  /* ---------- möten → kund ---------- */
  function clientOf(m, clients, map) {
    const o = (map || {})[m.key];
    if (o !== undefined) return o === 'none' ? null : clients.find(c => c.name === o) || null;
    for (const c of clients) {
      if ((c.domains || []).length && m.attendees.some(a => c.domains.some(d => a.email.endsWith('@' + d) || a.email.endsWith('.' + d)))) return c;
    }
    const s = fold(m.subject);
    for (const c of clients) {
      const keys = [c.name, ...(c.keywords || [])].map(k => fold(k).trim()).filter(k => k.length > 2);
      if (keys.some(k => s.includes(k))) return c;
    }
    return null;
  }

  /* ---------- dagordning ---------- */
  const agendaName = e => `${ymd(e.start)} ${cleanName(e.subject)} - Dagordning.docx`;
  function agendaModel(e, client, items) {
    return {
      title: e.subject, client: client ? client.name : '',
      when: `${fLong(e.start)}, ${fT(e.start)}–${fT(e.end)}`,
      location: e.location || '', join: e.join || '',
      attendees: (e.attendees || []).map(a => a.name).filter(Boolean).join(', '),
      agenda: AGENDA_POINTS.slice(),
      open: (items || []).filter(i => i.status !== 'Klar').sort(byDue).map(i => ({
        title: i.title, owner: i.owner || '–', status: i.status,
        due: i.due ? (isLate(i) ? 'Försenad · ' : '') + fDM(pYmd(i.due)) : '–',
      })),
    };
  }
  /* D = docx-biblioteket (window.docx i webbläsaren, require('docx') i Node). Returnerar ett Document. */
  function agendaDoc(D, a) {
    const { Document, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, ExternalHyperlink, LevelFormat, AlignmentType, BorderStyle } = D;
    const bd = { style: BorderStyle.SINGLE, size: 4, color: 'D6D6D6' }, borders = { top: bd, bottom: bd, left: bd, right: bd };
    const cell = (t, w, head) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders, margins: { top: 80, bottom: 80, left: 120, right: 120 }, shading: head ? { fill: 'F5F1ED', type: ShadingType.CLEAR, color: 'auto' } : undefined, children: [new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: t, bold: !!head })] })] });
    const table = (cols, rows, w) => new Table({ width: { size: 9638, type: WidthType.DXA }, columnWidths: w, rows: [new TableRow({ tableHeader: true, children: cols.map((c, i) => cell(c, w[i], true)) }), ...rows.map(r => new TableRow({ children: r.map((c, i) => cell(c, w[i])) }))] });
    const H = t => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)] });
    const P = (t, run = {}) => new Paragraph({ children: [new TextRun({ text: t, ...run })] });
    const meta = (k, v) => new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: k + '   ', color: '6B6560' }), ...(Array.isArray(v) ? v : [new TextRun(v)])] });
    const kids = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(a.title)] })];
    if (a.client) kids.push(meta('Kund', a.client));
    kids.push(meta('När', a.when));
    if (a.location) kids.push(meta('Var', a.location));
    if (a.join) kids.push(meta('Online', [new ExternalHyperlink({ link: a.join, children: [new TextRun({ text: 'Anslut till mötet', style: 'Hyperlink' })] })]));
    if (a.attendees) kids.push(meta('Deltagare', a.attendees));
    kids.push(H('Mål'), P('Det här vill vi ha med oss från mötet:'), new Paragraph({ numbering: { reference: 'bul', level: 0 }, children: [new TextRun('')] }));
    kids.push(H('Dagordning'), ...a.agenda.map(t => new Paragraph({ numbering: { reference: 'num', level: 0 }, children: [new TextRun(t)] })));
    kids.push(H('Öppna åtgärder'));
    kids.push(a.open.length ? table(['Åtgärd', 'Ansvarig', 'Klart senast', 'Status'], a.open.map(i => [i.title, i.owner, i.due, i.status]), [4600, 2000, 1638, 1400]) : P('Inga öppna åtgärder.', { color: '6B6560' }));
    kids.push(H('Anteckningar'), P(''), P(''), P(''), H('Nya åtgärder'), table(['Åtgärd', 'Ansvarig', 'Klart senast'], [['', '', ''], ['', '', ''], ['', '', '']], [5638, 2400, 1600]));
    return new Document({
      creator: 'Klientdesk', title: a.title,
      styles: { default: {
        document: { run: { font: 'Arial', size: 21, color: '141414' }, paragraph: { spacing: { after: 80, line: 276 } } },
        title: { run: { font: 'Georgia', size: 44, color: '141414' }, paragraph: { spacing: { after: 200 } } },
        heading1: { run: { font: 'Georgia', size: 28, color: '141414', bold: false }, paragraph: { spacing: { before: 320, after: 120 } } },
      } },
      numbering: { config: [
        { reference: 'num', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 420, hanging: 300 } } } }] },
        { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.START, style: { paragraph: { indent: { left: 420, hanging: 300 } } } }] },
      ] },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } }, children: kids }],
    });
  }

  /* ---------- veckouppdatering ---------- */
  /* events: kundens möten den veckan · items: kundens åtgärder · agendas: { eventId: webUrl } */
  /* time = timeSummary(...) för kunden, eller null om Fortnox inte är kopplat */
  function updateModel({ client, week, events, items, agendas, intro, outro, links, now, time }) {
    now = now || today();
    const wk = isoWeek(week);
    const open = items.filter(i => i.status !== 'Klar').sort(byDue);
    const owners = [];
    for (const i of open) {
      const name = i.owner || 'Ingen ansvarig än';
      let o = owners.find(x => x.name === name);
      if (!o) owners.push(o = { name, items: [] });
      o.items.push({ title: i.title, status: i.status, due: i.due, late: isLate(i, now), dueText: i.due ? fD(pYmd(i.due)) : '' });
    }
    const since = addD(week, -7);
    const done = items.filter(i => i.status === 'Klar' && doneDate(i) && pYmd(doneDate(i)) >= since).map(i => ({ title: i.title, owner: i.owner }));
    return {
      title: `Veckouppdatering · vecka ${wk}`, client: client.name, week: wk, range: range(week),
      intro: fill(intro ?? DEFAULT_INTRO, client.name, wk), outro: fill(outro ?? DEFAULT_OUTRO, client.name, wk),
      meetings: events.map(e => ({ when: `${fD(e.start)} ${fT(e.start)}`, subject: e.subject, agenda: (agendas || {})[e.id] || '' })),
      owners, done, links: links || {},
      time: time && time.hasData ? { month: time.month, hours: time.hours, budget: time.budget, left: time.left, status: time.status, users: time.users.filter(x => x.hours > 0) } : null,
    };
  }
  /* En rad om månadens tid, t.ex. ”12,5 h kvar av 40 h · 27,5 h rapporterat”. */
  function timeLine(t, strong) {
    const b = x => strong ? strong(x) : x;
    if (!t.budget) return `${fH(t.hours)} rapporterat hittills`;
    if (t.left < 0) return `${b(fH(-t.left) + ' över budget')} · ${fH(t.hours)} av ${fH(t.budget)}`;
    return `${b(fH(t.left) + ' kvar')} av ${fH(t.budget)} · ${fH(t.hours)} rapporterat${t.status === 'ahead' ? ' (före plan)' : ''}`;
  }
  const httpsOnly = u => (/^https:\/\//i.test(u || '') ? u : '');
  function updateHtml(u) {
    const it = i => `<li>${esc(i.title)} – ${i.late ? `<strong>försenad</strong>, skulle varit klar ${esc(i.dueText)}` : i.due ? `senast ${esc(i.dueText)}` : 'inget datum'}${i.status === 'Pågår' ? ' (pågår)' : ''}</li>`;
    let h = `<p><strong>${esc(u.title)}</strong> · ${esc(u.client)} · ${esc(u.range)}</p>`;
    if (u.intro) h += `<p>${esc(u.intro)}</p>`;
    h += '<h3>Veckans möten</h3>' + (u.meetings.length ? `<ul>${u.meetings.map(m => `<li>${esc(m.when)} – ${esc(m.subject)}${httpsOnly(m.agenda) ? ` (<a href="${esc(m.agenda)}">dagordning</a>)` : ''}</li>`).join('')}</ul>` : '<p>Inga möten inplanerade.</p>');
    h += '<h3>Öppna åtgärder</h3>' + (u.owners.length ? u.owners.map(o => `<p><strong>${esc(o.name)}</strong></p><ul>${o.items.map(it).join('')}</ul>`).join('') : '<p>Inget öppet.</p>');
    if (u.time) h += `<h3>Tid i ${esc(u.time.month)}</h3><p>${timeLine(u.time, x => `<strong>${esc(x)}</strong>`)}</p>${u.time.users.length ? `<p>${u.time.users.map(x => `${esc(x.name)} ${esc(fH(x.hours))}`).join(' · ')}</p>` : ''}`;
    if (u.done.length) h += `<h3>Klart sedan förra veckan</h3><ul>${u.done.map(i => `<li>${esc(i.title)}${i.owner ? ` – ${esc(i.owner)}` : ''}</li>`).join('')}</ul>`;
    if (u.outro) h += `<p>${esc(u.outro)}</p>`;
    const l = u.links || {}, links = [[l.list, 'Uppdatera status'], [l.desk, 'Öppna i Klientdesk'], [l.folder, 'Kundmappen']].filter(x => httpsOnly(x[0]));
    if (links.length) h += `<p>${links.map(([url, t]) => `<a href="${esc(url)}">${t}</a>`).join(' · ')}</p>`;
    return h;
  }
  function updateCard(u) {
    const tb = (text, o = {}) => ({ type: 'TextBlock', text, wrap: true, ...o });
    const body = [tb(u.title, { size: 'Large', weight: 'Bolder' }), tb(`${u.client} · ${u.range}`, { isSubtle: true, spacing: 'None' })];
    if (u.intro) body.push(tb(u.intro, { spacing: 'Medium' }));
    body.push(tb('Veckans möten', { weight: 'Bolder', spacing: 'Large' }));
    if (u.meetings.length) u.meetings.forEach(m => body.push(tb(`**${md(m.when)}** – ${md(m.subject)}${httpsOnly(m.agenda) ? ` · [dagordning](${m.agenda})` : ''}`, { spacing: 'Small' })));
    else body.push(tb('Inga möten inplanerade.', { isSubtle: true, spacing: 'Small' }));
    body.push(tb('Öppna åtgärder', { weight: 'Bolder', spacing: 'Large' }));
    if (!u.owners.length) body.push(tb('Inget öppet.', { isSubtle: true, spacing: 'Small' }));
    for (const o of u.owners) {
      body.push(tb(o.name, { weight: 'Bolder', spacing: 'Medium' }));
      for (const i of o.items) body.push(tb(`• ${md(i.title)} – ${i.late ? `**försenad**, skulle varit klar ${i.dueText}` : i.due ? `senast ${i.dueText}` : 'inget datum'}${i.status === 'Pågår' ? ' _(pågår)_' : ''}`, { spacing: 'Small', color: i.late ? 'Attention' : 'Default' }));
    }
    if (u.time) {
      body.push(tb(`Tid i ${u.time.month}`, { weight: 'Bolder', spacing: 'Large' }));
      body.push(tb(timeLine(u.time, x => `**${x}**`), { spacing: 'Small', color: u.time.status === 'over' ? 'Attention' : 'Default' }));
      if (u.time.users.length) body.push({ type: 'FactSet', spacing: 'Small', facts: u.time.users.map(x => ({ title: x.name, value: fH(x.hours) })) });
    }
    if (u.done.length) {
      body.push(tb('Klart sedan förra veckan', { weight: 'Bolder', spacing: 'Large' }));
      for (const i of u.done) body.push(tb(`✓ ${md(i.title)}${i.owner ? ` – ${md(i.owner)}` : ''}`, { spacing: 'Small', color: 'Good' }));
    }
    if (u.outro) body.push(tb(u.outro, { spacing: 'Large', isSubtle: true }));
    const l = u.links || {};
    const actions = [[l.list, 'Uppdatera status'], [l.desk, 'Öppna i Klientdesk'], [l.folder, 'Kundmappen']].filter(x => httpsOnly(x[0])).map(([url, title]) => ({ type: 'Action.OpenUrl', title, url }));
    return { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', msteams: { width: 'Full' }, body, actions };
  }
  const webhookPayload = card => ({ type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }] });

  const api = {
    STATUSES, DAYS, DAYS_LONG, MONTHS, AGENDA_POINTS, DEFAULT_INTRO, DEFAULT_OUTRO,
    pad, ymd, pYmd, today, addD, monday, isoWeek, weekKey, fD, fDM, fT, fLong, range, weekLabel, dueText, isLate, doneDate, byDue,
    monthKey, monthName, fH, workdayShare, fortnoxNumbers, timeSummary, timeLine,
    fold, slug, esc, md, cleanName, fill, clientOf, agendaName, agendaModel, agendaDoc, updateModel, updateHtml, updateCard, webhookPayload,
  };
  root.ClientDeskCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
