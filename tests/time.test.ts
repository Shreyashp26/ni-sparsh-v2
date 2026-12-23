import { describe, expect, it } from "vitest";
import { describeWhen, parseWhen } from "@/core/time";

const now = new Date(2026, 11, 23, 14, 0, 0); // Wed 23 Dec 2026, 14:00 local
const at = (d: Date) => [d.getDate(), d.getHours(), d.getMinutes()];

describe("parseWhen", () => {
  it("handles durations", () => {
    expect(parseWhen("call mom in 10 minutes", now)).toMatchObject({ rest: "call mom" });
    expect(parseWhen("in 10 minutes", now)!.at.getTime() - now.getTime()).toBe(600_000);
    expect(parseWhen("in an hour", now)!.at.getTime() - now.getTime()).toBe(3_600_000);
    expect(parseWhen("in half an hour", now)!.at.getTime() - now.getTime()).toBe(1_800_000);
    expect(parseWhen("in two hours", now)!.at.getTime() - now.getTime()).toBe(7_200_000);
    expect(parseWhen("for 5 minutes", now)!.at.getTime() - now.getTime()).toBe(300_000);
    expect(parseWhen("in 30 seconds", now)!.at.getTime() - now.getTime()).toBe(30_000);
  });
  it("handles clock times, rolling to tomorrow when the time has passed", () => {
    expect(at(parseWhen("at 5pm", now)!.at)).toEqual([23, 17, 0]);
    expect(at(parseWhen("at 7am", now)!.at)).toEqual([24, 7, 0]);
    expect(at(parseWhen("at 5:30 pm", now)!.at)).toEqual([23, 17, 30]);
    expect(at(parseWhen("at 12am", now)!.at)).toEqual([24, 0, 0]);
    expect(at(parseWhen("at 12pm", now)!.at)).toEqual([24, 12, 0]); // noon today is already past
  });
  it("guesses am or pm for a bare hour", () => {
    expect(at(parseWhen("at 5", now)!.at)).toEqual([23, 17, 0]);
    expect(at(parseWhen("at 9", now)!.at)).toEqual([23, 21, 0]);
  });
  it("handles days and parts of the day", () => {
    expect(at(parseWhen("tomorrow at 9", now)!.at)).toEqual([24, 9, 0]);
    expect(at(parseWhen("tomorrow", now)!.at)).toEqual([24, 9, 0]);
    expect(at(parseWhen("tomorrow evening", now)!.at)).toEqual([24, 18, 0]);
    expect(at(parseWhen("tonight", now)!.at)).toEqual([23, 20, 0]);
    expect(at(parseWhen("today at 6pm", now)!.at)).toEqual([23, 18, 0]);
  });
  it("removes the time from the remaining text", () => {
    expect(parseWhen("call the dentist tomorrow at 9am", now)!.rest).toBe("call the dentist");
    expect(parseWhen("at 5pm buy milk", now)!.rest).toBe("buy milk");
  });
  it("returns null when there is no time, or the time is impossible", () => {
    expect(parseWhen("buy milk", now)).toBeNull();
    expect(parseWhen("at 25:00", now)).toBeNull();
    expect(parseWhen("today at 9am", now)).toBeNull(); // 9am is already past today
  });
});

describe("describeWhen", () => {
  it("speaks naturally", () => {
    expect(describeWhen(new Date(now.getTime() + 600_000), now)).toBe("in 10 minutes");
    expect(describeWhen(new Date(2026, 11, 23, 18, 0), now)).toBe("at 18:00");
    expect(describeWhen(new Date(2026, 11, 24, 9, 0), now)).toBe("tomorrow at 09:00");
  });
});
