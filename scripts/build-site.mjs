import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export const DEFAULT_SITE_URL = 'https://alfred-pennyworth-ai.github.io/capshock-uk/';
export const DEFAULT_PROD_URL = 'https://alfred-pennyworth-ai.github.io/capshock-uk-prod/';
function validatedURL(value, field) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || /["<>]/.test(value) || url.search || url.hash || url.username || url.password) {
    throw new Error(`${field} must be an HTTP(S) URL without a query or fragment or credentials`);
  }
  return url.href.replace(/\/*$/, '/');
}
export async function buildSite(output = new URL('../_site/', import.meta.url), siteUrl = process.env.SITE_URL || DEFAULT_SITE_URL) {
  const deployEnv = process.env.DEPLOY_ENV || 'preview';
  if (!['preview', 'prod'].includes(deployEnv)) throw new Error('Invalid DEPLOY_ENV');
  const feedback = process.env.FEEDBACK ?? (deployEnv === 'preview' ? '1' : '0');
  if (!['0', '1'].includes(feedback)) throw new Error('Invalid FEEDBACK');
  const base = validatedURL(siteUrl, 'SITE_URL');
  const prodURL = validatedURL(process.env.PROD_URL || DEFAULT_PROD_URL, 'PROD_URL');
  output = new URL(output);
  if (!output.pathname.endsWith('/')) output.pathname += '/';
  const root = new URL('../', import.meta.url);
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const name of await readdir(root)) {
    if (name.endsWith('.html') || ['robots.txt', '.nojekyll', 'assets', 'data'].includes(name)) {
      await cp(new URL(name, root), new URL(name, output), { recursive: true });
    }
  }
  async function substitute(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) await substitute(path);
      else if (/\.(html|js|css|json|xml|txt)$/.test(entry.name)) {
        const source = await readFile(path, 'utf8');
        let built = source.replaceAll('%%SITE_URL%%', () => base).replaceAll('%%DEPLOY_ENV%%', () => deployEnv);
        if (entry.name.endsWith('.html')) {
          const head = [];
          if (deployEnv === 'preview' || entry.name === '404.html') head.push('<meta name="robots" content="noindex" />');
          if (entry.name !== '404.html') head.push(`<link rel="canonical" href="${deployEnv === 'prod' ? base : prodURL}${entry.name === 'index.html' ? '' : entry.name}" />`);
          if (process.env.GITHUB_SHA) head.push(`<meta name="build-commit" content="${process.env.GITHUB_SHA.slice(0, 12).replace(/[^a-zA-Z0-9]/g, '')}" />`);
          if (feedback === '1') head.push('<link rel="stylesheet" href="assets/feedback.css" />', '<script src="assets/feedback.js" data-repo="alfred-pennyworth-ai/capshock-uk" defer></script>');
          if (!/<meta name="viewport"[^>]*>/.test(built)) throw new Error(`Missing viewport anchor in ${entry.name}`);
          built = built.replace(/(<meta name="viewport"[^>]*>)/, (_, anchor) => `${anchor}\n    ${head.join('\n    ')}`);
        }
        if (built !== source) await writeFile(path, built);
      }
    }
  }
  await substitute(output);
  if (feedback === '0') for (const name of ['feedback.js', 'feedback.css']) await rm(new URL(`assets/${name}`, output), { force: true });
  const host = new URL(base).hostname;
  if (deployEnv === 'prod' && !host.endsWith('.github.io')) await writeFile(new URL('CNAME', output), `${host}\n`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildSite(process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : undefined);
