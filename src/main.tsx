import "@fontsource-variable/noto-sans-sc/wght.css";
import "@fontsource-variable/overpass/wght.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
