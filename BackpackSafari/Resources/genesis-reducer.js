// Built from Backpack Capture 0.17.0 (MIT), src/genesis-reducer.js, comments removed. Change it there, not here.
(function(global) {
  const core = global.BackpackCoreReduce;
  function checkGenesisShape(text) {
    return /\bRoom\b/i.test(text) || /\bPeriod\s+[A-Za-z0-9]\b/.test(text);
  }
  const GRADEBOOK_SHAPES = {
    weeklysummary: /\[aria-label\] Course: |Print Assignments this Week/,
    listassignments: /Search for assignments/,
    coursesummary: /Course Summary for/
  };
  function tab3Of(url) {
    try {
      return new URL(url).searchParams.get("tab3");
    } catch (e) {
      return null;
    }
  }
  function pageShapeOk(url, text) {
    const shape = GRADEBOOK_SHAPES[tab3Of(url)];
    return shape ? shape.test(text) : checkGenesisShape(text);
  }
  function looksLikeLoginWall(url, text) {
    if (!/\/genesis\/parents/i.test(url)) return true;
    const hasLoginCue = /user\s*name|password|log\s*in|sign\s*in/i.test(text);
    return hasLoginCue && !pageShapeOk(url, text);
  }
  function studentsOnPage(root) {
    const out = [];
    for (const a of root.querySelectorAll("#selectableStudents a[onclick]")) {
      const m = /selectStudent\('(\d+)'\)/.exec(a.getAttribute("onclick") || "");
      if (!m) continue;
      const texts = [];
      const doc = a.ownerDocument;
      const walker = doc.createTreeWalker(
        a,
        4
        /* NodeFilter.SHOW_TEXT */
      );
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = (n.nodeValue || "").replace(/\s+/g, " ").trim();
        if (t) texts.push(t);
      }
      if (texts.length) out.push({ id: m[1], name: texts[0], school: texts[1] || null });
    }
    return out;
  }
  const COURSE_OPTIONS = "#fldCourse option";
  function coursesOnPage(root) {
    const out = [];
    for (const o of root.querySelectorAll(COURSE_OPTIONS)) {
      const value = o.getAttribute("value") || "";
      if (/^\d+:\d+$/.test(value)) out.push({ value, name: o.textContent.replace(/\s+/g, " ").trim() });
    }
    return out;
  }
  function studentIdFromUrl(url) {
    try {
      const params = new URL(url).searchParams;
      return params.get("studentid") || null;
    } catch {
      return null;
    }
  }
  const SKIP_SELECTORS = ["#google_translate_element"];
  function reduce(rootElement, options) {
    const opts = options || {};
    const base = core.reduce(rootElement, { skipSelectors: SKIP_SELECTORS, valueSelectors: [COURSE_OPTIONS] });
    return {
      ...base,
      shapeOk: pageShapeOk(opts.url || "", base.text),
      loginWall: looksLikeLoginWall(opts.url || "", base.text),
      genesis: { students: studentsOnPage(rootElement), courses: coursesOnPage(rootElement) }
    };
  }
  global.BackpackGenesisReducer = {
    reduceNode: core.reduceNode,
    flattenToText: core.flattenToText,
    checkGenesisShape,
    pageShapeOk,
    looksLikeLoginWall,
    studentIdFromUrl,
    studentsOnPage,
    coursesOnPage,
    reduce
  };
})(typeof window !== "undefined" ? window : globalThis);
