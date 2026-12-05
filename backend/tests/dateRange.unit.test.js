// parseDateRange, the validator for GET /api/openhouses. No database needed.
const { parseDateRange, MAX_RANGE_DAYS } = require("../src/validation/dateRange");

describe("parseDateRange", () => {
  test("accepts a valid range, including a single day", () => {
    expect(parseDateRange({ startDate: "2026-09-01", endDate: "2026-09-30" }).value).toEqual({
      startDate: "2026-09-01",
      endDate: "2026-09-30",
    });
    expect(parseDateRange({ startDate: "2026-09-20", endDate: "2026-09-20" }).value).toBeDefined();
  });

  test.each([
    ["a missing endDate", { startDate: "2026-09-01" }],
    ["blank dates", { startDate: "", endDate: " " }],
    ["a non-date", { startDate: "next tuesday", endDate: "2026-09-30" }],
    ["an impossible date", { startDate: "2026-02-31", endDate: "2026-03-05" }],
    ["start after end", { startDate: "2026-09-30", endDate: "2026-09-01" }],
    ["a repeated param", { startDate: ["2026-09-01", "2026-09-02"], endDate: "2026-09-30" }],
  ])("rejects %s", (_, query) => {
    expect(parseDateRange(query).errors.length).toBeGreaterThan(0);
  });

  test(`allows exactly ${MAX_RANGE_DAYS} days but not one more`, () => {
    // 2028 is a leap year: Jan 1 - Dec 31 is 366 days
    expect(MAX_RANGE_DAYS).toBe(366);
    expect(parseDateRange({ startDate: "2028-01-01", endDate: "2028-12-31" }).value).toBeDefined();
    expect(parseDateRange({ startDate: "2028-01-01", endDate: "2029-01-01" }).errors).toBeDefined();
  });

  test("accepts a range spanning several months", () => {
    expect(parseDateRange({ startDate: "2026-09-01", endDate: "2026-11-30" }).value).toBeDefined();
  });
});
