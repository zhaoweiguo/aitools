import React from "react";
import { createRoot } from "react-dom/client";
import RunApp from "./RunApp";
import "../../atif-view/src/styles.css";
import "./styles.css";
import "../../shared/theme/readable.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RunApp />
  </React.StrictMode>,
);
