import React from "react";
import { createRoot } from "react-dom/client";
import EscapeView from "./EscapeView";
import "./styles.css";
import "../../shared/theme/readable.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <EscapeView />
  </React.StrictMode>,
);
