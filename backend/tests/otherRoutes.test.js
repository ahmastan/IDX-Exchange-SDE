// /api/openhouses, /api/health and unknown routes, with the MySQL pool mocked.
jest.mock("../src/db", () => ({ query: jest.fn() }));

const request = require("supertest");
const app = require("../src/app");
const pool = require("../src/db");

beforeEach(() => {
  pool.query.mockReset();
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => console.error.mockRestore());

describe("GET /api/openhouses", () => {
  test("returns the open houses in the range, passing both dates to the query", async () => {
    const rows = [{ id: 1, L_ListingID: "123456789", OpenHouseDate: "2026-09-27" }];
    pool.query.mockResolvedValueOnce([rows]);
    const res = await request(app)
      .get("/api/openhouses?startDate=2026-09-01&endDate=2026-09-30")
      .expect(200);

    expect(res.body).toEqual(rows);
    expect(pool.query.mock.calls[0][1]).toEqual(["2026-09-01", "2026-09-30"]);
  });

  test("returns [] for a range with no open houses", async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = await request(app)
      .get("/api/openhouses?startDate=2026-01-01&endDate=2026-01-01")
      .expect(200);
    expect(res.body).toEqual([]);
  });

  test.each([
    ["missing dates", ""],
    ["a reversed range", "startDate=2026-09-30&endDate=2026-09-01"],
    ["an impossible date", "startDate=2026-02-30&endDate=2026-03-01"],
  ])("returns 400 for %s, without querying", async (_label, qs) => {
    const res = await request(app).get(`/api/openhouses?${qs}`).expect(400);
    expect(res.body.error).toEqual(expect.any(String));
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe("GET /api/health", () => {
  test("reports ok when the database answers", async () => {
    pool.query.mockResolvedValueOnce([[{ 1: 1 }]]);
    const res = await request(app).get("/api/health").expect(200);
    expect(res.body).toEqual({ status: "ok", database: "connected" });
  });

  test("reports 500 when the database is unreachable", async () => {
    pool.query.mockRejectedValueOnce(Object.assign(new Error("refused"), { code: "ECONNREFUSED" }));
    const res = await request(app).get("/api/health").expect(500);
    expect(res.body).toMatchObject({ status: "error", database: "disconnected" });
  });
});

test("unknown routes return a JSON 404", async () => {
  const res = await request(app).get("/api/nope").expect(404);
  expect(res.body).toEqual({ error: "Not found" });
});
