import { useRef, type PointerEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { Map } from "maplibre-gl";
import type { PrintPreviewSettings } from "../context/messageProtocol";
import type { PrintFrameLayout } from "../utils/printFrameGeometry";
import { getPrintResolution } from "../utils/capturePrintImage";

type PrintFrameProps = {
  map: Map;
  settings: PrintPreviewSettings;
  layout: PrintFrameLayout;
  isCapturing: boolean;
  onCenterChange: (center: [number, number]) => void;
  onRotationChange: (rotation: number) => void;
};

type DragOrigin = { pointerX: number; pointerY: number; x: number; y: number };
type RotationOrigin = {
  centerX: number;
  centerY: number;
  previousAngle: number;
  rotation: number;
};

export default function PrintFrame({
  map,
  settings,
  layout,
  isCapturing,
  onCenterChange,
  onRotationChange,
}: PrintFrameProps) {
  const dragOrigin = useRef<DragOrigin | null>(null);
  const rotationOrigin = useRef<RotationOrigin | null>(null);
  const resolution = getPrintResolution(map, layout, settings);

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (isCapturing) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOrigin.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: layout.x,
      y: layout.y,
    };
  };

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragOrigin.current) return;
    event.preventDefault();
    event.stopPropagation();
    onCenterChange([
      dragOrigin.current.x + event.clientX - dragOrigin.current.pointerX,
      dragOrigin.current.y + event.clientY - dragOrigin.current.pointerY,
    ]);
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    event.stopPropagation();
    dragOrigin.current = null;
    rotationOrigin.current = null;
  };

  const startRotation = (event: PointerEvent<HTMLButtonElement>) => {
    if (isCapturing) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds = map.getContainer().getBoundingClientRect();
    const centerX = bounds.left + layout.x;
    const centerY = bounds.top + layout.y;
    rotationOrigin.current = {
      centerX,
      centerY,
      previousAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX),
      rotation: settings.rotation,
    };
  };

  const moveRotation = (event: PointerEvent<HTMLButtonElement>) => {
    const origin = rotationOrigin.current;
    if (!origin) return;
    event.preventDefault();
    event.stopPropagation();
    const angle = Math.atan2(event.clientY - origin.centerY, event.clientX - origin.centerX);
    let delta = angle - origin.previousAngle;
    if (delta > Math.PI) delta -= 2 * Math.PI;
    if (delta < -Math.PI) delta += 2 * Math.PI;
    origin.previousAngle = angle;
    origin.rotation += (delta * 180) / Math.PI;
    onRotationChange(Math.round(origin.rotation));
  };

  const moveWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    const distance = event.shiftKey ? 30 : 5;
    const movement: Record<string, [number, number]> = {
      ArrowLeft: [-distance, 0],
      ArrowRight: [distance, 0],
      ArrowUp: [0, -distance],
      ArrowDown: [0, distance],
    };
    const delta = movement[event.key];
    if (!delta) return;
    event.preventDefault();
    onCenterChange([layout.x + delta[0], layout.y + delta[1]]);
  };

  return createPortal(
    <div style={{ position: "absolute", inset: 0, zIndex: 1000, pointerEvents: "none" }}>
      {isCapturing && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            background: "rgba(12, 24, 31, 0.38)",
            color: "white",
            font: "500 14px sans-serif",
            pointerEvents: "auto",
          }}
        >
          Preparing print image…
        </div>
      )}
      <div
        role="group"
        aria-label={`Print area preview, ${settings.template}, rotated ${settings.rotation} degrees`}
        aria-describedby="print-frame-status"
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={moveWithKeyboard}
        style={{
          position: "absolute",
          left: layout.x,
          top: layout.y,
          width: layout.width,
          height: layout.height,
          transform: "translate(-50%, -50%)",
          pointerEvents: "none",
          outline: "none",
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: layout.boundsWidth,
            height: layout.boundsHeight,
            boxSizing: "border-box",
            transform: "translate(-50%, -50%)",
            border: "1px dashed #f00",
            pointerEvents: "none",
          }}
        />
        <div
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={moveWithKeyboard}
          role="group"
          aria-label="Drag to move the print area"
          tabIndex={0}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: layout.width,
            height: layout.height,
            boxSizing: "border-box",
            transform: `translate(-50%, -50%) rotate(${settings.rotation}deg)`,
            border: "1px solid #3399cc",
            background: "rgba(255, 255, 255, 0.4)",
            cursor: isCapturing ? "wait" : "inherit",
            touchAction: "none",
            pointerEvents: isCapturing ? "none" : "auto",
            outline: "none",
          }}
        />
        <button
          type="button"
          aria-label="Drag to rotate the print area"
          title="Drag to rotate"
          onPointerDown={startRotation}
          onPointerMove={moveRotation}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          disabled={isCapturing}
          style={{
            position: "absolute",
            left: `calc(50% + ${layout.boundsWidth / 2}px)`,
            top: `calc(50% + ${layout.boundsHeight / 2}px)`,
            width: 15,
            height: 15,
            padding: 0,
            transform: "translate(-50%, -50%)",
            border: "1px solid #f00",
            borderRadius: "50%",
            background: "#fff",
            cursor: isCapturing ? "wait" : "inherit",
            touchAction: "none",
            pointerEvents: isCapturing ? "none" : "auto",
          }}
        />
      </div>
      <span
        id="print-frame-status"
        aria-live="polite"
        style={{
          position: "absolute",
          left: 12,
          bottom: 12,
          padding: "5px 8px",
          color: "#fff",
          background: "rgba(10, 23, 30, 0.78)",
          font: "12px sans-serif",
          pointerEvents: "none",
        }}
      >
        {layout.exceedsViewport
          ? "Print area exceeds the 3D view"
          : resolution.limited
            ? `${settings.template} · max ${Math.floor(resolution.dpi)} of ${settings.quality} DPI at this zoom, zoom in for more`
            : `${settings.template} · ${settings.quality} DPI`}
      </span>
    </div>,
    map.getContainer(),
  );
}
