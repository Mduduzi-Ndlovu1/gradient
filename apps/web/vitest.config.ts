import { defineConfig } from "vitest/config";

// Unit tests: pure tracker + payload builder on the synthetic 1 Hz fixture
// (WO-P1-A1), and the rides history/detail suite (WO-P1-A2, `.test.tsx`
// renders through `react-dom/server` — no DOM environment needed).
export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
