/**
 * Stops Zod from compiling validators with `new Function` (ADR-0122). The CSP blocks that
 * anyway, and Zod would fall back, but its probe is reported as a violation each time. Must
 * run before any schema module, in the page and in each worker.
 */
import { z } from "zod";

z.config({ jitless: true });
