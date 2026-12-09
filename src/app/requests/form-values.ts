import type { Condition, INCOTERMS } from "@/lib/requests";
import { dateInputValue } from "./format";

/**
 * The request form's values and defaults. Kept out of RequestForm.tsx, which
 * is a client component: a server page cannot call a function exported from
 * a "use client" file, so the new-request page builds its defaults from here.
 */

/** productId: the listing a line asks about (product page, cart); kept through edits. */
export type FormItem = { description: string; brand: string; partNumber: string; quantity: string; conditions: Condition[]; productId?: string | null };

export type RequestFormValues = {
  title: string;
  description: string;
  neededBy: string; // yyyy-mm-dd or ""
  shipCity: string;
  shipRegion: string;
  shipCountry: string;
  targetPrice: string;
  targetPricePublic: boolean;
  acceptSubstitute: boolean;
  incoterm: (typeof INCOTERMS)[number];
  photos: string[];
  closesOn: string; // yyyy-mm-dd
  items: FormItem[];
};

export const emptyItem = (): FormItem => ({ description: "", brand: "", partNumber: "", quantity: "1", conditions: ["NEW"] });

export function blankRequest(defaults: { shipCity?: string; shipRegion?: string } = {}): RequestFormValues {
  return {
    title: "",
    description: "",
    neededBy: "",
    shipCity: defaults.shipCity ?? "",
    shipRegion: defaults.shipRegion ?? "",
    shipCountry: "CA",
    targetPrice: "",
    targetPricePublic: false,
    acceptSubstitute: true,
    incoterm: "ANY",
    photos: [],
    closesOn: dateInputValue(new Date(Date.now() + 7 * 86_400_000)),
    items: [emptyItem()],
  };
}
