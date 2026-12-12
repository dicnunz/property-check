import type { RuntimeWorkerRequest } from "./runtime-client.js";

export class RequestError extends Error {}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new RequestError("Expected a JSON request object.");
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 4096) throw new RequestError(`${label} must be a nonempty string of at most 4096 characters.`);
  return value;
}

function integer(value: unknown, label: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new RequestError(`${label} must be a whole number from ${min} to ${max}.`);
  return value;
}

// Reports use "--seed -42". Node's parseArgs expects "--seed=-42" for a
// negative value, so accept both spellings, including previously saved runs.
export function normalizeSeedArgs(args: readonly string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const next = args[i + 1];
    if (arg === "--seed" && next && /^-\d+$/.test(next)) {
      result.push(`--seed=${next}`);
      i++;
    } else {
      result.push(arg);
    }
  }
  return result;
}

export function parseCliSampling(values: { seed?: string | undefined; runs?: string | undefined }) {
  function decimal(value: string | undefined, flag: string) {
    if (value === undefined) return undefined;
    if (!/^-?\d+$/.test(value)) throw new RequestError(`${flag} requires a whole number.`);
    return Number(value);
  }
  const seed = integer(decimal(values.seed, "--seed"), "--seed", -2147483648, 2147483647);
  const numRuns = decimal(values.runs, "--runs");
  if (numRuns !== undefined && (!Number.isSafeInteger(numRuns) || numRuns < 1)) {
    throw new RequestError("--runs requires a positive integer.");
  }
  return { seed, numRuns };
}

export function parseLocalRunRequest(value: unknown): RuntimeWorkerRequest {
  const body = object(value);
  const seed = integer(body.seed, "Seed", -2147483648, 2147483647);
  const numRuns = integer(body.runs, "Runs", 1, 10000);
  const request: RuntimeWorkerRequest = {
    modulePath: requiredString(body.modulePath, "Target module"),
    propertiesPath: requiredString(body.propertyPath, "Property definition"),
    ...(body.exportName !== undefined ? { exportName: requiredString(body.exportName, "Export override") } : {}),
    ...(body.caseId !== undefined ? { caseId: requiredString(body.caseId, "Property ID") } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(numRuns !== undefined ? { numRuns } : {})
  };
  if (body.path !== undefined) {
    if (typeof body.path !== "string" || body.path.length > 4096 || !/^\d+(?::\d+)*$/.test(body.path)) throw new RequestError("Shrink path must contain colon-separated nonnegative integers.");
    if (!request.caseId || request.seed === undefined) throw new RequestError("Replaying a shrink path requires the saved property ID and seed.");
    return { ...request, path: body.path };
  }
  return request;
}

export function parseExampleRunRequest(value: unknown) {
  const body = object(value);
  return {
    exampleId: requiredString(body.exampleId, "Example ID"),
    seed: integer(body.seed, "Seed", -2147483648, 2147483647),
    runs: integer(body.runs, "Runs", 1, 10000)
  };
}
