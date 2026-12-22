import { useEffect } from "react";
import { MlWmsLayer, useMap } from "@mapcomponents/react-maplibre";
import type { WmsSource } from "../config/layers";
import type { LayerStatusHandler } from "./ConfiguredLayers";

export function wmsLayerId(source: WmsSource): string {
  return `wms-${source.id}`;
}

export default function WmsLayer({ source, onStatus, onLayerIds }: {
  source: WmsSource;
  onStatus: LayerStatusHandler;
  onLayerIds: (sourceId: string, layerIds: string[]) => void;
}) {
  const { map } = useMap({ mapId: "3d-map" });
  const layerId = wmsLayerId(source);

  useEffect(() => {
    onLayerIds(source.id, [layerId]);
    return () => onLayerIds(source.id, []);
  }, [layerId, onLayerIds, source.id]);

  useEffect(() => {
    if (!map) return;
    const handleSourceData = (rawEvent: unknown) => {
      const event = rawEvent as { sourceId?: string };
      // isSourceLoaded fires a map "error" for missing sources, e.g. right after setStyle.
      if (event.sourceId === layerId && map.getSource(layerId) && map.isSourceLoaded(layerId)) {
        onStatus(source, "loaded");
      }
    };
    map.on("sourcedata", handleSourceData);

    return () => {
      map.off("sourcedata", handleSourceData);
    };
  }, [layerId, map, onStatus, source]);

  return <MlWmsLayer
    mapId="3d-map"
    layerId={layerId}
    url={source.url}
    visible={source.visible}
    layerOptions={{ id: layerId, type: "raster", source: layerId, paint: { "raster-opacity": source.opacity } }}
  />;
}
