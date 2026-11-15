import { defineConfig } from "tsup"

export default defineConfig({
  entry: {
    index: "src/index.ts",
    rpc: "src/rpc.ts",
    tui: "src/tui.tsx",
  },
  format: ["esm"],
  dts: false,
  sourcemap: true,
  clean: true,
  external: ["@opencode/plugin", "@opencode/plugin/rpc", "@opencode/plugin/tui", "@opentui/core", "@opentui/solid", "solid-js"],
})
