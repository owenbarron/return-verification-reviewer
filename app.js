// Return Verification reviewer prototype. One row is one camera event.
// Field names, statuses and the review payload follow the verification API (see data.js).
import { renderShell, openDrawer, message, esc, $, $$, fmtTime } from "./kit/shell.js";
import { BINS, EVENTS, SCANS, ACTIONS, COUNT_KINDS, TENANT, MATCH_WINDOW_SECONDS, MAX_CLOCK_UNCERTAINTY, CORRELATION_RULE } from "./data.js";

const REVIEWER = "alex@example.com";
const secs = (isoTime) => new Date(isoTime).getTime() / 1000;
const binKey = (b) => `${b.tenant}/${b.bin_id}`;
const state = { bin: binKey(BINS[0]), view: "events", filter: "pending", scanFilter: "unlinked", search: "" };

const page = renderShell({
  active: "bins",
  nav: [{ group: "Return verification", items: [
    { key: "locations", label: "Locations", icon: "location" },
    { key: "bins", label: "Return bins", icon: "box" },
  ] }],
  sidebarFooterHtml: '<a href="https://admin.usefull.us/" target="_blank" rel="noreferrer">USEFULL Admin ↗</a>',
  dataNote: "Sample data · not real customers",
  onScope: () => draw(),
});

// ---------- matching rule ----------
// Scans at the same bin whose scan time falls inside the capture window, widened by the
// match window and the Pi's clock uncertainty. Nothing is picked automatically.
function candidatesFor(e) {
  const u = e.payload.clock_uncertainty_seconds;
  if (u > MAX_CLOCK_UNCERTAINTY) return { candidates: [], status: "clock_uncertain" };
  const start = secs(e.payload.captured_start) - MATCH_WINDOW_SECONDS - u;
  const end = secs(e.payload.captured_end) + MATCH_WINDOW_SECONDS + u;
  const candidates = SCANS.filter((s) => s.bin_id === e.bin_id && secs(s.scanned_at) >= start && secs(s.scanned_at) <= end)
    .map((s) => ({ ...s, claimed_elsewhere: s.event_id !== null && s.event_id !== e.id }))
    .sort((a, b) => a.scanned_at.localeCompare(b.scanned_at) || a.scan_id.localeCompare(b.scan_id));
  let status = !candidates.length ? "unmatched" : candidates.length === 1 ? "candidate" : "ambiguous";
  if (e.reviews.at(-1)?.payload.associations.length) status = "human_confirmed";
  return { candidates, status };
}
const isReviewed = (e) => e.reviews.length > 0 && e.reviews.at(-1).payload.expected_revision === e.revision - 1 && e.state === "ready";
const comparison = (e) => {
  const pi = e.payload.pi.action, cloud = e.result?.action;
  return !cloud || pi === "unknown" || cloud === "unknown" ? "insufficient_evidence" : pi === cloud ? "agree" : "disagree";
};
const reviewReason = (e) => isReviewed(e) ? "Decision recorded" : e.state === "failed" ? "Video processing failed"
  : e.state === "awaiting_upload" ? "Waiting for clip upload" : e.state !== "ready" ? "Video is still processing"
  : comparison(e) === "disagree" ? "Pi and cloud results differ" : e.result?.evidence?.quality_flags?.length ? "Video quality needs checking"
  : e.result?.action === "unknown" ? "Action could not be confirmed" : "Needs a human decision";
const reviewPriority = (e) => (isReviewed(e) ? 3 : e.state === "ready" ? 0 : e.state === "failed" ? 1 : 2);
const words = (v) => (v || "not available").replaceAll("_", " ");

// ---------- display helpers ----------
const actionTag = (a) => `<span class="ant-tag ${a === "return_candidate" ? "ant-tag-success" : a === "unknown" || !a ? "" : "ant-tag-warning"}">${esc(ACTIONS[a] || "Unknown")}</span>`;
const statusTag = (e) => isReviewed(e) ? '<span class="ant-tag ant-tag-success">Reviewed</span>'
  : e.state === "ready" ? '<span class="ant-badge-status"><span class="ant-badge-status-dot warning"></span>Needs review</span>'
  : e.state === "failed" ? '<span class="ant-tag ant-tag-error">Failed</span>'
  : `<span class="ant-tag ant-tag-processing">${esc(words(e.state))}</span>`;
function matchTag(e) {
  const { candidates, status } = candidatesFor(e);
  const n = e.associations.length;
  if (status === "human_confirmed") return `<span class="ant-tag ant-tag-success">${n} linked</span>`;
  if (status === "clock_uncertain") return '<span class="ant-tag ant-tag-error">Clock uncertain</span>';
  if (status === "unmatched") return '<span class="ant-tag ant-tag-warning">No scan in window</span>';
  if (status === "candidate") return '<span class="ant-tag">1 candidate</span>';
  return `<span class="ant-tag">${candidates.length} candidates</span>`;
}
const duration = (e) => (secs(e.payload.captured_end) - secs(e.payload.captured_start)).toFixed(1);
const adminAssignment = (id) => `<a href="https://admin.usefull.us/assignments/${esc(id)}" target="_blank" rel="noreferrer" class="nowrap">#${esc(id)} ↗</a>`;
const currentBin = () => BINS.find((b) => binKey(b) === state.bin);
const binEvents = () => EVENTS.filter((e) => binKey(e) === state.bin);
const binScans = () => SCANS.filter((s) => `${s.tenant_id}/${s.bin_id}` === state.bin);

// ---------- page ----------
function draw() {
  const bin = currentBin(), events = binEvents(), scans = binScans();
  const pending = events.filter((e) => !isReviewed(e)).length;
  const unlinked = scans.filter((s) => !s.event_id).length;
  page.innerHTML = `
    <div class="crumbs"><span>Locations</span> › <span>${esc(bin.site.location_name)}</span> › <b>${esc(bin.site.bin_name)}</b></div>
    <div class="page-header">
      <div>
        <h2 class="ant-typography">${state.view === "events" ? "Camera events" : "Return scans"}</h2>
        <div class="page-sub"><span class="ant-tag ${bin.site.data_kind === "live" ? "ant-tag-success" : ""}">${bin.site.data_kind === "live" ? "Live data" : "Test data"}</span>
          <span class="mono">${esc(bin.bin_id)}</span></div>
      </div>
      <div class="ant-space"><button class="ant-btn" id="contract">Data contract</button></div>
    </div>

    <div class="ant-alert ant-alert-info shadow-note">
      <span>ⓘ</span><span><b>Shadow mode.</b> Saving a review writes to the return verification store only
      (<span class="mono">customer_writeback: false</span>). Assignments, fees and notifications in USEFULL don't change.</span>
    </div>

    <div class="toolbar">
      <select class="ant-select" id="bin" aria-label="Return bin">${BINS.map((b) =>
        `<option value="${esc(binKey(b))}" ${binKey(b) === state.bin ? "selected" : ""}>${esc(b.site.location_name)} · ${esc(b.site.bin_name)}</option>`).join("")}</select>
      <div class="ant-segmented" id="view">
        <button class="ant-segmented-item" data-view="events">Camera events</button>
        <button class="ant-segmented-item" data-view="scans">Return scans</button></div>
      <span class="spacer"></span>
      <div class="ant-segmented" id="filter">${(state.view === "events"
        ? [["pending", "Needs review", pending], ["reviewed", "Reviewed", events.length - pending], ["all", "All", events.length]]
        : [["unlinked", "Not linked", unlinked], ["linked", "Linked", scans.length - unlinked], ["all", "All", scans.length]]).map(([k, l, n]) =>
        `<button class="ant-segmented-item" data-filter="${k}">${l} <span class="n">${n}</span></button>`).join("")}</div>
      <label class="ant-input-affix search"><span class="muted">⌕</span><input id="search" placeholder="${state.view === "events" ? "Event ID" : "Container, assignment or user reference"}" value="${esc(state.search)}"></label>
    </div>

    <div id="list"></div>`;

  $("#bin").onchange = (e) => { state.bin = e.target.value; state.search = ""; draw(); };
  $$("#view .ant-segmented-item").forEach((b) => {
    b.classList.toggle("ant-segmented-item-selected", b.dataset.view === state.view);
    b.onclick = () => { state.view = b.dataset.view; state.search = ""; draw(); };
  });
  $$("#filter .ant-segmented-item").forEach((b) => {
    const key = state.view === "events" ? "filter" : "scanFilter";
    b.classList.toggle("ant-segmented-item-selected", b.dataset.filter === state[key]);
    b.onclick = () => { state[key] = b.dataset.filter; draw(); };
  });
  $("#search").oninput = (e) => { state.search = e.target.value; drawList(); };
  $("#contract").onclick = openContract;
  drawList();
}

const visibleEvents = () => {
  const q = state.search.trim().toLowerCase();
  return binEvents()
    .filter((e) => state.filter === "all" || (state.filter === "reviewed" ? isReviewed(e) : !isReviewed(e)))
    .filter((e) => !q || e.external_id.toLowerCase().includes(q))
    .sort((a, b) => reviewPriority(a) - reviewPriority(b) || secs(a.payload.captured_start) - secs(b.payload.captured_start));
};

function drawList() {
  const list = $("#list");
  if (state.view === "scans") return drawScans(list);
  const rows = visibleEvents();
  list.innerHTML = rows.length ? `<div class="ant-table-wrapper"><table class="ant-table middle">
    <thead><tr><th>Recorded</th><th>Event</th><th>Status</th><th>Suggested action</th><th>Scan match</th><th>Reason</th></tr></thead>
    <tbody>${rows.map((e) => `<tr class="clickable" data-id="${e.id}">
      <td class="nowrap">${fmtTime(e.payload.captured_start)} <span class="muted">· ${duration(e)}s</span></td>
      <td class="mono">${esc(e.external_id)}</td>
      <td>${statusTag(e)}</td>
      <td>${actionTag(e.reviews.at(-1)?.payload.action || e.result?.action || e.payload.pi.action)}</td>
      <td>${matchTag(e)}</td>
      <td class="muted">${esc(reviewReason(e))}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="ant-empty">${binEvents().length ? "No camera events match these filters." : "No clips uploaded yet."}</div>`;
  $$("tr.clickable", list).forEach((tr) => tr.addEventListener("click", () => openEvent(tr.dataset.id)));
}

// Return scans view: the one read this prototype adds.
function drawScans(list) {
  const q = state.search.trim().toLowerCase();
  const events = binEvents();
  const rows = binScans().filter((s) => state.scanFilter === "all" || (state.scanFilter === "linked") === Boolean(s.event_id)).filter((s) => !q || `${s.container_id} ${s.assignment_id} ${s.user_ref}`.toLowerCase().includes(q));
  list.innerHTML = `<div class="ant-alert ant-alert-warning shadow-note"><span>!</span><span><b>Proposed.</b> The verification API has no scan listing yet.
      This list reads the scan ledger (<span class="mono">tenants/${TENANT}/scans</span>); a scan's <span class="mono">event_id</span> stays empty until a reviewer links it.
      A scan that never gets linked is the "scanned but never went in" case.</span></div>
    ${rows.length ? `<div class="ant-table-wrapper"><table class="ant-table middle">
    <thead><tr><th>Scanned</th><th>Container</th><th>Assignment</th><th>User reference</th><th>Camera event</th></tr></thead>
    <tbody>${rows.map((s) => {
      const linked = events.find((e) => e.id === s.event_id);
      const near = events.filter((e) => candidatesFor(e).candidates.some((c) => c.scan_id === s.scan_id));
      return `<tr>
        <td class="nowrap">${fmtTime(s.scanned_at)}</td><td>${esc(s.container_id)}</td><td>${adminAssignment(s.assignment_id)}</td>
        <td class="mono muted">${esc(s.user_ref)}</td>
        <td>${linked ? `<span class="ant-tag ant-tag-success">Linked</span> <a href="#" data-open="${linked.id}">${fmtTime(linked.payload.captured_start)}</a>`
          : near.length ? `<span class="ant-tag">Candidate for ${near.length} event${near.length > 1 ? "s" : ""}</span> ${near.slice(0, 3).map((e) => `<a href="#" data-open="${e.id}">${fmtTime(e.payload.captured_start)}</a>`).join(" · ")}${near.length > 3 ? " …" : ""}`
          : `<span class="ant-tag ant-tag-error">No event within ${MATCH_WINDOW_SECONDS} s</span>`}</td></tr>`;
    }).join("")}</tbody></table></div>` : '<div class="ant-empty">No return scans match these filters.</div>'}`;
  $$("[data-open]", list).forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); openEvent(a.dataset.open); }));
}

// ---------- event review drawer ----------
function openEvent(id) {
  const e = EVENTS.find((x) => x.id === id);
  const previous = e.reviews.at(-1)?.payload;
  const { candidates, status } = candidatesFor(e);
  const suggested = previous || e.result?.finding?.counts || e.payload.pi.counts || {};
  const draft = {
    action: previous?.action || e.result?.action || "unknown",
    counts: Object.fromEntries(COUNT_KINDS.map((k) => [k, suggested[k] || 0])),
    links: (previous?.associations || []).map((a) => a.scan_id),
    notes: previous?.notes || "",
  };
  const ready = e.state === "ready";
  const start = secs(e.payload.captured_start);
  const nearest = candidates.filter((c) => !c.claimed_elsewhere)
    .reduce((best, c) => (!best || Math.abs(secs(c.scanned_at) - start) < Math.abs(secs(best.scanned_at) - start) ? c : best), null);

  const scanPanel = status === "clock_uncertain"
    ? `<div class="ant-alert ant-alert-error"><span>!</span><span>The Pi reported a clock uncertainty of ${e.payload.clock_uncertainty_seconds} s (limit ${MAX_CLOCK_UNCERTAINTY} s), so no scans are proposed for this event.</span></div>`
    : !candidates.length
    ? `<div class="ant-alert ant-alert-warning"><span>!</span><span>No scan at this bin within ${MATCH_WINDOW_SECONDS} s of the clip. Something went in without a scan, or this was staff.</span></div>`
    : `<p class="muted hint">Scanned at this bin within ${MATCH_WINDOW_SECONDS} s of the clip. Tick the ones this clip shows going in.</p>
       <div id="scans"></div>`;

  const d = openDrawer({
    title: `Camera event · ${fmtTime(e.payload.captured_start)}`, width: 1120,
    extraHtml: ["Needs a human decision", "Decision recorded"].includes(reviewReason(e)) ? statusTag(e) : `${statusTag(e)} <span class="muted">${esc(reviewReason(e))}</span>`,
    bodyHtml: `<div class="review-grid">
      <div>
        <div class="player">${e.state === "failed" ? `<div class="no-clip"><b>Video processing failed.</b><br>${esc(e.error)}<br><button class="ant-btn" id="retry">Retry processing</button></div>`
          : e.state !== "ready" ? `<div class="no-clip"><b>${esc(words(e.state))}</b><br>The clip can be reviewed once processing finishes.</div>`
          : `<video controls muted playsinline autoplay preload="metadata" src="${esc(e.clip_src)}"></video>`}</div>
        <div class="clip-caption muted"><span class="mono">${esc(e.external_id)}</span> · ${fmtTime(e.payload.captured_start)} · ${duration(e)} s · ${esc(e.device)}</div>

        <h4 class="ant-typography section">Pi and cloud</h4>
        <div class="ant-table-wrapper"><table class="ant-table small">
          <thead><tr><th>Check</th><th>Pi</th><th>Cloud</th><th>Comparison</th></tr></thead>
          <tbody>
            <tr><td>Action</td><td>${actionTag(e.payload.pi.action)}</td><td>${e.result ? actionTag(e.result.action) : '<span class="muted">Pending</span>'}</td><td>${esc(words(comparison(e)))}</td></tr>
            <tr><td>Counts</td><td class="muted">Not reported</td><td class="muted">Not reported</td><td class="muted">—</td></tr>
            <tr><td>Confidence</td><td class="muted" colspan="3">Empty until the model is calibrated</td></tr>
          </tbody></table></div>
        <details class="tech"><summary>Technical details</summary>
          <dl class="ant-descriptions">
            <dt>Event ID</dt><dd class="mono">${esc(e.id)}</dd>
            <dt>State</dt><dd>${esc(words(e.state))} · revision ${e.revision}</dd>
            <dt>Pi version</dt><dd class="mono">${esc(e.payload.pi.algorithm_version)}</dd>
            <dt>Cloud version</dt><dd class="mono">${esc(e.result?.algorithm_version || "—")}</dd>
            <dt>Matching rule</dt><dd class="mono">${CORRELATION_RULE}</dd>
            <dt>Clock uncertainty</dt><dd>${e.payload.clock_uncertainty_seconds} s</dd>
            <dt>Quality flags</dt><dd>${e.result?.evidence.quality_flags.map(words).join(", ") || "None"}</dd>
          </dl>
          <div class="ant-space ns-actions"><button class="ant-btn ant-btn-sm" ${ready ? "" : "disabled"}>Reanalyze clip</button><button class="ant-btn ant-btn-sm">Analysis history</button></div>
        </details>
        ${e.reviews.length ? `<details class="tech"><summary>Review history (${e.reviews.length})</summary>${e.reviews.map((r) =>
          `<p><b>${esc(ACTIONS[r.payload.action])}</b> · ${esc(r.reviewer)} · ${fmtTime(r.created)}<br><span class="muted">${COUNT_KINDS.map((k) => `${r.payload[k]} ${k}`).join(", ")} · ${r.payload.associations.length} scan${r.payload.associations.length === 1 ? "" : "s"} linked${r.payload.notes ? ` · ${esc(r.payload.notes)}` : ""}</span></p>`).join("")}</details>` : ""}
      </div>
      <div>
        <h4 class="ant-typography section first">Decision</h4>
        <div class="ant-form-item-label">Action</div>
        <div class="ant-radio-group" id="action">${Object.entries(ACTIONS).map(([v, l]) => `<button class="ant-radio-button" data-a="${v}">${esc(l)}</button>`).join("")}</div>
        <div class="ant-form-item-label counts-label">Observed counts</div>
        <div class="counts four">${COUNT_KINDS.map((k) => `<label class="count"><span>${k[0].toUpperCase() + k.slice(1)}</span>
          <span class="stepper"><button class="ant-btn ant-btn-sm" data-k="${k}" data-d="-1">−</button><b data-v="${k}">0</b><button class="ant-btn ant-btn-sm" data-k="${k}" data-d="1">+</button></span></label>`).join("")}</div>

        <h4 class="ant-typography section">Return scans <span class="ant-tag match-status" id="match-status"></span></h4>
        ${scanPanel}
        <div id="check" class="verdict"></div>

        <div class="ant-form-item-label counts-label">Notes</div>
        <textarea class="ant-input" id="notes" maxlength="4000" placeholder="Optional">${esc(draft.notes)}</textarea>

        <details class="tech" id="records-wrap"><summary>Records written</summary><div id="records"></div></details>
      </div></div>`,
    footerHtml: `<span class="muted footer-note">Shadow mode: nothing is written to USEFULL.</span>
      <button class="ant-btn" data-close>Cancel</button><button class="ant-btn" id="skip">Skip</button>
      <button class="ant-btn ant-btn-primary" id="save" ${ready ? "" : "disabled"}>Save and next</button>`,
  });
  const el = d.el;

  function paintScans() {
    const box = $("#scans", el);
    if (!box) return;
    box.innerHTML = candidates.map((s) => {
      const off = Math.round(secs(s.scanned_at) - start);
      return `<label class="scan-pick ${draft.links.includes(s.scan_id) ? "current" : ""} ${s.claimed_elsewhere ? "taken" : ""}">
        <input type="checkbox" value="${esc(s.scan_id)}" ${draft.links.includes(s.scan_id) ? "checked" : ""} ${s.claimed_elsewhere || !ready ? "disabled" : ""}>
        <span class="scan-main">${esc(s.container_id)} ${adminAssignment(s.assignment_id)}</span>
        ${s.claimed_elsewhere ? '<span class="ant-tag">Linked elsewhere</span>' : nearest?.scan_id === s.scan_id && !draft.links.length ? '<span class="ant-tag ant-tag-processing">Nearest</span>' : "<span></span>"}
        <span class="muted nowrap">${fmtTime(s.scanned_at)} (${off >= 0 ? "+" : ""}${off} s)</span></label>`;
    }).join("");
    $$("input", box).forEach((cb) => (cb.onchange = () => {
      draft.links = cb.checked ? [...draft.links, cb.value] : draft.links.filter((x) => x !== cb.value);
      paint();
    }));
  }

  // The request body for POST /api/events/{id}/reviews.
  const reviewBody = () => ({ action: draft.action, scan_id: null,
    associations: draft.links.map((scan_id, i) => ({ item_ref: `item-${i + 1}`, scan_id })),
    ...draft.counts, notes: $("#notes", el).value, expected_revision: e.revision });
  // One processed-return record per linked assignment. Field names are a proposal.
  const returnRecords = () => draft.links.map((scan_id) => {
    const s = SCANS.find((x) => x.scan_id === scan_id);
    return { assignment_id: s.assignment_id, scan_id, tenant: e.tenant, bin_id: e.bin_id, event_id: e.id, clip: e.media.object,
      status: draft.action === "return_candidate" ? "validated" : "unvalidated", action: draft.action, confidence: null,
      source: "human_review", reviewer: REVIEWER, review_revision: e.revision + 1 };
  });

  function paint() {
    $$("#action .ant-radio-button", el).forEach((b) => b.classList.toggle("ant-radio-button-checked", b.dataset.a === draft.action));
    $$("[data-v]", el).forEach((b) => (b.textContent = draft.counts[b.dataset.v]));
    paintScans();
    const n = draft.links.length, containers = draft.counts.dishes + draft.counts.cups;
    const liveStatus = n ? "human_confirmed" : status;
    const tag = $("#match-status", el);
    tag.textContent = liveStatus === "human_confirmed" ? `${n} linked` : liveStatus === "clock_uncertain" ? "Clock uncertain" : liveStatus === "unmatched" ? "None in window" : `${candidates.length} candidate${candidates.length === 1 ? "" : "s"}`;
    tag.className = `ant-tag match-status ${liveStatus === "human_confirmed" ? "ant-tag-success" : liveStatus === "clock_uncertain" ? "ant-tag-error" : ""}`;
    const outcome = n ? (draft.action === "return_candidate" ? "validated" : "unvalidated") : null;
    $("#check", el).innerHTML = !n ? '<span class="muted">No scan linked: this review labels the clip only.</span>'
      : `Assignment${n > 1 ? "s" : ""} ${returnRecords().map((r) => `#${r.assignment_id}`).join(", ")}:
         <span class="ant-tag ant-tag-${outcome === "validated" ? "success" : "error"}">${outcome === "validated" ? "Validated return" : "Unvalidated return"}</span>
         ${draft.action === "return_candidate" && containers !== n ? `<span class="ant-tag ant-tag-warning">${n} linked, ${containers} dishes and cups counted</span>` : ""}`;
    const body = reviewBody();
    $("#records", el).innerHTML = `
      <div class="rec-title"><span class="ant-tag">Existing</span> <span class="mono">events/${esc(e.id)}/reviews/${e.revision + 1}</span></div>
      <pre class="json">${esc(JSON.stringify({ id: e.revision + 1, event_id: e.id, reviewer: REVIEWER, payload: body }, null, 1))}</pre>
      <div class="rec-title"><span class="ant-tag">Existing</span> <span class="mono">events/${esc(e.id)}</span> · revision ${e.revision} → ${e.revision + 1}, associations replaced</div>
      ${body.associations.map((a) => `<div class="rec-title"><span class="ant-tag">Existing</span> <span class="mono">tenants/${TENANT}/scans/${esc(a.scan_id)}</span> · event_id = this event</div>`).join("")}
      ${returnRecords().map((r) => `<div class="rec-title"><span class="ant-tag ant-tag-warning">New</span> <span class="mono">returns/${esc(r.assignment_id)}</span></div>
        <pre class="json">${esc(JSON.stringify(r, null, 1))}</pre>`).join("") || '<div class="rec-title muted">No <span class="mono">returns</span> record: no scan linked.</div>'}
      <div class="rec-title muted">USEFULL database: no writes.</div>`;
  }

  $$("#action .ant-radio-button", el).forEach((b) => (b.onclick = () => { if (ready) { draft.action = b.dataset.a; paint(); } }));
  $$("[data-d]", el).forEach((b) => (b.onclick = () => {
    if (!ready) return;
    draft.counts[b.dataset.k] = Math.min(100, Math.max(0, draft.counts[b.dataset.k] + Number(b.dataset.d))); paint();
  }));
  $("#notes", el).oninput = paint;
  $("#retry", el)?.addEventListener("click", () => { e.state = "queued"; e.error = null; message("Requeued for processing"); d.close(); draw(); });

  const next = () => {
    const queue = visibleEvents().filter((x) => !isReviewed(x) && x.state === "ready" && x.id !== e.id);
    const after = queue.find((x) => secs(x.payload.captured_start) > start) || queue[0];
    d.close(); draw(); if (after) openEvent(after.id);
  };
  $("#skip", el).onclick = next;
  $("#save", el).onclick = () => {
    const body = reviewBody();
    // Release this event's old links, claim the new ones, append the review, bump the revision.
    SCANS.forEach((s) => { if (s.event_id === e.id) s.event_id = null; });
    body.associations.forEach((a) => (SCANS.find((s) => s.scan_id === a.scan_id).event_id = e.id));
    e.reviews.push({ id: e.revision + 1, event_id: e.id, reviewer: REVIEWER, created: new Date().toISOString(), payload: body });
    e.revision += 1; e.associations = body.associations;
    message("Review saved");
    next();
  };
  paint();
}

// ---------- data contract ----------
function openContract() {
  const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const m = (t) => `<span class="mono">${t}</span>`;
  openDrawer({
    title: "Data contract", width: 880,
    bodyHtml: `
      <p class="muted">Field names and statuses on this page come from the verification API and can't change. Rows tagged New or Open are not built yet.</p>
      <h4 class="ant-typography section first">Reads</h4>
      <div class="ant-table-wrapper"><table class="ant-table small"><thead><tr><th>Data</th><th>Source</th><th>Fields</th></tr></thead><tbody>
        ${row(["Bins", m("GET /api/bins") + "<br>operator-owned BIN_DIRECTORY", m("tenant, bin_id, bin_name, location_id, location_name, data_kind")])}
        ${row(["Events", m("GET /api/events?bin_id=") + "<br>Firestore " + m("events") + ", latest 500 per bin", m("id, external_id, state, revision, payload.captured_start, payload.captured_end, payload.clock_uncertainty_seconds, payload.pi, result, candidates, match_status, reviews")])}
        ${row(["Clip", m("GET /api/events/{id}/clip"), "MP4 from GCS " + m("verification/clips/{id}.mp4")])}
        ${row(['Scans <span class="ant-tag ant-tag-warning">New</span>', "USEFULL API, returned assignments by client and time window, stored by the verification service in " + m("tenants/{tenant}/scans"), m("scan_id, tenant_id, bin_id, scanned_at, container_id, assignment_id, user_ref")])}
      </tbody></table></div>

      <h4 class="ant-typography section">Writes</h4>
      <div class="ant-table-wrapper"><table class="ant-table small"><thead><tr><th>Record</th><th>Status</th><th>Fields</th></tr></thead><tbody>
        ${row([m("events/{id}/reviews/{revision}"), "Existing", m("action, dishes, cups, lids, other, notes, associations[item_ref, scan_id], expected_revision, reviewer, created, context")])}
        ${row([m("events/{id}"), "Existing", m("revision + 1, associations")])}
        ${row([m("tenants/{tenant}/scans/{scan_id}"), "Existing", m("event_id") + " (one event per scan)"])}
        ${row([m("returns/{assignment_id}"), '<span class="ant-tag ant-tag-warning">New</span>', m("assignment_id, scan_id, tenant, bin_id, event_id, clip, status (validated | unvalidated), action, confidence, source, reviewer, review_revision") + "<br>Field names proposed here"])}
        ${row(["USEFULL database", "None", "No assignment, fee or notification changes (" + m("customer_writeback: false") + ")"])}
      </tbody></table></div>

      <h4 class="ant-typography section">Constraints</h4>
      <ul class="plain">
        <li>One row is one camera event. Navigation is location, then bin, then event.</li>
        <li>Actions: return candidate, not a return, unloading / service, unknown.</li>
        <li>Counts: dishes, cups, lids, other. There are no USEFULL container types on an event or a scan.</li>
        <li>Matching: scans at the same bin within ${MATCH_WINDOW_SECONDS} s of the clip, plus the Pi's clock uncertainty. Over ${MAX_CLOCK_UNCERTAINTY} s of uncertainty, none are proposed. Nothing is linked without a person.</li>
        <li>A scan links to one event. One event can link several scans, each with its own item reference.</li>
        <li>Confidence stays empty until the model is calibrated.</li>
        <li>Reviews are appended, never overwritten. A stale revision is rejected.</li>
        <li>Scans carry an opaque user reference, never a name or email.</li>
      </ul>

      <h4 class="ant-typography section">Open questions</h4>
      <ul class="plain">
        <li><b>Scan ID.</b> The assignments endpoint returns assignments, not scans. This prototype uses the assignment ID.</li>
        <li><b>Bin on a scan.</b> An assignment stores the return location, not the bin. One bin per location works for the pilot, not for a venue with many bins.</li>
        <li><b>Scans that never get linked.</b> Nothing writes an unvalidated record for a scan with no event. The Return scans list shows them; a job or a reviewer action has to close them out.</li>
        <li><b>How USEFULL reads the result.</b> Admin links out to this app, or the USEFULL API reads ${m("returns")}.</li>
        <li><b>Validated rule.</b> Here: linked scan plus action "return candidate" is validated; any other action is unvalidated.</li>
      </ul>`,
    footerHtml: '<button class="ant-btn" data-close>Close</button>',
  });
}
