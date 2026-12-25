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
  const AGENDA_POINTS = ['Inledning och mål för mötet', 'Genomgång av öppna uppgifter', 'Uppdateringar sedan sist', 'Beslut som behövs', 'Nästa steg, ansvariga och datum'];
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
  /* En uppgift kan ha flera ansvariga eller ingen. I SharePoint står namnen med komma (”Elin Berg, Johan Lind”)
     och e-postadresserna med semikolon i samma ordning. */
  const ownerNames = i => [...new Set(String((i && i.owner) || '').split(/\s*[,;]\s*/).map(n => n.trim()).filter(Boolean))];
  const ownerEmails = i => String((i && i.ownerEmail) || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
  const andList = a => a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' och ' + a[a.length - 1];
  const ownerText = i => andList(ownerNames(i));
  const setOwners = list => ({ owner: list.map(o => o.name).join(', '), ownerEmail: list.map(o => o.email || '').filter(Boolean).join('; ') });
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
      left: b ? b - cur.hours : null, pace, status, prevHours: prev.hours, hasData: numbers.length > 0 && !!months[monthKey(now)],
      users: Object.entries(cur.users).map(([name, hours]) => ({ name, hours })).sort((a, z) => z.hours - a.hours),
    };
  }

  /* ---------- publicitet (medietracker) ---------- */
  const MEDIA_TYPES = ['Webb', 'Print', 'Radio', 'TV', 'Podd', 'Övrigt'];
  const MEDIA_COLUMNS = [
    { name: 'Outlet', displayName: 'Medium', text: {} },
    { name: 'PubDate', displayName: 'Datum', dateTime: { format: 'dateOnly' } },
    { name: 'ArticleUrl', displayName: 'Länk', text: {} },
    { name: 'MediaType', displayName: 'Typ', choice: { choices: MEDIA_TYPES, displayAs: 'dropDownMenu' } },
    { name: 'Reach', displayName: 'Räckvidd', number: {} },
    { name: 'AdValue', displayName: 'Annonsvärde (kr)', number: {} },
    { name: 'PdfUrl', displayName: 'PDF', text: {} },
    { name: 'Campaign', displayName: 'Kampanj/aktivitet', text: {} },
    { name: 'Byline', displayName: 'Journalist', text: {} },
    { name: 'Teaser', displayName: 'Ingress', text: { allowMultipleLines: true } },
    { name: 'Origin', displayName: 'Källa', text: {} },
    { name: 'ExternalId', displayName: 'Retriever-ID', text: {} },
  ];
  const MEDIA_SELECT = 'Title,Outlet,PubDate,ArticleUrl,MediaType,Reach,AdValue,PdfUrl,Campaign,Byline,Teaser,Origin,ExternalId';
  const mediaListName = c => cleanName(`Publicitet – ${c.name}`).slice(0, 100);
  const mediaType = s => {
    const f = fold(s);
    if (!f) return 'Webb';
    if (/print|tidning|paper|press/.test(f)) return 'Print';
    if (/podd|podcast/.test(f)) return 'Podd';
    if (/audio|radio/.test(f)) return 'Radio';
    if (/video|tv|broadcast/.test(f)) return 'TV';
    if (/web|webb|online|net|news|blog/.test(f)) return 'Webb';
    return 'Övrigt';
  };
  /* SharePoint-fält ⇄ artikel. Datum som ”ÅÅÅÅ-MM-DD” i lokal tid. */
  const noon = s => { const d = pYmd(s); d.setHours(12); return d.toISOString(); };
  function mediaFields(a, create) {
    const f = { Title: a.title || '(utan rubrik)', Outlet: a.outlet || '', PubDate: a.date ? noon(a.date) : null, ArticleUrl: a.url || '', MediaType: MEDIA_TYPES.includes(a.type) ? a.type : 'Webb',
      Reach: a.reach === '' || a.reach == null ? null : +a.reach, AdValue: a.adValue === '' || a.adValue == null ? null : +a.adValue, PdfUrl: a.pdf || '', Campaign: a.campaign || '',
      Byline: a.byline || '', Teaser: (a.teaser || '').slice(0, 4000), Origin: a.origin || '', ExternalId: a.extId || '' };
    if (create) for (const k in f) if (f[k] == null || f[k] === '') delete f[k];
    return f;
  }
  function fromMediaFields(x, client) {
    const f = x.fields || {};
    return { id: String(x.id), client: client.name, title: f.Title || '', outlet: f.Outlet || '', date: f.PubDate ? ymd(new Date(f.PubDate)) : '', url: f.ArticleUrl || '', type: f.MediaType || 'Webb',
      reach: f.Reach == null ? '' : +f.Reach, adValue: f.AdValue == null ? '' : +f.AdValue, pdf: f.PdfUrl || '', campaign: f.Campaign || '', byline: f.Byline || '', teaser: f.Teaser || '',
      origin: f.Origin || '', extId: f.ExternalId || '', created: x.createdDateTime || '' };
  }
  const fNum = n => String(Math.round(+n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  const fReach = n => (+n >= 1e6 ? String(Math.round(+n / 1e5) / 10).replace('.', ',') + '\u00a0milj.' : fNum(n));
  const fKr = n => fNum(n) + '\u00a0kr';
  /* Journalistens namn ur ett flöde: ”anna@tidning.se (Anna Svensson)” blir Anna Svensson, en ensam e-postadress tas bort,
     ”Av …”/”By …” plockas bort och flera namn slås ihop med komma. */
  function cleanByline(v) {
    const one = x => {
      let t = String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
      const m = t.match(/^[^\s@()]+@[^\s@()]+\s*\((.+)\)$/); if (m) t = m[1].trim();
      t = t.replace(/^(text|ord) (och|&) (foto|bild)\s*:\s*/i, '');
      return t.split(/\s*(?:;|\s\|\s|\soch\s|\sand\s|,)\s*/i)
        .filter(n => !/^(foto|bild|photo)\s*:/i.test(n.trim()))
        .map(n => n.trim().replace(/^(av|by|text och foto|text)\s*:?\s+/i, '').trim())
        .filter(n => n && !/^[^\s@]+@[^\s@]+$/.test(n));
    };
    const out = [];
    for (const n of (Array.isArray(v) ? v : [v]).flatMap(one)) if (!out.some(o => o.toLowerCase() === n.toLowerCase())) out.push(n);
    return out.join(', ').slice(0, 255);
  }
  function mediaSummary(list) {
    const s = { count: list.length, reach: 0, adValue: 0, byType: {}, campaigns: [] }, camp = {};
    for (const a of list) {
      s.reach += +a.reach || 0; s.adValue += +a.adValue || 0; s.byType[a.type] = (s.byType[a.type] || 0) + 1;
      const k = a.campaign || 'Ingen kampanj';
      const c = camp[k] ||= { name: k, count: 0, reach: 0, adValue: 0, last: '' };
      c.count++; c.reach += +a.reach || 0; c.adValue += +a.adValue || 0; if (a.date > c.last) c.last = a.date;
    }
    s.campaigns = Object.values(camp).sort((a, b) => b.count - a.count || b.reach - a.reach);
    return s;
  }
  /* Teams-kort när ny publicitet hittas. */
  function mediaCard({ client, articles, link }) {
    const tb = (text, o = {}) => ({ type: 'TextBlock', text, wrap: true, ...o });
    const n = articles.length;
    const body = [tb(`Ny publicitet · ${client.name}`, { size: 'Large', weight: 'Bolder' }), tb(n === 1 ? 'En ny artikel har hittats av Retriever.' : `${n} nya artiklar har hittats av Retriever.`, { isSubtle: true, spacing: 'None' })];
    for (const a of articles.slice(0, 10)) {
      const meta = [a.outlet, a.byline, a.type, a.date ? fD(pYmd(a.date)) : '', a.reach ? 'räckvidd ' + fReach(a.reach) : ''].filter(Boolean).join(' · ');
      body.push(tb(`**${md(meta)}**`, { spacing: 'Medium' }));
      body.push(tb(/^https:\/\//i.test(a.url || '') ? `[${md(a.title)}](${a.url})` : md(a.title), { spacing: 'None' }));
      if (a.campaign) body.push(tb(md(a.campaign), { isSubtle: true, spacing: 'None' }));
    }
    if (n > 10) body.push(tb(`… och ${n - 10} till.`, { isSubtle: true, spacing: 'Medium' }));
    const actions = /^https:\/\//i.test(link || '') ? [{ type: 'Action.OpenUrl', title: 'Öppna medietrackern', url: link }] : [];
    return { type: 'AdaptiveCard', $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', version: '1.4', msteams: { width: 'Full' }, body, actions };
  }

  /* ---------- kalender ---------- */
  /* Möten (kalendern) och uppgifter (förfallodatum) visas direkt. Övrigt sparas i listan ”Kalender – Kund”:
     egna aktiviteter ur årsplaner och workshops, kundens egna händelser och externa händelser att bevaka. */
  const CAL_KINDS = [
    { id: 'mote', label: 'Möte', color: '#2f6fdb', live: true, hint: 'Från kalendern i Microsoft 365' },
    { id: 'atgard', label: 'Uppgift', color: '#6b6560', live: true, hint: 'Uppgifter med datum' },
    { id: 'aktivitet', label: 'Aktivitet', color: '#7451fa', hint: 'Pressutskick, utspel, event' },
    { id: 'kampanj', label: 'Kampanj', color: '#c2417a', hint: 'Kampanjperioder' },
    { id: 'planering', label: 'Planering', color: '#13856e', hint: 'Workshops, årsplanering, strategimöten' },
    { id: 'kund', label: 'Kundens händelse', color: '#5b7d1a', hint: 'Kundens rapportsläpp, stämmor, lanseringar' },
    { id: 'extern', label: 'Extern', color: '#e8710a', external: true, hint: 'Rapporter, beslut, temadagar och event att känna till eller nyhetshaka på' },
  ];
  const CAL_STORED = CAL_KINDS.filter(k => !k.live);
  const EXT_TYPES = ['Rapport', 'Beslut', 'Temadag', 'Event', 'Statistik', 'Övrigt'];
  const CAL_STATUS = ['Ny', 'Aktiv', 'Borttagen'];
  const CAL_COLUMNS = [
    { name: 'CalDate', displayName: 'Datum', dateTime: { format: 'dateOnly' } },
    { name: 'CalEnd', displayName: 'Slutdatum', dateTime: { format: 'dateOnly' } },
    { name: 'CalKind', displayName: 'Typ', choice: { choices: CAL_STORED.map(k => k.label), displayAs: 'dropDownMenu' } },
    { name: 'CalSub', displayName: 'Undertyp', text: {} },
    { name: 'CalNotes', displayName: 'Beskrivning', text: { allowMultipleLines: true } },
    { name: 'CalAngle', displayName: 'Vinkel/idé', text: { allowMultipleLines: true } },
    { name: 'CalUrl', displayName: 'Källa', text: {} },
    { name: 'CalTask', displayName: 'Kopplad uppgift (id)', text: {} },
    { name: 'CalOrigin', displayName: 'Ursprung', text: {} },
    { name: 'CalSure', displayName: 'Säkerhet', choice: { choices: ['Bekräftat', 'Preliminärt'], displayAs: 'dropDownMenu' } },
    { name: 'CalStatus', displayName: 'Status', choice: { choices: CAL_STATUS, displayAs: 'dropDownMenu' } },
    { name: 'CalKey', displayName: 'Nyckel', text: {} },
  ];
  const CAL_SELECT = 'Title,' + CAL_COLUMNS.map(c => c.name).join(',');
  const calListName = c => cleanName(`Kalender – ${c.name}`).slice(0, 100);
  const calKind = s => {
    const f = fold(s).trim();
    const k = CAL_KINDS.find(x => x.id === f || fold(x.label) === f);
    if (k) return k.id;
    if (/extern|external|omvarld|news|nyhet|rapport|beslut|temadag|policy|report/.test(f)) return 'extern';
    if (/kampanj|campaign/.test(f)) return 'kampanj';
    if (/plan|workshop|strategi/.test(f)) return 'planering';
    if (/kund|client|bolag|company|egen/.test(f)) return 'kund';
    return 'aktivitet';
  };
  const kindOf = id => CAL_KINDS.find(k => k.id === id) || CAL_KINDS[2];
  const extType = s => { const f = fold(s); return EXT_TYPES.find(t => f && fold(t).startsWith(f.slice(0, 4))) || (/report|undersok|index/.test(f) ? 'Rapport' : /decision|policy|budget|lag|remiss|dom/.test(f) ? 'Beslut' : /day|vecka|week|manad|month/.test(f) ? 'Temadag' : /konferens|conference|massa|event|seminar/.test(f) ? 'Event' : /statist|siffr|data/.test(f) ? 'Statistik' : f ? 'Övrigt' : ''); };
  const calWords = s => fold(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 2 && !/^(och|for|den|det|med|som|att|the|and|dag|dagen|fran|2\d{3})$/.test(w)).map(w => (w.length > 5 ? w.replace(/s$/, '') : w));
  const calKey = e => `${e.date}|${calWords(e.title).join(' ')}`;
  /* Samma händelse? Samma nyckel, eller nästan samma rubrik inom två dagar. */
  function calSame(a, b) {
    if (calKey(a) === calKey(b)) return true;
    const d = Math.abs(pYmd(a.date) - pYmd(b.date)) / 864e5; if (d > 2) return false;
    const x = new Set(calWords(a.title)), y = new Set(calWords(b.title)); if (!x.size || !y.size) return false;
    let n = 0; for (const w of x) if (y.has(w)) n++;
    return n / Math.min(x.size, y.size) >= (d ? 0.75 : 0.6);
  }
  function calFields(e, create) {
    const f = { Title: (e.title || '(utan rubrik)').slice(0, 255), CalDate: e.date ? noon(e.date) : null, CalEnd: e.end && e.end > e.date ? noon(e.end) : null,
      CalKind: kindOf(e.kind).label, CalSub: e.kind === 'extern' ? e.sub || '' : '', CalNotes: (e.notes || '').slice(0, 4000), CalAngle: (e.angle || '').slice(0, 4000),
      CalUrl: e.url || '', CalTask: e.taskId || '', CalOrigin: e.origin || '', CalSure: e.sure === 'Preliminärt' ? 'Preliminärt' : 'Bekräftat',
      CalStatus: CAL_STATUS.includes(e.status) ? e.status : 'Aktiv', CalKey: e.key || (e.date ? calKey(e) : '') };
    if (create) for (const k in f) if (f[k] == null || f[k] === '') delete f[k];
    return f;
  }
  function fromCalFields(x, client) {
    const f = x.fields || {};
    return { id: String(x.id), client: client.name, title: f.Title || '', date: f.CalDate ? ymd(new Date(f.CalDate)) : '', end: f.CalEnd ? ymd(new Date(f.CalEnd)) : '',
      kind: calKind(f.CalKind || ''), sub: f.CalSub || '', notes: f.CalNotes || '', angle: f.CalAngle || '', url: f.CalUrl || '', taskId: f.CalTask || '', origin: f.CalOrigin || '',
      sure: f.CalSure === 'Preliminärt' ? 'Preliminärt' : 'Bekräftat', status: CAL_STATUS.includes(f.CalStatus) ? f.CalStatus : 'Aktiv', key: f.CalKey || '', created: x.createdDateTime || '' };
  }
  /* Instruktioner till Claude. mode: 'project' (i kundens Claude-projekt), 'api' (veckojobbet, webbsök) eller 'plans' (bifogade planeringsdokument). */
  const CAL_FORMAT = '```json\n[{"titel": "…", "datum": "ÅÅÅÅ-MM-DD", "slutdatum": "ÅÅÅÅ-MM-DD eller tom", "typ": "aktivitet | kampanj | planering | kund | extern", "undertyp": "rapport | beslut | temadag | event | statistik | övrigt (bara för extern)", "beskrivning": "en eller två meningar", "vinkel": "hur Lennox PR kan använda händelsen (för extern)", "kalla": "https://… (källa)", "sakerhet": "bekräftat | preliminärt"}]\n```\nSkriv på svenska. Använd ”preliminärt” när datumet inte är fastställt. Hitta inte på händelser eller datum – hellre färre och säkra.';
  /* where: 'project' (i kundens Claude-projekt) eller 'job' (veckojobbet). plans: planeringsfiler finns i mappen plans/. web: sök externa händelser. */
  function calPrompt({ client, today, months = 12, existing = [], brief = '', where = 'project', plans = true, web = true }) {
    const t = pYmd(today), to = ymd(new Date(t.getFullYear(), t.getMonth() + months, t.getDate()));
    const out = [where === 'project'
      ? `Du hjälper PR-byrån Lennox att fylla kalendern för ${client} i verktyget Klientdesk. Använd allt underlag i det här projektet (årsplaner, workshopanteckningar, mötesanteckningar, strategier) och sök på webben.`
      : `Du hjälper PR-byrån Lennox att fylla kalendern för kunden ${client} i verktyget Klientdesk.${plans ? ' Kundens årsplaner, workshopanteckningar och annat planeringsunderlag finns som filer i mappen plans/ – läs alla.' : ''}${web ? ' Sök på webben och kontrollera varje datum mot en källa.' : ''}`, ''];
    if (brief) out.push('Om kunden:', String(brief).trim(), '');
    out.push(`Ta fram händelser från ${today} till och med ${to}:`);
    const tasks = [];
    if (plans) tasks.push(`Kundens egna planerade aktiviteter och milstolpar ur underlaget: aktiviteter (pressutskick, utspel, event), kampanjperioder, planeringsmöten och workshops, och kundens egna händelser (rapportsläpp, stämmor, lanseringar). Bara sådant som har ett datum eller en tydlig vecka eller månad. Om bara vecka eller månad anges: välj första vardagen och skriv ”preliminärt”.`);
    if (web) tasks.push(`Externa händelser som är relevanta för kunden och som Lennox PR bör känna till eller kan nyhetshaka på: rapporter, index och statistik som publiceras, politiska beslut, budgetar och remisser, myndighetsbeslut, temadagar och temaveckor, branschevent och konferenser. Typ ”extern”. Titta bland annat i SCB:s publiceringskalender (scb.se/hitta-statistik/publiceringskalendern) för statistik som berör kunden, i riksdagens och regeringens kalendrar, hos berörda myndigheter, organisationer och branschföreningar, och i listor över temadagar. Varje extern händelse ska ha en källa (https-länk) och en kort vinkel: hur kunden eller Lennox kan använda den.`);
    tasks.forEach((x, i) => out.push(tasks.length > 1 ? `${i + 1}. ${x}` : x));
    if (existing.length) { out.push('', 'Det här finns redan i kalendern (eller har valts bort) och ska inte komma med igen:'); for (const e of existing.slice(0, 200)) out.push(`- ${e.date} ${e.title}`); }
    out.push('', 'Svara bara med en JSON-lista i ett kodblock, ett objekt per händelse, utan annan text:', CAL_FORMAT);
    return out.join('\n');
  }
  /* iCalendar (.ics): händelser med uid, titel, datum (lokal tid), slutdatum, beskrivning och länk. */
  function parseIcs(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const un = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
    const when = (v, params) => {
      const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?/); if (!m) return null;
      if (!m[4]) return { ymd: `${m[1]}-${m[2]}-${m[3]}`, allDay: true };
      const d = m[7] ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
      return { ymd: ymd(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, allDay: false, date: d };
    };
    const out = []; let cur = null;
    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
      if (line === 'END:VEVENT') { if (cur && cur.start) out.push(cur); cur = null; continue; }
      if (!cur) continue;
      const i = line.indexOf(':'); if (i < 0) continue;
      const [name, ...params] = line.slice(0, i).split(';'), v = line.slice(i + 1), k = name.toUpperCase();
      if (k === 'UID') cur.uid = v.trim();
      else if (k === 'SUMMARY') cur.title = un(v);
      else if (k === 'DESCRIPTION') cur.notes = un(v);
      else if (k === 'URL') cur.url = v.trim();
      else if (k === 'LOCATION') cur.location = un(v);
      else if (k === 'STATUS') cur.status = v.trim().toUpperCase();
      else if (k === 'DTSTART') cur.start = when(v, params);
      else if (k === 'DTEND') cur.endv = when(v, params);
    }
    return out.filter(e => e.status !== 'CANCELLED' && e.title).map(e => {
      let end = e.endv ? e.endv.ymd : '';
      if (e.endv && e.start.allDay && end) end = ymd(addD(pYmd(end), -1)); // DTEND för heldag är dagen efter
      return { uid: e.uid || `${e.start.ymd}|${e.title}`, title: e.title.replace(/\s+/g, ' ').slice(0, 200), date: e.start.ymd, time: e.start.time || '', end: end && end > e.start.ymd ? end : '', notes: (e.notes || '').slice(0, 2000), url: /^https?:\/\//i.test(e.url || '') ? e.url : '', location: e.location || '' };
    });
  }
  /* Nyckelord för ett kalenderflöde: tomt = allt, annars minst ett ord (eller fras) ska finnas i titel eller beskrivning. */
  const feedMatch = (words, ...texts) => { const w = (words || []).map(fold).map(x => x.trim()).filter(Boolean); if (!w.length) return true; const t = fold(texts.join(' ')); return w.some(x => t.includes(x)); };
  const briefPrompt = client => `Skriv ett underlag om ${client} som en annan AI ska använda för att varje vecka leta efter externa händelser som PR-byrån Lennox PR bör känna till eller kan nyhetshaka på åt kunden.

Ta med, som korta punkter på svenska (högst 300 ord):
- bransch, marknad och geografiskt fokus
- produkter och tjänster
- målgrupper och intressenter
- kundens viktigaste frågor, budskap och mål för året
- konkurrenter och jämförbara aktörer
- myndigheter, organisationer, politiska frågor och regler som påverkar kunden
- återkommande rapporter, index, statistik och event i branschen
- temadagar och säsonger som passar kunden
- ämnen eller sammanhang som kunden inte vill förknippas med

Svara bara med underlaget.`;
  const normDate = s => {
    s = String(s || '').trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return { d: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, rough: false };
    if ((m = s.match(/^(\d{4})-(\d{1,2})$/))) return { d: `${m[1]}-${m[2].padStart(2, '0')}-01`, rough: true };
    if ((m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/))) return { d: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, rough: false };
    return null;
  };
  /* Läser Claudes svar (JSON-lista, gärna i ett kodblock). Svenska och engelska nycklar går bra. */
  function parseCalJson(text, { today, months = 15, origin = 'Claude' } = {}) {
    let s = String(text || ''); const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) s = fence[1];
    const a = s.indexOf('['), b = s.lastIndexOf(']');
    if (a < 0 || b < a) throw new Error('Hittade ingen lista med händelser i svaret');
    let arr; try { arr = JSON.parse(s.slice(a, b + 1)); } catch (e) { throw new Error('Svaret går inte att läsa som JSON (' + e.message + ')'); }
    if (!Array.isArray(arr)) throw new Error('Svaret är ingen lista');
    const t = pYmd(today || ymd(new Date())), min = ymd(addD(t, -31)), max = ymd(new Date(t.getFullYear(), t.getMonth() + months, t.getDate()));
    const events = []; let skipped = 0;
    for (const o of arr) {
      if (!o || typeof o !== 'object') { skipped++; continue; }
      const g = (...ks) => { for (const k of ks) if (o[k] != null && String(o[k]).trim()) return String(o[k]).trim(); return ''; };
      const title = g('titel', 'title', 'rubrik', 'namn', 'name').replace(/\s+/g, ' ').slice(0, 200), d = normDate(g('datum', 'date', 'start', 'startdatum', 'startDate'));
      if (!title || !d || d.d < min || d.d > max || isNaN(pYmd(d.d))) { skipped++; continue; }
      const en = normDate(g('slutdatum', 'end', 'endDate', 'slut'));
      const kind = calKind(g('typ', 'type', 'kind', 'kategori'));
      const url = g('kalla', 'källa', 'source', 'url', 'link', 'länk');
      const sure = d.rough || /prel|osaker|osäker|tentativ|expected|planned|ungefar|ca/i.test(g('sakerhet', 'säkerhet', 'certainty', 'status')) ? 'Preliminärt' : 'Bekräftat';
      events.push({ title, date: d.d, end: en && en.d > d.d ? en.d : '', kind, sub: kind === 'extern' ? extType(g('undertyp', 'subtype', 'subkind', 'kategori')) || 'Övrigt' : '',
        notes: g('beskrivning', 'description', 'notes', 'detaljer').slice(0, 1500), angle: g('vinkel', 'angle', 'idé', 'ide', 'idea', 'newsjack').slice(0, 1500),
        url: /^https?:\/\/\S+$/i.test(url) ? url : '', sure, origin, status: 'Ny' });
    }
    return { events, skipped };
  }

  /* ---------- månadsrapport ---------- */
  /* En rapport per kund och månad. Avsnitten är HTML som går att redigera i Klientdesk och exporteras till Word/PDF. */
  const REPORT_SECTIONS = [['summary', 'Sammanfattning'], ['time', 'Tid'], ['tasks', 'Genomförda uppgifter'], ['meetings', 'Möten'], ['media', 'Publicitet'], ['next', 'Nästa steg']];
  const monthRange = key => { const [y, m] = String(key).split('-').map(Number); return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) }; };
  const monthLabel = key => { const d = monthRange(key).start; return `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`; };
  const shiftMonth = (key, n) => { const d = monthRange(key).start; return monthKey(new Date(d.getFullYear(), d.getMonth() + n, 1)); };
  const reportFileName = (month, slugName) => `${month} ${slugName}.json`;
  const reportDocName = (month, client) => `${month} Månadsrapport - ${cleanName(client)}`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  /* Samlar månadens siffror. events/upcoming: kundens möten (start som Date). items/media: kundens uppgifter och artiklar. */
  function reportData({ client, month, tid, numbers, budget, items, events, upcoming, media, now }) {
    now = now || new Date();
    const { start, end } = monthRange(month);
    const inM = s => { if (!s) return false; const d = pYmd(s); return d >= start && d < end; };
    let time = null;
    if (tid && (numbers || []).length) {
      const mm = tid.months && tid.months[month], users = {};
      let hours = 0, charge = 0;
      for (const n of numbers) {
        const x = mm && mm.customers && mm.customers[n]; if (!x) continue;
        hours += x.hours || 0; charge += x.charge || 0;
        for (const [u, v] of Object.entries(x.users || {})) { const o = users[u] ||= { name: u, hours: 0, charge: 0 }; o.hours += v.hours || 0; o.charge += v.charge || 0; }
      }
      const b = +budget || 0;
      time = { has: !!mm, hours, charge, budget: b, left: b ? b - hours : null, users: Object.values(users).filter(u => u.hours > 0).sort((a, z) => z.hours - a.hours) };
    }
    const done = (items || []).filter(i => i.status === 'Klar' && inM(doneDate(i))).sort((a, b) => doneDate(a).localeCompare(doneDate(b))).map(i => ({ title: i.title, owner: ownerText(i), date: doneDate(i), activity: i.activity || '' }));
    const open = (items || []).filter(i => i.status !== 'Klar').sort(byDue).map(i => ({ title: i.title, owner: ownerText(i), due: i.due || '', status: i.status, late: isLate(i, now), activity: i.activity || '' }));
    const meetings = (events || []).slice().sort((a, b) => a.start - b.start).map(e => ({ start: e.start, subject: e.subject }));
    const next = (upcoming || []).filter(e => e.start >= now).sort((a, b) => a.start - b.start).map(e => ({ start: e.start, subject: e.subject }));
    const articles = (media || []).filter(a => inM(a.date)).sort((a, b) => a.date.localeCompare(b.date) || String(a.outlet).localeCompare(String(b.outlet), 'sv'));
    const ms = mediaSummary(articles);
    return {
      client: client.name, month, label: monthLabel(month), time, done, open, meetings, next, articles, media: ms,
      figures: { hours: time && time.has ? Math.round(time.hours * 100) / 100 : null, budget: time ? time.budget : 0, done: done.length, meetings: meetings.length, articles: ms.count, reach: ms.reach, adValue: ms.adValue },
    };
  }
  const tblHtml = (head, rows, numCols = [], nwCols = []) => { const cl = i => (numCols.includes(i) ? ' class="num"' : nwCols.includes(i) ? ' class="nw"' : ''); return `<table><thead><tr>${head.map((h, i) => `<th${cl(i)}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${cl(i)}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`; };
  const link = (url, text) => (/^https:\/\//i.test(url || '') ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text));
  function reportSection(id, d) {
    const month = MONTHS_LONG[monthRange(d.month).start.getMonth()];
    if (id === 'summary') {
      const parts = [];
      if (d.time && d.time.has && d.time.hours > 0) parts.push(`lade vi ${fH(d.time.hours)}${d.time.budget ? ` av de ${fH(d.time.budget)} som ingår` : ''} på uppdraget`);
      if (d.done.length) parts.push(`genomförde ${plural(d.done.length, 'uppgift', 'uppgifter')}`);
      if (d.meetings.length) parts.push(`hade ${plural(d.meetings.length, 'möte', 'möten')}`);
      const s1 = parts.length ? `I ${month} ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' och ' + parts[parts.length - 1] : parts[0]}.` : '';
      const m = d.media;
      const s2 = m.count ? `Publiciteten blev ${plural(m.count, 'artikel', 'artiklar')}${m.reach ? ` med en sammanlagd räckvidd på ${fReach(m.reach)}` : ''}${m.adValue ? `${m.reach ? ' och' : ' med'} ett annonsvärde på ${fKr(m.adValue)}` : ''}.` : 'Ingen ny publicitet registrerades under månaden.';
      if (!s1 && !m.count) return `<p>Inga timmar, klara uppgifter, möten eller artiklar är registrerade för ${month} än.</p>`;
      return `<p>${esc([s1, s2].filter(Boolean).join(' '))}</p>`;
    }
    if (id === 'time') {
      const t = d.time;
      if (!t) return '<p>Tiden hämtas från Fortnox när kunden är kopplad till ett kundnummer.</p>';
      if (!t.has || !t.hours) return `<p>Ingen tid är rapporterad i ${month}.</p>`;
      const sub = [t.budget ? (t.left < 0 ? `${fH(-t.left)} över månadens ram på ${fH(t.budget)}` : `${fH(t.left)} kvar av månadens ram på ${fH(t.budget)}`) : '', Math.abs(t.charge - t.hours) > 0.05 ? `varav ${fH(t.charge)} debiterbart` : ''].filter(Boolean).join(' · ');
      return `<p><strong>${esc(fH(t.hours))}</strong> rapporterat${sub ? ' · ' + esc(sub) : ''}.</p>` +
        tblHtml(['Person', 'Timmar'], [...t.users.map(u => [esc(u.name), esc(fH(u.hours))]), ['<strong>Totalt</strong>', `<strong>${esc(fH(t.hours))}</strong>`]], [1]);
    }
    if (id === 'tasks') {
      if (!d.done.length) return '<p>Inga uppgifter markerades som klara under månaden.</p>';
      if (d.done.some(i => i.activity)) return tblHtml(['Uppgift', 'Aktivitet', 'Ansvarig', 'Klar'], d.done.map(i => [esc(i.title), esc(i.activity || '–'), esc(i.owner || '–'), esc(fDM(pYmd(i.date)))]), [], [3]);
      return tblHtml(['Uppgift', 'Ansvarig', 'Klar'], d.done.map(i => [esc(i.title), esc(i.owner || '–'), esc(fDM(pYmd(i.date)))]), [], [2]);
    }
    if (id === 'meetings') {
      if (!d.meetings.length) return '<p>Inga möten under månaden.</p>';
      return tblHtml(['Datum', 'Möte'], d.meetings.map(e => [esc(fD(e.start)), esc(e.subject)]), [], [0]);
    }
    if (id === 'media') {
      const m = d.media;
      if (!m.count) return '<p>Ingen publicitet registrerades under månaden.</p>';
      const types = MEDIA_TYPES.filter(k => m.byType[k]).map(k => `${m.byType[k]} ${k.toLowerCase()}`).join(', ');
      let h = `<p><strong>${esc(plural(m.count, 'artikel', 'artiklar'))}</strong>${m.reach ? ` · räckvidd ${esc(fReach(m.reach))}` : ''}${m.adValue ? ` · annonsvärde ${esc(fKr(m.adValue))}` : ''}${types ? ` · ${esc(types)}` : ''}</p>`;
      if (m.campaigns.length > 1) h += tblHtml(['Kampanj/aktivitet', 'Artiklar', 'Räckvidd', 'Annonsvärde'], m.campaigns.map(c => [esc(c.name), String(c.count), c.reach ? esc(fReach(c.reach)) : '–', c.adValue ? esc(fKr(c.adValue)) : '–']), [1, 2, 3]);
      const jr = d.articles.some(a => a.byline);
      h += tblHtml(['Datum', 'Medium', ...(jr ? ['Journalist'] : []), 'Rubrik', 'Räckvidd', 'Annonsvärde'], d.articles.map(a => [esc(a.date ? fDM(pYmd(a.date)) : '–'), `${esc(a.outlet || '–')} (${esc(String(a.type || '').toLowerCase())})`, ...(jr ? [esc(a.byline || '–')] : []), link(a.url, a.title) + (/^https:\/\//i.test(a.pdf || '') ? ` · ${link(a.pdf, 'PDF')}` : ''), a.reach !== '' && a.reach != null ? esc(fReach(a.reach)) : '–', a.adValue !== '' && a.adValue != null ? esc(fKr(a.adValue)) : '–']), jr ? [4, 5] : [3, 4], [0]);
      return h;
    }
    if (id === 'next') {
      let h = '';
      const open = d.open.slice(0, 12);
      if (open.length) h += `<p><strong>Pågående uppgifter</strong></p><ul>${open.map(i => `<li>${esc(i.title)}${i.activity ? ` (${esc(i.activity)})` : ''}${i.owner ? ` – ${esc(i.owner)}` : ''}${i.due ? `, ${i.late ? 'skulle varit klar' : 'senast'} ${esc(fDM(pYmd(i.due)))}` : ''}</li>`).join('')}</ul>`;
      const nx = d.next.slice(0, 10);
      if (nx.length) h += `<p><strong>Inplanerade möten</strong></p><ul>${nx.map(e => `<li>${esc(fD(e.start))} – ${esc(e.subject)}</li>`).join('')}</ul>`;
      return h || '<p></p>';
    }
    return '<p></p>';
  }
  function reportSections(d) {
    return REPORT_SECTIONS.map(([id, title]) => ({ id, title, html: reportSection(id, d), auto: true, edited: false, hidden: id === 'time' && !d.time }));
  }
  /* Nyckeltal överst i rapporten; ett tal visas bara om avsnittet det hör till visas. */
  function reportFigures(f, sections) {
    const on = id => (sections || []).some(s => s.id === id && !s.hidden);
    const out = [];
    if (f.hours != null && on('time')) out.push({ value: fH(f.hours), label: f.budget ? `av ${fH(f.budget)}` : 'arbetad tid' });
    if (on('tasks')) out.push({ value: String(f.done), label: f.done === 1 ? 'genomförd uppgift' : 'genomförda uppgifter' });
    if (on('meetings')) out.push({ value: String(f.meetings), label: f.meetings === 1 ? 'möte' : 'möten' });
    if (on('media')) out.push({ value: String(f.articles), label: (f.articles === 1 ? 'artikel' : 'artiklar') + (f.reach ? ` · räckvidd ${fReach(f.reach)}` : '') });
    return out;
  }

  /* ---------- text ---------- */
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  /* Räckvidd per medium och typ, sparad i config.reach: { 'Aftonbladet': { Webb: 2300000, Print: 520000 }, 'Breakit': 95000 }.
     Ett tal gäller alla typer, som det sparades förut. I ett objekt gäller '*' för typer som saknar eget värde. */
  function reachEntry(table, outlet) {
    const k = fold(outlet);
    for (const n of Object.keys(table || {})) if (fold(n) === k) return n;
    return null;
  }
  function reachLookup(table, outlet, type) {
    if (!outlet) return 0;
    const n = reachEntry(table, outlet); if (n == null) return 0;
    const v = table[n];
    if (v && typeof v === 'object') return +(v[type] != null && v[type] !== '' ? v[type] : v['*']) || 0;
    return +v || 0;
  }
  /* Har typen ett eget värde (och inte bara det gemensamma)? */
  function reachOwn(table, outlet, type) {
    const n = reachEntry(table, outlet), v = n == null ? null : table[n];
    return !!(v && typeof v === 'object' && +v[type] > 0);
  }
  function reachSet(table, outlet, type, val) {
    const n = reachEntry(table, outlet), key = n == null ? outlet : n;
    let e = n == null ? {} : table[n];
    if (!e || typeof e !== 'object') e = +e > 0 ? { '*': +e } : {};
    e = { ...e };
    if (+val > 0) e[type || '*'] = +val; else delete e[type || '*'];
    const keys = Object.keys(e);
    if (!keys.length) delete table[key];
    else table[key] = keys.length === 1 && keys[0] === '*' ? e['*'] : e;
    return table;
  }
  const slug = s => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kund';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = s => String(s ?? '').replace(/([\\*_\[\]`])/g, '\\$1');
  const cleanName = s => String(s).replace(/["*:<>?/\\|#%~&{}]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 80) || 'Möte';
  const fill = (s, client, week) => String(s || '').replace(/\{(kund|client)\}/g, client).replace(/\{(vecka|week)\}/g, week);

  /* ---------- möten → kund ---------- */
  /* Ett möte kan ha lästs från flera kalendrar (en kopia per deltagare). m.keys har varje kopias nyckel, så att en
     koppling som någon gjort i Klientdesk utifrån sin egen kalender gäller oavsett vems kopia jobbet använder. */
  function clientOfAny(m, clients, map) {
    for (const k of m.keys || [m.key]) { const o = (map || {})[k]; if (o !== undefined) return o === 'none' ? null : clients.find(c => c.name === o) || null; }
    return clientOf({ ...m, key: undefined }, clients, map);
  }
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
        title: i.title, owner: ownerText(i) || '–', status: i.status,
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
    kids.push(H('Öppna uppgifter'));
    kids.push(a.open.length ? table(['Uppgift', 'Ansvarig', 'Klart senast', 'Status'], a.open.map(i => [i.title, i.owner, i.due, i.status]), [4600, 2000, 1638, 1400]) : P('Inga öppna uppgifter.', { color: '6B6560' }));
    kids.push(H('Anteckningar'), P(''), P(''), P(''), H('Nya uppgifter'), table(['Uppgift', 'Ansvarig', 'Klart senast'], [['', '', ''], ['', '', ''], ['', '', '']], [5638, 2400, 1600]));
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
  /* Externa händelser i kundens kalender som börjar eller pågår de närmaste dagarna (standard två veckor). */
  function upcomingExternal(cal, from, days = 14) {
    const F = ymd(from), T = ymd(addD(from, days - 1));
    return (cal || []).filter(e => e.kind === 'extern' && e.status !== 'Borttagen' && e.date && e.date <= T && (e.end || e.date) >= F)
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title), 'sv'))
      .map(e => ({ when: e.end ? `${fDM(pYmd(e.date))}–${fDM(pYmd(e.end))}` : fD(pYmd(e.date)), title: e.title, sub: e.sub || '',
        angle: String(e.angle || '').replace(/\s+/g, ' ').trim().slice(0, 240), url: /^https:\/\//i.test(e.url || '') ? e.url : '', prel: e.sure === 'Preliminärt' }));
  }
  /* events: kundens möten den veckan · items: kundens uppgifter · agendas: { eventId: webUrl } · cal: kundens kalender */
  /* time = timeSummary(...) för kunden, eller null om Fortnox inte är kopplat */
  function updateModel({ client, week, events, items, agendas, intro, outro, links, now, time, cal }) {
    now = now || today();
    const wk = isoWeek(week);
    const open = items.filter(i => i.status !== 'Klar').sort(byDue);
    /* Öppna uppgifter per aktivitet, i ordning efter närmaste datum. Uppgifter utan aktivitet kommer sist.
       Har ingen uppgift en aktivitet blir det en enda lista (groups[0].name === ''). */
    const groups = [];
    for (const i of open) {
      const name = String(i.activity || '').trim();
      let g = groups.find(x => fold(x.name) === fold(name));
      if (!g) groups.push(g = { name, items: [] });
      else if (name && name[0] !== name[0].toLowerCase() && g.name[0] === g.name[0].toLowerCase()) g.name = name; // stor bokstav vinner
      g.items.push({ title: i.title, owner: ownerText(i), status: i.status, due: i.due, late: isLate(i, now), dueText: i.due ? fD(pYmd(i.due)) : '' });
    }
    groups.sort((a, b) => (!a.name) - (!b.name));
    const since = addD(week, -7);
    const done = items.filter(i => i.status === 'Klar' && doneDate(i) && pYmd(doneDate(i)) >= since).map(i => ({ title: i.title, owner: ownerText(i), activity: i.activity || '' }));
    return {
      title: `Veckouppdatering · vecka ${wk}`, client: client.name, week: wk, range: range(week),
      intro: fill(intro ?? DEFAULT_INTRO, client.name, wk), outro: fill(outro ?? DEFAULT_OUTRO, client.name, wk),
      meetings: events.map(e => ({ when: `${fD(e.start)} ${fT(e.start)}`, subject: e.subject, agenda: (agendas || {})[e.id] || '' })),
      groups, done, links: links || {},
      external: upcomingExternal(cal, week).slice(0, 12), externalRange: `${fDM(week)}–${fDM(addD(week, 13))}`,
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
    const it = i => `<li>${esc(i.title)} – ${i.owner ? esc(i.owner) : 'ingen ansvarig'}, ${i.late ? `<strong>försenad</strong>, skulle varit klar ${esc(i.dueText)}` : i.due ? `senast ${esc(i.dueText)}` : 'inget datum'}${i.status === 'Pågår' ? ' (pågår)' : ''}</li>`;
    const named = u.groups.some(g => g.name);
    let h = `<p><strong>${esc(u.title)}</strong> · ${esc(u.client)} · ${esc(u.range)}</p>`;
    if (u.intro) h += `<p>${esc(u.intro)}</p>`;
    h += '<h3>Veckans möten</h3>' + (u.meetings.length ? `<ul>${u.meetings.map(m => `<li>${esc(m.when)} – ${esc(m.subject)}${httpsOnly(m.agenda) ? ` (<a href="${esc(m.agenda)}">dagordning</a>)` : ''}</li>`).join('')}</ul>` : '<p>Inga möten inplanerade.</p>');
    h += '<h3>Öppna uppgifter</h3>' + (u.groups.length ? u.groups.map(g => `${named ? `<p><strong>${g.name ? `Aktivitet: ${esc(g.name)}` : 'Övriga uppgifter'}</strong></p>` : ''}<ul>${g.items.map(it).join('')}</ul>`).join('') : '<p>Inget öppet.</p>');
    const ext = x => [x.sub ? x.sub.toLowerCase() : '', x.prel ? 'preliminärt datum' : ''].filter(Boolean).join(', ');
    if (u.external && u.external.length) h += `<h3>På gång externt ${esc(u.externalRange)}</h3><ul>${u.external.map(x => `<li>${esc(x.when)} – ${esc(x.title)}${ext(x) ? ` (${esc(ext(x))})` : ''}${x.url ? ` · <a href="${esc(x.url)}">källa</a>` : ''}${x.angle ? `<br><em>Vinkel: ${esc(x.angle)}</em>` : ''}</li>`).join('')}</ul>`;
    if (u.time) h += `<h3>Tid i ${esc(u.time.month)}</h3><p>${timeLine(u.time, x => `<strong>${esc(x)}</strong>`)}</p>${u.time.users.length ? `<p>${u.time.users.map(x => `${esc(x.name)} ${esc(fH(x.hours))}`).join(' · ')}</p>` : ''}`;
    if (u.done.length) h += `<h3>Klart sedan förra veckan</h3><ul>${u.done.map(i => `<li>${esc(i.title)}${i.owner ? ` – ${esc(i.owner)}` : ''}${i.activity ? ` (${esc(i.activity)})` : ''}</li>`).join('')}</ul>`;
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
    body.push(tb('Öppna uppgifter', { weight: 'Bolder', spacing: 'Large' }));
    if (!u.groups.length) body.push(tb('Inget öppet.', { isSubtle: true, spacing: 'Small' }));
    const named = u.groups.some(g => g.name);
    for (const g of u.groups) {
      if (named) body.push(tb(g.name ? `Aktivitet: ${md(g.name)}` : 'Övriga uppgifter', { weight: 'Bolder', spacing: 'Medium' }));
      for (const i of g.items) body.push(tb(`• ${md(i.title)} – ${i.owner ? md(i.owner) : 'ingen ansvarig'}, ${i.late ? `**försenad**, skulle varit klar ${i.dueText}` : i.due ? `senast ${i.dueText}` : 'inget datum'}${i.status === 'Pågår' ? ' _(pågår)_' : ''}`, { spacing: 'Small', color: i.late ? 'Attention' : 'Default' }));
    }
    if (u.external && u.external.length) {
      body.push(tb(`På gång externt ${u.externalRange}`, { weight: 'Bolder', spacing: 'Large' }));
      for (const x of u.external) {
        const what = [x.sub ? x.sub.toLowerCase() : '', x.prel ? 'preliminärt datum' : ''].filter(Boolean).join(', ');
        body.push(tb(`**${md(x.when)}** – ${md(x.title)}${what ? ` _(${md(what)})_` : ''}${x.url ? ` · [källa](${x.url})` : ''}`, { spacing: 'Small' }));
        if (x.angle) body.push(tb(`Vinkel: ${md(x.angle)}`, { spacing: 'None', isSubtle: true, size: 'Small' }));
      }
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
  /* Bara Microsofts adresser för Teams-arbetsflöden (Power Automate/Logic Apps, äldre Office 365-anslutningar).
     Webhooken ligger i config.json som alla på webbplatsen kan ändra, så jobben postar aldrig någon annanstans. */
  const WEBHOOK_HOSTS = ['.logic.azure.com', '.api.powerplatform.com', '.webhook.office.com'];
  const okWebhook = u => { try { const x = new URL(String(u || '').trim()); return x.protocol === 'https:' && !x.username && !x.password && WEBHOOK_HOSTS.some(h => x.hostname.toLowerCase().endsWith(h)); } catch { return false; } };
  const webhookPayload = card => ({ type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }] });

  const api = {
    STATUSES, DAYS, DAYS_LONG, MONTHS, AGENDA_POINTS, DEFAULT_INTRO, DEFAULT_OUTRO,
    pad, ymd, pYmd, today, addD, monday, isoWeek, weekKey, fD, fDM, fT, fLong, range, weekLabel, dueText, isLate, doneDate, byDue,
    monthKey, monthName, fH, workdayShare, fortnoxNumbers, timeSummary, timeLine, upcomingExternal,
    MEDIA_TYPES, MEDIA_COLUMNS, MEDIA_SELECT, mediaListName, mediaType, mediaFields, fromMediaFields, fNum, fReach, fKr, mediaSummary, mediaCard, cleanByline, clientOfAny, reachLookup, reachOwn, reachSet, ownerNames, ownerEmails, ownerText, andList, setOwners,
    CAL_KINDS, CAL_STORED, EXT_TYPES, CAL_STATUS, CAL_COLUMNS, CAL_SELECT, CAL_FORMAT, calListName, calKind, kindOf, extType, calKey, calSame, calFields, fromCalFields, calPrompt, briefPrompt, parseCalJson, parseIcs, feedMatch,
    REPORT_SECTIONS, monthRange, monthLabel, shiftMonth, reportFileName, reportDocName, reportData, reportSection, reportSections, reportFigures,
    fold, slug, esc, md, cleanName, fill, clientOf, agendaName, agendaModel, agendaDoc, updateModel, updateHtml, updateCard, webhookPayload, okWebhook,
  };
  root.ClientDeskCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
