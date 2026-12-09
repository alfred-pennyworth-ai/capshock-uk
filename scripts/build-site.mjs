import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const DEFAULT_SITE_URL = 'https://alfred-pennyworth-ai.github.io/capshock-uk/';
export async function buildSite(output = new URL('../_site/', import.meta.url), siteUrl = process.env.SITE_URL || DEFAULT_SITE_URL) {
  const url = new URL(siteUrl);
  if (!['https:', 'http:'].includes(url.protocol) || url.search || url.hash) {
    throw new Error('SITE_URL must be an HTTP(S) URL without a query or fragment');
  }
  const base = url.href.replace(/\/*$/, '/');
  output = new URL(output);
  if (!output.pathname.endsWith('/')) output.pathname += '/';
  const root = new URL('../', import.meta.url);
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const name of await readdir(root)) {
    if (name.endsWith('.html') || ['robots.txt', '.nojekyll', 'CNAME', 'assets', 'data'].includes(name)) {
      await cp(new URL(name, root), new URL(name, output), { recursive: true });
    }
  }
  async function substitute(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) await substitute(path);
      else if (/\.(html|js|css|json|xml|txt)$/.test(entry.name)) {
        const source = await readFile(path, 'utf8');
        if (source.includes('%%SITE_URL%%')) await writeFile(path, source.replaceAll('%%SITE_URL%%', base));
      }
    }
  }
  await substitute(output);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildSite();
