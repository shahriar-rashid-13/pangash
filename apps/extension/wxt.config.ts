import { defineConfig } from "wxt";

export default defineConfig({
  manifest: {
    name: "Pangash",
    description: "Record the current tab into the local Pangash app",
    permissions: [
      "debugger",
      "tabs",
      "activeTab",
      "scripting",
      "storage",
      "offscreen",
      "tabCapture",
      "notifications",
      "alarms",
    ],
    host_permissions: ["<all_urls>"],
    commands: {
      "toggle-record": {
        description: "Toggle recording the current tab",
        suggested_key: { default: "Alt+Shift+R" },
      },
    },
  },
});
