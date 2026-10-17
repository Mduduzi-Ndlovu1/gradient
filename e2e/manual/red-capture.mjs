/**
 * ONE-OFF red evidence for wave-3b: proves the `/v1` dev-proxy defect in
 * apps/web/vite.config.ts BEFORE the fix. Not part of the suite (filename has
 * no .spec./.test. so testMatch never picks it up).
 *
 * Run with both servers already up (API :8081, vite :5173):
 *   node e2e/manual/red-capture.mjs
 *
 * The GPS stub here mirrors e2e/helpers/gps.ts's scenario inlined on purpose:
 * this script must stay standalone-runnable from plain `node` (no TS loader).
 */
import { chromium } from "@playwright/test";

const STUB = {
  originLat: -33.9249,
  originLon: 18.4241,
  speedMps: 10,
  intervalMs: 1000,
  accuracyM: 5,
  jumpFixIndex: 8,
  jumpMeters: 500,
};

const initScript = `(${function (o) {
  const PER_DEG_LAT = 111320;
  const cosLat0 = Math.cos((o.originLat * Math.PI) / 180);
  const PER_DEG_LON = cosLat0 * PER_DEG_LAT;

  function positionFor(startMs, n) {
    let northM = o.speedMps * n;
    let eastM = 0; // due east == 0 north component
    if (n === o.jumpFixIndex) northM += o.jumpMeters;
    return {
      timestamp: startMs + n * o.intervalMs,
      coords: {
        accuracy: o.accuracyM,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        latitude: o.originLat + northM / PER_DEG_LAT,
        longitude: o.originLon + eastM / PER_DEG_LON,
        speed: null,
      },
      toJSON() { return this; },
    };
  }

  const watches = new Map();
  function emitTick(w, success, n) {
    if (w.stopped) return;
    success(positionFor(w.startMs, n));
    if (w.stopped) return;
    w.timer = setTimeout(() => emitTick(w, success, n + 1), o.intervalMs);
  }

  Object.defineProperty(navigator, "geolocation", {
    value: {
      getCurrentPosition(success) { success(positionFor(Date.now(), 1)); },
      watchPosition(success) {
        const id = watches.size + Math.floor(Math.random() * 1000000) + 1;
        const w = { startMs: Date.now(), timer: null, stopped: false };
        watches.set(id, w);
        w.timer = setTimeout(() => emitTick(w, success, 1), o.intervalMs);
        return id;
      },
      clearWatch(id) {
        const w = watches.get(id);
        if (!w) return;
        w.stopped = true;
        if (w.timer) clearTimeout(w.timer);
        watches.delete(id);
      },
    },
    configurable: true,
  });
}})(${JSON.stringify(STUB)});`;

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

const apiCalls = [];
page.on("response", (res) => {
  const url = new URL(res.url());
  if (url.pathname.startsWith("/v1/")) {
    apiCalls.push({ method: res.request().method(), path: url.pathname, status: res.status() });
  }
});
page.on("console", (msg) => {
  if (msg.type() === "error") console.log(`[console.error] ${msg.text()}`);
});

await page.addInitScript(initScript);
await page.goto("http://localhost:5173");
await page.getByRole("button", { name: "Record", exact: true }).click();
const screen = page.locator("main");
console.log("[red] phase:", await page.getByTestId("record-phase").textContent());

await screen.getByRole("button", { name: "Record", exact: true }).click();
// wait for the 500 m jump to be delivered and rejected (no movement counted)
await page.getByTestId("record-rejects").getByText(/^1/, { exact: false }).waitFor();
await page.waitForTimeout(1500);

await screen.getByRole("button", { name: "Stop", exact: true }).click();
await page.waitForFunction(() => document.querySelector('[data-testid="record-phase"]')?.textContent === "stopped");
console.log("[red] distance on screen:", await page.getByTestId("record-distance").textContent());
console.log("[red] rejects on screen:", await page.getByTestId("record-rejects").textContent());

// NOTE: unauthenticated on purpose — the /v1 request dies at the dev server
// before any API session could matter. That is the defect: the UI's POST must
// reach the API's /v1/rides from the same origin in dev.
await screen.getByRole("button", { name: "Save ride", exact: true }).click();

let resultText = "(no result rendered)";
try {
  await page.getByTestId("record-save-result").waitFor({ timeout: 8000 });
  resultText = (await page.getByTestId("record-save-result").textContent()) ?? resultText;
} catch {
  /* left as-is: absence is itself evidence */
}

console.log("[red] record-save-result:", resultText);
console.log("[red] /v1 responses seen by the browser:");
for (const call of apiCalls) console.log("      ", JSON.stringify(call));

const failedPost = apiCalls.some((c) => c.method === "POST" && c.path === "/v1/rides" && c.status === 404);
console.log(`[red] VERDICT: POST /v1/rides 404 through the dev server = ${failedPost ? "REPRODUCED (red)" : "NOT reproduced (unexpected)"}`);
await browser.close();
process.exit(failedPost ? 10 : 1);
