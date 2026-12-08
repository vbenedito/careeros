import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const css = readFileSync(`${root}app/globals.css`, "utf8");

describe("RDS-02 type", () => {
  it("RDS-02 self-hosts IBM Plex Sans 400, 500 and 600 with font-display swap", () => {
    for (const weight of [400, 500, 600]) {
      const file = `ibm-plex-sans-latin-${weight}-normal.woff2`;
      expect(css).toContain(`/fonts/${file}`);
      expect(existsSync(`${root}public/fonts/${file}`)).toBe(true);
    }
    expect(css.match(/font-display:\s*swap/g)).toHaveLength(3);
    expect(existsSync(`${root}public/fonts/IBM-PLEX-SANS-LICENSE.txt`)).toBe(true);
  });

  it("RDS-02 makes no request to another site and keeps a system fallback", () => {
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).toMatch(/--font-sans:\s*"IBM Plex Sans",[^;]*sans-serif/);
  });
});
