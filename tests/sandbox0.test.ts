import { it } from "vitest";
import { sweep } from "./sweep";

it("每一段都点得断，少于 1 秒，资料不齐的线都有警告（第 1 份）", () => sweep(0), 60_000);
