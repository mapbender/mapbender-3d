import type { Map } from "maplibre-gl";
import type { PrintPreviewSettings } from "../context/messageProtocol";
import type { PrintFrameLayout } from "./printFrameGeometry";

const RENDER_TIMEOUT_MS = 10_000;
// The 3D map repaints continuously, so wait for a few fresh frames instead of a quiet period.
const FRAMES_BEFORE_CAPTURE = 3;

export type CapturedPrintImage = {
  image: string;
  width: number;
  height: number;
  dpi: number;
};

function waitForRender(map: Map): Promise<void> {
  return new Promise((resolve, reject) => {
    let frames = 0;
    const cleanup = () => {
      window.clearTimeout(timeout);
      map.off("render", onRender);
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("The 3D map did not render a frame before the print timeout."));
    }, RENDER_TIMEOUT_MS);

    const onRender = () => {
      if (!map.isStyleLoaded()) return;
      frames += 1;
      if (frames < FRAMES_BEFORE_CAPTURE) {
        map.triggerRepaint();
        return;
      }
      cleanup();
      resolve();
    };
    map.on("render", onRender);
    map.triggerRepaint();
  });
}

// Screen resolution only: deck.gl ignores MapLibre's pixel-ratio override, so upscaling misaligns the 3D tiles.
export async function capturePrintImage(
  map: Map,
  layout: PrintFrameLayout,
  settings: PrintPreviewSettings,
): Promise<CapturedPrintImage> {
  if (!(layout.width > 0 && layout.height > 0)) {
    throw new Error("The requested print frame has invalid dimensions.");
  }
  if (map.getContainer().clientWidth === 0) {
    throw new Error("The 3D view is not visible.");
  }

  await waitForRender(map);

  const source = map.getCanvas();
  const pixelRatio = source.width / map.getContainer().clientWidth;
  const width = Math.max(1, Math.round(layout.width * pixelRatio));
  const height = Math.max(1, Math.round(layout.height * pixelRatio));
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const context = output.getContext("2d");
  if (!context) throw new Error("Could not create the print image canvas.");

  context.translate(width / 2, height / 2);
  context.rotate((-settings.rotation * Math.PI) / 180);
  context.drawImage(source, -layout.x * pixelRatio, -layout.y * pixelRatio);

  return {
    image: output.toDataURL("image/jpeg", 0.92),
    width,
    height,
    dpi: (width * 25.4) / (settings.width * 1000),
  };
}
