import { describe, expect, it, vi } from "vitest";
import { feeCents, feeRates, formatBps, payoutAmounts } from "@/lib/commission";

describe("feeRates", () => {
  it("defaults every rate to 0 when nothing is set", () => {
    expect(feeRates({})).toEqual({ requestBps: 0, auctionSellerBps: 0, auctionBuyerPremiumBps: 0 });
  });

  it("reads whole basis points", () => {
    expect(feeRates({ COMMISSION_REQUEST_BPS: "500", BUYER_PREMIUM_AUCTION_BPS: "1000" })).toMatchObject({
      requestBps: 500,
      auctionBuyerPremiumBps: 1000,
    });
  });

  it.each(["5.5", "-1", "abc", "5001"])("refuses %s and charges nothing", (raw) => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(feeRates({ COMMISSION_REQUEST_BPS: raw }).requestBps).toBe(0);
    expect(err).toHaveBeenCalledOnce();
    err.mockRestore();
  });
});

describe("feeCents", () => {
  it("is 0 when the rate or the base is 0", () => {
    expect(feeCents(100_000, 0)).toBe(0);
    expect(feeCents(0, 500)).toBe(0);
  });

  it("rounds once to the nearest cent", () => {
    expect(feeCents(100_000, 500)).toBe(5_000);
    expect(feeCents(333, 500)).toBe(17); // 16.65
  });

  it("never exceeds the base", () => {
    expect(feeCents(10, 5_000)).toBe(5);
  });
});

describe("payoutAmounts", () => {
  // docs/specs/commission.md §8, criterion 2
  it("charges commission on goods only, not freight", () => {
    expect(payoutAmounts(100_000, 8_000, 500)).toEqual({
      goodsCents: 100_000,
      freightCents: 8_000,
      grossCents: 108_000,
      commissionCents: 5_000,
      netCents: 103_000,
    });
  });

  it("pays out the gross when the rate is 0", () => {
    const a = payoutAmounts(12_345, 600, 0);
    expect(a.netCents).toBe(a.grossCents);
  });

  it("always balances: net + commission = gross", () => {
    for (const goods of [0, 1, 99, 12_345, 1_000_000]) {
      for (const bps of [0, 1, 250, 500, 1_250, 5_000]) {
        const a = payoutAmounts(goods, 500, bps);
        expect(a.netCents + a.commissionCents).toBe(a.grossCents);
      }
    }
  });
});

describe("formatBps", () => {
  it("formats whole and fractional percentages", () => {
    expect(formatBps(500)).toBe("5%");
    expect(formatBps(250)).toBe("2.5%");
    expect(formatBps(1_234)).toBe("12.34%");
  });
});
