import { useEffect, useState } from "react";
import { MlVectorTileLayer, useMap } from "@mapcomponents/react-maplibre";
import type { LayerSpecification, VectorSourceSpecification } from "maplibre-gl";
import type { VectorTilesSource } from "../config/layers";
import type { LayerStatusHandler } from "./ConfiguredLayers";

type StyleSource = Record<string, unknown> & { type?: string; tiles?: string[]; url?: string };
type StyleLayer = Record<string, unknown> & {
  id: string;
  type: string;
  source?: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};
type StyleDocument = { sources?: Record<string, StyleSource>; layers?: StyleLayer[] };
type TileJson = {
  tiles?: string[];
  minzoom?: number;
  maxzoom?: number;
  bounds?: [number, number, number, number];
  attribution?: string;
  scheme?: "xyz" | "tms";
};
type VectorLayerGroup = { sourceId: string; sourceOptions: VectorSourceSpecification; layers: LayerSpecification[] };

export function vectorTileLayerIds(groups: VectorLayerGroup[]): string[] {
  return groups.flatMap((group) => group.layers.map((layer) => layer.id));
}

function scaleOpacity(value: unknown, opacity: number): unknown {
  if (typeof value === "number") return value * opacity;
  if (Array.isArray(value)) return ["*", value, opacity];
  if (typeof value === "object" && value !== null && "stops" in value && Array.isArray(value.stops)) {
    const functionValue = value as { stops: unknown[] } & Record<string, unknown>;
    return {
      ...functionValue,
      stops: functionValue.stops.map((stop) => Array.isArray(stop) && stop.length > 1
        ? [stop[0], scaleOpacity(stop[1], opacity)]
        : stop),
    };
  }
  return value;
}

function layerOpacity(paint: Record<string, unknown> | undefined, opacity: number): Record<string, unknown> {
  return Object.fromEntries(Object.entries(paint ?? {}).map(([property, value]) => [
    property,
    property.endsWith("-opacity") ? scaleOpacity(value, opacity) : value,
  ]));
}

async function loadStyleGroups(url: string, opacity: number, layerSourceId: string, signal: AbortSignal): Promise<VectorLayerGroup[]> {
  const styleResponse = await fetch(url, { signal });
  if (!styleResponse.ok) throw new Error(`Style request failed (${styleResponse.status}).`);
  const style = await styleResponse.json() as StyleDocument;
  const groups: VectorLayerGroup[] = [];

  for (const [sourceName, styleSource] of Object.entries(style.sources ?? {})) {
    if (styleSource.type !== "vector") continue;
    const sourceOptions: Record<string, unknown> = { ...styleSource };
    if (!Array.isArray(styleSource.tiles) && typeof styleSource.url === "string") {
      const tileJsonResponse = await fetch(styleSource.url, { signal });
      if (!tileJsonResponse.ok) throw new Error(`Vector source request failed (${tileJsonResponse.status}).`);
      const tileJson = await tileJsonResponse.json() as TileJson;
      for (const key of ["tiles", "minzoom", "maxzoom", "bounds", "attribution", "scheme"] as const) {
        if (sourceOptions[key] === undefined && tileJson[key] !== undefined) sourceOptions[key] = tileJson[key];
      }
    }
    delete sourceOptions.url;
    if (!Array.isArray(sourceOptions.tiles) || sourceOptions.tiles.length === 0) {
      throw new Error(`Vector source "${sourceName}" has no tile templates.`);
    }

    const sourceId = `vt-${layerSourceId}-${sourceName}`;
    const layers = (style.layers ?? [])
      .filter((layer) => layer.source === sourceName && layer.type !== "background")
      .map((layer) => ({
        ...layer,
        id: `${sourceId}-${layer.id}`,
        source: sourceId,
        paint: layerOpacity(layer.paint, opacity),
        layout: layer.layout ?? {},
      } as LayerSpecification));
    if (layers.length) {
      groups.push({
        sourceId,
        sourceOptions: sourceOptions as VectorSourceSpecification,
        layers,
      });
    }
  }
  return groups;
}

export default function VectorTilesLayer({ source, onStatus, onLayerIds }: {
  source: VectorTilesSource;
  onStatus: LayerStatusHandler;
  onLayerIds: (sourceId: string, layerIds: string[]) => void;
}) {
  const { map } = useMap({ mapId: "3d-map" });
  const [groups, setGroups] = useState<VectorLayerGroup[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setGroups([]);
    setError(null);
    void loadStyleGroups(source.url, source.opacity, source.id, controller.signal).then((loadedGroups) => {
      if (controller.signal.aborted) return;
      setGroups(loadedGroups);
      onLayerIds(source.id, vectorTileLayerIds(loadedGroups));
      if (!loadedGroups.length) onStatus(source, "loaded");
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : String(reason));
      onLayerIds(source.id, []);
      onStatus(source, "error", reason instanceof Error ? reason.message : String(reason));
    });
    return () => {
      controller.abort();
      onLayerIds(source.id, []);
    };
  }, [onLayerIds, onStatus, source]);

  useEffect(() => {
    if (!map || !groups.length) return;
    const sourceIds = groups.map((group) => group.sourceId);
    const handleSourceData = (rawEvent: unknown) => {
      const event = rawEvent as { sourceId?: string };
      if (event.sourceId && sourceIds.includes(event.sourceId) &&
        sourceIds.every((id) => map.getSource(id) && map.isSourceLoaded(id))) {
        onStatus(source, "loaded");
      }
    };
    const handleError = (rawEvent: unknown) => {
      const event = rawEvent as { sourceId?: string; error?: Error };
      if (event.sourceId && sourceIds.includes(event.sourceId)) onStatus(source, "error", event.error?.message);
    };
    map.on("sourcedata", handleSourceData);
    map.on("error", handleError);
    return () => {
      map.off("sourcedata", handleSourceData);
      map.off("error", handleError);
    };
  }, [groups, map, onStatus, source]);

  if (error || source.background) return null;
  return <>{groups.map((group) => {
    return <MlVectorTileLayer
      key={group.sourceId}
      mapId="3d-map"
      layerId={group.sourceId}
      sourceOptions={group.sourceOptions}
      layers={group.layers}
    />;
  })}</>;
}
