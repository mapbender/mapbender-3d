import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useMessage } from "./MessageContext";
import { MESSAGE_TYPES, type RulerOptionsPayload } from "./messageProtocol";

type ActiveMapTool = "coordinates" | "ruler" | "featureInfo" | null;

type MapInteractionValue = {
  activeTool: ActiveMapTool;
  featureInfoActive: boolean;
  featureInfoDismissVersion: number;
  rulerOptions: RulerOptionsPayload | null;
};

const MapInteractionContext = createContext<MapInteractionValue | null>(null);

export function MapInteractionProvider({ children }: { children: ReactNode }) {
  const [featureInfoActive, setFeatureInfoActive] = useState(false);
  const [featureInfoDismissVersion, setFeatureInfoDismissVersion] = useState(0);
  const [rulerOptions, setRulerOptions] = useState<RulerOptionsPayload | null>(null);
  const [coordinatesUtilityActive, setCoordinatesUtilityActive] = useState(false);

  useMessage(MESSAGE_TYPES.UPDATE_FEATUREINFO_STATE, (active) => {
    setFeatureInfoActive(active === true);
  });
  useMessage(MESSAGE_TYPES.FEATURE_INFO_DISMISS, () => {
    setFeatureInfoDismissVersion((version) => version + 1);
  });
  useMessage(MESSAGE_TYPES.RULER_ACTIVATE, setRulerOptions);
  useMessage(MESSAGE_TYPES.RULER_DEACTIVATE, () => setRulerOptions(null));
  useMessage(MESSAGE_TYPES.COORDINATES_UTILITY_ACTIVATE, () => setCoordinatesUtilityActive(true));
  useMessage(MESSAGE_TYPES.COORDINATES_UTILITY_DEACTIVATE, () => setCoordinatesUtilityActive(false));

  const value = useMemo<MapInteractionValue>(() => ({
    activeTool: coordinatesUtilityActive
      ? "coordinates"
      : rulerOptions
        ? "ruler"
        : featureInfoActive
          ? "featureInfo"
          : null,
    featureInfoActive,
    featureInfoDismissVersion,
    rulerOptions,
  }), [coordinatesUtilityActive, featureInfoActive, featureInfoDismissVersion, rulerOptions]);

  return <MapInteractionContext.Provider value={value}>{children}</MapInteractionContext.Provider>;
}

export function useMapInteraction() {
  const context = useContext(MapInteractionContext);
  if (!context) throw new Error("Map interaction hooks must be used within MapInteractionProvider.");
  return context;
}