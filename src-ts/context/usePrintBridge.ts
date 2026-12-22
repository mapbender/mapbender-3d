import { useEffect, useRef, useState } from "react";
import type { Map } from "maplibre-gl";
import {
  MESSAGE_TYPES,
  type PrintPreviewChangedPayload,
  type PrintPreviewSettings,
  type Wgs84Coordinate,
} from "./messageProtocol";
import { useMessage, usePostMessage } from "./MessageContext";
import { capturePrintImage } from "../utils/capturePrintImage";
import {
  calculatePrintFrameLayout,
  type PrintFrameLayout,
} from "../utils/printFrameGeometry";

type ScreenPoint = [number, number];

function getMapViewCenter(map: Map): ScreenPoint {
  const point = map.project(map.getCenter());
  return [point.x, point.y];
}

function projectCenter(map: Map, center: Wgs84Coordinate): ScreenPoint {
  const point = map.project(center);
  return [point.x, point.y];
}

function isValidCenter(value: unknown): value is Wgs84Coordinate {
  return Array.isArray(value) && value.length === 2 && value.every((number) => Number.isFinite(number));
}

function isValidSettings(value: PrintPreviewSettings): boolean {
  return typeof value?.template === "string" && value.template.length > 0 &&
    [value.width, value.height, value.scale, value.quality, value.rotation]
      .every((number) => Number.isFinite(number)) &&
    value.width > 0 && value.height > 0 && value.scale > 0 && value.quality > 0;
}

export default function usePrintBridge(map: Map | undefined) {
  const post = usePostMessage();
  const [settings, setSettings] = useState<PrintPreviewSettings | null>(null);
  const [layout, setLayout] = useState<PrintFrameLayout | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [draggedRotation, setDraggedRotation] = useState<{ rotation: number } | null>(null);
  const centerRef = useRef<ScreenPoint | null>(null);
  const pendingGeoCenter = useRef<Wgs84Coordinate | null>(null);
  const captureInProgress = useRef(false);

  const postPreviewChanged = (nextLayout: PrintFrameLayout, nextSettings: PrintPreviewSettings) => {
    if (!map) return;
    const center = map.unproject([nextLayout.x, nextLayout.y]);
    const payload: PrintPreviewChangedPayload = {
      center: [center.lng, center.lat],
      scale: nextSettings.scale,
      rotation: nextSettings.rotation,
      exceedsViewport: nextLayout.exceedsViewport,
    };
    post(MESSAGE_TYPES.PRINT_PREVIEW_CHANGED, payload);
  };

  const setFrameCenter = (nextCenter: ScreenPoint) => {
    if (!map || !settings) return;
    centerRef.current = nextCenter;
    const nextLayout = calculatePrintFrameLayout(map, settings, nextCenter);
    centerRef.current = [nextLayout.x, nextLayout.y];
    setLayout(nextLayout);
    postPreviewChanged(nextLayout, settings);
  };

  const setFrameRotation = (rotation: number) => {
    if (!map || !settings) return;
    const normalizedRotation = ((rotation + 180) % 360 + 360) % 360 - 180;
    const nextSettings = { ...settings, rotation: normalizedRotation };
    const center = centerRef.current ?? getMapViewCenter(map);
    const nextLayout = calculatePrintFrameLayout(map, nextSettings, center);
    centerRef.current = [nextLayout.x, nextLayout.y];
    setSettings(nextSettings);
    setDraggedRotation({ rotation: normalizedRotation });
    setLayout(nextLayout);
    postPreviewChanged(nextLayout, nextSettings);
  };

  useMessage(MESSAGE_TYPES.PRINT_PREVIEW_UPDATE, (payload) => {
    if (!isValidSettings(payload)) return;
    const { center, ...nextSettings } = payload;
    setSettings(nextSettings);
    if (!map) {
      pendingGeoCenter.current = isValidCenter(center) ? center : null;
      return;
    }
    const nextCenter = isValidCenter(center)
      ? projectCenter(map, center)
      : centerRef.current ?? getMapViewCenter(map);
    centerRef.current = nextCenter;
    const nextLayout = calculatePrintFrameLayout(map, nextSettings, nextCenter);
    centerRef.current = [nextLayout.x, nextLayout.y];
    setLayout(nextLayout);
    postPreviewChanged(nextLayout, nextSettings);
  });

  useMessage(MESSAGE_TYPES.PRINT_PREVIEW_END, () => {
    centerRef.current = null;
    pendingGeoCenter.current = null;
    setSettings(null);
    setLayout(null);
  });

  useMessage(MESSAGE_TYPES.PRINT_REQUEST, async ({ requestId }) => {
    if (!requestId || !map || !settings || !layout) {
      post(MESSAGE_TYPES.PRINT_ERROR, {
        requestId: requestId || "",
        message: "No active print preview is available.",
      });
      return;
    }
    if (captureInProgress.current) {
      post(MESSAGE_TYPES.PRINT_ERROR, { requestId, message: "A print capture is already in progress." });
      return;
    }

    captureInProgress.current = true;
    setIsCapturing(true);
    setCapturedImage(null);
    try {
      const result = await capturePrintImage(map, layout, settings);
      setCapturedImage(result.image);
      post(MESSAGE_TYPES.PRINT_RESULT, { requestId, ...result });
    } catch (error) {
      post(MESSAGE_TYPES.PRINT_ERROR, {
        requestId,
        message: error instanceof Error ? error.message : "The 3D print capture failed.",
      });
    } finally {
      captureInProgress.current = false;
      setIsCapturing(false);
    }
  });

  useEffect(() => {
    if (!map || !settings || layout) return;
    const center = pendingGeoCenter.current
      ? projectCenter(map, pendingGeoCenter.current)
      : centerRef.current ?? getMapViewCenter(map);
    pendingGeoCenter.current = null;
    const nextLayout = calculatePrintFrameLayout(map, settings, center);
    centerRef.current = [nextLayout.x, nextLayout.y];
    setLayout(nextLayout);
    postPreviewChanged(nextLayout, settings);
  }, [map, settings, layout]);

  useEffect(() => {
    if (!map || !settings || !layout) return;
    const updateLayout = (report: boolean) => {
      const next = calculatePrintFrameLayout(map, settings, centerRef.current ?? [layout.x, layout.y]);
      centerRef.current = [next.x, next.y];
      setLayout(next);
      if (report) postPreviewChanged(next, settings);
    };
    const onMove = () => updateLayout(false);
    const onMoveEnd = () => updateLayout(true);
    const onResize = () => updateLayout(true);
    map.on("move", onMove);
    map.on("moveend", onMoveEnd);
    map.on("resize", onResize);
    return () => {
      map.off("move", onMove);
      map.off("moveend", onMoveEnd);
      map.off("resize", onResize);
    };
  }, [map, settings, layout?.width, layout?.height]);

  return { settings, layout, isCapturing, capturedImage, draggedRotation, setFrameCenter, setFrameRotation };
}
