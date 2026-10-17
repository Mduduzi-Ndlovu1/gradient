/**
 * Unit tests for the WKT helpers in the rides store. The SQL methods are
 * covered by the live-Postgres suite; these are the pure encode/decode seams.
 */
import { describe, expect, it } from "vitest";
import { parseWktLineString, toWktLineString } from "../src/modules/rides/store.js";

describe("toWktLineString", () => {
  it("writes lon-then-lat pairs, 7 decimal places, in input order", () => {
    expect(
      toWktLineString([
        [1.5, 2.25],
        [3, 4],
      ]),
    ).toBe("LINESTRING(2.2500000 1.5000000,4.0000000 3.0000000)");
  });
});

describe("parseWktLineString", () => {
  it("round-trips a track back to [lat, lon] pairs", () => {
    const track: Array<[number, number]> = [
      [-33.9, 18.4],
      [-33.8, 18.5],
      [-33.7, 18.6],
    ];
    expect(parseWktLineString(toWktLineString(track))).toEqual(track);
  });

  it("accepts PostGIS output with the (lon lat) order and extra whitespace", () => {
    expect(parseWktLineString("LINESTRING( 18.4 -33.9 , 18.5 -33.8 )")).toEqual([
      [-33.9, 18.4],
      [-33.8, 18.5],
    ]);
  });

  it("rejects text with no coordinate list", () => {
    expect(() => parseWktLineString("POINT EMPTY")).toThrow("Unparseable LINESTRING");
    expect(() => parseWktLineString("LINESTRING)(")).toThrow("Unparseable LINESTRING");
  });

  it("rejects a coordinate pair that is not two finite numbers", () => {
    expect(() => parseWktLineString("LINESTRING(18.4 -33.9,18.5)")).toThrow(
      "Unparseable LINESTRING coordinate",
    );
    expect(() => parseWktLineString("LINESTRING(18.4 -33.9,x y)")).toThrow(
      "Unparseable LINESTRING coordinate",
    );
  });
});
