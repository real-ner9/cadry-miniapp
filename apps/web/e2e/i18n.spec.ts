import { test, expect } from "@playwright/test";
import en from "../src/i18n/en.json" with { type: "json" };
import ru from "../src/i18n/ru.json" with { type: "json" };

function flatten(obj: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? flatten(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

/** Russian plural forms (_one/_few/_many) are extra by design; everything else must match 1:1. */
const base = (key: string) => key.replace(/_(one|few|many|other)$/, "");

test("en.json and ru.json define the same keys", () => {
  const enKeys = new Set(flatten(en).map(base));
  const ruKeys = new Set(flatten(ru).map(base));
  expect([...enKeys].filter((k) => !ruKeys.has(k))).toEqual([]);
  expect([...ruKeys].filter((k) => !enKeys.has(k))).toEqual([]);
});

test("no translation is left empty", () => {
  for (const dict of [en, ru] as Record<string, unknown>[]) {
    const empty = flatten(dict).filter((k) => {
      const v = k.split(".").reduce<unknown>((o, p) => (o as Record<string, unknown>)?.[p], dict);
      return typeof v !== "string" || v.trim() === "";
    });
    expect(empty).toEqual([]);
  }
});
