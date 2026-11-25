import { isRecord } from "./layers";
import { parseColor } from "../utils/parseColor";

const reservedStyleKeys = new Set([
  "surfaceProperty", "buildingIdProperty", "selectionColor",
  "selectionAlpha", "roofAlpha", "wallAlpha",
]);

function normalizeBuildingStyle(value: unknown): unknown {
  const style = isRecord(value) ? value : {};
  const selection = parseColor(style.selectionColor, style.selectionAlpha);
  const surfaceColors = Object.fromEntries(
    Object.entries(style)
      .filter(([key]) => !reservedStyleKeys.has(key))
      .map(([key, color]) => {
        const alpha = key === "roofColor" ? style.roofAlpha
          : key === "wallColor" ? style.wallAlpha : undefined;
        return [key, parseColor(color, alpha)];
      }),
  );
  return {
    surfaceProperty: style.surfaceProperty,
    buildingIdProperty: style.buildingIdProperty,
    selectionColor: selection.color,
    selectionAlpha: selection.alpha,
    surfaceColors,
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
