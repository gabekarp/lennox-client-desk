// Klientdesk – lägger in en säkerhetspolicy (Content Security Policy) i sidorna när de publiceras.
// Sidan får bara köra sina egna skript och bara prata med Microsoft (inloggning, Graph, SharePoint).
// Skripten som ligger direkt i sidan godkänns med sitt fingeravtryck (sha256), så att inget annat
// inklistrat skript kan köras. Policyn läggs inte in i källfilerna, eftersom förhandsvisningen i
// Claude och de lokala testerna körs i andra miljöer.
//
//   node automation/csp.mjs _site/index.html _site/fortnox.html
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const POLICY = {
  'default-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'font-src': ['https://fonts.gstatic.com'],
  'img-src': ["'self'", 'data:', 'blob:'],
  'connect-src': ["'self'", 'https://graph.microsoft.com', 'https://login.microsoftonline.com', 'https://*.sharepoint.com'],
  'frame-src': ["'self'", 'https://login.microsoftonline.com'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"]
};

export function addCsp(html) {
  if (/http-equiv=["']Content-Security-Policy/i.test(html)) throw new Error('Sidan har redan en säkerhetspolicy');
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(m => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  const p = { ...POLICY, 'script-src': ["'self'", ...hashes] };
  const content = Object.entries(p).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
  if (!/<meta charset="utf-8">/i.test(html)) throw new Error('Hittar inte <meta charset="utf-8"> att lägga policyn efter');
  return html.replace(/<meta charset="utf-8">/i, m => `${m}\n<meta http-equiv="Content-Security-Policy" content="${content}">`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const files = process.argv.slice(2);
  if (!files.length) { console.error('Ange sidorna, t.ex. _site/index.html'); process.exit(1); }
  for (const f of files) {
    const out = addCsp(readFileSync(f, 'utf8'));
    writeFileSync(f, out);
    console.log(`${f}: säkerhetspolicy inlagd (${(out.match(/'sha256-/g) || []).length} skript i sidan godkända).`);
  }
}
