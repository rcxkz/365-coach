import { describe, expect, it } from "vitest";
import { formatRest } from "./rest-timer";
import { parseWeight } from "@/components/set-logger";

describe("rest timer", () => {
  it("reads like a clock, rounding up so 0:00 means done", () => {
    expect(formatRest(90)).toBe("1:30");
    expect(formatRest(44.2)).toBe("0:45");
    expect(formatRest(-3)).toBe("0:00");
  });
});

describe("parseWeight", () => {
  it("takes kg as typed, empty as bodyweight", () => {
    expect(parseWeight("42.5")).toBe(42.5);
    expect(parseWeight("42,5")).toBe(42.5);
    expect(parseWeight("41.3")).toBe(41.5);
    expect(parseWeight("")).toBeNull();
    expect(parseWeight("0")).toBeNull();
    expect(parseWeight("abc")).toBeNull();
  });
});
