import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { buildSite, DEFAULT_SITE_URL } from '../scripts/build-site.mjs';

test('public output supports both Pages and a custom domain with relative local links', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'capshock-site-'));
  const output = pathToFileURL(temp + '/');
  try {
    for (const base of [DEFAULT_SITE_URL, 'https://example.org/']) {
      await buildSite(output, base);
      const html = await readFile(new URL('index.html', output), 'utf8');
      assert.match(html, new RegExp(`property="og:url"\\s+content="${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
      assert.ok(html.includes(`rel="canonical" href="${base}"`));
      async function inspect(dir) {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          const file = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
          if (entry.isDirectory()) { await inspect(file); continue; }
          if (!/\.(html|js|css|json|xml|txt)$/.test(entry.name)) continue;
          const source = await readFile(file, 'utf8');
          assert.ok(!source.includes('%%SITE_URL%%'), `${file}: unresolved placeholder`);
          // The default deployment necessarily contains its own host in metadata.
          // A custom-domain build must contain no reference to that host anywhere.
          if (base !== DEFAULT_SITE_URL) assert.ok(!source.includes('alfred-pennyworth-ai.github.io'), `${file}: hard-coded host`);
          assert.doesNotMatch(source, /(?:href|src)\s*=\s*["']\//i, `${file}: root-absolute local URL`);
          assert.doesNotMatch(source, /["']\/capshock-uk\//, `${file}: hard-coded base path`);
          if (entry.name.endsWith('.html')) {
            assert.match(source.split('</head>')[0], /<script src="assets\/analytics\.js"><\/script>/);
            for (const [, link] of source.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/g)) {
              if (/^(?:[a-z]+:|#)/i.test(link)) continue;
              await readFile(new URL(link.split(/[?#]/)[0], file));
            }
          }
        }
      }
      await inspect(output);
      const notFound = await readFile(new URL('404.html', output), 'utf8');
      assert.match(notFound, /<head>\s*<base href="[^"]+" \/>/);
      assert.ok(notFound.includes(`<base href="${base}" />`));
      assert.ok(notFound.indexOf('<base ') < notFound.indexOf('<script src="assets/analytics.js">'));
      assert.match(notFound, /href="index\.html"/);
    }
  } finally { await rm(output, { recursive: true, force: true }); }
});

test('analytics queues init and site registration when the remote SDK never loads', async () => {
  const source = await readFile(new URL('../assets/analytics.js', import.meta.url), 'utf8');
  let script;
  const context = { document: {
    createElement: () => ({}),
    getElementsByTagName: () => [{ parentNode: { insertBefore: value => { script = value; } } }],
  } };
  context.window = context;
  vm.runInNewContext(source, context);
  assert.equal(script.src, 'https://us-assets.i.posthog.com/static/array.js');
  assert.equal(context.posthog._i[0][0], 'phc_nFZ7wdSMpuCxSM3vrYztjJf2vwTqsCyQc85WBkckHkwy');
  assert.equal(context.posthog._i[0][1].api_host, 'https://us.i.posthog.com');
  assert.equal(context.posthog._i[0][1].capture_pageview, true);
  assert.equal(context.posthog._i[0][1].autocapture, true);
  assert.equal(context.posthog._i[0][1].person_profiles, 'identified_only');
  assert.equal(context.posthog[0][0], 'register');
  assert.equal(context.posthog[0][1].site, 'capshock-uk');
  assert.doesNotThrow(() => vm.runInNewContext(source, { window: {}, document: { createElement() { throw Error('blocked'); } } }));
});

test('build normalises SITE_URL and output directory trailing slashes', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'capshock-site-'));
  const output = pathToFileURL(join(temp, 'public'));
  try {
    await buildSite(output, 'https://example.org');
    const directory = new URL(output.href + '/');
    const html = await readFile(new URL('index.html', directory), 'utf8');
    assert.ok(html.includes('rel="canonical" href="https://example.org/"'));
    const notFound = await readFile(new URL('404.html', directory), 'utf8');
    assert.ok(notFound.includes('<base href="https://example.org/" />'));
    assert.deepEqual(await readdir(temp), ['public']);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('build rejects invalid SITE_URL values', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'capshock-site-'));
  try {
    for (const siteUrl of ['ftp://example.org/', 'file:///tmp/site/', 'https://example.org/?preview=1', 'https://example.org/#section']) {
      await assert.rejects(buildSite(pathToFileURL(temp + '/'), siteUrl), /SITE_URL must be an HTTP\(S\) URL without a query or fragment/);
    }
    assert.deepEqual(await readdir(temp), []);
  } finally { await rm(temp, { recursive: true, force: true }); }
});
