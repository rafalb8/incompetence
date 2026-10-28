/** Local global/project memory storage. */
import { createHash, randomBytes } from "node:crypto";
import { promises as fs, lstatSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";

export type Scope = "global" | "project";
export type Memory = { id: string; text: string; scope: Scope };
export type Paths = Record<Scope, string>;
export type Store = Record<Scope, Memory[]> & { errors: string[] };

const MAX_FILE_BYTES = 64 * 1024;
const FILE = "memory.md";

export const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
export const all = (s: Store) => [...s.global, ...s.project];

export function projectRoot(cwd: string): string {
  const start = resolve(cwd);
  let dir = start;
  // .git can be a directory or a worktree pointer file.
  while (true) {
    try {
      lstatSync(join(dir, ".git"));
      return dir;
    } catch {
      /* look above */
    }
    const parent = dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
}

export function paths(cwd: string): Paths {
  return {
    global: join(getAgentDir(), FILE),
    project: join(projectRoot(cwd), CONFIG_DIR_NAME, FILE),
  };
}

async function readFile(path: string, scope: Scope): Promise<Memory[]> {
  let data: string;
  try {
    const stat = await fs.lstat(path);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
      throw new Error(`Invalid or oversized memory file: ${path}`);
    }
    data = await fs.readFile(path, "utf8");
    if (Buffer.byteLength(data) > MAX_FILE_BYTES)
      throw new Error(`Oversized memory file: ${path}`);
  } catch (e: any) {
    if (e?.code === "ENOENT") return [];
    throw e;
  }

  const entries: Memory[] = [];
  const ids = new Set<string>();
  for (const [i, line] of data.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const match = /^- \[([gp]-[a-f\d]{8})\] (.+)$/.exec(line);
    if (!match || !match[1].startsWith(scope === "global" ? "g-" : "p-")) {
      throw new Error(
        `Invalid line ${i + 1} in ${path}; expected '- [${scope === "global" ? "g" : "p"}-12345678] fact'. Headings/comments are not supported.`,
      );
    }
    if (ids.has(match[1]))
      throw new Error(`Duplicate ID ${match[1]} in ${path}`);
    ids.add(match[1]);
    entries.push({ id: match[1], text: match[2], scope });
  }
  return entries;
}

/** Read each scope independently: a broken file must not hide the healthy scope. */
export async function load(p: Paths, trusted: boolean): Promise<Store> {
  const results = await Promise.allSettled([
    readFile(p.global, "global"),
    trusted ? readFile(p.project, "project") : Promise.resolve([] as Memory[]),
  ]);
  const errors: string[] = [];
  const get = (i: number, scope: Scope): Memory[] => {
    const r = results[i];
    if (r.status === "fulfilled") return r.value;
    errors.push(
      `${scope}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`,
    );
    return [];
  };
  return { global: get(0, "global"), project: get(1, "project"), errors };
}

/** Atomic single-file replacement; remove the file when the last entry is forgotten. */
export async function writeFile(path: string, entries: Memory[]) {
  if (!entries.length) {
    await fs.rm(path, { force: true });
    return;
  }
  await fs.mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await fs.writeFile(
      tmp,
      entries.map((m) => `- [${m.id}] ${m.text}`).join("\n") + "\n",
      {
        mode: 0o600,
        flag: "wx",
      },
    );
    await fs.rename(tmp, path);
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

export function token(store: Store, text: string, scope: Scope): string {
  return createHash("sha256")
    .update(JSON.stringify({ entries: all(store), text, scope }))
    .digest("hex")
    .slice(0, 16);
}
