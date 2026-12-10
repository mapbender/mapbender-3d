import { memo, useContext, useEffect } from "react";
import { useMap } from "@mapcomponents/react-maplibre";
import { DeckGlContext } from "@mapcomponents/deck-gl";
import type { LayersConfig, TilesSource } from "../config/layers";
import BuildingTilesLayer from "./ThreeDTilesLayer";
import TilesetLayer from "./TilesetLayer";

export type LayerStatus = { state: "loading" | "loaded" | "error"; message?: string };
export type LayerStatusHandler = (source: TilesSource, state: LayerStatus["state"], message?: string) => void;
export const sourceKey = (source: TilesSource) => JSON.stringify([source.id, source.type, source.url]);

export function orderConfiguredLayers<Layer extends { id: string }>(layers: Layer[], ids: string[]): Layer[] {
  const positions = new Map(ids.map((id, index) => [id, index]));
  const configured = layers.filter((layer) => positions.has(layer.id))
    .sort((first, second) => positions.get(first.id)! - positions.get(second.id)!);
  let nextIndex = 0;
  const ordered = layers.map((layer) => positions.has(layer.id) ? configured[nextIndex++] : layer);
  return ordered.some((layer, index) => layer !== layers[index]) ? ordered : layers;
}

const ConfiguredLayer = memo(function ConfiguredLayer({ source, onStatus }: { source: TilesSource; onStatus: LayerStatusHandler }) {
  useEffect(() => onStatus(source, "loading"), [source.id, source.type, source.url, onStatus]);
console.log(source.type)
  switch (source.type) {
    case "LOD2": return <BuildingTilesLayer source={source} onStatus={onStatus} />;
    case "textured_mesh":
    case "pointcloud": return <TilesetLayer source={source} onStatus={onStatus} />;
  }
});

export default function ConfiguredTilesLayers({ config, onStatus }: {
  config: LayersConfig;
  onStatus: LayerStatusHandler;
}) {
  const { map } = useMap({ mapId: "3d-map"});
  const { deckGlLayerArray, setDeckGlLayerArray } = useContext(DeckGlContext);
  const hasBuildings = config.layers.some((source) => source.visible && source.url && source.type !== "pointcloud");

  useEffect(() => {
    const ids = config.layers.filter((source) => source.visible && source.url).map((source) => source.id);
    setDeckGlLayerArray((layers) => orderConfiguredLayers(layers, ids));
  }, [config.layers, deckGlLayerArray, setDeckGlLayerArray]);

  useEffect(() => {
    if (!map) return;
    let previous: unknown;
    let applied = false;
    const update = () => {
      if (!hasBuildings || applied || !map.getLayer("building-3d")) return;
      previous = map.getLayoutProperty("building-3d", "visibility");
      map.setLayoutProperty("building-3d", "visibility", "none");
      applied = true;
    };
    update();
    map.on("styledata", update);
    return () => {
      map.off("styledata", update);
      if (applied && map.getLayer("building-3d")) {
        map.setLayoutProperty("building-3d", "visibility", previous ?? "visible");
      }
    };
  }, [map, hasBuildings]);

  return <>{config.layers.filter((source) => source.visible && source.url).map((source) => (
    <ConfiguredLayer key={sourceKey(source)} source={source} onStatus={onStatus} />
  ))}</>;
}
