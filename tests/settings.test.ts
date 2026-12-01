import { describe, expect, test } from "bun:test";
import { withDefaults } from "../src/shared/settings";

describe("settings from earlier versions", () => {
  test("manuscript settings are kept, and missing ones get defaults", () => {
    const old = { mode: "block", groups: { personal: false, manuscripts: false }, manuscriptRedact: "passages", manuscriptAutoRedact: true } as never;
    const s = withDefaults(old);
    expect(s.mode).toBe("block");
    expect(s.groups.personal).toBe(false);
    expect(s.groups.financial).toBe(true);
    expect(s.groups.manuscripts).toBe(false);
    expect(s.manuscriptRedact).toBe("passages");
    expect(s.manuscriptAutoRedact).toBe(true);
    const fresh = withDefaults({});
    expect(fresh.groups.manuscripts).toBe(true);
    expect(fresh.manuscriptRedact).toBe("whole");
  });
});

describe("Pro became membership", () => {
  test("a tester who had Pro on keeps membership; the old key is dropped", () => {
    const s = withDefaults({ pro: true } as never) as unknown as Record<string, unknown>;
    expect(s.member).toBe(true);
    expect("pro" in s).toBe(false);
  });
  test("new installs are not members", () => {
    expect(withDefaults(undefined).member).toBe(false);
  });
});
