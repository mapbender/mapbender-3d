import { PointCloudLayer } from "@deck.gl/layers";
import type { Deck } from "@deck.gl/core";
import type { Map, MapMouseEvent } from "maplibre-gl";
import { useEffect } from "react";
import { useMapInteraction } from "../context/MapInteractionContext";
import { usePostMessage } from "../context/MessageContext";
import { MESSAGE_TYPES } from "../context/messageProtocol";
import { getPointCloudCoordinate } from "../utils/rulerPicking";

function getDeck(map: Map): Deck | null | undefined {
  return (map as unknown as { __deck?: Deck | null }).__deck;
}

export default function CoordinatesUtilityTool({
  map,
  layerIds,
}: {
  map: Map | undefined;
  layerIds: string[];
}) {
  const { activeTool } = useMapInteraction();
  const post = usePostMessage();

  useEffect(() => {
    if (!map || activeTool !== "coordinates") return;

    const canvas = map.getCanvas();
    canvas.classList.add("mapbender-coordinates-active");
    const handleClick = (event: MapMouseEvent) => {
      const deck = getDeck(map);
      const picked = deck && layerIds.length > 0
        ? deck.pickObject({
          x: event.point.x,
          y: event.point.y,
          radius: 0,
          unproject3D: true,
          layerIds,
        })
        : null;

      const coordinate = picked?.picked
        ? picked.sourceLayer instanceof PointCloudLayer
          ? getPointCloudCoordinate(picked)
          : picked.coordinate
        : undefined;
      const ground = coordinate && coordinate.length >= 2 && coordinate.every(Number.isFinite)
        ? coordinate
        : map.unproject(event.point);

      post(MESSAGE_TYPES.COORDINATES_UTILITY_MAP_CLICK, {
        x: "lng" in ground ? ground.lng : ground[0],
        y: "lat" in ground ? ground.lat : ground[1],
        srs: "EPSG:4326",
      });
    };

    map.on("click", handleClick);
    return () => {
      map.off("click", handleClick);
      canvas.classList.remove("mapbender-coordinates-active");
    };
  }, [activeTool, layerIds, map, post]);

  return null;
}
