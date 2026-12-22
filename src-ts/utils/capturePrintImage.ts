import type { Map } from "maplibre-gl";
import type { PrintPreviewSettings } from "../context/messageProtocol";
import type { PrintFrameLayout } from "./printFrameGeometry";

const RENDER_TIMEOUT_MS = 10_000;
// Slow or hanging sources (e.g. a WMS) keep isStyleLoaded() false; capture what is there after this.
const SOURCE_LOAD_GRACE_MS = 5_000;
const FRAMES_BEFORE_CAPTURE = 3;
// MapLibre's default canvas limit (4096) is too small for high-DPI prints; the GPU still clamps further.
export const MAX_CANVAS_SIZE = 16384;
// Chrome refuses WebGL drawing buffers above ~2^25 pixels and silently shrinks them.
const MAX_CANVAS_AREA = 32_000_000;

export type CapturedPrintImage = {
  image: string;
  width: number;
  height: number;
  dpi: number;
};

export type PrintResolution = {
  /** Drawing-buffer pixels per CSS pixel needed to reach the requested DPI, limited by the canvas caps. */
  pixelRatio: number;
  /** DPI that can actually be delivered for the current view. */
  dpi: number;
  limited: boolean;
};

export function getPrintResolution(
  map: Map,
  layout: PrintFrameLayout,
  settings: PrintPreviewSettings,
): PrintResolution {
  const { clientWidth, clientHeight } = map.getContainer();
  const paperWidthPx = (settings.width * 1000 * settings.quality) / 25.4;
  const wantedRatio = paperWidthPx / layout.width;
  const maxRatio = Math.min(
    MAX_CANVAS_SIZE / clientWidth,
    MAX_CANVAS_SIZE / clientHeight,
    Math.sqrt(MAX_CANVAS_AREA / (clientWidth * clientHeight)),
  );
  const pixelRatio = Math.min(wantedRatio, maxRatio);
  return {
    pixelRatio,
    dpi: (layout.width * pixelRatio * 25.4) / (settings.width * 1000),
    limited: wantedRatio > maxRatio,
  };
}

type DeckLike = {
  device?: { getDefaultCanvasContext?: () => { setDrawingBufferSize(width: number, height: number): void } };
};

// luma.gl only re-reads the canvas size on CSS resizes, so deck.gl keeps drawing at the old size
// after MapLibre changes its pixel ratio. The MapboxOverlay stores its Deck instance as `map.__deck`.
function setPixelRatio(map: Map, pixelRatio: number) {
  map.setPixelRatio(pixelRatio);
  const canvas = map.getCanvas();
  const deck = (map as unknown as { __deck?: DeckLike | null }).__deck;
  deck?.device?.getDefaultCanvasContext?.().setDrawingBufferSize(canvas.width, canvas.height);
}

function waitForRender(map: Map): Promise<void> {
  return new Promise((resolve, reject) => {
    let frames = 0;
    const start = performance.now();
    const cleanup = () => {
      window.clearTimeout(timeout);
      map.off("render", onRender);
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("The 3D map did not render a frame before the print timeout."));
    }, RENDER_TIMEOUT_MS);

    const onRender = () => {
      frames += 1;
      const sourcesReady = map.isStyleLoaded() || performance.now() - start > SOURCE_LOAD_GRACE_MS;
      if (frames < FRAMES_BEFORE_CAPTURE || !sourcesReady) {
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

export async function capturePrintImage(
  map: Map,
  layout: PrintFrameLayout,
  settings: PrintPreviewSettings,
): Promise<CapturedPrintImage> {
  if (!(layout.width > 0 && layout.height > 0)) {
    throw new Error("The requested print frame has invalid dimensions.");
  }
  const { clientWidth, clientHeight } = map.getContainer();
  if (clientWidth === 0 || clientHeight === 0) {
    throw new Error("The 3D view is not visible.");
  }

  const originalPixelRatio = map.getPixelRatio();
  const target = getPrintResolution(map, layout, settings);
  const renderRatio = Math.max(target.pixelRatio, originalPixelRatio);

  try {
    if (renderRatio !== originalPixelRatio) setPixelRatio(map, renderRatio);
    await waitForRender(map);

    const source = map.getCanvas();

    const outputRatio = Math.min(target.pixelRatio, source.width / clientWidth);
    const width = Math.max(1, Math.round(layout.width * outputRatio));
    const height = Math.max(1, Math.round(layout.height * outputRatio));
    const output = document.createElement("canvas");
    output.width = width;
    output.height = height;
    const context = output.getContext("2d");
    if (!context) throw new Error("Could not create the print image canvas.");

    // JPEG has no alpha: transparent map areas would otherwise turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.translate(width / 2, height / 2);
    context.scale(width / layout.width, height / layout.height);
    context.rotate((-settings.rotation * Math.PI) / 180);
    context.drawImage(source, -layout.x, -layout.y, clientWidth, clientHeight);

    const image = output.toDataURL("image/jpeg", 0.92);
    if (!image.startsWith("data:image/jpeg")) {
      throw new Error("The print image is too large for the browser. Reduce the print DPI or paper size.");
    }
    return { image, width, height, dpi: (width * 25.4) / (settings.width * 1000) };
  } finally {
    if (map.getPixelRatio() !== originalPixelRatio) {
      setPixelRatio(map, originalPixelRatio);
      map.triggerRepaint();
    }
  }
}
