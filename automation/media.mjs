// Klientdesk – publicitet från Retriever.
// Körs av GitHub Actions (.github/workflows/media.yml) varje timme 06–22.
// För varje kund läses kundens Retriever-flöden (RSS, ett per sökprofil). Nya artiklar läggs i
// SharePoint-listan ”Publicitet – Kund”, och kundens Teams-kanal får en notis via kanalens webhook.
// Räckvidd fylls i från tabellen ”Räckvidd per medium” i Klientdesk (per medium och typ, t.ex. Aftonbladet print) om flödet inte har den.
// Första gången ett flöde läses importeras det som redan finns i det, utan notis.
// Loggen innehåller bara antal, aldrig kundnamn eller rubriker.

import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { C, readConfig, graphClient, mergeClients, isMain, hasJobLogin } from './lib.mjs';

const require = createRequire(import.meta.url);
const { XMLParser } = require('fast-xml-parser');
const hash = s => createHash('sha1').update(String(s)).digest('hex').slice(0, 16);

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const strip = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();
const parseDate = s => {
  s = String(s || '').trim(); if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s); return isNaN(d) ? '' : C.ymd(d);
};
const toNum = v => { const s = String(v ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.'); return s !== '' && isFinite(+s) ? +s : ''; };

/* RSS (Retrievers flöden använder ret:-fält), men Atom och vanlig RSS fungerar också. */
export function parseFeed(xml) {
  const j = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', trimValues: true, parseTagValue: false }).parse(xml);
  let items = j?.rss?.channel?.item ?? j?.['rdf:RDF']?.item ?? j?.feed?.entry ?? [];
  if (!Array.isArray(items)) items = [items];
  const txt = v => (v == null ? '' : Array.isArray(v) ? txt(v[0]) : typeof v === 'object' ? (v['#text'] ?? v['@href'] ?? (v.name != null ? txt(v.name) : '')) : String(v));
  return items.filter(Boolean).map(it => {
    const g = k => txt(it[k]);
    const all = k => (Array.isArray(it[k]) ? it[k] : it[k] == null ? [] : [it[k]]).map(v => strip(txt(v))).filter(Boolean);
    const ret = {};
    for (const k of Object.keys(it)) if (/^ret:/i.test(k)) ret[k.slice(4).toLowerCase()] = txt(it[k]);
    const link = g('link');
    const date = parseDate(ret.docdate || g('pubDate') || g('dc:date') || g('published') || g('updated'));
    const pick = (...ks) => { for (const k of ks) { const v = toNum(ret[k]); if (v !== '') return v; } return ''; };
    const title = strip(g('title')), outlet = strip(ret.source || g('source') || '');
    return {
      extId: g('guid') || link || hash(title + date + outlet),
      title, url: link, outlet, date, type: C.mediaType(ret.mediatype || ''),
      byline: C.cleanByline(ret.byline ? strip(ret.byline) : all('dc:creator').length ? all('dc:creator') : all('author')),
      teaser: strip(ret.dynteaser || g('description') || g('summary')).slice(0, 1000),
      // Finns inte i Retrievers dokumenterade flöde, men läses in om de läggs till:
      reach: pick('reach', 'audience', 'potentialaudience', 'potentialreach', 'circulation'),
      adValue: pick('advalue', 'adprice', 'annonsvarde', 'adequivalent'),
    };
  }).filter(a => a.title || a.url);
}

export async function run({ env = process.env, fetch = globalThis.fetch, now = () => new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log } = {}) {
  const CD = readConfig(env.CONFIG_FILE || undefined);
  if (!hasJobLogin(env) || !CD.siteUrl) { log('Microsoft 365 är inte uppsatt än (AZURE_CLIENT_ID, federerad inloggning eller siteUrl i config.js saknas) – hoppar över.'); return { skipped: 'not-configured' }; }
  const gc = graphClient({ env, fetch, sleep, CD }), { g, gAll } = gc;
  const sp = await gc.open();
  const cfg = (await sp.readJson('config.json')) || {};
  const folders = await gAll(`/drives/${sp.drive.id}/items/${sp.root.id}/children?$top=200&$select=id,name,folder,webUrl`);
  const clients = mergeClients(folders, cfg.clients).filter(c => !c.hidden && c.feeds.length);
  if (!clients.length) { log('Inga Retriever-flöden är inlagda än – hoppar över.'); return { skipped: 'no-feeds' }; }

  const state = (await sp.readJson('media-state.json').catch(() => null)) || { version: 1, feeds: {} };
  state.feeds ||= {};

  let lists = null;
  async function ensureList(c) {
    lists ||= await gAll(`/sites/${sp.site.id}/lists?$select=id,displayName,webUrl`);
    let l = lists.find(x => x.displayName === C.mediaListName(c));
    if (!l) { l = await g(`/sites/${sp.site.id}/lists`, { method: 'POST', body: { displayName: C.mediaListName(c), list: { template: 'genericList' }, columns: C.MEDIA_COLUMNS } }); lists.push(l); }
    return l;
  }

  let added = 0, notified = 0, errors = 0, idx = 0;
  for (const c of clients) {
    idx++;
    const fresh = [];
    for (const f of c.feeds) {
      const st = state.feeds[hash(f.url)] ||= { seen: [], first: true };
      let arts;
      try {
        const r = await fetch(f.url, { headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
        if (!r.ok) throw new Error(`flödet svarade ${r.status}`);
        arts = parseFeed(await r.text());
      } catch (e) { errors++; st.error = e.message; log(`Kund ${idx}: ett flöde kunde inte läsas (${e.message}).`); continue; }
      delete st.error;
      const first = st.first, seen = new Set(st.seen);
      st.first = false; st.checked = new Date().toISOString();
      for (const a of arts) {
        if (seen.has(a.extId)) continue;
        a.campaign = f.campaign || '';
        a.origin = 'Retriever';
        if (a.reach === '' && a.outlet && C.reachLookup(cfg.reach, a.outlet, a.type)) a.reach = C.reachLookup(cfg.reach, a.outlet, a.type);
        fresh.push({ a, st, quiet: first });
      }
    }
    // Samma artikel kan komma i flera sökprofiler – spara den en gång.
    const uniq = [], ids = new Set();
    for (const x of fresh) { if (ids.has(x.a.extId)) { x.st.seen.push(x.a.extId); continue; } ids.add(x.a.extId); uniq.push(x); }
    if (!uniq.length) continue;

    const list = await ensureList(c), news = [];
    for (const { a, st, quiet } of uniq) {
      try {
        await g(`/sites/${sp.site.id}/lists/${list.id}/items`, { method: 'POST', body: { fields: C.mediaFields(a, true) } });
        st.seen.push(a.extId); added++;
        if (!quiet) news.push(a);
      } catch (e) { errors++; log(`Kund ${idx}: en artikel kunde inte sparas (${e.message}).`); }
    }
    const n = uniq.length, q = n - news.length;
    log(`Kund ${idx}: ${n} ${n === 1 ? 'ny artikel' : 'nya artiklar'}${q ? ` (${q} från första inläsningen, utan notis)` : ''}.`);

    if (news.length && c.webhook && c.mediaNotify && !C.okWebhook(c.webhook)) log(`Kund ${idx}: webhooken är inte en adress för Teams-arbetsflöden – ingen notis skickad.`);
    else if (news.length && c.webhook && c.mediaNotify) {
      news.sort((x, y) => (y.date || '').localeCompare(x.date || ''));
      const link = CD.appUrl ? CD.appUrl.replace(/#.*$/, '') + '#c-' + c.slug + '-media' : '';
      try {
        const r = await fetch(c.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(C.webhookPayload(C.mediaCard({ client: c, articles: news, link }))) });
        if (!r.ok) throw new Error(`webhooken svarade ${r.status}`);
        notified += news.length;
      } catch (e) { errors++; log(`Kund ${idx}: notisen kunde inte skickas (${e.message}).`); }
    }
  }
  for (const st of Object.values(state.feeds)) st.seen = st.seen.slice(-3000);
  state.updated = new Date().toISOString();
  await sp.writeJson('media-state.json', state);
  log(`${added} ${added === 1 ? 'artikel tillagd' : 'artiklar tillagda'}, ${notified} i notiser, ${errors} fel.`);
  return { added, notified, errors };
}

if (isMain(import.meta.url)) {
  run().then(r => { if (r?.errors) process.exitCode = 1; }).catch(e => { console.error('Fel: ' + e.message); process.exitCode = 1; });
}
