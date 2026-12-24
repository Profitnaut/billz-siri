// What an update keeps on this phone, shared by the pages (walk.js) and the
// popup. Safari may stop an extension's background at any time, so there is
// none: the update's place is saved here after every page, and the next page
// (or the popup) carries on from it.
(function (global) {
  const RUN = "run"; // the update in progress, or the last one
  const AUTH = "schoolz"; // { key }
  const CONNECT = "connect"; // { userCode, deviceCode, expiresAt, path }
  const PICKS = "picks"; // { email: studentId | "none" }, the parent's own answers
  const KNOWN = "known"; // { studentId: account number }, where each child was last found
  const CHOSEN = "chosen"; // [studentId], the children last updated from this phone
  const OPENED = "opened"; // { item number: { at, crashed? } }, assignments whose own page was sent, or crashed Safari
  const DETAILS = "details"; // whether instructions were asked for last time
  const CAPTURE = "cap:"; // one key per page read and not yet sent

  // Everything is kept as text this file makes and reads itself. Kept as
  // objects, an update on a real iPhone came back with some fields missing
  // (an account's name and email, whether a child was found), and a page with
  // a field missing must never be sent.
  const read = (text, fallback) => {
    if (typeof text !== "string") return fallback; // nothing, or an older version's
    try {
      return JSON.parse(text);
    } catch (e) {
      return fallback;
    }
  };
  async function get(key, fallback) {
    const value = (await chrome.storage.local.get(key))[key];
    // An older version's connection to schoolz still works.
    if (key === AUTH && value && typeof value.key === "string") return value;
    return read(value, fallback);
  }
  async function set(key, value) {
    const text = JSON.stringify(value);
    await chrome.storage.local.set({ [key]: text });
    if (key === RUN && (await chrome.storage.local.get(key))[key] !== text) throw new Error("Safari didn't save the update's place.");
  }
  const remove = (keys) => chrome.storage.local.remove(keys);

  const whole = (c) => Boolean(c && c.id && c.captured_at && c.source_url && c.adapter && c.status && c.reduced_text && c.reduced_text.length === c.char_count);
  async function captures() {
    const all = await chrome.storage.local.get(null);
    return Object.keys(all).filter((k) => k.startsWith(CAPTURE)).map((k) => read(all[k], null)).filter(whole);
  }
  const keep = (capture) => set(CAPTURE + capture.id, capture);
  const drop = (list) => remove(list.map((c) => CAPTURE + c.id));
  // All of them, an older version's and any that didn't come back whole too.
  async function dropAll() {
    const all = await chrome.storage.local.get(null);
    await remove(Object.keys(all).filter((k) => k.startsWith(CAPTURE)));
  }

  global.BackpackStore = { RUN, AUTH, CONNECT, PICKS, KNOWN, CHOSEN, OPENED, DETAILS, get, set, remove, captures, keep, drop, dropAll };
})(globalThis);
