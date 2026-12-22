import React from "react";
import ReactDOM from "react-dom/client";
import { MapComponentsProvider } from "@mapcomponents/react-maplibre";
import App from "./App";
import "./index.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { DeckGlContextProvider } from "@mapcomponents/deck-gl";
import { MessageProvider } from "./context/MessageContext";
import { MapInteractionProvider } from "./context/MapInteractionContext";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
        <MapComponentsProvider>
            <DeckGlContextProvider>
                <MessageProvider>
                    <MapInteractionProvider>
                        <App />
                    </MapInteractionProvider>
                </MessageProvider>
            </DeckGlContextProvider>
        </MapComponentsProvider>
    </React.StrictMode>,
);
