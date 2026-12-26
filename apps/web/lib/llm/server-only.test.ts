import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(webRoot, path), "utf8");

/** Every source file of the web app (no tests), relative to it. */
function sources(dir: string): string[] {
  return readdirSync(join(webRoot, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}
const all = [
  ...["app", "lib", "components"].flatMap(sources),
  "proxy.ts",
  "instrumentation.ts",
  "next.config.ts",
];
/** `fixtures.ts` is used by tests only and `types.ts` has no code. */
const NO_CODE = ["lib/llm/fixtures.ts", "lib/llm/types.ts"];

describe("the LLM stack stays on the server (DGN-37)", () => {
  it("DGN-37 every module imports server-only, so a client import fails the build", () => {
    const modules = sources("lib/llm").filter((f) => !NO_CODE.includes(f));
    expect(modules).toContain("lib/llm/index.ts");
    for (const file of modules) expect(read(file), file).toMatch(/^import "server-only";$/m);
    // Types only: no import or export that survives compilation.
    expect(read("lib/llm/types.ts")).not.toMatch(/^(import (?!type)|export (?!type|interface))/m);
  });

  it("DGN-37 DGN-38 only route handlers import it, and only its index", () => {
    const importers = all.filter(
      (f) => !f.startsWith("lib/llm/") && /["'][^"'\n]*\/llm(\/[^"'\n]*)?["']/.test(read(f)),
    );
    for (const file of importers) {
      expect(file).toMatch(/^app\/.*\/route\.ts$/);
      expect(read(file), file).not.toMatch(/\/llm\/[^"'\n]*["']/);
    }
  });

  it("DGN-37 the key is read in one place, used by generate only, and never NEXT_PUBLIC_", () => {
    expect(all.filter((f) => /process\.env\.ANTHROPIC_API_KEY/.test(read(f)))).toEqual([
      "lib/env.ts",
    ]);
    expect(all.filter((f) => /anthropicApiKey\b/.test(read(f))).sort()).toEqual([
      "lib/env.ts",
      "lib/llm/generate.ts",
    ]);
    // env-check.ts names the forbidden variable to reject it.
    expect(all.filter((f) => read(f).includes("NEXT_PUBLIC_ANTHROPIC_API_KEY"))).toEqual([
      "lib/env-check.ts",
    ]);
  });

  it("DGN-37 no client component names the key or imports the env module at run time", () => {
    for (const file of all.filter((f) => /^["']use client["']/m.test(read(f)))) {
      expect(read(file), file).not.toContain("ANTHROPIC_API_KEY");
      expect(read(file), file).not.toMatch(/^import (?!type ).*["'](@\/lib|\.\.?)\/env["']/m);
    }
  });

  it("DGN-43 one log call in the module, with a code and a status", () => {
    const lines = sources("lib/llm").flatMap((f) =>
      read(f)
        .split("\n")
        .filter((l) => /console\.|logServerError\(/.test(l)),
    );
    expect(lines.map((l) => l.trim())).toEqual(['logServerError("llm.failed", { code, status });']);
  });
});
