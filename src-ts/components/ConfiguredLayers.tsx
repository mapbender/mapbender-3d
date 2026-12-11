import {
    memo,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from "react";
import { useMap } from "@mapcomponents/react-maplibre";
import { DeckGlContext } from "@mapcomponents/deck-gl";
import type {
    LayerSource,
    LayersConfig,
    VectorTilesSource,
    WmsSource,
} from "../config/layers";
import { isDeckSource } from "../config/layers";
import BuildingTilesLayer from "./ThreeDTilesLayer";
import TilesetLayer from "./TilesetLayer";
import WmsLayer from "./WmsLayer";
import VectorTilesLayer from "./VectorTilesLayer";

const EMPTY_MAP_STYLE = { version: 8 as const, sources: {}, layers: [] };

export type LayerStatus = {
    state: "loading" | "loaded" | "error";
    message?: string;
};
export type LayerStatusHandler = (
    source: LayerSource,
    state: LayerStatus["state"],
    message?: string,
) => void;
export const sourceKey = (source: LayerSource) =>
    JSON.stringify([source.id, source.type, source.url]);

export function orderConfiguredLayers<Layer extends { id: string }>(
    layers: Layer[],
    ids: string[],
): Layer[] {
    const positions = new Map(ids.map((id, index) => [id, index]));
    const configured = layers
        .filter((layer) => positions.has(layer.id))
        .sort(
            (first, second) =>
                positions.get(first.id)! - positions.get(second.id)!,
        );
    let nextIndex = 0;
    const ordered = layers.map((layer) =>
        positions.has(layer.id) ? configured[nextIndex++] : layer,
    );
    return ordered.some((layer, index) => layer !== layers[index])
        ? ordered
        : layers;
}

const ConfiguredLayer = memo(function ConfiguredLayer({
    source,
    onStatus,
    onLayerIds,
    rulerActive,
}: {
    source: LayerSource;
    onStatus: LayerStatusHandler;
    onLayerIds: (sourceId: string, layerIds: string[]) => void;
    rulerActive: boolean;
}) {
    useEffect(
        () => onStatus(source, "loading"),
        [source.id, source.type, source.url, onStatus],
    );

    switch (source.type) {
        case "LOD2":
            return <BuildingTilesLayer source={source} onStatus={onStatus} rulerActive={rulerActive} />;
        case "textured_mesh":
        case "pointcloud":
            return <TilesetLayer source={source} onStatus={onStatus} rulerActive={rulerActive} />;
        case "wms":
            return (
                <WmsLayer
                    source={source}
                    onStatus={onStatus}
                    onLayerIds={onLayerIds}
                />
            );
        case "vector_tiles":
            return source.baseSource ? null : (
                <VectorTilesLayer
                    source={source}
                    onStatus={onStatus}
                    onLayerIds={onLayerIds}
                />
            );
    }
});

function useBackgroundStyle(
    map: ReturnType<typeof useMap>["map"],
    source: VectorTilesSource | undefined,
    onStatus: LayerStatusHandler,
) {
    const currentStyleUrl = useRef<string | null>(null);

    useEffect(() => {
        if (!map) return;
        if (!source) {
            if (currentStyleUrl.current === null) return;
            currentStyleUrl.current = null;
            map.setStyle(EMPTY_MAP_STYLE);
            return;
        }

        const styleUrl = source.url;
        if (styleUrl === currentStyleUrl.current) {
            onStatus(source, "loaded");
            return;
        }

        let pending = true;
        const finish = () => {
            pending = false;
            map.off("style.load", handleStyleLoad);
            map.off("error", handleError);
        };
        const handleStyleLoad = () => {
            finish();
            onStatus(source, "loaded");
        };
        // Style request failures carry no sourceId; tile/source errors do.
        const handleError = (rawEvent: unknown) => {
            const event = rawEvent as { sourceId?: string; error?: Error };
            if (!pending || event.sourceId) return;
            finish();
            currentStyleUrl.current = null;
            map.setStyle(EMPTY_MAP_STYLE);
            onStatus(source, "error", event.error?.message);
        };
        map.on("style.load", handleStyleLoad);
        map.on("error", handleError);
        onStatus(source, "loading");
        currentStyleUrl.current = styleUrl;
        map.setStyle(styleUrl);
        return () => {
            if (pending) finish();
        };
    }, [map, onStatus, source]);
}

function useMapLibreLayerOrder(
    map: ReturnType<typeof useMap>["map"],
    sources: (WmsSource | VectorTilesSource)[],
    layerIdsBySource: Record<string, string[]>,
) {
    useEffect(() => {
        if (!map) return;
        const backgroundWms = sources.filter(
            (source) => source.type === "wms" && source.baseSource,
        );
        const overlays = sources.filter(
            (source) => source.type !== "wms" || !source.baseSource,
        );
        const orderedIds = [...backgroundWms, ...overlays].flatMap(
            (source) => layerIdsBySource[source.id] ?? [],
        );
        const update = () => {
            const existingIds = orderedIds.filter((id) => map.getLayer(id));
            const styleLayers = map.getStyle()?.layers ?? [];
            const positions = new Map(
                styleLayers.map((layer, index) => [layer.id, index]),
            );
            if (
                existingIds.every(
                    (id, index) =>
                        index === 0 ||
                        positions.get(existingIds[index - 1])! <
                            positions.get(id)!,
                )
            )
                return;
            let beforeId: string | undefined;
            for (const id of existingIds.slice().reverse()) {
                map.moveLayer(id, beforeId);
                beforeId = id;
            }
        };
        update();
        map.on("styledata", update);
        return () => {
            map.off("styledata", update);
        };
    }, [layerIdsBySource, map, sources]);
}

export default function ConfiguredLayers({
    config,
    onStatus,
    rulerActive,
}: {
    config: LayersConfig;
    onStatus: LayerStatusHandler;
    rulerActive: boolean;
}) {
    const { map } = useMap({ mapId: "3d-map" });
    const { deckGlLayerArray, setDeckGlLayerArray } = useContext(DeckGlContext);
    const [layerIdsBySource, setLayerIdsBySource] = useState<
        Record<string, string[]>
    >({});
    const deckSources = config.layers.filter(isDeckSource);
    const mapSources = config.layers.filter(
        (source): source is WmsSource | VectorTilesSource =>
            source.type === "wms" || source.type === "vector_tiles",
    );
    const backgroundStyles = config.layers.filter(
        (source): source is VectorTilesSource =>
            source.type === "vector_tiles" &&
            source.visible &&
            Boolean(source.url) &&
            source.baseSource,
    );
    const backgroundStyle = backgroundStyles[backgroundStyles.length - 1];
    const hasBuildings = deckSources.some(
        (source) =>
            source.visible && source.url && source.type !== "pointcloud",
    );

    const registerLayerIds = useCallback(
        (sourceId: string, layerIds: string[]) => {
            setLayerIdsBySource((current) => {
                if (
                    JSON.stringify(current[sourceId] ?? []) ===
                    JSON.stringify(layerIds)
                )
                    return current;
                const next = { ...current };
                if (layerIds.length) next[sourceId] = layerIds;
                else delete next[sourceId];
                return next;
            });
        },
        [],
    );

    useBackgroundStyle(map, backgroundStyle, onStatus);
    useMapLibreLayerOrder(
        map,
        mapSources.filter((source) => source.visible && source.url),
        layerIdsBySource,
    );

    useEffect(() => {
        const ids = deckSources
            .filter((source) => source.visible && source.url)
            .map((source) => source.id);
        setDeckGlLayerArray((layers) => orderConfiguredLayers(layers, ids));
    }, [config.layers, deckGlLayerArray, setDeckGlLayerArray]);

    useEffect(() => {
        if (!map || !hasBuildings) return;
        const hidden = new Set<string>();
        // Overlay styles prefix layer ids, so match 2.5D buildings by type; re-run because setStyle brings fresh layers.
        const update = () => {
            for (const id of map.getLayersOrder()) {
                if (
                    map.getLayer(id)?.type === "fill-extrusion" &&
                    map.getLayoutProperty(id, "visibility") !== "none"
                ) {
                    map.setLayoutProperty(id, "visibility", "none");
                    hidden.add(id);
                }
            }
        };
        update();
        map.on("styledata", update);
        return () => {
            map.off("styledata", update);
            for (const id of hidden) {
                if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
            }
        };
    }, [hasBuildings, map]);

    return (
        <>
            {config.layers
                .filter((source) => source.visible && source.url)
                .map((source) => (
                    <ConfiguredLayer
                        key={sourceKey(source)}
                        source={source}
                        onStatus={onStatus}
                        onLayerIds={registerLayerIds}
                        rulerActive={rulerActive}
                    />
                ))}
        </>
    );
}
