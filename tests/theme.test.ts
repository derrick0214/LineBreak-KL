import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DAY, lit, NIGHT, type Rgb } from "../src/scene/palette";

const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");
const varsOf = (selector: string) => {
  const from = css.indexOf(`${selector} {`);
  return new Map([...css.slice(from, css.indexOf("\n}", from)).matchAll(/^ {2}--([\w-]+): ([^;]+);/gm)].map((m) => [m[1]!, m[2]!]));
};
const [night, day] = [varsOf(":root"), varsOf(':root[data-theme="day"]')];

const rgbOf = (s: string): number[] => (s.startsWith("#") ? (s.length === 4 ? [...s.slice(1)].map((c) => c + c) : s.slice(1).match(/../g)!).map((h) => parseInt(h, 16)) : s.split(" ").map(Number));
const light = (c: readonly number[]) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: readonly number[], b: readonly number[]) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

it("every night colour also has a day colour", () => {
  const colours = [...night].filter(([name]) => !["chinese", "mono"].includes(name)).map(([name]) => name);
  expect(colours.length).toBeGreaterThan(30);
  expect(colours.filter((name) => !day.has(name))).toEqual([]);
});

it("text is easy to read in both sets (contrast of at least 4.5)", () => {
  for (const [name, vars] of [["night", night], ["day", day]] as const) {
    for (const back of ["night", "panel", "pop"]) {
      for (const word of ["text", "quiet", "waiting", "bus", "soft", "small-name"]) {
        expect(contrast(rgbOf(vars.get(word)!), rgbOf(vars.get(back)!)), `${name}: ${word} on ${back}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(rgbOf(vars.get("text")!), rgbOf(vars.get("raised")!)), `${name}: selected button`).toBeGreaterThanOrEqual(4.5);
  }
});

it("lines, people and buses on the map stand out from the background", () => {
  for (const tone of [NIGHT, DAY]) {
    const ground = rgbOf(tone.ground);
    for (const key of ["waiting", "carried", "riding", "rerouted", "bus", "break", "mark"] as const) {
      expect(contrast(tone[key] as Rgb, ground), `${tone.name}: ${key}`).toBeGreaterThan(2.3);
    }
    for (const hex of ["#E57200", "#76232F", "#D50032", "#047940", "#FFCD00", "#84BD00", "#FF00FF"]) {
      expect(contrast(lit(hex, tone), ground), `${tone.name}: ${hex}`).toBeGreaterThan(2);
    }
  }
});
