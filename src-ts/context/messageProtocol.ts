import type { RGBColor } from "../config/layers";

export const MESSAGE_CHANNEL = "mb-3dview";

export const MESSAGE_TYPES = {
  INIT_VIEW: "initView",
  REQUEST_VIEW: "requestView",
  READY: "ready",
  VIEW_CHANGED: "viewChanged",
  UPDATE_LAYERTREE: "updateLayerTree",
  EXIT_3D: "exit3d",
  UPDATE_FEATUREINFO_STATE: "updateFeatureInfoState",
  FEATURE_INFO_DISMISS: "featureInfoDismiss",
  FEATURE_INFO: "featureInfo",
  ERROR: "error",
  PRINT_PREVIEW_UPDATE: "printPreviewUpdate",
  PRINT_PREVIEW_END: "printPreviewEnd",
  PRINT_REQUEST: "printRequest",
  PRINT_PREVIEW_CHANGED: "printPreviewChanged",
  PRINT_RESULT: "printResult",
  PRINT_ERROR: "printError",
  RULER_ACTIVATE: "rulerActivate",
  RULER_DEACTIVATE: "rulerDeactivate",
  RULER_TEXT_UPDATE: "rulerTextUpdate",
  COORDINATES_UTILITY_ACTIVATE: "coordinatesUtilityActivate",
  COORDINATES_UTILITY_DEACTIVATE: "coordinatesUtilityDeactivate",
  COORDINATES_UTILITY_MAP_CLICK: "coordinatesUtilityMapClick",
} as const;

export type ViewPayload = {
  center: [number, number];
  zoom?: number;
  bearing?: number;
  pitch?: number;
};


export type MapbenderSourcePayload = {
  id: string | number;
  baseSource: boolean;
  name: string;
  type: "3dtiles" | "wms" | "vector_tiles";
  variant?: "lod2" | "textured_mesh" | "pointcloud";
  url: string;
  opacity: number;
  style?: {
    mappingProperty: string;
    buildingIdProperty: string;
    defaultColor?: string | RGBColor;
    selectionColor?: string | RGBColor;
    mappings?: Record<string, string>;
    mapValues?: Record<string, string | RGBColor>;
  };
  pointSize?: number;
};

export type FeatureInfoStatePayload = boolean;
export type Wgs84Coordinate = [longitude: number, latitude: number];

export type PrintPreviewSettings = {
  template: string;
  width: number;
  height: number;
  scale: number;
  quality: number;
  rotation: number;
  /** Center of the 2D print frame. */
  center?: Wgs84Coordinate;
};

export type PrintPreviewChangedPayload = {
  center: Wgs84Coordinate;
  scale: number;
  rotation: number;
  exceedsViewport: boolean;
};

export type PrintRequestPayload = { requestId: string };
export type PrintResultPayload = {
  requestId: string;
  image: string;
  width: number;
  height: number;
  dpi: number;
};
export type PrintErrorPayload = { requestId: string; message: string };

export type RulerOptionsPayload = {
  type: "area" | "line";
  help?: string;
  precision?: "auto" | number;
  fillColor: string; // may include alpha channel, e.g. "#ff000080" or rgba(100, 200, 255, 0.5)
  fontColor: string; // may include alpha channel
  fontSize: number; // pixels
  strokeColor: string; // may include alpha channel
  strokeWidth: number; // pixels
  strokeWidthWhileDrawing: number; // pixels
  target?: string | number;
  element_icon?: string;
};

export type CoordinatesUtilityMapClickPayload = {
  x: number;
  y: number;
  srs: string; // e.g. "EPSG:4326"
};

export type InboundPayloads = {
  [MESSAGE_TYPES.INIT_VIEW]: ViewPayload;
  [MESSAGE_TYPES.REQUEST_VIEW]: Record<string, never>;
  [MESSAGE_TYPES.UPDATE_LAYERTREE]: MapbenderSourcePayload[];
  [MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE]: FeatureInfoStatePayload;
  [MESSAGE_TYPES.FEATURE_INFO_DISMISS]: Record<string, never>;
  [MESSAGE_TYPES.PRINT_PREVIEW_UPDATE]: PrintPreviewSettings;
  [MESSAGE_TYPES.PRINT_PREVIEW_END]: Record<string, never>;
  [MESSAGE_TYPES.PRINT_REQUEST]: PrintRequestPayload;
  [MESSAGE_TYPES.RULER_ACTIVATE]: RulerOptionsPayload;
  [MESSAGE_TYPES.RULER_DEACTIVATE]: Record<string, never>;
  [MESSAGE_TYPES.COORDINATES_UTILITY_ACTIVATE]: Record<string, never>;
  [MESSAGE_TYPES.COORDINATES_UTILITY_DEACTIVATE]: Record<string, never>;
};

export interface FeatureInfoPayload{
  click: Wgs84Coordinate
    info: {
        layer_id: string | number;
        properties: Record<string, any>;
    }
}

export type LayerErrorPayload = {
  message: string;
  layerId?: string;
  layerName?: string;
};

export type OutboundPayloads = {
  [MESSAGE_TYPES.READY]: Record<string, never>;
  [MESSAGE_TYPES.VIEW_CHANGED]: ViewPayload;
  [MESSAGE_TYPES.EXIT_3D]: ViewPayload | null;
  [MESSAGE_TYPES.FEATURE_INFO]: FeatureInfoPayload;
  [MESSAGE_TYPES.ERROR]: LayerErrorPayload;
  [MESSAGE_TYPES.PRINT_PREVIEW_CHANGED]: PrintPreviewChangedPayload;
  [MESSAGE_TYPES.PRINT_RESULT]: PrintResultPayload;
  [MESSAGE_TYPES.PRINT_ERROR]: PrintErrorPayload;
  [MESSAGE_TYPES.RULER_TEXT_UPDATE]: string; // html
  [MESSAGE_TYPES.COORDINATES_UTILITY_MAP_CLICK]: CoordinatesUtilityMapClickPayload;
};

export type InboundMessageType = keyof InboundPayloads;
export type OutboundMessageType = keyof OutboundPayloads;
export type MessageType = InboundMessageType | OutboundMessageType;

export type BridgeMessage = {
  channel: typeof MESSAGE_CHANNEL;
  type: MessageType;
  payload?: unknown;
};

export const REPLAYABLE_MESSAGE_TYPES: readonly MessageType[] = [
  MESSAGE_TYPES.INIT_VIEW,
  MESSAGE_TYPES.UPDATE_LAYERTREE,
  MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE,
  MESSAGE_TYPES.PRINT_PREVIEW_UPDATE,
];

const messageTypeValues = new Set<string>(Object.values(MESSAGE_TYPES));

export function isBridgeMessage(value: unknown): value is BridgeMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as Record<string, unknown>;
  return message.channel === MESSAGE_CHANNEL && typeof message.type === "string" &&
    messageTypeValues.has(message.type);
}
