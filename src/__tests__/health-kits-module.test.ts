import { describe, expect, it } from "vitest";
import {
  buildCustomKitQuote,
  computeAutoKitPrice,
  clampKitDiscountPercent,
} from "../lib/healthKitQuote";
import {
  getHealthKitAvailability,
  resolveHealthKitPricing,
} from "../convex/healthKitsCore";
import type { Doc } from "../convex/_generated/dataModel";

type ProductDoc = Doc<"products">;

function product(): ProductDoc {
  return {
    _id: "p1",
    name: "component",
    price: 400,
    discountPrice: 400,
    isActive: true,
    stockQuantity: 2,
    healthKit: null,
    slug: null,
    imageUrl: null,
    packSize: null,
    expiryDate: null,
    manufacturer: null,
  } as any;
}

/**
 * Stand-in for the only two reads these helpers make: `db.get(id)` per
 * component, and `db.query("discountHighlights").first()` for the engine
 * config (`readEngine` in convex/discountEngine.ts).
 *
 * `configRow: null` models a deployment that never saved a config row; passing
 * a row exercises the real discount path.
 */
function makeDb(configRow: Record<string, any> | null = null) {
  return {
    get: () => Promise.resolve(product()),
    query: (table: string) => ({
      first: async () => (table === "discountHighlights" ? configRow : null),
    }),
  };
}

/** No discount rule configured: catalogue prices are used as-is. */
const db = makeDb();

describe("Health Kits pricing / availability", () => {
  it("applies the kit discount to catalogue prices when no rule is configured", async () => {
    const pricing = await resolveHealthKitPricing(db, {
      _id: "kit-1",
      name: "Kit 1",
      price: 1000,
      discountPrice: undefined,
      isActive: true,
      categoryId: "cat",
      healthKit: {
        components: [{ productId: "p1", quantity: 2 }],
        pricing: { mode: "auto", kitDiscountPercent: 10 },
      },
    } as any);
    expect(pricing.mode).toBe("auto");
    expect(pricing.sellingPrice).toBe(720);
    expect(pricing.savings).toBe(80);
    expect(pricing.discountPercent).toBe(10);
  });

  it("prices components through an active promotion rule", async () => {
    const pricing = await resolveHealthKitPricing(
      makeDb({ isActive: true, discountPercent: 10, manualProductIds: ["p1"] }),
      {
        _id: "kit-3",
        name: "Kit 3",
        price: 1000,
        discountPrice: undefined,
        isActive: true,
        categoryId: "cat",
        healthKit: {
          components: [{ productId: "p1", quantity: 2 }],
          pricing: { mode: "auto", kitDiscountPercent: 10 },
        },
      } as any,
    );
    // The rule takes the 400 component to 360, so the kit is worth 720 and its
    // own 10% kit discount lands on 648.
    expect(pricing.catalogueMrp).toBe(800);
    expect(pricing.effectiveCatalogueValue).toBe(720);
    expect(pricing.sellingPrice).toBe(648);
  });

  it("keeps a manual kit price below the live catalogue value", async () => {
    const pricing = await resolveHealthKitPricing(db, {
      _id: "kit-2",
      name: "Kit 2",
      price: 600,
      discountPrice: 0,
      isActive: true,
      categoryId: "cat",
      healthKit: {
        components: [{ productId: "p1", quantity: 2 }],
        pricing: { mode: "manual", kitDiscountPercent: 10 },
      },
    } as any);
    expect(pricing.mode).toBe("manual");
    // The stored 600 wins over the 400 x 2 = 800 of components. (The opposite
    // rule — a manual price is never charged above catalogue value — is pinned
    // in health-kit-quote.test.ts.)
    expect(pricing.sellingPrice).toBe(600);
    expect(pricing.savings).toBe(200);
    expect(pricing.discountPercent).toBe(25);
  });

  it("clamps kit discount percent and auto price to effective catalogue value", () => {
    const clamped = clampKitDiscountPercent(200);
    expect(clamped).toBeLessThanOrEqual(100);

    const auto = computeAutoKitPrice(1200, 10);
    expect(auto).toBeLessThanOrEqual(1200);
  });

  it("computes per-unit allocation and availability", async () => {
    const components = [
      {
        productId: "p1",
        configuredQuantity: 1,
        effectiveUnitPrice: 400,
        mrp: 500,
      } as any,
      {
        productId: "p2",
        configuredQuantity: 1,
        effectiveUnitPrice: 250,
        mrp: 300,
      } as any,
    ];
    const quote = buildCustomKitQuote({
      basePrice: 2000,
      components,
    });
    expect(quote.selectedMrp).toBe(500 + 300);
    expect(quote.selectedEffectiveValue).toBe(400 + 250);
    expect(quote.customizedPrice).toBe(2000);

    const availability = await getHealthKitAvailability(db, {
      name: "kit",
      price: 0,
      isActive: true,
      categoryId: "cat",
      healthKit: { components: [] },
    } as any);
    // A kit with zero components has no sellable quantity, so it is not
    // available (`available: isActive && maxQuantity > 0`). The admin form
    // refuses to save one, so this is the defensive branch; note it produces no
    // `unavailableReason`, which is worth a product decision.
    expect(availability).toEqual({
      available: false,
      maxQuantity: 0,
      components: [],
      unavailableReason: null,
    });
  });
});
