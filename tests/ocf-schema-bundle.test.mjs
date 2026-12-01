import { createHash } from "crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  getOcfSchemaRoot,
  validateOcfDirectory,
} from "../lib/validate-ocf-package.mjs";

const OCF_VERSION = "1.3.0-alpha+main";

/**
 * Copies the OCF sample package from the pinned tree and sets its manifest to
 * `ocfVersion`. The sample manifest predates the version bump and its checksums
 * are stale, so both are rewritten here.
 */
function samplePackage(ocfVersion) {
  const dir = mkdtempSync(join(tmpdir(), "ocf-samples-"));
  cpSync(join(getOcfSchemaRoot(), "samples"), dir, { recursive: true });
  const manifestPath = join(dir, "Manifest.ocf.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.ocf_version = ocfVersion;
  for (const [field, files] of Object.entries(manifest)) {
    if (!field.endsWith("_files")) continue;
    for (const file of files) {
      const bytes = readFileSync(join(dir, file.filepath));
      file.md5 = createHash("md5").update(bytes).digest("hex");
    }
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return dir;
}

describe("pinned OCF schema bundle", () => {
  const dirs = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const validate = (ocfVersion) => {
    dirs.push(samplePackage(ocfVersion));
    return validateOcfDirectory(dirs.at(-1));
  };

  // The sample package has vesting terms and equity compensation issuances,
  // which OCF publishes through version dispatchers.
  test(`accepts the OCF sample package at ${OCF_VERSION}`, async () => {
    expect(await validate(OCF_VERSION)).toBe(true);
  });

  test("rejects a manifest that declares another OCF version", async () => {
    const log = console.log;
    console.log = () => {};
    try {
      expect(await validate("1.2.1-alpha+main")).toBe(false);
    } finally {
      console.log = log;
    }
  });
});
