/**
 * Ride detail DOM (WO-P1-A2): the screen that must "reproduce the engine
 * verdict shown at save, with identical engine outputs" — rendered through
 * `react-dom/server` and asserted on the markup the browser would receive.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { generateSeededRides } from "./seed.js";
import { elevFromRawTrack } from "./types.js";
import { recomputeFromRide, recomputeRide } from "./recompute.js";
import { rideVerdict } from "./verdict.js";
import { RideDetail } from "./RideDetail.js";
import { RIDE_MODE_LABELS } from "../record/save.js";
import type { Ride } from "./types.js";

const seeds = generateSeededRides({ count: 10, seed: 31337 });
const withTerrain = seeds.find((r) => elevFromRawTrack(r) !== null)!;
/** A ride saved without a raw track: metrics from the track+duration path. */
const trackOnlyBase = seeds.find((r) => elevFromRawTrack(r) === null)!;
const trackOnly: Ride = {
  ...trackOnlyBase,
  rawTrack: null,
  ...recomputeRide({
    mode: trackOnlyBase.mode,
    track: trackOnlyBase.track,
    elevM: undefined,
    durationS: trackOnlyBase.durationS,
    rawTrack: null,
  }),
};

describe("RideDetail markup", () => {
  it("shows the ride facts, the verdict badge, and the save-parity confirmation", () => {
    const markup = renderToStaticMarkup(
      createElement(RideDetail, { ride: withTerrain, onBack: () => undefined }),
    );
    const v = rideVerdict(withTerrain);

    expect(markup).toContain(`data-testid="detail-title"`);
    expect(markup).toContain(RIDE_MODE_LABELS[withTerrain.mode]);
    // verdict reproduced from the same engine outputs as at save
    expect(markup).toContain(`data-testid="detail-verdict-badge"`);
    expect(markup).toContain(v.verdict.badge);
    expect(markup).toContain(`data-testid="detail-verdict-text"`);
    // parity chip: seeded rides are exactly reproducible
    expect(markup).toContain('data-parity="match"');
    expect(markup).toContain("identical to the save-time values");
    // metrics shown equal the stored save-time values
    expect(markup).toContain(`${withTerrain.batteryWhUsed.toFixed(1)} Wh`);
    // map replay + terrain chart + exports
    expect(markup).toContain('data-testid="map-replay"');
    expect(markup).toContain('data-testid="map-play"');
    expect(markup).toContain('data-testid="elevation-profile"');
    expect(markup).toContain('data-testid="detail-export-json"');
    expect(markup).toContain('data-testid="detail-export-gpx"');
    expect(markup).toContain('data-testid="detail-back"');
  });

  it("names the default-board fallback when the ride saved no board config", () => {
    const noBoard = seeds.find((r) => Object.keys(r.boardConfig).length === 0)!;
    const markup = renderToStaticMarkup(createElement(RideDetail, { ride: noBoard }));
    expect(markup).toContain("mode default — this ride saved no board config");
    const v = rideVerdict(noBoard);
    expect(v.board.source).toBe("mode_default");
    expect(markup).toContain(v.board.label);
  });

  it("says plainly when a ride has no elevation data, and still renders replay + verdict", () => {
    const markup = renderToStaticMarkup(createElement(RideDetail, { ride: trackOnly }));
    expect(markup).toContain('data-testid="elevation-none"');
    expect(markup).toContain("§12.4");
    expect(markup).toContain('data-testid="map-replay"');
    expect(markup).toContain('data-testid="detail-parity"');
    expect(markup).toContain('data-parity="match"');
  });

  it("flags a DEM-scored save as a parity mismatch instead of faking agreement", () => {
    // Stored metrics that the read-time flat recompute cannot reproduce —
    // exactly what a §12.4 elevation-scored save will look like.
    const demSaved: Ride = {
      ...withTerrain,
      batteryWhUsed: withTerrain.batteryWhUsed + 12.5,
      elevGainM: 41,
    };
    const markup = renderToStaticMarkup(createElement(RideDetail, { ride: demSaved }));
    expect(markup).toContain('data-parity="mismatch"');
    expect(markup).toContain("differ from the stored save-time values");
  });

  it("shows the observed-terrain climb beside the flat-basis stored gain", () => {
    const markup = renderToStaticMarkup(createElement(RideDetail, { ride: withTerrain }));
    expect(markup).toContain("observed terrain");
    expect(recomputeFromRide(withTerrain).elevGainM).toBe(0);
  });
});
