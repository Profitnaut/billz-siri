// Built from Backpack Capture 0.17.0 (MIT), src/genesis-walk.js, comments removed. Change it there, not here.
(function(global) {
  const PATH = "/genesis/parents";
  function pageUrl(origin, pairs) {
    return `${origin}${PATH}?${pairs.map(([k, v]) => `${k}=${v}`).join("&")}`;
  }
  function discoveryUrl(origin) {
    return pageUrl(origin, [["tab1", "studentdata"], ["tab2", "gradebook"], ["tab3", "weeklysummary"], ["action", "form"]]);
  }
  function gradeSummaryUrl(origin, studentId) {
    return pageUrl(origin, [
      ["tab1", "studentdata"],
      ["tab2", "gradebook"],
      ["tab3", "weeklysummary"],
      ["action", "form"],
      ["studentid", studentId]
    ]);
  }
  function genesisDate(today) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(today.getMonth() + 1)}/${pad(today.getDate())}/${today.getFullYear()}`;
  }
  function listAssignmentsUrl(origin, studentId, period, today) {
    return pageUrl(origin, [
      ["tab1", "studentdata"],
      ["tab2", "gradebook"],
      ["tab3", "listassignments"],
      ["studentid", studentId],
      ["action", "form"],
      ["date", genesisDate(today)],
      ["dateRange", period],
      ["courseAndSection", ""],
      ["status", ""]
    ]);
  }
  function courseSummaryUrl(origin, studentId, period, course) {
    return pageUrl(origin, [
      ["tab1", "studentdata"],
      ["tab2", "gradebook"],
      ["tab3", "coursesummary"],
      ["studentid", studentId],
      ["mp", period],
      ["action", "form"],
      ["courseCode", course.code],
      ["courseSection", course.section]
    ]);
  }
  function tab3Of(url) {
    try {
      return new URL(url).searchParams.get("tab3");
    } catch (e) {
      return null;
    }
  }
  const PAGE_KEYS = ["tab3", "studentid", "dateRange", "courseAndSection", "mp", "courseCode", "courseSection"];
  function samePage(url, wanted) {
    try {
      const a = new URL(url);
      const b = new URL(wanted);
      if (a.origin !== b.origin || a.pathname !== b.pathname) return false;
      return PAGE_KEYS.every((k) => (a.searchParams.get(k) || "") === (b.searchParams.get(k) || ""));
    } catch (e) {
      return false;
    }
  }
  function isGenesisPage(url, origin) {
    try {
      const u = new URL(url);
      return u.origin === origin && u.pathname.toLowerCase().startsWith(PATH);
    } catch (e) {
      return false;
    }
  }
  function iso(year, month, day) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${year}-${pad(month)}-${pad(day)}`;
  }
  const PERIOD_RE = /(?:^|\n)(MP\d)\n(\d{1,2})\/(\d{1,2}) to (\d{1,2})\/(\d{1,2})(?=\n|$)/g;
  function markingPeriods(text, today) {
    let year = today.getMonth() >= 6 ? today.getFullYear() : today.getFullYear() - 1;
    let prevStartMonth = null;
    const seen = /* @__PURE__ */ new Map();
    for (const m of String(text || "").matchAll(PERIOD_RE)) {
      const label = m[1];
      if (seen.has(label)) continue;
      const [startMonth, startDay, endMonth, endDay] = m.slice(2, 6).map(Number);
      if (prevStartMonth !== null && startMonth < prevStartMonth) year += 1;
      const endYear = endMonth >= startMonth ? year : year + 1;
      seen.set(label, { label, start: iso(year, startMonth, startDay), end: iso(endYear, endMonth, endDay) });
      prevStartMonth = startMonth;
    }
    return [...seen.values()];
  }
  function isoDay(date) {
    return iso(date.getFullYear(), date.getMonth() + 1, date.getDate());
  }
  function periodsToRead(periods, today) {
    const day = isoDay(today);
    const started = periods.filter((p) => p.start <= day);
    if (!started.length) return [];
    const current = started.find((p) => p.end >= day) || started[started.length - 1];
    const i = periods.indexOf(current);
    return i > 0 ? [current.label, periods[i - 1].label] : [current.label];
  }
  function gradeSummaryClasses(text) {
    const classes = [];
    let current = null;
    for (const line of String(text || "").split("\n")) {
      const m = /^\[aria-label\] Course: (.+)$/.exec(line);
      if (m) {
        current = { name: m[1].trim(), periods: [] };
        classes.push(current);
      } else if (current && /^MP\d$/.test(line) && !current.periods.includes(line)) {
        current.periods.push(line);
      }
    }
    return classes;
  }
  function courseCodes(options) {
    const byName = /* @__PURE__ */ new Map();
    for (const o of options || []) {
      const m = /^(\d+):(\d+)$/.exec(o.value || "");
      if (m && o.name) byName.set(o.name.trim(), { code: m[1], section: m[2] });
    }
    return byName;
  }
  function courseSummarySteps(origin, studentId, periods, classes, codes) {
    const steps = [];
    for (const period of periods) {
      for (const c of classes) {
        const course = codes.get(c.name);
        if (!course || !c.periods.includes(period)) continue;
        steps.push({ kind: "course", period, url: courseSummaryUrl(origin, studentId, period, course) });
      }
    }
    return steps;
  }
  function matchStudents(students, children, nameMatches) {
    const out = [];
    for (const s of students || []) {
      const hits = (children || []).filter((c) => nameMatches(s.name, c));
      if (hits.length === 1 && !out.some((o) => o.childId === hits[0].id)) {
        out.push({ studentId: s.id, childId: hits[0].id });
      }
    }
    return out;
  }
  global.BackpackGenesisWalk = {
    discoveryUrl,
    gradeSummaryUrl,
    listAssignmentsUrl,
    courseSummaryUrl,
    genesisDate,
    tab3Of,
    samePage,
    isGenesisPage,
    markingPeriods,
    periodsToRead,
    gradeSummaryClasses,
    courseCodes,
    courseSummarySteps,
    matchStudents
  };
})(globalThis);
