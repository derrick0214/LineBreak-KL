import { it } from "vitest";
import { sweep } from "./sweep";

it("every segment can be cut in under 1 second, and lines with incomplete data get a warning (part 1)", () => sweep(0), 60_000);
