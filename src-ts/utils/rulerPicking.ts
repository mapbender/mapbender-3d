import type { PickingInfo, Viewport } from "@deck.gl/core";
import type { RulerPoint } from "./rulerGeometry";

export type MeshSnapTarget = {
  coordinate: RulerPoint;
  edge: [RulerPoint, RulerPoint];
  vertex: boolean;
  distance: number;
  depth: number;
};

const VERTEX_RADIUS_PX = 8;
const EDGE_RADIUS_PX = 16;
const DEPTH_TOLERANCE_METERS = 0.02;
const RELATIVE_DEPTH_TOLERANCE = 0.001;

export function getMeshSnapDepthTolerance(cameraDistance: number, verticalUnitsPerMeter: number): number {
  return Math.max(verticalUnitsPerMeter * DEPTH_TOLERANCE_METERS, cameraDistance * RELATIVE_DEPTH_TOLERANCE);
}

export function compareSnapTargets(a: MeshSnapTarget, b: MeshSnapTarget): number {
  const depthTolerance = Math.max(0.01, Math.min(a.depth, b.depth) * 0.001);
  if (Math.abs(a.depth - b.depth) > depthTolerance) return a.depth - b.depth;
  return a.vertex === b.vertex ? a.distance - b.distance : a.vertex ? -1 : 1;
}

export function findMeshEdgeSnaps(
  vertices: number[][],
  indices: ArrayLike<number> | undefined,
  viewport: Viewport,
  screen: { x: number; y: number },
): MeshSnapTarget[] {
  const matrix = viewport.pixelProjectionMatrix;
  const clip = vertices.map(([positionX, positionY, positionZ]) => [
    matrix[0] * positionX + matrix[4] * positionY + matrix[8] * positionZ + matrix[12],
    matrix[1] * positionX + matrix[5] * positionY + matrix[9] * positionZ + matrix[13],
    matrix[3] * positionX + matrix[7] * positionY + matrix[11] * positionZ + matrix[15],
    matrix[2] * positionX + matrix[6] * positionY + matrix[10] * positionZ + matrix[14],
  ]);
  const candidates: MeshSnapTarget[] = [];
  const seen = new Set<string>();
  const count = indices?.length ?? vertices.length;
  for (let triangle = 0; triangle + 2 < count; triangle += 3) {
    for (let edge = 0; edge < 3; edge++) {
      const a = indices?.[triangle + edge] ?? triangle + edge;
      const b = indices?.[triangle + (edge + 1) % 3] ?? triangle + (edge + 1) % 3;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (seen.has(key) || !clip[a] || !clip[b]) continue;
      seen.add(key);
      const startNear = clip[a][3] + clip[a][2];
      const endNear = clip[b][3] + clip[b][2];
      if (startNear < 0 && endNear < 0) continue;
      const along = (t: number) => ({
        common: vertices[a].map((value, axis) => value + (vertices[b][axis] - value) * t),
        clip: clip[a].map((value, axis) => value + (clip[b][axis] - value) * t),
      });
      const tStart = startNear < 0 ? startNear / (startNear - endNear) : 0;
      const tEnd = endNear < 0 ? startNear / (startNear - endNear) : 1;
      const start = along(tStart);
      const end = along(tEnd);
      const startScreen = [start.clip[0] / start.clip[2], start.clip[1] / start.clip[2]];
      const endScreen = [end.clip[0] / end.clip[2], end.clip[1] / end.clip[2]];
      const deltaX = endScreen[0] - startScreen[0];
      const deltaY = endScreen[1] - startScreen[1];
      const lengthSquared = deltaX * deltaX + deltaY * deltaY;
      if (!(lengthSquared > 0)) continue;
      const startDistance = tStart === 0 ? Math.hypot(screen.x - startScreen[0], screen.y - startScreen[1]) : Infinity;
      const endDistance = tEnd === 1 ? Math.hypot(screen.x - endScreen[0], screen.y - endScreen[1]) : Infinity;
      const vertex = Math.min(startDistance, endDistance) <= VERTEX_RADIUS_PX;
      const fraction = vertex
        ? startDistance <= endDistance ? 0 : 1
        : Math.max(0, Math.min(1, ((screen.x - startScreen[0]) * deltaX + (screen.y - startScreen[1]) * deltaY) / lengthSquared));
      const distance = Math.hypot(startScreen[0] + deltaX * fraction - screen.x, startScreen[1] + deltaY * fraction - screen.y);
      if (distance > EDGE_RADIUS_PX) continue;
      const perspectiveFraction = fraction * start.clip[2] / ((1 - fraction) * end.clip[2] + fraction * start.clip[2]);
      const common = start.common.map((value, axis) => value + (end.common[axis] - value) * perspectiveFraction);
      const coordinate = viewport.unprojectPosition(common);
      if (!coordinate.every(Number.isFinite)) continue;
      const depth = start.clip[2] + (end.clip[2] - start.clip[2]) * perspectiveFraction;
      candidates.push({
        coordinate,
        edge: [viewport.unprojectPosition(start.common), viewport.unprojectPosition(end.common)],
        vertex,
        distance,
        depth,
      });
    }
  }
  return candidates.sort(compareSnapTargets);
}

type PointCloudTile = {
  content?: {
    attributes?: {
      positions?: ArrayLike<number> | { value: ArrayLike<number>; size: number };
    };
  };
};

export function getPointCloudCoordinate(picked: PickingInfo<PointCloudTile>): number[] | undefined {
  const { sourceLayer, viewport, index } = picked;
  const positions = picked.object?.content?.attributes?.positions;
  if (!picked.picked || !sourceLayer || !viewport || !positions || index < 0) {
    return undefined;
  }
  const { value, size } = "value" in positions ? positions : { value: positions, size: 3 };
  if (size < 3) return undefined;
  const offset = index * size;
  const position = Array.from({ length: 3 }, (_, axis) => value[offset + axis]);
  if (!position.every(Number.isFinite)) return undefined;
  const common = sourceLayer.projectPosition(position, { viewport, autoOffset: false });
  const coordinate = viewport.unprojectPosition(common);
  return coordinate.every(Number.isFinite) ? coordinate : undefined;
}
