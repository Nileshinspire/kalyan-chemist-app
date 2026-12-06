import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useMutation, useQuery } from "convex/react";
import { motion } from "framer-motion";
import {
  ArrowUpDown,
  Baby,
  BriefcaseMedical,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Filter,
  Gift,
  Heart,
  HeartPulse,
  MapPin,
  Minus,
  Package,
  Plane,
  Plus,
  Search,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import NotificationBell from "@/components/NotificationBell";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/convex/_generated/api";
import { useAuth } from "@/context/AuthContext";
import { stagePendingCartLine } from "@/lib/pending-cart";
import { formatCurrency } from "@/lib/auth-utils";

/** Brand green used across the Health Kits screen (header, banner, prices). */
const BRAND = "#0E7C56";
const BRAND_SOFT = "#EAF6EF";
const PAGE_BG = "#FFFFFF";

type KitSort =
  | "featured"
  | "price_low"
  | "price_high"
  | "newest"
  | "discount"
  | "top_rated";

const SORT_OPTIONS: { value: KitSort; label: string }[] = [
  { value: "featured", label: "Recommended" },
  { value: "top_rated", label: "Top rated" },
  { value: "price_low", label: "Price: low to high" },
  { value: "price_high", label: "Price: high to low" },
  { value: "discount", label: "Biggest savings" },
  { value: "newest", label: "Newest" },
];

function isAuthError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /not authenticated|unauthenticated|sign.?in|unauthorized/i.test(message);
}

/** 1240 → "1.2k" — same compact style the reference uses beside the rating. */
function formatCompactCount(value: number) {
  if (value < 1000) return String(value);
  const compact = value / 1000;
  return `${compact >= 10 ? Math.round(compact) : Math.round(compact * 10) / 10}k`;
}

function titleCase(value: string) {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function KitImage({
  src,
  alt,
  className = "",
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className={`h-full w-full object-contain ${className}`}
      />
    );
  }
  return (
    <div className={`flex h-full w-full items-center justify-center ${className}`}>
      <Package className="size-9" style={{ color: `${BRAND}55` }} strokeWidth={1.4} aria-hidden="true" />
    </div>
  );
}

function concernIcon(slug: string, name: string) {
  const key = `${slug} ${name}`.toLowerCase();
  if (key.includes("first") || key.includes("aid")) return BriefcaseMedical;
  if (key.includes("baby")) return Baby;
  if (key.includes("senior")) return UserRound;
  if (key.includes("travel")) return Plane;
  if (key.includes("personal")) return Sparkles;
  if (key.includes("immun")) return ShieldCheck;
  return HeartPulse;
}

/** Compact "Sort" style pill used by the filter row. */
function Chip({
  active,
  icon: Icon,
  label,
  onClick,
  trailing,
}: {
  active?: boolean;
  icon?: typeof Filter;
  label: string;
  onClick: () => void;
  trailing?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition-colors ${
        active
          ? "border-[#0E7C56]/45 bg-[#EAF6EF] text-[#0E7C56]"
          : "border-border/70 bg-card text-foreground/80 hover:border-[#0E7C56]/30"
      }`}
    >
      {Icon && <Icon className="size-3.5" strokeWidth={2} />}
      {label}
      {trailing}
    </button>
  );
}

/**
 * One kit card: real image, live discount, real review rating (only when the kit
 * actually has reviews), real price/savings, wishlist heart and the shared cart
 * ADD / quantity stepper.
 */
function KitCard({
  kit,
  index,
  cartLine,
  onOpen,
  onAdd,
  onQuantity,
}: {
  kit: any;
  index: number;
  cartLine: { item: any; unitPrice: number } | undefined;
  onOpen: (kit: any) => void;
  onAdd: (kit: any) => void;
  onQuantity: (kit: any, line: { item: any; unitPrice: number } | undefined, delta: number) => void;
}) {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const toggleWishlist = useMutation(api.wishlist.toggle);
  const wishlisted = useQuery(
    api.wishlist.isWishlisted,
    isAuthenticated ? { productId: kit._id } : "skip",
  );
  const [busy, setBusy] = useState(false);

  const handleHeart = async () => {
    if (!isAuthenticated) {
      toast.error("Please sign in to save kits to your wishlist");
      navigate(`/auth?returnTo=${encodeURIComponent("/health-kits")}`);
      return;
    }
    setBusy(true);
    try {
      const result = await toggleWishlist({ productId: kit._id });
      toast.success(result.wishlisted ? `${kit.name} saved to wishlist` : `${kit.name} removed from wishlist`);
    } catch (error: any) {
      toast.error(error?.message || "Could not update your wishlist");
    } finally {
      setBusy(false);
    }
  };

  const quantity = cartLine?.item.quantity ?? 0;

  return (
    <motion.article
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index, 8) * 0.03 }}
      className="group flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-[#E6ECE8] bg-card"
    >
      <div className="relative">
        <button
          type="button"
          onClick={() => onOpen(kit)}
          aria-label={`View ${kit.name}`}
          className="block aspect-square w-full overflow-hidden bg-[#F6F8F5] p-3"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-6 h-1/2 rounded-[45%] bg-white/70 blur-xl"
          />
          <KitImage
            src={kit.imageUrl}
            alt={kit.name}
            className="relative transition-transform duration-500 group-hover:scale-[1.04]"
          />
        </button>

        {kit.discountPercent > 0 && (
          <span className="absolute left-2 top-2 rounded-md bg-[#F5A524] px-1.5 py-[3px] text-[9.5px] font-extrabold leading-none tracking-wide text-white shadow-sm">
            {kit.discountPercent}% OFF
          </span>
        )}

        <button
          type="button"
          onClick={handleHeart}
          disabled={busy}
          aria-label={wishlisted ? `Remove ${kit.name} from wishlist` : `Save ${kit.name} to wishlist`}
          aria-pressed={!!wishlisted}
          className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-white/85 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:text-rose-500 disabled:opacity-60"
        >
          <Heart className={`size-3.5 ${wishlisted ? "fill-rose-500 text-rose-500" : ""}`} />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-2.5">
        <button
          type="button"
          onClick={() => onOpen(kit)}
          className="line-clamp-2 min-h-[2.1rem] text-left text-[12.5px] font-semibold leading-snug tracking-tight hover:text-[#0E7C56]"
        >
          {kit.name}
        </button>

        <p className="mt-0.5 text-[10.5px] leading-tight text-muted-foreground">
          {kit.componentCount} {kit.componentCount === 1 ? "item" : "items"} included
        </p>

        {kit.reviewCount > 0 && (
          <div className="mt-1.5 flex items-center gap-1">
            <span
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-[2px] text-[9.5px] font-bold leading-none text-white"
              style={{ backgroundColor: BRAND }}
            >
              <Star className="size-2.5 fill-white" />
              {kit.rating.toFixed(1)}
            </span>
            <span className="text-[10px] text-muted-foreground">
              ({formatCompactCount(kit.reviewCount)})
            </span>
          </div>
        )}

        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className="text-[15px] font-bold leading-none tracking-tight">
            {formatCurrency(kit.sellingPrice)}
          </span>
          {kit.savings > 0 && (
            <span className="text-[10.5px] text-muted-foreground line-through">
              {formatCurrency(kit.mrp)}
            </span>
          )}
          {kit.savings > 0 && (
            <span className="text-[10px] font-semibold" style={{ color: BRAND }}>
              Save {formatCurrency(kit.savings)}
            </span>
          )}
        </div>

        <div className="mt-auto pt-2">
          {!kit.available ? (
            <span className="flex h-9 items-center justify-center rounded-lg border border-border bg-muted/50 text-[11px] font-semibold text-muted-foreground">
              Out of stock
            </span>
          ) : cartLine ? (
            <div
              className="flex h-9 items-center justify-between rounded-lg px-1 text-white"
              style={{ backgroundColor: BRAND }}
            >
              <button
                type="button"
                aria-label={`Reduce ${kit.name} quantity`}
                onClick={() => onQuantity(kit, cartLine, -1)}
                className="flex size-7 items-center justify-center rounded-md hover:bg-white/15"
              >
                <Minus className="size-3.5" strokeWidth={2.6} />
              </button>
              <span className="text-[12.5px] font-bold tabular-nums" aria-label={`Quantity ${quantity}`}>
                {quantity}
              </span>
              <button
                type="button"
                aria-label={`Increase ${kit.name} quantity`}
                onClick={() => onQuantity(kit, cartLine, 1)}
                className="flex size-7 items-center justify-center rounded-md hover:bg-white/15"
              >
                <Plus className="size-3.5" strokeWidth={2.6} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAdd(kit)}
              className="h-9 w-full rounded-lg border bg-card text-[12px] font-bold tracking-wide transition-colors hover:bg-[#EAF6EF]"
              style={{ borderColor: BRAND, color: BRAND }}
            >
              ADD
            </button>
          )}
        </div>
      </div>
    </motion.article>
  );
}

export default function HealthKits() {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedCategory = searchParams.get("category") ?? "";

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<KitSort>("featured");
  const [maxPrice, setMaxPrice] = useState<number | undefined>(undefined);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [freeDeliveryOnly, setFreeDeliveryOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [chosenLocation, setChosenLocation] = useState("");
  const [bannerIndex, setBannerIndex] = useState(0);

  const categories = useQuery(api.healthKits.categories);
  const kits = useQuery(api.healthKits.list, {
    search: search.trim() || undefined,
    categorySlug: selectedCategory || undefined,
    sort,
    inStockOnly,
    maxPrice,
  });
  const cartItems = useQuery(api.cart.list);
  const cartCount = useQuery(api.cart.getCount);
  const deliveryConfig = useQuery(api.deliveryConfig.getPublic);
  const defaultAddress = useQuery(api.addresses.getDefault);
  const couponBanner = useQuery(api.coupons.homepageBanner);

  const addToCart = useMutation(api.cart.addItem);
  const updateQuantity = useMutation(api.cart.updateQuantity);

  const freeDeliveryThreshold = deliveryConfig?.freeDeliveryThreshold ?? 0;

  const scrollToKits = () => {
    document.getElementById("popular-kits")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const setCategory = (slug: string) => {
    const next = new URLSearchParams(searchParams);
    if (slug) next.set("category", slug);
    else next.delete("category");
    setSearchParams(next, { replace: true });
  };

  const selectCategory = (slug: string) => {
    setCategory(slug);
    window.setTimeout(scrollToKits, 0);
  };

  const resetFilters = () => {
    setSearch("");
    setSort("featured");
    setMaxPrice(undefined);
    setInStockOnly(false);
    setFreeDeliveryOnly(false);
    setCategory("");
  };

  const activeFilterCount =
    (selectedCategory ? 1 : 0) +
    (maxPrice !== undefined ? 1 : 0) +
    (inStockOnly ? 1 : 0) +
    (freeDeliveryOnly ? 1 : 0) +
    (sort !== "featured" ? 1 : 0);

  /** Existing cart line for each kit (this page only manages non-customised kits). */
  const kitCart = useMemo(() => {
    const lines = new Map<string, { item: any; unitPrice: number }>();
    let quantity = 0;
    let total = 0;
    (cartItems ?? []).forEach((row: any) => {
      const product = row.product;
      if (!product?.healthKit) return;
      if (row.configurationKey) return;
      const unitPrice =
        product.discountPrice && product.discountPrice < product.price
          ? product.discountPrice
          : product.price;
      lines.set(String(row.productId), { item: row, unitPrice });
      quantity += row.quantity;
      total += unitPrice * row.quantity;
    });
    return { lines, quantity, total };
  }, [cartItems]);

  const visibleKits = useMemo(() => {
    if (!kits) return undefined;
    if (!freeDeliveryOnly || freeDeliveryThreshold <= 0) return kits;
    return kits.filter((kit) => kit.sellingPrice >= freeDeliveryThreshold);
  }, [kits, freeDeliveryOnly, freeDeliveryThreshold]);

  const handleAdd = async (kit: any) => {
    if (!kit.available) {
      toast.error(kit.unavailableReason || "This kit is currently unavailable");
      return;
    }
    const signInUrl = `/auth?returnTo=${encodeURIComponent(`/health-kits/${kit.slug}`)}`;
    if (!user) {
      stagePendingCartLine(kit._id as any);
      toast.success(`${kit.name} saved — sign in to add it to your cart`);
      navigate(signInUrl);
      return;
    }
    try {
      await addToCart({ productId: kit._id as any, quantity: 1 });
      toast.success(`${kit.name} added to cart`);
    } catch (error: any) {
      if (isAuthError(error)) {
        toast.error("Please sign in to add items to cart");
        navigate(signInUrl);
      } else {
        toast.error(error?.message || "Could not add this kit to your cart");
      }
    }
  };

  const handleQuantity = async (
    kit: any,
    line: { item: any; unitPrice: number } | undefined,
    delta: number,
  ) => {
    if (!line) {
      await handleAdd(kit);
      return;
    }
    const next = line.item.quantity + delta;
    if (next > Math.max(1, kit.maxQuantity)) {
      toast.error(
        `Only ${kit.maxQuantity} ${kit.maxQuantity === 1 ? "kit is" : "kits are"} available right now.`,
      );
      return;
    }
    try {
      // The shared cart mutation deletes the line when the quantity reaches 0.
      await updateQuantity({ cartItemId: line.item._id, quantity: Math.max(0, next) });
    } catch (error: any) {
      toast.error(error?.message || "Could not update the quantity");
    }
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const query = search.trim();
    if (!query) {
      scrollToKits();
      return;
    }
    // Search this page's kits first; if nothing matches, hand the query to the
    // app's existing product search so the search bar never dead-ends.
    if (visibleKits !== undefined && visibleKits.length > 0) {
      scrollToKits();
      return;
    }
    navigate(`/products?search=${encodeURIComponent(query)}`);
  };

  const serviceableAreas = useMemo(
    () => ((deliveryConfig?.pincodes ?? []) as any[]).filter((pin) => pin.isActive),
    [deliveryConfig],
  );

  const deliverToLabel = useMemo(() => {
    if (chosenLocation) return chosenLocation;
    if (defaultAddress?.city) return `${defaultAddress.city}, ${defaultAddress.pincode}`;
    const first = serviceableAreas[0];
    if (first) return `${titleCase(first.area)}, ${first.pincode}`;
    return "Select location";
  }, [chosenLocation, defaultAddress, serviceableAreas]);

  const bannerSlides = useMemo(() => {
    const slides = [
      {
        id: "all-kits",
        title: "Health & Care Kits",
        subtitle: "Complete kits, best price, ghar tak delivery",
        cta: "Shop now",
        image: categories?.find((category: any) => !!category.imageUrl)?.imageUrl ?? null,
        slug: "",
      },
    ];
    (categories ?? [])
      .filter((category: any) => category.kitCount > 0)
      .slice(0, 3)
      .forEach((category: any) => {
        slides.push({
          id: category.slug,
          title: category.name,
          subtitle: `${category.kitCount} curated ${category.kitCount === 1 ? "kit" : "kits"} · save more than buying separately`,
          cta: "Shop now",
          image: category.imageUrl ?? null,
          slug: category.slug,
        });
      });
    return slides;
  }, [categories]);

  const activeSlide = bannerSlides[Math.min(bannerIndex, bannerSlides.length - 1)];

  const couponOffer = couponBanner?.offer ?? null;
  const couponText =
    couponOffer?.discountType === "free_delivery"
      ? "free delivery"
      : couponOffer?.discountType === "fixed"
        ? `flat ${formatCurrency(couponOffer.fixedDiscount ?? 0)} off`
        : couponOffer?.discountPercent
          ? `${couponOffer.discountPercent}% off`
          : (couponOffer?.offerText ?? "a live offer");

  const copyCoupon = async () => {
    if (!couponOffer?.code) return;
    try {
      await navigator.clipboard.writeText(couponOffer.code);
      toast.success(`Code ${couponOffer.code} copied`);
    } catch {
      toast.error(`Use code ${couponOffer.code} at checkout`);
    }
  };

  const selectedCategoryName =
    (categories ?? []).find((category: any) => category.slug === selectedCategory)?.name ?? "";

  return (
    <div className="min-h-screen" style={{ backgroundColor: PAGE_BG }}>
      <Navbar />

      <main className="pb-2">
        {/* ── App-style green header: deliver-to, notifications, cart, kit search ── */}
        <section className="text-white" style={{ backgroundColor: BRAND }}>
          <div className="mx-auto max-w-7xl px-4 pb-4 pt-3 sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => setLocationOpen(true)}
                className="min-w-0 text-left"
                aria-label="Change delivery location"
              >
                <span className="flex items-center gap-1 text-[10px] font-medium text-white/80">
                  <MapPin className="size-3" />
                  Deliver to
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-[15px] font-bold leading-tight">
                  <span className="truncate">{deliverToLabel}</span>
                  <ChevronDown className="size-4 shrink-0" />
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1 [&_button]:text-white [&_button:hover]:bg-white/10">
                <NotificationBell />
                <button
                  type="button"
                  onClick={() => navigate(isAuthenticated ? "/cart" : "/auth?returnTo=/cart")}
                  className="relative flex size-9 items-center justify-center rounded-xl hover:bg-white/10"
                  aria-label={
                    typeof cartCount === "number" && cartCount > 0
                      ? `Cart, ${cartCount} items`
                      : "Cart"
                  }
                >
                  <ShoppingCart className="size-[18px]" />
                  {typeof cartCount === "number" && cartCount > 0 && (
                    <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-0.5 text-[9px] font-bold leading-none text-[#0E7C56]">
                      {cartCount > 99 ? "99+" : cartCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            <form onSubmit={handleSearchSubmit} className="relative mt-3" role="search">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2"
                style={{ color: BRAND }}
                aria-hidden="true"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search kits, medicines, brands…"
                aria-label="Search health kits"
                className="h-11 w-full rounded-xl border-0 bg-white pl-9 pr-9 text-[13px] text-foreground shadow-sm outline-none ring-0 placeholder:text-muted-foreground"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </form>
          </div>
        </section>

        {/* ── Delivery strip (live delivery config) ── */}
        <div className="border-b border-[#E6F1EA] bg-[#F0F8F2]">
          <div className="mx-auto flex max-w-7xl items-center gap-1.5 px-4 py-2 text-[11px] font-medium sm:px-6">
            <Truck className="size-3.5 shrink-0" style={{ color: BRAND }} />
            <span style={{ color: BRAND }}>
              {freeDeliveryThreshold > 0
                ? `Free delivery above ${formatCurrency(freeDeliveryThreshold)}`
                : "Free delivery on every order"}
              {deliveryConfig?.estimatedDeliveryTime
                ? ` · ${deliveryConfig.estimatedDeliveryTime} delivery`
                : ""}
            </span>
          </div>
        </div>

        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          {/* ── Health & Care Kits banner ── */}
          <section className="mt-3" aria-label="Health and care kits offers">
            <div className="relative overflow-hidden rounded-2xl bg-[linear-gradient(120deg,#1AA36B_0%,#0E7C56_58%,#0A6B4A_100%)] p-4 text-white shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-[20px] font-extrabold leading-tight tracking-tight">
                    {activeSlide.title}
                  </h1>
                  <p className="mt-1 max-w-[200px] text-[11.5px] leading-snug text-white/85">
                    {activeSlide.subtitle}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeSlide.slug) setCategory(activeSlide.slug);
                      else resetFilters();
                      window.setTimeout(scrollToKits, 0);
                    }}
                    className="mt-3 inline-flex h-8 items-center gap-1 rounded-full bg-white px-3.5 text-[11.5px] font-bold text-[#0E7C56] shadow-sm"
                  >
                    {activeSlide.cta}
                    <ChevronRight className="size-3.5" strokeWidth={2.6} />
                  </button>
                </div>

                <div className="h-[84px] w-[62px] shrink-0 overflow-hidden rounded-xl border border-white/40 bg-white/95 p-1.5">
                  <KitImage src={activeSlide.image} alt="" />
                </div>
              </div>
            </div>

            {bannerSlides.length > 1 && (
              <div className="mt-2 flex items-center justify-center gap-1.5">
                {bannerSlides.map((slide, index) => (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setBannerIndex(index)}
                    aria-label={`Show ${slide.title}`}
                    aria-current={index === bannerIndex}
                    className={`h-1.5 rounded-full transition-all ${
                      index === bannerIndex ? "w-4 bg-[#0E7C56]" : "w-1.5 bg-[#D6E5DB]"
                    }`}
                  />
                ))}
              </div>
            )}
          </section>

          {/* ── Live coupon strip ── */}
          {couponOffer?.code && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-[#B9DCC7] bg-[#F1FAF4] px-3 py-2">
              <Gift className="size-4 shrink-0" style={{ color: BRAND }} />
              <p className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-foreground/85">
                Code{" "}
                <span className="font-bold" style={{ color: BRAND }}>
                  {couponOffer.code}
                </span>{" "}
                pe {couponText}
              </p>
              <button
                type="button"
                onClick={copyCoupon}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-white px-2.5 py-1 text-[10.5px] font-bold"
                style={{ borderColor: `${BRAND}66`, color: BRAND }}
              >
                <Copy className="size-3" />
                Copy
              </button>
            </div>
          )}

          {/* ── Shop by Concern ── */}
          <section className="mt-4" aria-labelledby="shop-by-concern">
            <div className="flex items-center justify-between gap-2">
              <h2 id="shop-by-concern" className="text-[15px] font-bold tracking-tight">
                Shop by Concern
              </h2>
              <button
                type="button"
                onClick={() => {
                  if (selectedCategory) resetFilters();
                  scrollToKits();
                }}
                className="text-[11.5px] font-semibold"
                style={{ color: BRAND }}
              >
                View all
              </button>
            </div>

            {categories === undefined ? (
              <div className="mt-3 flex gap-3 overflow-hidden">
                {[0, 1, 2, 3, 4].map((item) => (
                  <div key={item} className="flex w-[64px] shrink-0 flex-col items-center gap-2">
                    <div className="size-14 animate-pulse rounded-full bg-muted" />
                    <div className="h-2.5 w-12 animate-pulse rounded bg-muted" />
                  </div>
                ))}
              </div>
            ) : categories.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                Kit concerns will appear here as soon as they are published.
              </p>
            ) : (
              <div
                className="-mx-4 mt-3 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
                style={{ scrollbarWidth: "thin" }}
              >
                {categories.map((category: any) => {
                  const active = selectedCategory === category.slug;
                  const Icon = concernIcon(category.slug, category.name);
                  return (
                    <button
                      key={category._id}
                      type="button"
                      onClick={() => selectCategory(active ? "" : category.slug)}
                      aria-pressed={active}
                      className="flex w-[64px] shrink-0 flex-col items-center gap-1.5"
                    >
                      <span
                        className={`flex size-14 items-center justify-center overflow-hidden rounded-full border transition-colors ${
                          active ? "bg-[#EAF6EF]" : "bg-[#F4F8F5]"
                        }`}
                        style={{
                          borderColor: active ? BRAND : "#E3EBE5",
                          boxShadow: active ? `0 0 0 2px ${BRAND}22` : undefined,
                          color: BRAND,
                        }}
                      >
                        {category.imageUrl ? (
                          <img
                            src={category.imageUrl}
                            alt=""
                            loading="lazy"
                            className="size-full object-cover"
                          />
                        ) : (
                          <Icon className="size-6" strokeWidth={1.6} />
                        )}
                      </span>
                      <span
                        className={`line-clamp-2 text-center text-[10.5px] leading-tight ${
                          active ? "font-semibold" : "font-medium"
                        }`}
                        style={active ? { color: BRAND } : undefined}
                      >
                        {category.name.replace(/\s*Kit$/i, "")}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* ── Popular Kits ── */}
          <section id="popular-kits" className="mt-4 scroll-mt-24" aria-labelledby="popular-kits-title">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="popular-kits-title" className="text-[15px] font-bold tracking-tight">
                Popular Kits
              </h2>
              {visibleKits !== undefined && (
                <span className="text-[11.5px] text-muted-foreground">
                  {visibleKits.length} {visibleKits.length === 1 ? "result" : "results"}
                </span>
              )}
            </div>

            {selectedCategoryName && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Showing {selectedCategoryName}
              </p>
            )}

            <div
              className="-mx-4 mt-2.5 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
              style={{ scrollbarWidth: "thin" }}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-card px-3 text-[11.5px] font-medium text-foreground/80"
                  >
                    <ArrowUpDown className="size-3.5" strokeWidth={2} />
                    Sort
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  {SORT_OPTIONS.map((option) => (
                    <DropdownMenuItem
                      key={option.value}
                      onSelect={() => setSort(option.value)}
                      className="flex items-center justify-between text-xs"
                    >
                      {option.label}
                      {sort === option.value && <Check className="size-3.5" style={{ color: BRAND }} />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <button
                type="button"
                onClick={() => setFilterOpen(true)}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-card px-3 text-[11.5px] font-medium text-foreground/80"
              >
                <Filter className="size-3.5" strokeWidth={2} />
                Filter
                {activeFilterCount > 0 && (
                  <span
                    className="ml-0.5 flex size-4 items-center justify-center rounded-full text-[9px] font-bold text-white"
                    style={{ backgroundColor: BRAND }}
                  >
                    {activeFilterCount}
                  </span>
                )}
              </button>

              <Chip
                active={maxPrice !== undefined}
                label="Under ₹999"
                onClick={() => setMaxPrice(maxPrice === undefined ? 999 : undefined)}
              />
              <Chip
                active={sort === "top_rated"}
                label="Top rated"
                onClick={() => setSort(sort === "top_rated" ? "featured" : "top_rated")}
              />
              {freeDeliveryThreshold > 0 && (
                <Chip
                  active={freeDeliveryOnly}
                  label="Free delivery"
                  onClick={() => setFreeDeliveryOnly((value) => !value)}
                />
              )}
              {inStockOnly && (
                <Chip active label="In stock" onClick={() => setInStockOnly(false)} trailing={<X className="size-3" />} />
              )}
            </div>

            {visibleKits === undefined ? (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
                {[0, 1, 2, 3, 4, 5].map((item) => (
                  <div
                    key={item}
                    className="animate-pulse overflow-hidden rounded-xl border border-[#E6ECE8] bg-card"
                  >
                    <div className="aspect-square bg-muted" />
                    <div className="space-y-2 p-2.5">
                      <div className="h-3 w-4/5 rounded bg-muted" />
                      <div className="h-2.5 w-1/2 rounded bg-muted" />
                      <div className="h-4 w-2/3 rounded bg-muted" />
                      <div className="h-9 w-full rounded-lg bg-muted" />
                    </div>
                  </div>
                ))}
              </div>
            ) : visibleKits.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-border bg-[#F7FAF8] px-4 py-10 text-center">
                <div
                  className="mx-auto flex size-12 items-center justify-center rounded-2xl"
                  style={{ backgroundColor: BRAND_SOFT, color: BRAND }}
                >
                  <Package className="size-5" strokeWidth={1.6} />
                </div>
                <h3 className="mt-3 text-[14px] font-semibold">
                  {search || selectedCategory || inStockOnly || maxPrice !== undefined
                    ? "No kits match this selection"
                    : "Health kits are on the way"}
                </h3>
                <p className="mx-auto mt-1 max-w-sm text-[11.5px] leading-relaxed text-muted-foreground">
                  {search || selectedCategory || inStockOnly || maxPrice !== undefined
                    ? "Try another concern, clear the search, or remove a filter."
                    : "New curated kits will appear here as soon as they are published."}
                </p>
                {(search || selectedCategory || inStockOnly || maxPrice !== undefined) && (
                  <Button
                    variant="outline"
                    className="mt-4 h-9 rounded-full bg-card px-4 text-[11.5px]"
                    onClick={resetFilters}
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
                {visibleKits.map((kit, index) => (
                  <KitCard
                    key={kit._id}
                    kit={kit}
                    index={index}
                    cartLine={kitCart.lines.get(String(kit._id))}
                    onOpen={(row) => navigate(`/health-kits/${row.slug}`)}
                    onAdd={handleAdd}
                    onQuantity={handleQuantity}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Reserves space for the sticky cart bar above the global bottom nav. */}
        {kitCart.quantity > 0 && <div aria-hidden="true" className="h-16 md:hidden" />}
      </main>

      {/* ── Sticky cart bar (mobile) ── */}
      {kitCart.quantity > 0 && (
        <div
          className="fixed inset-x-0 z-30 md:hidden"
          style={{ bottom: "calc(3.5rem + env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto max-w-md px-3 pb-2 pr-[4.25rem]">
            <div
              className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 shadow-[0_8px_24px_rgba(10,61,46,0.28)]"
              style={{ backgroundColor: BRAND }}
            >
              <p className="min-w-0 truncate text-[12px] font-semibold text-white">
                {kitCart.quantity} {kitCart.quantity === 1 ? "kit" : "kits"} ·{" "}
                {formatCurrency(kitCart.total)}
              </p>
              <button
                type="button"
                onClick={() => navigate("/cart")}
                className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] font-bold"
                style={{ color: BRAND }}
              >
                View Cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delivery location sheet (real serviceable pincodes) ── */}
      <Sheet open={locationOpen} onOpenChange={setLocationOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl">
          <div className="pb-2">
            <h3 className="text-sm font-bold">Deliver to</h3>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              Kalyan Chemist delivers to these areas right now.
            </p>
            <div className="mt-3 space-y-2">
              {serviceableAreas.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                  Delivery areas are not configured yet.
                </p>
              ) : (
                serviceableAreas.map((pin: any) => {
                  const label = `${titleCase(pin.area)}, ${pin.pincode}`;
                  const active = deliverToLabel === label;
                  return (
                    <button
                      key={pin.pincode}
                      type="button"
                      onClick={() => {
                        setChosenLocation(label);
                        setLocationOpen(false);
                        toast.success(`Delivering to ${label}`);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left"
                      style={{
                        borderColor: active ? BRAND : undefined,
                        backgroundColor: active ? BRAND_SOFT : undefined,
                      }}
                    >
                      <span className="min-w-0">
                        <span className="block text-[12.5px] font-semibold">{label}</span>
                        <span className="block text-[10.5px] text-muted-foreground">
                          {pin.estimatedDeliveryTime
                            ? `Delivery in ${pin.estimatedDeliveryTime}`
                            : "Delivery available"}
                          {pin.codAvailable ? " · COD available" : ""}
                        </span>
                      </span>
                      {active && <Check className="size-4 shrink-0" style={{ color: BRAND }} />}
                    </button>
                  );
                })
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setLocationOpen(false);
                navigate(isAuthenticated ? "/account/addresses" : "/auth?returnTo=/account/addresses");
              }}
              className="mt-3 flex w-full items-center justify-center rounded-xl border border-border px-3 py-2.5 text-[12px] font-semibold"
            >
              Manage saved addresses
            </button>
          </div>
        </SheetContent>
      </Sheet>

      {/* ── Filter sheet ── */}
      <Sheet open={filterOpen} onOpenChange={setFilterOpen}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl">
          <div className="pb-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <SlidersHorizontal className="size-4" style={{ color: BRAND }} />
                Filter kits
              </h3>
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11.5px] font-semibold"
                style={{ color: BRAND }}
              >
                Reset
              </button>
            </div>

            <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Concern
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Chip active={!selectedCategory} label="All kits" onClick={() => setCategory("")} />
              {(categories ?? []).map((category: any) => (
                <Chip
                  key={category._id}
                  active={selectedCategory === category.slug}
                  label={category.name}
                  onClick={() => setCategory(category.slug)}
                />
              ))}
            </div>

            <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Maximum price
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {[undefined, 500, 999, 1500].map((value) => (
                <Chip
                  key={String(value)}
                  active={maxPrice === value}
                  label={value === undefined ? "Any price" : `Under ${formatCurrency(value)}`}
                  onClick={() => setMaxPrice(value)}
                />
              ))}
            </div>

            <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Availability
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Chip
                active={inStockOnly}
                label="In stock only"
                onClick={() => setInStockOnly((value) => !value)}
              />
              {freeDeliveryThreshold > 0 && (
                <Chip
                  active={freeDeliveryOnly}
                  label={`Free delivery (above ${formatCurrency(freeDeliveryThreshold)})`}
                  onClick={() => setFreeDeliveryOnly((value) => !value)}
                />
              )}
            </div>

            <button
              type="button"
              onClick={() => setFilterOpen(false)}
              className="mt-5 h-10 w-full rounded-xl text-[12.5px] font-bold text-white"
              style={{ backgroundColor: BRAND }}
            >
              Show {visibleKits?.length ?? 0} {(visibleKits?.length ?? 0) === 1 ? "kit" : "kits"}
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <Footer />
    </div>
  );
}
