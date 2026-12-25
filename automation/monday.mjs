// Klientdesk – måndagsjobbet.
// Körs av GitHub Actions (.github/workflows/monday.yml) varje måndag:
//   1. läser veckans möten i kalendrarna för alla i varje kunds projektgrupp
//   2. skapar en Word-dagordning per kundmöte i kundens SharePoint-mapp
//   3. postar veckouppdateringen i varje kunds Teams-kanal via kanalens Workflows-webhook,
//      med månadens tid från Fortnox (_klientdesk/tid.json) om den finns
//   4. skriver vad som hände i _klientdesk/state.json så att appen kan visa det
// Loggen innehåller bara antal, aldrig kundnamn eller mötesrubriker.

import { createRequire } from 'node:module';
import { C, readConfig, graphClient, mergeClients, isMain, hasJobLogin } from './lib.mjs';

const require = createRequire(import.meta.url);
const docx = require('docx');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export { readConfig };

export async function run({ env = process.env, fetch = globalThis.fetch, now = () => new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log } = {}) {
  const CD = readConfig(env.CONFIG_FILE || undefined);
  const force = env.FORCE === 'true', manual = env.MANUAL === 'true', dry = env.DRY_RUN === 'true';
  if (!hasJobLogin(env) || !CD.siteUrl) { log('Microsoft 365 är inte uppsatt än (AZURE_CLIENT_ID, federerad inloggning eller siteUrl i config.js saknas) – hoppar över.'); return { skipped: 'not-configured' }; }
  const start = now();
  if (!manual && !force && start.getDay() !== 1) { log('Inte måndag – inget att göra.'); return { skipped: 'not-monday' }; }

  /* ---- Microsoft 365 (appens egen behörighet) ---- */
  const { g, gAll, enc, open } = graphClient({ env, fetch, sleep, CD });
  const { site, drive, root, ensureFolder, readJson, writeJson } = await open();

  const cfg = (await readJson('config.json')) || {};
  if (!cfg.clients) { log('Inga kundinställningar än – öppna Klientdesk och spara inställningarna först.'); return { skipped: 'no-config' }; }
  // Tiden ställs in i Klientdesk › Inställningar › Måndagsjobbet; config.js gäller om inget är valt där.
  const mondayTime = String(cfg.mondayTime || CD.mondayTime || '08:00');

  /* ---- rätt tid? (GitHub kör jobbet varje timme på måndagsmorgonen; bara en körning gör jobbet) ---- */
  const [hh, mm] = mondayTime.split(':').map(Number);
  const target = new Date(start); target.setHours(hh, mm || 0, 0, 0);
  if (!manual && !force && target - start > 25 * 60e3) { log(`För tidigt (${C.fT(start)}) – en senare körning tar det.`); return { skipped: 'early' }; }
  const state = (await readJson('state.json')) || { version: 1, runs: {} };
  state.runs ||= {};
  const week = C.monday(start), wk = C.weekKey(week), day = new Date(start); day.setHours(0, 0, 0, 0);
  if (state.runs[wk] && !force) { log(`Vecka ${C.isoWeek(week)} är redan klar – inget att göra.`); return { skipped: 'done' }; }

  if (!manual && !force) { const wait = target - now(); if (wait > 0) { log(`Väntar ${Math.ceil(wait / 60e3)} min till kl. ${mondayTime}.`); await sleep(wait); } }

  /* ---- kunder (samma ordning och kortnamn som appen) ---- */
  const folders = await gAll(`/drives/${drive.id}/items/${root.id}/children?$top=200&$select=id,name,folder,webUrl`);
  const clients = mergeClients(folders, cfg.clients).filter(c => !c.hidden);
  const tid = await readJson('tid.json').catch(() => null);
  log(`${clients.length} kunder, ${clients.filter(c => c.webhook).length} med webhook.`);

  /* ---- uppgifter ---- */
  const items = {};
  for (const c of clients) {
    // Listor som ännu inte har kolumnen Aktivitet (den läggs till när någon öppnar Klientdesk) läses utan den.
    const sel = act => `/sites/${site.id}/lists/${c.listId}/items?$select=id,lastModifiedDateTime&$expand=fields($select=Title,Owner,OwnerEmail,Due,Status,Notes,Completed,Meeting${act ? ',Activity' : ''})&$top=500`;
    items[c.name] = !c.listId ? [] : (await gAll(sel(true)).catch(() => gAll(sel(false))).catch(() => [])).map(x => {
      const f = x.fields || {};
      return { id: x.id, client: c.name, title: f.Title || '', owner: f.Owner || '', due: f.Due ? C.ymd(new Date(f.Due)) : '', status: C.STATUSES.includes(f.Status) ? f.Status : C.STATUSES[0], completed: f.Completed ? C.ymd(new Date(f.Completed)) : '', modified: x.lastModifiedDateTime ? C.ymd(new Date(x.lastModifiedDateTime)) : '', activity: f.Activity || '' };
    });
  }

  /* ---- kalendrar: externa händelser de närmaste två veckorna (bara kunder med webhook) ---- */
  const cal = {};
  const posting = clients.filter(c => c.webhook);
  const allLists = posting.length ? await gAll(`/sites/${site.id}/lists?$select=id,displayName`).catch(() => []) : [];
  for (const c of posting) {
    const l = allLists.find(x => x.displayName === C.calListName(c));
    cal[c.name] = !l ? [] : (await gAll(`/sites/${site.id}/lists/${l.id}/items?$select=id&$expand=fields($select=${C.CAL_SELECT})&$top=500`).catch(() => [])).map(x => C.fromCalFields(x, c));
  }

  /* ---- veckans möten: kalendrarna för alla i kundens projektgrupp ----
     Varje kund får mötena i kalendrarna hos projektledaren och medlemmarna, plus en extra kalender om en sådan är vald
     under Inställningar › Måndagsjobbet. Samma möte i flera kalendrar räknas en gång (iCalUId). Privata möten och
     möten som inte går att koppla till kunden används inte. Loggen visar bara antal. */
  const sel = 'id,iCalUId,subject,start,end,isAllDay,isCancelled,sensitivity,attendees,organizer,location,onlineMeeting,seriesMasterId,responseStatus';
  const lower = x => String(x || '').trim().toLowerCase();
  const extra = lower(cfg.calendarUser || CD.calendarUser);
  const peopleOf = n => { const p = cfg.clients?.[n] || {}; return [...new Set([p.lead, ...(Array.isArray(p.members) ? p.members : []), extra].map(lower).filter(Boolean))]; };
  const mailboxes = [...new Set(clients.flatMap(c => peopleOf(c.name)))];
  const toEvent = e => ({
    id: e.id, key: e.seriesMasterId || e.id, uid: e.iCalUId || `${e.subject}|${e.start?.dateTime}`, subject: e.subject || '(Utan rubrik)',
    start: new Date(e.start.dateTime.slice(0, 19) + 'Z'), end: new Date(e.end.dateTime.slice(0, 19) + 'Z'),
    attendees: (e.attendees || []).map(a => ({ name: a.emailAddress?.name || a.emailAddress?.address || '', email: (a.emailAddress?.address || '').toLowerCase() })),
    location: e.location?.displayName || '', join: e.onlineMeeting?.joinUrl || '',
  });
  const byMailbox = new Map(); let calFail = 0;
  for (const mb of mailboxes) {
    try {
      const raw = await gAll(`/users/${encodeURIComponent(mb)}/calendarView?startDateTime=${week.toISOString()}&endDateTime=${C.addD(week, 7).toISOString()}&$top=200&$select=${sel}&$orderby=start/dateTime`);
      byMailbox.set(mb, raw.filter(e => !e.isCancelled && !e.isAllDay && e.sensitivity !== 'private' && e.responseStatus?.response !== 'declined').map(toEvent).filter(e => e.attendees.length > 0));
    } catch (err) { calFail++; byMailbox.set(mb, []); }
  }
  const byClient = new Map(clients.map(c => [c.name, []]));
  let noCal = 0;
  for (const c of clients) {
    const people = peopleOf(c.name); if (!people.length) noCal++;
    const seen = new Map();
    for (const mb of people) for (const e of byMailbox.get(mb) || []) {
      const s = seen.get(e.uid);
      if (s) { if (!s.keys.includes(e.key)) s.keys.push(e.key); continue; }
      seen.set(e.uid, { ...e, keys: [e.key] });
    }
    byClient.set(c.name, [...seen.values()].filter(e => C.clientOfAny(e, clients, cfg.meetingMap) === c).sort((a, b) => a.start - b.start));
  }
  log(`${mailboxes.length} kalendrar lästa${calFail ? `, ${calFail} gick inte att läsa (be IT ge jobbet åtkomst till dem, se README)` : ''}. ${[...byClient.values()].flat().length} möten kopplade till kunder${noCal ? `, ${noCal} kunder utan projektgrupp` : ''}.`);

  /* ---- dagordningar ---- */
  const agendas = {}; let created = 0, errors = 0;
  for (const c of clients) for (const e of byClient.get(c.name)) {
    const folder = c.agendaFolder || cfg.agendaFolder || 'Dagordningar', name = C.agendaName(e);
    try {
      const ex = await g(`/drives/${drive.id}/items/${c.id}:/${enc(folder + '/' + name)}?$select=webUrl`, { ok404: true });
      if (ex) { agendas[e.id] = ex.webUrl; continue; }
      if (dry) { created++; continue; }
      const buf = await docx.Packer.toBuffer(C.agendaDoc(docx, C.agendaModel(e, c, items[c.name])));
      const fid = await ensureFolder(c.id, folder);
      const r = await g(`/drives/${drive.id}/items/${fid}:/${encodeURIComponent(name)}:/content?@microsoft.graph.conflictBehavior=fail`, { method: 'PUT', body: new Uint8Array(buf), headers: { 'Content-Type': DOCX }, ok409: true });
      agendas[e.id] = r.conflict ? (await g(`/drives/${drive.id}/items/${fid}:/${encodeURIComponent(name)}?$select=webUrl`)).webUrl : r.webUrl;
      created++;
    } catch (err) { errors++; log(`Dagordning misslyckades: ${err.message}`); }
  }
  log(`${created} nya dagordningar${dry ? ' (testkörning, inget sparat)' : ''}.`);

  /* ---- veckouppdateringar ---- */
  const run = { at: new Date().toISOString(), clients: {}, agendas: created, errors: 0, dryRun: dry || undefined };
  let posted = 0, idx = 0;
  for (const c of clients) {
    idx++;
    const ev = byClient.get(c.name), its = items[c.name];
    if (!c.webhook) continue;
    if (!C.okWebhook(c.webhook)) { errors++; run.clients[c.name] = { posted: false, error: 'webhooken är inte en Teams-adress' }; log(`Kund ${idx}: webhooken är inte en adress för Teams-arbetsflöden – inget postat. Klistra in den igen under Inställningar › Kunder.`); continue; }
    if (!ev.length && !its.some(i => i.status !== 'Klar') && !C.upcomingExternal(cal[c.name], week).length) { run.clients[c.name] = { posted: false, skipped: 'inget att rapportera' }; continue; }
    const desk = CD.appUrl ? CD.appUrl.replace(/#.*$/, '') + '#c-' + c.slug : '';
    const model = C.updateModel({ client: c, week, events: ev, items: its, agendas, intro: cfg.intro, outro: cfg.outro, links: { list: c.listUrl, desk, folder: c.webUrl }, now: day,
      time: tid ? C.timeSummary(tid, C.fortnoxNumbers(c, tid).numbers, c.budget, day) : null, cal: cal[c.name] });
    if (dry) { run.clients[c.name] = { posted: false, dryRun: true }; continue; }
    try {
      const r = await fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(C.webhookPayload(C.updateCard(model))) });
      if (!r.ok) throw new Error(`webhooken svarade ${r.status}`);
      run.clients[c.name] = { posted: true, at: new Date().toISOString() }; posted++;
      log(`Kund ${idx}: postad.`);
    } catch (err) { errors++; run.clients[c.name] = { posted: false, error: err.message }; log(`Kund ${idx}: kunde inte posta (${err.message}).`); }
  }
  run.errors = errors;
  log(`${posted} veckouppdateringar postade, ${errors} fel.`);

  if (!dry) {
    state.runs[wk] = run;
    for (const k of Object.keys(state.runs).sort().slice(0, -12)) delete state.runs[k];
    await writeJson('state.json', state);
  }
  return { posted, created, errors };
}

if (isMain(import.meta.url)) {
  run().then(r => { if (r?.errors) process.exitCode = 1; }).catch(e => { console.error('Fel: ' + e.message); process.exitCode = 1; });
}
