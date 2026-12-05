// Route handler tests for /api/properties with the MySQL pool mocked, so they
// run without Docker. They check what each route sends to the database (SQL
// shape and placeholder values) and how it turns the result into a response.
// tests/integration/ checks the same routes against real data.
jest.mock("../src/db", () => ({ query: jest.fn() }));

const request = require("supertest");
const app = require("../src/app");
const pool = require("../src/db");

const LISTING = {
  L_ListingID: "123456789",
  L_Address: "1 Main St",
  L_City: "Irvine",
  L_State: "CA",
  L_Zip: "92618",
  L_SystemPrice: 950000,
  L_Keyword2: 3,
  LM_Dec_3: 2.5,
  LM_Int2_3: 1800,
  L_Photos: '["https://example.com/a.jpg","https://example.com/b.jpg"]',
};

// searchProperties runs two queries at once: the page of rows and a COUNT(*)
// for the total. Each call is answered by looking at its SQL, so the order in
// which Promise.all starts them doesn't matter.
function mockSearch(rows, total = rows.length) {
  pool.query.mockImplementation(async (sql) =>
    sql.includes("COUNT(*)") ? [[{ total }]] : [rows]
  );
}

const pageCall = () => pool.query.mock.calls.find(([sql]) => !sql.includes("COUNT(*)"));
const countCall = () => pool.query.mock.calls.find(([sql]) => sql.includes("COUNT(*)"));

beforeEach(() => {
  pool.query.mockReset();
});

describe("GET /api/properties", () => {
  describe("success", () => {
    test("returns the page with total, limit and offset, defaulting to 20 from 0", async () => {
      mockSearch([LISTING], 57);
      const res = await request(app).get("/api/properties").expect(200);

      expect(res.body).toMatchObject({ total: 57, limit: 20, offset: 0 });
      expect(res.body.results).toHaveLength(1);
      expect(res.body.results[0].L_ListingID).toBe("123456789");
      // LIMIT and OFFSET are the last two placeholders of the page query
      expect(pageCall()[1]).toEqual([20, 0]);
    });

    test("parses L_Photos from its JSON text into an array", async () => {
      mockSearch([LISTING]);
      const res = await request(app).get("/api/properties").expect(200);
      expect(res.body.results[0].L_Photos).toEqual([
        "https://example.com/a.jpg",
        "https://example.com/b.jpg",
      ]);
    });

    test.each([
      ["null", null],
      ["an empty string", ""],
      ["malformed JSON", "[not json"],
      ["a JSON value that isn't an array", '{"url":"x"}'],
    ])("turns L_Photos stored as %s into []", async (_label, raw) => {
      mockSearch([{ ...LISTING, L_Photos: raw }]);
      const res = await request(app).get("/api/properties").expect(200);
      expect(res.body.results[0].L_Photos).toEqual([]);
    });

    test("returns an empty page, not an error, when nothing matches", async () => {
      mockSearch([], 0);
      const res = await request(app).get("/api/properties?city=Nowhere").expect(200);
      expect(res.body).toEqual({ total: 0, limit: 20, offset: 0, results: [] });
    });
  });

  describe("pagination", () => {
    test("passes limit and offset to the page query and echoes them back", async () => {
      mockSearch([LISTING], 100);
      const res = await request(app).get("/api/properties?limit=10&offset=20").expect(200);
      expect(res.body).toMatchObject({ limit: 10, offset: 20, total: 100 });
      expect(pageCall()[1]).toEqual([10, 20]);
    });

    test("the count query gets no LIMIT/OFFSET, so total covers every page", async () => {
      mockSearch([LISTING], 100);
      await request(app).get("/api/properties?limit=10&offset=20").expect(200);
      expect(countCall()[0]).not.toContain("LIMIT");
      expect(countCall()[1]).toEqual([]);
    });

    test("accepts the maximum limit of 100", async () => {
      mockSearch([]);
      await request(app).get("/api/properties?limit=100").expect(200);
      expect(pageCall()[1]).toEqual([100, 0]);
    });
  });

  describe("filters", () => {
    test.each([
      ["city", "city=Irvine", "LOWER(TRIM(L_City)) = LOWER(TRIM(?))", "Irvine"],
      ["zipcode (prefix match, so ZIP+4 values also match)", "zipcode=92618", "L_Zip LIKE ?", "92618%"],
      ["minPrice", "minPrice=500000", "L_SystemPrice >= ?", 500000],
      ["maxPrice", "maxPrice=900000", "L_SystemPrice <= ?", 900000],
      ["beds (3 means 3 or more)", "beds=3", "L_Keyword2 >= ?", 3],
      ["baths (fractional allowed)", "baths=2.5", "LM_Dec_3 >= ?", 2.5],
    ])("%s", async (_label, qs, condition, value) => {
      mockSearch([LISTING]);
      await request(app).get(`/api/properties?${qs}`).expect(200);

      expect(pageCall()[0]).toContain(condition);
      expect(pageCall()[1]).toEqual([value, 20, 0]);
      // The count must apply the same filter, or total would count every listing
      expect(countCall()[0]).toContain(condition);
      expect(countCall()[1]).toEqual([value]);
    });

    test("combines filters with AND and keeps placeholders in order", async () => {
      mockSearch([LISTING]);
      await request(app)
        .get("/api/properties?city=Irvine&minPrice=300000&maxPrice=900000&beds=3&baths=2")
        .expect(200);

      expect(countCall()[0]).toContain(
        "WHERE LOWER(TRIM(L_City)) = LOWER(TRIM(?)) AND L_SystemPrice >= ? AND L_SystemPrice <= ? AND L_Keyword2 >= ? AND LM_Dec_3 >= ?"
      );
      expect(countCall()[1]).toEqual(["Irvine", 300000, 900000, 3, 2]);
      expect(pageCall()[1]).toEqual(["Irvine", 300000, 900000, 3, 2, 20, 0]);
    });

    test("trims values and treats blank params as not provided", async () => {
      mockSearch([LISTING]);
      await request(app).get("/api/properties?city=%20Irvine%20&zipcode=&beds=").expect(200);
      expect(countCall()[1]).toEqual(["Irvine"]);
    });

    test("user input never goes into the SQL text, only into placeholders", async () => {
      mockSearch([]);
      const city = "x' OR '1'='1";
      await request(app).get(`/api/properties?city=${encodeURIComponent(city)}`).expect(200);
      expect(pageCall()[0]).not.toContain(city);
      expect(pageCall()[1][0]).toBe(city);
    });

    test("sortBy and sortOrder build the ORDER BY clause", async () => {
      mockSearch([LISTING]);
      await request(app).get("/api/properties?sortBy=L_SystemPrice&sortOrder=desc").expect(200);
      expect(pageCall()[0]).toContain("ORDER BY L_SystemPrice IS NULL, L_SystemPrice DESC, id DESC");
    });
  });

  describe("invalid input returns 400 without querying the database", () => {
    test.each([
      ["limit=0", "limit must be a whole number between 1 and 100"],
      ["limit=101", "limit must be a whole number between 1 and 100"],
      ["limit=ten", "limit must be a whole number between 1 and 100"],
      ["offset=-1", "offset must be a whole number of 0 or more"],
      ["offset=1.5", "offset must be a whole number of 0 or more"],
      ["zipcode=9261", "zipcode must be exactly 5 digits"],
      ["zipcode=abcde", "zipcode must be exactly 5 digits"],
      [`city=${"a".repeat(51)}`, "city must be 50 characters or fewer"],
      ["city=Irvine&city=Tustin", "city must be a single value"],
      ["minPrice=cheap", "minPrice must be a whole number of 0 or more"],
      ["maxPrice=-5", "maxPrice must be a whole number of 0 or more"],
      ["minPrice=900000&maxPrice=100000", "minPrice cannot be greater than maxPrice"],
      ["beds=two", "beds must be a whole number between 0 and 100"],
      ["baths=2.5.1", "baths must be a number between 0 and 100 (e.g. 2 or 2.5)"],
      ["sortBy=ListPrice", "sortBy must be one of: L_SystemPrice, ListingContractDate, LM_Int2_3, L_Keyword2"],
      ["sortBy=L_SystemPrice&sortOrder=up", "sortOrder must be asc or desc"],
      ["sortOrder=desc", "sortOrder requires sortBy"],
    ])("%s", async (qs, message) => {
      const res = await request(app).get(`/api/properties?${qs}`).expect(400);
      expect(res.body.details).toEqual([message]);
      expect(pool.query).not.toHaveBeenCalled();
    });

    test("reports every bad param at once", async () => {
      const res = await request(app).get("/api/properties?limit=0&zipcode=1&beds=x").expect(400);
      expect(res.body.details).toHaveLength(3);
      expect(res.body.error).toBe(res.body.details.join("; "));
    });
  });

  test("a database failure returns 500", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    pool.query.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const res = await request(app).get("/api/properties").expect(500);
    expect(res.body).toEqual({ error: "Internal server error" });
    console.error.mockRestore();
  });
});

describe("GET /api/properties/:id", () => {
  test("returns the property with photos parsed", async () => {
    pool.query.mockResolvedValueOnce([[{ ...LISTING, L_Remarks: "Lovely home" }]]);
    const res = await request(app).get("/api/properties/123456789").expect(200);

    expect(res.body).toMatchObject({ L_ListingID: "123456789", L_Remarks: "Lovely home" });
    expect(res.body.L_Photos).toHaveLength(2);
    expect(pool.query.mock.calls[0][1]).toEqual(["123456789"]);
  });

  test("returns 404 when no listing has the ID", async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = await request(app).get("/api/properties/999999999").expect(404);
    expect(res.body.error).toBe("No property found with listing ID 999999999");
  });

  test.each([
    ["letters", "abc"],
    ["a negative number", "-5"],
    ["a decimal", "12.5"],
    ["more than 20 digits", "1".repeat(21)],
  ])("returns 400 for %s, without querying", async (_label, id) => {
    const res = await request(app).get(`/api/properties/${id}`).expect(400);
    expect(res.body.error).toBe("Listing ID must be a number of 1 to 20 digits");
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe("GET /api/properties/:id/openhouses", () => {
  const OPEN_HOUSE = {
    id: 1,
    L_ListingID: "123456789",
    OpenHouseDate: "2026-09-27",
    OH_StartTime: "13:00:00",
    OH_EndTime: "16:00:00",
    all_data: '{"OpenHouseRemarks":"Bring snacks"}',
  };

  test("returns the property's open houses", async () => {
    pool.query
      .mockResolvedValueOnce([[{ 1: 1 }]]) // property exists
      .mockResolvedValueOnce([[OPEN_HOUSE]]);
    const res = await request(app).get("/api/properties/123456789/openhouses").expect(200);

    expect(res.body).toEqual([OPEN_HOUSE]);
    expect(pool.query.mock.calls[1][0]).toContain("ORDER BY OpenHouseDate, OH_StartTime, id");
    expect(pool.query.mock.calls[1][1]).toEqual(["123456789"]);
  });

  test("returns [] for a real property with no open houses", async () => {
    pool.query.mockResolvedValueOnce([[{ 1: 1 }]]).mockResolvedValueOnce([[]]);
    const res = await request(app).get("/api/properties/123456789/openhouses").expect(200);
    expect(res.body).toEqual([]);
  });

  test("returns 404 for an unknown property, without looking up open houses", async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = await request(app).get("/api/properties/999999999/openhouses").expect(404);
    expect(res.body.error).toBe("No property found with listing ID 999999999");
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test("returns 400 for an invalid ID, without querying", async () => {
    await request(app).get("/api/properties/abc/openhouses").expect(400);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
