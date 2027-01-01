import { afterEach } from "vitest";

// Lets the worker answer Vitest between tests. A file that only computes would
// otherwise keep it waiting until it gives up, which fails a run whose tests all passed.
const pause = globalThis.setTimeout;
afterEach(() => new Promise<void>((resolve) => pause(resolve, 0)));
