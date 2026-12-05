// Week 9 sorting: validation and ORDER BY building. No database needed.
const { parsePropertyQuery } = require("../src/validation/propertyQuery");
const { buildOrderBy } = require("../src/queries/propertySearch");

describe("parsePropertyQuery: sortBy / sortOrder", () => {
  test("accepts a whitelisted column and defaults to ascending", () => {
    expect(parsePropertyQuery({ sortBy: "L_SystemPrice" }).value.sort).toEqual({
      column: "L_SystemPrice",
      order: "asc",
    });
  });

  test("accepts sortOrder in any case", () => {
    expect(parsePropertyQuery({ sortBy: "ListingContractDate", sortOrder: "DESC" }).value.sort).toEqual({
      column: "ListingContractDate",
      order: "desc",
    });
  });

  test.each([
    ["a RESO name", { sortBy: "ListPrice" }],
    ["an SQL injection attempt", { sortBy: "L_SystemPrice; DROP TABLE rets_property" }],
    ["a column that isn't sortable", { sortBy: "L_Remarks" }],
    ["a bad sortOrder", { sortBy: "L_SystemPrice", sortOrder: "sideways" }],
    ["sortOrder without sortBy", { sortOrder: "desc" }],
    ["sortBy given twice", { sortBy: ["L_SystemPrice", "LM_Int2_3"] }],
  ])("rejects %s", (_, query) => {
    expect(parsePropertyQuery(query).errors).toHaveLength(1);
  });

  test("no sort params means no sort", () => {
    expect(parsePropertyQuery({}).value.sort).toBeUndefined();
  });
});

describe("buildOrderBy", () => {
  test("defaults to the primary key", () => {
    expect(buildOrderBy(undefined)).toBe("ORDER BY id");
  });

  test("puts NULLs last and breaks ties by id in the same direction", () => {
    expect(buildOrderBy({ column: "LM_Int2_3", order: "desc" })).toBe(
      "ORDER BY LM_Int2_3 IS NULL, LM_Int2_3 DESC, id DESC"
    );
  });

  test("refuses a column that isn't whitelisted, even if validation was skipped", () => {
    expect(() => buildOrderBy({ column: "1; DROP TABLE x", order: "asc" })).toThrow();
  });
});
