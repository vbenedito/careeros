import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (path: string) => readFileSync(join(webRoot, path), "utf8");

/** Every source file under a folder of the web app, relative to it. */
function sources(dir: string): string[] {
  return readdirSync(join(webRoot, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

describe("ledger token stays on the server (ADM-08, SEC-07)", () => {
  it("ADM-08 the modules that read the ledger import server-only", () => {
    for (const file of [
      "lib/admin/github.ts",
      "lib/admin/ledger.ts",
      "lib/admin/guard.ts",
      "lib/admin/repo.ts",
      "lib/admin/post-write.ts",
      "lib/admin/post-write-deps.ts",
    ]) {
      expect(read(file), file).toMatch(/^import "server-only";$/m);
    }
  });

  it("ADM-08 RDS-51 one admin client component, the post editor, and it imports types only", () => {
    const clients = [...sources("app/admin"), ...sources("lib/admin")].filter((f) =>
      /^["']use client["']/m.test(read(f)),
    );
    expect(clients).toEqual(["app/admin/post-editor.tsx"]);
    // Only `import type` from the admin modules and env: nothing that holds a token is bundled.
    const editor = read("app/admin/post-editor.tsx");
    for (const line of editor.split("\n").filter((l) => /from "@\/lib\/(admin|env)/.test(l)))
      expect(line).toMatch(/^import type /);
    expect(editor).not.toMatch(/process\.env/);
  });

  it("RDS-51 the write token is read in one place, used by the write routes only, never NEXT_PUBLIC_", () => {
    const all = [...sources("app"), ...sources("lib"), ...sources("components"), "proxy.ts"];
    expect(all.filter((f) => /process\.env\.OPS_POSTS_WRITE_TOKEN/.test(read(f)))).toEqual([
      "lib/env.ts",
    ]);
    expect(all.filter((f) => /opsPostsWriteToken\b/.test(read(f))).sort()).toEqual([
      "lib/admin/post-write-deps.ts",
      "lib/env.ts",
    ]);
    expect(all.filter((f) => read(f).includes("NEXT_PUBLIC_OPS_POSTS_WRITE_TOKEN"))).toEqual([
      "lib/env-check.ts",
    ]);
  });

  it("ADM-08 the token is read in one place, and never as NEXT_PUBLIC_", () => {
    const all = [
      ...sources("app"),
      ...sources("lib"),
      ...sources("components"),
      "proxy.ts",
      "next.config.ts",
    ];
    const readers = all.filter((f) => /process\.env\.OPS_LEDGER_TOKEN/.test(read(f)));
    expect(readers).toEqual(["lib/env.ts"]);
    // env-check.ts names the forbidden variable to reject it; nothing else may.
    const publicTwin = all.filter((f) => read(f).includes("NEXT_PUBLIC_OPS_LEDGER_TOKEN"));
    expect(publicTwin).toEqual(["lib/env-check.ts"]);
  });

  it("ADM-08 RDS-55 the token is never logged: one log call, for the write log line", () => {
    for (const file of [...sources("lib/admin"), ...sources("app/admin")]) {
      if (file === "lib/admin/post-write-deps.ts") continue;
      expect(read(file), file).not.toMatch(/console\.|logServerError/);
    }
    // The only one logs the line built by `logLine` (post-write.test.ts checks what it holds).
    const deps = read("lib/admin/post-write-deps.ts");
    expect(deps.match(/console\.\w+\([^)]*\)/g)).toEqual(["console.warn(line)"]);
  });

  it("ADM-03 ADM-04 RDS-52 RDS-54 the admin pages are noindex, unlinked and read-only but for the two post actions", () => {
    expect(read("app/admin/layout.tsx")).toContain("index: false");
    expect(read("app/sitemap.ts")).not.toContain("admin");
    // RDS-30: the admin's own rail (rendered only by the admin layout) names its tabs; no other
    // component may link to /admin.
    const links = sources("components").filter(
      (f) => f !== "components/app/admin-sidebar.tsx" && /["'`]\/admin\b/.test(read(f)),
    );
    expect(links).toEqual([]);
    // ADM-04 amended (RDS-52, RDS-54): the editor is the only form, and it posts to the two
    // routes only; the routes are the only handlers under /admin.
    for (const file of sources("app/admin")) {
      if (file === "app/admin/post-editor.tsx") continue;
      expect(read(file), file).not.toMatch(/<form|<button|method:\s*["'](POST|PUT|PATCH|DELETE)/);
    }
    const targets = read("app/admin/post-editor.tsx").match(/`\/admin\/[^`]*`/g);
    // The source text of the two template literals (`$` + `{` joined so it is not a template).
    expect(targets).toEqual([
      ["`/admin/posts/$", "{hold.stem}/hold`"].join(""),
      ["`/admin/posts/$", "{loaded.stem}/save`"].join(""),
    ]);
    expect(
      sources("app/admin")
        .filter((f) => f.endsWith("route.ts"))
        .sort(),
    ).toEqual(["app/admin/posts/[stem]/hold/route.ts", "app/admin/posts/[stem]/save/route.ts"]);
  });

  it("ADM-16 GitHub is read with plain fetch: no GitHub client library", () => {
    const manifest = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
    expect(Object.keys(manifest.dependencies).filter((d) => /octokit|github/i.test(d))).toEqual([]);
    expect(read("lib/admin/github.ts")).toContain("fetch");
  });
});
