// The popup: connect this phone to schoolz, start an update, look over what it
// read, and send it. Everything that talks to schoolz is here, and only when
// a button is pressed (or to look up the children's names).
(function () {
  const S = BackpackStore;
  const API = "https://schoolz-api.sitenaut.com";
  const SITE = "https://schoolz.sitenaut.com";
  const main = document.getElementById("main");
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  // ---- small page helpers ----
  function el(tag, props, ...kids) {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...kids);
    return node;
  }
  const p = (text, cls) => el("p", { textContent: text, className: cls || "" });
  function button(text, press, cls) {
    const b = el("button", { type: "button", textContent: text, className: cls || "" });
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await press(b);
      } catch (e) {
        main.append(p(String((e && e.message) || e), "bad"));
      } finally {
        b.disabled = false;
      }
    });
    return b;
  }
  const show = (...nodes) => main.replaceChildren(...nodes);

  // Safari asks about each site. Has to come first in a tap, or it won't ask.
  async function askFor(origins) {
    try {
      await chrome.permissions.request({ origins: origins.map((o) => `${o}/*`) });
    } catch (e) {
      // Safari then asks when the site opens instead.
    }
  }

  async function schoolz(path, body, key) {
    let response;
    try {
      response = await fetch(API + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (e) {
      throw new Error("Couldn't reach schoolz. If Safari asked about schoolz-api.sitenaut.com, choose Allow. Otherwise check the connection and try again.");
    }
    if (response.status === 401 && key) {
      await S.remove(S.AUTH);
      const e = new Error("This phone isn't connected to schoolz any more. Connect it again.");
      e.signedOut = true;
      throw e;
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof json.detail === "string" ? json.detail : `schoolz answered with an error (${response.status}).`);
    return json;
  }

  async function goTo(url) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) await chrome.tabs.update(tab.id, { url });
    else await chrome.tabs.create({ url });
    window.close();
  }

  // ---- connecting ----
  function connectScreen(note) {
    show(
      ...(note ? [p(note, "bad")] : []),
      p("Connect this phone to your schoolz account first. You do this once."),
      button("Connect to schoolz", async () => {
        await askFor([API]);
        const r = await schoolz("/capture-devices/start", { client_name: "Backpack Capture" });
        await S.set(S.CONNECT, {
          userCode: r.user_code,
          deviceCode: r.device_code,
          expiresAt: Date.now() + r.expires_in * 1000,
          path: r.connect_path,
        });
        await render();
      })
    );
  }

  async function connecting(c) {
    show(
      p("Open schoolz, check it shows this code, and press Connect there. Then open Backpack Capture again."),
      p(c.userCode, "code"),
      button("Open schoolz", async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await chrome.tabs.create({ url: `${SITE}${c.path}?code=${encodeURIComponent(c.userCode)}`, ...(tab ? { index: tab.index + 1 } : {}) });
        window.close();
      }),
      button("Cancel", async () => {
        await S.remove(S.CONNECT);
        await render();
      }, "plain")
    );
    while ((await S.get(S.CONNECT, null) || {}).deviceCode === c.deviceCode) {
      let r = null;
      try {
        r = await schoolz("/capture-devices/token", { device_code: c.deviceCode });
      } catch (e) {
        // offline for a moment
      }
      if (r && r.status === "approved") {
        await S.set(S.AUTH, { key: r.key });
        await S.remove(S.CONNECT);
        return render();
      }
      if ((r && r.status !== "pending") || Date.now() > c.expiresAt) {
        await S.remove(S.CONNECT);
        return connectScreen(r && r.status === "denied" ? "schoolz said no to that code." : "That code ran out. Connect again.");
      }
      await pause(3000);
    }
    return undefined;
  }

  // ---- starting ----
  function genesisOf(students) {
    for (const s of students) {
      try {
        const u = new URL(s.genesis_url);
        if (u.protocol === "https:") return u.origin;
      } catch (e) {
        // no Genesis for this child
      }
    }
    return null;
  }

  async function startScreen(auth) {
    show(p("Getting your children from schoolz…"));
    let students;
    try {
      students = await schoolz("/students", undefined, auth.key);
    } catch (e) {
      if (e.signedOut) return connectScreen(e.message);
      return show(p(e.message, "bad"), button("Try again", async () => {
        await askFor([API]);
        await render();
      }));
    }
    if (!students.length) return show(p("There are no children on this schoolz account yet. Add them on My family first."));
    const chosen = await S.get(S.CHOSEN, null);
    const boxes = students.map((s) => {
      const box = el("input", { type: "checkbox", checked: !chosen || chosen.includes(s.id), value: s.id });
      return { s, box, row: el("label", {}, box, el("span", { textContent: s.first_name })) };
    });
    const details = el("input", { type: "checkbox", checked: await S.get(S.DETAILS, false) });
    const genesis = genesisOf(students);
    return show(
      el("h2", { textContent: "Who to update" }),
      ...boxes.map((b) => b.row),
      el("h2", { textContent: "How much" }),
      el("label", {}, details, el("span", { textContent: `Also get the teacher's instructions for new work that's due soon (up to ${BackpackDetails.MAX_PER_UPDATE} assignments)` })),
      button("Start reading", async () => {
        const ids = boxes.filter((b) => b.box.checked).map((b) => b.s.id);
        if (!ids.length) throw new Error("Choose at least one child.");
        await askFor(["https://classroom.google.com", ...(genesis ? [genesis] : []), API]);
        await S.dropAll();
        await S.set(S.CHOSEN, ids);
        await S.set(S.DETAILS, details.checked);
        const known = await S.get(S.KNOWN, {});
        const first = ids.map((id) => known[id]).find(Number.isInteger) || 0;
        const url = BackpackAutoWalk.homeUrl(first);
        await S.set(S.RUN, {
          active: true, status: "running", startedAt: Date.now(), touchedAt: Date.now(), seq: 0,
          children: students.map((s) => ({ id: s.id, first_name: s.first_name, last_name: s.last_name, chosen: ids.includes(s.id) })),
          picks: await S.get(S.PICKS, {}), known, genesis, details: details.checked,
          asked: [first], seen: [], asks: [], queue: [], account: null, candidates: [], detailsPicked: 0, results: {}, bad: 0, detailQueue: [], total: 0, done: 0,
          step: { site: "classroom", kind: "home", index: first, url, tries: 0 },
        });
        await goTo(url);
      }),
      p("It opens each class on this page, one after another. Keep Safari open until it says it's finished. Nothing is sent until you say so.", "small"),
      button("Disconnect this phone", async () => {
        try {
          await schoolz("/capture-devices/self/revoke", {}, auth.key);
        } finally {
          await S.remove([S.AUTH, S.RUN]);
          await S.dropAll();
        }
        await render();
      }, "plain")
    );
  }

  // ---- while it runs ----
  async function endRun(change) {
    const run = await S.get(S.RUN, null);
    if (run) await S.set(S.RUN, { ...run, active: false, status: "stopped", step: null, ...change });
    await render();
  }

  function runningScreen(run) {
    const missing = run.children.filter((c) => c.chosen && !(run.results[c.id] && run.results[c.id].found)).map((c) => c.first_name);
    const onHome = run.step && run.step.kind === "home";
    show(
      p("An update is under way."),
      ...(onHome && missing.length
        ? [p(`If Google is asking for a sign-in, sign in as ${missing.join(" or ")}, and the update carries on. If there's no such account, finish without it.`)]
        : []),
      button("Carry on", async () => {
        await S.set(S.RUN, { ...run, touchedAt: Date.now() });
        await goTo(run.step.url);
      }),
      ...(onHome && missing.length && run.genesis
        ? [button("No more accounts, go on to Genesis", async () => {
            const url = `${run.genesis}/genesis/parents?tab1=studentdata&tab2=gradebook&tab3=weeklysummary&action=form`;
            await S.set(S.RUN, { ...run, seq: run.seq + 1, bad: 0, touchedAt: Date.now(), step: { site: "genesis", kind: "children", url, tries: 0 } });
            await goTo(url);
          }, "plain")]
        : []),
      button("Stop and look at what was read", () => endRun({}), "plain")
    );
  }

  // ---- looking it over, and sending ----
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

  // A child's classes still to read: never reached, or didn't work.
  const classesLeft = (r) => (r.list || []).filter((l) => !r.classes.some((k) => k.classId === l.classId && k.state !== "bad"));

  // Picks up where a stopped update left off, keeping what was read.
  async function readTheRest(run) {
    const next = { ...run, active: true, status: "running", seq: run.seq + 1, touchedAt: Date.now(), bad: 0, trouble: null, queue: [] };
    const c = run.children.find((k) => k.chosen && run.results[k.id] && classesLeft(run.results[k.id]).length);
    if (c) {
      const r = run.results[c.id];
      const left = classesLeft(r);
      next.results = { ...run.results, [c.id]: { ...r, classes: r.classes.filter((k) => k.state !== "bad") } };
      next.account = { id: c.id, index: r.index, email: r.email };
      next.total = r.list.length;
      next.done = r.list.length - left.length;
      next.queue = left.slice(1);
      next.step = { site: "classroom", ...left[0], tries: 0 };
    } else {
      const url = `${run.genesis}/genesis/parents?tab1=studentdata&tab2=gradebook&tab3=weeklysummary&action=form`;
      next.step = { site: "genesis", kind: "children", url, tries: 0 };
    }
    await S.set(S.RUN, next);
    await goTo(next.step.url);
  }

  function reviewScreen(run, waiting) {
    const nodes = [];
    let doubtful = false;
    let unread = false;
    if (run.status === "full") nodes.push(p("This phone ran out of room partway. Send this, then start again for the rest.", "bad"));
    if (run.crashes) nodes.push(p(`Safari crashed on ${plural(run.crashes, "page")} along the way. Classes that didn't make it say "Couldn't read".`, "small"));
    if (run.detailsCut) nodes.push(p("Safari crashed on one assignment's instructions, so the rest of those were left for next time. Everything else is unaffected.", "small"));
    if (run.trouble === "classroom") nodes.push(p("Classroom stopped answering partway, so some classes weren't read.", "bad"));
    if (run.trouble === "genesis") nodes.push(p("Genesis stopped answering partway, so some grades weren't read.", "bad"));
    for (const c of run.children.filter((k) => k.chosen)) {
      const r = run.results[c.id] || { classes: [], genesis: 0, genesisBad: 0 };
      nodes.push(el("h2", { textContent: c.first_name }));
      const rows = r.classes.map((k) => [k.title, k.state === "ok" ? `${plural(k.items, "item")}, ${k.marked} done` : k.state === "empty" ? "Nothing posted" : "Couldn't read", k.state === "bad"]);
      const missed = (r.list || []).filter((l) => !r.classes.some((k) => k.classId === l.classId));
      rows.push(...missed.map((l) => [l.title, "Not reached", true]));
      if (r.list && classesLeft(r).length) {
        unread = true;
        nodes.push(p(`${r.list.length - classesLeft(r).length} of ${r.list.length} classes read.`, "bad"));
      }
      if (r.instructions) rows.push(["Instructions", r.instructions.wanted === r.instructions.read ? plural(r.instructions.read, "assignment") : `${r.instructions.read} of ${r.instructions.wanted}`, false]);
      else if (run.details && r.found && !classesLeft(r).length) rows.push(["Instructions", "Nothing new", false]);
      if (r.found && run.genesis && !r.genesis && !run.genesisSkipped) unread = true;
      rows.push(["Genesis grades", r.genesis ? plural(r.genesis, "page") : run.genesisSkipped ? "Skipped" : "None read", !r.genesis && !run.genesisSkipped && Boolean(run.genesis)]);
      const read = r.classes.filter((k) => k.items >= 5);
      if (read.length && read.every((k) => !k.marked)) {
        doubtful = true;
        nodes.push(p("None of this work shows as done, which looks wrong. Don't send it: this phone's Classroom page may leave that out, and schoolz would mark finished work as not done.", "bad"));
      }
      if (!r.found && !r.classes.length) nodes.push(p("Their Google Classroom account wasn't found in this Safari.", "bad"));
      else if (!r.classes.length) nodes.push(p(`Classroom opened, but no classes were found. Links seen: ${(r.shapes || []).join(", ") || "none"}`, "bad"));
      nodes.push(el("ul", {}, ...rows.map(([a, b, bad]) => el("li", {}, el("span", { textContent: a }), el("span", { textContent: b, className: bad ? "bad" : "" })))));
    }
    nodes.push(...questions(run));
    if (unread) nodes.push(button("Read the rest", () => readTheRest(run)));
    nodes.push(
      waiting.length
        ? button(doubtful ? "Send it anyway" : "Send to schoolz", (b) => send(run, b), doubtful || unread ? "plain" : "")
        : p("There's nothing to send."),
      button(waiting.length ? "Throw it away and start again" : "Start again", async () => {
        await S.dropAll();
        await S.remove(S.RUN);
        await render();
      }, "plain")
    );
    show(...nodes);
  }

  // A Google account whose name matched no child, or more than one.
  function questions(run) {
    // Only worth asking while a chosen child's account is still missing: with
    // everyone found, the other account is most likely the parent's own.
    const missing = run.children.some((c) => c.chosen && !(run.results[c.id] && run.results[c.id].found));
    const asks = missing ? run.asks.filter((a) => a.email && a.name) : [];
    return asks.flatMap((ask) => {
      const answer = async (value) => {
        await S.set(S.PICKS, { ...(await S.get(S.PICKS, {})), [ask.email]: value });
        await S.set(S.RUN, { ...run, asks: run.asks.filter((a) => a !== ask), answered: true });
        await render();
      };
      return [
        el("h2", { textContent: "Whose Google Classroom is this?" }),
        p(`${ask.name} (${ask.email})`),
        ...run.children.map((c) => button(c.first_name, () => answer(c.id), "plain")),
        button("Not my child's", () => answer(BackpackAccounts.NONE), "plain"),
      ];
    }).concat(run.answered ? [p("Thanks. The next update will use your answer.")] : []);
  }

  async function send(run, b) {
    await askFor([API]);
    const auth = await S.get(S.AUTH, null);
    if (!auth) return connectScreen("Connect to schoolz again, then send.");
    const batches = BackpackAutoWalk.publishBatches(await S.captures());
    const answers = [];
    for (const [i, batch] of batches.entries()) {
      b.textContent = `Sending ${i + 1} of ${batches.length}…`;
      try {
        answers.push(await schoolz("/bucket3/import", { captures: batch }, auth.key));
      } catch (e) {
        if (e.signedOut) return connectScreen(e.message);
        b.textContent = "Try sending again";
        throw e;
      }
      // Sent, so never opened again from this phone.
      const opened = batch.map((c) => BackpackDetails.itemId(c.source_url)).filter(Boolean);
      if (opened.length) {
        const at = Date.now();
        await S.set(S.OPENED, { ...(await S.get(S.OPENED, {})), ...Object.fromEntries(opened.map((id) => [id, { at }])) });
      }
      await S.drop(batch); // sent: closing this now only leaves the rest
    }
    const all = BackpackAutoWalk.mergePublishResults(answers);
    const mismatched = all.students.flatMap((s) => s.identity_mismatches || []).length;
    const left = all.captures_unrouted + mismatched;
    const wasRead = (c) => {
      const r = run.results[c.id];
      return run.status === "done" && !run.trouble && r && r.found && r.classes.length > 0 && r.classes.every((k) => k.state !== "bad");
    };
    for (const c of run.children.filter((k) => k.chosen && wasRead(k))) {
      await schoolz(`/students/${encodeURIComponent(c.id)}/bucket3/capture-status`, { status: "ok", detail: null }, auth.key).catch(() => {});
    }
    const sum = (field) => all.students.reduce((n, s) => n + (s[field] || 0), 0);
    await S.set(S.RUN, {
      ...run,
      sent: { at: Date.now(), fresh: sum("captures_processed"), same: sum("captures_skipped_duplicate"), left },
    });
    return render();
  }

  function sentScreen(run) {
    const s = run.sent;
    const when = new Date(s.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
    show(
      p(`Sent to schoolz ${when}. ${plural(s.fresh, "page")} had something new, and ${s.same} hadn't changed.`),
      ...(s.left ? [p(`schoolz couldn't tell whose ${plural(s.left, "page")} ${s.left === 1 ? "was" : "were"}, so it left ${s.left === 1 ? "it" : "them"} out.`, "bad")] : []),
      ...questions(run),
      button("Open Gradez", () => goTo(`${SITE}/gradez`)),
      button("Update again", async () => {
        await S.remove(S.RUN);
        await render();
      }, "plain")
    );
  }

  async function render() {
    const [auth, connect, run] = [await S.get(S.AUTH, null), await S.get(S.CONNECT, null), await S.get(S.RUN, null)];
    if (!auth) return connect ? connecting(connect) : connectScreen();
    if (run && run.active) return runningScreen(run);
    const waiting = await S.captures();
    if (run && run.sent && !waiting.length) return sentScreen(run);
    if (run) return reviewScreen(run, waiting);
    return startScreen(auth);
  }

  render().catch((e) => show(p(String((e && e.message) || e), "bad")));
})();
