import { describe, expect, it } from "vitest";
import { parseArgs } from "node:util";
import { buildRerunCommand } from "@counterexample-studio/core";
import { normalizeSeedArgs, parseCliSampling, parseExampleRunRequest, parseLocalRunRequest } from "./request-validation.js";

const replay = { modulePath: "./target.ts", propertyPath: "./property.ts", exportName: "subject", caseId: "contract", seed: 123, runs: 350, path: "0:2:1" };

describe("CLI sampling", () => {
  it.each(["0", "-1", "0.99", "1.5", "3x", "", "9007199254740992"])("rejects --runs %s", (runs) => {
    expect(() => parseCliSampling({ runs })).toThrow("--runs");
  });

  it.each(["-42", "-2147483648", "0", "2147483647"])("accepts the saved rerun for seed %s", (seed) => {
    const command = buildRerunCommand({
      ...replay, propertiesPath: replay.propertyPath, id: replay.caseId,
      seed: Number(seed), counterexamplePath: replay.path
    });
    const tokens = command.match(/--seed(?:=| )-?\d+/)![0].split(" ");
    const { values } = parseArgs({ args: normalizeSeedArgs(tokens), options: { seed: { type: "string" } } });
    expect(parseCliSampling(values).seed).toBe(Number(seed));
  });

  it("preserves explicit values and rejects partial seeds", () => {
    expect(normalizeSeedArgs(["--seed=-42", "--runs", "10"])).toEqual(["--seed=-42", "--runs", "10"]);
    expect(parseCliSampling({ seed: "-42", runs: "10" })).toEqual({ seed: -42, numRuns: 10 });
    expect(() => parseCliSampling({ seed: "3.2" })).toThrow("--seed");
    expect(() => parseCliSampling({ seed: "2147483648" })).toThrow("--seed");
  });
});

describe("run request validation", () => {
  it("forwards all deterministic replay options to the worker", () => {
    expect(parseLocalRunRequest(replay)).toEqual({ modulePath: "./target.ts", propertiesPath: "./property.ts", exportName: "subject", caseId: "contract", seed: 123, numRuns: 350, path: "0:2:1" });
  });
  it("keeps ordinary local suites and property-defined exports usable", () => {
    expect(parseLocalRunRequest({ modulePath: "target.ts", propertyPath: "property.ts" })).toEqual({ modulePath: "target.ts", propertiesPath: "property.ts" });
  });
  it.each([{ ...replay, caseId: undefined }, { ...replay, seed: undefined }, { ...replay, path: "bad" }])("rejects incomplete replay metadata", (request) => {
    expect(() => parseLocalRunRequest(request)).toThrow(/path|seed/i);
  });
  it.each([0, -1, 1.5, 10001, "100"])("rejects invalid sampling budget %s", (runs) => {
    expect(() => parseLocalRunRequest({ ...replay, runs })).toThrow("Runs");
    expect(() => parseExampleRunRequest({ exampleId: "chunk-buggy", runs })).toThrow("Runs");
  });
});
