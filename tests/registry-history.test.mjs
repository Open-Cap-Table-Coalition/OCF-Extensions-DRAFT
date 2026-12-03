import { execFileSync, spawnSync } from "child_process";
import fs from "fs";
import { mkdtempSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { resolve, join, dirname } from "path";
import { fileURLToPath } from "url";
import {
  assertRegistryHistory,
  checkRegistryHistory,
} from "../lib/registry-history.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = join(REPO_ROOT, "lib", "run-registry-history-check.mjs");

const SCHEMA_PATH = "profiles/ocf.test-fixture/1.0.0/schema.json";
const SCHEMA = '{ "$schema": "http://json-schema.org/draft-07/schema", "type": "object" }';
const CHANGED_SCHEMA = '{ "$schema": "http://json-schema.org/draft-07/schema", "type": "array" }';
const REFORMATTED_SCHEMA =
  '{\n  "type": "object",\n  "$schema": "http://json-schema.org/draft-07/schema"\n}\n';

const baseRow = {
  id: "ocf.test-fixture",
  version: "1.0.0",
  status: "draft",
  schema: SCHEMA_PATH,
  spec: "specs/ocf.test-fixture.md",
  requires_ocf: ">=1.3.0",
  min_ocf_version: "1.3.0",
  requires_profiles: [],
  owner: "coalition",
};

const vendorRow = {
  ...baseRow,
  id: "com.example.test-tags",
  status: "vendor",
  schema: "profiles/com.example.test-tags/1.0.0/schema.json",
  spec: undefined,
  owner: "Example Inc",
};

const registryOf = (...profiles) => ({ version: "1.0.0", profiles });
const filesOf = (files) => (path) => files[path];
const unchangedSchema = filesOf({ [SCHEMA_PATH]: SCHEMA, [vendorRow.schema]: SCHEMA });

/** History check for one row whose registry entry changed and whose schema file did not. */
function violationsForRowChange(before, after) {
  return assertRegistryHistory(
    registryOf(before),
    registryOf(after),
    unchangedSchema,
    unchangedSchema
  );
}

describe("assertRegistryHistory", () => {
  test("accepts an unchanged registry", () => {
    expect(violationsForRowChange(baseRow, baseRow)).toEqual([]);
  });

  test("accepts a new row", () => {
    const v = assertRegistryHistory(
      registryOf(baseRow),
      registryOf(baseRow, vendorRow),
      unchangedSchema,
      unchangedSchema
    );
    expect(v).toEqual([]);
  });

  test("rejects removing a row", () => {
    const v = assertRegistryHistory(
      registryOf(baseRow, vendorRow),
      registryOf(baseRow),
      unchangedSchema,
      unchangedSchema
    );
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/com\.example\.test-tags@1\.0\.0.*removed/);
  });

  test("rejects changing a row's version in place", () => {
    const v = violationsForRowChange(baseRow, {
      ...baseRow,
      version: "1.0.1",
      schema: "profiles/ocf.test-fixture/1.0.1/schema.json",
    });
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/ocf\.test-fixture@1\.0\.0.*removed/);
  });

  test.each([
    ["draft", "review"],
    ["draft", "accepted"],
    ["draft", "rejected"],
    ["review", "accepted"],
    ["review", "rejected"],
    ["accepted", "deprecated"],
    ["accepted", "superseded"],
    ["deprecated", "superseded"],
  ])("accepts status moving from %s to %s", (from, to) => {
    const v = violationsForRowChange(
      { ...baseRow, status: from },
      { ...baseRow, status: to }
    );
    expect(v).toEqual([]);
  });

  test.each([
    ["review", "draft"],
    ["accepted", "draft"],
    ["accepted", "review"],
    ["accepted", "rejected"],
    ["deprecated", "accepted"],
    ["deprecated", "rejected"],
    ["superseded", "accepted"],
    ["superseded", "deprecated"],
    ["rejected", "draft"],
    ["rejected", "accepted"],
    ["draft", "vendor"],
    ["vendor", "draft"],
  ])("rejects status moving from %s to %s", (from, to) => {
    const v = violationsForRowChange(
      { ...baseRow, status: from },
      { ...baseRow, status: to }
    );
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(new RegExp(`status.*${from}.*${to}`));
  });

  test.each([
    ["requires_ocf", ">=1.4.0"],
    ["min_ocf_version", "1.4.0"],
    ["requires_profiles", [{ id: "ocf.other", version: ">=1.0.0" }]],
  ])("rejects changing %s on a published row", (field, value) => {
    const v = violationsForRowChange(baseRow, { ...baseRow, [field]: value });
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(new RegExp(`${field}.*immutable`));
  });

  test.each([
    ["title", "A clearer title"],
    ["description", "A clearer description"],
    ["spec", "specs/ocf.test-fixture-v2.md"],
    ["superseded_by", { id: "ocf.test-fixture", version: "2.0.0" }],
  ])("accepts changing %s on a published row", (field, value) => {
    expect(violationsForRowChange(baseRow, { ...baseRow, [field]: value })).toEqual([]);
  });

  const graduation = { ocf: true, version: "1.5.0", object_types: ["TEST"] };
  const graduated = { ...baseRow, status: "superseded", superseded_by: graduation };

  test("accepts publishing a graduation decision", () => {
    expect(violationsForRowChange({ ...baseRow, status: "accepted" }, graduated)).toEqual([]);
  });

  test.each([null, undefined, { ...graduation, version: "1.6.0" }, { ...graduation, object_types: [] }])(
    "rejects rewriting a published graduation as %j",
    (pointer) => {
      const errors = violationsForRowChange(graduated, { ...graduated, superseded_by: pointer });
      expect(errors).toEqual([expect.stringMatching(/superseded_by.*immutable/)]);
    }
  );

  test.each([
    ["9007199254740992", "9007199254740993", false],
    ["1e-400", "0", false],
    ["1e9007199254740992", "1e9007199254740993", false],
    ["1.2345000000000000001", "1.2345", false],
    ["9007199254740993", "90071992547409930.0e-1", true],
    ["-0e200", "0", true],
    ["1", '"1"', false],
  ])("compares schema numbers %s and %s exactly", (before, after, equal) => {
    const registry = registryOf(baseRow);
    const files = (value) => filesOf({ [SCHEMA_PATH]: `{"const":${value}}` });
    const errors = assertRegistryHistory(registry, registry, files(before), files(after));
    expect(errors).toHaveLength(equal ? 0 : 1);
  });

  test.each(["draft", "review", "accepted", "deprecated", "superseded", "rejected"])(
    "rejects editing the schema file of a %s row",
    (status) => {
      const registry = registryOf({ ...baseRow, status });
      const v = assertRegistryHistory(
        registry,
        registry,
        filesOf({ [SCHEMA_PATH]: SCHEMA }),
        filesOf({ [SCHEMA_PATH]: CHANGED_SCHEMA })
      );
      expect(v).toHaveLength(1);
      expect(v[0]).toMatch(/schema.*immutable/);
    }
  );

  test("rejects editing the schema file of a vendor row", () => {
    const registry = registryOf(vendorRow);
    const v = assertRegistryHistory(
      registry,
      registry,
      filesOf({ [vendorRow.schema]: SCHEMA }),
      filesOf({ [vendorRow.schema]: CHANGED_SCHEMA })
    );
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/com\.example\.test-tags@1\.0\.0.*schema.*immutable/);
  });

  test("rejects deleting the schema file of a published row", () => {
    const registry = registryOf(baseRow);
    const v = assertRegistryHistory(
      registry,
      registry,
      filesOf({ [SCHEMA_PATH]: SCHEMA }),
      filesOf({})
    );
    expect(v).toHaveLength(1);
    expect(v[0]).toMatch(/schema.*immutable/);
  });

  test("accepts reformatting a schema file without changing its content", () => {
    const registry = registryOf(baseRow);
    const v = assertRegistryHistory(
      registry,
      registry,
      filesOf({ [SCHEMA_PATH]: SCHEMA }),
      filesOf({ [SCHEMA_PATH]: REFORMATTED_SCHEMA })
    );
    expect(v).toEqual([]);
  });
});

/** A throwaway git repository with a published registry (one row by default), committed. */
function makeRepo(registry = registryOf(baseRow)) {
  const dir = mkdtempSync(join(tmpdir(), "ext-reg-history-"));
  const write = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    fs.writeFileSync(join(dir, path), content);
  };
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: dir, stdio: "pipe" }
    );
  git("init", "--quiet");
  write("README.md", "empty\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "empty");
  git("tag", "before-registry");
  write("registry.json", JSON.stringify(registry));
  write(SCHEMA_PATH, SCHEMA);
  git("add", ".");
  git("commit", "--quiet", "-m", "registry");
  return { dir, write, git };
}

describe("checkRegistryHistory against a git base", () => {
  const repos = [];
  const newRepo = (registry) => {
    const repo = makeRepo(registry);
    repos.push(repo.dir);
    return repo;
  };
  afterAll(() => {
    for (const dir of repos) fs.rmSync(dir, { recursive: true, force: true });
  });

  test("passes when the working tree matches the base", async () => {
    const { dir } = newRepo();
    const result = await checkRegistryHistory("HEAD", dir);
    expect(result).toEqual({ ok: true, violations: [] });
  });

  test("fails when the working tree removes a row", async () => {
    const { dir, write } = newRepo();
    write("registry.json", JSON.stringify(registryOf()));
    const result = await checkRegistryHistory("HEAD", dir);
    expect(result.ok).toBe(false);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]).toMatch(/removed/);
  });

  test("fails when the working tree edits a published schema", async () => {
    const { dir, write } = newRepo();
    write(SCHEMA_PATH, CHANGED_SCHEMA);
    const result = await checkRegistryHistory("HEAD", dir);
    expect(result.ok).toBe(false);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]).toMatch(/schema.*immutable/);
  });

  test.each(["registry.json", SCHEMA_PATH, "profiles"])(
    "rejects a working-tree symlink at %s even on first publication",
    async (path) => {
      const { dir } = newRepo();
      fs.renameSync(join(dir, path), join(dir, "target"));
      fs.symlinkSync(join(dir, "target"), join(dir, path));
      await expect(checkRegistryHistory("before-registry", dir)).rejects.toThrow(/regular file/);
    }
  );

  test.each(["registry.json", SCHEMA_PATH])("rejects a base symlink at %s", async (path) => {
    const { dir, git } = newRepo();
    fs.renameSync(join(dir, path), join(dir, "target"));
    fs.symlinkSync(join(dir, "target"), join(dir, path));
    git("add", ".");
    git("commit", "--quiet", "-m", "link");
    fs.unlinkSync(join(dir, path));
    fs.renameSync(join(dir, "target"), join(dir, path));
    await expect(checkRegistryHistory("HEAD", dir)).rejects.toThrow(/regular file/);
  });

  test("passes with a note when the base predates registry.json", async () => {
    const { dir } = newRepo();
    const result = await checkRegistryHistory("before-registry", dir);
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.note).toMatch(/before-registry/);
  });

  test("throws when the base ref is not a commit", async () => {
    const { dir } = newRepo();
    await expect(checkRegistryHistory("no-such-ref", dir)).rejects.toThrow(/no-such-ref/);
  });

  test("fails when the working tree removes rows from a base registry over 1 MiB", async () => {
    // Larger than the default output limit of a child process, which must not read as "no file".
    const rows = Array.from({ length: 20 }, (_, i) => ({
      ...baseRow,
      version: `1.0.${i}`,
      owner: "x".repeat(64 * 1024),
    }));
    const { dir, write } = newRepo(registryOf(...rows));
    write("registry.json", JSON.stringify(registryOf()));
    const result = await checkRegistryHistory("HEAD", dir);
    expect(result.ok).toBe(false);
    expect(result.violations).toHaveLength(rows.length);
  });

  test("throws when registry.json exists at the base but cannot be read", async () => {
    const { dir, git } = newRepo();
    const blob = git("rev-parse", "HEAD:registry.json").toString().trim();
    fs.rmSync(join(dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
    await expect(checkRegistryHistory("HEAD", dir)).rejects.toThrow(/registry\.json/);
  });
});

describe("run-registry-history-check CLI", () => {
  const run = (...args) =>
    spawnSync(process.execPath, [CLI, ...args], { cwd: REPO_ROOT, encoding: "utf8" });

  test("exits 2 when --base is missing, instead of skipping the check", () => {
    const result = run();
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/--base/);
  });

  test("exits 2 when --base is empty", () => {
    const result = run("--base", "");
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/--base/);
  });

  test("exits 2 when the base ref is not a commit", () => {
    const result = run("--base", "no-such-ref");
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/no-such-ref/);
    expect(result.stderr).toMatch(/usage:/);
  });

  test("exits 1 without a usage message when the check itself cannot run", () => {
    // Point git at a repository whose base registry.json cannot be read. The command line is fine.
    const { dir, git } = makeRepo();
    try {
      const blob = git("rev-parse", "HEAD:registry.json").toString().trim();
      fs.rmSync(join(dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
      const result = spawnSync(process.execPath, [CLI, "--base", "HEAD"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        env: { ...process.env, GIT_DIR: join(dir, ".git") },
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/cannot read registry\.json/);
      expect(result.stderr).not.toMatch(/usage:/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("exits 1 when Git cannot execute", () => {
    const result = spawnSync(process.execPath, [CLI, "--base", "HEAD"], {
      encoding: "utf8",
      env: { ...process.env, PATH: "" },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/ENOENT/);
    expect(result.stderr).not.toMatch(/usage:/);
  });

  test("exits 0 against an unchanged published fixture", () => {
    const { dir } = makeRepo();
    try {
      fs.cpSync(join(REPO_ROOT, "lib"), join(dir, "lib"), { recursive: true });
      fs.symlinkSync(join(REPO_ROOT, "node_modules"), join(dir, "node_modules"), "dir");
      const result = spawnSync(process.execPath, ["lib/run-registry-history-check.mjs", "--base", "HEAD"], {
        cwd: dir, encoding: "utf8",
      });
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toBe("OK registry history against HEAD\n");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
