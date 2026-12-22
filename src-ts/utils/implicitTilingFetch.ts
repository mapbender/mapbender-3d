import { load } from "@loaders.gl/core";
import { Tile3DSubtreeLoader } from "@loaders.gl/3d-tiles";

// loaders.gl expands implicit tilesets eagerly (every subtree at parse time). This fetch wrapper instead
// rewrites them into virtual external tilesets, one per subtree, which loaders.gl loads on demand.

type Availability = { constant?: number; explicitBitstream?: ArrayLike<number> };
type Subtree = {
  tileAvailability: Availability;
  contentAvailability?: Availability | Availability[];
  childSubtreeAvailability: Availability;
};
type ImplicitTiling = {
  subdivisionScheme: "QUADTREE" | "OCTREE";
  subtreeLevels: number;
  availableLevels?: number;
  maximumLevel?: number;
  subtrees: { uri: string };
};
type BoundingVolume = { region?: number[]; box?: number[] };
type TileJson = {
  boundingVolume: BoundingVolume;
  geometricError: number;
  refine?: string;
  content?: { uri: string };
  children?: TileJson[];
  implicitTiling?: ImplicitTiling;
  extensions?: Record<string, unknown>;
};
type Coords = { level: number; x: number; y: number; z: number };
type Context = {
  id: number;
  baseUrl: string;
  rootQuery: string;
  implicit: ImplicitTiling;
  contentTemplate?: string;
  rootVolume: BoundingVolume;
  rootError: number;
  maxLevel: number;
  dims: 2 | 3;
};

const VIRTUAL_PREFIX = "https://implicit-tiling.invalid/";
const contexts = new Map<number, Context>();
let nextContextId = 0;

const fillTemplate = (template: string, { level, x, y, z }: Coords) =>
  template.replace(/{level}|{x}|{y}|{z}/g, (key) => String({ "{level}": level, "{x}": x, "{y}": y, "{z}": z }[key]));

const virtualUrl = (contextId: number, { level, x, y, z }: Coords) =>
  `${VIRTUAL_PREFIX}${contextId}/${level}_${x}_${y}_${z}.json`;

function isAvailable(availability: Availability | Availability[] | undefined, index: number): boolean {
  const av = Array.isArray(availability) ? availability[0] : availability;
  if (!av) return false;
  if (av.constant !== undefined) return av.constant === 1;
  const bits = av.explicitBitstream;
  return !!bits && ((bits[index >> 3] >> (index & 7)) & 1) === 1;
}

function volumeAt(ctx: Context, { level, x, y, z }: Coords): BoundingVolume {
  const n = 2 ** level;
  const { region, box } = ctx.rootVolume;
  if (region) {
    const [west, south, east, north, minH, maxH] = region;
    const dx = (east - west) / n;
    const dy = (north - south) / n;
    const dz = (maxH - minH) / n;
    const [bottom, top] = ctx.dims === 3 ? [minH + dz * z, minH + dz * (z + 1)] : [minH, maxH];
    return { region: [west + dx * x, south + dy * y, west + dx * (x + 1), south + dy * (y + 1), bottom, top] };
  }
  if (box) {
    const center = box.slice(0, 3);
    const axes = [box.slice(3, 6), box.slice(6, 9), box.slice(9, 12)];
    [x, y, z].slice(0, ctx.dims).forEach((index, axis) => {
      const offset = (2 * index + 1) / n - 1;
      for (let i = 0; i < 3; i++) {
        center[i] += axes[axis][i] * offset;
        axes[axis][i] /= n;
      }
    });
    return { box: [...center, ...axes.flat()] };
  }
  throw new Error("Implicit tiling: only region and box bounding volumes are supported.");
}

function buildTile(ctx: Context, subtree: Subtree, root: Coords, localLevel: number, local: Coords, morton: number): TileJson | null {
  const level = root.level + localLevel;
  if (level > ctx.maxLevel) return null;
  const coords = {
    level,
    x: (root.x << localLevel) + local.x,
    y: (root.y << localLevel) + local.y,
    z: (root.z << localLevel) + local.z,
  };
  const base = { boundingVolume: volumeAt(ctx, coords), geometricError: ctx.rootError / 2 ** level };

  if (localLevel === ctx.implicit.subtreeLevels) {
    if (!isAvailable(subtree.childSubtreeAvailability, morton)) return null;
    return { ...base, content: { uri: virtualUrl(ctx.id, coords) } };
  }

  const childCount = 2 ** ctx.dims;
  const index = (childCount ** localLevel - 1) / (childCount - 1) + morton;
  if (!isAvailable(subtree.tileAvailability, index)) return null;

  const children: TileJson[] = [];
  for (let c = 0; c < childCount; c++) {
    const child = buildTile(ctx, subtree, root, localLevel + 1, {
      level: 0,
      x: (local.x << 1) | (c & 1),
      y: (local.y << 1) | ((c >> 1) & 1),
      z: (local.z << 1) | ((c >> 2) & 1),
    }, (morton << ctx.dims) | c);
    if (child) children.push(child);
  }
  const hasContent = !!ctx.contentTemplate && isAvailable(subtree.contentAvailability, index);
  if (!hasContent && !children.length) return null;
  return {
    ...base,
    ...(hasContent ? { content: { uri: new URL(fillTemplate(ctx.contentTemplate!, coords), ctx.baseUrl).href } } : {}),
    children,
  };
}

async function buildSubtreeTileset(url: string, baseFetch: typeof fetch) {
  const match = /\/(\d+)\/(\d+)_(\d+)_(\d+)_(\d+)\.json$/.exec(url.split("?")[0]);
  const ctx = match && contexts.get(Number(match[1]));
  if (!match || !ctx) throw new Error(`Implicit tiling: unknown subtree ${url}`);
  const root = { level: +match[2], x: +match[3], y: +match[4], z: +match[5] };
  const subtreeUrl = new URL(fillTemplate(ctx.implicit.subtrees.uri, root), ctx.baseUrl).href;
  const subtree = (await load(subtreeUrl, Tile3DSubtreeLoader, { core: { fetch: baseFetch } })) as Subtree;
  const tile = buildTile(ctx, subtree, root, 0, { level: 0, x: 0, y: 0, z: 0 }, 0);
  const geometricError = ctx.rootError / 2 ** root.level;
  return {
    asset: { version: "1.1" },
    geometricError,
    root: tile ?? { boundingVolume: volumeAt(ctx, root), geometricError, children: [] },
  };
}

function rewriteImplicitRoot(json: { root: TileJson }, url: string) {
  const { implicitTiling, content, extensions, ...root } = json.root;
  const { "3DTILES_implicit_tiling": extImplicit, ...otherExtensions } = extensions ?? {};
  const implicit = implicitTiling ?? (extImplicit as ImplicitTiling | undefined);
  if (!implicit) return null;
  const ctx: Context = {
    id: nextContextId++,
    baseUrl: url,
    rootQuery: new URL(url).searchParams.toString(),
    implicit,
    contentTemplate: content?.uri,
    rootVolume: root.boundingVolume,
    rootError: root.geometricError,
    maxLevel: implicit.availableLevels !== undefined ? implicit.availableLevels - 1 : implicit.maximumLevel ?? 0,
    dims: implicit.subdivisionScheme === "OCTREE" ? 3 : 2,
  };
  contexts.set(ctx.id, ctx);
  return {
    ...json,
    root: {
      ...root,
      ...(extensions ? { extensions: otherExtensions } : {}),
      content: { uri: virtualUrl(ctx.id, { level: 0, x: 0, y: 0, z: 0 }) },
    },
  };
}

function jsonResponse(body: unknown, url: string): Response {
  const response = new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  // loaders.gl derives the tileset basePath from response.url, which synthetic responses lack.
  Object.defineProperty(response, "url", { value: url });
  return response;
}

// loaders.gl appends the root tileset query (e.g. "?f=json") to every tile URL; servers may reject that.
function stripRootQuery(url: string): string {
  for (const ctx of contexts.values()) {
    if (!ctx.rootQuery || url === ctx.baseUrl || !url.startsWith(new URL(ctx.baseUrl).origin)) continue;
    for (const separator of ["?", "&"]) {
      if (url.endsWith(separator + ctx.rootQuery)) return url.slice(0, -(ctx.rootQuery.length + 1));
    }
  }
  return url;
}

export function withImplicitTiling(baseFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = stripRootQuery(input instanceof Request ? input.url : String(input));
    if (url.startsWith(VIRTUAL_PREFIX)) return jsonResponse(await buildSubtreeTileset(url, baseFetch), url);

    const response = await baseFetch(input instanceof Request ? new Request(url, input) : url, init);
    if (!response.ok || !response.headers.get("Content-Type")?.includes("json")) return response;
    const json = await response.clone().json().catch(() => null);
    const rewritten = json?.root ? rewriteImplicitRoot(json, url) : null;
    return rewritten ? jsonResponse(rewritten, url) : response;
  };
}
