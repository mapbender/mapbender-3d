import { isRecord } from "./layers";
import { parseColor } from "../utils/parseColor";

const DEFAULT_COLOR = "rgba(170,170,170,1)";
const DEFAULT_SELECTION_COLOR = "rgba(91,154,227,1)";

function normalizeBuildingStyle(value: unknown): unknown {
  const style = isRecord(value) ? value : {};
  const selection = parseColor(style.selectionColor ?? DEFAULT_SELECTION_COLOR, undefined);
  const fallback = parseColor(style.defaultColor ?? DEFAULT_COLOR, undefined);
  const mapValues = isRecord(style.mapValues)
    ? Object.fromEntries(
      Object.entries(style.mapValues).map(([key, color]) => [key, parseColor(color, undefined)]),
    )
    : style.mapValues ?? {};
  return {
    mappingProperty: style.mappingProperty,
    buildingIdProperty: style.buildingIdProperty,
    selectionColor: selection.color,
    selectionAlpha: selection.alpha,
    defaultColor: fallback.color,
    defaultAlpha: fallback.alpha,
    mapValues,
  };
}

export default function mapMapbenderSources(payload: unknown): unknown {
  if (!Array.isArray(payload)) return payload;

  const layers: unknown[] = [];
  for (const candidate of payload) {
    if (!isRecord(candidate) || candidate.type !== "3dtiles") continue;

    const base = {
      id: typeof candidate.id === "string" || typeof candidate.id === "number"
        ? String(candidate.id)
        : candidate.id,
      name: candidate.name,
      url: candidate.url,
      opacity: candidate.opacity,
      visible: true,
    };

    if (candidate.variant === "lod2") {
      layers.push({
        ...base,
        type: "LOD2",
        style: normalizeBuildingStyle(candidate.style),
      });
    } else if (candidate.variant === "textured_mesh") {
      layers.push({ ...base, type: "textured_mesh" });
    } else if (candidate.variant === "pointcloud") {
      layers.push({ ...base, type: "pointcloud", pointSize: candidate.pointSize });
    }
  }

  return { layers };
}
