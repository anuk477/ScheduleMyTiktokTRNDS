import path from "path";
import { settingsStore } from "./settingsStore";
import type { AppSettings } from "../shared/types";

export const config: AppSettings = { ...settingsStore.getSettings() };

settingsStore.on("change", (next) => {
  Object.assign(config, next);
});

export const paths = {
  mockAssetsFile: path.join(process.cwd(), "public", "mock-assets.json"),
};

export { settingsStore };

