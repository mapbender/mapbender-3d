import type { Deck } from "@deck.gl/core";
import type { Device, Framebuffer } from "@luma.gl/core";
import type { MeshSnapTarget } from "./rulerPicking";

type ScreenPoint = { x: number; y: number };
type EdgeRange = {
  first: number;
  count: number;
  resolve: (index: number, screen: ScreenPoint) => MeshSnapTarget | undefined;
};
type EdgePickPass = {
  stage: "depth" | "edges";
  ranges: EdgeRange[];
  nextId: number;
};

const framebuffers = new WeakMap<Deck, Framebuffer>();
let activePass: EdgePickPass | null = null;

export function getMeshEdgePickPass() {
  return activePass;
}

export function registerMeshPickEdges(count: number, resolve: EdgeRange["resolve"]): number {
  if (!activePass || activePass.nextId + count > 0xffffff) return 0;
  const first = activePass.nextId;
  activePass.ranges.push({ first, count, resolve });
  activePass.nextId += count;
  return first;
}

export function releaseMeshEdgePicking(deck: Deck) {
  framebuffers.get(deck)?.destroy();
  framebuffers.delete(deck);
}

export function pickMeshEdge(deck: Deck, device: Device, layerIds: string[], screen: ScreenPoint): MeshSnapTarget | undefined {
  if (device.type !== "webgl" || activePass) return undefined;
  const [width, height] = device.getDefaultCanvasContext().getDrawingBufferSize();
  let framebuffer = framebuffers.get(deck);
  if (!framebuffer) {
    framebuffer = device.createFramebuffer({
      id: "ruler-mesh-edge-picking",
      width,
      height,
      colorAttachments: ["rgba8unorm"],
      depthStencilAttachment: "depth24plus",
    });
    framebuffers.set(deck, framebuffer);
  }
  framebuffer.resize({ width, height });
  const pass: EdgePickPass = { stage: "depth", ranges: [], nextId: 1 };
  activePass = pass;
  try {
    const layerFilter: NonNullable<Parameters<Deck["_drawLayers"]>[1]>["layerFilter"] = ({ layer }) => {
      let owner = layer;
      while (owner.parent) owner = owner.parent;
      return layerIds.includes(owner.id) && (layer.isComposite ||
        (layer.constructor as { layerName?: string }).layerName === "MeasurementScenegraphLayer");
    };
    deck._drawLayers("ruler mesh depth", {
      target: framebuffer,
      pass: "ruler-mesh-depth",
      layerFilter,
      effects: [],
      clearCanvas: true,
    });
    pass.stage = "edges";
    deck._drawLayers("ruler mesh edges", {
      target: framebuffer,
      pass: "ruler-mesh-edges",
      layerFilter,
      effects: [],
      clearCanvas: false,
    });
    const scaleX = width / deck.width;
    const scaleY = height / deck.height;
    const centerX = screen.x * scaleX;
    const centerY = height - screen.y * scaleY;
    const left = Math.max(0, Math.floor(centerX - 16 * scaleX));
    const bottom = Math.max(0, Math.floor(centerY - 16 * scaleY));
    const readWidth = Math.max(0, Math.min(width, Math.ceil(centerX + 16 * scaleX)) - left);
    const readHeight = Math.max(0, Math.min(height, Math.ceil(centerY + 16 * scaleY)) - bottom);
    if (!readWidth || !readHeight) return undefined;
    const pixels = device.readPixelsToArrayWebGL(framebuffer, {
      sourceX: left,
      sourceY: bottom,
      sourceWidth: readWidth,
      sourceHeight: readHeight,
    });
    let nearest = 16;
    let selectedId = 0;
    for (let row = 0; row < readHeight; row++) {
      for (let column = 0; column < readWidth; column++) {
        const offset = (row * readWidth + column) * 4;
        const id = pixels[offset] + pixels[offset + 1] * 256 + pixels[offset + 2] * 65536;
        if (!id) continue;
        const distance = Math.hypot((left + column + 0.5 - centerX) / scaleX, (bottom + row + 0.5 - centerY) / scaleY);
        if (distance > nearest) continue;
        nearest = distance;
        selectedId = id;
      }
    }
    const range = pass.ranges.find(entry => selectedId >= entry.first && selectedId < entry.first + entry.count);
    return range?.resolve(selectedId - range.first, screen);
  } finally {
    activePass = null;
  }
}
