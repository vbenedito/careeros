import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineProject } from "vitest/config";

export default defineProject({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    name: "web",
    environment: "node",
    // Component tests opt into jsdom with `// @vitest-environment jsdom`.
    // Every test file, wherever it is: a list of folders once left out proxy.test.ts (#325).
    include: ["**/*.test.ts", "**/*.test.tsx"],
    // tests/ holds the integration suite, which has its own config and needs the local stack.
    exclude: ["node_modules/**", ".next/**", "tests/**"],
  },
});
