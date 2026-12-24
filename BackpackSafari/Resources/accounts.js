// Built from Backpack Capture 0.17.0 (MIT), src/accounts.js, comments removed. Change it there, not here.
(function(global) {
  const ACCOUNT_RE = /Google Account: ([^\n(]+)\s*\n?\(([\w.+-]+@[\w.-]+)\)/;
  const NONE = "none";
  function accountFromText(text) {
    const m = ACCOUNT_RE.exec(text || "");
    return m ? { name: m[1].trim(), email: m[2].toLowerCase() } : null;
  }
  function tokens(text) {
    const folded = String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
    return new Set(folded.match(/[a-z]+/g) || []);
  }
  function nameMatches(accountName, child) {
    const have = tokens(accountName);
    const wanted = [...tokens(child.first_name), ...tokens(child.last_name)];
    return wanted.length > 0 && wanted.every((t) => have.has(t));
  }
  function ownerOf(account, children, picks) {
    if (!account) return null;
    const pick = (picks || {})[account.email];
    if (pick === NONE) return { none: true };
    if (pick && (children || []).some((c) => c.id === pick)) return { studentId: pick };
    const named = (children || []).filter((c) => nameMatches(account.name, c));
    return named.length === 1 ? { studentId: named[0].id } : null;
  }
  function accountsToAsk(unroutedAccounts, picks) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const a of unroutedAccounts || []) {
      const email = a.email && a.email.toLowerCase();
      if (!email || a.other_student || (picks || {})[email] || seen.has(email)) continue;
      seen.add(email);
      out.push({ email, name: a.name || email });
    }
    return out;
  }
  function notChildren(unroutedAccounts) {
    const out = /* @__PURE__ */ new Set();
    for (const a of unroutedAccounts || []) if (a.other_student && a.email) out.add(a.email.toLowerCase());
    return [...out];
  }
  global.BackpackAccounts = { NONE, accountFromText, nameMatches, ownerOf, accountsToAsk, notChildren };
})(typeof window !== "undefined" ? window : globalThis);
