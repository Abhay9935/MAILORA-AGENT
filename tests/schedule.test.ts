import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { services } from "../apps/api/schedule";
it("assigns every scheduled service once per cycle with separate mail and delivery budgets", () => {
  const triggers = JSON.parse(readFileSync("wrangler.jsonc", "utf8")).triggers
    .crons as string[];
  expect(triggers.flatMap(services).sort()).toEqual([
    "brief",
    "delivery",
    "engine",
    "journeys",
    "maintenance",
    "subscriptions",
    "sync",
  ]);
  expect(services("*/15 * * * *")).toEqual(["sync"]);
  expect(services("unknown")).toEqual([]);
});
