import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

if (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent)) {
  document.documentElement.dataset.platform = "android";
}

createRoot(document.getElementById("root")!).render(
  <App />,
);
