import { useEffect, useState } from "react";
import {
  MESSAGE_CHANNEL,
  MESSAGE_TYPES,
  type PrintPreviewSettings,
  type RulerOptionsPayload,
} from "../context/messageProtocol";

const templates: Record<string, [number, number]> = {
  a4landscape: [0.25, 0.17],
  a4portrait: [0.17, 0.25],
  a3landscape: [0.36, 0.25],
  a3portrait: [0.25, 0.36],
};
const scales = [500, 1_000, 5_000, 10_000, 25_000];

const initialSettings: PrintPreviewSettings = {
  template: "a4landscape",
  width: templates.a4landscape[0],
  height: templates.a4landscape[1],
  scale: 1_000,
  quality: 72,
  rotation: 0,
};

const rulerOptions: RulerOptionsPayload = {
  type: "line",
  help: "mb.core.ruler.help",
  precision: "auto",
  fillColor: "rgba(254, 254, 254, 0.2)",
  strokeColor: "rgba(51, 153, 204, 1)",
  strokeWidth: 2,
  strokeWidthWhileDrawing: 3,
  fontColor: "rgba(51, 153, 204, 1)",
  fontSize: 14,
  target: 173,
  element_icon: "icon-line-ruler",
};

function send(type: string, payload: unknown) {
  const message = { channel: MESSAGE_CHANNEL, type, payload };
  if (window.parent === window) {
    window.postMessage(message, window.location.origin);
    return;
  }
  window.dispatchEvent(new MessageEvent("message", {
    data: message,
    origin: window.location.origin,
    source: window.parent,
  }));
}

export default function MapbenderMock({
  draggedRotation,
  capturedImage,
}: {
  draggedRotation: { rotation: number } | null;
  capturedImage: string | null;
}) {
  const [settings, setSettings] = useState(initialSettings);
  const [isOpen, setIsOpen] = useState(false);
  const [requestId, setRequestId] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] = useState("");
  const [showImage, setShowImage] = useState(false);
  const [rulerHtml, setRulerHtml] = useState("");
  const [coordinatesClick, setCoordinatesClick] = useState("");

  // Only adopt rotation from handle drags; syncing echoes of our own updates oscillates.
  useEffect(() => {
    if (!draggedRotation) return;
    const { rotation } = draggedRotation;
    setSettings((current) => current.rotation === rotation
      ? current
      : { ...current, rotation });
  }, [draggedRotation]);

  useEffect(() => {
    if (capturedImage) setResult(capturedImage);
  }, [capturedImage]);

  useEffect(() => {
    if (isOpen) send(MESSAGE_TYPES.PRINT_PREVIEW_UPDATE, settings);
  }, [isOpen, settings]);

  useEffect(() => {
    if (isOpen) return () => send(MESSAGE_TYPES.PRINT_PREVIEW_END, {});
  }, [isOpen]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.data?.channel !== MESSAGE_CHANNEL) return;
      if (event.data.type === MESSAGE_TYPES.PRINT_PREVIEW_CHANGED) {
        const { center, scale, rotation, exceedsViewport } = event.data.payload || {};
        setPreviewStatus(
          `Center ${Array.isArray(center) ? center.map((value: number) => value.toFixed(5)).join(", ") : "unknown"} · 1:${scale} · ${rotation}°${exceedsViewport ? " · frame clamped" : ""}`,
        );
      }
      if (event.data.type === MESSAGE_TYPES.PRINT_RESULT) {
        setResult(event.data.payload?.image || null);
      }
      if (event.data.type === MESSAGE_TYPES.PRINT_ERROR) {
        setPreviewStatus(event.data.payload?.message || "Print capture failed.");
      }
      if (event.data.type === MESSAGE_TYPES.RULER_TEXT_UPDATE) {
        setRulerHtml(typeof event.data.payload === "string" ? event.data.payload : "");
      }
      if (event.data.type === MESSAGE_TYPES.COORDINATES_UTILITY_MAP_CLICK) {
        setCoordinatesClick(JSON.stringify(event.data.payload));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const updateSettings = (update: Partial<PrintPreviewSettings>) => {
    setSettings((current) => ({ ...current, ...update }));
    setResult(null);
  };

  const updateTemplate = (template: string) => {
    const [width, height] = templates[template];
    updateSettings({ template, width, height });
  };

  const controlStyle = {
    width: "100%",
    boxSizing: "border-box" as const,
    marginTop: 4,
  };

  return (
    <aside style={{
      position: "fixed",
      zIndex: 2000,
      top: 12,
      right: 12,
      width: 250,
      maxHeight: "calc(100vh - 24px)",
      overflow: "auto",
      padding: 12,
      color: "#edf4f5",
      background: "rgba(19, 34, 41, 0.96)",
      border: "1px solid #536a70",
      borderRadius: 4,
      boxShadow: "0 6px 24px rgba(0,0,0,.28)",
      font: "13px/1.4 sans-serif",
    }}>
      <strong>Mapbender print simulator</strong>
      <label style={{ display: "block", marginTop: 10 }}>
        Template
        <select style={controlStyle} value={settings.template} onChange={(event) => updateTemplate(event.target.value)}>
          {Object.keys(templates).map((template) => <option key={template}>{template}</option>)}
        </select>
      </label>
      <label style={{ display: "block", marginTop: 8 }}>
        Quality
        <select style={controlStyle} value={settings.quality} onChange={(event) => updateSettings({ quality: Number(event.target.value) })}>
          {[72, 144, 288].map((quality) => <option key={quality} value={quality}>{quality} DPI</option>)}
        </select>
      </label>
      <label style={{ display: "block", marginTop: 8 }}>
        Scale
        <select style={controlStyle} value={settings.scale} onChange={(event) => updateSettings({ scale: Number(event.target.value) })}>
          {scales.map((scale) => <option key={scale} value={scale}>1:{scale}</option>)}
        </select>
      </label>
      <label style={{ display: "block", marginTop: 8 }}>
        Rotation: {settings.rotation}°
        <input style={controlStyle} type="range" min={-180} max={180} value={settings.rotation} onChange={(event) => updateSettings({ rotation: Number(event.target.value) })} />
      </label>
      <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
        <button type="button" onClick={() => setIsOpen(!isOpen)}>{isOpen ? "Close preview" : "Open preview"}</button>
        <button type="button" disabled={!isOpen} onClick={() => {
          const nextRequestId = requestId + 1;
          setRequestId(nextRequestId);
          setResult(null);
          send(MESSAGE_TYPES.PRINT_REQUEST, { requestId: String(nextRequestId) });
        }}>Print</button>
      </div>
      <div aria-live="polite" style={{ marginTop: 10, overflowWrap: "anywhere" }}>{previewStatus}</div>
      <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
        <button type="button" onClick={() => send(MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE, true)}>Feature info on</button>
        <button type="button" onClick={() => send(MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE, false)}>Feature info off</button>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button type="button" onClick={() => send(MESSAGE_TYPES.COORDINATES_UTILITY_ACTIVATE, {})}>Coordinates on</button>
        <button type="button" onClick={() => send(MESSAGE_TYPES.COORDINATES_UTILITY_DEACTIVATE, {})}>Coordinates off</button>
      </div>
      {coordinatesClick && <div aria-live="polite" style={{ marginTop: 6, overflowWrap: "anywhere" }}>{coordinatesClick}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
        <button type="button" onClick={() => send(MESSAGE_TYPES.RULER_ACTIVATE, { ...rulerOptions, type: "line" })}>Ruler line</button>
        <button type="button" onClick={() => send(MESSAGE_TYPES.RULER_ACTIVATE, { ...rulerOptions, type: "area" })}>Ruler area</button>
        <button type="button" onClick={() => send(MESSAGE_TYPES.RULER_DEACTIVATE, {})}>Ruler off</button>
      </div>
      {rulerHtml && (
        <div style={{ marginTop: 8 }} dangerouslySetInnerHTML={{ __html: rulerHtml }} />
      )}
      {result && (
        <div style={{ marginTop: 10 }}>
          <button type="button" onClick={() => setShowImage(true)} style={{ display: "block", padding: 0, border: 0, background: "#fff", cursor: "inherit" }}>
            <img src={result} alt="Open captured print image" style={{ display: "block", width: "100%", maxHeight: 160, objectFit: "contain" }} />
          </button>
          <a href={result} download="mapbender-3d-print.jpg" style={{ color: "#9edcf1" }}>Download JPEG</a>
        </div>
      )}
      {showImage && result && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Captured print image"
          onClick={() => setShowImage(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 3000,
            display: "grid",
            placeItems: "center",
            padding: 24,
            background: "rgba(0, 0, 0, 0.82)",
          }}
        >
          <button type="button" onClick={() => setShowImage(false)} style={{ position: "absolute", top: 16, right: 16 }}>Close</button>
          <img src={result} alt="Captured print image" style={{ maxWidth: "92vw", maxHeight: "92vh", objectFit: "contain", background: "#fff" }} />
        </div>
      )}
    </aside>
  );
}
