/// <reference types="vite/client" />
import type { Desktop } from "../shared/contracts";
declare global {
  interface HighlightRegistry {
    highlightsFromPoint(x: number, y: number): { ranges: AbstractRange[] }[];
  }
  interface Window {
    desktop: Desktop;
  }
}
