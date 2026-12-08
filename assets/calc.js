export function rates(data, period, region, payment, fuel, meter = "single") {
  if (!["single", "multi"].includes(meter)) throw new Error("Unknown meter");
  const row = data[period]?.[fuel]?.[payment]?.[region];
  if (!row) throw new Error("Unknown tariff selection");
  const multi = fuel === "electricity" && meter === "multi";
  const index = multi ? 2 : 0,
    typical = multi ? 3400 : fuel === "gas" ? 9500 : 2500;
  const vat = 1 + data.metadata.vat[fuel];
  return {
    standing: (row[index] / 365) * 100 * vat,
    unit: ((row[index + 1] - row[index]) / typical) * 100 * vat,
  };
}
export function calculate(data, input) {
  if (input.meter !== undefined && !["single", "multi"].includes(input.meter))
    throw new Error("Unknown meter");
  if (!["dual", "electricity", "gas"].includes(input.fuel))
    throw new Error("Unknown fuel");
  const costs = {};
  for (const period of ["2026q4", "2027q1"]) {
    const fuels = {};
    let annual = 0;
    for (const fuel of ["electricity", "gas"]) {
      if (input.fuel !== "dual" && input.fuel !== fuel) continue;
      const raw = input[fuel];
      if (
        typeof raw !== "number" &&
        (typeof raw !== "string" || raw.trim() === "")
      )
        throw new Error("Enter annual kWh");
      const kwh = Number(raw);
      if (!Number.isFinite(kwh) || kwh < 0)
        throw new Error("Enter non-negative annual kWh");
      const rate = rates(
        data,
        period,
        input.region,
        input.payment,
        fuel,
        input.meter,
      );
      const cost = (rate.standing * 365) / 100 + (kwh * rate.unit) / 100;
      fuels[fuel] = { ...rate, annual: cost };
      annual += cost;
    }
    costs[period] = {
      fuels,
      annual,
      monthly: annual / 12,
      quarter: (annual * 90) / 365,
    };
  }
  const change = costs["2027q1"].annual - costs["2026q4"].annual;
  return {
    ...costs,
    change,
    percent: costs["2026q4"].annual
      ? (change / costs["2026q4"].annual) * 100
      : 0,
  };
}
