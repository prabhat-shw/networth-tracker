/**
 * The `asset` envelope type (ADR-0051, ADR-0052): one strict schema per kind, joined into a
 * discriminated union on `kind`. Every kind has the common fields plus `name` and a manual
 * `value` in paise; the 0–3 kind-specific fields follow UX.md §4.2. Market-priced kinds also
 * carry `quantity` + `instrument`, which M4 values from public price universes.
 */
import { z } from "zod";
import { DEPRECIATION_METHODS } from "../estimates/depreciation";
import { isQuantity, sumUnits, toUnits } from "../units";
import {
  commonFields,
  instrument,
  isoDate,
  lots,
  paise,
  quantity,
  rateBps,
  recordId,
  text,
} from "./common";

export const ASSET_SCHEMA_VERSION = 1;

const asset = commonFields.extend({
  name: text(80),
  /** What it is worth today, entered by hand (M4 replaces it for priced kinds). */
  value: paise.min(0),
});

const kind = <K extends string, S extends z.ZodRawShape>(k: K, shape: S) =>
  asset.extend({ kind: z.literal(k), ...shape });

/** Priced holdings may carry tax lots (#26); M6's statement import fills them too. */
const priced = { quantity, instrument, lots: lots.optional() };
/** Lots, when given, account for every unit held. */
const lotsMatch = (a: { quantity: string; lots?: { quantity: string }[] }) =>
  !a.lots ||
  // A malformed quantity already failed its own check; don't throw converting it.
  ![a, ...a.lots].every((x) => isQuantity(x.quantity)) ||
  sumUnits(a.lots) === toUnits(a.quantity);
const lotsAddUp = {
  message: "lots must add up to the units held",
  path: ["lots"],
};
const interest = { interestBps: rateBps.optional() };
const term = {
  startDate: isoDate.optional(),
  maturityDate: isoDate.optional(),
};
const counterparty = { counterparty: text(80) };

/** The maturity date, when both are given, can't come before the start. */
const datesInOrder = (a: { startDate?: string; maturityDate?: string }) =>
  !a.startDate || !a.maturityDate || a.startDate <= a.maturityDate;
const ordered = { message: "matures before it starts", path: ["maturityDate"] };

export const assetKinds = [
  // Cash & bank
  kind("bankAccount", {
    accountType: z.enum(["savings", "current", "sweepIn"]),
    last4: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
  }),
  kind("cash", {}),
  kind("wallet", {}),

  // Deposits
  kind("fixedDeposit", {
    issuer: z.enum(["bank", "corporate", "postOffice"]),
    payout: z.enum(["cumulative", "monthly", "quarterly", "yearly"]),
    taxSaver: z.boolean(),
    autoRenew: z.boolean(),
    ...interest,
    ...term,
  }).refine(datesInOrder, ordered),
  kind("recurringDeposit", {
    instalment: paise.min(1),
    ...interest,
    ...term,
  }).refine(datesInOrder, ordered),

  // Retirement & small savings
  kind("ppf", { ...term }).refine(datesInOrder, ordered),
  kind("epf", { includesVpf: z.boolean() }),
  kind("nps", {
    tier: z.union([z.literal(1), z.literal(2)]),
    /** One scheme per record (ADR-0113 §6), priced from the `nps` universe (#309). */
    instrument: z
      .strictObject({ source: z.literal("nps"), code: text(32) })
      .optional(),
    quantity: quantity.optional(),
  }).refine((a) => !a.instrument || a.quantity !== undefined, {
    message: "units are needed to value a scheme",
    path: ["quantity"],
  }),
  kind("sukanyaSamriddhi", { beneficiary: text(80), ...term }).refine(
    datesInOrder,
    ordered,
  ),
  kind("smallSavings", {
    scheme: z.enum(["nsc", "kvp", "scss"]),
    ...interest,
    ...term,
  }).refine(datesInOrder, ordered),
  kind("employerBenefit", {
    benefit: z.enum(["gratuity", "superannuation"]),
  }),

  // Investments
  kind("mutualFund", {
    ...priced,
    folio: text(32).optional(),
    plan: z.enum(["direct", "regular"]),
    sip: paise.min(1).optional(),
  }).refine(lotsMatch, lotsAddUp),
  kind("stock", { ...priced }).refine(lotsMatch, lotsAddUp),
  kind("bond", {
    bondType: z.enum([
      "government",
      "corporate",
      "sgb",
      "tBill",
      "floatingRate",
    ]),
    ...interest,
    maturityDate: isoDate.optional(),
  }),
  kind("unlisted", { units: quantity.optional() }),
  kind("crypto", { ...priced }).refine(lotsMatch, lotsAddUp),

  // Foreign
  kind("usStock", { ...priced }).refine(lotsMatch, lotsAddUp),
  kind("rsu", {
    ...priced,
    plan: z.enum(["rsu", "espp"]),
    vestingStart: isoDate,
    schedule: z.enum(["monthly", "quarterly", "yearly"]),
    /** Not yet vested; outside net worth by default and shown separately (UX §4.2). */
    unvested: quantity,
    /**
     * The whole grant, vesting over `vestMonths` after an optional cliff (#298). When set,
     * vested units are derived each day and `quantity` / `unvested` are ignored.
     */
    granted: quantity.optional(),
    vestMonths: z.int().min(1).max(120).optional(),
    cliffMonths: z.int().min(0).max(60).optional(),
  })
    .refine(lotsMatch, lotsAddUp)
    .refine((a) => (a.granted === undefined) === (a.vestMonths === undefined), {
      message: "a grant needs its total units and vesting months",
      path: ["vestMonths"],
    })
    .refine(
      (a) =>
        a.cliffMonths === undefined ||
        a.vestMonths === undefined ||
        a.cliffMonths <= a.vestMonths,
      {
        message: "the cliff can't be after the last vest",
        path: ["cliffMonths"],
      },
    ),
  kind("foreignBank", {
    currency: z.string().regex(/^[A-Z]{3}$/),
    /** The balance in that currency's minor units (cents); `value` holds it in paise. */
    balanceMinor: z.int().min(0),
  }),

  // Property & valuables
  kind("realEstate", {
    address: text(200).optional(),
    linkedLiabilityIds: z.array(recordId).max(8),
  }),
  kind("vehicle", {
    registration: text(16).optional(),
    /** An opt-in curve (#300, ADR-0113 §9): without one the value stays manual. */
    depreciation: z
      .strictObject({
        method: z.enum(DEPRECIATION_METHODS),
        rateBps: rateBps.min(1),
      })
      .optional(),
  }),
  kind("preciousMetal", {
    metal: z.enum(["gold", "silver"]),
    form: z.enum(["jewellery", "coin", "bar", "digital"]),
    /** Weight in milligrams: integers again, like paise. */
    weightMg: z.int().min(1).optional(),
    karat: z.int().min(1).max(24).optional(),
  }),
  kind("valuable", {}),

  // Insurance
  kind("insurance", {
    policyType: z.enum(["endowment", "moneyBack", "ulip", "term"]),
    sumAssured: paise.min(0),
    maturityDate: isoDate.optional(),
  }).refine((a) => a.policyType !== "term" || a.value === 0, {
    message: "term cover is tracked at ₹0",
    path: ["value"],
  }),

  // Lending (money owed to the household)
  kind("moneyLent", {
    ...counterparty,
    expectedBy: isoDate.optional(),
    ...interest,
    /** How interest grows after `asOf` (#299): simple when blank, or yearly. */
    compounding: z.enum(["simple", "yearly"]).optional(),
  }),
  kind("securityDeposit", { ...counterparty }),
  kind("reimbursement", { ...counterparty }),
  kind("chitFund", {
    instalment: paise.min(1),
    monthsPaid: z.int().min(0),
    monthsTotal: z.int().min(1).max(600),
    /** The month the prize was (or will be) taken, and its amount (#299, #315). */
    prizeMonth: z.int().min(1).max(600).optional(),
    prizeAmount: paise.min(0).optional(),
  })
    .refine((a) => a.monthsPaid <= a.monthsTotal, {
      message: "more months paid than the chit runs",
      path: ["monthsPaid"],
    })
    .refine(
      (a) => a.prizeMonth === undefined || a.prizeMonth <= a.monthsTotal,
      {
        message: "the prize month is past the chit's last month",
        path: ["prizeMonth"],
      },
    ),
  kind("p2pLending", {}),
] as const;

export const assetData = z.discriminatedUnion("kind", assetKinds);
export type AssetData = z.infer<typeof assetData>;
export type AssetKind = AssetData["kind"];
