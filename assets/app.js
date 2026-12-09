import { calculate, rates } from "./calc.js";
import { liveModel } from "./live.js";
const poundsFormat = new Intl.NumberFormat("en-GB", {
  style: "currency", currency: "GBP", maximumFractionDigits: 0,
});
const moneyFormat = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const pounds = (n) => poundsFormat.format(n);
const $ = (id) => document.getElementById(id),
  money = (n) => moneyFormat.format(n),
  dp = (n) => n.toFixed(2);
let snapshot, snapshotSettled = false;
try {
  const [data, config] = await Promise.all(
    ["data/ofgem-levels.json", "data/octopus-config.json"].map(async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw Error("Data load failed");
      return r.json();
    }),
  );
  for (const [region, info] of Object.entries(config.regions))
    $("region").add(new Option(`${region} (${info.dno})`, region));
  $("freshness").textContent = `Ofgem verified ${data.metadata.verified ?? "Unavailable"}`;
  $("cap-figure").textContent = pounds(data.metadata.headlines.direct_debit[1]);
  const e7 = data.metadata.headlines.economy7;
  $("e7-headline").textContent =
    `Ofgem typical Economy 7 (Direct Debit, electricity only): ${pounds(e7[0])} → ${pounds(e7[1])} (+${e7[2]}%).`;
  const keys = ["region", "payment", "fuel", "meter", "electricity", "gas"];
  const query = new URLSearchParams(location.search);
  $("region").value = "London";
  for (const key of keys) {
    const value = query.get(key);
    if (value !== null) {
      const element = $(key);
      if (element.tagName === "SELECT") {
        if ([...element.options].some((o) => o.value === value))
          element.value = value;
      } else if (
        value.trim() !== "" &&
        Number.isFinite(Number(value)) &&
        Number(value) >= 0
      ) {
        element.value = value;
        $("preset").value = "custom";
      }
    }
  }
  function render() {
    renderLive();
    $("electricity").disabled = $("fuel").value === "gas";
    $("gas").disabled = $("fuel").value === "electricity";
    $("meter").disabled = $("fuel").value === "gas";
    if (!$("inputs").checkValidity()) {
      $("results").textContent =
        "Enter non-negative annual kWh for the selected fuels.";
      return;
    }
    const input = Object.fromEntries(keys.map((k) => [k, $(k).value]));
    let result;
    try { result = calculate(data, input); }
    catch {
      $("results").textContent = "Enter valid tariff selections and non-negative annual kWh.";
      return;
    }
    history.replaceState(
      null,
      "",
      `${location.pathname}?${new URLSearchParams(input)}${location.hash}`,
    );
    $("headline").innerHTML = ["direct_debit", "standard_credit", "prepayment"]
      .map((key, i) => {
        const h = data.metadata.headlines[key];
        return `<div class="ds-pill-stat">${["Direct Debit", "Standard Credit", "Prepayment"][i]}: ${pounds(h[0])} → ${pounds(h[1])} (+${h[2]}%) per year</div>`;
      })
      .join("");
    $("results").innerHTML = `<div class="ds-stats">${["2026q4", "2027q1"].map(period => `<div class="ds-stat"><strong class="ds-stat__value">${money(result[period].annual)}</strong><span class="ds-stat__label">${data.metadata.periods[period].label} · annualised</span></div>`).join("")}</div>` +
      `<p class="ds-eyebrow">YOUR ESTIMATED CHANGE</p><h2>Your bill could ${result.change >= 0 ? "rise" : "fall"} by ${money(Math.abs(result.change))} a year (${result.percent >= 0 ? "+" : ""}${dp(result.percent)}%)</h2><p class="small">Annualised estimate at unchanged use. Actual bills depend on your supplier, consumption and future rates.</p>` +
      ["2026q4", "2027q1"]
        .map((period) => {
          const p = result[period];
          return `<div class="period"><h3>${data.metadata.periods[period].label}</h3><p class="cost">${money(p.annual)} <small>/ year</small></p><p>${money(p.monthly)} monthly equivalent</p>${Object.entries(
            p.fuels,
          )
            .map(
              ([fuel, r]) =>
                `<p class="rates"><strong>${fuel === "gas" ? "Gas" : "Electricity"}${fuel === "electricity" && input.meter === "multi" ? " (average unit rate)" : ""}</strong><br>${dp(r.unit)}p/kWh + ${dp(r.standing)}p/day<br>${money(r.annual)} annualised</p>`,
            )
            .join(
              "",
            )}${period === "2027q1" ? `<p><strong>Jan–Mar quarter: ${money(p.quarter)}</strong></p><p class="small">90 days at flat daily use; ignores winter seasonality.</p>` : ""}</div>`;
        })
        .join("");
  }
  function renderLive() {
    if (!snapshotSettled) {
      $("live").textContent = "Loading Octopus snapshot…";
      return;
    }
    try {
      live(Object.fromEntries(keys.map((k) => [k, $(k).value])));
    } catch { $("live").textContent = "Octopus data unavailable"; }
  }
  function live(input) {
    const model = liveModel(snapshot, config.regions[input.region].letter);
    if (!model) {
      $("live").textContent = "Octopus data unavailable";
      return;
    }
    const { region, day, slots, current } = model;
    const cap = rates(
      data,
      "2027q1",
      input.region,
      input.payment,
      "electricity",
      input.meter,
    );
    const gasCap = rates(data, "2027q1", input.region, input.payment, "gas");
    let html = `<p>Snapshot: ${new Date(snapshot.generated_at).toLocaleString("en-GB", { timeZone: "Europe/London" })} (UK time). ${input.region}.</p><p>Selected January cap electricity: <strong>${dp(cap.unit)}p/kWh</strong> + ${dp(cap.standing)}p/day.</p><p>Selected January cap gas: <strong>${dp(gasCap.unit)}p/kWh</strong> + ${dp(gasCap.standing)}p/day.</p><div class="livegrid"><div><h3>Tracker today</h3>`;
    for (const fuel of ["electricity", "gas"]) {
      const t = region.tracker[fuel],
        rate = t ? current(t.rates) : null;
      html += `<p>${fuel}: ${rate ? `<strong>${dp(rate.value_inc_vat)}p/kWh</strong> + ${dp(t.standing)}p/day` : "Today’s rate unavailable"}</p>`;
    }
    html += "</div><div><h3>Agile today</h3>";
    html += day
      ? `<p>Average <strong>${dp(day.average)}p/kWh</strong><br>Min ${dp(day.min)}p · Max ${dp(day.max)}p<br>Standing charge ${dp(region.agile.standing)}p/day</p>`
      : "<p>Today’s Agile data unavailable</p>";
    html += "</div></div>";
    if (day && slots.length > 1) {
      const min = Math.min(day.min, cap.unit, 0),
        max = Math.max(day.max, cap.unit, 1),
        range = max - min || 1;
      const points = slots
        .map(
          (s, i) =>
            `${70 + (i / (slots.length - 1)) * 560},${150 - ((s.value_inc_vat - min) / range) * 130}`,
        )
        .join(" ");
      html += `<div class="ds-chart"><svg viewBox="0 0 640 185" role="img" aria-label="Agile half-hour rates today, chronological from midnight. Minimum ${dp(day.min)}, maximum ${dp(day.max)} pence per kWh"><text class="ds-axis" x="4" y="20" font-size="12">${dp(max)}p</text><text class="ds-axis" x="4" y="150" font-size="12">${dp(min)}p</text><line class="ds-chart-reference" x1="70" x2="630" y1="${150 - ((cap.unit - min) / range) * 130}" y2="${150 - ((cap.unit - min) / range) * 130}" stroke-dasharray="5 4"/><text class="ds-axis" x="70" y="12" font-size="12">Dashed: selected January electricity cap</text><polyline points="${points}" fill="none" stroke="#235b49" stroke-width="3"/><text class="ds-axis" x="10" y="177" font-size="12">00:00 UK</text><text class="ds-axis" x="520" y="177" font-size="12">Latest published slot</text></svg></div>`;
    }
    $("live").innerHTML = html;
  }
  $("inputs").addEventListener("submit", (e) => e.preventDefault());
  $("inputs").addEventListener("input", (e) => {
    if (["electricity", "gas"].includes(e.target.id))
      $("preset").value = "custom";
    render();
  });
  $("meter").addEventListener("change", () => {
    if ($("preset").value !== "custom") applyPreset();
    render();
  });
  function applyPreset() {
    const factor = { low: 0.5, medium: 1, high: 1.5 }[$("preset").value];
    if (factor) {
      $("electricity").value =
        ($("meter").value === "multi" ? 3400 : 2500) * factor;
      $("gas").value = 9500 * factor;
    }
  }
  $("preset").addEventListener("change", () => {
    applyPreset();
    render();
  });
  if ($("preset").value !== "custom") applyPreset();
  render();
  try {
    const r = await fetch("data/octopus.json");
    if (r.ok) snapshot = await r.json();
    if (snapshot?.generated_at && Number.isFinite(Date.parse(snapshot.generated_at))) $("freshness").textContent += ` · Octopus snapshot ${new Date(snapshot.generated_at).toLocaleString("en-GB", { timeZone: "Europe/London" })} UK`;
  } catch {}
  snapshotSettled = true;
  renderLive();
} catch (e) {
  $("results").textContent =
    "Calculator data unavailable. Please reload using a local static server or try again later.";
  console.error(e);
}
