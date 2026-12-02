import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import type { GameEntry } from './ui/entry-screen.ts';
import "./ui/style.css";
import "./ui/hud-layout.css";
import "./ui/menu-art.css";
import "./ui/rustic-ui.css";
export function mountGame(root: HTMLElement, entry: GameEntry) {
  createRoot(root).render(<App entry={entry} />);
}
