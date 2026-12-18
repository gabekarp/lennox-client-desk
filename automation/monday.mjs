// Klientdesk – måndagsjobbet.
// Körs av GitHub Actions (.github/workflows/monday.yml) varje måndag:
//   1. läser veckans möten i kalendern (calendarUser i config.js)
//   2. skapar en Word-dagordning per kundmöte i kundens SharePoint-mapp
//   3. postar veckouppdateringen i varje kunds Teams-kanal via kanalens Workflows-webhook
//   4. skriver vad som hände i _klientdesk/state.json så att appen kan visa det
// Loggen innehåller bara antal, aldrig kundnamn eller mötesrubriker.

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const C = require(path.join(here, '..', 'core.js'));
const docx = require('docx');

const G = 'https://graph.microsoft.com/v1.0';
const CFG_DIR = '_klientdesk';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function readConfig(file = path.join(here, '..', 'config.js')) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), ctx);
  return ctx.window.CLIENT_DESK || {};
}

export async function run({ env = process.env, fetch = globalThis.fetch, now = () => new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log } = {}) {
  const CD = readConfig(env.CONFIG_FILE || undefined);
  const force = env.FORCE === 'true', manual = env.MANUAL === 'true', dry = env.DRY_RUN === 'true';
  const need = ['siteUrl', 'calendarUser'].filter(k => !CD[k]);
  if (need.length) throw new Error(`config.js saknar ${need.join(', ')}`);
  for (const k of ['AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET']) if (!env[k]) throw new Error(`GitHub-secret ${k} saknas`);

  /* ---- rätt tid? (GitHub kör jobbet varje timme på måndagsmorgonen; bara en körning gör jobbet) ---- */
  const [hh, mm] = String(CD.mondayTime || '08:00').split(':').map(Number);
  const start = now(), target = new Date(start); target.setHours(hh, mm || 0, 0, 0);
  if (!manual && !force) {
    if (start.getDay() !== 1) { log('Inte måndag – inget att göra.'); return { skipped: 'not-monday' }; }
    if (target - start > 25 * 60e3) { log(`För tidigt (${C.fT(start)}) – en senare körning tar det.`); return { skipped: 'early' }; }
  }

  /* ---- Microsoft Graph med appens egen behörighet ---- */
  let tok = '';
  async function token() {
    const body = new URLSearchParams({ client_id: env.AZURE_CLIENT_ID, client_secret: env.AZURE_CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' });
    const r = await fetch(`https://login.microsoftonline.com/${env.AZURE_TENANT_ID || CD.tenantId}/oauth2/v2.0/token`, { method: 'POST', body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('Inloggningen mot Microsoft misslyckades: ' + String(j.error_description || j.error || r.status).split('\n')[0]);
    return j.access_token;
  }
  async function g(p, o = {}) {
    tok ||= await token();
    const h = { Authorization: 'Bearer ' + tok, ...(o.headers || {}) };
    let body = o.body;
    if (body && !(body instanceof Uint8Array) && typeof body !== 'string') { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    for (let a = 0; ; a++) {
      const r = await fetch(p.startsWith('http') ? p : G + p, { method: o.method || 'GET', headers: h, body });
      if ((r.status === 429 || r.status === 503 || r.status === 504) && a < 4) { await sleep((+r.headers.get('Retry-After') || 3) * 1000); continue; }
      if (r.status === 404 && o.ok404) return null;
      if (r.status === 409 && o.ok409) return { conflict: true };
      if (!r.ok) { let m = r.statusText; try { m = (await r.json()).error?.message || m; } catch {} throw new Error(`${m} (${r.status})`); }
      if (o.json === false) return r;
      return r.status === 204 ? {} : r.json();
    }
  }
  async function gAll(p) { const out = []; let u = p; while (u) { const j = await g(u); out.push(...(j.value || [])); u = j['@odata.nextLink']; } return out; }
  const enc = p => p.split('/').filter(Boolean).map(encodeURIComponent).join('/');

  /* ---- SharePoint ---- */
  const u = new URL(CD.siteUrl.trim()), sm = u.pathname.match(/^\/(sites|teams)\/[^/]+/i);
  const site = await g(`/sites/${u.hostname}${sm ? ':' + sm[0] : ''}?$select=id`);
  let drive;
  if (CD.library) { const all = (await g(`/sites/${site.id}/drives?$select=id,name`)).value; drive = all.find(x => C.fold(x.name) === C.fold(CD.library)); if (!drive) throw new Error('Dokumentbiblioteket i config.js hittades inte'); }
  else drive = await g(`/sites/${site.id}/drive?$select=id`);
  const root = CD.clientsFolder ? await g(`/drives/${drive.id}/root:/${enc(CD.clientsFolder)}?$select=id`, { ok404: true }) : await g(`/drives/${drive.id}/root?$select=id`);
  if (!root) throw new Error('Kundmappen i config.js hittades inte');
  const readJson = async name => { const r = await g(`/drives/${drive.id}/items/${root.id}:/${CFG_DIR}/${name}:/content`, { ok404: true, json: false }); return r ? r.json() : null; };
  async function ensureFolder(parentId, p) {
    let id = parentId;
    for (const seg of p.split('/').filter(Boolean)) {
      const ex = await g(`/drives/${drive.id}/items/${id}:/${encodeURIComponent(seg)}?$select=id`, { ok404: true });
      id = ex ? ex.id : (await g(`/drives/${drive.id}/items/${id}/children`, { method: 'POST', body: { name: seg, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' } })).id;
    }
    return id;
  }
  const writeJson = async (name, data) => {
    const fid = await ensureFolder(root.id, CFG_DIR);
    await g(`/drives/${drive.id}/items/${fid}:/${name}:/content`, { method: 'PUT', body: JSON.stringify(data, null, 2), headers: { 'Content-Type': 'application/json' } });
  };

  const cfg = (await readJson('config.json')) || {};
  if (!cfg.clients) { log('Inga kundinställningar än – öppna Klientdesk och spara inställningarna först.'); return { skipped: 'no-config' }; }
  const state = (await readJson('state.json')) || { version: 1, runs: {} };
  state.runs ||= {};
  const week = C.monday(start), wk = C.weekKey(week), day = new Date(start); day.setHours(0, 0, 0, 0);
  if (state.runs[wk] && !force) { log(`Vecka ${C.isoWeek(week)} är redan klar – inget att göra.`); return { skipped: 'done' }; }

  if (!manual && !force) { const wait = target - now(); if (wait > 0) { log(`Väntar ${Math.ceil(wait / 60e3)} min till kl. ${CD.mondayTime}.`); await sleep(wait); } }

  /* ---- kunder (samma ordning och kortnamn som appen) ---- */
  const folders = (await gAll(`/drives/${drive.id}/items/${root.id}/children?$top=200&$select=id,name,folder,webUrl`)).filter(f => f.folder && !/^[_.]/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  const seen = {};
  const clients = folders.map(f => {
    const c = cfg.clients[f.name] || {}; let s = C.slug(f.name); if (seen[s]) s += '-' + (++seen[s]); else seen[s] = 1;
    return { id: f.id, name: f.name, webUrl: f.webUrl, slug: s, domains: c.domains || [], keywords: c.keywords || [], webhook: c.webhook || '', listId: c.listId || '', listUrl: c.listUrl || '', agendaFolder: c.agendaFolder || '', hidden: !!c.hidden };
  }).filter(c => !c.hidden);
  log(`${clients.length} kunder, ${clients.filter(c => c.webhook).length} med webhook.`);

  /* ---- åtgärder ---- */
  const items = {};
  for (const c of clients) {
    items[c.name] = !c.listId ? [] : (await gAll(`/sites/${site.id}/lists/${c.listId}/items?$select=id,lastModifiedDateTime&$expand=fields($select=Title,Owner,OwnerEmail,Due,Status,Notes,Completed,Meeting)&$top=500`).catch(() => [])).map(x => {
      const f = x.fields || {};
      return { id: x.id, client: c.name, title: f.Title || '', owner: f.Owner || '', due: f.Due ? C.ymd(new Date(f.Due)) : '', status: C.STATUSES.includes(f.Status) ? f.Status : C.STATUSES[0], completed: f.Completed ? C.ymd(new Date(f.Completed)) : '', modified: x.lastModifiedDateTime ? C.ymd(new Date(x.lastModifiedDateTime)) : '' };
    });
  }

  /* ---- veckans möten ---- */
  const sel = 'id,subject,start,end,isAllDay,isCancelled,attendees,organizer,location,onlineMeeting,seriesMasterId,responseStatus';
  const raw = await gAll(`/users/${encodeURIComponent(CD.calendarUser)}/calendarView?startDateTime=${week.toISOString()}&endDateTime=${C.addD(week, 7).toISOString()}&$top=200&$select=${sel}&$orderby=start/dateTime`);
  const events = raw.filter(e => !e.isCancelled && !e.isAllDay && e.responseStatus?.response !== 'declined').map(e => ({
    id: e.id, key: e.seriesMasterId || e.id, subject: e.subject || '(Utan rubrik)',
    start: new Date(e.start.dateTime.slice(0, 19) + 'Z'), end: new Date(e.end.dateTime.slice(0, 19) + 'Z'),
    attendees: (e.attendees || []).map(a => ({ name: a.emailAddress?.name || a.emailAddress?.address || '', email: (a.emailAddress?.address || '').toLowerCase() })),
    location: e.location?.displayName || '', join: e.onlineMeeting?.joinUrl || '',
  })).filter(e => e.attendees.length > 0);
  const byClient = new Map(clients.map(c => [c.name, []]));
  for (const e of events) { const c = C.clientOf(e, clients, cfg.meetingMap); if (c) byClient.get(c.name).push(e); }
  log(`${events.length} möten i veckan, ${[...byClient.values()].flat().length} kopplade till kunder.`);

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
    if (!ev.length && !its.some(i => i.status !== 'Klar')) { run.clients[c.name] = { posted: false, skipped: 'inget att rapportera' }; continue; }
    const desk = CD.appUrl ? CD.appUrl.replace(/#.*$/, '') + '#c-' + c.slug : '';
    const model = C.updateModel({ client: c, week, events: ev, items: its, agendas, intro: cfg.intro, outro: cfg.outro, links: { list: c.listUrl, desk, folder: c.webUrl }, now: day });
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

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  run().then(r => { if (r?.errors) process.exitCode = 1; }).catch(e => { console.error('Fel: ' + e.message); process.exitCode = 1; });
}
