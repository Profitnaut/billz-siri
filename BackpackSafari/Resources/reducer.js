// Built from Backpack Capture 0.17.0 (MIT), src/reducer.js, comments removed. Change it there, not here.
(function(global) {
  const core = global.BackpackCoreReduce;
  function checkClassroomShape(reducedTree) {
    let found = false;
    function walk(node) {
      if (found || !node) return;
      const label = node.attrs && node.attrs["aria-label"];
      if (label && /^(Assignment|Material|Announcement)/i.test(label)) {
        found = true;
        return;
      }
      for (const child of node.children || []) walk(child);
    }
    walk(reducedTree);
    return found;
  }
  function looksLikeLoginWall(url, reducedTree) {
    if (/^https:\/\/accounts\.google\.com/.test(url)) return true;
    const text = core.flattenToText(reducedTree);
    const hasPasswordCue = /sign in|verify it's you|choose an account/i.test(text);
    const hasWorkItem = checkClassroomShape(reducedTree);
    return hasPasswordCue && !hasWorkItem;
  }
  function accountIndexFromUrl(url) {
    const m = /\/u\/(\d+)\//.exec(url);
    return m ? Number(m[1]) : null;
  }
  const REFRESH_MESSAGE = /Refresh your browser to update this page/i;
  function looksStuckNeedingRefresh(reducedTree) {
    return REFRESH_MESSAGE.test(core.flattenToText(reducedTree));
  }
  function isClassId(token) {
    if (!token || token.length < 8) return false;
    try {
      const b64 = token.replace(/-/g, "+").replace(/_/g, "/");
      return /^\d+$/.test(global.atob(b64 + "=".repeat((4 - b64.length % 4) % 4)));
    } catch (e) {
      return false;
    }
  }
  function classIdFromUrl(url) {
    const m = /\/(?:c|w)\/([A-Za-z0-9_-]+)(?:[/?#]|$)/.exec(url || "");
    return m && isClassId(m[1]) ? m[1] : null;
  }
  function classIdsIn(el) {
    const ids = [];
    for (const m of (el.getAttribute("data-p") || "").matchAll(/"([A-Za-z0-9_-]+)"/g)) {
      if (isClassId(m[1])) ids.push(m[1]);
    }
    return ids;
  }
  function otherClassViews(rootElement, url) {
    const urlId = classIdFromUrl(url);
    if (!urlId) return { others: [], ready: true };
    const others = [];
    let sawClassView = false;
    let sawUrlView = false;
    rootElement.querySelectorAll("[data-p]").forEach((el) => {
      const ids = classIdsIn(el);
      if (!ids.length) return;
      sawClassView = true;
      if (ids.includes(urlId)) sawUrlView = true;
      else others.push(el);
    });
    return { others, ready: !sawClassView || sawUrlView };
  }
  const DETAIL_HREF_RE = /^https:\/\/classroom\.google\.com\/u\/\d+\/c\/[^/]+\/(a|m)\/[^/]+\/details(?:[/?#]|$)/;
  function parseWorkItemLabel(label) {
    const m = /^(Assignment|Material):\s*(.*?)(?:,\s*due\s+(.+))?$/i.exec(label || "");
    if (!m) return null;
    let title = m[2].trim();
    if (title.length > 1 && title.startsWith('"') && title.endsWith('"')) {
      title = title.slice(1, -1);
    }
    return { kind: m[1].toLowerCase(), title, due: m[3] ? m[3].trim() : null };
  }
  function resolveHref(href, url) {
    try {
      return new global.URL(href, url || void 0).href;
    } catch (e) {
      return null;
    }
  }
  function extractDetailLinks(reducedTree, url) {
    const seen = /* @__PURE__ */ new Set();
    const links = [];
    function walk(node) {
      if (!node) return;
      const attrs = node.attrs;
      if (attrs && attrs.href) {
        const absolute = resolveHref(attrs.href, url);
        const m = absolute && DETAIL_HREF_RE.exec(absolute);
        if (m && !seen.has(absolute)) {
          seen.add(absolute);
          const parsed = parseWorkItemLabel(attrs["aria-label"]);
          links.push({
            href: absolute,
            kind: parsed ? parsed.kind : m[1] === "a" ? "assignment" : "material",
            title: parsed ? parsed.title : null,
            due: parsed ? parsed.due : null
          });
        }
      }
      for (const child of node.children || []) walk(child);
    }
    walk(reducedTree);
    return links;
  }
  function toBase64UrlId(numericString) {
    return global.btoa(numericString).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function reconstructWorkItemLinks(reducedTree, url, ready) {
    const classId = classIdFromUrl(url);
    if (!classId || !ready) return [];
    const acct = accountIndexFromUrl(url) || 0;
    const seenIds = /* @__PURE__ */ new Set();
    const links = [];
    function collectSignals(node, out) {
      if (!node) return;
      if (node.t) {
        const text = node.t.trim();
        if (!out.kind && (text === "Assignment" || text === "Material")) out.kind = text.toLowerCase();
        const dueMatch = /^Due\s+(.+)$/.exec(text);
        if (dueMatch && !out.due) out.due = dueMatch[1].trim();
        if (out._expectCreatedNext && !out.created) {
          out.created = text;
          out._expectCreatedNext = false;
        } else if (text === "Created") {
          out._expectCreatedNext = true;
        }
        return;
      }
      const attrs = node.attrs || {};
      const nestedId = attrs["data-stream-item-id"];
      if (nestedId && nestedId !== out.selfId) return;
      const label = attrs["aria-label"];
      if (label && !out.title && !/^(Assignment|Material) options for/i.test(label)) {
        out.title = label.replace(/\s+(Assignment|Material)$/i, "").trim();
      }
      for (const child of node.children || []) collectSignals(child, out);
    }
    function walk(node) {
      if (!node) return;
      const attrs = node.attrs || {};
      const itemId = attrs["data-stream-item-id"];
      if (itemId && /^\d+$/.test(itemId) && !seenIds.has(itemId)) {
        seenIds.add(itemId);
        const out = { selfId: itemId, kind: null, title: null, due: null, created: null };
        collectSignals(node, out);
        if (out.kind) {
          links.push({
            href: `https://classroom.google.com/u/${acct}/c/${classId}/${out.kind === "assignment" ? "a" : "m"}/${toBase64UrlId(
              itemId
            )}/details`,
            kind: out.kind,
            title: out.title,
            due: out.due,
            created: out.created
          });
        }
      }
      for (const child of node.children || []) walk(child);
    }
    walk(reducedTree);
    return links;
  }
  const COURSE_HREF_RE = /^https:\/\/classroom\.google\.com\/u\/\d+\/c\/([A-Za-z0-9_-]+)(?:[/?#]|$)/;
  function classworkHrefFor(classId, url) {
    const acct = accountIndexFromUrl(url) || 0;
    return `https://classroom.google.com/u/${acct}/w/${classId}/t/all`;
  }
  function extractCourseLinks(reducedTree, url) {
    const seen = /* @__PURE__ */ new Set();
    const links = [];
    function walk(node) {
      if (!node) return;
      const attrs = node.attrs;
      if (attrs && attrs.href) {
        const absolute = resolveHref(attrs.href, url);
        const m = absolute && COURSE_HREF_RE.exec(absolute);
        if (m && isClassId(m[1]) && !seen.has(m[1])) {
          seen.add(m[1]);
          links.push({
            href: absolute,
            classworkHref: classworkHrefFor(m[1], url),
            classId: m[1],
            title: (attrs["aria-label"] || "").trim() || null
          });
        }
      }
      for (const child of node.children || []) walk(child);
    }
    walk(reducedTree);
    return links;
  }
  const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  function resolveClassroomDate(text, now) {
    const m = /\b([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?\b/.exec(text || "");
    if (!m || !(m[1] in MONTHS)) return null;
    const year = m[3] ? Number(m[3]) : now.getFullYear();
    return new Date(year, MONTHS[m[1]], Number(m[2]));
  }
  function schoolYearStart(now) {
    const year = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    return new Date(year, 7, 1);
  }
  function isWithinCurrentSchoolYear(text, now) {
    if (!text) return true;
    if (/^(Today|Tomorrow|Yesterday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i.test(text.trim())) {
      return true;
    }
    const resolved = resolveClassroomDate(text, now);
    if (!resolved) return true;
    return resolved >= schoolYearStart(now);
  }
  function isRecentEnough(link, now) {
    if (link.due) return isWithinCurrentSchoolYear(link.due, now);
    if (link.created) return isWithinCurrentSchoolYear(link.created, now);
    return true;
  }
  function reduce(rootElement, options) {
    const opts = options || {};
    const now = opts.now || /* @__PURE__ */ new Date();
    const views = otherClassViews(rootElement, opts.url || "");
    const base = core.reduce(rootElement, { skipElements: views.others });
    const realLinks = extractDetailLinks(base.tree, opts.url || "");
    const reconstructedLinks = reconstructWorkItemLinks(base.tree, opts.url || "", views.ready);
    const seenHrefs = new Set(realLinks.map((l) => l.href));
    const detailLinks = realLinks.concat(reconstructedLinks.filter((l) => !seenHrefs.has(l.href))).filter((l) => isRecentEnough(l, now));
    return {
      ...base,
      shapeOk: checkClassroomShape(base.tree),
      loginWall: looksLikeLoginWall(opts.url || "", base.tree),
      viewReady: views.ready,
      needsRefresh: looksStuckNeedingRefresh(base.tree),
      detailLinks,
      courseLinks: extractCourseLinks(base.tree, opts.url || "")
    };
  }
  global.BackpackReducer = {
    REFRESH_MESSAGE,
    reduceNode: core.reduceNode,
    flattenToText: core.flattenToText,
    checkClassroomShape,
    looksLikeLoginWall,
    looksStuckNeedingRefresh,
    accountIndexFromUrl,
    classIdFromUrl,
    otherClassViews,
    parseWorkItemLabel,
    extractDetailLinks,
    reconstructWorkItemLinks,
    extractCourseLinks,
    resolveClassroomDate,
    schoolYearStart,
    isWithinCurrentSchoolYear,
    reduce
  };
})(typeof window !== "undefined" ? window : globalThis);
