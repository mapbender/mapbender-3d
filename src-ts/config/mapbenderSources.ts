import { isRecord } from "./layers";
import { parseColor } from "../utils/parseColor";

const DEFAULT_COLOR = "rgb(170,170,170)";
const DEFAULT_SELECTION_COLOR = "rgb(91,154,227)";

function normalizeBuildingStyle(value: unknown): unknown {
  const style = isRecord(value) ? value : {};
  const mappings = style.mappings ?? style.mapValues ?? {};
  const selection = parseColor(
    (isRecord(style.mappings) ? style.mappings.selectionColor : undefined)
      ?? style.selectionColor ?? DEFAULT_SELECTION_COLOR,
    style.selectionAlpha,
  );
  const fallback = parseColor(style.defaultColor ?? DEFAULT_COLOR, style.defaultAlpha);
  const mapValues = isRecord(mappings)
    ? Object.fromEntries(
      Object.entries(mappings).map(([key, color]) => [key,
        isRecord(color) ? parseColor(color.color, color.alpha) : parseColor(color, undefined),
      ]),
    )
    : mappings;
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
    if (!isRecord(candidate)) continue;

    if (candidate.type === "wms" || candidate.type === "vector_tiles") {
      let normalizedUrl = candidate.url;
      if (typeof candidate.url === "string") {
        try {
          const url = new URL(candidate.url);
          url.searchParams.delete("_OLSALT");
          normalizedUrl = url.href;
        } catch {
          normalizedUrl = candidate.url;
        }
      }
      layers.push({
        id: typeof candidate.id === "string" || typeof candidate.id === "number"
          ? String(candidate.id)
          : candidate.id,
        type: candidate.type,
        name: candidate.name,
        url: normalizedUrl,
        opacity: candidate.opacity,
        visible: true,
        background: candidate.background === true,
      });
      continue;
    }

    if (candidate.type !== "3dtiles") continue;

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
