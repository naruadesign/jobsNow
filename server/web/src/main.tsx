import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fonts are bundled and served from this server, not loaded from Google.
import "@fontsource-variable/bricolage-grotesque/opsz.css";
import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/500.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./index.css";
import App from "./App";
import { applyTheme, savedTheme } from "./components/ThemeToggle";

// index.html starts in light; switch to the saved theme before the first render.
applyTheme(savedTheme());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
