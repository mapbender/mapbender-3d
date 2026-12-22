import { useCallback, useMemo } from "react";
import { Ml3DTileLayer } from "@mapcomponents/deck-gl";
import { Tile3DLayer } from "@deck.gl/geo-layers";
import type { PointCloudSource, TexturedMeshSource } from "../config/layers";
import type { LayerStatusHandler } from "./ConfiguredLayers";
import useTilesetRoot from "../config/useTilesetRoot";
import MeasurementScenegraphLayer from "../lib/MeasurementScenegraphLayer";
import StableTilesLayer from "../lib/Ml3DTilesLayer";
import { useMeshMeasurement } from "../context/MeshMeasurementContext";
import { useMapInteraction } from "../context/MapInteractionContext";

export default function TilesetLayer({
    source,
    onStatus,
}: {
    source: TexturedMeshSource | PointCloudSource;
    onStatus: LayerStatusHandler;
}) {
    const { activeTool } = useMapInteraction();
    const meshMeasurement = useMeshMeasurement();
    const meshSubLayerProps = useMemo(() => ({
        scenegraph: { type: MeasurementScenegraphLayer, meshMeasurement },
    }), [meshMeasurement]);
    const onTileLoad = useCallback(
        () => onStatus(source, "loaded"),
        [onStatus, source.id, source.type, source.url],
    );
    const loadOptions = useTilesetRoot(source, onStatus);
    if (!loadOptions) return null;
    const TileLayer = source.type === "textured_mesh" ? StableTilesLayer : Ml3DTileLayer;
    return (
        <TileLayer
            mapId="3d-map"
            id={source.id}
            data={source.url}
            opacity={source.opacity}
            pickable={activeTool === "ruler" || activeTool === "coordinates"}
            {...(source.type === "textured_mesh"
                ? {
                    layerClass: Tile3DLayer,
                    _subLayerProps: meshSubLayerProps,
                }
                : {})}
            {...(source.type === "pointcloud"
                ? { pointSize: source.pointSize }
                : {})}
            loadOptions={loadOptions}
            onTileLoad={onTileLoad}
            onError={(error) => {
                onStatus(source, "error", error.message);
                return true;
            }}
            onTileError={(_tile, message) =>
                onStatus(source, "error", String(message))
            }
        />
    );
}
