// The update itself, run by the pages it reads. Each page loads, sees that an
// update is on and that it is the page asked for, reads itself, saves what it
// read and its place, and opens the next one. It never clicks anything and
// never signs in: a sign-in page waits for the person.
//
// Classroom first, then Genesis: going from another site to Classroom without
// a tap could hand over to the Classroom app.
(function () {
  if (globalThis.__backpackWalk) return;
  globalThis.__backpackWalk = true;

  const S = globalThis.BackpackStore;
  const A = globalThis.BackpackAccounts;
  const G = globalThis.BackpackGenesisWalk;
  const W = globalThis.BackpackAutoWalk;
  const D = globalThis.BackpackDetails;
  const MAX_TRIES = 2;
  const MAX_BAD_IN_A_ROW = 3;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const isClassroom = location.hostname === "classroom.google.com";
  const REFRESH = globalThis.BackpackReducer.REFRESH_MESSAGE;

  // ---- the bar along the top ----
  // On <html>, outside <body> and in a closed shadow root, so it is never read
  // as part of the page.
  let bar = null;
  function banner(text, buttons) {
    if (!bar) {
      const host = document.createElement("div");
      host.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:2147483647;";
      const root = host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent =
        ".bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:12px 16px;background:#b71c1c;color:#fff;font:600 16px/1.35 -apple-system,system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.35)}" +
        ".label{flex:1 1 200px}button{min-height:44px;padding:0 14px;border:0;border-radius:10px;background:#fff;color:#b71c1c;font:inherit}";
      const box = document.createElement("div");
      box.className = "bar";
      box.setAttribute("role", "status");
      root.append(style, box);
      document.documentElement.appendChild(host);
      bar = box;
    }
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = text;
    bar.replaceChildren(
      label,
      ...buttons.map(([name, press]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = name;
        b.addEventListener("click", press);
        return b;
      })
    );
  }

  // ---- reading a page ----
  function visible() {
    if (document.visibilityState === "visible") return Promise.resolve();
    return new Promise((done) => {
      const look = () => {
        if (document.visibilityState !== "visible") return;
        document.removeEventListener("visibilitychange", look);
        done();
      };
      document.addEventListener("visibilitychange", look);
    });
  }

  function settled(quiet, ceiling) {
    return new Promise((done) => {
      const end = () => {
        clearTimeout(timer);
        clearTimeout(cap);
        watcher.disconnect();
        done();
      };
      let timer = setTimeout(end, quiet);
      const cap = setTimeout(end, ceiling);
      const watcher = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(end, quiet);
      });
      watcher.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    });
  }

  async function scrollThrough() {
    const s = document.scrollingElement || document.documentElement;
    let height = -1;
    for (let i = 0; i < 40; i++) {
      s.scrollBy(0, Math.max(innerHeight * 0.8, 400));
      await pause(250);
      if (s.scrollHeight === height && s.scrollTop + innerHeight >= s.scrollHeight - 4) break;
      height = s.scrollHeight;
    }
    s.scrollTo(0, 0);
  }

  function onScreen(pattern) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = pattern.test(n.nodeValue || "") && n.parentElement;
      if (el && (typeof el.checkVisibility !== "function" || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))) return true;
    }
    return false;
  }

  // Classroom's address with its account number, which its plain address
  // (classroom.google.com/c/...) leaves out. schoolz tells pages apart by it.
  function classroomUrl(index) {
    const n = globalThis.BackpackReducer.accountIndexFromUrl(location.href);
    const path = location.pathname.replace(/^\/u\/\d+(?=\/|$)/, "");
    return { index: n === null ? index : n, url: `https://classroom.google.com/u/${n === null ? index : n}${path === "/" || !path ? "/h" : path}` };
  }

  // Classroom's own words for finished work, each on a line of its own: what
  // schoolz reads them from. A layout without them would make finished work
  // look unfinished, so the popup shows this count before anything is sent.
  const doneCount = (text) => (text.match(/^(Completed|Turned in|Turned in late|Done late|Graded|Returned)$/gm) || []).length;

  const itemCount = () => new Set([...document.querySelectorAll("[data-stream-item-id]")].map((e) => e.getAttribute("data-stream-item-id"))).size;

  // Kept only once it has stopped growing: a half-loaded class would look as
  // though its other work were gone. The page is turned into text once, at the
  // end: Classroom alone is near what an iPhone gives a page, and doing that
  // on every look is what a phone has least room for.
  async function readClassroom(url) {
    const R = globalThis.BackpackReducer;
    await settled(750, 8000);
    let steady = false;
    let items = -1;
    for (let i = 0; i < 5 && !steady; i++) {
      await scrollThrough();
      await settled(500, 5000);
      await visible();
      const now = itemCount();
      steady = now === items && R.otherClassViews(document.body, url).ready;
      items = now;
    }
    return { page: R.reduce(document.body, { url }), steady, items };
  }

  async function readGenesis() {
    await settled(500, 8000);
    return globalThis.BackpackGenesisReducer.reduce(document.body, { url: location.href });
  }

  function capture(adapter, version, url, index, page, hint) {
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      captured_at: new Date().toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      source_url: url,
      account_index: index,
      adapter,
      adapter_version: version,
      char_count: page.charCount,
      reduced_text: page.text,
      status: !page.shapeOk ? "adapter_may_be_broken" : page.charCount < 200 ? "low_confidence" : "ok",
      ...(hint ? { student_hint: hint } : {}),
    };
  }

  // Every class a link on the homepage names, with or without the account
  // number in its address.
  function classLinks(index) {
    const found = new Map();
    for (const a of document.querySelectorAll("a[href]")) {
      let u;
      try {
        u = new URL(a.getAttribute("href"), location.href);
      } catch (e) {
        continue;
      }
      if (u.hostname !== "classroom.google.com") continue;
      const id = globalThis.BackpackReducer.classIdFromUrl(u.href);
      if (!id) continue;
      const own = new RegExp(`/c/${id}/?$`).test(u.pathname);
      const name = own ? (a.getAttribute("aria-label") || a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) : "";
      if (!found.has(id) || (name && !found.get(id))) found.set(id, name);
    }
    return [...found].map(([id, title], i) => ({
      kind: "class",
      classId: id,
      title: title || `Class ${i + 1}`,
      url: `https://classroom.google.com/u/${index}/w/${id}/t/all`,
    }));
  }

  // How the homepage's links look, ids left out: for working out a layout
  // that shows no classes.
  function linkShapes() {
    const n = {};
    for (const a of document.querySelectorAll("a[href]")) {
      let u;
      try {
        u = new URL(a.getAttribute("href"), location.href);
      } catch (e) {
        continue;
      }
      if (u.hostname !== "classroom.google.com") continue;
      const shape = u.pathname.split("/").map((p) => (p.length > 7 ? "ID" : p.replace(/\d+/g, "N"))).join("/") || "/";
      n[shape] = (n[shape] || 0) + 1;
    }
    return Object.entries(n).slice(0, 12).map(([k, v]) => `${k} × ${v}`);
  }

  // ---- the update's place ----
  // An update stopped (here or in the popup) while this page was being read
  // must stay stopped, so every save looks first.
  async function current(run) {
    const saved = await S.get(S.RUN, null);
    return Boolean(saved && saved.active && saved.startedAt === run.startedAt && saved.seq === run.seq);
  }

  async function open(run, step) {
    if (!(await current(run))) return;
    run.step = { tries: 0, ...step };
    run.seq += 1;
    run.touchedAt = Date.now();
    await S.set(S.RUN, run);
    // Not assign: Safari keeps a page you can go back to in memory, and a few
    // Classroom pages kept that way are enough to crash the next one.
    location.replace(run.step.url);
  }

  async function finish(run, status) {
    if (!(await current(run))) return;
    run.active = false;
    run.status = status || "done";
    run.step = null;
    run.touchedAt = Date.now();
    await S.set(S.RUN, run);
    finishedBanner(run);
  }

  function finishedBanner(run) {
    banner(
      run.status === "stopped"
        ? "Stopped. Open Backpack Capture to send what was read."
        : "Finished reading. Open Backpack Capture to look it over and send it to schoolz.",
      []
    );
  }

  async function stop() {
    const run = await S.get(S.RUN, null);
    if (!run) return;
    Object.assign(run, { active: false, status: "stopped", step: null });
    await S.set(S.RUN, run);
    finishedBanner(run);
  }

  const say = (text, more) => banner(text, [...(more || []), ["Stop", stop]]);
  const child = (run, id) => run.children.find((c) => c.id === id);
  const result = (run, id) => (run.results[id] = run.results[id] || { classes: [], genesis: 0, genesisBad: 0 });
  const wantedLeft = (run) => run.children.filter((c) => c.chosen && !(run.results[c.id] && run.results[c.id].found));

  // Room ran out: what was read is safe and can be sent.
  async function store(run, page) {
    if (!(await current(run))) return false;
    try {
      await S.keep(page);
      return true;
    } catch (e) {
      await finish(run, "full");
      return false;
    }
  }

  // ---- Classroom ----
  async function nextAccount(run) {
    const left = wantedLeft(run);
    if (!left.length) return toGenesis(run);
    // Where a child was last time first, then each number in turn.
    const known = left.map((c) => run.known[c.id]).find((n) => Number.isInteger(n) && !run.asked.includes(n));
    let n = known;
    if (n === undefined) for (n = 0; run.asked.includes(n) || run.seen.includes(n); n++);
    if (n > W.MAX_ACCOUNT_INDEX) return toGenesis(run);
    run.asked.push(n);
    return open(run, { site: "classroom", kind: "home", index: n, url: W.homeUrl(n) });
  }

  async function nextStep(run) {
    const step = run.queue.shift();
    if (step) return open(run, { site: "classroom", ...step });
    // Assignments' own pages only once every class is read: they are many, and
    // the likeliest to be too much for the phone.
    if (run.candidates.length) {
      run.detailQueue = D.pick(run.candidates, D.MAX_PER_UPDATE - run.detailsPicked);
      run.detailsPicked += run.detailQueue.length;
      run.candidates = [];
      const r = result(run, run.account.id);
      r.instructions = { wanted: run.detailQueue.length, read: 0 };
    }
    const detail = run.detailQueue.shift();
    if (detail) return open(run, { site: "classroom", ...detail });
    run.account = null;
    return nextAccount(run);
  }

  async function readHome(run) {
    const { index, url } = classroomUrl(run.step.index);
    say("Backpack Capture is looking for your child's classes. Keep this page open.");
    const { page } = await readClassroom(url);
    if (page.loginWall) return waitForSignin("Google Classroom", []);
    if (run.seen.includes(index)) return toGenesis(run); // sent back to one already read: no more accounts
    const account = A.accountFromText(page.text);
    const owner = A.ownerOf(account, run.children, run.picks);
    const who = owner && owner.studentId ? child(run, owner.studentId) : null;
    run.seen.push(index);
    if (!who || !who.chosen) {
      // Not one of the children being updated: nothing of it is kept.
      if (!owner && account) run.asks.push({ email: account.email, name: account.name });
      return nextAccount(run);
    }
    const r = result(run, who.id);
    r.found = true;
    const links = classLinks(index);
    if (!links.length) r.shapes = linkShapes();
    run.account = { id: who.id, index, email: account.email };
    run.known[who.id] = index;
    await S.set(S.KNOWN, run.known);
    if (page.shapeOk && !(await store(run, capture("classroom", 2, url, index, page, who.id)))) return undefined;
    r.list = [...links]; // its own copy: the queue is used up
    r.index = index;
    r.email = account.email;
    run.queue = links;
    run.detailQueue = [];
    run.candidates = [];
    run.total = links.length;
    run.done = 0;
    return nextStep(run);
  }

  async function readClass(run) {
    const step = run.step;
    const who = child(run, run.account.id);
    const { url } = classroomUrl(run.account.index);
    say(
      step.kind === "class"
        ? `Reading ${who.first_name}'s classes: ${run.done + 1} of ${run.total}. Keep this page open.`
        : `Reading instructions, ${run.detailQueue.length + 1} to go (${step.title}). Keep this page open.`
    );
    // Marked while it is being read. Finding the mark on arrival means Safari
    // crashed on this page last time and loaded it again: a class goes to the
    // end of the line for one more try, and reading carries on without it.
    if (step.reading) {
      run.crashes = (run.crashes || 0) + 1;
      if (step.kind === "class" && !step.second) run.queue.push({ kind: "class", classId: step.classId, title: step.title, url: step.url, second: true });
      else if (step.kind === "class") {
        result(run, who.id).classes.push({ classId: step.classId, title: step.title, items: 0, state: "bad" });
        run.done += 1;
      } else {
        // One crash among the assignments ends them: grades matter more.
        run.detailsCut = true;
        run.detailQueue = [];
        await S.set(S.OPENED, { ...(await S.get(S.OPENED, {})), [step.id]: { at: Date.now(), crashed: true } });
      }
      return nextStep(run);
    }
    step.reading = true;
    if (!(await current(run))) return undefined;
    await S.set(S.RUN, run);
    const { page, steady, items } = await readClassroom(url);
    if (page.loginWall) {
      step.reading = false;
      if (await current(run)) await S.set(S.RUN, run);
      return waitForSignin("Google Classroom", []);
    }
    if (page.needsRefresh && onScreen(REFRESH) && step.tries < MAX_TRIES - 1) return again(run);
    const account = A.accountFromText(page.text);
    const rightAccount = !account || account.email === run.account.email;
    // An assignment's own page has none of the labels a class page is known by.
    const good = steady && rightAccount && (step.kind === "class" ? page.shapeOk : page.charCount >= 200);
    // Steady, but nothing in it: a homeroom or gym class with no work posted.
    const empty = steady && rightAccount && !page.shapeOk && items === 0;
    if (!good && !empty && step.tries < MAX_TRIES - 1) return again(run);
    if (good && !(await store(run, capture("classroom", 2, url, run.account.index, page, who.id)))) return undefined;
    if (step.kind === "class") {
      result(run, who.id).classes.push({ classId: step.classId, title: step.title, items: good ? items : 0, marked: good ? doneCount(page.text) : 0, state: good ? "ok" : empty ? "empty" : "bad" });
      run.done += 1;
      if (good && run.details) {
        const had = new Set(run.candidates.map((c) => c.id));
        const found = D.worthOpening(page.detailLinks, page.text, await S.get(S.OPENED, {}), new Date());
        run.candidates.push(...found.filter((c) => !had.has(c.id)).map((c) => ({ ...c, kind: "detail", title: step.title })));
      }
    }
    if (step.kind === "detail" && good) result(run, who.id).instructions.read += 1;
    run.bad = good || empty ? 0 : run.bad + 1;
    if (run.bad >= MAX_BAD_IN_A_ROW) {
      run.trouble = "classroom";
      run.queue = [];
      run.detailQueue = [];
      run.candidates = [];
    }
    return nextStep(run);
  }

  // ---- Genesis ----
  async function toGenesis(run) {
    if (!run.genesis) return finish(run);
    run.bad = 0;
    return open(run, { site: "genesis", kind: "children", url: G.discoveryUrl(run.genesis) });
  }

  async function nextGenesis(run) {
    const step = run.queue.shift();
    if (step) return open(run, { site: "genesis", ...step });
    const s = run.students.shift();
    if (!s) return finish(run);
    run.student = { ...s, classes: [], periods: [], codes: false };
    return open(run, { site: "genesis", kind: "grades", url: G.gradeSummaryUrl(run.genesis, s.studentId) });
  }

  async function skipGenesis() {
    const run = await S.get(S.RUN, null);
    if (!run || !run.active) return;
    run.genesisSkipped = true;
    await finish(run);
  }

  async function readGenesisPage(run) {
    const step = run.step;
    const skip = [["Skip Genesis", skipGenesis]];
    say("Backpack Capture is opening Genesis. Keep this page open.", skip);
    const page = await readGenesis();
    if (page.loginWall) return waitForSignin("Genesis", skip);
    if (step.kind === "children") {
      // Where a sign-in lands may not list the children: open the page that does.
      if (!page.genesis.students.length && !G.samePage(location.href, step.url) && step.tries < MAX_TRIES) return again(run);
      const wanted = run.children.filter((c) => c.chosen);
      // Matched against every child on schoolz, so a name that could be
      // either of two is nobody's; then only the chosen ones are opened.
      run.students = G.matchStudents(page.genesis.students, run.children, A.nameMatches).filter((s) => wanted.some((c) => c.id === s.childId));
      run.genesisListed = page.genesis.students.length;
      run.queue = [];
      return nextGenesis(run);
    }
    if (!G.samePage(location.href, step.url)) {
      // Back from a sign-in, or a page Genesis put in between.
      if (step.tries < MAX_TRIES) return again(run);
      result(run, run.student.childId).genesisBad += 1;
      run.bad += 1;
      if (run.bad >= MAX_BAD_IN_A_ROW) {
        run.trouble = "genesis";
        return finish(run);
      }
      return nextGenesis(run);
    }
    run.bad = 0;
    const who = child(run, run.student.childId);
    say(`Reading ${who.first_name}'s grades in Genesis: page ${result(run, who.id).genesis + 1}. Keep this page open.`, skip);
    if (!(await store(run, capture("genesis", 1, location.href.split("#")[0], run.student.studentId, page, null)))) return undefined;
    result(run, who.id)[page.shapeOk || step.kind === "grades" ? "genesis" : "genesisBad"] += 1;
    const today = new Date();
    if (step.kind === "grades") {
      run.student.classes = G.gradeSummaryClasses(page.text);
      run.student.periods = G.periodsToRead(G.markingPeriods(page.text, today), today);
      run.queue = run.student.periods.map((period) => ({
        kind: "list",
        period,
        url: G.listAssignmentsUrl(run.genesis, run.student.studentId, period, today),
      }));
    } else if (step.kind === "list" && !run.student.codes && page.genesis.courses.length) {
      run.student.codes = true;
      run.queue.push(
        ...G.courseSummarySteps(run.genesis, run.student.studentId, run.student.periods, run.student.classes, G.courseCodes(page.genesis.courses))
      );
    }
    return nextGenesis(run);
  }

  // ---- finding the way back ----
  async function again(run) {
    const { step } = run;
    return open(run, { ...step, reading: false, tries: step.tries + 1 });
  }

  function waitForSignin(site, more) {
    say(`Sign in to ${site} here. The update carries on by itself afterwards.`, more);
    // Below the bar, so it never covers the sign-in form.
    document.documentElement.style.paddingTop = `${bar.getBoundingClientRect().height}px`;
  }

  function isAskedFor(step) {
    if (step.kind === "home") return /^(\/u\/\d+)?(\/h)?\/?$/.test(location.pathname);
    const plain = (path) => path.replace(/^\/u\/\d+(?=\/)/, "");
    return plain(location.pathname) === plain(new URL(step.url).pathname);
  }

  async function start() {
    const run = await S.get(S.RUN, null);
    if (!run || !run.active || !run.step || isStale(run)) return;
    if ((run.step.site === "classroom") !== isClassroom) return;
    if (!isClassroom && location.origin !== run.genesis) return;
    await visible();
    if (!(await current(run))) return;
    if (!isClassroom) return void (await readGenesisPage(run));
    if (!isAskedFor(run.step)) {
      // Google sent this somewhere else, usually home after a sign-in.
      await pause(1500);
      if (isAskedFor(run.step)) return void (await (run.step.kind === "home" ? readHome(run) : readClass(run)));
      if (run.step.tries < MAX_TRIES) return void (await again(run));
      if (run.step.kind === "class") {
        result(run, run.account.id).classes.push({ classId: run.step.classId, title: run.step.title, items: 0, state: "bad" });
        run.done += 1;
      }
      return void (await (run.step.kind === "home" ? nextAccount(run) : nextStep(run)));
    }
    await (run.step.kind === "home" ? readHome(run) : readClass(run));
  }

  // Left for half an hour, an update waits for the popup's Carry on instead of
  // taking over the next Classroom page opened for another reason.
  function isStale(run) {
    return Date.now() - run.touchedAt > 30 * 60 * 1000;
  }

  start().catch((e) => banner(`Backpack Capture ran into a problem: ${String((e && e.message) || e)}`, [["Stop", stop]]));
})();
