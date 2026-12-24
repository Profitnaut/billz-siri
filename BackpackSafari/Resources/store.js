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
  const CAPTURE = "cap:"; // one key per page read and not yet sent

  const get = async (key, fallback) => {
    const value = (await chrome.storage.local.get(key))[key];
    return value === undefined ? fallback : value;
  };
  const set = (key, value) => chrome.storage.local.set({ [key]: value });
  const remove = (keys) => chrome.storage.local.remove(keys);

  async function captures() {
    const all = await chrome.storage.local.get(null);
    return Object.keys(all).filter((k) => k.startsWith(CAPTURE)).map((k) => all[k]);
  }
  const keep = (capture) => set(CAPTURE + capture.id, capture);
  const drop = (list) => remove(list.map((c) => CAPTURE + c.id));

  global.BackpackStore = { RUN, AUTH, CONNECT, PICKS, KNOWN, CHOSEN, get, set, remove, captures, keep, drop };
})(globalThis);
