import { describe, expect, it } from "vitest";
import { defineProperties, fc, runPropertySuite } from "./index.js";

describe("runPropertySuite", () => {
  const identity = {
    id: "identity",
    label: "Identity preserves values",
    functionName: "identity",
    arbitrary: fc.integer(),
    renderInvariant: () => "The result equals the input",
    getArgs: (input: number) => [input],
    run: () => ({ pass: false, expected: 1, actual: 0 })
  };
  const target = { identity: (value: number) => value };
  const options = { modulePath: "./identity.js", propertiesPath: "./identity.properties.js", seed: -42 };

  it.each([0, -1, 1.25, NaN, Infinity])("rejects %s runs before reporting a pass", (numRuns) => {
    expect(() => runPropertySuite(target, { title: "Identity", properties: [identity] }, {
      ...options, numRuns
    })).toThrow(/positive integer/i);
  });

  it("keeps discarded candidates out of the counterexample", () => {
    const property = {
      ...identity, examples: [0, 1],
      run: ({ input }: { input: number }) => {
        fc.pre(input !== 0);
        return { pass: true, expected: input, actual: input };
      }
    };
    const report = runPropertySuite(target, { title: "Identity", properties: [property] }, { ...options, numRuns: 1 });
    expect(report.cases[0]?.status).toBe("pass");
    expect(report.cases[0]?.searchTrace.map((step) => step.status)).toEqual(["skipped", "success"]);
    expect(report.cases[0]?.shrinkTrace).toEqual([]);
  });

  it("explains an exhausted precondition instead of inventing a failing input", () => {
    const property = { ...identity, run: () => { fc.pre(false); return identity.run(); } };
    expect(() => runPropertySuite(target, { title: "Identity", properties: [property] }, {
      ...options, numRuns: 1
    })).toThrow(/identity.*discard/i);
  });

  it("reports argument preparation errors without attributing them to the target", () => {
    const property = { ...identity, getArgs: () => { throw new Error("invalid tuple"); } };
    expect(() => runPropertySuite(target, { title: "Identity", properties: [property] }, options))
      .toThrow(/identity.*invalid tuple/i);
  });

  it("captures a failing minimal counterexample with rerun metadata", () => {
    const targetModule = {
      chunk(values: number[], size: number): number[][] {
        const chunks: number[][] = [];
        for (let index = 0; index + size <= values.length; index += size) {
          chunks.push(values.slice(index, index + size));
        }
        return chunks;
      }
    };

    const suite = defineProperties({
      title: "Chunk suite",
      properties: [
        {
          id: "chunk-preserves-values",
          label: "Chunk preserves all values",
          functionName: "chunk",
          arbitrary: fc.record({
            values: fc.array(fc.integer(), { minLength: 1, maxLength: 6 }),
            size: fc.integer({ min: 1, max: 4 })
          }),
          examples: [
            {
              values: [1, 2, 3],
              size: 2
            }
          ],
          renderInvariant: () => "flatten(chunk(values, size)) should equal values",
          getArgs: (input) => [input.values, input.size],
          run: ({ fn, input }) => {
            const flattened = (fn(input.values, input.size) as number[][]).flat();
            return {
              pass: JSON.stringify(flattened) === JSON.stringify(input.values),
              expected: input.values,
              actual: flattened,
              actualLabel: "Flattened chunks"
            };
          }
        }
      ]
    });

    const report = runPropertySuite(targetModule, suite, {
      modulePath: "/tmp/chunk.ts",
      propertiesPath: "/tmp/chunk.properties.ts",
      seed: 12,
      numRuns: 50
    });

    expect(report.cases).toHaveLength(1);
    expect(report.cases[0]?.status).toBe("fail");
    expect(report.cases[0]?.counterexamplePath).not.toBeNull();
    expect(report.cases[0]?.rerunCommand).toContain("--seed 12");
    expect(report.cases[0]?.requestedRuns).toBe(50);
    expect(report.cases[0]?.rerunCommand).toContain("--runs 50");
    expect(report.cases[0]?.rerunCommand).toContain("--export 'chunk'");
    const original = report.cases[0]!;
    const replay = runPropertySuite(targetModule, suite, {
      modulePath: "/tmp/chunk.ts", propertiesPath: "/tmp/chunk.properties.ts",
      caseId: original.id, seed: original.seed, path: original.counterexamplePath!, numRuns: original.requestedRuns!
    }).cases[0]!;
    expect(replay.status).toBe("fail");
    expect(replay.failingInput).toEqual(original.failingInput);
    expect(replay.actual).toEqual(original.actual);
    expect(original.shrinkTrace).toHaveLength(original.numShrinks + 1);
    expect(original.shrinkTrace[0]?.label).toBe("Initial failure");
    expect(original.shrinkTrace.at(-1)?.label).toBe("Minimal counterexample");
  });

  it("records passing cases cleanly", () => {
    const targetModule = {
      clamp(value: number, min: number, max: number): number {
        return Math.min(max, Math.max(min, value));
      }
    };

    const suite = defineProperties({
      title: "Clamp suite",
      properties: [
        {
          id: "clamp-range",
          label: "Clamp stays in range",
          functionName: "clamp",
          arbitrary: fc.record({
            value: fc.integer(),
            min: fc.integer({ min: -10, max: 0 }),
            max: fc.integer({ min: 1, max: 10 })
          }),
          renderInvariant: () => "Result must stay inside the provided range",
          getArgs: (input) => [input.value, input.min, input.max],
          run: ({ fn, input }) => {
            const actual = fn(input.value, input.min, input.max) as number;
            return {
              pass: actual >= input.min && actual <= input.max,
              expected: {
                min: input.min,
                max: input.max
              },
              actual
            };
          }
        }
      ]
    });

    const report = runPropertySuite(targetModule, suite, {
      modulePath: "/tmp/clamp.ts",
      propertiesPath: "/tmp/clamp.properties.ts",
      seed: 99,
      numRuns: 30
    });

    expect(report.cases[0]?.status).toBe("pass");
    expect(report.cases[0]?.rerunCommand).toContain("--runs 30");
    expect(report.cases[0]?.expected).toBeNull();
    expect(report.cases[0]?.reproductionSnippet).toBeNull();
  });
});
