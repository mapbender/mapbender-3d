import type { RulerOptionsPayload } from "../context/messageProtocol";
import { calculatePolygonArea, measureLine, type RulerPoint } from "./rulerGeometry";
import { formatArea, formatLength } from "./rulerFormat";

export type RulerMeasuredPoint = {
  coordinate: RulerPoint;
  groundEstimate: boolean;
};

export function buildRulerHtml(
  type: RulerOptionsPayload["type"],
  points: readonly RulerMeasuredPoint[],
  precision: RulerOptionsPayload["precision"] = "auto",
  preview: RulerMeasuredPoint | null = null,
): string {
  if (points.length === 0) return "";

  const displayPoints = preview ? [...points, preview] : points;
  if (displayPoints.length < (type === "area" ? 3 : 2)) return "";

  const coordinates = displayPoints.map((point) => point.coordinate);
  if (type === "area") {
    return `<div class="ruler-result"><strong>${formatArea(calculatePolygonArea(coordinates), precision)}</strong></div>`;
  }

  const measurement = measureLine(coordinates);
  const segments = preview ? measurement.segments.slice(0, -1) : measurement.segments;
  const rows = segments.map((segment, index) => {
    const usesGroundEstimate = points[index].groundEstimate || points[index + 1].groundEstimate;
    return `<div>${formatLength(segment.distance3d, precision)}${usesGroundEstimate ? " (ground estimate)" : ""}</div>`;
  }).join("");

  return `<div class="ruler-result"><div><strong>${formatLength(measurement.total3d, precision)}</strong></div>${rows}</div>`;
}
