import type { Viewport } from "@deck.gl/core";
import { Ellipsoid } from "@math.gl/geospatial";

export type RulerPoint = [longitude: number, latitude: number, height: number];
type LocalRulerPoint = readonly [east: number, north: number, up: number];

export type RulerSegmentMeasurement = {
  distance3d: number;
  horizontal: number;
  deltaHeight: number;
};

export type RulerLineMeasurement = {
  segments: RulerSegmentMeasurement[];
  total3d: number;
  totalHorizontal: number;
};

export function getVerticalRulerPoint(
  viewport: Viewport,
  anchor: RulerPoint,
  screen: { x: number; y: number },
): RulerPoint {
  const base = viewport.project(anchor);
  const raised = viewport.project([anchor[0], anchor[1], anchor[2] + 1]);
  const verticalX = raised[0] - base[0];
  const verticalY = raised[1] - base[1];
  const verticalLengthSquared = verticalX * verticalX + verticalY * verticalY;
  if (verticalLengthSquared < 1e-12) return [...anchor];

  const offset = ((screen.x - base[0]) * verticalX + (screen.y - base[1]) * verticalY)
    / verticalLengthSquared;
  const screenX = base[0] + offset * verticalX;
  const screenY = base[1] + offset * verticalY;
  const near = viewport.projectPosition(viewport.unproject([screenX, screenY, -1]));
  const far = viewport.projectPosition(viewport.unproject([screenX, screenY, 1]));
  const origin = viewport.projectPosition(anchor);
  const directionX = far[0] - near[0];
  const directionY = far[1] - near[1];
  const horizontalLengthSquared = directionX * directionX + directionY * directionY;
  if (horizontalLengthSquared < 1e-20) return [...anchor];

  const distance = ((origin[0] - near[0]) * directionX + (origin[1] - near[1]) * directionY)
    / horizontalLengthSquared;
  const height = viewport.unprojectPosition([
    origin[0], origin[1], near[2] + distance * (far[2] - near[2]),
  ])[2];
  return [anchor[0], anchor[1], Number.isFinite(height) ? height : anchor[2]];
}

function dot(left: LocalRulerPoint, right: LocalRulerPoint): number {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function getLocalFrame(point: RulerPoint) {
  const origin = Ellipsoid.WGS84.cartographicToCartesian(point);
  const longitudeRadians = (point[0] * Math.PI) / 180;
  const east: LocalRulerPoint = [-Math.sin(longitudeRadians), Math.cos(longitudeRadians), 0];
  const normal = Ellipsoid.WGS84.geodeticSurfaceNormalCartographic([point[0], point[1], 0]);
  const up: LocalRulerPoint = [normal[0], normal[1], normal[2]];
  const north: LocalRulerPoint = [
    up[1] * east[2] - up[2] * east[1],
    up[2] * east[0] - up[0] * east[2],
    up[0] * east[1] - up[1] * east[0],
  ];
  return { origin, east, north, up };
}

function toLocalEnu(points: readonly RulerPoint[]): LocalRulerPoint[] {
  if (points.length === 0) return [];
  const { origin, east, north, up } = getLocalFrame(points[0]);

  return points.map((point) => {
    const position = Ellipsoid.WGS84.cartographicToCartesian(point);
    const offset: LocalRulerPoint = [
      position[0] - origin[0],
      position[1] - origin[1],
      position[2] - origin[2],
    ];
    return [dot(offset, east), dot(offset, north), dot(offset, up)];
  });
}

export function measureLine(points: readonly RulerPoint[]): RulerLineMeasurement {
  const localPoints = toLocalEnu(points);
  const segments = localPoints.slice(1).map((point, index): RulerSegmentMeasurement => {
    const previous = localPoints[index];
    const eastDelta = point[0] - previous[0];
    const northDelta = point[1] - previous[1];
    const upDelta = point[2] - previous[2];
    return {
      distance3d: Math.hypot(eastDelta, northDelta, upDelta),
      horizontal: Math.hypot(eastDelta, northDelta),
      deltaHeight: points[index + 1][2] - points[index][2],
    };
  });

  return {
    segments,
    total3d: segments.reduce((total, segment) => total + segment.distance3d, 0),
    totalHorizontal: segments.reduce((total, segment) => total + segment.horizontal, 0),
  };
}

export function calculatePolygonArea(points: readonly RulerPoint[]): number {
  if (points.length < 3) return 0;
  const localPoints = toLocalEnu(points);
  let normalX = 0;
  let normalY = 0;
  let normalZ = 0;

  localPoints.forEach((point, index) => {
    const next = localPoints[(index + 1) % localPoints.length];
    normalX += (point[1] - next[1]) * (point[2] + next[2]);
    normalY += (point[2] - next[2]) * (point[0] + next[0]);
    normalZ += (point[0] - next[0]) * (point[1] + next[1]);
  });

  return Math.hypot(normalX, normalY, normalZ) / 2;
}
