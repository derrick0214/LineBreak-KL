import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("no file in the repository shows Chinese characters. Where they are needed they are written as codes", () => {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\0").filter((f) => f && existsSync(f));
  expect(files.length).toBeGreaterThan(50);
  const chinese = /[\u3400-\u9fff]/;
  const found = files.filter((f) => chinese.test(f) || (/\.(ts|tsx|js|mjs|json|md|css|html|py|csv|txt|yml|yaml)$/.test(f) && chinese.test(readFileSync(f, "utf8"))));
  expect(found).toEqual([]);
});
