// The functions Safari runs inside the page, and how their counts read.
// Each page function is sent on its own, so it can use only the page readers
// (core-reduce.js, reducer.js, genesis-reducer.js) injected before it.
// They return counts and yes/no only: no names, titles, grades or addresses.
(function (global) {
  function countPage() {
    const url = location.href;
    const count = (selector) => document.querySelectorAll(selector).length;
    const page = {
      width: window.innerWidth,
      height: document.documentElement.scrollHeight,
      visible: document.visibilityState === "visible",
      desktopRequested: !/iPhone|iPod/.test(navigator.userAgent),
    };
    if (location.hostname === "accounts.google.com") return { ...page, site: "google-signin" };
    if (location.hostname === "classroom.google.com") {
      const r = window.BackpackReducer.reduce(document.body, { url });
      return {
        ...page,
        site: "classroom",
        view: /\/w\/[^/]+\/t\//.test(url) ? "Classwork" : /\/details/.test(url) ? "One assignment" : /\/c\//.test(url) ? "Class" : "Home",
        signin: r.loginWall,
        shapeOk: r.shapeOk,
        ready: r.viewReady,
        classes: r.courseLinks.length,
        work: r.detailLinks.length,
        items: new Set([...document.querySelectorAll("[data-stream-item-id]")].map((e) => e.getAttribute("data-stream-item-id"))).size,
        account: /Google Account: [^\n(]+\s*\n?\([\w.+-]+@[\w.-]+\)/.test(r.text),
        classViews: count("[data-p]"),
        letters: r.text.length,
      };
    }
    if (/^\/genesis\//i.test(location.pathname)) {
      const r = window.BackpackGenesisReducer.reduce(document.body, { url });
      return {
        ...page,
        site: "genesis",
        signin: r.loginWall,
        shapeOk: r.shapeOk,
        children: r.genesis.students.length,
        courses: r.genesis.courses.length,
        letters: r.text.length,
      };
    }
    return { ...page, site: "other" };
  }

  function scrollDown() {
    const s = document.scrollingElement || document.documentElement;
    s.scrollBy(0, Math.max(window.innerHeight * 0.8, 400));
    return s.scrollTop + window.innerHeight >= s.scrollHeight - 4;
  }

  function scrollTop() {
    window.scrollTo(0, 0);
  }

  const yes = (v) => (v ? "Yes" : "No");

  // `first` is the page as it stood, `last` after scrolling to its end.
  function describe(first, last) {
    if (last.site === "other") return { verdict: "This isn't a Classroom or Genesis page.", rows: [] };
    const signin = "This looks like a sign-in page. Sign in, then check again.";
    if (last.site === "google-signin") return { verdict: signin, rows: [] };
    const layout = [
      ["Desktop site asked for", yes(last.desktopRequested)],
      ["Page width", String(last.width)],
      ["Page on screen", yes(last.visible)],
      ["Letters read", String(last.letters)],
    ];
    if (last.site === "genesis") {
      const good = last.shapeOk || last.children > 0;
      return {
        verdict: last.signin && !good ? signin : good ? "Genesis can be read here." : "Genesis opened, but the reader doesn't recognize this page.",
        rows: [["Children listed", String(last.children)], ["Classes in the menu", String(last.courses)], ["Page recognized", yes(last.shapeOk)], ...layout],
      };
    }
    const found = last.classes > 0 || last.work > 0;
    return {
      verdict: last.signin && !found ? signin : found ? "Classroom can be read here." : "Classroom opened, but the reader found no classes or work.",
      rows: [
        ["Page", last.view],
        ["Classes found", String(last.classes)],
        ["Work found", `${first.work} → ${last.work}`],
        ["Items on the page", `${first.items} → ${last.items}`],
        ["Whose account is shown", yes(last.account)],
        ["Class finished loading", yes(last.ready)],
        ["Class sections", String(last.classViews)],
        ["Page length", `${first.height} → ${last.height}`],
        ["Page recognized", yes(last.shapeOk)],
        ...layout,
      ],
    };
  }

  global.PageCheck = { countPage, scrollDown, scrollTop, describe };
})(globalThis);
