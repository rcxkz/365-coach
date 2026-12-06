import { describe, expect, it } from "vitest";
import { KNEE_BLOCK_IDS, KNEE_SESSIONS_TO_BUILD, kneeStage, strengthenSections } from "./strengthen";
import { EXERCISE_LIBRARY } from "@/data/library";

const ids = (sections: ReturnType<typeof strengthenSections>) => sections.map((s) => s.exerciseIds);

describe("the knee block", () => {
  it("starts with holds, and builds once sessions are banked", () => {
    expect(kneeStage(0, false)).toBe("foundation");
    expect(kneeStage(KNEE_SESSIONS_TO_BUILD, false)).toBe("build");
    // A sore knee goes back to holds, however far along.
    expect(kneeStage(20, true)).toBe("foundation");
  });

  it("goes on the days that load the legs, not upper days", () => {
    expect(strengthenSections(["knee"], "lower_strength", "foundation")).toHaveLength(3);
    expect(strengthenSections(["knee"], "full_body_hybrid", "build")).toHaveLength(3);
    expect(strengthenSections(["knee"], "upper_pull", "foundation")).toEqual([]);
    expect(strengthenSections([], "lower_strength", "foundation")).toEqual([]);
  });

  it("keeps recovery days to holds and hips", () => {
    const recovery = strengthenSections(["knee"], "recovery", "build");
    expect(recovery.map((s) => s.section.role)).toEqual(["Knee Hold", "Knee Hips"]);
    expect(ids(recovery)[0]).toEqual(["wall_sit"]);
  });

  it("brings in single-leg control at the build stage", () => {
    expect(ids(strengthenSections(["knee"], "lower_strength", "foundation")).flat()).not.toContain("step_down");
    expect(ids(strengthenSections(["knee"], "lower_strength", "build")).flat()).toContain("step_down");
  });

  it("only names exercises the library has, with a no-kit option in every slot", () => {
    const byId = new Map(EXERCISE_LIBRARY.map((e) => [e.id, e]));
    for (const id of KNEE_BLOCK_IDS) expect(byId.has(id), id).toBe(true);
    for (const stage of ["foundation", "build"] as const) {
      for (const { section, exerciseIds } of strengthenSections(["knee"], "lower_strength", stage)) {
        const noKit = exerciseIds.some((id) => byId.get(id)!.equipment.every((e) => e === "bodyweight"));
        expect(noKit, `${stage} ${section.role}`).toBe(true);
      }
    }
  });
});
