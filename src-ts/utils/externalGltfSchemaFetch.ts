// loaders.gl only decodes EXT_structural_metadata property tables with an inline `schema`,
// so external `schemaUri` schemas are fetched and inlined into the GLB JSON chunk.

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const schemaCache = new Map<string, Promise<unknown>>();

function fetchSchema(uri: string, baseFetch: typeof fetch): Promise<unknown> {
  let schema = schemaCache.get(uri);
  if (!schema) {
    schema = baseFetch(uri).then((response) => {
      if (!response.ok) throw new Error(`glTF schema request failed: HTTP ${response.status}`);
      return response.json();
    });
    schema.catch(() => schemaCache.delete(uri));
    schemaCache.set(uri, schema);
  }
  return schema;
}

async function inlineSchema(glb: ArrayBuffer, url: string, baseFetch: typeof fetch): Promise<ArrayBuffer | null> {
  const view = new DataView(glb);
  if (glb.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(16, true) !== JSON_CHUNK) return null;
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)));
  const metadata = json.extensions?.EXT_structural_metadata;
  if (!metadata?.schemaUri || metadata.schema) return null;

  metadata.schema = await fetchSchema(new URL(metadata.schemaUri, url).href, baseFetch);
  delete metadata.schemaUri;

  const encoded = new TextEncoder().encode(JSON.stringify(json));
  const paddedLength = Math.ceil(encoded.length / 4) * 4;
  const rest = new Uint8Array(glb, 20 + jsonLength);
  const out = new Uint8Array(20 + paddedLength + rest.length);
  const outView = new DataView(out.buffer);
  out.set(new Uint8Array(glb, 0, 12));
  outView.setUint32(8, out.length, true);
  outView.setUint32(12, paddedLength, true);
  outView.setUint32(16, JSON_CHUNK, true);
  out.set(encoded, 20);
  out.fill(0x20, 20 + encoded.length, 20 + paddedLength);
  out.set(rest, 20 + paddedLength);
  return out.buffer;
}

export function withExternalGltfSchemas(baseFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await baseFetch(input, init);
    const url = input instanceof Request ? input.url : String(input);
    if (!response.ok || !/\.glb$/i.test(new URL(url).pathname)) return response;
    const patched = await inlineSchema(await response.clone().arrayBuffer(), url, baseFetch);
    if (!patched) return response;
    const result = new Response(patched, { headers: { "Content-Type": response.headers.get("Content-Type") ?? "model/gltf-binary" } });
    Object.defineProperty(result, "url", { value: url });
    return result;
  };
}
