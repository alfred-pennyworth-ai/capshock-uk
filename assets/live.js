const ukDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });

// Compact snapshot rows are [valid_from, value_inc_vat]; validity is one
// half-hour for Agile and one UK calendar day for Tracker.
export function liveModel(snapshot, letter, now = Date.now()) {
  try {
    if (typeof snapshot?.generated_at !== "string" ||
        !Number.isFinite(Date.parse(snapshot.generated_at))) return null;
    const source = snapshot?.regions?.[letter];
    const today = ukDate.format(now);
    function tariff(value, key) {
      try {
        if (!Number.isFinite(value?.standing) || !Array.isArray(value[key]) || !value[key].length) return null;
        const rows = value[key].map((row) => {
          const item = Array.isArray(row)
            ? { valid_from: row[0], value_inc_vat: row[1] } : row;
          if (!Number.isFinite(item?.value_inc_vat) || typeof item.valid_from !== "string" ||
              !Number.isFinite(Date.parse(item.valid_from))) throw Error("Invalid rate");
          return item;
        }).sort((a, b) => Date.parse(a.valid_from) - Date.parse(b.valid_from));
        return { standing: value.standing, [key]: rows };
      } catch { return null; }
    }
    const region = {
      agile: tariff(source?.agile, "slots"),
      tracker: {
        electricity: tariff(source?.tracker?.electricity, "rates"),
        gas: tariff(source?.tracker?.gas, "rates"),
      },
    };
    if (!region.agile && !region.tracker.electricity && !region.tracker.gas) return null;
    const slots = (region.agile?.slots ?? []).filter(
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
