import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { rates, calculate } from "../assets/calc.js";
const d = JSON.parse(
  await readFile(new URL("../data/ofgem-levels.json", import.meta.url)),
);
const regions = Object.keys(d["2027q1"].gas.direct_debit);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const rounded = (n) => Number(n.toFixed(2));
test("14-region DD mean rates reproduce Ofgem averages including VAT", () => {
  for (const [period, expected] of Object.entries({
    "2027q1": [32.69, 54.77, 10.96, 29.65],
    "2026q4": [26.32, 54.83, 7.97, 29.68],
  })) {
    const actual = ["electricity", "gas"].flatMap((f) =>
      ["unit", "standing"].map((k) =>
        rounded(
          mean(regions.map((r) => rates(d, period, r, "direct_debit", f)[k])),
        ),
      ),
    );
    assert.deepEqual(actual, expected);
  }
});
test("typical regional mean bills round to Ofgem payment-method figures", () => {
  for (const [period, expected] of Object.entries({
    "2027q1": [2166, 2328, 2108],
    "2026q4": [1723, 1861, 1678],
  })) {
    ["direct_debit", "standard_credit", "prepayment"].forEach((payment, i) =>
      assert.equal(
        Math.round(
          mean(
            regions.map(
              (region) =>
                calculate(d, {
                  region,
                  payment,
                  fuel: "dual",
                  meter: "single",
                  electricity: 2500,
                  gas: 9500,
                })[period].annual,
            ),
          ),
        ),
        expected[i],
      ),
    );
  }
});
test("London DD January electricity rate", () => {
  const r = rates(d, "2027q1", "London", "direct_debit", "electricity");
  assert.equal(rounded(r.unit), 33.08);
  assert.equal(rounded(r.standing), 42.88);
});
test("sample London dual fuel bill and quarter", () => {
  const r = calculate(d, {
    region: "London",
    payment: "direct_debit",
    fuel: "dual",
    meter: "single",
    electricity: 2500,
    gas: 9500,
  });
  assert.equal(rounded(r["2027q1"].annual), 2151.7);
  assert.equal(rounded(r["2026q4"].annual), 1705.65);
  assert.equal(rounded(r.change), 446.05);
  assert.equal(rounded(r["2027q1"].quarter), 530.56);
});
test("multi-register, zero use, gas only and invalid input", () => {
  const r = calculate(d, {
    region: "London",
    payment: "direct_debit",
    fuel: "electricity",
    meter: "multi",
    electricity: 3400,
    gas: 0,
  });
  assert.equal(rounded(r["2027q1"].annual), 1230.66);
  const g = calculate(d, {
    region: "London",
    payment: "prepayment",
    fuel: "gas",
    meter: "single",
    electricity: 0,
    gas: 0,
  });
  assert.equal(rounded(g["2027q1"].annual), 110.18);
  assert.throws(() =>
    calculate(d, {
      region: "London",
      payment: "prepayment",
      fuel: "gas",
      gas: -1,
    }),
  );
});
test("every local HTML asset reference is relative", async () => {
  for (const file of (await readdir(new URL("../", import.meta.url))).filter(
    (f) => f.endsWith(".html"),
  )) {
    const html = await readFile(new URL("../" + file, import.meta.url), "utf8");
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^(https?:|#)/.test(url)) continue;
      assert.ok(
        !url.startsWith("/") && !url.startsWith(".."),
        `${file}: ${url}`,
      );
    }
  }
});
test("snapshot contains genuine complete regional rate structures", async () => {
  const s = JSON.parse(
    await readFile(new URL("../data/octopus.json", import.meta.url)),
  );
  assert.equal(Object.keys(s.regions).length, 14);
  assert.ok(Date.parse(s.generated_at));
  for (const r of Object.values(s.regions)) {
    assert.ok(r.agile.slots.length >= 48);
    assert.ok(Number.isFinite(r.agile.standing));
    for (const f of ["gas", "electricity"])
      assert.ok(r.tracker[f].rates.length > 0);
  }
});

test("invalid fuel and empty or non-numeric consumption are rejected", () => {
  const input = {
    region: "London",
    payment: "direct_debit",
    fuel: "dual",
    meter: "single",
    electricity: 2500,
    gas: 9500,
  };
  assert.throws(() => calculate(d, { ...input, fuel: "invalid" }));
  assert.throws(() => calculate(d, { ...input, meter: "invalid" }));
  assert.throws(() => rates(d, "2027q1", "London", "direct_debit", "gas", "invalid"));
  for (const value of ["", "   ", null, undefined, -1, "abc", Infinity]) {
    assert.throws(() => calculate(d, { ...input, electricity: value }));
  }
});

test("missing or malformed Octopus fields fail independently of the calculator", async () => {
  const { liveModel } = await import("../assets/live.js");
  for (const snapshot of [
    null,
    {},
    { regions: {} },
    {
      generated_at: new Date().toISOString(),
      regions: { C: { agile: { standing: null } } },
    },
  ]) {
    assert.equal(liveModel(snapshot, "C"), null);
    assert.ok(
      calculate(d, {
        region: "London",
        payment: "direct_debit",
        fuel: "gas",
        gas: 9500,
      })["2027q1"].annual > 0,
    );
  }
  const snapshot = JSON.parse(
    await readFile(new URL("../data/octopus.json", import.meta.url)),
  );
  assert.ok(liveModel(snapshot, "C", Date.parse(snapshot.generated_at)));
  for (const fuel of ["electricity", "gas"]) {
    const broken = structuredClone(snapshot);
    broken.regions.C.tracker[fuel].standing = null;
    assert.equal(liveModel(broken, "C").region.tracker[fuel], null);
  }
});

test("snapshot stays compact and retains only the requested UK dates", async () => {
  const raw = await readFile(
    new URL("../data/octopus.json", import.meta.url),
    "utf8",
  );
  assert.ok(Buffer.byteLength(raw) < 60000);
  assert.equal(raw.trim().split("\n").length, 1);
  const snapshot = JSON.parse(raw);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });
  const shift = (offset) =>
    new Date(Date.parse(`${snapshot.today}T12:00:00Z`) + offset * 86400000)
      .toISOString()
      .slice(0, 10);
  for (const region of Object.values(snapshot.regions)) {
    for (const [timestamp, value] of region.agile.slots) {
      assert.ok(
        [snapshot.today, shift(1)].includes(date.format(new Date(timestamp))),
      );
      assert.ok(Number.isFinite(value));
    }
    for (const fuel of ["electricity", "gas"]) {
      const rows = region.tracker[fuel].rates;
      assert.ok(rows.length >= 1 && rows.length <= 8);
      for (const [timestamp] of rows) {
        const day = date.format(new Date(timestamp));
        assert.ok(day >= shift(-6) && day <= shift(1));
      }
    }
  }
});

test("live tariffs degrade independently, validate timestamp types and sort slots", async () => {
  const { liveModel } = await import("../assets/live.js");
  const snapshot = JSON.parse(await readFile(new URL("../data/octopus.json", import.meta.url)));
  const now = Date.parse(snapshot.generated_at);
  const broken = structuredClone(snapshot);
  broken.regions.C.agile.slots.reverse();
  broken.regions.C.tracker.gas.rates[0][0] = 123;
  const model = liveModel(broken, "C", now);
  assert.equal(model.region.tracker.gas, null);
  assert.ok(model.region.tracker.electricity);
  assert.ok(model.slots.every((row, i, rows) => !i || row.valid_from >= rows[i - 1].valid_from));
  delete broken.regions.C.agile;
  assert.ok(liveModel(broken, "C", now).region.tracker.electricity);
  broken.generated_at = 123;
  assert.equal(liveModel(broken, "C", now), null);
});
