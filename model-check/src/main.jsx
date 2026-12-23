import React from "react";
import { createRoot } from "react-dom/client";
import ModelCheck from "./ModelCheck";
import "./styles.css";
import "../../shared/theme/readable.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ModelCheck />
  </React.StrictMode>,
);
