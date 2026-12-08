import { readFile, writeFile, rename } from "node:fs/promises";
const config = JSON.parse(
  await readFile(new URL("../data/octopus-config.json", import.meta.url)),
);
const root = new URL("../data/octopus.json", import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requests = 0;
async function request(path, list = false) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (++requests > 60) throw new Error("60-request budget exhausted");
    await sleep(150);
    try {
      const res = await fetch(
        `https://api.octopus.energy/v1/products/${path}`,
        {
          headers: {
            "User-Agent":
              "capshock-uk static public-rate refresh (GitHub Pages)",
          },
          signal: AbortSignal.timeout(20000),
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (!list) return body;
      if (!Array.isArray(body.results) || !body.results.length || body.next)
        throw new Error("Empty or incomplete rates");
      if (
        body.results.some(
          (r) => !Number.isFinite(r.value_inc_vat) || !r.valid_from,
        )
      )
        throw new Error("Invalid rate");
      return body.results.sort((a, b) =>
        a.valid_from.localeCompare(b.valid_from),
      );
    } catch (e) {
      if (attempt === 2) throw e;
      await sleep(500 * 2 ** attempt);
    }
  }
}
const get = (path) => request(path, true);
try {
  const trackerDetail = await request(`${config.tracker}/`);
  const agileDetail = await request(`${config.agile}/`);
  const ukDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
  });
  const now = new Date();
  const today = ukDate.format(now);
  const shiftDay = (day, offset) =>
    new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86400000)
      .toISOString()
      .slice(0, 10);
  // Convert each calendar boundary separately so BST and clock changes work.
  const midnight = (day) => {
    const utc = Date.parse(`${day}T00:00:00Z`);
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/London",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(utc),
    );
    return new Date(utc - hour * 3600000);
  };
  const until = shiftDay(today, 2);
  const start = midnight(today);
  const end = midnight(until);
  const past = midnight(shiftDay(today, -6));
  const compact = (rows) => rows.map((s) => [s.valid_from, s.value_inc_vat]);
  const trackerRows = (rows) =>
    compact(
      rows
        .filter((s) => {
          const day = ukDate.format(new Date(s.valid_from));
          return day >= shiftDay(today, -6) && day <= today;
        })
        .slice(-7),
    );
  const query = (from, to) =>
    `?period_from=${from.toISOString()}&period_to=${to.toISOString()}&page_size=1500`;
  const out = {
    generated_at: now.toISOString(),
    today,
    timezone: "Europe/London",
    products: { agile: config.agile, tracker: config.tracker },
    regions: {},
  };
  for (const { letter } of Object.values(config.regions)) {
    const tariff = (product, fuel) =>
      `${product}/${fuel}-tariffs/${fuel === "gas" ? "G" : "E"}-1R-${product}-${letter}/`;
    const fetchedSlots = await get(
      tariff(config.agile, "electricity") +
        "standard-unit-rates/" +
        query(start, end),
    );
    const slots = fetchedSlots.filter((s) => {
      const day = ukDate.format(new Date(s.valid_from));
      return day >= today && day < until;
    });
    if (!slots.length) throw new Error("Missing current Agile slots");
    const electricity = await get(
      tariff(config.tracker, "electricity") +
        "standard-unit-rates/" +
        query(past, end),
    );
    const gas = await get(
      tariff(config.tracker, "gas") + "standard-unit-rates/" + query(past, end),
    );
    const standing = (detail, fuel) => {
      const key =
        fuel === "gas"
          ? "single_register_gas_tariffs"
          : "single_register_electricity_tariffs";
      const t = detail[key]?.[`_${letter}`]?.direct_debit_monthly;
      if (!Number.isFinite(t?.standing_charge_inc_vat))
        throw new Error("Missing standing charge");
      return t.standing_charge_inc_vat;
    };
    const days = {};
    for (const s of slots) {
      const day = ukDate.format(new Date(s.valid_from));
      (days[day] ??= []).push(s);
    }
    out.regions[letter] = {
      agile: {
        standing: standing(agileDetail, "electricity"),
        slots: compact(slots),
        days: Object.fromEntries(
          Object.entries(days).map(([day, rows]) => [
            day,
            {
              min: Math.min(...rows.map((r) => r.value_inc_vat)),
              max: Math.max(...rows.map((r) => r.value_inc_vat)),
              average:
                rows.reduce((n, r) => n + r.value_inc_vat, 0) / rows.length,
            },
          ]),
        ),
      },
      tracker: {
        electricity: {
          rates: trackerRows(electricity),
          standing: standing(trackerDetail, "electricity"),
        },
        gas: {
          rates: trackerRows(gas),
          standing: standing(trackerDetail, "gas"),
        },
      },
    };
  }
  await writeFile(
    new URL("../data/octopus.json.tmp", import.meta.url),
    JSON.stringify(out) + "\n",
  );
  await rename(new URL("../data/octopus.json.tmp", import.meta.url), root);
  console.log(
    `Fetched ${Object.keys(out.regions).length} regions in ${requests} requests. London:`,
    JSON.stringify({
      agile: out.regions.C.agile.days,
      agile_standing: out.regions.C.agile.standing,
      tracker: Object.fromEntries(
        Object.entries(out.regions.C.tracker).map(([f, t]) => [
          f,
          { latest: t.rates.at(-1), standing: t.standing },
        ]),
      ),
    }),
  );
} catch (e) {
  console.warn(
    `Octopus refresh warning: ${e.message}. Previous data retained.`,
  );
}
