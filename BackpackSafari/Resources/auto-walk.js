// Built from Backpack Capture 0.17.0 (MIT), src/auto-walk.js, comments removed. Change it there, not here.
(function(global) {
  const DEFAULTS = {
    enabled: false,
    intervalHours: 4,
    // No walks overnight: nothing a parent acts on changes then, and a
    // machine's overnight sleep is exactly what leaves Classroom's SPA
    // stuck mid-walk (see DESIGN.md's circuit-breaker notes).
    quietStartHour: 22,
    quietEndHour: 6
  };
  const MAX_ACCOUNT_INDEX = 9;
  const DETAIL_REFRESH_MS = 24 * 60 * 60 * 1e3;
  function withDefaults(settings) {
    return { ...DEFAULTS, ...settings || {} };
  }
  function homeUrl(accountIndex) {
    const n = Number.isInteger(Number(accountIndex)) && Number(accountIndex) >= 0 ? Number(accountIndex) : 0;
    return `https://classroom.google.com/u/${n}/h`;
  }
  function inQuietHours(date, settings) {
    const { quietStartHour: start, quietEndHour: end } = withDefaults(settings);
    if (start === end) return false;
    const h = date.getHours();
    return start < end ? h >= start && h < end : h >= start || h < end;
  }
  function skipReason(settings, now, lastRun) {
    const s = withDefaults(settings);
    if (!s.enabled) return "disabled";
    if (inQuietHours(now, s)) return "quiet_hours";
    if (lastRun && lastRun.startedAt) {
      const elapsed = now.getTime() - new Date(lastRun.startedAt).getTime();
      if (elapsed < s.intervalHours * 3600 * 1e3 - 5 * 60 * 1e3) return "not_due";
    }
    return null;
  }
  function pruneSeenDetails(seen, nowMs) {
    const kept = {};
    for (const [href, at] of Object.entries(seen || {})) {
      if (nowMs - at < DETAIL_REFRESH_MS) kept[href] = at;
    }
    return kept;
  }
  function mergeSeenDetails(seen, visitedHrefs, nowMs) {
    const merged = { ...seen || {} };
    for (const href of visitedHrefs || []) {
      if (!(href in merged)) merged[href] = nowMs;
    }
    return merged;
  }
  function capturesSince(captures, cutoffIso) {
    if (!cutoffIso) return [...captures || []];
    return (captures || []).filter((c) => c.captured_at > cutoffIso);
  }
  function keepLooking(index, knownAccounts, seenIndices) {
    const highest = Math.max(-1, ...Object.values(knownAccounts || {}).map((k) => k.index), ...seenIndices || []);
    return index < highest && index < MAX_ACCOUNT_INDEX;
  }
  function nextIndex(index, seenIndices) {
    for (let n = index + 1; n <= MAX_ACCOUNT_INDEX; n++) {
      if (!(seenIndices || []).includes(n)) return n;
    }
    return null;
  }
  function knownChildAt(index, knownAccounts) {
    const hit = Object.values(knownAccounts || {}).find((k) => k.index === index);
    return hit ? hit.studentId : null;
  }
  function askAboutSignin({ manual, index, known, accountsEnd }) {
    if (!manual) return false;
    const highest = Math.max(-1, ...Object.values(known || {}).map((k) => k.index));
    if (index <= highest) return true;
    return accountsEnd == null || index < accountsEnd;
  }
  function allFound(children, outcomes) {
    return (children || []).length > 0 && children.every((c) => (outcomes || {})[c.id]);
  }
  function accountOrdinal(index) {
    const n = Number(index) + 1;
    const tens = n % 100;
    const suffix = tens >= 11 && tens <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
    return `${n}${suffix}`;
  }
  function mergeOutcome(previous, next) {
    if (!previous) return next;
    return previous.status === "ok" ? previous : next;
  }
  function latestCapturedAt(captures) {
    let latest = null;
    for (const c of captures || []) {
      if (!latest || c.captured_at > latest) latest = c.captured_at;
    }
    return latest;
  }
  const PUBLISH_BATCH_CHARS = 1e6;
  const PUBLISH_BATCH_PAGES = 40;
  function publishBatches(captures, maxChars = PUBLISH_BATCH_CHARS, maxPages = PUBLISH_BATCH_PAGES) {
    const size = (c) => typeof c.reduced_text === "string" ? c.reduced_text.length : 0;
    const at = (c) => c.captured_at || "";
    const sorted = [...captures || []].sort((a, b) => at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0);
    const batches = [];
    let batch = [];
    let chars = 0;
    for (const c of sorted) {
      const full = batch.length >= maxPages || chars + size(c) > maxChars;
      const sameInstant = batch.length > 0 && at(batch[batch.length - 1]) === at(c);
      if (batch.length && full && !sameInstant) {
        batches.push(batch);
        batch = [];
        chars = 0;
      }
      batch.push(c);
      chars += size(c);
    }
    if (batch.length) batches.push(batch);
    return batches;
  }
  function mergePublishResults(results) {
    const seen = /* @__PURE__ */ new Set();
    const unrouted = [];
    for (const r of results || []) {
      for (const a of r.unrouted_accounts || []) {
        const key = a && a.email ? a.email.toLowerCase() : JSON.stringify(a);
        if (seen.has(key)) continue;
        seen.add(key);
        unrouted.push(a);
      }
    }
    return {
      students: (results || []).flatMap((r) => r.students || []),
      captures_unrouted: (results || []).reduce((n, r) => n + (r.captures_unrouted || 0), 0),
      unrouted_accounts: unrouted
    };
  }
  global.BackpackAutoWalk = {
    DEFAULTS,
    MAX_ACCOUNT_INDEX,
    DETAIL_REFRESH_MS,
    withDefaults,
    homeUrl,
    inQuietHours,
    skipReason,
    pruneSeenDetails,
    mergeSeenDetails,
    capturesSince,
    PUBLISH_BATCH_CHARS,
    PUBLISH_BATCH_PAGES,
    publishBatches,
    mergePublishResults,
    keepLooking,
    nextIndex,
    knownChildAt,
    askAboutSignin,
    allFound,
    accountOrdinal,
    mergeOutcome,
    latestCapturedAt
  };
})(globalThis);
