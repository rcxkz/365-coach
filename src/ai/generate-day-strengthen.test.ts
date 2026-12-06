import { beforeAll, describe, expect, it } from "vitest";
import { describeForToday, generateDay } from "./generate-day";
import { EXERCISE_LIBRARY } from "@/data/library";
import { upsertExercises } from "@/data/repos/exercises";
import { upsertOpenPainFlag, resolvePainFlag } from "@/data/repos/pain";
import { saveProfile } from "@/data/repos/profile";
import { getWorkoutByDate } from "@/data/repos/workouts";
import { KNEE_BLOCK_IDS } from "@/domain/strengthen";

const roles = async (date: string) =>
  (await getWorkoutByDate(date))!.exercises.map((e) => e.libraryExerciseId ?? "");

describe("strengthening the knees, end to end", () => {
  beforeAll(async () => {
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
    await upsertExercises(EXERCISE_LIBRARY);
    await saveProfile({ strengthen: ["knee"], training: { daysPerWeek: 6 } });
  });

  it("adds the knee block to a lower-body day, starting with a hold", async () => {
    await generateDay("2026-05-04", { entryKey: "B" });
    const planned = await roles("2026-05-04");
    const knee = planned.filter((id) => KNEE_BLOCK_IDS.includes(id));
    expect(knee.length).toBeGreaterThanOrEqual(2);
    expect(knee).toContain("wall_sit");
    expect(knee).not.toContain("step_down");
    // After the main work, before core and stretching.
    expect(planned.indexOf("wall_sit")).toBeGreaterThan(3);
  });

  it("leaves upper days alone", async () => {
    await generateDay("2026-05-05", { entryKey: "A" });
    expect((await roles("2026-05-05")).filter((id) => KNEE_BLOCK_IDS.includes(id))).toEqual([]);
  });

  it("keeps to the gentle holds while the knee is sore", async () => {
    const flag = await upsertOpenPainFlag({ location: "knee", severity: 2 });
    try {
      await generateDay("2026-05-06", { entryKey: "B" });
      expect(await roles("2026-05-06")).not.toContain("step_down");
    } finally {
      await resolvePainFlag(flag.id);
    }
  });

  it("can describe a removed exercise as today's plan would, for undo", async () => {
    const back = await describeForToday("2026-05-04", "goblet_squat", 16);
    expect(back).toMatchObject({ libraryExerciseId: "goblet_squat", name: "Goblet Squat", targetWeightKg: 16 });
    expect(await describeForToday("2026-05-04", "not_an_exercise", null)).toBeNull();
  });
});
