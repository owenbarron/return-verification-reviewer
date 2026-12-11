// Demo data for the Return Verification prototype, shaped like the verification API.
// The clips are test recordings of a return bin. Every scan, container, assignment, user reference and result is made up.
import clips from "./clips.js";

export const TENANT = "usefull";

// GET /api/bins
export const BINS = [
  { tenant: TENANT, bin_id: "PSU-RETURN-01", site: { bin_name: "Return station 01", location_id: "pioneer-state", location_name: "Pioneer State University", data_kind: "live" } },
  { tenant: TENANT, bin_id: "TEST-01", site: { bin_name: "Pi camera test bin", location_id: "test-footage", location_name: "Test footage", data_kind: "test" } },
];
const BIN = BINS[0];

export const ACTIONS = { return_candidate: "Return candidate", not_return: "Not a return", unloading_service: "Unloading / service", unknown: "Unknown" };
export const COUNT_KINDS = ["dishes", "cups", "lids", "other"];
export const MATCH_WINDOW_SECONDS = 120;
export const MAX_CLOCK_UNCERTAINTY = 30;   // above this, no candidates are proposed
export const CORRELATION_RULE = "tenant-bin-capture-window-120s-v2";

const TZ = "-04:00";
const iso = (local) => local + TZ;
const addSeconds = (local, s) => {
  const d = new Date(iso(local)); d.setMilliseconds(d.getMilliseconds() + s * 1000);
  return d.toISOString();
};
const PI_ACTION = { "Return candidate": "return_candidate", "Not a return": "not_return", Unsure: "unknown" };
const SPECIAL = {
  "clip-120740": { clock_uncertainty_seconds: 3600 },
  "clip-120812": { state: "failed", error: "Video decode failed: unsupported codec profile" },
  "clip-124758": { state: "processing" },
};

function cloudResult(pi, i) {
  const action = pi === "unknown" ? "unknown" : pi === "not_return" && i % 3 === 0 ? "return_candidate" : pi;
  return {
    schema_version: "cloud-result-v1", action, confidence: null,
    classification: action === "return_candidate" ? "valid_return" : action === "not_return" ? "no_return" : "ambiguous_review",
    algorithm_version: "cloud-temporal-demo", analysis_kind: "cloud_temporal", calibration: "not_available",
    finding: { counts: null, items: [], calibrated: false },
    decision: { policy_version: "shadow-v1", review_required: true, customer_writeback: false },
    evidence: { quality_flags: i === 11 ? ["low_light"] : [] },
  };
}

// GET /api/events
export const EVENTS = clips.map((c, i) => {
  const special = SPECIAL[c.id] || {};
  const state = special.state || "ready";
  const pi = PI_ACTION[c.pi.verdict];
  return {
    id: c.id, external_id: c.source, tenant: TENANT, bin_id: BIN.bin_id, device: "pi-return-01", site: BIN.site,
    clip_src: c.src,                                   // stands in for GET /api/events/{id}/clip
    media: { object: `verification/clips/${c.id}.mp4` },
    payload: {
      event_id: c.source, captured_start: iso(c.start), captured_end: addSeconds(c.start, c.duration),
      clock_uncertainty_seconds: special.clock_uncertainty_seconds ?? 2,
      pi: { action: pi, algorithm_version: "pi-capture-pilot-v1", notes: c.pi.saw === "nothing" ? "" : `Saw: ${c.pi.saw}`,
        simulated: false, confidence: null, counts: null, items: [] },
    },
    state, error: special.error || null,
    result: state === "ready" ? cloudResult(pi, i) : null,
    revision: 0, associations: [], reviews: [],
  };
});

// Scan ledger: tenants/{tenant}/scans/{scan_id}. event_id is set when a reviewer links the scan.
const scan = (assignment, container_id, hms, user_ref) => ({
  scan_id: `a${assignment}`, tenant_id: TENANT, bin_id: BIN.bin_id, scanned_at: iso(`2026-10-20T${hms}`),
  container_id, assignment_id: String(assignment), user_ref, simulated: true, event_id: null,
});
export const SCANS = [
  scan(481203, "Gentle Amber Heron", "12:02:46", "usr_7f3a91c2"),
  scan(481204, "Brisk Cobalt Otter", "12:04:49", "usr_2b60d4e8"),
  scan(481205, "Quiet Saffron Wren", "12:04:51", "usr_2b60d4e8"),
  scan(481206, "Lucky Jade Bison", "12:04:53", "usr_2b60d4e8"),
  scan(481207, "Mellow Coral Finch", "12:05:17", "usr_c41e7a05"),
  scan(481208, "Steady Indigo Moose", "12:05:27", "usr_98d2f6b1"),
  scan(481209, "Bright Olive Lynx", "12:05:36", "usr_5e0c3a77"),
  scan(481210, "Swift Russet Crane", "12:05:38", "usr_5e0c3a77"),
  scan(481211, "Calm Teal Badger", "12:06:03", "usr_d7a4410f"),
  scan(481212, "Noble Ivory Gecko", "12:07:23", "usr_31bb8e6c"),
  scan(481214, "Daring Plum Falcon", "12:09:27", "usr_a05f2d93"),
  scan(481215, "Fuzzy Scarlet Ibis", "12:10:04", "usr_6c9e1b48"),
  scan(481213, "Rapid Silver Koala", "12:16:02", "usr_f28a07d5"),   // no event within the window
  scan(481216, "Humble Mint Puffin", "12:30:26", "usr_none"),       // container was not checked out
  scan(481217, "Jolly Copper Lemur", "12:32:35", "usr_e3d5c902"),
  scan(481218, "Brave Azure Hare", "12:32:37", "usr_e3d5c902"),
  scan(481219, "Witty Umber Tapir", "12:47:55", "usr_4b17a6fe"),
];

// Two reviews already saved, so the Reviewed filter and review history have content.
function seedReview(eventId, scanIds, action, counts, minutesLater) {
  const e = EVENTS.find((x) => x.id === eventId);
  const associations = scanIds.map((scan_id, i) => ({ item_ref: `item-${i + 1}`, scan_id }));
  e.reviews.push({ id: 1, event_id: e.id, reviewer: "alex@example.com",
    created: addSeconds(e.payload.captured_start.slice(0, 19), minutesLater * 60),
    payload: { action, scan_id: null, dishes: 0, cups: 0, lids: 0, other: 0, ...counts, notes: "", expected_revision: 0, associations } });
  e.revision = 1; e.associations = associations;
  scanIds.forEach((id) => (SCANS.find((s) => s.scan_id === id).event_id = e.id));
}
seedReview("clip-120250", ["a481203"], "return_candidate", { cups: 1 }, 38);
seedReview("clip-120930", ["a481214"], "return_candidate", { dishes: 1 }, 32);
