// Which assignments' own pages (instructions, attachments, points) an update
// opens. A phone can't open them all: only unfinished work due soon or posted
// lately, never one already sent from this phone, the soonest due first.
// Pure functions, so the rules can be tested without a browser.
(function (global) {
  const MAX_PER_UPDATE = 15;
  const DUE_WITHIN_DAYS = 14;
  const POSTED_WITHIN_DAYS = 7;
  const RETRY_CRASHED_MS = 7 * 86400000;
  const DAY = 86400000;
  const DONE = /^(Completed|Turned in|Turned in late|Done late|Graded|Returned)$/;
  const ID = /\(data-stream-item-id: (\d+)\)/;
  const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

  // The number behind an assignment's address, as its row in the list has it.
  function itemId(href) {
    const m = /\/(?:a|m)\/([\w-]+)\/details/.exec(href || "");
    if (!m) return null;
    try {
      const id = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
      return /^\d+$/.test(id) ? id : null;
    } catch (e) {
      return null;
    }
  }

  // Each row's number, whether it's finished and when it was posted, read from
  // the page's text the way schoolz reads it (bucket3_extract.py): a button
  // line, then what follows it up to the next button.
  function rows(text) {
    const lines = String(text || "").split("\n");
    const isButton = (line) => /\(role=button\)$/.test(line);
    const out = new Map();
    lines.forEach((line, i) => {
      if (!isButton(line)) return;
      const row = { id: null, done: false, posted: null };
      for (let j = i + 1; j < Math.min(lines.length, i + 12) && !isButton(lines[j]); j++) {
        const id = ID.exec(lines[j]);
        if (id && !row.id) row.id = id[1];
        else if (id) break;
        if (DONE.test(lines[j].trim())) row.done = true;
        const posted = /^Posted (.+)$/.exec(lines[j].trim());
        if (posted && !row.posted) row.posted = posted[1];
      }
      for (let j = i; j >= Math.max(0, i - 3); j--) {
        const id = ID.exec(lines[j]);
        if (id) {
          row.id = id[1]; // on or just above the button is surer than after it
          break;
        }
      }
      if (!row.id) return;
      const had = out.get(row.id) || { done: false, posted: null };
      out.set(row.id, { done: had.done || row.done, posted: had.posted || row.posted });
    });
    return out;
  }

  // The day a Classroom date means. `ahead`: a due date, so a bare weekday is
  // the next one; a posted one is the last.
  function dayOf(text, now, ahead) {
    if (!text) return null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const shift = (n) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
    const word = text.trim().toLowerCase().split(/[\s,]/)[0];
    if (word === "today" || /^\d{1,2}:\d{2}/.test(word)) return today;
    if (word === "tomorrow") return shift(1);
    if (word === "yesterday") return shift(-1);
    const w = DAYS.indexOf(word);
    if (w >= 0) return shift(ahead ? (w - today.getDay() + 7) % 7 : -((today.getDay() - w + 7) % 7));
    return global.BackpackReducer.resolveClassroomDate(text, now);
  }

  // From one class's page: the ones worth opening, with where they rank.
  function worthOpening(links, text, opened, now) {
    const seen = rows(text);
    const today = dayOf("today", now);
    const out = [];
    for (const l of links) {
      const id = itemId(l.href);
      if (!id) continue;
      const before = opened[id];
      if (before && !(before.crashed && now.getTime() - before.at > RETRY_CRASHED_MS)) continue;
      const row = seen.get(id) || { done: false, posted: null };
      if (row.done) continue;
      const due = dayOf(l.due, now, true);
      const posted = dayOf(row.posted || l.created, now, false);
      const dueIn = due ? Math.round((due - today) / DAY) : null;
      const age = posted ? Math.round((today - posted) / DAY) : null;
      if (dueIn !== null && dueIn >= 0 && dueIn <= DUE_WITHIN_DAYS) out.push({ id, url: l.href, rank: dueIn });
      else if (!(dueIn < 0) && age !== null && age >= 0 && age <= POSTED_WITHIN_DAYS) out.push({ id, url: l.href, rank: 100 + age });
    }
    return out;
  }

  const pick = (candidates, room) => [...candidates].sort((a, b) => a.rank - b.rank).slice(0, Math.max(0, room));

  global.BackpackDetails = { MAX_PER_UPDATE, itemId, rows, dayOf, worthOpening, pick };
})(typeof window !== "undefined" ? window : globalThis);
