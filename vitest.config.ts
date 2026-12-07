import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { server: { deps: { inline: [/openui.*react-ui/] } } },
});
