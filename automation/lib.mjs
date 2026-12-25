// Klientdesk – delat för GitHub-jobben: inställningar och Microsoft Graph med appens egen behörighet.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
export const C = require(path.join(here, '..', 'core.js'));
export const isMain = url => !!process.argv[1] && fileURLToPath(url) === path.resolve(process.argv[1]);

const G = 'https://graph.microsoft.com/v1.0';
export const CFG_DIR = '_klientdesk';

export function readConfig(file = path.join(here, '..', 'config.js')) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(file, 'utf8'), ctx);
  return ctx.window.CLIENT_DESK || {};
}

/* Kundmapparna i samma ordning och med samma kortnamn (#c-…) som webbappen. */
export function mergeClients(folders, cfgClients) {
  const seen = {};
  return folders.filter(f => f.folder && !/^[_.]/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'sv')).map(f => {
    const c = (cfgClients || {})[f.name] || {}; let s = C.slug(f.name); if (seen[s]) s += '-' + (++seen[s]); else seen[s] = 1;
    return { id: f.id, name: f.name, webUrl: f.webUrl, slug: s, domains: c.domains || [], keywords: c.keywords || [], webhook: c.webhook || '', listId: c.listId || '', listUrl: c.listUrl || '', agendaFolder: c.agendaFolder || '', hidden: !!c.hidden, fortnox: c.fortnox || [], budget: +c.budget || 0, feeds: (c.feeds || []).filter(f => f && /^https?:\/\//i.test(f.url || '')), mediaNotify: c.mediaNotify !== false, brief: c.brief || '', research: c.research !== false, planFolder: c.planFolder || '', calFeeds: (c.calFeeds || []).filter(f => f && /^https?:\/\//i.test(f.url || '')) };
  });
}

/* Jobben loggar in utan lagrad hemlighet: GitHub intygar vilket repo och vilken gren som kör (federerad
   autentiseringsuppgift i Entra). Finns AZURE_CLIENT_SECRET kvar används den i stället, så att bytet kan
   göras i lugn och ro: IT lägger till den federerade uppgiften, sedan tar man bort hemligheten. */
export const federatedAvailable = env => !!(env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);
export const hasJobLogin = env => !!env.AZURE_CLIENT_ID && !!(env.AZURE_CLIENT_SECRET || federatedAvailable(env));
const jwtSub = t => { try { return JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString()).sub || ''; } catch { return ''; } };

export function graphClient({ env, fetch, sleep, CD, now = () => Date.now() }) {
  let tok = '', exp = 0;
  async function githubAssertion() {
    const u = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); u.searchParams.set('audience', 'api://AzureADTokenExchange');
    const r = await fetch(u.href, { headers: { Authorization: 'bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, Accept: 'application/json' } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.value) throw new Error(`GitHub gav ingen inloggningsintygan (${r.status})`);
    return j.value;
  }
  async function token() {
    if (!env.AZURE_CLIENT_ID) throw new Error('GitHub-secret AZURE_CLIENT_ID saknas');
    const p = { client_id: env.AZURE_CLIENT_ID, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' };
    let assertion = '';
    if (env.AZURE_CLIENT_SECRET) p.client_secret = env.AZURE_CLIENT_SECRET;
    else if (federatedAvailable(env)) { assertion = await githubAssertion(); Object.assign(p, { client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: assertion }); }
    else throw new Error('Varken federerad inloggning (permissions: id-token: write) eller AZURE_CLIENT_SECRET finns');
    const r = await fetch(`https://login.microsoftonline.com/${env.AZURE_TENANT_ID || CD.tenantId}/oauth2/v2.0/token`, { method: 'POST', body: new URLSearchParams(p) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      let m = 'Inloggningen mot Microsoft misslyckades: ' + String(j.error_description || j.error || r.status).split('\n')[0];
      const sub = assertion && jwtSub(assertion);
      if (sub && /AADSTS7002(1|13)|federated/i.test(m)) m += ` Den federerade uppgiften i Entra måste ha exakt den här identifieraren (subject): ${sub}`;
      throw new Error(m);
    }
    exp = now() + Math.max(60, (+j.expires_in || 3600) - 300) * 1000;
    return j.access_token;
  }
  async function g(p, o = {}) {
    if (!tok || now() >= exp) tok = await token();
    const h = { Authorization: 'Bearer ' + tok, ...(o.headers || {}) };
    let body = o.body;
    if (body && !(body instanceof Uint8Array) && typeof body !== 'string') { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    for (let a = 0; ; a++) {
      const url = p.startsWith('http') ? p : G + p;
      const r = await fetch(url, { method: o.method || 'GET', headers: h, body });
      if (r.status === 401 && a === 0 && url.startsWith('https://graph.microsoft.com/')) { tok = await token(); h.Authorization = 'Bearer ' + tok; continue; }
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

  /* Kundwebbplatsen, biblioteket och kundmappen enligt config.js. */
  async function open() {
    if (!CD.siteUrl) throw new Error('config.js saknar siteUrl');
    const u = new URL(CD.siteUrl.trim()), sm = u.pathname.match(/^\/(sites|teams)\/[^/]+/i);
    const site = await g(`/sites/${u.hostname}${sm ? ':' + sm[0] : ''}?$select=id`);
    let drive;
    if (CD.library) { const all = (await g(`/sites/${site.id}/drives?$select=id,name`)).value; drive = all.find(x => C.fold(x.name) === C.fold(CD.library)); if (!drive) throw new Error('Dokumentbiblioteket i config.js hittades inte'); }
    else drive = await g(`/sites/${site.id}/drive?$select=id`);
    const root = CD.clientsFolder ? await g(`/drives/${drive.id}/root:/${enc(CD.clientsFolder)}?$select=id`, { ok404: true }) : await g(`/drives/${drive.id}/root?$select=id`);
    if (!root) throw new Error('Kundmappen i config.js hittades inte');
    async function ensureFolder(parentId, p) {
      let id = parentId;
      for (const seg of p.split('/').filter(Boolean)) {
        const ex = await g(`/drives/${drive.id}/items/${id}:/${encodeURIComponent(seg)}?$select=id`, { ok404: true });
        id = ex ? ex.id : (await g(`/drives/${drive.id}/items/${id}/children`, { method: 'POST', body: { name: seg, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' } })).id;
      }
      return id;
    }
    const readJson = async name => { const r = await g(`/drives/${drive.id}/items/${root.id}:/${CFG_DIR}/${name}:/content`, { ok404: true, json: false }); return r ? r.json() : null; };
    const writeJson = async (name, data) => {
      const fid = await ensureFolder(root.id, CFG_DIR);
      await g(`/drives/${drive.id}/items/${fid}:/${name}:/content`, { method: 'PUT', body: JSON.stringify(data, null, 2), headers: { 'Content-Type': 'application/json' } });
    };
    return { site, drive, root, ensureFolder, readJson, writeJson };
  }
  return { g, gAll, enc, open };
}
