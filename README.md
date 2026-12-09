# Capshock UK

An independent, mobile-friendly Great Britain energy price cap calculator for 1 January–31 March 2027. Plain HTML, CSS and JavaScript, no dependencies or framework. Not financial advice; check your supplier’s actual rates.

## Run locally

Use Node 22+ for scripts and tests; the explicit test globs work on Node 22. Build first with `node scripts/build-site.mjs`, then serve the built site with `python3 -m http.server 8000 --directory _site` and open `http://localhost:8000`. Browser modules and JSON loading require HTTP. All local asset URLs are relative, including when hosted at `/capshock-uk/`.

```
node scripts/build-site.mjs
python3 -m http.server 8000 --directory _site
```

Run the tests separately:

```
node --test tests/*.test.js tests/*.test.mjs
```

## Data and method

`data/ofgem-levels.json` holds the published ex-VAT annual regional benchmarks, period dates, VAT assumptions and Ofgem’s own headline figures. Source PDFs are linked in its metadata and all six Ofgem sources are linked in the page’s Sources & attribution section. Verified 8 December 2026; the benchmarks were extracted directly from the published PDFs without rounding their values.

`assets/calc.js` is the shared browser/Node calculation module. Standing charge p/day = nil-use annual pounds / 365 × 100 × (1 + VAT). Unit rate p/kWh = (typical annual pounds − nil-use annual pounds) / typical kWh × 100 × (1 + VAT). Gas VAT is 5%, electricity VAT 0% in both periods. Typical consumption: electricity 2,500, gas 9,500, multi-register 3,400 kWh. Costs retain full precision until display. Multi-register rates are aggregate averages, not day/night quotes.

Annual cost = standing charge × 365 / 100 + kWh × unit rate / 100. Monthly equivalents divide by 12. January–March uses 90/365 of annual use and 90 days of standing charges, ignoring winter seasonality. Low/high presets are illustrative 50%/150% of typical use. The cap limits rates, not total bills. No assumptions are made about future removal of gas standing charges.

## Octopus refresh

`data/octopus-config.json` selects Agile and Tracker product codes and maps all 14 Ofgem regions to GSP letters. Change `agile` or `tracker` to a verified public product code to tune it; the script constructs matching single-rate tariff codes. Tracker April 2026 (`SILVER-26-04-01`) must be fetched directly, as it is absent from the products list.

The keyless [Octopus public API](https://developer.octopus.energy/rest/guides/endpoints) supplies today/tomorrow Agile slots, up to eight days of Tracker electricity/gas rates and product-detail standing charges. Supplier `value_inc_vat` values are used as supplied. A normal run uses 44 requests, with a short delay, retries/backoff, timeouts and a hard 60-request budget. Any failure retains the entire previous snapshot and exits successfully with a warning. There are no fabricated fallback rates. The page shows unavailable when a snapshot or today’s rates are missing; it never labels an old daily rate as today’s.

## Deployments

The source repository deploys the preview at https://alfred-pennyworth-ai.github.io/capshock-uk/ with a Feedback button, noindex metadata and canonical links to production. Production lives at https://alfred-pennyworth-ai.github.io/capshock-uk-prod/ and is indexable, self-canonical and contains no feedback widget assets. Both builds keep robots.txt unchanged; the 404 page is always noindex with no canonical.

`.github/workflows/deploy.yml` keeps main pushes, manual dispatch and the 05:35/17:35 UTC daily refresh schedule. Scheduled/manual runs refresh and test the Octopus snapshot, restore and retest committed data on failure, and persist valid updates with `[skip ci]`. Each run builds and tests the same checkout for both deployments. The preview uses Pages; the `prod-site` artifact is retained for three days and published after preview deployment on main into `site/` in `alfred-pennyworth-ai/capshock-uk-prod`, preserving its README. The source `deploy/prod-pages.yml` is copied into that repository as its Pages workflow.

Configure the source repository secret `PROD_DEPLOY_KEY` as a write-enabled SSH deploy key for the production repository. Enable GitHub Actions Pages in both repositories. Repository variable `SITE_URL` controls the preview URL; `PROD_SITE_URL` controls production. No credentials are included in site output.

The build script accepts an optional output directory and these environment variables: `DEPLOY_ENV=preview|prod` (default preview), `FEEDBACK=1|0` (default on for preview, off for prod), `SITE_URL` (default preview Pages URL), and `PROD_URL` (default production Pages URL). URLs must be HTTP(S), without credentials, query or fragment; trailing slashes are normalized. `GITHUB_SHA`, when set, supplies the short build commit metadata. For example:

```sh
DEPLOY_ENV=preview FEEDBACK=1 SITE_URL=https://alfred-pennyworth-ai.github.io/capshock-uk/ node scripts/build-site.mjs _site
DEPLOY_ENV=prod FEEDBACK=0 SITE_URL=https://alfred-pennyworth-ai.github.io/capshock-uk-prod/ node scripts/build-site.mjs _prod
```

For a production custom domain, set `PROD_SITE_URL` to the full HTTPS URL and configure DNS and Pages in the production repository. The build generates CNAME only for production with a non-GitHub Pages host; preview never copies a source CNAME. Local assets and data retain relative URLs. Serve a local build with `python3 -m http.server 8000 --directory _site`.

## Analytics

We use PostHog for anonymous usage analytics. Every HTML page loads the shared `assets/analytics.js` official web loader, which fetches `array.js` from the PostHog assets host. It enables autocapture and pageviews, uses identified-only person profiles, and registers `site: capshock-uk` and the deployment `env`. The client project key is public. Analytics is optional: the calculator continues to work when PostHog is blocked.

The compact Octopus snapshot stores each Agile slot and Tracker day as
`[valid_from, value_inc_vat]` (ISO timestamp, p/kWh). Agile contains only today
and tomorrow in Europe/London; Tracker contains the last seven UK calendar
days including today, plus tomorrow when published. Standing charges are p/day. Agile validity is one
half-hour; Tracker validity is its UK calendar day. `assets/live.js` validates
and expands rows for display. Browser comparisons use the timestamped snapshot;
a failed or malformed snapshot cannot replace the Ofgem calculator results.
