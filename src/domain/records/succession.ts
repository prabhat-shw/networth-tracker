/**
 * The `succession` envelope type (ADR-0097): a member's "if something happens to me" note for
 * the rest of the household. One per author, under a random id like every record (ADR-0054).
 * Like a `member` profile it counts only when `memberId` is the member who last saved it, so
 * nobody edits another's packet (`typeRecords` turns any other into an error entry).
 * It is a map, not a key: never passwords, PINs or recovery words (see `secretHints`).
 */
import { z } from "zod";
import { isoDate, memberId, text } from "./common";
import type { TypeCodec } from "./evolution";

export const SUCCESSION_SCHEMA_VERSION = 1;
export const MAX_SECTION_CHARS = 3000;
export const MAX_CONTACTS = 12;

export const successionContact = z.strictObject({
  name: text(80),
  role: text(80).optional(),
  phone: text(32).optional(),
  note: text(200).optional(),
});

export const successionData = z
  .strictObject({
    memberId,
    whereThings: text(MAX_SECTION_CHARS).optional(),
    whatToDo: text(MAX_SECTION_CHARS).optional(),
    contacts: z.array(successionContact).max(MAX_CONTACTS),
    reviewedOn: isoDate,
    printedOn: isoDate.optional(),
  })
  .refine(
    (d) =>
      d.whereThings !== undefined ||
      d.whatToDo !== undefined ||
      d.contacts.length > 0,
    { message: "fill in at least one section or contact" },
  );

export type SuccessionContact = z.infer<typeof successionContact>;
export type SuccessionData = z.infer<typeof successionData>;

export const SUCCESSION_CODEC: TypeCodec<SuccessionData> = {
  current: SUCCESSION_SCHEMA_VERSION,
  schema: successionData,
  upgrades: {},
};
