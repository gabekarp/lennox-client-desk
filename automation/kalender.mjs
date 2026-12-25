// Klientdesk – kundkalendern.
// Körs av GitHub Actions (.github/workflows/kalender.yml) varje morgon.
//  1. Kalenderflöden (iCal eller RSS) per kund, t.ex. riksdagens kalender, filtreras på kundens nyckelord.
//     Matchande händelser läggs in som externa händelser. Det här görs varje körning.
//  2. På måndagar (eller när jobbet körs för hand med ”Kör Claude nu”) startar jobbet Claude Code för varje kund:
//     Claude läser nya eller ändrade filer i kundens planeringsmapp (årsplaner, workshopanteckningar) och letar
//     externa händelser på webben utifrån underlaget om kunden. Kräver CLAUDE_CODE_OAUTH_TOKEN (ditt Claude-konto)
//     eller ANTHROPIC_API_KEY (API-nyckel) som GitHub-secret.
// Allt hamnar i SharePoint-listan ”Kalender – Kund” med status ”Ny”. Det som någon har tagit bort i Klientdesk
// kommer inte tillbaka. Loggen innehåller bara antal, aldrig kundnamn eller rubriker.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { C, readConfig, graphClient, mergeClients, isMain, hasJobLogin } from './lib.mjs';
import { parseFeed } from './media.mjs';

const OFFICE = /\.(docx?|pptx?|xlsx?|odt|odp|ods|rtf)$/i, PDF = /\.pdf$/i, TXT = /\.(txt|md)$/i;
const FEED_DAYS = 183; // hur långt fram kalenderflöden läses
/* Verktyg som aldrig får användas: inga skrivande eller körande verktyg, och webb och filer aldrig i samma körning. */
const ALWAYS_OFF = ['Bash', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Task', 'TodoWrite'];
const NO_WEB = ['WebSearch', 'WebFetch', ...ALWAYS_OFF], NO_FILES = ['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', ...ALWAYS_OFF];
const safeName = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 120);

/* Kör Claude Code utan dialog. Bara de verktyg som behövs, och bara inloggningen i miljön (inga andra secrets). */
export function runClaude({ prompt, cwd, env, tools, disallowed = [], turns = 40, timeoutMs = 20 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    const childEnv = { PATH: env.PATH || process.env.PATH, HOME: env.HOME || process.env.HOME, TZ: env.TZ || 'Europe/Stockholm' };
    if (env.CLAUDE_CODE_OAUTH_TOKEN) childEnv.CLAUDE_CODE_OAUTH_TOKEN = env.CLAUDE_CODE_OAUTH_TOKEN;
    else if (env.ANTHROPIC_API_KEY) childEnv.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
    const args = ['-p', prompt, '--output-format', 'json', '--allowedTools', tools.join(','), '--max-turns', String(turns)];
    if (disallowed.length) args.push('--disallowedTools', disallowed.join(','));
    if (env.CLAUDE_MODEL) args.push('--model', env.CLAUDE_MODEL);
    const p = spawn(env.CLAUDE_BIN || 'claude', args, { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', done = false;
    const timer = setTimeout(() => { if (!done) { p.kill('SIGTERM'); reject(new Error('Claude tog för lång tid')); done = true; } }, timeoutMs);
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', () => {});
    p.on('error', e => { if (!done) { done = true; clearTimeout(timer); reject(new Error(e.code === 'ENOENT' ? 'Claude Code är inte installerat' : 'kunde inte starta Claude Code')); } });
    p.on('close', code => {
      if (done) return; done = true; clearTimeout(timer);
      let j = null; try { j = JSON.parse(out.trim().split('\n').pop()); } catch {}
      if (!j) return reject(new Error(`Claude Code avslutades med kod ${code}`));
      if (j.is_error || typeof j.result !== 'string') return reject(new Error(j.subtype && j.subtype !== 'success' ? `Claude stoppade (${j.subtype})` : 'Claude svarade med ett fel'));
      resolve({ text: j.result, cost: j.total_cost_usd });
    });
  });
}

export async function run({ env = process.env, fetch = globalThis.fetch, now = () => new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log, claude = runClaude } = {}) {
  const CD = readConfig(env.CONFIG_FILE || undefined);
  if (!hasJobLogin(env) || !CD.siteUrl) { log('Microsoft 365 är inte uppsatt än (AZURE_CLIENT_ID, federerad inloggning eller siteUrl i config.js saknas) – hoppar över.'); return { skipped: 'not-configured' }; }
  const gc = graphClient({ env, fetch, sleep, CD }), { g, gAll, enc } = gc;
  const sp = await gc.open();
  const cfg = (await sp.readJson('config.json')) || {};
  const folders = await gAll(`/drives/${sp.drive.id}/items/${sp.root.id}/children?$top=200&$select=id,name,folder,webUrl`);
  let clients = mergeClients(folders, cfg.clients).filter(c => !c.hidden);
  if (env.KUND) clients = clients.filter(c => C.fold(c.name).includes(C.fold(env.KUND)));
  const state = (await sp.readJson('kalender-state.json').catch(() => null)) || { version: 1 };
  state.clients ||= {}; state.feeds ||= {}; state.files ||= {};
  const t = now(), today = C.ymd(t), horizon = C.ymd(C.addD(t, FEED_DAYS));
  const auth = !!(env.CLAUDE_CODE_OAUTH_TOKEN || env.ANTHROPIC_API_KEY);
  const forced = /^(1|true|ja)$/i.test(env.CLAUDE || '');
  const claudeDay = forced || (t.getDay() === 1 && (!state.claudeAt || C.ymd(new Date(state.claudeAt)) !== today));
  if (claudeDay && !auth) log('Ingen inloggning för Claude (CLAUDE_CODE_OAUTH_TOKEN eller ANTHROPIC_API_KEY) – Claude-delen hoppas över.');
  const useClaude = claudeDay && auth;

  let lists = null;
  const findList = async (c, create) => {
    lists ||= await gAll(`/sites/${sp.site.id}/lists?$select=id,displayName,webUrl`);
    let l = lists.find(x => x.displayName === C.calListName(c));
    if (!l && create) { l = await g(`/sites/${sp.site.id}/lists`, { method: 'POST', body: { displayName: C.calListName(c), list: { template: 'genericList' }, columns: C.CAL_COLUMNS } }); lists.push(l); }
    return l || null;
  };
  async function planFiles(c, folder) {
    const base = await g(`/drives/${sp.drive.id}/items/${c.id}:/${enc(folder)}?$select=id`, { ok404: true });
    if (!base) return [];
    const out = [];
    const walk = async (id, depth) => {
      for (const k of await gAll(`/drives/${sp.drive.id}/items/${id}/children?$select=id,name,file,folder,size,lastModifiedDateTime&$top=200`)) {
        if (k.folder && depth < 1) await walk(k.id, depth + 1);
        else if (k.file && (OFFICE.test(k.name) || PDF.test(k.name) || TXT.test(k.name)) && (k.size || 0) <= 25e6) out.push(k);
      }
    };
    await walk(base.id, 0);
    return out.sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)));
  }
  /* Word, PowerPoint och Excel hämtas som PDF (SharePoint konverterar), så att Claude kan läsa dem. */
  async function download(f) {
    const r = await g(`/drives/${sp.drive.id}/items/${f.id}/content${OFFICE.test(f.name) ? '?format=pdf' : ''}`, { json: false });
    return { name: safeName(OFFICE.test(f.name) ? f.name.replace(OFFICE, '') + '.pdf' : f.name), buf: Buffer.from(await r.arrayBuffer()) };
  }

  let added = 0, updated = 0, errors = 0, idx = 0;
  for (const c of clients) {
    idx++;
    const feeds = (c.calFeeds || []).filter(f => /^https?:\/\//i.test(f.url || ''));
    const web = !!(c.research && String(c.brief || '').trim());
    if (!feeds.length && !useClaude) continue;
    let ex = null;
    const load = async () => {
      if (ex) return ex;
      const l = await findList(c, false);
      ex = { list: l, items: l ? (await gAll(`/sites/${sp.site.id}/lists/${l.id}/items?$select=id&$expand=fields($select=${C.CAL_SELECT})&$top=500`)).map(x => C.fromCalFields(x, c)) : [] };
      return ex;
    };
    // Samma händelse (även en som har tagits bort) läggs aldrig in två gånger.
    const add = async e => {
      if (ex.items.some(x => (e.key && x.key === e.key) || C.calSame(x, e))) return false;
      ex.list ||= await findList(c, true);
      e.key ||= C.calKey(e);
      await g(`/sites/${sp.site.id}/lists/${ex.list.id}/items`, { method: 'POST', body: { fields: C.calFields(e, true) } });
      ex.items.push(e); added++; return true;
    };

    /* 1. Kalenderflöden */
    for (const f of feeds) {
      const st = state.feeds[f.url] ||= {};
      try {
        const r = await fetch(f.url, { headers: { Accept: 'text/calendar, application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5' } });
        if (!r.ok) throw new Error(`flödet svarade ${r.status}`);
        const txt = await r.text();
        const evs = (/BEGIN:VCALENDAR/.test(txt) ? C.parseIcs(txt) : parseFeed(txt).map(a => ({ uid: a.extId, title: a.title, date: a.date, end: '', notes: a.teaser, url: a.url, time: '', location: '' })))
          .filter(e => e.date && e.date >= today && e.date <= horizon);
        const words = String(f.words || '').split(/[,;]+/).map(s => s.trim()).filter(Boolean);
        const hits = evs.filter(e => C.feedMatch(words, e.title, e.notes, e.location));
        Object.assign(st, { checked: new Date().toISOString(), total: evs.length, matched: hits.length }); delete st.error;
        await load();
        let n = 0, u = 0;
        for (const e of hits.slice(0, 80)) {
          const key = ('feed:' + e.uid).slice(0, 250);
          const cur = ex.items.find(x => x.key === key);
          const ev = { title: e.title, date: e.date, end: e.end || '', kind: 'extern', sub: f.sub || 'Övrigt',
            notes: [e.time ? `Kl. ${e.time}.` : '', e.location ? `Plats: ${e.location}.` : '', e.notes || ''].filter(Boolean).join(' ').slice(0, 1500),
            url: e.url || '', origin: `Kalenderflöde: ${f.label || new URL(f.url).hostname}`, sure: 'Bekräftat', status: 'Ny', key };
          if (cur) {
            // Riksdagens kalender ändras ibland med kort varsel: flytta händelsen om datum eller rubrik har ändrats.
            if (cur.status !== 'Borttagen' && cur.id && (cur.date !== ev.date || cur.title !== ev.title || (cur.end || '') !== ev.end)) {
              await g(`/sites/${sp.site.id}/lists/${ex.list.id}/items/${cur.id}/fields`, { method: 'PATCH', body: { Title: ev.title, CalDate: C.calFields(ev).CalDate, CalEnd: C.calFields(ev).CalEnd } });
              Object.assign(cur, { title: ev.title, date: ev.date, end: ev.end }); u++; updated++;
            }
            continue;
          }
          if (await add(ev)) n++;
        }
        if (n || u) log(`Kund ${idx}: ${n} nya och ${u} ändrade händelser från ett kalenderflöde.`);
      } catch (e) { errors++; st.error = String(e.message).slice(0, 200); log(`Kund ${idx}: ett kalenderflöde kunde inte läsas (${st.error}).`); }
    }

    /* 2. Claude: planeringsfiler och omvärldsbevakning */
    if (!useClaude) continue;
    const cst = state.clients[c.name] ||= {};
    let files = [];
    try { files = await planFiles(c, c.planFolder || cfg.planFolder || 'Planering'); }
    catch (e) { errors++; log(`Kund ${idx}: planeringsmappen kunde inte läsas (${e.message}).`); }
    const changed = files.filter(f => state.files[f.id] !== f.lastModifiedDateTime).slice(0, 12);
    if (!changed.length && !web) continue;
    /* Två separata körningar, så att en webbsida aldrig kan få Claude att skicka kundens planeringsfiler vidare:
       planeringsfilerna läses utan webbverktyg, och webbsökningen görs i en tom mapp utan filverktyg och
       utan kundens interna planer i underlaget. */
    let n = 0, dup = 0, skippedAll = 0, read = [], failed = '';
    const done = [];
    const take = async (events, origin) => {
      for (const e of events) {
        e.origin = origin === 'plans' && e.kind !== 'extern' ? 'Planeringsunderlag' : 'Claude';
        if (e.kind === 'extern' && !e.url) e.sure = 'Preliminärt';
        if (await add(e)) n++; else dup++;
      }
    };
    if (changed.length) {
      const dir = mkdtempSync(path.join(tmpdir(), 'kalender-plans-'));
      try {
        mkdirSync(path.join(dir, 'plans'));
        for (const f of changed) {
          try { const d = await download(f); writeFileSync(path.join(dir, 'plans', d.name), d.buf); read.push(f); }
          catch (e) { errors++; log(`Kund ${idx}: en planeringsfil kunde inte hämtas (${e.message}).`); }
        }
        if (read.length) {
          await load();
          const prompt = C.calPrompt({ client: c.name, today, existing: ex.items.map(x => ({ date: x.date, title: x.title })), brief: c.brief, where: 'job', plans: true, web: false });
          const res = await claude({ prompt, cwd: dir, env, tools: ['Read', 'Glob'], disallowed: NO_WEB, turns: 25 });
          const { events, skipped } = C.parseCalJson(res.text, { today, origin: 'Claude' });
          skippedAll += skipped || 0; await take(events, 'plans');
          for (const f of read) state.files[f.id] = f.lastModifiedDateTime;
          done.push(`läste ${read.length} ${read.length === 1 ? 'planeringsfil' : 'planeringsfiler'}`);
        }
      } catch (e) { errors++; failed = String(e.message).slice(0, 200); log(`Kund ${idx}: Claude kunde inte läsa planeringsfilerna (${failed}).`); }
      finally { rmSync(dir, { recursive: true, force: true }); }
    }
    if (web) {
      const dir = mkdtempSync(path.join(tmpdir(), 'kalender-web-'));
      try {
        await load();
        const prompt = C.calPrompt({ client: c.name, today, existing: ex.items.filter(x => x.kind === 'extern').map(x => ({ date: x.date, title: x.title })), brief: c.brief, where: 'job', plans: false, web: true });
        const res = await claude({ prompt, cwd: dir, env, tools: ['WebSearch', 'WebFetch'], disallowed: NO_FILES, turns: 50 });
        const { events, skipped } = C.parseCalJson(res.text, { today, origin: 'Claude' });
        skippedAll += skipped || 0; await take(events, 'web');
        done.push('letade på webben');
      } catch (e) { errors++; failed = String(e.message).slice(0, 200); log(`Kund ${idx}: Claudes webbsökning misslyckades (${failed}).`); }
      finally { rmSync(dir, { recursive: true, force: true }); }
    }
    Object.assign(cst, { last: new Date().toISOString(), added: n, files: read.length });
    if (failed) cst.error = failed; else delete cst.error;
    if (done.length) log(`Kund ${idx}: Claude ${done.join(' och ')} och lade till ${n} ${n === 1 ? 'händelse' : 'händelser'}${dup ? ` (${dup} fanns redan)` : ''}${skippedAll ? `, ${skippedAll} saknade giltigt datum` : ''}.`);
  }
  if (useClaude) state.claudeAt = t.toISOString();
  state.updated = new Date().toISOString();
  await sp.writeJson('kalender-state.json', state);
  log(`${added} ${added === 1 ? 'ny händelse' : 'nya händelser'}, ${updated} ${updated === 1 ? 'ändrad' : 'ändrade'}, ${errors} fel.${useClaude ? '' : ' (Claude körs på måndagar.)'}`);
  return { added, updated, errors, claude: useClaude };
}

if (isMain(import.meta.url)) {
  run().then(r => { if (r?.errors) process.exitCode = 1; }).catch(e => { console.error('Fel: ' + e.message); process.exitCode = 1; });
}
