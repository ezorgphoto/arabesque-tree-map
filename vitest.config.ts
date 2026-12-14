import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// إعداد منفصل للاختبارات حتى لا تُحمَّل إضافات TanStack Start الخاصة بالبناء.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
