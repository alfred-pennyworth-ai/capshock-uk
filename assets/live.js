const ukDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });

// Compact snapshot rows are [valid_from, value_inc_vat]; validity is one
// half-hour for Agile and one UK calendar day for Tracker.
export function liveModel(snapshot, letter, now = Date.now()) {
  try {
    if (!Number.isFinite(Date.parse(snapshot?.generated_at))) return null;
    const region = structuredClone(snapshot?.regions?.[letter]);
    const today = ukDate.format(now);
    for (const tariff of [
      region.agile,
      region.tracker.electricity,
      region.tracker.gas,
    ]) {
      if (!Number.isFinite(tariff.standing)) return null;
      const key = tariff === region.agile ? "slots" : "rates";
      if (!Array.isArray(tariff[key]) || !tariff[key].length) return null;
      tariff[key] = tariff[key].map((row) => {
        const item = Array.isArray(row)
          ? { valid_from: row[0], value_inc_vat: row[1] }
          : row;
        if (
          !Number.isFinite(item.value_inc_vat) ||
          !Number.isFinite(Date.parse(item.valid_from))
        )
          throw Error("Invalid rate");
        return item;
      });
    }
    const slots = region.agile.slots.filter(
      (s) => ukDate.format(new Date(s.valid_from)) === today,
    );
    const values = slots.map((s) => s.value_inc_vat);
    const day = values.length
      ? {
          min: Math.min(...values),
          max: Math.max(...values),
          average: values.reduce((a, b) => a + b, 0) / values.length,
        }
      : null;
    const current = (rows) =>
      rows.find((r) => ukDate.format(new Date(r.valid_from)) === today);
    return { region, day, slots, current };
  } catch {
    return null;
  }
}
