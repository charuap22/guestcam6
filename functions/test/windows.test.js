// Unit tests for functions/windows.js (no emulator needed, but runs with npm test).

const {describe, it} = require("node:test");
const assert = require("node:assert/strict");
const {addMonths, eventWindows, monthsFrom} = require("../windows");

const iso = (d) => d.toISOString();

describe("monthsFrom", () => {
  it("reads whole months from the plan metadata; anything invalid is 12", () => {
    assert.equal(monthsFrom({metadata: {upload_months: "6"}}, "upload_months"), 6);
    assert.equal(monthsFrom({metadata: {upload_months: " 24 "}}, "upload_months"), 24);
    assert.equal(monthsFrom({metadata: {upload_months: "6.9"}}, "upload_months"), 6);
    assert.equal(monthsFrom({metadata: {upload_months: "0"}}, "upload_months"), 12);
    assert.equal(monthsFrom({metadata: {upload_months: "-3"}}, "upload_months"), 12);
    assert.equal(monthsFrom({metadata: {upload_months: "soon"}}, "upload_months"), 12);
    assert.equal(monthsFrom({metadata: {upload_months: ""}}, "upload_months"), 12);
    assert.equal(monthsFrom({metadata: {}}, "upload_months"), 12);
    assert.equal(monthsFrom(null, "upload_months"), 12);
  });
});

describe("addMonths", () => {
  it("adds calendar months, keeping the time of day", () => {
    assert.equal(iso(addMonths(new Date("2026-12-03T15:30:00Z"), 12)), "2027-12-03T15:30:00.000Z");
    assert.equal(iso(addMonths(new Date("2026-11-30T00:00:00Z"), 3)), "2027-02-28T00:00:00.000Z");
    assert.equal(iso(addMonths(new Date("2027-01-31T00:00:00Z"), 1)), "2027-02-28T00:00:00.000Z");
    assert.equal(iso(addMonths(new Date("2027-08-31T00:00:00Z"), 6)), "2028-02-29T00:00:00.000Z");
  });
});

describe("eventWindows", () => {
  const start = new Date("2026-12-03T00:00:00Z");
  it("uploads and downloads close after the plan's months", () => {
    const w = eventWindows({metadata: {upload_months: "6", download_months: "18"}}, start);
    assert.equal(iso(w.uploadsCloseAt), "2027-06-03T00:00:00.000Z");
    assert.equal(iso(w.siteCloses), "2028-06-03T00:00:00.000Z");
  });
  it("uploads never stay open after downloads close", () => {
    const w = eventWindows({metadata: {upload_months: "24", download_months: "12"}}, start);
    assert.equal(iso(w.uploadsCloseAt), iso(w.siteCloses));
  });
});
