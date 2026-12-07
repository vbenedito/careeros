// Page world (MAIN). Records request metadata and editor reachability.
// Never keeps request bodies, headers, cookies or code. Posts to the isolated script.
(() => {
  const SRC = "careeros-spike-s2";
  const MAX_NET = 300;
  const ASSET = /\.(js|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|map|mp4)$/i;
  const KEEP =
    /^(status|state|status_code|status_msg|status_display|statusDisplay|status_runtime|status_memory|runtime|memory|lang|lang_name|pretty_lang|language|verboseName|run_success|total_correct|total_testcases|success|result|verdict|passed|finished|task_finished)$/i;
  // Values are kept only for the result paths; every other path keeps key names only.
  const RESULT_PATH =
    /^\/(problems\/[^/]+\/submit\/?|submissions\/detail\/[^/]+\/v2\/check\/?|api\/executeCodeFunctionHttp\/?)$/;
  let sent = 0;

  const post = (msg) => window.postMessage({ src: SRC, ...msg }, window.location.origin);
  // Long digit runs and id-like tokens (e.g. account ids in storage keys) become "#".
  const redact = (s) =>
    String(s)
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
      .replace(/[A-Za-z0-9_-]{20,}/g, (t) => (/\d/.test(t) && /[A-Za-z]/.test(t) ? "#id" : t))
      .replace(/\d{5,}/g, "#");

  const walk = (value, path, depth, out, keepValues) => {
    if (out.keys.size > 150) return;
    if (Array.isArray(value)) {
      out.keys.add(redact(`${path}[]`));
      if (value.length) walk(value[0], `${path}[]`, depth + 1, out, keepValues);
      return;
    }
    if (value && typeof value === "object") {
      if (depth > 4) return;
      for (const key of Object.keys(value).slice(0, 40)) {
        const next = path ? `${path}.${key}` : key;
        const child = value[key];
        out.keys.add(redact(next));
        if (child === null || typeof child !== "object") {
          const parent = path.split(".").pop();
          const ok = KEEP.test(key) || (key === "name" && /^(lang|language|status)$/i.test(parent));
          if (keepValues && ok && ["string", "number", "boolean"].includes(typeof child)) {
            out.values[next] = typeof child === "string" ? child.slice(0, 40) : child;
          }
        } else {
          walk(child, next, depth + 1, out, keepValues);
        }
      }
    }
  };

  const describeJson = (text, keepValues) => {
    const out = { keys: new Set(), values: {} };
    try {
      walk(JSON.parse(text), "", 0, out, keepValues);
    } catch {
      return { parsed: false };
    }
    return { parsed: true, keys: [...out.keys], values: out.values };
  };

  const record = (kind, method, url, op, status, contentType, text, started) => {
    if (sent >= MAX_NET || ASSET.test(url.pathname)) return;
    sent += 1;
    const isJson = /json/i.test(contentType || "");
    post({
      kind: "net",
      record: {
        t: Date.now(),
        ms: Date.now() - started,
        via: kind,
        method,
        host: url.host,
        path: redact(url.pathname),
        operationName: op || null,
        status,
        contentType: (contentType || "").slice(0, 60),
        body:
          isJson && typeof text === "string" && text.length < 1500000
            ? describeJson(text, RESULT_PATH.test(url.pathname))
            : null,
      },
    });
  };

  const opName = (body) => {
    if (typeof body !== "string") return null;
    const m = /"operationName"\s*:\s*"([A-Za-z0-9_]{1,60})"/.exec(body.slice(0, 3000));
    return m ? m[1] : null;
  };

  const origFetch = window.fetch;
  window.fetch = function patchedFetch(...args) {
    const started = Date.now();
    const promise = Reflect.apply(origFetch, this, args);
    try {
      const input = args[0];
      const init = args[1] || {};
      const url = new URL(typeof input === "string" ? input : input.url, window.location.href);
      const method = String(init.method || input?.method || "GET").toUpperCase();
      const op = opName(init.body);
      promise
        .then(async (res) => {
          let text = null;
          if (/json/i.test(res.headers.get("content-type") || "")) {
            text = await res.clone().text();
          }
          record(
            "fetch",
            method,
            url,
            op,
            res.status,
            res.headers.get("content-type"),
            text,
            started,
          );
        })
        .catch(() => {});
    } catch {
      // ignore: recording must never break the page
    }
    return promise;
  };

  const meta = new WeakMap();
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function patchedOpen(method, url, ...rest) {
    try {
      meta.set(this, { method: String(method).toUpperCase(), url: String(url) });
    } catch {
      // ignore
    }
    return Reflect.apply(origOpen, this, [method, url, ...rest]);
  };
  XMLHttpRequest.prototype.send = function patchedSend(body) {
    const info = meta.get(this);
    if (info) {
      info.op = opName(body);
      info.started = Date.now();
      this.addEventListener("loadend", () => {
        try {
          const url = new URL(info.url, window.location.href);
          const type = this.getResponseHeader("content-type");
          let text = null;
          if (/json/i.test(type || "")) {
            text = this.responseType === "json" ? JSON.stringify(this.response) : this.responseText;
          }
          record("xhr", info.method, url, info.op, this.status, type, text, info.started);
        } catch {
          // ignore
        }
      });
    }
    return Reflect.apply(origSend, this, [body]);
  };

  // Editor reachability: lengths and names only, never content.
  const probe = () => {
    const out = {};
    const m = window.monaco?.editor;
    out.globals = {
      monaco: Boolean(window.monaco),
      ace: Boolean(window.ace),
      codeMirror: Boolean(window.CodeMirror),
      angular: Boolean(window.ng || window.getAllAngularRootElements),
      nextData: Boolean(window.__NEXT_DATA__),
    };
    try {
      out.monaco = m
        ? {
            editors: m.getEditors ? m.getEditors().length : null,
            models: m.getModels().map((x) => ({
              scheme: x.uri?.scheme || null,
              lang: x.getLanguageId ? x.getLanguageId() : null,
              valueLength: x.getValueLength ? x.getValueLength() : x.getValue().length,
            })),
          }
        : null;
    } catch {
      out.monaco = "error";
    }
    try {
      const pageProps = window.__NEXT_DATA__?.props?.pageProps;
      out.nextPagePropsKeys = pageProps ? Object.keys(pageProps).slice(0, 40) : null;
    } catch {
      out.nextPagePropsKeys = "error";
    }
    const slug = (window.location.pathname.split("/")[2] || "").toLowerCase();
    const slugAlt = slug.replace(/-/g, "_");
    const scan = (store) => {
      const hits = [];
      try {
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i);
          const low = key.toLowerCase();
          const match = slug && (low.includes(slug) || low.includes(slugAlt));
          if (match || /code|editor|submi|lang/.test(low)) {
            hits.push({
              key: redact(key).slice(0, 80),
              slugMatch: Boolean(match),
              valueLength: (store.getItem(key) || "").length,
            });
          }
        }
      } catch {
        return "error";
      }
      return hits.slice(0, 40);
    };
    out.localStorage = scan(window.localStorage);
    out.sessionStorage = scan(window.sessionStorage);
    return out;
  };

  window.addEventListener("message", async (event) => {
    if (event.source !== window || !event.data || event.data.src !== SRC) return;
    if (event.data.kind !== "probe") return;
    const result = probe();
    try {
      const dbs = window.indexedDB?.databases ? await window.indexedDB.databases() : [];
      result.indexedDb = dbs.map((d) => redact(d.name)).slice(0, 20);
    } catch {
      result.indexedDb = "error";
    }
    post({ kind: "probe-result", id: event.data.id, result });
  });
})();
