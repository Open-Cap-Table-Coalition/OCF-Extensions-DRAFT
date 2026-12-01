import fs from "fs";
import { execFileSync } from "child_process";
import { resolve, join, dirname } from "path";
import { fileURLToPath } from "url";
import { isDeepStrictEqual } from "util";
import { loadRegistryIndex } from "./registry-index.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// OCIP lifecycle: Draft → Review → Accepted → Deprecated → Superseded.
// Draft or Review may instead end in Rejected. `vendor` is not a lifecycle state.
const LIFECYCLE = ["draft", "review", "accepted", "deprecated", "superseded"];

// Fields a consumer resolves a pinned (id, version) by. The README's "Contract for validators"
// makes them immutable once the row is published, along with the schema file itself.
const IMMUTABLE_FIELDS = ["schema", "requires_ocf", "min_ocf_version", "requires_profiles"];

const rowKey = (row) => `${row.id}@${row.version}`;

/** The base ref the caller gave does not name a commit: a mistake in the call, not in the registry. */
export class BaseRefError extends Error {}

function statusMoveAllowed(from, to) {
  if (from === to) return true;
  if (to === "rejected") return from === "draft" || from === "review";
  const fromStep = LIFECYCLE.indexOf(from);
  return fromStep !== -1 && LIFECYCLE.indexOf(to) > fromStep;
}

/** True when two JSON texts hold the same value, so reformatting a schema is not a change. */
function sameJson(before, after) {
  if (before === undefined || after === undefined) return before === after;
  try {
    return isDeepStrictEqual(JSON.parse(before), JSON.parse(after));
  } catch {
    return before === after;
  }
}

/**
 * Rules about how the registry may change between two commits (OCIP-0001 §3 and §8):
 * a row is never removed, its status only moves forward along the lifecycle, and its schema and
 * dependency fields never change after it is published.
 *
 * @param {object} baseRegistry registry.json before the change
 * @param {object} headRegistry registry.json after the change
 * @param {(path: string) => string | undefined} readBaseFile file text before the change
 * @param {(path: string) => string | undefined} readHeadFile file text after the change
 * @returns {string[]} violation messages (empty if ok)
 */
export function assertRegistryHistory(baseRegistry, headRegistry, readBaseFile, readHeadFile) {
  const violations = [];
  const headRows = new Map((headRegistry.profiles ?? []).map((row) => [rowKey(row), row]));

  for (const before of baseRegistry.profiles ?? []) {
    const key = rowKey(before);
    const after = headRows.get(key);
    if (!after) {
      violations.push(`${key}: row removed; published rows are never removed`);
      continue;
    }

    if (!statusMoveAllowed(before.status, after.status)) {
      violations.push(`${key}: status must not move from ${before.status} to ${after.status}`);
    }

    for (const field of IMMUTABLE_FIELDS) {
      if (!isDeepStrictEqual(before[field], after[field])) {
        violations.push(`${key}: ${field} is immutable once published; add a new version`);
      }
    }

    if (!sameJson(readBaseFile(before.schema), readHeadFile(before.schema))) {
      violations.push(
        `${key}: schema file ${before.schema} is immutable once published; add a new version`
      );
    }
  }

  return violations;
}

// Far above any registry or schema file. The default limit is 1 MiB.
const MAX_FILE_BYTES = 64 * 1024 * 1024;

/**
 * @returns {string | undefined} the file's text at that commit, or undefined if it has none
 * @throws if the read fails for any other reason. Treating a failed read as a missing file would
 *   pass the check without comparing anything.
 */
function readFileAtCommit(ref, path, repoRoot) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: MAX_FILE_BYTES,
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
    if (git("ls-tree", ref, "--", path) === "") return undefined;
    return git("show", `${ref}:${path}`);
  } catch (error) {
    throw new Error(`cannot read ${path} at ${ref}: ${error.stderr?.trim() || error.message}`);
  }
}

function readWorkingFile(path, repoRoot) {
  try {
    return fs.readFileSync(join(repoRoot, path), "utf8");
  } catch {
    return undefined;
  }
}

/**
 * Compares registry.json and schema files in the working tree against a base commit.
 *
 * @param {string} baseRef git commit-ish to compare against (for a pull request, its base)
 * @param {string} repoRoot
 * @returns {Promise<{ ok: boolean, violations: string[], note?: string }>}
 * @throws {BaseRefError} if baseRef is not a commit in the repository
 * @throws if a file at baseRef cannot be read
 */
export async function checkRegistryHistory(baseRef, repoRoot = REPO_ROOT) {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`], {
      cwd: repoRoot,
      stdio: "ignore",
    });
  } catch {
    throw new BaseRefError(`base ref is not a commit in this repository: ${baseRef}`);
  }

  const baseText = readFileAtCommit(baseRef, "registry.json", repoRoot);
  if (baseText === undefined) {
    return { ok: true, violations: [], note: `no registry.json at ${baseRef}; nothing to compare` };
  }

  let baseRegistry;
  try {
    baseRegistry = JSON.parse(baseText);
  } catch {
    // A broken base cannot be compared against, and the change that repairs it must pass.
    return { ok: true, violations: [], note: `registry.json at ${baseRef} is not valid JSON` };
  }

  const { registry: headRegistry } = await loadRegistryIndex(repoRoot);
  const violations = assertRegistryHistory(
    baseRegistry,
    headRegistry,
    (path) => readFileAtCommit(baseRef, path, repoRoot),
    (path) => readWorkingFile(path, repoRoot)
  );
  return { ok: violations.length === 0, violations };
}
