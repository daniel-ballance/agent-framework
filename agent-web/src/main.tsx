import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./styles/base.css";
import "./styles/catalog.css";
import "./styles/reference.css";
import "./styles/chat.css";
import { App } from "./App";

const rootElement = document.getElementById("app");
if (rootElement === null) {
  throw new Error("Missing #app mount node");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
