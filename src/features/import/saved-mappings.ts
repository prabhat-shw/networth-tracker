/**
 * Column mappings saved on this device (#263, ADR-0108), keyed by `headerKey`. A mapping
 * holds a layout id, column numbers and a date format: header names hash into the key and
 * nothing from a row is kept, so it may sit in plain localStorage. It never syncs.
 * Anything that doesn't parse is dropped, not trusted.
 */
import { z } from "zod";
import type {
  SavedMapping,
  SavedMappings,
} from "@/domain/import/column-mapping";
import { PRESETS, type PresetId } from "@/domain/import/mapping";
import { DATE_FORMATS } from "@/domain/import/statement-cells";

export const SAVED_MAPPINGS_KEY = "nwt:import-mappings";

const Saved = z.object({
  preset: z.string().refine((p): p is PresetId => Object.hasOwn(PRESETS, p)),
  columns: z.record(z.string(), z.number().int().min(0).max(199)),
  dateFormat: z.enum(DATE_FORMATS).optional(),
});

export function loadMappings(): SavedMappings {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(SAVED_MAPPINGS_KEY) ?? "{}");
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, SavedMapping> = {};
  for (const [key, value] of Object.entries(raw)) {
    const parsed = Saved.safeParse(value);
    if (/^[0-9a-f]{16}$/.test(key) && parsed.success)
      out[key] = parsed.data as SavedMapping;
  }
  return out;
}

function store(all: SavedMappings): void {
  try {
    if (Object.keys(all).length === 0)
      localStorage.removeItem(SAVED_MAPPINGS_KEY);
    else localStorage.setItem(SAVED_MAPPINGS_KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the mapping is asked again next time.
  }
}

export function saveMapping(key: string, mapping: SavedMapping): void {
  store({ ...loadMappings(), [key]: mapping });
}

/** Forgets one layout, or every saved layout when `key` is omitted. */
export function forgetMappings(key?: string): void {
  if (key === undefined) {
    store({});
    return;
  }
  const { [key]: _gone, ...rest } = loadMappings();
  store(rest);
}
