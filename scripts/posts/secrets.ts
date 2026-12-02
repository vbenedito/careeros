/**
 * PST-22.2, PST-22.4, PST-20: writes a rotated token back to a repository secret of the ops repo
 * with the fine-grained `OPS_SECRETS_PAT` (Secrets: read and write on the ops repo only). The
 * encryption (public key + sealed box) is done by `gh secret set`, which is on the Actions
 * runner, so no crypto dependency is added. The value goes to the child's stdin, never an
 * argument; the child's output is discarded, because a failure text could echo a value.
 */
import { spawn } from "node:child_process";

/** A secret could not be written. Carries the secret name only, never a value. */
export class SecretWriteError extends Error {
  readonly secret: string;
  constructor(secret: string) {
    super(`the secret ${secret} could not be written`);
    this.name = "SecretWriteError";
    this.secret = secret;
  }
}

export interface SecretWriter {
  write(name: string, value: string): Promise<void>;
}

/** Runs a command with `stdin` as its input and no shell; resolves with the exit code only. */
export type RunWithStdin = (
  command: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; stdin: string },
) => Promise<{ code: number }>;

export const nodeRunWithStdin: RunWithStdin = (command, args, options) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { env: options.env, stdio: ["pipe", "ignore", "ignore"] });
    child.on("error", () => resolve({ code: 127 }));
    child.on("close", (code) => resolve({ code: code ?? 1 }));
    child.stdin.on("error", () => undefined); // a child that exits early closes the pipe
    child.stdin.end(options.stdin);
  });

export interface GhSecretWriterOptions {
  /** `owner/name` of the ops repo. */
  repo: string;
  /** `OPS_SECRETS_PAT`; empty means "not set" and every write fails. */
  token: string;
  run?: RunWithStdin;
}

const SECRET_NAME = /^[A-Z][A-Z0-9_]*$/;

export class GhSecretWriter implements SecretWriter {
  readonly #o: GhSecretWriterOptions;
  constructor(options: GhSecretWriterOptions) {
    this.#o = options;
  }

  async write(name: string, value: string): Promise<void> {
    if (!SECRET_NAME.test(name) || this.#o.token === "" || value === "") {
      throw new SecretWriteError(name);
    }
    const run = this.#o.run ?? nodeRunWithStdin;
    const result = await run("gh", ["secret", "set", name, "--repo", this.#o.repo], {
      env: { ...process.env, GH_TOKEN: this.#o.token, GH_PROMPT_DISABLED: "1" },
      stdin: value,
    }).catch(() => ({ code: 1 }));
    if (result.code !== 0) throw new SecretWriteError(name);
  }
}
