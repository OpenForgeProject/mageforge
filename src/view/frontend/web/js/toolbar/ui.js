import { buildMethods } from "./ui/build.js";
import { scoreMethods } from "./ui/score.js";
import { itemMethods } from "./ui/items.js";
import { controls } from "./ui/controls.js";
import { blockExplorerMethods } from "./ui/blocks.js";
import { profilerMethods } from "./ui/profiler.js";
import { settingsMethods } from "./ui/settings.js";
import { resizeMethods } from "./ui/resize.js";

export const uiMethods = {
  ...buildMethods,
  ...scoreMethods,
  ...itemMethods,
  ...controls,
  ...blockExplorerMethods,
  ...profilerMethods,
  ...settingsMethods,
  ...resizeMethods,
};
