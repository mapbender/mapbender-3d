export type RulerPrecision = "auto" | number;

function getPrecision(value: number, precision: RulerPrecision): number {
  if (precision !== "auto") return Math.max(0, Math.floor(precision));
  if (value > 1000) return 0;
  if (value > 100) return 1;
  if (value > 10) return 2;
  return 3;
}

function formatNumber(value: number, precision: RulerPrecision): string {
  const digits = getPrecision(value, precision);
  return value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatLength(meters: number, precision: RulerPrecision = "auto"): string {
  if (Math.abs(meters) > 10_000) {
    const kilometers = meters / 1000;
    return `${formatNumber(kilometers, precision)}\u2009km`;
  }
  return `${formatNumber(meters, precision)}\u2009m`;
}

export function formatArea(squareMeters: number, precision: RulerPrecision = "auto"): string {
  if (Math.abs(squareMeters) >= 10_000_000) {
    const squareKilometers = squareMeters / 1_000_000;
    return `${formatNumber(squareKilometers, precision)}\u2009km²`;
  }
  return `${formatNumber(squareMeters, precision)}\u2009m²`;
}
