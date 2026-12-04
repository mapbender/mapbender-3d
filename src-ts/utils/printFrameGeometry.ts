import type { Map } from "maplibre-gl";
import type { PrintPreviewSettings } from "../context/messageProtocol";

export type PrintFrameLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  boundsWidth: number;
  boundsHeight: number;
  exceedsViewport: boolean;
};

export function calculatePrintFrameLayout(
  map: Map,
  settings: PrintPreviewSettings,
  center: [number, number],
): PrintFrameLayout {
  const { clientWidth: viewportWidth, clientHeight: viewportHeight } = map.getContainer();
  const safeWidth = Math.max(1, viewportWidth - 32);
  const safeHeight = Math.max(1, viewportHeight - 32);
  const centerLocation = map.unproject([center[0], center[1]]);
  const adjacentLocation = map.unproject([center[0] + 1, center[1]]);
  const metersPerPixel = Math.max(0.001, centerLocation.distanceTo(adjacentLocation));
  const width = Math.max(1, settings.width * settings.scale / metersPerPixel);
  const height = Math.max(1, settings.height * settings.scale / metersPerPixel);
  const radians = (settings.rotation * Math.PI) / 180;
  const rotatedWidth = Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
  const rotatedHeight = Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
  const fitScale = Math.min(1, safeWidth / rotatedWidth, safeHeight / rotatedHeight);
  const fittedWidth = width * fitScale;
  const fittedHeight = height * fitScale;
  const fittedRotatedWidth = rotatedWidth * fitScale;
  const fittedRotatedHeight = rotatedHeight * fitScale;
  const x = Math.min(
    viewportWidth - fittedRotatedWidth / 2,
    Math.max(fittedRotatedWidth / 2, center[0]),
  );
  const y = Math.min(
    viewportHeight - fittedRotatedHeight / 2,
    Math.max(fittedRotatedHeight / 2, center[1]),
  );

  return {
    x,
    y,
    width: fittedWidth,
    height: fittedHeight,
    boundsWidth: fittedRotatedWidth,
    boundsHeight: fittedRotatedHeight,
    exceedsViewport: fitScale < 1,
  };
}
