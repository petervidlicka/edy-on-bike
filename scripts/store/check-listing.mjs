/**
 * Checks every copy block in docs/store/listing.md against its store character limit, so an
 * edit that would be rejected by App Store Connect or Play Console fails here first.
 *
 * A block is marked with `<!-- listing:<id> max=<n> -->` followed by a ```text fence.
 * Apple's keyword field also must not contain spaces after commas.
 *
 * Usage: npm run store:check
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const listing = readFileSync(join(ROOT, "docs/store/listing.md"), "utf8");
const BLOCK = /<!-- listing:([\w-]+) max=(\d+) -->\s*```text\n([\s\S]*?)\n```/g;

let failures = 0;
let count = 0;
for (const [, id, max, body] of listing.matchAll(BLOCK)) {
  count += 1;
  // Stores count characters as the user sees them, so count code points, not UTF-16 units.
  const length = [...body].length;
  const ok = length <= Number(max);
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${id.padEnd(18)} ${String(length).padStart(4)} / ${max}`);
  if (id === "ios-keywords" && /,\s/.test(body)) {
    failures += 1;
    console.log("FAIL ios-keywords contains a space after a comma (wastes characters)");
  }
}

if (count === 0) throw new Error("No listing blocks found in docs/store/listing.md");
if (failures > 0) {
  console.error(`${failures} listing field(s) over the limit.`);
  process.exit(1);
}
