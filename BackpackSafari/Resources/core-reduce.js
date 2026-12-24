// Built from Backpack Capture 0.17.0 (MIT), src/core-reduce.js, comments removed. Change it there, not here.
(function(global) {
  const STRIP_TAGS = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "SVG", "NOSCRIPT", "TEMPLATE"]);
  const KEEP_ATTRS_PREFIXES = ["data-"];
  const KEEP_ATTRS = /* @__PURE__ */ new Set(["aria-label", "role", "title", "href", "datetime"]);
  function shouldKeepAttr(name) {
    if (KEEP_ATTRS.has(name)) return true;
    return KEEP_ATTRS_PREFIXES.some((p) => name.startsWith(p));
  }
  function isDataUri(value) {
    return typeof value === "string" && value.trim().startsWith("data:");
  }
  function reduceNode(node, toSkip, withValue) {
    if (node.nodeType === Node.COMMENT_NODE) return null;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      return text ? { t: text } : null;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    if (STRIP_TAGS.has(node.tagName)) return null;
    if (node.tagName === "IMG") return null;
    if (toSkip && toSkip.has(node)) return null;
    if (withValue && withValue.has(node)) {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      const value = node.getAttribute("value");
      if (text && value) return { t: `${text} (value: ${value})` };
    }
    const attrs = {};
    for (const attr of node.attributes || []) {
      if (!shouldKeepAttr(attr.name)) continue;
      if (isDataUri(attr.value)) continue;
      attrs[attr.name] = attr.value;
    }
    const children = [];
    for (const child of node.childNodes) {
      const reduced = reduceNode(child, toSkip, withValue);
      if (reduced) children.push(reduced);
    }
    const hasSignal = Object.keys(attrs).length > 0 || children.length > 0;
    if (!hasSignal) return null;
    const out = { tag: node.tagName.toLowerCase() };
    if (Object.keys(attrs).length) out.attrs = attrs;
    if (children.length) out.children = children;
    return out;
  }
  function flattenToText(reducedTree) {
    const lines = [];
    function walk(node) {
      if (!node) return;
      if (node.t) {
        lines.push(node.t);
        return;
      }
      const attrs = node.attrs || {};
      const parts = [];
      if (attrs["aria-label"]) parts.push(`[aria-label] ${attrs["aria-label"]}`);
      if (attrs["role"]) parts.push(`(role=${attrs["role"]})`);
      if (attrs["title"] && attrs["title"] !== attrs["aria-label"]) parts.push(`(title: ${attrs["title"]})`);
      if (attrs["datetime"]) parts.push(`(datetime: ${attrs["datetime"]})`);
      if (attrs["href"]) parts.push(`(href: ${attrs["href"]})`);
      for (const [name, value] of Object.entries(attrs)) {
        if (name.startsWith("data-")) parts.push(`(${name}: ${value})`);
      }
      if (parts.length) lines.push(parts.join(" "));
      for (const child of node.children || []) walk(child);
    }
    walk(reducedTree);
    const deduped = [];
    for (const line of lines) {
      if (deduped[deduped.length - 1] !== line) deduped.push(line);
    }
    return deduped.join("\n");
  }
  function reduce(rootElement, options) {
    const skipSelectors = options && options.skipSelectors || [];
    const skipElements = options && options.skipElements || [];
    const valueSelectors = options && options.valueSelectors || [];
    let toSkip = null;
    if (skipSelectors.length || skipElements.length) {
      toSkip = new Set(skipElements);
      for (const selector of skipSelectors) {
        rootElement.querySelectorAll(selector).forEach((el) => toSkip.add(el));
      }
    }
    let withValue = null;
    if (valueSelectors.length) {
      withValue = /* @__PURE__ */ new Set();
      for (const selector of valueSelectors) {
        rootElement.querySelectorAll(selector).forEach((el) => withValue.add(el));
      }
    }
    const tree = reduceNode(rootElement, toSkip, withValue) || { tag: "div" };
    const text = flattenToText(tree);
    return { tree, text, charCount: text.length };
  }
  global.BackpackCoreReduce = { reduceNode, flattenToText, reduce };
})(typeof window !== "undefined" ? window : globalThis);
