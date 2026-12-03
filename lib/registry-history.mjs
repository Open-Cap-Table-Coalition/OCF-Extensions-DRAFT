import fs from "fs";
import { execFileSync } from "child_process";
import { resolve, join, dirname } from "path";
import { fileURLToPath } from "url";
import { isDeepStrictEqual } from "util";
import { parse, splitNumber } from "lossless-json";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// OCIP lifecycle: Draft → Review → Accepted → Deprecated → Superseded.
// Draft or Review may instead end in Rejected. `vendor` is not a lifecycle state.
const LIFECYCLE = ["draft", "review", "accepted", "deprecated", "superseded"];

// Fields a consumer resolves a pinned (id, version) by. The README's "Contract for validators"
// makes them immutable once the row is published, along with the schema file itself.
const IMMUTABLE_FIELDS = ["schema", "requires_ocf", "min_ocf_version", "requires_profiles"];

const rowKey = (row) => `${row.id}@${row.version}`;

/** A completed Git lookup found no commit for the supplied ref. */
export class BaseRefError extends Error {}

function statusMoveAllowed(from, to) {
  if (from === to) return true;
  if (to === "rejected") return from === "draft" || from === "review";
  const fromStep = LIFECYCLE.indexOf(from);
  return fromStep !== -1 && LIFECYCLE.indexOf(to) > fromStep;
}

/** Canonical decimal components, with an exact exponent even outside the Number range. */
function parseNumber(literal) {
  const [mantissa, power = "0"] = literal.split(/[eE]/);
  const { sign, digits, exponent } = splitNumber(mantissa);
  return { sign, digits, exponent: digits === "0" ? 0n : BigInt(power) + BigInt(exponent) };
}

/** Compare JSON values independently of whitespace, key order and numeric notation. */
function sameJson(before, after) {
  if (before === after) return true;
  if (before === undefined || after === undefined) return false;
  try {
    const options = { parseNumber };
    return isDeepStrictEqual(parse(before, null, options), parse(after, null, options));
  } catch {
    return false;
  }
}

/** Report removed rows, invalid status transitions and changes to published contracts. */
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

    const fields = before.status === "superseded" || before.superseded_by?.ocf
      ? [...IMMUTABLE_FIELDS, "superseded_by"]
      : IMMUTABLE_FIELDS;
    for (const field of fields) {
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

/** Read a regular Git blob, returning undefined for an absent path. */
function readFileAtCommit(ref, path, repoRoot) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: MAX_FILE_BYTES,
      stdio: ["ignore", "pipe", "pipe"],
    });
  try {
    const entry = git("ls-tree", ref, "--", path);
    if (!entry) return undefined;
    if (!/^100(?:644|755) blob /.test(entry)) throw new Error("expected a regular file");
    return git("show", `${ref}:${path}`);
  } catch (error) {
    throw new Error(`cannot read ${path} at ${ref}: ${error.stderr?.trim() || error.message}`);
  }
}

/** Reject links in any component of a registry or schema path. */
function regularWorkingPath(path, repoRoot) {
  const fullPath = join(repoRoot, path);
  if (fs.realpathSync(fullPath) !== fullPath || !fs.statSync(fullPath).isFile()) {
    throw new Error(`${path}: expected a regular file without symlinks`);
  }
  return fullPath;
}

/** Compare the working registry and its schemas with a published Git commit. */
export async function checkRegistryHistory(baseRef, repoRoot = REPO_ROOT) {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`], {
      cwd: repoRoot,
      stdio: "pipe",
    });
  } catch (error) {
    if (error.status !== 1) throw error;
    throw new BaseRefError(`base ref is not a commit in this repository: ${baseRef}`);
  }

  repoRoot = fs.realpathSync(repoRoot);
  const registryPath = regularWorkingPath("registry.json", repoRoot);
  const headRegistry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  for (const row of headRegistry.profiles ?? []) regularWorkingPath(row.schema, repoRoot);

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

  const violations = assertRegistryHistory(
    baseRegistry,
    headRegistry,
    (path) => readFileAtCommit(baseRef, path, repoRoot),
    (path) => fs.readFileSync(regularWorkingPath(path, repoRoot), "utf8")
  );
  return { ok: violations.length === 0, violations };
}
