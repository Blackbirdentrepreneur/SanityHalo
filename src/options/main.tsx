import { createRoot } from "react-dom/client";
import { getSettings } from "../shared/storage";
import { resolveTheme } from "../ui/tokens";
import "../ui/app.css";
import { Options } from "./Options";

// Set the theme before the first paint so dark mode doesn't flash white.
void getSettings().then((s) => {
  document.documentElement.dataset.theme = resolveTheme(s.theme);
  createRoot(document.getElementById("root")!).render(<Options />);
});
