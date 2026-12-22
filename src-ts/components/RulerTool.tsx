import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { COORDINATE_SYSTEM, type Color, type Deck, type Layer } from "@deck.gl/core";
import type { Texture } from "@luma.gl/core";
import { PathStyleExtension } from "@deck.gl/extensions";
import { IconLayer, PathLayer, PointCloudLayer, ScatterplotLayer, SolidPolygonLayer, type PointCloudLayerProps } from "@deck.gl/layers";
import { DeckGlContext } from "@mapcomponents/deck-gl";
import type { Map, MapMouseEvent } from "maplibre-gl";
import polylabel from "polylabel";
import type { RulerOptionsPayload } from "../context/messageProtocol";
import { parseColor } from "../utils/parseColor";
import { formatArea } from "../utils/rulerFormat";
import { calculatePolygonArea, type RulerPoint } from "../utils/rulerGeometry";
import { buildRulerHtml, type RulerMeasuredPoint } from "../utils/rulerHtml";
import { getPointCloudCoordinate, type MeshSnapTarget } from "../utils/rulerPicking";
import { pickMeshEdge, releaseMeshEdgePicking } from "../utils/meshEdgePicking";
import { useMeshMeasurement } from "../context/MeshMeasurementContext";
import MeasurementScenegraphLayer from "../lib/MeasurementScenegraphLayer";

type ScreenPoint = { x: number; y: number };
type PointCloudTarget = Pick<PointCloudLayerProps, "pointSize" | "sizeUnits" | "antialiasing">;
type PlacedPoint = {
  point: RulerMeasuredPoint;
  snappedIndex: number | null;
  meshTarget?: MeshSnapTarget;
  meshSurface?: boolean;
  pointCloudTarget?: PointCloudTarget;
};
type AreaLabel = { position: RulerPoint };
type LabelImage = { canvas: HTMLCanvasElement; width: number; height: number; cssHeight: number };

const SNAP_RADIUS_PX = 10;
const DEFAULT_COLOR: Color = [51, 153, 204, 255];
const overlayProps = {
  coordinateSystem: COORDINATE_SYSTEM.LNGLAT,
  pickable: false,
  parameters: { depthCompare: "always" },
} as const;
const meshPreviewProps = {
  ...overlayProps,
  parameters: { depthTest: true, depthCompare: "less-equal" },
} as const;
const previewDashProps = {
  getDashArray: [8, 6] as [number, number],
  dashUnits: "pixels" as const,
};

// deck.gl billboards are only pixel-exact at the focal plane; undo the perspective scale so labels keep their CSS size.
class ScreenSizedIconLayer<D> extends IconLayer<D> {
  static layerName = "ScreenSizedIconLayer";

  getShaders() {
    const shaders = super.getShaders();
    return {
      ...shaders,
      inject: {
        ...shaders.inject,
        "vs:DECKGL_FILTER_SIZE": "size.xy *= gl_Position.w / project.focalDistance;",
      },
    };
  }
}

class ScreenSizedScatterplotLayer<D> extends ScatterplotLayer<D> {
  static layerName = "ScreenSizedScatterplotLayer";

  getShaders() {
    const shaders = super.getShaders();
    return {
      ...shaders,
      inject: {
        ...shaders.inject,
        "vs:DECKGL_FILTER_SIZE": "size.xy *= gl_Position.w / project.focalDistance;",
      },
    };
  }
}

function toDeckColor(value: string): Color {
  const { color, alpha } = parseColor(value, 1);
  if (!Array.isArray(color)) return DEFAULT_COLOR;
  return [color[0], color[1], color[2], Math.round(Number(alpha) * 255)];
}

// The MapboxOverlay stores its Deck instance as `map.__deck`.
function getDeck(map: Map): Deck | null | undefined {
  return (map as unknown as { __deck?: Deck | null }).__deck;
}

function makePoint(coordinate: number[], groundEstimate = false): RulerMeasuredPoint {
  return {
    coordinate: [coordinate[0], coordinate[1], coordinate[2] ?? 0],
    groundEstimate,
  };
}

function screenDistance(projected: number[], screen: ScreenPoint): number {
  return Math.hypot(projected[0] - screen.x, projected[1] - screen.y);
}

// Mirrors OpenLayers' point text: fill and default 1px stroke in the same color, centered.
function renderLabelImage(text: string, fontSize: number, color: string): LabelImage {
  const font = `${fontSize}px sans-serif`;
  const ratio = window.devicePixelRatio || 1;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.font = font;
  const cssWidth = Math.ceil(context.measureText(text).width) + 4;
  const cssHeight = Math.ceil(fontSize * 1.4) + 2;
  canvas.width = cssWidth * ratio;
  canvas.height = cssHeight * ratio;
  context.scale(ratio, ratio);
  context.font = font;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.lineWidth = 1;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.strokeText(text, cssWidth / 2, cssHeight / 2);
  context.fillText(text, cssWidth / 2, cssHeight / 2);
  return { canvas, width: canvas.width, height: canvas.height, cssHeight };
}

function areaLabelPosition(ring: readonly RulerPoint[]): RulerPoint {
  const longitudeScale = Math.max(Math.cos(ring[0][1] * Math.PI / 180), 0.000001);
  const projected = ring.map((point): [number, number] => [
    (point[0] - ring[0][0]) * longitudeScale,
    point[1] - ring[0][1],
  ]);
  const width = Math.max(...projected.map((point) => point[0])) - Math.min(...projected.map((point) => point[0]));
  const height = Math.max(...projected.map((point) => point[1])) - Math.min(...projected.map((point) => point[1]));
  const position = polylabel([projected], Math.max(width, height) / 1000 || 0.00000001);
  const elevation = ring.reduce((total, point) => total + point[2], 0) / ring.length;
  return [ring[0][0] + position[0] / longitudeScale, ring[0][1] + position[1], elevation];
}

export default function RulerTool({
  map,
  options,
  layerIds,
  pointCloudLayerIds,
  postText,
}: {
  map: Map | undefined;
  options: RulerOptionsPayload | null;
  layerIds: string[];
  pointCloudLayerIds: string[];
  postText: (html: string) => void;
}) {
  const { setDeckGlLayerArray } = useContext(DeckGlContext);
  const meshMeasurement = useMeshMeasurement();
  const meshMeasurementRef = useRef(meshMeasurement);
  const refreshPreviewRef = useRef<(() => void) | null>(null);
  const [points, setPoints] = useState<RulerMeasuredPoint[]>([]);
  const [preview, setPreview] = useState<RulerMeasuredPoint | null>(null);
  const [meshTarget, setMeshTarget] = useState<MeshSnapTarget | null>(null);
  const [meshSurface, setMeshSurface] = useState(false);
  const [pointCloudTarget, setPointCloudTarget] = useState<PointCloudTarget | null>(null);
  const [finished, setFinished] = useState(false);
  const pointsRef = useRef<RulerMeasuredPoint[]>([]);
  const finishedRef = useRef(false);
  const layerIdsRef = useRef({ layerIds, pointCloudLayerIds });

  useEffect(() => {
    layerIdsRef.current = { layerIds, pointCloudLayerIds };
  }, [layerIds, pointCloudLayerIds]);

  useEffect(() => {
    meshMeasurementRef.current = meshMeasurement;
    refreshPreviewRef.current?.();
  }, [meshMeasurement]);

  const syncPoints = (nextPoints: RulerMeasuredPoint[]) => {
    pointsRef.current = nextPoints;
    setPoints(nextPoints);
  };

  const setDrawingFinished = (value: boolean) => {
    finishedRef.current = value;
    setFinished(value);
  };

  const publishText = (nextPoints: RulerMeasuredPoint[], nextPreview: RulerMeasuredPoint | null) => {
    if (!options) {
      postText("");
      return;
    }
    postText(buildRulerHtml(
      options.type,
      nextPoints,
      options.precision,
      finishedRef.current ? null : nextPreview,
    ));
  };

  const resolvePoint = (screen: ScreenPoint, shiftKey: boolean): PlacedPoint | null => {
    if (!map || !options) return null;
    const deck = getDeck(map);
    const viewport = deck?.getViewports()[0];
    const { layerIds } = layerIdsRef.current;
    const committed = pointsRef.current;
    let coordinate: number[] | undefined;
    let groundEstimate = false;
    let meshTarget: MeshSnapTarget | undefined;
    let meshSurface = false;
    let pointCloudTarget: PointCloudTarget | undefined;

    if (shiftKey && committed.length > 0) {
      const last = committed[committed.length - 1].coordinate;
      if (viewport) {
        const base = viewport.project(last);
        const raised = viewport.project([last[0], last[1], last[2] + 100]);
        const verticalX = raised[0] - base[0];
        const verticalY = raised[1] - base[1];
        const verticalLengthSquared = verticalX * verticalX + verticalY * verticalY;
        const heightDelta = verticalLengthSquared > 0
          ? ((screen.x - base[0]) * verticalX + (screen.y - base[1]) * verticalY) * 100 / verticalLengthSquared
          : 0;
        coordinate = [last[0], last[1], last[2] + heightDelta];
      }
      coordinate ??= last;
    } else if (deck && layerIds.length > 0) {
      let picked = deck.pickObject({
        x: screen.x,
        y: screen.y,
        radius: 0,
        unproject3D: true,
        layerIds,
      });
      if (!picked?.picked && meshMeasurementRef.current) {
        const nearby = deck.pickObject({
          x: screen.x, y: screen.y, radius: SNAP_RADIUS_PX, layerIds, unproject3D: true,
        });
        if (nearby?.sourceLayer instanceof MeasurementScenegraphLayer) picked = nearby;
      }
      if (picked?.picked) {
        const isPointCloud = picked.sourceLayer instanceof PointCloudLayer;
        coordinate = isPointCloud
          ? getPointCloudCoordinate(picked)
          : picked.coordinate?.length === 3 ? picked.coordinate : undefined;
        if (coordinate && picked.sourceLayer instanceof PointCloudLayer) {
          const { pointSize, sizeUnits, antialiasing } = picked.sourceLayer.props;
          pointCloudTarget = { pointSize, sizeUnits, antialiasing };
        }
        if (meshMeasurementRef.current && picked.sourceLayer instanceof MeasurementScenegraphLayer && viewport) {
          meshSurface = true;
        }
      }
      const device = deck.getCanvasContext()?.device;
      if (meshMeasurementRef.current && (!picked?.picked || meshSurface) && device && viewport) {
        meshTarget = pickMeshEdge(deck, device, layerIds, screen);
        if (meshTarget) {
          coordinate = meshTarget.coordinate;
          meshSurface = true;
          pointCloudTarget = undefined;
        }
      }
    }

    if (!coordinate) {
      const lngLat = map.unproject([screen.x, screen.y]);
      const terrainHeight = map.queryTerrainElevation(lngLat);
      groundEstimate = terrainHeight == null;
      coordinate = [lngLat.lng, lngLat.lat, terrainHeight ?? 0];
    }

    let snappedIndex: number | null = null;
    let nearestDistance = SNAP_RADIUS_PX;
    if (viewport && !shiftKey) {
      committed.forEach((point, index) => {
        const projected = viewport.project(point.coordinate);
        const distance = screenDistance(projected, screen);
        if (distance <= nearestDistance) {
          nearestDistance = distance;
          snappedIndex = index;
        }
      });
    }
    if (snappedIndex !== null) return { point: committed[snappedIndex], snappedIndex };
    return { point: makePoint(coordinate, groundEstimate), snappedIndex: null, meshTarget, meshSurface, pointCloudTarget };
  };

  useEffect(() => {
    const reset = () => {
      syncPoints([]);
      setPreview(null);
      setMeshTarget(null);
      setMeshSurface(false);
      setPointCloudTarget(null);
      setDrawingFinished(false);
      postText("");
    };
    reset();
    if (!map || !options) return;

    const canvas = map.getCanvas();
    let pointer: { screen: ScreenPoint; shiftKey: boolean } | null = null;
    let moveFrame: number | null = null;
    let lastClick: { screen: ScreenPoint; pointCountBefore: number } | null = null;
    let lastRightClick: { screen: ScreenPoint; time: number } | null = null;
    canvas.classList.add("mapbender-ruler-active");
    const doubleClickZoomWasEnabled = map.doubleClickZoom.isEnabled();
    const boxZoomWasEnabled = map.boxZoom.isEnabled();
    map.doubleClickZoom.disable();
    map.boxZoom.disable();

    const schedulePreview = () => {
      if (moveFrame !== null) return;
      moveFrame = window.requestAnimationFrame(() => {
        moveFrame = null;
        if (!pointer) return;
        const resolved = resolvePoint(pointer.screen, pointer.shiftKey);
        if (!resolved) return;
        setPreview(resolved.point);
        setMeshTarget(resolved.meshTarget ?? null);
        setMeshSurface(Boolean(resolved.meshSurface));
        setPointCloudTarget(resolved.pointCloudTarget ?? null);
        publishText(pointsRef.current, resolved.point);
      });
    };
    refreshPreviewRef.current = schedulePreview;

    const handleMove = (event: MapMouseEvent) => {
      pointer = {
        screen: { x: event.point.x, y: event.point.y },
        shiftKey: event.originalEvent.shiftKey,
      };
      schedulePreview();
    };

    const handleClick = (event: MapMouseEvent) => {
      event.preventDefault();
      if (finishedRef.current) {
        syncPoints([]);
        setDrawingFinished(false);
      }
      const resolved = resolvePoint(
        { x: event.point.x, y: event.point.y },
        event.originalEvent.shiftKey,
      );
      if (!resolved) return;
      setMeshTarget(null);
      setMeshSurface(Boolean(resolved.meshSurface));
      setPointCloudTarget(resolved.pointCloudTarget ?? null);
      if (options.type === "area" && resolved.snappedIndex === 0 && pointsRef.current.length >= 3) {
        setPreview(null);
        setDrawingFinished(true);
        lastClick = null;
        publishText(pointsRef.current, null);
        return;
      }
      const pointCountBefore = pointsRef.current.length;
      const nextPoints = [...pointsRef.current, resolved.point];
      syncPoints(nextPoints);
      setPreview(options.type === "area" ? resolved.point : null);
      lastClick = {
        screen: { x: event.point.x, y: event.point.y },
        pointCountBefore,
      };
      publishText(nextPoints, null);
    };

    const finishMeasurement = () => {
      lastClick = null;
      lastRightClick = null;
      setPreview(null);
      setMeshTarget(null);
      setPointCloudTarget(null);
      setDrawingFinished(true);
      publishText(pointsRef.current, null);
    };

    const handleDoubleClick = (event: MapMouseEvent) => {
      event.preventDefault();
      const previousClick = lastClick;
      const current = pointsRef.current;
      if (previousClick && current.length > previousClick.pointCountBefore &&
        Math.hypot(event.point.x - previousClick.screen.x, event.point.y - previousClick.screen.y) < 2) {
        syncPoints(current.slice(0, -1));
      }
      finishMeasurement();
    };

    const handleRightClick = (event: MapMouseEvent) => {
      event.preventDefault();
      if (!("button" in event.originalEvent) || event.originalEvent.button !== 2) {
        lastRightClick = null;
        return;
      }

      const now = Date.now();
      if (lastRightClick && now - lastRightClick.time <= 500 &&
        Math.hypot(event.point.x - lastRightClick.screen.x, event.point.y - lastRightClick.screen.y) < 5) {
        lastRightClick = null;
        finishMeasurement();
      } else {
        lastRightClick = { screen: { x: event.point.x, y: event.point.y }, time: now };
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift" && pointer && !pointer.shiftKey) {
        pointer = { ...pointer, shiftKey: true };
        schedulePreview();
      } else if (event.key === "Escape") {
        reset();
      } else if (event.key === "Backspace" && pointsRef.current.length > 0) {
        event.preventDefault();
        const nextPoints = pointsRef.current.slice(0, -1);
        syncPoints(nextPoints);
        publishText(nextPoints, null);
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key !== "Shift" || !pointer?.shiftKey) return;
      pointer = { ...pointer, shiftKey: false };
      schedulePreview();
    };

    map.on("mousemove", handleMove);
    map.on("click", handleClick);
    map.on("dblclick", handleDoubleClick);
    map.on("contextmenu", handleRightClick);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      refreshPreviewRef.current = null;
      const deck = getDeck(map);
      if (deck) releaseMeshEdgePicking(deck);
      map.off("mousemove", handleMove);
      map.off("click", handleClick);
      map.off("dblclick", handleDoubleClick);
      map.off("contextmenu", handleRightClick);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      if (moveFrame !== null) window.cancelAnimationFrame(moveFrame);
      if (doubleClickZoomWasEnabled) map.doubleClickZoom.enable();
      if (boxZoomWasEnabled) map.boxZoom.enable();
      canvas.classList.remove("mapbender-ruler-active");
    };
  }, [map, options, postText]);

  // Memoized so that re-renders from DeckGlContext updates don't rebuild the layers in a loop.
  const rulerLayers = useMemo((): Layer[] => {
    if (!options) return [];
    const strokeColor = toDeckColor(options.strokeColor);
    const previewColor: Color = [
      strokeColor[0],
      strokeColor[1],
      strokeColor[2],
      Math.round((strokeColor[3] ?? 255) * 0.55),
    ];
    const isArea = options.type === "area";
    const coordinates = points.map((point) => point.coordinate);
    const drawingPreview = preview && !finished ? preview.coordinate : null;
    const ring = isArea && drawingPreview ? [...coordinates, drawingPreview] : coordinates;
    const mainPath = isArea && finished && coordinates.length >= 3
      ? [...coordinates, coordinates[0]]
      : coordinates;
    let previewPath: RulerPoint[][] = [];
    if (drawingPreview && coordinates.length > 0) {
      const last = coordinates[coordinates.length - 1];
      previewPath = isArea && coordinates.length >= 2
        ? [[last, drawingPreview], [drawingPreview, coordinates[0]]]
        : [[last, drawingPreview]];
    }
    const areaLabel: AreaLabel[] = isArea && ring.length >= 3 ? [{ position: areaLabelPosition(ring) }] : [];
    const labelImage = areaLabel.length > 0
      ? renderLabelImage(formatArea(calculatePolygonArea(ring), options.precision), options.fontSize, options.fontColor)
      : null;
    const meshPreviewColor = toDeckColor("#CBD300");
    const activeMeshTarget = meshMeasurement ? meshTarget : null;
    const target = activeMeshTarget || pointCloudTarget ? undefined : preview?.coordinate;
    const floor: RulerPoint | null = target && !(meshMeasurement && meshSurface)
      ? [target[0], target[1], map?.queryTerrainElevation({ lng: target[0], lat: target[1] }) ?? 0]
      : null;
    const showFloor = target && floor && Math.abs(target[2] - floor[2]) > 0.25;

    return [
      new PathLayer<RulerPoint[]>({
        ...overlayProps,
        id: "mapbender-ruler-path",
        data: mainPath.length > 1 ? [mainPath] : [],
        getPath: (datum) => datum,
        getColor: strokeColor,
        getWidth: finished ? options.strokeWidth : options.strokeWidthWhileDrawing,
        widthUnits: "pixels",
        billboard: true,
        jointRounded: true,
        capRounded: true,
      }),
      new PathLayer<RulerPoint[]>({
        ...overlayProps,
        id: "mapbender-ruler-preview-path",
        data: previewPath,
        getPath: (datum) => datum,
        getColor: previewColor,
        getWidth: options.strokeWidthWhileDrawing,
        widthUnits: "pixels",
        billboard: true,
        jointRounded: true,
        capRounded: true,
      }),
      new SolidPolygonLayer<RulerPoint[]>({
        ...overlayProps,
        id: "mapbender-ruler-area",
        data: isArea && ring.length >= 3 ? [ring] : [],
        getPolygon: (datum) => datum,
        getFillColor: toDeckColor(options.fillColor),
        _full3d: true,
      }),
      new PathLayer<RulerPoint[]>({
        ...overlayProps,
        id: "mapbender-ruler-preview-guide",
        data: showFloor ? [[floor, target]] : [],
        getPath: (datum) => datum,
        getColor: previewColor,
        getWidth: 2,
        widthUnits: "pixels",
        billboard: true,
        jointRounded: true,
        capRounded: true,
        extensions: [new PathStyleExtension({ dash: true })],
        ...previewDashProps,
      }),
      new ScreenSizedScatterplotLayer<RulerPoint>({
        ...overlayProps,
        id: "mapbender-ruler-preview-floor",
        data: showFloor ? [floor] : [],
        getPosition: (datum) => datum,
        getRadius: 7,
        getLineColor: previewColor,
        lineWidthMinPixels: 2,
        lineWidthMaxPixels: 2,
        lineWidthUnits: "pixels",
        stroked: true,
        filled: false,
        billboard: true,
        radiusUnits: "pixels",
      }),
      new ScreenSizedScatterplotLayer<RulerPoint>({
        ...overlayProps,
        id: "mapbender-ruler-preview-target",
        data: target ? [target] : [],
        getPosition: (datum) => datum,
        getRadius: 6,
        getLineColor: previewColor,
        lineWidthMinPixels: 2,
        lineWidthMaxPixels: 2,
        lineWidthUnits: "pixels",
        stroked: true,
        filled: false,
        billboard: true,
        radiusUnits: "pixels",
      }),
      new PointCloudLayer<RulerPoint>({
        ...overlayProps,
        ...pointCloudTarget,
        id: "mapbender-ruler-pointcloud-target",
        data: pointCloudTarget && drawingPreview ? [drawingPreview] : [],
        getPosition: (datum) => datum,
        getColor: strokeColor,
        material: false,
      }),
      new PathLayer<RulerPoint[]>({
        ...meshPreviewProps,
        id: "mapbender-ruler-mesh-edge",
        data: activeMeshTarget ? [activeMeshTarget.edge] : [],
        getPath: (datum) => datum,
        getColor: meshPreviewColor,
        getWidth: 4,
        widthUnits: "pixels",
        billboard: true,
        jointRounded: true,
        capRounded: true,
        extensions: [new PathStyleExtension({ dash: true })]
      }),
      new ScreenSizedScatterplotLayer<RulerPoint>({
        ...meshPreviewProps,
        id: "mapbender-ruler-mesh-target",
        data: activeMeshTarget ? [activeMeshTarget.coordinate] : [],
        getPosition: (datum) => datum,
        getRadius: activeMeshTarget?.vertex ? 10 : 8,
        getLineColor: meshPreviewColor,
        stroked: true,
        filled: false,
        lineWidthMinPixels: 3,
        lineWidthMaxPixels: 3,
        lineWidthUnits: "pixels",
        radiusUnits: "pixels",
        billboard: true,
      }),
      ...(labelImage ? [new ScreenSizedIconLayer<AreaLabel>({
        ...overlayProps,
        id: "mapbender-ruler-area-label",
        data: areaLabel,
        // deck.gl converts canvas atlases to textures at runtime; its typings only list string | Texture.
        iconAtlas: labelImage.canvas as unknown as Texture,
        iconMapping: { label: { x: 0, y: 0, width: labelImage.width, height: labelImage.height, mask: false } },
        getIcon: () => "label",
        getPosition: (datum) => datum.position,
        getSize: labelImage.cssHeight,
        sizeUnits: "pixels",
        billboard: true,
        alphaCutoff: 0,
        textureParameters: { minFilter: "nearest", magFilter: "nearest", mipmapFilter: "none" },
      })] : []),
    ];
  }, [finished, map, options, points, preview, meshMeasurement, meshSurface, meshTarget, pointCloudTarget]);

  useEffect(() => {
    if (rulerLayers.length === 0) return;
    setDeckGlLayerArray((layers) => [...layers, ...rulerLayers]);
    return () => {
      setDeckGlLayerArray((layers) => layers.filter((layer) => !rulerLayers.includes(layer)));
    };
  }, [rulerLayers, setDeckGlLayerArray]);

  return null;
}
