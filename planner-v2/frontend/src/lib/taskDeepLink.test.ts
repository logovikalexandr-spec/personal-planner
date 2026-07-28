import { describe, expect, it } from "vitest";
import { taskIdFromSearch } from "./taskDeepLink";

describe("taskIdFromSearch", () => {
  it("accepts one positive integer", () => {
    expect(taskIdFromSearch("?task=42")).toBe(42);
  });

  it.each(["", "?task=0", "?task=-1", "?task=abc", "?task=4.2"])(
    "rejects invalid query %s",
    (search) => expect(taskIdFromSearch(search)).toBeNull(),
  );
});
