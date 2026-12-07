// Isolated world. Watches the DOM, collects page-world records, answers the popup.
(() => {
  const SRC = "careeros-spike-s2";
  const STATUS =
    /\b(Accepted|Wrong Answer|Runtime Error|Time Limit Exceeded|Memory Limit Exceeded|Compile Error|Output Limit Exceeded|Internal Error|Correct|Incorrect|Passed|Failed|Success)\b/;
  const MAX = 100;
  const state = { dom: [], net: [], clicks: [], seen: new Set(), lastSubmit: null };

  const clean = (s, n) =>
    String(s || "")
      .replace(/\s+/g, " ")
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
      .trim()
      .slice(0, n);

  const step = (el) => {
    let s = el.tagName.toLowerCase();
    const classes = [...el.classList].slice(0, 2).map((c) => c.slice(0, 30));
    if (classes.length) s += `.${classes.join(".")}`;
    const e2e = el.getAttribute("data-e2e-locator");
    if (e2e) s += `[data-e2e-locator="${e2e.slice(0, 40)}"]`;
    if (el.parentElement) s += `:nth-child(${[...el.parentElement.children].indexOf(el) + 1})`;
    return s;
  };

  const pathOf = (el) => {
    const parts = [];
    for (let n = el; n && n !== document.body && parts.length < 7; n = n.parentElement) {
      parts.unshift(step(n));
    }
    return parts.join(" > ");
  };

  const attrsOf = (el) => {
    const out = {};
    for (const a of el.attributes) {
      if (/^(data-e2e-locator|aria-label|role)$/.test(a.name)) out[a.name] = clean(a.value, 60);
    }
    return out;
  };

  const record = (el) => {
    if (state.dom.length >= MAX) return;
    // Skip editor text and test-case panels (they hold code and test data).
    if (el.closest?.('.monaco-editor, [class*="test-case"], [class*="testcase"]')) return;
    let box = el;
    for (let i = 0; i < 5 && box.parentElement; i += 1) {
      const up = box.parentElement;
      if ((up.textContent || "").length > 600) break;
      box = up;
    }
    const text = clean(box.textContent, 400);
    const key = `${pathOf(el)}|${text}`;
    if (state.seen.has(key)) return;
    state.seen.add(key);
    const rect = box.getBoundingClientRect();
    state.dom.push({
      t: Date.now(),
      msSinceSubmitClick: state.lastSubmit ? Date.now() - state.lastSubmit : null,
      matchText: clean(el.textContent, 60),
      matchPath: pathOf(el),
      matchAttrs: attrsOf(el),
      containerPath: pathOf(box),
      containerAttrs: attrsOf(box),
      // Privacy fix (#317): container text can hold the user's name and code; keep length only.
      containerTextLength: text.length,
      extracted: {
        status: (STATUS.exec(text) || [])[1] || null,
        runtime: (/(\d+(?:\.\d+)?)\s*ms\b/i.exec(text) || [])[0] || null,
        memory: (/(\d+(?:\.\d+)?)\s*MB\b/i.exec(text) || [])[0] || null,
        language:
          (/\b(C\+\+|Python3?|Java|JavaScript|TypeScript|Go|Rust|C#|C|Kotlin|Swift|Ruby|Scala|PHP)\b/.exec(
            text,
          ) || [])[0] || null,
      },
      placement: {
        parentPath: box.parentElement ? pathOf(box.parentElement) : null,
        siblingTags: box.parentElement
          ? [...box.parentElement.children].slice(0, 10).map((c) => c.tagName.toLowerCase())
          : [],
        rect: { w: Math.round(rect.width), h: Math.round(rect.height) },
      },
    });
  };

  const consider = (node) => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
    const own = el.textContent || "";
    if (own.length <= 120 && STATUS.test(own)) record(el);
    else if (el.children.length && own.length < 3000) {
      for (const child of el.querySelectorAll("*")) {
        const t = child.textContent || "";
        if (t.length <= 120 && child.children.length <= 1 && STATUS.test(t)) record(child);
      }
    }
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "characterData") consider(m.target);
      for (const n of m.addedNodes) consider(n);
    }
  });
  const start = () =>
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  start();

  document.addEventListener(
    "click",
    (event) => {
      const btn =
        event.target instanceof Element ? event.target.closest("button, [role=button]") : null;
      if (!btn || !/submit|run/i.test(btn.textContent || "")) return;
      const label = clean(btn.textContent, 30);
      if (/submit/i.test(label)) state.lastSubmit = Date.now();
      state.clicks.push({ t: Date.now(), label, path: pathOf(btn), attrs: attrsOf(btn) });
    },
    true,
  );

  const pending = new Map();
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.src !== SRC) return;
    if (event.data.kind === "net" && state.net.length < 300) state.net.push(event.data.record);
    if (event.data.kind === "probe-result" && pending.has(event.data.id)) {
      pending.get(event.data.id)(event.data.result);
    }
  });

  const askProbe = () =>
    new Promise((resolve) => {
      const id = String(Date.now());
      pending.set(id, resolve);
      window.postMessage({ src: SRC, kind: "probe", id }, window.location.origin);
      setTimeout(() => resolve({ error: "page-world probe timed out" }), 1500);
    });

  const count = (selector, withText) => {
    const els = [...document.querySelectorAll(selector)];
    return {
      count: els.length,
      chars: withText ? els.reduce((n, e) => n + (e.textContent || "").length, 0) : undefined,
    };
  };

  const problemText = () => {
    const selectors = [
      '[data-track-load="description_content"]',
      '[data-e2e-locator="question-description"]',
      '[class*="question-content"]',
      '[class*="description"]',
      "app-article",
      "article",
      ".prose",
      "h1",
    ];
    return selectors.map((selector) => ({ selector, ...count(selector, true) }));
  };

  const bundle = async () => {
    for (const el of document.querySelectorAll("div,span,p,h1,h2,h3,h4,a,button")) {
      const t = el.textContent || "";
      if (t.length <= 120 && el.children.length <= 1 && STATUS.test(t)) record(el);
    }
    const probe = await askProbe();
    return {
      meta: {
        spike: "S2 #317",
        capturedAt: new Date().toISOString(),
        host: window.location.host,
        path: window.location.pathname.replace(/\d{5,}/g, "#"),
        privacy: "No code, cookies, headers, tokens, emails or usernames are recorded.",
      },
      submitClicks: state.clicks,
      dom: state.dom,
      net: state.net,
      editor: {
        dom: {
          monacoEditor: count(".monaco-editor", false),
          monacoViewLines: count(".monaco-editor .view-lines", true),
          inputTextarea: count("textarea", false),
          codeMirror: count(".cm-editor, .CodeMirror", false),
          ace: count(".ace_editor", false),
        },
        pageWorld: probe,
      },
      problemText: problemText(),
      metaDescriptionChars: (document.querySelector('meta[name="description"]')?.content || "")
        .length,
    };
  };

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type !== "careeros-spike-export") return false;
    bundle().then(reply);
    return true;
  });
})();
