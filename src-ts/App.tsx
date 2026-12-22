import {
    MapLibreMap,
    MlNavigationTools,
    useMap,
} from "@mapcomponents/react-maplibre";
import { Button, Typography } from "@mui/material";
import { useMemo } from "react";
import ConfiguredLayers from "./components/ConfiguredLayers";
import useLayersConfig from "./config/useLayersConfig";
import Light from "./Light";
import useMapViewBridge from "./context/useMapViewBridge";
import useLayerTreeBridge from "./context/useLayerTreeBridge";
import useLayerErrorBridge from "./context/useLayerErrorBridge";
import usePrintBridge from "./context/usePrintBridge";
import { useMapInteraction } from "./context/MapInteractionContext";
import PrintFrame from "./components/PrintFrame";
import RulerTool from "./components/RulerTool";
import CoordinatesUtilityTool from "./components/CoordinatesUtilityTool";
import { MeshMeasurementProvider } from "./context/MeshMeasurementContext";
import { MAX_CANVAS_SIZE } from "./utils/capturePrintImage";
import MapbenderMock from "./dev/MapbenderMock";

const primaryButtonStyle = {
    minWidth: "48px",
    backgroundColor: "#279ddc",
    borderColor: "#279ddc",
    color: "#fff",
    fontWeight: 400,
    fontSize: "1rem",
    lineHeight: 1.5,
    padding: "0.375rem 0.75rem",
    borderRadius: "0.375rem",
    textTransform: "none" as const,
    transition: "color 0.15s ease-in-out, background-color 0.15s ease-in-out, border-color 0.15s ease-in-out, box-shadow 0.15s ease-in-out",
    "&:hover": {
        backgroundColor: "#1A709E",
        borderColor: "#1A709E",
    },
    "&:active": {
        backgroundColor: "#1A709E",
        borderColor: "#1A709E",
    },
    "&:disabled": {
        backgroundColor: "#83c1eb",
        borderColor: "#83c1eb",
        opacity: 0.5,
    },
};

const App = () => {
    const mapHook = useMap({ mapId: "3d-map"});
    const { config, replaceConfig, error } = useLayersConfig();
    const exit3d = useMapViewBridge(mapHook.map);
    const print = usePrintBridge(mapHook.map?.map);
    const { activeTool } = useMapInteraction();
    useLayerTreeBridge(replaceConfig);
    const onStatus = useLayerErrorBridge(config, error);
    const pickableLayerIds = useMemo(
        () => config.layers
            .filter((source) => source.visible && source.url && (source.type === "LOD2" || source.type === "textured_mesh" || source.type === "pointcloud"))
            .map((source) => source.id),
        [config.layers],
    );
    const pointCloudLayerIds = useMemo(
        () => config.layers
            .filter((source) => source.visible && source.url && source.type === "pointcloud")
            .map((source) => source.id),
        [config.layers],
    );

    return (
        <>
            <div>
                <MapLibreMap
                    mapId="3d-map"
                    options={{
                        center: [9.9843, 53.543328],
                        zoom: 16,
                        maxZoom: 22,
                        pitch: 65,
                        bearing: 20,
                        canvasContextAttributes: { preserveDrawingBuffer: true },
                        maxCanvasSize: [MAX_CANVAS_SIZE, MAX_CANVAS_SIZE],
                        attributionControl: {
                            compact: false,
                        },
                    }}
                    style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: 0,
                        right: 0,
                    }}
                />
                <MeshMeasurementProvider active={activeTool === "ruler"}>
                    <ConfiguredLayers config={config} onStatus={onStatus} />
                    <RulerTool
                        map={mapHook.map?.map}
                        layerIds={pickableLayerIds}
                        pointCloudLayerIds={pointCloudLayerIds}
                    />
                    <CoordinatesUtilityTool
                        map={mapHook.map?.map}
                        layerIds={pickableLayerIds}
                    />
                </MeshMeasurementProvider>
                <Light />
                {mapHook.map && print.settings && print.layout && (
                    <PrintFrame
                        map={mapHook.map.map}
                        settings={print.settings}
                        layout={print.layout}
                        isCapturing={print.isCapturing}
                        onCenterChange={print.setFrameCenter}
                        onRotationChange={print.setFrameRotation}
                    />
                )}
                <MlNavigationTools
                    showZoomButtons
                    sx={{ marginBottom: "65px", right: "40px" }}
                ></MlNavigationTools>

                <Button
                    variant="contained"
                    size="small"
                    sx={{
                        ...primaryButtonStyle,
                        bottom: "70px",
                        zIndex: 100,
                        position: "absolute",
                        right: "40px",
                    }}
                    onClick={exit3d}
                >
                   <Typography variant="body2"> 2D</Typography>
                </Button>

            </div>
            {import.meta.env.DEV && (
                <MapbenderMock
                    draggedRotation={print.draggedRotation}
                    capturedImage={print.capturedImage}
                />
            )}
        </>
    );
};

export default App;
