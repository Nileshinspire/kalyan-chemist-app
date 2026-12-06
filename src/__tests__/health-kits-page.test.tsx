import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const fnName = (reference: any) => reference?.[Symbol.for("functionName")];

const { queries, mutations } = vi.hoisted(() => ({
  queries: { data: new Map<string, any>(), lastArgs: new Map<string, any>() },
  mutations: new Map<string, any>(),
}));

vi.mock("convex/react", () => ({
  useQuery: (query: unknown, args: any) => {
    if (args === "skip") return undefined;
    const key = fnName(query);
    queries.lastArgs.set(key, args);
    if (key === "healthKits:list") return listKits(args ?? {});
    return queries.data.has(key) ? queries.data.get(key) : undefined;
  },
  useMutation: (query: unknown) => {
    const key = fnName(query);
    if (!mutations.has(key)) {
      mutations.set(key, vi.fn().mockResolvedValue({ success: true, wishlisted: true }));
    }
    return mutations.get(key);
  },
  useAction: () => vi.fn(),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { _id: "user-1", name: "Test Customer" },
    isAuthenticated: true,
    isAdmin: false,
    logout: vi.fn(),
  }),
}));

vi.mock("@/components/layout/Navbar", () => ({ default: () => <div data-testid="navbar" /> }));
vi.mock("@/components/layout/Footer", () => ({ default: () => <div data-testid="footer" /> }));
vi.mock("@/components/NotificationBell", () => ({ default: () => null }));

import HealthKits from "@/pages/HealthKits";

const KITS = [
  {
    _id: "kit-tracking",
    name: "Tracking kit",
    slug: "tracking-kit",
    categorySlug: "first-aid-kit",
    categoryName: "First Aid Kit",
    imageUrl: "https://example.test/tracking.jpg",
    sellingPrice: 580,
    mrp: 921,
    savings: 341,
    discountPercent: 37,
    componentCount: 9,
    componentNames: ["Bandage", "Antiseptic"],
    available: true,
    maxQuantity: 5,
    rating: 4.6,
    reviewCount: 2100,
    createdAt: 3,
  },
  {
    _id: "kit-personal",
    name: "Personal kit",
    slug: "personal-kit",
    categorySlug: "personal-care-kit",
    categoryName: "Personal Care Kit",
    imageUrl: null,
    sellingPrice: 630,
    mrp: 670,
    savings: 40,
    discountPercent: 6,
    componentCount: 6,
    componentNames: ["Soap"],
    available: true,
    maxQuantity: 3,
    rating: 0,
    reviewCount: 0,
    createdAt: 2,
  },
  {
    _id: "kit-home",
    name: "Home first aid kit",
    slug: "home-first-aid-kit",
    categorySlug: "first-aid-kit",
    categoryName: "First Aid Kit",
    imageUrl: null,
    sellingPrice: 1192.3,
    mrp: 1270,
    savings: 77.7,
    discountPercent: 6,
    componentCount: 5,
    componentNames: ["Scissors"],
    available: true,
    maxQuantity: 2,
    rating: 0,
    reviewCount: 0,
    createdAt: 1,
  },
];

const CATEGORIES = [
  { _id: "c1", name: "First Aid Kit", slug: "first-aid-kit", description: null, imageUrl: null, kitCount: 2 },
  { _id: "c2", name: "Travel Health Kit", slug: "travel-health-kit", description: null, imageUrl: null, kitCount: 0 },
  { _id: "c3", name: "Personal Care Kit", slug: "personal-care-kit", description: null, imageUrl: null, kitCount: 1 },
];

/** Mirrors api.healthKits.list for the filters this page sends. */
function listKits(args: any) {
  let rows = [...KITS];
  if (args.categorySlug) rows = rows.filter((kit) => kit.categorySlug === args.categorySlug);
  if (args.maxPrice !== undefined) rows = rows.filter((kit) => kit.sellingPrice <= args.maxPrice);
  if (args.search) {
    const term = String(args.search).toLowerCase();
    rows = rows.filter((kit) => `${kit.name} ${kit.categoryName}`.toLowerCase().includes(term));
  }
  switch (args.sort) {
    case "price_low":
      return rows.sort((a, b) => a.sellingPrice - b.sellingPrice);
    case "price_high":
      return rows.sort((a, b) => b.sellingPrice - a.sellingPrice);
    case "top_rated":
      return rows.sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount);
    default:
      return rows;
  }
}

function cartLine(quantity: number) {
  return [
    {
      _id: "cart-1",
      productId: "kit-tracking",
      quantity,
      product: {
        ...KITS[0],
        healthKit: { components: [{ productId: "p1", quantity: 1 }] },
        price: 921,
        discountPrice: 580,
        stockQuantity: 5,
      },
    },
  ];
}

function seed({ cart = [] as any[] } = {}) {
  queries.data.set("healthKits:categories", CATEGORIES);
  queries.data.set("cart:list", cart);
  queries.data.set("cart:getCount", cart.reduce((sum, row) => sum + row.quantity, 0));
  queries.data.set("deliveryConfig:getPublic", {
    freeDeliveryThreshold: 500,
    estimatedDeliveryTime: "30 minutes",
    pincodes: [{ pincode: "421306", area: "kalyan (E)", isActive: true, codAvailable: true }],
  });
  queries.data.set("addresses:getDefault", null);
  queries.data.set("coupons:homepageBanner", {
    offer: { code: "SAVE200", discountType: "fixed", fixedDiscount: 200, discountPercent: 0 },
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/health-kits"]}>
      <Routes>
        <Route path="/health-kits" element={<HealthKits />} />
        <Route path="/cart" element={<div>cart page</div>} />
        <Route path="/health-kits/:slug" element={<div>kit detail page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  cleanup();
  queries.data.clear();
  queries.lastArgs.clear();
  mutations.clear();
});

describe("Health Kits page (reference design)", () => {
  it("renders the header, banner, coupon strip, concerns and real kit cards", () => {
    seed();
    renderPage();

    expect(screen.getByText("Deliver to")).toBeTruthy();
    // Store area comes from the live delivery config, not a hardcoded address.
    expect(screen.getByText("Kalyan (E), 421306")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Health & Care Kits" })).toBeTruthy();
    expect(screen.getByText(/Free delivery above ₹500/)).toBeTruthy();
    expect(screen.getByText("SAVE200")).toBeTruthy();

    expect(screen.getByText("Shop by Concern")).toBeTruthy();
    expect(screen.getByText("First Aid")).toBeTruthy();
    expect(screen.getByText("Travel Health")).toBeTruthy();

    expect(screen.getByText("Popular Kits")).toBeTruthy();
    expect(screen.getByText("3 results")).toBeTruthy();

    expect(screen.getByText("Tracking kit")).toBeTruthy();
    expect(screen.getByText("9 items included")).toBeTruthy();
    expect(screen.getByText("37% OFF")).toBeTruthy();
    expect(screen.getByText("₹580")).toBeTruthy();
    expect(screen.getByText("₹921")).toBeTruthy();
    expect(screen.getByText("Save ₹341")).toBeTruthy();
    // Real review data drives the rating badge.
    expect(screen.getByText("4.6")).toBeTruthy();
    expect(screen.getByText("(2.1k)")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "ADD" })).toHaveLength(3);
  });

  it("adds the tapped kit to the existing cart", () => {
    seed();
    renderPage();

    fireEvent.click(screen.getAllByRole("button", { name: "ADD" })[0]);

    expect(mutations.get("cart:addItem")).toHaveBeenCalledWith({
      productId: "kit-tracking",
      quantity: 1,
    });
  });

  it("shows the quantity stepper for kits already in the cart and updates through the shared cart mutation", () => {
    seed({ cart: cartLine(1) });
    renderPage();

    // The ADD button is replaced by the stepper, and the sticky bar shows the
    // live kit total.
    expect(screen.getAllByRole("button", { name: "ADD" })).toHaveLength(2);
    expect(screen.getByText("1 kit · ₹580")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Increase Tracking kit quantity"));
    expect(mutations.get("cart:updateQuantity")).toHaveBeenCalledWith({
      cartItemId: "cart-1",
      quantity: 2,
    });

    fireEvent.click(screen.getByLabelText("Reduce Tracking kit quantity"));
    // Quantity 1 → 0 removes the line (the shared mutation deletes at 0).
    expect(mutations.get("cart:updateQuantity")).toHaveBeenCalledWith({
      cartItemId: "cart-1",
      quantity: 0,
    });
  });

  it("opens the cart from the sticky bar", () => {
    seed({ cart: cartLine(2) });
    renderPage();

    expect(screen.getByText("2 kits · ₹1,160")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "View Cart" }));
    expect(screen.getByText("cart page")).toBeTruthy();
  });

  it("toggles the existing wishlist for a kit", () => {
    seed();
    renderPage();

    fireEvent.click(screen.getByLabelText("Save Personal kit to wishlist"));
    expect(mutations.get("wishlist:toggle")).toHaveBeenCalledWith({ productId: "kit-personal" });
  });

  it("filters kits by concern, search, price and sort through the backend query", () => {
    seed();
    renderPage();

    fireEvent.click(screen.getByText("First Aid"));
    expect(queries.lastArgs.get("healthKits:list")).toMatchObject({ categorySlug: "first-aid-kit" });

    fireEvent.click(screen.getByText("Travel Health"));
    expect(queries.lastArgs.get("healthKits:list")).toMatchObject({ categorySlug: "travel-health-kit" });

    fireEvent.change(screen.getByLabelText("Search health kits"), {
      target: { value: "personal" },
    });
    expect(queries.lastArgs.get("healthKits:list")).toMatchObject({ search: "personal" });

    fireEvent.click(screen.getByRole("button", { name: "Under ₹999" }));
    expect(queries.lastArgs.get("healthKits:list")).toMatchObject({ maxPrice: 999 });

    fireEvent.click(screen.getByRole("button", { name: "Top rated" }));
    expect(queries.lastArgs.get("healthKits:list")).toMatchObject({ sort: "top_rated" });
  });

  it("opens a kit's real detail route from its card", () => {
    seed();
    renderPage();

    fireEvent.click(screen.getByLabelText("View Tracking kit"));
    expect(screen.getByText("kit detail page")).toBeTruthy();
  });
});
