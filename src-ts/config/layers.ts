export type RGBColor = [number, number, number];

export type FeatureColor = { color: RGBColor; alpha: number };

export type BuildingStyle = {
  mappingProperty: string;
  buildingIdProperty: string;
  selectionColor: RGBColor;
  selectionAlpha: number;
  defaultColor: RGBColor;
  defaultAlpha: number;
  mapValues: Record<string, FeatureColor>;
};

type BaseSource = {
  id: string;
  name: string;
  url: string;
  visible: boolean;
  opacity: number;
};

export type BuildingSource = BaseSource & {
  type: "LOD2";
  style: BuildingStyle;
};

export type TexturedMeshSource = BaseSource & { type: "textured_mesh" };
export type PointCloudSource = BaseSource & { type: "pointcloud"; pointSize: number };
export type TilesSource = BuildingSource | TexturedMeshSource | PointCloudSource;
export type WmsSource = BaseSource & { type: "wms"; baseSource: boolean };
export type VectorTilesSource = BaseSource & { type: "vector_tiles"; baseSource: boolean };
export type LayerSource = TilesSource | WmsSource | VectorTilesSource;
export type LayersConfig = { layers: LayerSource[] };

export function isDeckSource(source: LayerSource): source is TilesSource {
  return source.type === "LOD2" || source.type === "textured_mesh" || source.type === "pointcloud";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isColor(value: unknown): value is RGBColor {
  return Array.isArray(value) && value.length === 3 &&
    value.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255);
}

function isAlpha(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

const loggedColorOutcomes = new WeakMap<BuildingStyle, Set<string>>();

function logBuildingFeatureColor(
  style: BuildingStyle,
  properties: Record<string, unknown> | undefined,
  result: FeatureColor,
  reason: string,
): FeatureColor {
  const surface = properties?.[style.mappingProperty];
  const outcome = JSON.stringify([reason, typeof surface, String(surface)]);
  const logged = loggedColorOutcomes.get(style) ?? new Set<string>();
  if (!logged.has(outcome) && logged.size < 20) {
    logged.add(outcome);
    loggedColorOutcomes.set(style, logged);
  }
  return result;
}

export function getBuildingFeatureColor(
  style: BuildingStyle,
  properties: Record<string, unknown> | undefined,
  selectedId: string | null,
): FeatureColor {
  if (selectedId !== null && String(properties?.[style.buildingIdProperty]) === selectedId) {
    return logBuildingFeatureColor(style, properties,
      { color: style.selectionColor, alpha: style.selectionAlpha }, "selection");
  }
  const surface = properties?.[style.mappingProperty];
  if (surface !== undefined && surface !== null &&
    Object.prototype.hasOwnProperty.call(style.mapValues, String(surface))) {
    return logBuildingFeatureColor(style, properties,       style.mapValues[String(surface)], "matched");
  }
  const reason = !properties ? "missing-feature-properties"
    : surface == null ? "missing-mapping-value" : "unmatched-mapping-value";
  return logBuildingFeatureColor(style, properties,
    { color: style.defaultColor, alpha: style.defaultAlpha }, reason);
}

export function parseLayersConfig(value: unknown): LayersConfig {
  if (!isRecord(value) || !Array.isArray(value.layers)) {
    throw new Error("Configuration must contain a layers array.");
  }
  const ids = new Set<string>();
  for (const source of value.layers) {
    if (!isRecord(source) || typeof source.id !== "string" || !source.id.trim() ||
      typeof source.name !== "string" || !source.name.trim() || typeof source.url !== "string" ||
      typeof source.visible !== "boolean" || typeof source.opacity !== "number" ||
      !Number.isFinite(source.opacity) || source.opacity < 0 || source.opacity > 1) {
      throw new Error("Each layer needs an ID, name, URL, visibility, and opacity between 0 and 1.");
    }
    if (ids.has(source.id)) throw new Error(`Duplicate layer ID: ${source.id}`);
    ids.add(source.id);
    if (source.url) {
      let url: URL;
      try { url = new URL(source.url); }
      catch { throw new Error(`${source.name}: enter an absolute HTTP(S) URL.`); }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error(`${source.name}: only HTTP(S) URLs are supported.`);
      }
    } else if (source.visible) {
      throw new Error(`${source.name}: a visible layer needs a URL.`);
    }
    switch (source.type) {
      case "LOD2": {
        const style = source.style;
        if (!isRecord(style) || typeof style.mappingProperty !== "string" || !style.mappingProperty.trim() ||
          typeof style.buildingIdProperty !== "string" || !style.buildingIdProperty.trim() ||
          !isColor(style.selectionColor) || !isAlpha(style.selectionAlpha) ||
          !isColor(style.defaultColor) || !isAlpha(style.defaultAlpha) ||
          !isRecord(style.mapValues) || !Object.values(style.mapValues).every((entry) =>
            isRecord(entry) && isColor(entry.color) && isAlpha(entry.alpha))) {
          throw new Error(`${source.name}: invalid building style.`);
        }
        break;
      }
      case "pointcloud":
        if (typeof source.pointSize !== "number" || !Number.isFinite(source.pointSize) || source.pointSize <= 0) {
          throw new Error(`${source.name}: point size must be positive.`);
        }
        break;
      case "textured_mesh":
        break;
      case "wms":
      case "vector_tiles":
        if (typeof source.baseSource !== "boolean") {
            console.log(source)
          throw new Error(`${source.name}: baseSource must be a boolean, it is a ${typeof source.baseSource} .`);
        }
        break;
      default:
        throw new Error(`${source.name}: unsupported layer type.`);
    }
  }
  return structuredClone(value) as LayersConfig;
}

export const initialLayersConfig = parseLayersConfig({ layers: [] });
