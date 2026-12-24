const READERS = ["core-reduce.js", "reducer.js", "genesis-reducer.js"];
const MAX_SCROLLS = 20;
const button = document.getElementById("check");
const verdict = document.getElementById("verdict");
const details = document.getElementById("details");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

function show(text, rows) {
  verdict.textContent = text;
  details.replaceChildren(
    ...rows.flatMap(([name, value]) => {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = name;
      dd.textContent = value;
      return [dt, dd];
    })
  );
}

async function inPage(tabId, func) {
  const [answer] = await chrome.scripting.executeScript({ target: { tabId }, func });
  return answer && answer.result;
}

async function check() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error("Safari didn't say which page is open.");
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: READERS });
  const first = await inPage(tab.id, PageCheck.countPage);
  if (!first) throw new Error("Safari didn't return anything from the page.");
  let last = first;
  if (first.site === "classroom") {
    // Classroom loads its list as the page scrolls.
    for (let i = 0; i < MAX_SCROLLS; i++) {
      const atEnd = await inPage(tab.id, PageCheck.scrollDown);
      await pause(400);
      if (atEnd && (await inPage(tab.id, PageCheck.scrollDown))) break;
    }
    last = (await inPage(tab.id, PageCheck.countPage)) || first;
    await inPage(tab.id, PageCheck.scrollTop);
  }
  const { verdict: text, rows } = PageCheck.describe(first, last);
  show(text, rows);
}

button.addEventListener("click", async () => {
  button.disabled = true;
  show("Checking…", []);
  try {
    await check();
  } catch (e) {
    show("Safari wouldn't let me read this page.", [["Reason", String((e && e.message) || e)]]);
  } finally {
    button.disabled = false;
  }
});
