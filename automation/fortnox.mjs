// Klientdesk – Fortnox-tid.
// Körs av GitHub Actions (.github/workflows/fortnox.yml) varje timme på vardagar, och före måndagsjobbet.
// Hämtar tidrapporterna för förra och den här månaden från Fortnox, summerar timmar per kund och person
// och sparar resultatet i _klientdesk/tid.json i SharePoint, där Klientdesk och måndagsjobbet läser det.
// Äldre månader ligger kvar i filen (13 månader) så att månadsrapporterna har tiden. Första körningen
// hämtar de senaste 12 månaderna.
//
// Första gången: en systemadministratör i Fortnox godkänner integrationen (knappen ”Anslut Fortnox” i
// Klientdesk). Fortnox skickar då en engångskod till fortnox.html, och jobbet körs en gång med den koden
// för att spara företagets tenant-ID. Därefter loggar jobbet in med Client Credentials, utan refresh-token.
// Loggen innehåller bara antal, aldrig kundnamn eller personer.

import { C, readConfig, graphClient, isMain } from './lib.mjs';

const FX = 'https://api.fortnox.se';
const FAUTH = 'https://apps.fortnox.se/oauth-v1';
export const redirectUri = CD => (CD.appUrl || '').replace(/#.*$/, '').replace(/\/?$/, '/') + 'fortnox.html';

const jwtClaim = (t, k) => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString())[k]; } catch { return undefined; } };
const r2 = n => Math.round(n * 100) / 100;
const KEEP = 13; // månader som sparas i tid.json, inklusive den här

export async function run({ env = process.env, fetch = globalThis.fetch, now = () => new Date(), sleep = ms => new Promise(r => setTimeout(r, ms)), log = console.log } = {}) {
  const CD = readConfig(env.CONFIG_FILE || undefined);
  if (!env.FORTNOX_CLIENT_ID || !env.FORTNOX_CLIENT_SECRET) { log('Fortnox är inte uppsatt än (FORTNOX_CLIENT_ID och FORTNOX_CLIENT_SECRET saknas) – hoppar över.'); return { skipped: 'not-configured' }; }
  const sp = await graphClient({ env, fetch, sleep, CD }).open();
  const basic = 'Basic ' + Buffer.from(`${env.FORTNOX_CLIENT_ID}:${env.FORTNOX_CLIENT_SECRET}`).toString('base64');
  const form = { Authorization: basic, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  const fx = (await sp.readJson('fortnox.json').catch(() => null)) || {};

  /* ---- engångsaktivering: byt koden mot företagets tenant-ID ---- */
  if (env.FORTNOX_CODE && env.FORTNOX_CODE.trim()) {
    const r = await fetch(`${FAUTH}/token`, { method: 'POST', headers: form, body: new URLSearchParams({ grant_type: 'authorization_code', code: env.FORTNOX_CODE.trim(), redirect_uri: redirectUri(CD) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Fortnox godtog inte koden (${j.error_description || j.error || r.status}). Koden gäller i 10 minuter och bara en gång – anslut igen från Klientdesk.`);
    let tenant = jwtClaim(j.access_token, 'tenantId');
    if (!tenant) {
      const ci = await (await fetch(`${FX}/3/companyinformation`, { headers: { Authorization: 'Bearer ' + j.access_token, Accept: 'application/json' } })).json().catch(() => ({}));
      tenant = ci?.CompanyInformation?.DatabaseNumber;
    }
    if (!tenant) throw new Error('Fortnox skickade inget tenant-ID. Kontrollera att integrationen har behörigheten companyinformation.');
    Object.assign(fx, { tenantId: String(tenant), activated: new Date().toISOString() });
    await sp.writeJson('fortnox.json', fx);
    log('Fortnox är anslutet.');
  }
  const tenant = env.FORTNOX_TENANT_ID || fx.tenantId;
  if (!tenant) { log('Fortnox är inte anslutet än – klicka på ”Anslut Fortnox” i Klientdesk › Inställningar.'); return { skipped: 'not-activated' }; }

  /* ---- inloggning med Client Credentials ---- */
  const tr = await fetch(`${FAUTH}/token`, { method: 'POST', headers: { ...form, TenantId: String(tenant) }, body: 'grant_type=client_credentials' });
  const tj = await tr.json().catch(() => ({}));
  if (!tr.ok) throw new Error(`Inloggningen mot Fortnox misslyckades (${tj.error_description || tj.error || tr.status}).`);
  const auth = { Authorization: 'Bearer ' + tj.access_token, Accept: 'application/json' };

  async function get(url) {
    for (let a = 0; ; a++) {
      const r = await fetch(url, { headers: auth });
      if (r.status === 429 && a < 5) { await sleep(5000); continue; }
      if (!r.ok) { let m = r.statusText; try { const j = await r.json(); m = j.message || j.ErrorInformation?.message || j.error || m; } catch {} throw new Error(`Fortnox svarade ${r.status}: ${m}`); }
      return r.json();
    }
  }
  /* Svaret är en lista; om Fortnox skulle börja dela upp det i sidor hanteras det också. */
  async function registrations(from, to) {
    const base = `${FX}/api/time/registrations-v2?fromDate=${from}&toDate=${to}`;
    const first = await get(base);
    if (Array.isArray(first)) return first;
    const pick = j => j.registrations || j.Registrations || j.items || j.data || [];
    const out = [...pick(first)];
    const pages = +(first.MetaInformation?.['@TotalPages'] || first.metaInformation?.totalPages || 1);
    for (let p = 2; p <= pages; p++) out.push(...pick(await get(`${base}&page=${p}`)));
    return out;
  }

  /* ---- förra och den här månaden hämtas alltid; äldre månader finns kvar från tidigare körningar ---- */
  const t = now(), keyOf = off => C.monthKey(new Date(t.getFullYear(), t.getMonth() + off, 1));
  const old = (await sp.readJson('tid.json').catch(() => null)) || {};
  const months = {}, customers = {};
  for (const c of old.customers || []) if (c && c.number != null) customers[String(c.number)] = c.name || '';
  for (const [k, v] of Object.entries(old.months || {})) if (k >= keyOf(1 - KEEP) && k < keyOf(-1) && v && v.customers) months[k] = v;
  const offs = [-1, 0];
  for (let off = -2; off > -KEEP; off--) if (!months[keyOf(off)]) offs.unshift(off);
  let count = 0, skipped = 0;
  for (const off of offs) {
    const a = new Date(t.getFullYear(), t.getMonth() + off, 1), b = new Date(t.getFullYear(), t.getMonth() + off + 1, 0);
    const regs = await registrations(C.ymd(a), C.ymd(b));
    const m = months[C.monthKey(a)] = { customers: {}, other: { hours: 0 } };
    for (const r of regs) {
      if ((r.registrationCode?.type || 'WORK') !== 'WORK') { skipped++; continue; }
      count++;
      const h = +r.workedHours || 0, ch = +r.chargeHours || 0;
      const user = r.userName || r.userId || 'Okänd';
      const num = r.customer?.number != null ? String(r.customer.number) : '';
      if (!num) { m.other.hours += h; continue; }
      customers[num] = r.customer.name || customers[num] || '';
      const c = m.customers[num] ||= { name: r.customer.name || '', hours: 0, charge: 0, users: {} };
      const u = c.users[user] ||= { hours: 0, charge: 0 };
      c.hours += h; c.charge += ch; u.hours += h; u.charge += ch;
    }
    for (const c of Object.values(m.customers)) { c.hours = r2(c.hours); c.charge = r2(c.charge); for (const u of Object.values(c.users)) { u.hours = r2(u.hours); u.charge = r2(u.charge); } }
    m.other.hours = r2(m.other.hours);
  }
  const tid = {
    version: 1, source: 'fortnox', updated: new Date().toISOString(),
    months: Object.fromEntries(Object.entries(months).sort(([a], [b]) => a.localeCompare(b))),
    customers: Object.entries(customers).map(([number, name]) => ({ number, name })).sort((a, b) => a.name.localeCompare(b.name, 'sv')),
  };
  await sp.writeJson('tid.json', tid);
  log(`${count} tidrapporter (${skipped} frånvaro/övrigt hoppades över) på ${tid.customers.length} kunder sparade. ${offs.length} ${offs.length === 1 ? 'månad hämtades' : 'månader hämtades'}, ${Object.keys(tid.months).length} finns sparade.`);
  return { count, customers: tid.customers.length };
}

if (isMain(import.meta.url)) {
  run().catch(e => { console.error('Fel: ' + e.message); process.exitCode = 1; });
}
