#!/usr/bin/env node
// Checks that the working tree only changes the registry in allowed ways since a base commit.
//
//   node lib/run-registry-history-check.mjs --base <git-ref>
//
// Exits 1 on a violation or when the check cannot run, and 2 on a usage error.
import { parseArgs } from "util";
import { BaseRefError, checkRegistryHistory } from "./registry-history.mjs";

function usageError(message) {
  console.error(`${message}\nusage: run-registry-history-check.mjs --base <git-ref>`);
  process.exit(2);
}

let base;
try {
  ({
    values: { base },
  } = parseArgs({ options: { base: { type: "string" } } }));
} catch (error) {
  usageError(error.message);
}
// A missing or empty ref must fail. Passing silently would switch the check off.
if (!base || base.startsWith("-")) {
  usageError("--base needs a git ref");
}

let result;
try {
  result = await checkRegistryHistory(base);
} catch (error) {
  if (error instanceof BaseRefError) usageError(error.message);
  console.error(`registry history check could not run: ${error.message}`);
  process.exit(1);
}

if (!result.ok) {
  console.error("registry history check failed", result.violations);
  process.exit(1);
}
console.log(`OK registry history against ${base}${result.note ? ` (${result.note})` : ""}`);
