# Capshock UK

An independent, mobile-friendly Great Britain energy price cap calculator for 1 January–31 March 2027. Plain HTML, CSS and JavaScript, no dependencies or framework. Not financial advice; check your supplier’s actual rates.

## Run locally

Use Node 22+ for scripts and tests; the explicit `tests/*.test.js` glob works on Node 22. Build first with `node scripts/build-site.mjs`, then serve the built site with `python3 -m http.server 8000 --directory _site` and open `http://localhost:8000`. Browser modules and JSON loading require HTTP. All local asset URLs are relative, including when hosted at `/capshock-uk/`.

```
node scripts/build-site.mjs
python3 -m http.server 8000 --directory _site
```

Run the tests separately:

```
node --test tests/*.test.js
```

## Data and method

`data/ofgem-levels.json` holds the published ex-VAT annual regional benchmarks, period dates, VAT assumptions and Ofgem’s own headline figures. Source PDFs are linked in its metadata and all six Ofgem sources are linked in the page’s Sources & attribution section. Verified 8 December 2026; the benchmarks were extracted directly from the published PDFs without rounding their values.

`assets/calc.js` is the shared browser/Node calculation module. Standing charge p/day = nil-use annual pounds / 365 × 100 × (1 + VAT). Unit rate p/kWh = (typical annual pounds − nil-use annual pounds) / typical kWh × 100 × (1 + VAT). Gas VAT is 5%, electricity VAT 0% in both periods. Typical consumption: electricity 2,500, gas 9,500, multi-register 3,400 kWh. Costs retain full precision until display. Multi-register rates are aggregate averages, not day/night quotes.

Annual cost = standing charge × 365 / 100 + kWh × unit rate / 100. Monthly equivalents divide by 12. January–March uses 90/365 of annual use and 90 days of standing charges, ignoring winter seasonality. Low/high presets are illustrative 50%/150% of typical use. The cap limits rates, not total bills. No assumptions are made about future removal of gas standing charges.

## Octopus refresh

`data/octopus-config.json` selects Agile and Tracker product codes and maps all 14 Ofgem regions to GSP letters. Change `agile` or `tracker` to a verified public product code to tune it; the script constructs matching single-rate tariff codes. Tracker April 2026 (`SILVER-26-04-01`) must be fetched directly, as it is absent from the products list.

The keyless [Octopus public API](https://developer.octopus.energy/rest/guides/endpoints) supplies today/tomorrow Agile slots, up to eight days of Tracker electricity/gas rates and product-detail standing charges. Supplier `value_inc_vat` values are used as supplied. A normal run uses 44 requests, with a short delay, retries/backoff, timeouts and a hard 60-request budget. Any failure retains the entire previous snapshot and exits successfully with a warning. There are no fabricated fallback rates. The page shows unavailable when a snapshot or today’s rates are missing; it never labels an old daily rate as today’s.

## GitHub Pages

`.github/workflows/deploy.yml` runs on main pushes, manual dispatch and 05:35/17:35 UTC daily. Scheduled/manual runs refresh and test the snapshot before committing it using the built-in GitHub token, then deploy the same checkout. If snapshot tests fail, the committed snapshot is restored and tested before deployment. The site artifact contains only HTML, assets, data, robots.txt and .nojekyll; scripts/tests/tooling are excluded. Enable GitHub Pages with GitHub Actions in repository settings. The build runs `node scripts/build-site.mjs` to assemble `_site/` and replace `%%SITE_URL%%` in public files. `SITE_URL` defaults to the current GitHub Pages address in the build script and workflow; local builds work with it unset. To preview the built site, serve `_site/` with `python3 -m http.server 8000 --directory _site`.

To move to a custom domain, set the repository Actions variable `SITE_URL` to the full HTTPS URL (for example `https://example.org/`), configure DNS and the Pages custom domain, and add a `CNAME` file containing the domain if needed. The build copies `CNAME` when present. Assets, data and navigation use relative URLs, so both a Pages subdirectory and a domain root work. For a local custom-domain build, run `SITE_URL=https://example.org/ node scripts/build-site.mjs`. No credentials are required.

## Analytics

We use PostHog for anonymous usage analytics. Every HTML page loads the shared `assets/analytics.js` official web loader, which fetches `array.js` from the PostHog assets host. It enables autocapture and pageviews, uses identified-only person profiles, and registers `site: capshock-uk`. The client project key is public. Analytics is optional: the calculator continues to work when PostHog is blocked.

The compact Octopus snapshot stores each Agile slot and Tracker day as
`[valid_from, value_inc_vat]` (ISO timestamp, p/kWh). Agile contains only today
and tomorrow in Europe/London; Tracker contains the last seven UK calendar
days including today, plus tomorrow when published. Standing charges are p/day. Agile validity is one
half-hour; Tracker validity is its UK calendar day. `assets/live.js` validates
and expands rows for display. Browser comparisons use the timestamped snapshot;
a failed or malformed snapshot cannot replace the Ofgem calculator results.
