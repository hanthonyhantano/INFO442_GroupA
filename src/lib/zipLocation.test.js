import { expect, it, vi } from "vitest";
import { coordinates, fetchZipLocation, normalizeZip } from "./zipLocation";

it("uses an existing database center and normalizes ZIP+4", async () => {
  const eq = vi.fn(() => ({ maybeSingle: async () => ({ data: { lat: "47.66", lng: "-122.3" } }) }));
  const client = { from: () => ({ select: () => ({ eq }) }) };
  expect(await fetchZipLocation(" 98105-1234 ", client)).toEqual({ lat: 47.66, lng: -122.3 });
  expect(eq).toHaveBeenCalledWith("zip", "98105");
});

it("uses the Census ZIP area if no database row is available", async () => {
  const client = { from: () => ({ select: () => ({ eq: () => ({
    maybeSingle: async () => ({ data: null }),
  }) }) }) };
  expect(await fetchZipLocation("98022", client)).toEqual({ lat: 47.1695, lng: -121.6846 });
  expect(await fetchZipLocation("02108")).not.toBeNull();
  expect(await fetchZipLocation("00000")).toBeNull();
});

it("rejects malformed ZIPs and unusable farm coordinates", () => {
  expect(normalizeZip("98105abc")).toBeNull();
  expect(coordinates(null, -122)).toBeNull();
  expect(coordinates("", -122)).toBeNull();
  expect(coordinates(47, -200)).toBeNull();
});
