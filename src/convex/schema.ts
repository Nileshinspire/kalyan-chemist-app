import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { Infer, v } from "convex/values";

// User roles
export const ROLES = {
  ADMIN: "admin",
  CUSTOMER: "customer",
  DELIVERY: "delivery",
} as const;

export const roleValidator = v.union(
  v.literal(ROLES.ADMIN),
  v.literal(ROLES.CUSTOMER),
  v.literal(ROLES.DELIVERY),
);
export type Role = Infer<typeof roleValidator>;

// Order statuses
export const ORDER_STATUS = {
  PENDING: "pending",
  CONFIRMED: "confirmed",
  PROCESSING: "processing",
  READY_FOR_DISPATCH: "ready_for_dispatch",
  OUT_FOR_DELIVERY: "out_for_delivery",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
  REFUND_INITIATED: "refund_initiated",
  REFUNDED: "refunded",
} as const;

// ── Structured product information ──
//
// The Product Detail page shows product information, benefits, ingredients,
// directions, safety and FAQs. Persisting them as structured fields keeps them
// queryable and reviewable, and keeps the rules that produce them in the
// enrichment layer rather than in the page.
//
// Every list is optional on purpose. A field that is absent means "not
// verified for this product", and the UI shows its unavailable message — it is
// never filled with a generated substitute.
const productFactValidator = v.object({
  label: v.string(),
  value: v.string(),
});

const productIngredientValidator = v.object({
  /** The ingredient exactly as the pack names it. */
  name: v.string(),
  /** The dose next to it, when the pack states one. */
  strength: v.optional(v.string()),
  /** What this ingredient is. Absent means it is not reliably known. */
  role: v.optional(v.string()),
});

export const productContentValidator = v.object({
  /** What the product actually is, e.g. "topical", "oral_tablet". */
  kind: v.string(),
  kindConfident: v.boolean(),
  /** Strongest source backing this content. */
  source: v.string(),
  /** True when a verified reference record backs the clinical fields. */
  verified: v.boolean(),
  summary: v.optional(v.string()),
  facts: v.optional(v.array(productFactValidator)),
  benefits: v.optional(v.array(v.string())),
  benefitsIntro: v.optional(v.string()),
  benefitsNote: v.optional(v.string()),
  ingredients: v.optional(v.array(productIngredientValidator)),
  ingredientsNote: v.optional(v.string()),
  directions: v.optional(v.string()),
  directionsNote: v.optional(v.string()),
  timing: v.optional(v.string()),
  duration: v.optional(v.string()),
  important: v.optional(v.string()),
  manufacturerNote: v.optional(v.string()),
  safety: v.optional(v.array(productFactValidator)),
  information: v.optional(v.array(productFactValidator)),
  faqs: v.optional(v.array(v.object({ question: v.string(), answer: v.string() }))),
  /** When this snapshot was generated. */
  verifiedAt: v.optional(v.number()),
});

export type ProductContent = Infer<typeof productContentValidator>;

export const orderStatusValidator = v.union(
  v.literal(ORDER_STATUS.PENDING),
  v.literal(ORDER_STATUS.CONFIRMED),
  v.literal(ORDER_STATUS.PROCESSING),
  v.literal(ORDER_STATUS.READY_FOR_DISPATCH),
  v.literal(ORDER_STATUS.OUT_FOR_DELIVERY),
  v.literal(ORDER_STATUS.DELIVERED),
  v.literal(ORDER_STATUS.CANCELLED),
  v.literal(ORDER_STATUS.REFUND_INITIATED),
  v.literal(ORDER_STATUS.REFUNDED),
);

// Payment methods
export const PAYMENT_METHOD = {
  COD: "cod",
  ONLINE: "online",
} as const;

export const paymentMethodValidator = v.union(
  v.literal(PAYMENT_METHOD.COD),
  v.literal(PAYMENT_METHOD.ONLINE),
);

// Prescription statuses
export const PRESCRIPTION_STATUS = {
  PENDING: "pending",
  UNDER_REVIEW: "under_review",
  APPROVED: "approved",
  REJECTED: "rejected",
  NEEDS_CLARIFICATION: "needs_clarification",
} as const;

export const prescriptionStatusValidator = v.union(
  v.literal(PRESCRIPTION_STATUS.PENDING),
  v.literal(PRESCRIPTION_STATUS.UNDER_REVIEW),
  v.literal(PRESCRIPTION_STATUS.APPROVED),
  v.literal(PRESCRIPTION_STATUS.REJECTED),
  v.literal(PRESCRIPTION_STATUS.NEEDS_CLARIFICATION),
);

const schema = defineSchema(
  {
    // Default auth tables (DO NOT MODIFY)
    ...authTables,

    // Kalyan Chemist user profiles (extends auth)
    users: defineTable({
      name: v.optional(v.string()),
      image: v.optional(v.string()),
      email: v.optional(v.string()),
      emailVerificationTime: v.optional(v.number()),
      isAnonymous: v.optional(v.boolean()),
      role: v.optional(roleValidator),
      phone: v.optional(v.string()),
      phoneVerificationTime: v.optional(v.number()),
      phoneVerified: v.optional(v.boolean()),
      emailVerified: v.optional(v.boolean()),
      whatsappOptIn: v.optional(v.boolean()),
      address: v.optional(v.string()),
      city: v.optional(v.string()),
      state: v.optional(v.string()),
      pincode: v.optional(v.string()),
      // ── Referral programme (server-managed) ──
      // `referralCode` is the customer's unique, shareable code. `referredBy`
      // records who referred them; it is written once by the server and never
      // changed afterwards. These live on the existing customer record rather
      // than a second customer table.
      referralCode: v.optional(v.string()),
      referredBy: v.optional(v.id("users")),
      referredByCode: v.optional(v.string()),
      referredAt: v.optional(v.number()),
      // ── Appearance preference (additive) ──
      // Two independent preferences: the storefront theme and the admin-panel
      // theme. Absent means "light", so every existing user record is valid.
      theme: v.optional(v.union(v.literal("light"), v.literal("dark"))),
      adminTheme: v.optional(v.union(v.literal("light"), v.literal("dark"))),
      /** Interface language: en, hi or mr. Absent means English. */
      language: v.optional(v.string()),
    })
      .index("email", ["email"])
      .index("phone", ["phone"])
      .index("by_referralCode", ["referralCode"]),

    // ── Brands ──
    brands: defineTable({
      name: v.string(),
      slug: v.string(),
      description: v.optional(v.string()),
      logoUrl: v.optional(v.string()),
      country: v.optional(v.string()),
      isActive: v.boolean(),
      sortOrder: v.number(),
      // Homepage "Shop By Brand" controls. Brands without these set are simply
      // not shown there, which is the safe default for existing records.
      showOnHomepage: v.optional(v.boolean()),
      homepageOrder: v.optional(v.number()),
    })
      .index("by_slug", ["slug"])
      .index("by_isActive", ["isActive"])
      .index("by_sortOrder", ["sortOrder"])
      .index("by_homepage", ["isActive", "showOnHomepage"]),

    // Discovery categories for curated health kits. These are separate from
    // medicine categories because kits are merchandising collections, not
    // clinical product classifications.
    healthKitCategories: defineTable({
      name: v.string(),
      slug: v.string(),
      description: v.optional(v.string()),
      imageUrl: v.optional(v.string()),
      isActive: v.boolean(),
      sortOrder: v.number(),
    })
      .index("by_slug", ["slug"])
      .index("by_isActive", ["isActive"])
      .index("by_sortOrder", ["sortOrder"]),

    // Medicine categories (e.g. Pain Relief, Diabetes Care)
    categories: defineTable({
      name: v.string(),
      slug: v.string(),
      description: v.optional(v.string()),
      imageUrl: v.optional(v.string()),
      isActive: v.boolean(),
      sortOrder: v.number(),
      parentId: v.optional(v.id("categories")),
    })
      .index("by_slug", ["slug"])
      .index("by_sortOrder", ["sortOrder"])
      .index("by_isActive", ["isActive"])
      .index("by_parentId", ["parentId"]),

    // Product catalogue — medicines, supplements, devices
    products: defineTable({
      name: v.string(),
      slug: v.string(),
      brandId: v.optional(v.id("brands")),
      composition: v.optional(v.string()),
      description: v.string(),
      price: v.number(),
      discountPrice: v.optional(v.number()),
      categoryId: v.id("categories"),
      imageUrl: v.optional(v.string()),
      additionalImages: v.optional(v.array(v.string())),
      /**
       * Health-kit metadata. A kit is a normal catalogue product row so the
       * existing cart, checkout, pricing and order screens can sell it, but its
       * contents are references to existing products and it carries no
       * inventory of its own. Availability is derived from the included
       * products, and stock reservation expands the kit into those products.
       */
      healthKit: v.optional(
        v.object({
          categoryId: v.id("healthKitCategories"),
          components: v.array(
            v.object({
              productId: v.id("products"),
              quantity: v.number(),
            }),
          ),
          /**
           * How the kit selling price is derived. `auto` recomputes from the
           * current effective component prices and the kit discount; `manual`
           * uses the admin's explicit final price. Optional so kits created
           * before this were saved keep working as manual-price kits.
           */
          pricing: v.optional(
            v.object({
              mode: v.union(v.literal("auto"), v.literal("manual")),
              kitDiscountPercent: v.number(),
              catalogueMrp: v.number(),
              effectiveCatalogueValue: v.number(),
              calculatedAt: v.number(),
            }),
          ),
        }),
      ),
      /**
       * Where the stored packshot came from — a source label plus the original
       * remote image URL. Recorded by the image pipeline so a later audit can
       * spot an image that was taken from a lifestyle/customer/stock source and
       * re-resolve it. Optional: products stored before this existed simply have
       * no provenance.
       */
      imageSource: v.optional(v.string()),
      imageUrlSource: v.optional(v.string()),
      manufacturer: v.string(),
      dosage: v.optional(v.string()),
      packSize: v.string(),
      packSizeVariants: v.optional(v.array(v.object({
        label: v.string(),
        price: v.number(),
        discountPrice: v.optional(v.number()),
        stockQuantity: v.number(),
        sku: v.optional(v.string()),
      }))),
      strength: v.optional(v.string()),
      form: v.optional(v.string()), // tablet, capsule, syrup, injection, cream, etc.
      sku: v.optional(v.string()),
      prescriptionRequired: v.boolean(),
      storageInformation: v.optional(v.string()),
      stockQuantity: v.number(),
      benefits: v.optional(v.string()),
      /**
       * Where `benefits` came from ("reference", "packaging", "manufacturer").
       * Benefits of undeclared origin are never shown as verified information.
       */
      benefitsSource: v.optional(v.string()),
      consumeType: v.optional(v.string()),
      safetyNote: v.optional(v.string()),
      expiryDate: v.optional(v.number()),
      /**
       * Structured, verification-aware content for the Product Detail
       * sections. Regenerated by the enrichment pipeline; never hand-written
       * by the page.
       */
      productContent: v.optional(productContentValidator),
      /**
       * ADMIN-CONTROLLED PRODUCT PROMOTION.
       *
       * Optional and backward compatible: products saved before this existed
       * simply have no field and render no promotion section. It is separate
       * from the product gallery and belongs to exactly this product.
       *
       *   enabled  — whether the promotion section should render on this
       *              product's detail page.
       *   title    — the section heading (defaults to "From the Manufacturer").
       *   creatives— up to four large manufacturer creatives, in the admin's
       *              chosen order. Each stores the resolved image URL, the
       *              Convex storage id when it was uploaded here (for
       *              provenance/cleanup), and optional heading/description copy.
       */
      productPromotion: v.optional(v.object({
        enabled: v.boolean(),
        title: v.optional(v.string()),
        /** Approved source the creatives were automatically resolved from. */
        resolvedFrom: v.optional(v.string()),
        /** The exact catalog product those creatives were matched to. */
        matchProductName: v.optional(v.string()),
        matchCatalogProductId: v.optional(v.string()),
        resolvedAt: v.optional(v.number()),
        creatives: v.array(v.object({
          imageUrl: v.string(),
          storageId: v.optional(v.id("_storage")),
          heading: v.optional(v.string()),
          description: v.optional(v.string()),
          /** Which approved source published this creative. */
          source: v.optional(v.string()),
          /** That source's own id for the exact product. */
          sourceProductId: v.optional(v.string()),
          /** Admin-supplied vs resolver-found, so a refresh can spare manual work. */
          origin: v.optional(
            v.union(v.literal("manual"), v.literal("automatic")),
          ),
        })),
      })),
      isActive: v.boolean(),
      createdAt: v.number(),
      updatedAt: v.number(),
      /**
       * Who wrote the selling price: "rule" = the discount engine manages it
       * (safe to reprice when rules change), "manual" = an explicit admin
       * price that the engine must never overwrite. Absent = legacy row.
       */
      discountSource: v.optional(
        v.union(v.literal("rule"), v.literal("manual")),
      ),
    })
      .index("by_slug", ["slug"])
      .index("by_category", ["categoryId"])
      .index("by_brand", ["brandId"])
      .index("by_isActive", ["isActive"])
      .index("by_price", ["price"])
      .index("by_sku", ["sku"])
      .index("by_createdAt", ["createdAt"]),

    // ── Verified catalogue records (the Auto Fill's cache) ──
    // One row per product the resolver has verified, so the same product is
    // not rediscovered from the catalogues on every Auto Fill. It holds the
    // resolved record — including the image assets that belong to it — never
    // anything that was guessed.
    productCatalogRecords: defineTable({
      /** Normalised identity: name + strength + pack, so variants never share. */
      cacheKey: v.string(),
      /** Exactly what the admin typed, for the admin's audit trail. */
      enteredName: v.string(),
      resolvedName: v.string(),
      brand: v.optional(v.string()),
      manufacturer: v.optional(v.string()),
      composition: v.optional(v.string()),
      strength: v.optional(v.string()),
      form: v.optional(v.string()),
      packSize: v.optional(v.string()),
      prescriptionRequired: v.optional(v.boolean()),
      sku: v.optional(v.string()),
      /** Which source published the record, and where. */
      source: v.string(),
      sourceUrl: v.optional(v.string()),
      productPageUrl: v.optional(v.string()),
      /** The record's own image assets (remote CDN URLs), front packshot first. */
      recordImages: v.optional(v.array(v.string())),
      packText: v.optional(v.string()),
      recordManufacturer: v.optional(v.string()),
      checkedAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_cacheKey", ["cacheKey"])
      .index("by_updatedAt", ["updatedAt"]),

    // ── Master Product Catalog ──
    // The verified product layer the Admin Auto Fill reads. One row per exact
    // product variant imported from the admin's licensed dataset (CSV/XLSX +
    // image ZIP or a configured provider API). This table is deliberately
    // separate from `products`: existing product ids, orders and wishlists are
    // never touched by an import, and a catalog row never becomes a product
    // until the admin reviews and publishes it through the existing form.
    masterCatalog: defineTable({
      /** Stable identifier for this exact variant within the catalog. */
      catalogProductId: v.string(),
      canonicalProductName: v.string(),
      /** Case/punctuation-folded name — the indexed autocomplete search field. */
      normalizedName: v.string(),
      /**
       * Variant identity: name + strength + form + pack + manufacturer. Two
       * different variants (Dolo 650 vs Dolo 500) can never share a key, and a
       * re-import of the same dataset lands on the same row.
       */
      identityKey: v.string(),
      brand: v.optional(v.string()),
      manufacturer: v.optional(v.string()),
      composition: v.optional(v.string()),
      /** Folded composition, so salt lookups are an indexed prefix scan. */
      normalizedComposition: v.optional(v.string()),
      strength: v.optional(v.string()),
      dosageForm: v.optional(v.string()),
      packSize: v.optional(v.string()),
      sku: v.optional(v.string()),
      gtin: v.optional(v.string()),
      category: v.optional(v.string()),
      prescriptionRequired: v.optional(v.boolean()),
      description: v.optional(v.string()),
      benefits: v.optional(v.string()),
      directions: v.optional(v.string()),
      safety: v.optional(v.string()),
      storage: v.optional(v.string()),
      mrp: v.optional(v.number()),
      /** Stored Convex-storage URL of the front packshot of THIS record. */
      primaryImage: v.optional(v.string()),
      /** Genuine other views of the same record, front → back → side order. */
      additionalImages: v.optional(v.array(v.string())),
      imageSource: v.optional(v.string()),
      /** Where the stored image came from, kept with the image itself. */
      imageProvenance: v.optional(v.object({
        source: v.optional(v.string()),
        sourceProductId: v.optional(v.string()),
        originalUrl: v.optional(v.string()),
        filename: v.optional(v.string()),
        importedAt: v.number(),
        processedAt: v.optional(v.number()),
      })),
      /**
       * APPROVED PROMOTIONAL MEDIA for this exact record, supplied by the
       * project's licensed catalog dataset.
       *
       * Deliberately kept separate from `primaryImage`/`additionalImages`,
       * which are the product gallery: a manufacturer banner must never appear
       * in the gallery thumbnails, and a gallery view must never be served as
       * a promotional creative.
       */
      promotionalMedia: v.optional(v.array(v.object({
        imageUrl: v.string(),
        /** Which approved source published this creative. */
        source: v.string(),
        /** That source's own id for the exact product, for provenance. */
        sourceProductId: v.optional(v.string()),
        heading: v.optional(v.string()),
        description: v.optional(v.string()),
        order: v.number(),
      }))),
      sourceProductId: v.optional(v.string()),
      sourceUrl: v.optional(v.string()),
      verificationStatus: v.union(
        v.literal("VERIFIED"),
        v.literal("NEEDS_REVIEW"),
        v.literal("NEEDS_IMAGE"),
      ),
      /** Import/version bookkeeping for re-imports. */
      importBatchId: v.optional(v.string()),
      importedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_catalogProductId", ["catalogProductId"])
      .index("by_identityKey", ["identityKey"])
      .index("by_normalizedName", ["normalizedName"])
      .index("by_normalizedComposition", ["normalizedComposition"])
      .index("by_brand", ["brand"])
      .index("by_manufacturer", ["manufacturer"])
      .index("by_sku", ["sku"])
      .index("by_gtin", ["gtin"])
      .index("by_sourceProductId", ["sourceProductId"])
      .index("by_verificationStatus", ["verificationStatus"]),

    // ── Import batches (audit trail of every dataset/image import) ──
    masterCatalogImports: defineTable({
      batchId: v.string(),
      fileName: v.optional(v.string()),
      imageFileName: v.optional(v.string()),
      recordsCreated: v.number(),
      recordsUpdated: v.number(),
      imagesStored: v.number(),
      imagesUnmatched: v.number(),
      finishedAt: v.number(),
    })
      .index("by_finishedAt", ["finishedAt"])
      .index("by_batchId", ["batchId"]),

    // ── Inventory adjustment logs ──
    // `batchId` / `batchNumber` are optional and only set by batch-aware
    // receiving and adjustments, so every existing row stays valid and the
    // existing Inventory log view keeps rendering exactly as before.
    inventory_logs: defineTable({
      productId: v.id("products"),
      previousQuantity: v.number(),
      newQuantity: v.number(),
      adjustment: v.number(), // positive = restock, negative = reduction
      reason: v.string(),
      adminId: v.id("users"),
      createdAt: v.number(),
      batchId: v.optional(v.id("product_batches")),
      batchNumber: v.optional(v.string()),
    })
      .index("by_product", ["productId"])
      .index("by_admin", ["adminId"])
      .index("by_createdAt", ["createdAt"]),

    // ── Batch-wise inventory ──
    // One row per physical batch of a product. `products.stockQuantity` stays
    // the sellable total the existing inventory screens read; a batch row adds
    // the expiry-level detail FEFO needs. A second delivery of the same product
    // always creates its own row, so one batch's expiry or quantity is never
    // overwritten by another. Expired batches are kept forever (available = 0)
    // for admin reporting and audit history — nothing is ever auto-deleted.
    product_batches: defineTable({
      productId: v.id("products"),
      batchNumber: v.optional(v.string()),
      manufacturingDate: v.optional(v.number()),
      expiryDate: v.optional(v.number()),
      receivedQuantity: v.number(),
      availableQuantity: v.number(),
      purchasePrice: v.optional(v.number()),
      supplier: v.optional(v.string()),
      supplierRef: v.optional(v.string()),
      stockReceivedAt: v.number(),
      notes: v.optional(v.string()),
      /**
       * Set when stock could not be reliably mapped to a batch (legacy stock or
       * an unverified delivery). Such rows are never allocated to customers and
       * are surfaced for admin verification instead.
       */
      needsVerification: v.optional(v.boolean()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_product", ["productId"])
      .index("by_product_expiry", ["productId", "expiryDate"])
      .index("by_batchNumber", ["batchNumber"]),

    // Per-order batch allocation: which batch each reserved unit came from.
    // `status` makes restoration idempotent — a unit is restored at most once,
    // however many payment/cancellation callbacks arrive.
    order_stock_allocations: defineTable({
      orderId: v.id("orders"),
      productId: v.id("products"),
      /** Absent when the unit came from un-batched (legacy) stock. */
      batchId: v.optional(v.id("product_batches")),
      batchNumber: v.optional(v.string()),
      expiryDate: v.optional(v.number()),
      quantity: v.number(),
      status: v.union(v.literal("reserved"), v.literal("released")),
      createdAt: v.number(),
      releasedAt: v.optional(v.number()),
      releaseReason: v.optional(v.string()),
    })
      .index("by_order", ["orderId"])
      .index("by_batch", ["batchId"]),

    // ── Batch-level stock movement history ──
    // Receipts, reservations, restorations and damage/expiry write-offs, with
    // the batch, the product, the order, the admin and the reason. Existing
    // `inventory_logs` rows are untouched and keep their own history.
    batch_stock_movements: defineTable({
      productId: v.id("products"),
      batchId: v.optional(v.id("product_batches")),
      batchNumber: v.optional(v.string()),
      movementType: v.union(
        v.literal("received"),
        v.literal("reserved"),
        v.literal("deducted"),
        v.literal("restored"),
        v.literal("damaged"),
        v.literal("expired"),
        v.literal("adjustment"),
      ),
      /** Magnitude of the batch movement (always positive). */
      quantity: v.number(),
      previousBatchQuantity: v.number(),
      newBatchQuantity: v.number(),
      previousProductQuantity: v.number(),
      newProductQuantity: v.number(),
      orderId: v.optional(v.id("orders")),
      adminId: v.optional(v.id("users")),
      reason: v.string(),
      createdAt: v.number(),
    })
      .index("by_product", ["productId"])
      .index("by_batch", ["batchId"])
      .index("by_order", ["orderId"])
      .index("by_createdAt", ["createdAt"]),

    // Per-user shopping cart
    cart_items: defineTable({
      userId: v.id("users"),
      productId: v.id("products"),
      quantity: v.number(),
      /** Sorted component configuration for a customized health kit. */
      configurationKey: v.optional(v.string()),
      kitSelection: v.optional(
        v.array(
          v.object({
            productId: v.id("products"),
            quantity: v.number(),
          }),
        ),
      ),
    })
      .index("by_user", ["userId"])
      .index("by_user_product", ["userId", "productId"]),

    // Customer orders with line items
    orders: defineTable({
      userId: v.id("users"),
      items: v.array(
        v.object({
          productId: v.id("products"),
          name: v.string(),
          price: v.number(),
          quantity: v.number(),
          /** Snapshot of a customized kit so order history stays accurate. */
          kitCustomization: v.optional(
            v.object({
              basePrice: v.number(),
              customizedPrice: v.number(),
              items: v.array(
                v.object({
                  productId: v.id("products"),
                  name: v.string(),
                  quantity: v.number(),
                  mrp: v.number(),
                  effectiveUnitPrice: v.number(),
                  allocatedPrice: v.number(),
                }),
              ),
            }),
          ),
        })
      ),
      subtotal: v.number(),
      discount: v.number(),
      deliveryFee: v.number(),
      tax: v.number(),
      totalAmount: v.number(),
      shippingAddress: v.string(),
      addressId: v.optional(v.id("addresses")),
      phone: v.string(),
      status: orderStatusValidator,
      paymentMethod: paymentMethodValidator,
      paymentStatus: v.optional(v.union(
        v.literal("pending"),
        v.literal("paid"),
        v.literal("failed"),
        v.literal("refund_initiated"),
        v.literal("refunded"),
      )),
      razorpayOrderId: v.optional(v.string()),
      razorpayPaymentId: v.optional(v.string()),
      razorpaySignature: v.optional(v.string()),
      invoiceNumber: v.optional(v.string()),
      prescriptionId: v.optional(v.id("prescriptions")),
      /** Family member this order was placed for (absent = account holder). */
      familyMemberId: v.optional(v.id("family_members")),
      familyMemberName: v.optional(v.string()),
      notes: v.optional(v.string()),
      couponCode: v.optional(v.string()),
      couponDiscount: v.optional(v.number()),
      /**
       * Portion of this order paid from the customer's wallet. The remaining
       * payable is settled through the existing payment flow. The value is a
       * reservation until payment succeeds (online) or delivered (COD).
       */
      walletAmountUsed: v.optional(v.number()),
      deliveryLatitude: v.optional(v.number()),
      deliveryLongitude: v.optional(v.number()),
      // ── Live delivery tracking (additive) ──
      // The delivery partner this order is assigned to. Absent means the order
      // has not been handed to a delivery partner yet.
      deliveryBoyId: v.optional(v.id("users")),
      deliveryAssignedAt: v.optional(v.number()),
      // ── Event-driven fulfillment (additive; older orders stay valid) ──
      /** True only for orders that contain prescription-required medicines. */
      prescriptionVerificationRequired: v.optional(v.boolean()),
      confirmedAt: v.optional(v.number()),
      processingStartedAt: v.optional(v.number()),
      packedAt: v.optional(v.number()),
      dispatchedAt: v.optional(v.number()),
      deliveredAt: v.optional(v.number()),
      cancellationReason: v.optional(v.string()),
      /** How this order is being delivered: an internal partner or a courier. */
      deliveryMode: v.optional(v.union(v.literal("own"), v.literal("courier"))),
      /** Internal delivery lifecycle, kept separate from the order status. */
      deliveryAssignmentStatus: v.optional(
        v.union(
          v.literal("assigned"),
          v.literal("accepted"),
          v.literal("picked_up"),
        )
      ),
      deliveryAcceptedAt: v.optional(v.number()),
      deliveryPickedUpAt: v.optional(v.number()),
      /** Completion OTP shown to the customer and entered by the partner. */
      deliveryOtp: v.optional(v.string()),
      deliveryOtpGeneratedAt: v.optional(v.number()),
      deliveryOtpAttempts: v.optional(v.number()),
      // Third-party courier snapshot (details also live in courier_shipments)
      courierProvider: v.optional(v.string()),
      courierAwb: v.optional(v.string()),
      courierTrackingUrl: v.optional(v.string()),
      /**
       * When the units this order reserved were handed back to stock (payment
       * failure or cancellation). Presence is the idempotency guard: a release
       * runs at most once per order, however many callbacks arrive.
       */
      stockReleasedAt: v.optional(v.number()),
      // Audit trail of status changes
      statusHistory: v.optional(
        v.array(
          v.object({
            status: v.string(),
            timestamp: v.number(),
            note: v.optional(v.string()),
            /** What caused the transition (admin, system, courier, delivery). */
            source: v.optional(v.string()),
          })
        )
      ),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_user_created", ["userId", "createdAt"])
      // Order-date reporting: lets the admin report read only the rows created
      // inside a requested window instead of the whole orders table.
      .index("by_createdAt", ["createdAt"])
      .index("by_delivery_boy", ["deliveryBoyId"])
      .index("by_prescription", ["prescriptionId"]),

    // Immutable audit log of every order event. `dedupeKey` makes external and
    // repeated callbacks idempotent: an event is applied at most once per order.
    order_events: defineTable({
      orderId: v.id("orders"),
      /** Business event, e.g. order_confirmed, packing_completed, delivered. */
      type: v.string(),
      fromStatus: v.optional(v.string()),
      toStatus: v.optional(v.string()),
      /** admin | system | customer | pharmacist | delivery_partner | courier */
      source: v.string(),
      actorId: v.optional(v.id("users")),
      note: v.optional(v.string()),
      dedupeKey: v.string(),
      createdAt: v.number(),
    })
      .index("by_order", ["orderId"])
      .index("by_order_dedupe", ["orderId", "dedupeKey"])
      .index("by_createdAt", ["createdAt"]),

    // Third-party courier shipment for an order. Tracking events are only ever
    // written from verified courier callbacks — never generated locally.
    courier_shipments: defineTable({
      orderId: v.id("orders"),
      provider: v.string(),
      awb: v.string(),
      trackingUrl: v.optional(v.string()),
      status: v.union(
        v.literal("booked"),
        v.literal("picked_up"),
        v.literal("in_transit"),
        v.literal("out_for_delivery"),
        v.literal("delivered"),
        v.literal("exception"),
        v.literal("cancelled"),
      ),
      lastEventAt: v.optional(v.number()),
      lastEventNote: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_order", ["orderId"])
      .index("by_awb", ["awb"]),

    // Delivery addresses saved to a user's account
    addresses: defineTable({
      userId: v.id("users"),
      fullName: v.string(),
      phone: v.string(),
      houseFlat: v.string(),
      building: v.optional(v.string()),
      street: v.string(),
      area: v.optional(v.string()),
      city: v.string(),
      state: v.string(),
      pincode: v.string(),
      landmark: v.optional(v.string()),
      addressType: v.union(
        v.literal("home"),
        v.literal("work"),
        v.literal("other"),
      ),
      latitude: v.optional(v.number()),
      longitude: v.optional(v.number()),
      isDefault: v.boolean(),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_default", ["userId", "isDefault"]),

    // Wishlist — saved products a user intends to buy later
    wishlist_items: defineTable({
      userId: v.id("users"),
      productId: v.id("products"),
    })
      .index("by_user", ["userId"])
      .index("by_user_product", ["userId", "productId"]),

    // Product reviews and ratings
    reviews: defineTable({
      userId: v.id("users"),
      productId: v.id("products"),
      rating: v.number(),
      title: v.string(),
      body: v.string(),
      createdAt: v.number(),
    })
      .index("by_product", ["productId"])
      .index("by_user_product", ["userId", "productId"]),

    // Discount coupons
    coupons: defineTable({
      code: v.string(),
      // Discount type: percentage, fixed amount, or waived delivery charge
      discountType: v.union(
        v.literal("percentage"),
        v.literal("fixed"),
        v.literal("free_delivery")
      ),
      // For percentage coupons: percentage off (e.g. 10 = 10% off)
      discountPercent: v.number(),
      // For fixed coupons: fixed amount off in ₹
      fixedDiscount: v.number(),
      // Max discount cap (only applies to percentage coupons). 0 = no cap.
      maxDiscount: v.number(),
      // Minimum eligible order value, measured on the cart subtotal AFTER
      // product-level discounts (documented in the admin form).
      minOrder: v.number(),
      // 0 or less = unlimited redemptions
      usageLimit: v.number(),
      usedCount: v.number(),
      isActive: v.boolean(),
      expiresAt: v.number(),
      createdAt: v.number(),
      // ── Extended coupon system. Every field below is optional so every
      // coupon row created before this extension stays valid as-is. ──
      // Campaign / display name (e.g. "Diwali Flat ₹150 Off")
      name: v.optional(v.string()),
      description: v.optional(v.string()),
      // Validity window start. Undefined = valid from creation.
      startsAt: v.optional(v.number()),
      // Per-customer redemption limit. 0/undefined = unlimited.
      perUserLimit: v.optional(v.number()),
      // First-order-only eligibility, checked against real order history
      firstOrderOnly: v.optional(v.boolean()),
      // Restrict to specific categories. Empty/undefined = all products.
      eligibleCategoryIds: v.optional(v.array(v.id("categories"))),
      // Archived coupons are hidden from customers and cannot be redeemed.
      archived: v.optional(v.boolean()),
      // ── Admin publication + customer visibility settings ──
      // Undefined on legacy rows: their state is derived from `isActive`.
      publicationStatus: v.optional(
        v.union(
          v.literal("draft"),
          v.literal("scheduled"),
          v.literal("active"),
          v.literal("deactivated")
        )
      ),
      showOnHomepage: v.optional(v.boolean()),
      showOnProductPages: v.optional(v.boolean()),
      showInMyCoupons: v.optional(v.boolean()),
      // When false, the coupon cannot be combined with a live campaign offer.
      allowCampaignStacking: v.optional(v.boolean()),
    })
      .index("by_code", ["code"])
      .index("by_isActive", ["isActive"]),

    // Coupon redemptions — one record per (order, coupon) reservation.
    // Lifecycle: active (reserved at order creation) → consumed (payment
    // confirmed) or released (payment failed / order cancelled), so limits
    // are only permanently consumed once the order actually goes through.
    coupon_redemptions: defineTable({
      couponId: v.id("coupons"),
      code: v.string(),
      orderId: v.id("orders"),
      userId: v.id("users"),
      // Item discount actually granted (excludes any waived delivery fee)
      discountAmount: v.number(),
      // Delivery charge waived by a free-delivery coupon
      deliveryWaived: v.number(),
      status: v.union(
        v.literal("active"),
        v.literal("consumed"),
        v.literal("released"),
      ),
      // Human-readable note for why the redemption was released
      releaseReason: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_coupon", ["couponId"])
      .index("by_order", ["orderId"])
      .index("by_user_coupon", ["userId", "couponId"])
      .index("by_user", ["userId"]),

    // In-app notifications + WhatsApp message log
    notifications: defineTable({
      userId: v.id("users"),
      type: v.union(
        v.literal("order_status"),
        v.literal("refill_reminder"),
        v.literal("promo"),
        v.literal("system"),
      ),
      title: v.string(),
      body: v.string(),
      read: v.boolean(),
      // WhatsApp delivery tracking
      whatsappStatus: v.optional(v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("delivered"),
        v.literal("failed"),
      )),
      // Link to related entity
      link: v.optional(v.string()),
      metadata: v.optional(v.string()), // JSON string for extra data
      createdAt: v.number(),
      // ── Message Center campaign notifications (all optional, so every
      // existing notification row stays valid) ──
      campaignId: v.optional(v.id("message_campaigns")),
      category: v.optional(v.string()),
      imageUrl: v.optional(v.string()),
      expiresAt: v.optional(v.number()),
    })
      .index("by_user", ["userId"])
      .index("by_user_read", ["userId", "read"])
      .index("by_user_created", ["userId", "createdAt"])
      // Used to guarantee one notification per customer per campaign.
      .index("by_campaign_user", ["campaignId", "userId"]),

    // ══════════════════════════════════════════════════════════════════
    //  ADMIN MESSAGE CENTER
    //  Additive data model for admin-authored customer communications.
    //  A campaign is the message; recipients/deliveries record exactly what
    //  was attempted per customer and per channel so retries cannot duplicate
    //  a send and one channel failing never marks another as failed.
    // ══════════════════════════════════════════════════════════════════
    message_campaigns: defineTable({
      title: v.string(),
      body: v.string(),
      category: v.union(
        v.literal("festival"),
        v.literal("announcement"),
        v.literal("health"),
        v.literal("offer"),
      ),
      imageUrl: v.optional(v.string()),
      channels: v.object({
        inApp: v.boolean(),
        popup: v.boolean(),
        whatsapp: v.boolean(),
        email: v.boolean(),
        /** Real browser/device push. Optional so older rows stay valid. */
        push: v.optional(v.boolean()),
      }),
      // Top-level mirror of channels.popup so it can be indexed.
      popupEnabled: v.boolean(),
      audience: v.object({
        type: v.union(
          v.literal("all"),
          v.literal("with_orders"),
          v.literal("no_orders"),
          v.literal("category_buyers"),
          v.literal("selected"),
        ),
        categoryId: v.optional(v.id("categories")),
        userIds: v.optional(v.array(v.id("users"))),
      }),
      status: v.union(
        v.literal("draft"),
        v.literal("scheduled"),
        v.literal("processing"),
        v.literal("completed"),
        v.literal("partially_failed"),
        v.literal("failed"),
        v.literal("cancelled"),
      ),
      scheduledAt: v.optional(v.number()),
      expiresAt: v.optional(v.number()),
      // ── Optional A/B test: variant A is `title`/`body` above. ──
      variantB: v.optional(v.object({
        title: v.string(),
        body: v.string(),
      })),
      /** Percentage of recipients assigned to variant A (10–90). */
      abSplit: v.optional(v.number()),
      abWinner: v.optional(v.union(v.literal("A"), v.literal("B"))),
      abWinnerDecidedBy: v.optional(v.string()),
      abWinnerDecidedAt: v.optional(v.number()),
      /** Last time an admin explicitly retried failed deliveries. */
      lastRetriedAt: v.optional(v.number()),
      createdBy: v.id("users"),
      createdAt: v.number(),
      updatedAt: v.number(),
      startedAt: v.optional(v.number()),
      completedAt: v.optional(v.number()),
      cancelledAt: v.optional(v.number()),
      /** Set atomically when dispatch starts; prevents a second execution. */
      claimedAt: v.optional(v.number()),
      /**
       * True only after the last audience page has been materialised. Recovery
       * must never finalise a campaign before this marker, or recipients on
       * later pages would be silently dropped.
       */
      materializationDone: v.optional(v.boolean()),
      /** Convex scheduled-function id for a future send (cancelled on cancel). */
      scheduledJobId: v.optional(v.id("_scheduled_functions")),
      /** Unique id supplied by the admin client to make create retries safe. */
      requestKey: v.optional(v.string()),
      audienceSize: v.number(),
      /** Snapshot counts, updated as deliveries settle. */
      stats: v.optional(v.object({
        inAppSent: v.number(),
        inAppRead: v.number(),
        popupSent: v.number(),
        popupSeen: v.number(),
        whatsappQueued: v.number(),
        whatsappSent: v.number(),
        whatsappDelivered: v.number(),
        whatsappFailed: v.number(),
        emailQueued: v.number(),
        emailSent: v.number(),
        emailDelivered: v.number(),
        emailFailed: v.number(),
        /** Real push: accepted by the device's push service. */
        pushQueued: v.optional(v.number()),
        pushSent: v.optional(v.number()),
        pushFailed: v.optional(v.number()),
        pushSkipped: v.optional(v.number()),
      })),
      /** Sanitised, human-readable failure summary (never contains contacts). */
      errorSummary: v.optional(v.string()),
    })
      .index("by_status_scheduledAt", ["status", "scheduledAt"])
      .index("by_createdAt", ["createdAt"])
      .index("by_popup_status", ["popupEnabled", "status"])
      .index("by_requestKey", ["requestKey"]),

    campaign_recipients: defineTable({
      campaignId: v.id("message_campaigns"),
      userId: v.id("users"),
      status: v.union(
        v.literal("queued"),
        v.literal("processed"),
        v.literal("skipped"),
        v.literal("failed"),
      ),
      /** Which variation this recipient received, when A/B testing is on. */
      variant: v.optional(v.union(v.literal("A"), v.literal("B"))),
      reason: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_campaign", ["campaignId"])
      .index("by_campaign_status", ["campaignId", "status"])
      .index("by_campaign_user", ["campaignId", "userId"]),

    campaign_deliveries: defineTable({
      campaignId: v.id("message_campaigns"),
      userId: v.id("users"),
      channel: v.union(
        v.literal("in_app"),
        v.literal("popup"),
        v.literal("whatsapp"),
        v.literal("email"),
        v.literal("push"),
      ),
      status: v.union(
        v.literal("queued"),
        v.literal("sending"),
        v.literal("sent"),
        v.literal("delivered"),
        v.literal("read"),
        v.literal("failed"),
        v.literal("skipped"),
      ),
      providerMessageId: v.optional(v.string()),
      providerStatus: v.optional(v.string()),
      /** Which variation was sent on this channel, for A/B reporting. */
      variant: v.optional(v.union(v.literal("A"), v.literal("B"))),
      /**
       * Campaign category at send time. Used to keep promotional frequency
       * limits separate from important service announcements. Optional so every
       * earlier delivery row remains valid.
       */
      category: v.optional(v.string()),
      /** Sanitised error code/message — never stores addresses or tokens. */
      error: v.optional(v.string()),
      attempts: v.number(),
      createdAt: v.number(),
      updatedAt: v.number(),
      sentAt: v.optional(v.number()),
    })
      .index("by_campaign", ["campaignId"])
      .index("by_campaign_channel", ["campaignId", "channel"])
      .index("by_campaign_channel_status", ["campaignId", "channel", "status"])
      .index("by_campaign_user_channel", ["campaignId", "userId", "channel"])
      // Frequency-limit lookback for one customer.
      .index("by_user_created", ["userId", "createdAt"])
      // Frequency-limit lookback across all customers (admin suggestions).
      .index("by_createdAt", ["createdAt"]),

    campaign_popup_state: defineTable({
      campaignId: v.id("message_campaigns"),
      userId: v.id("users"),
      seenAt: v.optional(v.number()),
      dismissedAt: v.optional(v.number()),
      updatedAt: v.number(),
    })
      .index("by_campaign_user", ["campaignId", "userId"])
      .index("by_user", ["userId"]),

    /**
     * Web Push device subscriptions.
     * One row per browser/device that granted the Notification permission.
     * The endpoint and encryption keys are never sent to any client.
     */
    push_subscriptions: defineTable({
      userId: v.id("users"),
      endpoint: v.string(),
      p256dh: v.string(),
      auth: v.string(),
      userAgent: v.optional(v.string()),
      deviceLabel: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
      lastSuccessAt: v.optional(v.number()),
      lastFailureAt: v.optional(v.number()),
      lastError: v.optional(v.string()),
      failureCount: v.optional(v.number()),
    })
      .index("by_user", ["userId"])
      .index("by_endpoint", ["endpoint"])
      .index("by_user_endpoint", ["userId", "endpoint"]),

    /**
     * One row per logical push message. `dedupeKey` guarantees a repeated order
     * status or campaign event can never notify a customer twice.
     */
    push_events: defineTable({
      userId: v.id("users"),
      kind: v.union(
        v.literal("order"),
        v.literal("campaign"),
        v.literal("system"),
        v.literal("pill_reminder"),
        v.literal("restock"),
      ),
      dedupeKey: v.string(),
      title: v.string(),
      body: v.string(),
      url: v.string(),
      tag: v.optional(v.string()),
      campaignId: v.optional(v.id("message_campaigns")),
      orderId: v.optional(v.id("orders")),
      /** Service-worker hint: "pill_reminder" adds Taken/Snooze/Stop actions. */
      pushType: v.optional(v.string()),
      /** Restock request this push belongs to, so its own status can be updated. */
      availabilityNotificationId: v.optional(v.id("availability_notifications")),
      status: v.string(),
      sentCount: v.number(),
      failedCount: v.number(),
      skippedCount: v.number(),
      /** Why the push did not reach a device (no device, provider, VAPID). */
      error: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
      clickedAt: v.optional(v.number()),
    })
      .index("by_dedupe", ["dedupeKey"])
      .index("by_user_created", ["userId", "createdAt"])
      .index("by_campaign", ["campaignId"])
      .index("by_createdAt", ["createdAt"]),

    /** Per-device provider result for one push event. */
    push_delivery_log: defineTable({
      pushEventId: v.optional(v.id("push_events")),
      campaignId: v.optional(v.id("message_campaigns")),
      campaignDeliveryId: v.optional(v.id("campaign_deliveries")),
      userId: v.id("users"),
      subscriptionId: v.optional(v.id("push_subscriptions")),
      status: v.union(
        v.literal("sent"),
        v.literal("failed"),
        v.literal("skipped"),
      ),
      statusCode: v.optional(v.number()),
      error: v.optional(v.string()),
      createdAt: v.number(),
    })
      .index("by_event", ["pushEventId"])
      .index("by_campaign", ["campaignId"])
      .index("by_subscription", ["subscriptionId"]),

    communication_prefs: defineTable({
      userId: v.id("users"),
      inApp: v.boolean(),
      popup: v.boolean(),
      whatsapp: v.boolean(),
      email: v.boolean(),
      promotional: v.boolean(),
      /** Opaque random token used only for one-click email unsubscribe. */
      unsubscribeToken: v.string(),
      unsubscribedAt: v.optional(v.number()),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_token", ["unsubscribeToken"]),

    /** Reusable campaign messages, managed only by admins. */
    message_templates: defineTable({
      name: v.string(),
      category: v.union(
        v.literal("festival"),
        v.literal("announcement"),
        v.literal("health"),
        v.literal("offer"),
      ),
      title: v.string(),
      body: v.string(),
      imageUrl: v.optional(v.string()),
      createdBy: v.id("users"),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_createdAt", ["createdAt"])
      .index("by_category", ["category"]),

    /**
     * Admin action trail for campaigns. Deliberately stores no recipient
     * contact details or message bodies — only who did what and when.
     */
    campaign_audit_log: defineTable({
      campaignId: v.optional(v.id("message_campaigns")),
      campaignTitle: v.optional(v.string()),
      action: v.string(),
      actorId: v.id("users"),
      actorName: v.optional(v.string()),
      /** Short, sanitised description of the change. */
      detail: v.optional(v.string()),
      createdAt: v.number(),
    })
      .index("by_createdAt", ["createdAt"])
      .index("by_campaign", ["campaignId"]),

    /** Singleton messaging policy: quiet hours + promotional frequency cap. */
    communication_settings: defineTable({
      key: v.string(),
      quietHoursEnabled: v.boolean(),
      /** IST hours, 0–23. */
      quietStartHour: v.number(),
      quietEndHour: v.number(),
      maxPromotionalPerWeek: v.number(),
      updatedBy: v.optional(v.id("users")),
      updatedAt: v.number(),
    }).index("by_key", ["key"]),

    // Medicine refill reminders
    refill_reminders: defineTable({
      userId: v.id("users"),
      productId: v.id("products"),
      intervalDays: v.number(),       // days between reminders
      lastReminderAt: v.number(),     // timestamp of last reminder
      nextReminderAt: v.number(),     // timestamp when next reminder fires
      isActive: v.boolean(),
      notes: v.optional(v.string()),   // e.g. "Take after breakfast"
      // Audit trail of admin actions on this reminder
      adminActions: v.optional(v.array(v.object({
        action: v.string(),           // "paused", "resumed", "rescheduled", "cancelled"
        timestamp: v.number(),
        detail: v.optional(v.string()), // e.g. "Next reminder changed from 17 Sept to 20 Sept"
      }))),
      createdAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_active", ["userId", "isActive"])
      .index("by_next_reminder", ["nextReminderAt"]),

    // Customer prescriptions — uploaded documents for Rx medicines
    prescriptions: defineTable({
      userId: v.id("users"),
      /** Optional family member this prescription belongs to. */
      memberId: v.optional(v.id("family_members")),
      patientName: v.string(),
      doctorName: v.optional(v.string()),
      prescriptionDate: v.optional(v.number()),   // timestamp
      notes: v.optional(v.string()),
      // File storage — Convex file storage ID (private)
      fileId: v.string(),             // Convex storage file ID
      fileName: v.string(),
      fileType: v.string(),           // image/jpeg, image/png, application/pdf
      fileSize: v.number(),           // bytes
      // Review workflow
      status: prescriptionStatusValidator,
      reviewedBy: v.optional(v.id("users")),
      reviewedAt: v.optional(v.number()),
      adminNotes: v.optional(v.string()),
      rejectionReason: v.optional(v.string()),
      clarificationNote: v.optional(v.string()),
      // Audit trail — JSON array of status changes
      auditLog: v.optional(v.string()), // JSON stringified array
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_user_status", ["userId", "status"])
      .index("by_createdAt", ["createdAt"]),

    // ── Store / Delivery configuration (singleton) ──
    delivery_config: defineTable({
      storeName: v.string(),
      storeAddress: v.string(),
      storePhone: v.string(),
      storeWhatsApp: v.optional(v.string()),
      businessHours: v.string(),
      // Default delivery settings
      defaultDeliveryFee: v.number(),
      freeDeliveryThreshold: v.number(),
      minimumOrder: v.number(),
      estimatedDeliveryTime: v.string(),
      defaultCodAvailable: v.boolean(),
      // Per-pincode overrides
      pincodes: v.array(
        v.object({
          pincode: v.string(),
          area: v.string(),
          isActive: v.boolean(),
          deliveryFee: v.optional(v.number()),
          minimumOrder: v.optional(v.number()),
          estimatedDeliveryTime: v.optional(v.string()),
          codAvailable: v.optional(v.boolean()),
        })
      ),
      updatedAt: v.number(),
    }),

    // ── Live delivery tracking (GPS) ──
    // One row per delivery session. Coordinates are stored only while the
    // session is active; stopping or completing delivery clears them so a
    // delivery partner's location is never retained or shared afterwards.
    delivery_tracking: defineTable({
      orderId: v.id("orders"),
      deliveryBoyId: v.id("users"),
      active: v.boolean(),
      latitude: v.optional(v.number()),
      longitude: v.optional(v.number()),
      accuracy: v.optional(v.number()),
      heading: v.optional(v.number()),
      speed: v.optional(v.number()),
      startedAt: v.number(),
      lastLocationAt: v.optional(v.number()),
      stoppedAt: v.optional(v.number()),
      stopReason: v.optional(v.string()),
      updatedAt: v.number(),
    })
      .index("by_order", ["orderId"])
      .index("by_delivery_boy", ["deliveryBoyId"])
      .index("by_active", ["active"]),

    // ── WhatsApp Enquiries & Orders Tracking ──
    whatsapp_enquiries: defineTable({
      userId: v.optional(v.id("users")),
      type: v.union(v.literal("enquiry"), v.literal("order"), v.literal("cart"), v.literal("product")),
      customerName: v.optional(v.string()),
      customerPhone: v.optional(v.string()),
      message: v.string(),
      summary: v.string(),
      // For product-specific enquiries
      productId: v.optional(v.id("products")),
      productName: v.optional(v.string()),
      // For cart/order enquiries
      itemCount: v.optional(v.number()),
      totalAmount: v.optional(v.number()),
      // For availability tracking
      requestedQuantity: v.optional(v.number()),
      available: v.optional(v.boolean()),
      // Prescription handling
      prescriptionRequired: v.optional(v.boolean()),
      // Admin tracking
      viewed: v.boolean(),
      viewedAt: v.optional(v.number()),
      adminNotes: v.optional(v.string()),
      // WhatsApp Business API delivery tracking
      whatsappMessageId: v.optional(v.string()),
      deliveryStatus: v.optional(v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("delivered"),
        v.literal("read"),
        v.literal("failed"),
      )),
      deliveryError: v.optional(v.string()),
      retryCount: v.optional(v.number()),
      lastRetryAt: v.optional(v.number()),
      // Order confirmation tracking
      confirmedByAdmin: v.optional(v.boolean()),
      confirmedAt: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_type", ["type"])
      .index("by_createdAt", ["createdAt"])
      .index("by_viewed", ["viewed"])
      .index("by_deliveryStatus", ["deliveryStatus"]),

    // ── WhatsApp Conversational Flow ──
    // Tracks per-phone conversation state for the automated order flow
    whatsapp_conversations: defineTable({
      phone: v.string(),
      // Conversation state machine
      state: v.union(
        v.literal("new"),               // Initial state, no active conversation
        v.literal("medicine_requested"),  // Customer requested a medicine
        v.literal("availability_sent"),   // Availability message sent, waiting for response
        v.literal("awaiting_response"),   // Waiting for yes/no response
        v.literal("awaiting_address"),    // Waiting for delivery address
        v.literal("address_received"),    // Address received, waiting for quantity or confirmation
        v.literal("awaiting_quantity"),   // Waiting for quantity input
        v.literal("order_summary"),       // Order summary sent, waiting for final confirmation
        v.literal("add_more_medicines"),  // Customer can add more medicines
        v.literal("confirmed"),           // Customer confirmed, order created
        v.literal("declined"),            // Customer declined
        v.literal("expired"),             // Conversation timed out
        v.literal("unavailable"),         // Medicine was out of stock
      ),
      // Medicine context for current conversation
      productName: v.optional(v.string()),
      productId: v.optional(v.id("products")),
      requestedQuantity: v.optional(v.number()),
      available: v.optional(v.boolean()),
      price: v.optional(v.number()),
      prescriptionRequired: v.optional(v.boolean()),
      // Multiple medicines support (JSON stringified array)
      medicineList: v.optional(v.string()), // JSON: [{name, productId, qty, price, available, rxRequired}]
      // Delivery address
      deliveryAddress: v.optional(v.string()),
      deliveryAddressFull: v.optional(v.string()), // Full formatted address
      // Customer info
      customerName: v.optional(v.string()),
      userId: v.optional(v.id("users")),
      // Related enquiry ID
      enquiryId: v.optional(v.id("whatsapp_enquiries")),
      // Related order ID (set after confirmation)
      orderId: v.optional(v.id("orders")),
      // Message history count
      messageCount: v.number(),
      // Timestamps
      lastMessageAt: v.number(),
      createdAt: v.number(),
    })
      .index("by_phone", ["phone"])
      .index("by_phone_state", ["phone", "state"])
      .index("by_state", ["state"])
      .index("by_lastMessage", ["lastMessageAt"]),

    // ── Customer Testimonials / Store Reviews ──
    // General store-level reviews (not product-specific)
    testimonials: defineTable({
      userId: v.id("users"),
      displayName: v.string(),
      rating: v.number(),          // 1–5
      title: v.string(),
      message: v.string(),
      status: v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
      featured: v.boolean(),
      adminNotes: v.optional(v.string()),
      reviewedBy: v.optional(v.id("users")),
      reviewedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_status", ["status"])
      .index("by_featured", ["featured"])
      .index("by_user", ["userId"])
      .index("by_createdAt", ["createdAt"]),

    // ── Stock Availability Notifications ──
    // Tracks customers waiting for out-of-stock items
    availability_notifications: defineTable({
      userId: v.optional(v.id("users")),
      productId: v.id("products"),
      productName: v.string(),
      customerPhone: v.optional(v.string()),
      customerName: v.optional(v.string()),
      // Status
      status: v.union(
        v.literal("waiting"),
        v.literal("notified"),
        v.literal("expired"),
      ),
      notifiedAt: v.optional(v.number()),
      notificationMethod: v.optional(v.union(
        v.literal("whatsapp"),
        v.literal("sms"),
        v.literal("email"),
      )),
      /**
       * Real Web Push progress for this restock event. `status` only records
       * that the in-app record was created; this field tracks what the push
       * provider actually did: queued / accepted / failed /
       * invalid_subscription / no_device / skipped.
       */
      pushStatus: v.optional(v.string()),
      pushEventId: v.optional(v.id("push_events")),
      pushRequestedAt: v.optional(v.number()),
      pushCompletedAt: v.optional(v.number()),
      pushSentCount: v.optional(v.number()),
      pushFailedCount: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_product", ["productId"])
      .index("by_status", ["status"])
      .index("by_product_status", ["productId", "status"])
      .index("by_user", ["userId"])
      .index("by_user_product", ["userId", "productId"]),
    // Activity / Audit Log
    auditLogs: defineTable({
    action: v.string(),
    category: v.string(),
    item: v.string(),
    details: v.optional(v.string()),
    adminId: v.id("users"),
    adminName: v.optional(v.string()),
    timestamp: v.number(),
  })
    .index("by_timestamp", ["timestamp"])
    .index("by_admin", ["adminId"])
    .index("by_category", ["category"]),
    // ── Doctor Appointments System ──
    doctors: defineTable({
      name: v.string(),
      specialty: v.string(),
      qualification: v.optional(v.string()),
      experience: v.optional(v.string()),
      consultationFee: v.number(),
      profilePhoto: v.optional(v.string()),
      clinicName: v.optional(v.string()),
      clinicAddress: v.optional(v.string()),
      city: v.optional(v.string()),
      state: v.optional(v.string()),
      pincode: v.optional(v.string()),
      aboutDoctor: v.optional(v.string()),
      languagesSpoken: v.optional(v.array(v.string())),
      consultationType: v.optional(v.array(v.string())),
      availableDays: v.optional(v.array(v.string())),
      availableTimeFrom: v.optional(v.string()),
      availableTimeTo: v.optional(v.string()),
      appointmentDuration: v.optional(v.number()),
      maxPatientsPerSlot: v.optional(v.number()),
      contactPhone: v.optional(v.string()),
      contactEmail: v.optional(v.string()),
      isActive: v.boolean(),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_specialty", ["specialty"])
      .index("by_isActive", ["isActive"])
      .index("by_specialty_active", ["specialty", "isActive"])
      .index("by_createdAt", ["createdAt"]),

    doctor_appointments: defineTable({
      doctorId: v.id("doctors"),
      doctorName: v.string(),
      specialty: v.string(),
      clinicName: v.optional(v.string()),
      consultationFee: v.number(),
      userId: v.id("users"),
      customerName: v.string(),
      customerEmail: v.optional(v.string()),
      customerPhone: v.string(),
      appointmentDate: v.string(),
      appointmentTime: v.string(),
      consultationType: v.optional(v.string()),
      bookingDate: v.number(),
      status: v.union(
        v.literal("pending"),
        v.literal("confirmed"),
        v.literal("completed"),
        v.literal("cancelled"),
      ),
      paymentStatus: v.optional(v.union(
        v.literal("pending"),
        v.literal("paid"),
        v.literal("failed"),
        v.literal("refunded"),
      )),
      notes: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_doctor", ["doctorId"])
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_doctor_date", ["doctorId", "appointmentDate"])
      .index("by_createdAt", ["createdAt"]),

    // ── Lab Tests ──
    lab_tests: defineTable({
      categorySlug: v.string(),
      categoryName: v.string(),
      name: v.string(),
      type: v.union(v.literal("single"), v.literal("package")),
      description: v.string(),
      detailedDescription: v.optional(v.string()),
      includedTestIds: v.array(v.string()),
      includedTestCount: v.number(),
      originalPrice: v.number(),
      discountedPrice: v.number(),
      discountPercentage: v.number(),
      reportTime: v.optional(v.string()),
      sampleType: v.optional(v.string()),
      fastingRequired: v.optional(v.boolean()),
      homeCollectionAvailable: v.optional(v.boolean()),
      serviceArea: v.optional(v.string()),
      promotionalBadges: v.array(v.string()),
      promotionalText: v.optional(v.string()),
      bestPriceEver: v.optional(v.boolean()),
      reportGuaranteeHours: v.optional(v.number()),
      active: v.boolean(),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_category", ["categorySlug"])
      .index("by_active", ["active"])
      .index("by_type", ["type"])
      .index("by_createdAt", ["createdAt"]),

    // ── Lab Test Bookings ──
    lab_bookings: defineTable({
      userId: v.id("users"),
      customerName: v.string(),
      customerPhone: v.string(),
      customerEmail: v.string(),
      testId: v.id("lab_tests"),
      testName: v.string(),
      testType: v.union(v.literal("single"), v.literal("package")),
      categorySlug: v.string(),
      categoryName: v.string(),
      includedTests: v.array(v.string()),
      originalPrice: v.number(),
      discountedPrice: v.number(),
      finalAmount: v.number(),
      collectionDate: v.string(),
      timeSlot: v.string(),
      collectionType: v.string(),
      address: v.string(),
      pincode: v.string(),
      sampleType: v.optional(v.string()),
      fastingRequired: v.optional(v.boolean()),
      bookingStatus: v.union(
        v.literal("pending"),
        v.literal("confirmed"),
        v.literal("sample_collection_scheduled"),
        v.literal("sample_collected"),
        v.literal("report_ready"),
        v.literal("completed"),
        v.literal("cancelled"),
      ),
      paymentStatus: v.union(
        v.literal("pending"),
        v.literal("paid"),
        v.literal("failed"),
        v.literal("refunded"),
      ),
      notes: v.optional(v.string()),
      // Payment tracking
      razorpayOrderId: v.optional(v.string()),
      razorpayPaymentId: v.optional(v.string()),
      // Report management
      reportStatus: v.optional(v.union(
        v.literal("pending"),
        v.literal("processing"),
        v.literal("ready"),
      )),
      reportFileId: v.optional(v.string()),
      reportFileName: v.optional(v.string()),
      reportUploadedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_test", ["testId"])
      .index("by_status", ["bookingStatus"])
      .index("by_createdAt", ["createdAt"]),

    // ── Regular Medicines (for Medicine Refill feature) ──
    regular_medicines: defineTable({
      userId: v.id("users"),
      productId: v.id("products"),
      // Customer-provided quantity preference
      suggestedQuantity: v.number(),
      // Optional notes from customer
      notes: v.optional(v.string()),
      // Source: 'manual' = customer saved, 'auto' = derived from order history
      source: v.union(v.literal("manual"), v.literal("auto")),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_product", ["userId", "productId"]),

    // ── Refill Requests (customer-initiated refill to cart) ──
    refill_requests: defineTable({
      userId: v.id("users"),
      // Medicines in this refill request
      medicines: v.array(
        v.object({
          productId: v.id("products"),
          productName: v.string(),
          quantity: v.number(),
          unitPrice: v.number(),
          prescriptionRequired: v.boolean(),
          available: v.boolean(),
        })
      ),
      totalAmount: v.number(),
      // Status: scheduled, due_soon, pending_verification, confirmed, processed, completed
      status: v.union(
        v.literal("scheduled"),
        v.literal("due_soon"),
        v.literal("pending_verification"),
        v.literal("confirmed"),
        v.literal("processed"),
        v.literal("completed"),
      ),
      // Optional linked reminder
      reminderId: v.optional(v.id("refill_reminders")),
      // Admin notes
      adminNotes: v.optional(v.string()),
      // If linked to an order after checkout
      orderId: v.optional(v.id("orders")),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_user_status", ["userId", "status"])
      .index("by_createdAt", ["createdAt"]),

    // Store settings
    storeSettings: defineTable({
    storeName: v.string(),
    storeEmail: v.string(),
    storePhone: v.string(),
    storeAddress: v.string(),
    storeHours: v.string(),
    currency: v.string(),
    taxRate: v.number(),
    minOrderAmount: v.number(),
    deliveryFee: v.number(),
    freeDeliveryAbove: v.number(),
    whatsappNumber: v.string(),
    /**
     * Dedicated pharmacist line used by "Call Pharmacist". Optional: when it is
     * not configured the store phone is used, and if that is empty too the UI
     * says so instead of inventing a number.
     */
    pharmacistPhone: v.optional(v.string()),
    updatedBy: v.optional(v.id("users")),
    updatedAt: v.number(),
  }),

    // ── Pill Reminders (customer-owned medication schedule) ──
    // One row per medicine the customer chose to be reminded about. The
    // schedule is entered by the customer from their prescription — the app
    // never infers a medicine, dose or frequency.
    pill_reminders: defineTable({
      userId: v.id("users"),
      /** Optional family member this reminder is for (absent = the account holder). */
      memberId: v.optional(v.id("family_members")),
      medicineName: v.string(),
      /** Doctor-prescribed schedule as the customer typed it, e.g. "1 tablet after breakfast". */
      doctorSchedule: v.optional(v.string()),
      /** Local reminder times, "HH:MM" 24-hour, at most 6 per day. */
      times: v.array(v.string()),
      /** First day the schedule is active (local midnight, epoch ms). */
      startDate: v.number(),
      /** Optional last day (local midnight, epoch ms); absent = ongoing. */
      endDate: v.optional(v.number()),
      /** The customer's own UTC offset in minutes, so slots fire at their local time. */
      timezoneOffsetMinutes: v.number(),
      isActive: v.boolean(),
      notes: v.optional(v.string()),
      /** Epoch ms of the last dose slot a website notification was created for. */
      lastNotifiedSlot: v.optional(v.number()),
      /** Selected built-in ringtone id (see pillRingtoneCore). */
      ringtoneId: v.optional(v.string()),
      /** Customer-uploaded audio, stored in Convex file storage. */
      ringtoneAudioFileId: v.optional(v.id("_storage")),
      ringtoneAudioFileName: v.optional(v.string()),
      ringtoneAudioMimeType: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_active", ["userId", "isActive"])
      .index("by_isActive", ["isActive"]),

    // Taken / Skipped history for a pill reminder, one row per scheduled slot.
    pill_reminder_events: defineTable({
      userId: v.id("users"),
      reminderId: v.id("pill_reminders"),
      /** The exact scheduled dose time this action refers to (epoch ms). */
      scheduledFor: v.number(),
      status: v.union(v.literal("taken"), v.literal("skipped")),
      recordedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_recorded", ["userId", "recordedAt"])
      .index("by_reminder", ["reminderId"])
      .index("by_reminder_slot", ["reminderId", "scheduledFor"]),

    // Snoozed doses. A snooze never replaces the original Taken/Skipped
    // history: it only asks the same shared push pipeline for another alert at
    // a later absolute time. `status` keeps it idempotent when both the exact
    // scheduler and the cron safety net fire.
    pill_reminder_snoozes: defineTable({
      userId: v.id("users"),
      reminderId: v.id("pill_reminders"),
      /** The original dose slot this snooze belongs to (epoch ms). */
      originalSlot: v.number(),
      /** Absolute time the next alert should fire (epoch ms). */
      snoozedUntil: v.number(),
      status: v.union(
        v.literal("pending"),
        v.literal("fired"),
        v.literal("cancelled"),
      ),
      minutes: v.number(),
      createdAt: v.number(),
      firedAt: v.optional(v.number()),
    })
      .index("by_user", ["userId"])
      .index("by_reminder", ["reminderId"])
      .index("by_reminder_slot", ["reminderId", "originalSlot"])
      .index("by_status_until", ["status", "snoozedUntil"]),

    // ── Proactive Refill Suggestions (customer-confirmed) ──
    // Additive companion to `refill_reminders`: a suggestion never replaces or
    // edits the existing manual reminder. One row per customer + product.
    refill_suggestions: defineTable({
      userId: v.id("users"),
      productId: v.id("products"),
      status: v.union(
        v.literal("enabled"),
        v.literal("dismissed"),
        v.literal("completed"),
      ),
      /** Customer-confirmed repeat interval in days (either this or expectedDate). */
      intervalDays: v.optional(v.number()),
      /** Customer-confirmed next refill date (epoch ms). */
      expectedDate: v.optional(v.number()),
      /** When the next website notification becomes due. */
      nextReminderAt: v.optional(v.number()),
      /** Epoch ms of the last notification created for this suggestion. */
      lastNotifiedAt: v.optional(v.number()),
      /** Last time this product appeared in an eligible order (epoch ms). */
      lastOrderAt: v.number(),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_user_product", ["userId", "productId"])
      .index("by_status_next", ["status", "nextReminderAt"]),

    // ── Homepage / promotion discount engine (admin-owned, one row) ──
    // The engine resolves ONE rule per product (never combined, so a product
    // can never be discounted twice), in this precedence:
    //   product override > explicit price > category rule > selected promotion.
    // `discountPercent` is the configured promotion percent and applies ONLY
    // to products the rule is assigned to: `manualProductIds` (the admin's
    // explicit selection, which is also the homepage section) plus — when
    // opted in — products created after `autoEligibleFrom` (0/absent = OFF,
    // the default). A product is never eligible merely for being active.
    // `excludedProductIds` wins outright; `productOverrides` and
    // `categoryRules` are scoped rules of their own.
    // `isActive` + `startsAt`/`endsAt` gate rule-driven pricing (window);
    // explicit per-product overrides and admin-set selling prices survive
    // a rule change or window closure untouched.
    discountHighlights: defineTable({
      /** Whole percent, 1–99 — the configured promotion discount. */
      discountPercent: v.number(),
      /** Master switch for rule-driven pricing (legacy rows: treated as on). */
      isActive: v.optional(v.boolean()),
      /** Optional promotion window start/end (epoch ms). */
      startsAt: v.optional(v.number()),
      endsAt: v.optional(v.number()),
      /** Products the admin explicitly selected for the configured percent. */
      manualProductIds: v.array(v.id("products")),
      /**
       * Auto-eligibility for products added after this instant (epoch ms):
       * 0/absent = OFF (the default). Never enrols pre-existing products and
       * never applies the percent to unselected active products.
       */
      autoEligibleFrom: v.optional(v.number()),
      /** Products excluded from all automatic discounts + the section. */
      excludedProductIds: v.optional(v.array(v.id("products"))),
      /** Product-specific rule, highest active precedence. */
      productOverrides: v.optional(v.array(v.object({
        productId: v.id("products"),
        discountPercent: v.number(),
      }))),
      /** Category-scoped rule, between override and global default. */
      categoryRules: v.optional(v.array(v.object({
        categoryId: v.id("categories"),
        discountPercent: v.number(),
      }))),
      updatedBy: v.optional(v.id("users")),
      updatedAt: v.number(),
    }),

    // ── AI Chatbot Conversations ──
    chatbot_conversations: defineTable({
      userId: v.id("users"),
      title: v.optional(v.string()),
      lastMessageAt: v.number(),
      messageCount: v.number(),
      // Sentiment / handoff tracking
      sentiment: v.optional(v.union(
        v.literal("positive"),
        v.literal("neutral"),
        v.literal("frustrated"),
      )),
      handoffRequested: v.boolean(),
      handoffReason: v.optional(v.string()),
      language: v.optional(v.string()), // "en", "hi", "mr", "hinglish"
      createdAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_lastMessage", ["lastMessageAt"])
      .index("by_handoff", ["handoffRequested"]),

    // ── AI Chatbot Messages ──
    chatbot_messages: defineTable({
      conversationId: v.id("chatbot_conversations"),
      userId: v.id("users"),
      role: v.union(
        v.literal("user"),
        v.literal("assistant"),
        v.literal("system"),
      ),
      content: v.string(),
      // Intent classification
      intent: v.optional(v.string()), // "product_search", "order_tracking", "refill", "navigation", "medical_question", "complaint", "general"
      // Product context if relevant
      productIds: v.optional(v.array(v.id("products"))),
      // Order context if relevant
      orderIds: v.optional(v.array(v.id("orders"))),
      // Attached files (images/PDFs) — stored via Convex file storage
      attachments: v.optional(
        v.array(
          v.object({
            fileId: v.string(),
            fileName: v.string(),
            fileType: v.string(),
            fileSize: v.number(),
          })
        )
      ),
      // Language preference snapshot for this message
      language: v.optional(v.string()),
      // Result data of tool calls the assistant made for this reply (for rich UI cards)
      toolData: v.optional(
        v.object({
          products: v.optional(
            v.array(
              v.object({
                productId: v.id("products"),
                name: v.string(),
                slug: v.string(),
                price: v.number(),
                discountPrice: v.optional(v.number()),
                stockQuantity: v.number(),
                imageUrl: v.optional(v.string()),
                manufacturer: v.optional(v.string()),
                packSize: v.optional(v.string()),
                prescriptionRequired: v.optional(v.boolean()),
              })
            )
          ),
          orders: v.optional(
            v.array(
              v.object({
                orderId: v.id("orders"),
                invoiceNumber: v.optional(v.string()),
                status: v.string(),
                totalAmount: v.number(),
                itemsSummary: v.optional(v.string()),
                createdAt: v.number(),
              })
            )
          ),
          appointments: v.optional(
            v.array(
              v.object({
                doctorId: v.id("doctors"),
                doctorName: v.string(),
                specialty: v.string(),
                consultationFee: v.number(),
                city: v.optional(v.string()),
                experience: v.optional(v.string()),
              })
            )
          ),
          labTests: v.optional(
            v.array(
              v.object({
                testId: v.id("lab_tests"),
                name: v.string(),
                discountedPrice: v.number(),
                originalPrice: v.number(),
                reportTime: v.optional(v.string()),
                sampleType: v.optional(v.string()),
              })
            )
          ),
        })
      ),
      // Response metadata
      responseTimeMs: v.optional(v.number()),
      handoffTriggered: v.optional(v.boolean()),
      createdAt: v.number(),
    })
      .index("by_conversation", ["conversationId"])
      .index("by_user", ["userId"])  
      .index("by_createdAt", ["createdAt"]),

    // ── Support Tickets (customer requests routed to the pharmacy team) ──
    support_tickets: defineTable({
      userId: v.id("users"),
      conversationId: v.optional(v.id("chatbot_conversations")),
      subject: v.string(),
      description: v.string(),
      category: v.union(
        v.literal("complaint"),
        v.literal("refund"),
        v.literal("order_issue"),
        v.literal("medical_consultation"),
        v.literal("other"),
      ),
      status: v.union(
        v.literal("open"),
        v.literal("in_progress"),
        v.literal("resolved"),
        v.literal("closed"),
      ),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_createdAt", ["createdAt"]),

    // ── Promotional Campaigns (homepage carousel) ──
    campaigns: defineTable({
      title: v.string(),
      subtitle: v.optional(v.string()),
      bannerImage: v.optional(v.string()),
      desktopBannerImage: v.optional(v.string()),
      mobileBannerImage: v.optional(v.string()),
      imageSource: v.union(
        v.literal("upload"),
        v.literal("url"),
        v.literal("generated"),
        v.literal("none")
      ),
      ctaText: v.optional(v.string()),
      ctaDestination: v.optional(v.string()),
      targetType: v.union(
        v.literal("category"),
        v.literal("product"),
        v.literal("page"),
        v.literal("external"),
        v.literal("none"),
      ),
      targetId: v.optional(v.string()),
      startDate: v.number(),
      endDate: v.number(),
      isActive: v.boolean(),
      priority: v.number(),
      createdAt: v.number(),
      updatedAt: v.number(),
      // Public image URL for the primary banner (set from upload, URL, or generation)
      publicUrl: v.optional(v.string()),
      // Offer display metadata (display only — does not affect checkout pricing)
      offerType: v.optional(
        v.union(
          v.literal("none"),
          v.literal("percentage"),
          v.literal("fixed")
        )
      ),
      offerValue: v.optional(v.number()),
      offerText: v.optional(v.string()),
    })
      .index("by_active_dates", ["isActive", "startDate", "endDate"])
      .index("by_priority", ["priority"]),
    // ── Admin Chatbot Analytics ──
    chatbot_analytics: defineTable({
      date: v.string(), // "YYYY-MM-DD"
      totalConversations: v.number(),
      totalMessages: v.number(),
      handoffCount: v.number(),
      topIntents: v.array(v.object({
        intent: v.string(),
        count: v.number(),
      })),
      avgResponseTimeMs: v.number(),
      humanHandoffPercentage: v.number(),
      mostSearchedProducts: v.array(v.object({
        productName: v.string(),
        searchCount: v.number(),
      })),
      unavailableSearches: v.array(v.object({
        productName: v.string(),
        searchCount: v.number(),
      })),
    })
      .index("by_date", ["date"]),

    // ── Referral programme ──
    // One row per (referrer, referred customer) relationship. The status moves
    // PENDING → QUALIFIED → ON_HOLD → REWARDED (or CANCELLED / REVERSED /
    // BLOCKED) and drives whether a wallet reward is owed. A referred customer
    // has at most one referral record, so a reward can never be earned twice
    // from them, and the record is never deleted.
    //
    // Every field below the original set is optional: referrals stored before
    // the risk/hold lifecycle existed keep resolving to their old behaviour.
    referrals: defineTable({
      /** The referrer's shareable code at the moment of attribution. */
      referralCode: v.string(),
      referrerId: v.id("users"),
      referredCustomerId: v.id("users"),
      status: v.union(
        v.literal("PENDING"),
        v.literal("QUALIFIED"),
        v.literal("ON_HOLD"),
        v.literal("REWARDED"),
        v.literal("CANCELLED"),
        v.literal("REVERSED"),
        v.literal("BLOCKED"),
      ),
      /** The referred customer's first eligible delivered order. */
      qualifyingOrderId: v.optional(v.id("orders")),
      /** Net merchandise value of that order, after discounts. */
      qualifyingOrderAmount: v.optional(v.number()),
      rewardAmount: v.optional(v.number()),
      rewardTransactionId: v.optional(v.id("walletTransactions")),
      reversalTransactionId: v.optional(v.id("walletTransactions")),
      rewardedAt: v.optional(v.number()),
      cancelledAt: v.optional(v.number()),
      reversedAt: v.optional(v.number()),

      // ── Risk assessment (added after the first release) ──
      /** Absent on referrals created before risk scoring; treated as LOW. */
      riskLevel: v.optional(v.union(
        v.literal("LOW"),
        v.literal("MEDIUM"),
        v.literal("HIGH"),
      )),
      riskScore: v.optional(v.number()),
      /** Neutral admin-facing explanations for the score. */
      riskReasons: v.optional(v.array(v.string())),
      riskCheckedAt: v.optional(v.number()),

      // ── Qualification + hold timeline ──
      /** The referred customer's first order of any kind, for context. */
      firstOrderId: v.optional(v.id("orders")),
      firstOrderAmount: v.optional(v.number()),
      firstOrderAt: v.optional(v.number()),
      /** When the qualifying order reached DELIVERED. */
      deliveredAt: v.optional(v.number()),
      /** Post-delivery protection window; reward releases at/after this time. */
      holdUntil: v.optional(v.number()),
      heldAt: v.optional(v.number()),
      holdReason: v.optional(v.string()),
      releasedAt: v.optional(v.number()),

      // ── Admin decisions ──
      reviewedBy: v.optional(v.id("users")),
      reviewedAt: v.optional(v.number()),
      reviewNote: v.optional(v.string()),
      blockedReason: v.optional(v.string()),

      /** When the issued reward stops being usable (0/absence = never). */
      rewardExpiresAt: v.optional(v.number()),
      /** Wallet credit lot created for this reward, when it is expirable. */
      rewardCreditId: v.optional(v.id("walletCredits")),

      // ── Truthful reversal accounting ──
      /** Amount actually clawed back so far. */
      reversedAmount: v.optional(v.number()),
      /** Reward value that could not be recovered yet (already spent). */
      reversalOutstanding: v.optional(v.number()),
      recoveryTransactionId: v.optional(v.id("walletTransactions")),

      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_referralCode", ["referralCode"])
      .index("by_referrer", ["referrerId"])
      .index("by_referred", ["referredCustomerId"])
      .index("by_qualifyingOrder", ["qualifyingOrderId"])
      .index("by_referrer_status", ["referrerId", "status"])
      .index("by_status", ["status"])
      .index("by_riskLevel", ["riskLevel"])
      .index("by_createdAt", ["createdAt"]),

    // ── Wallet account (running balance per customer) ──
    // The balance is a cached projection of the immutable walletTransactions
    // ledger; every change goes through the server ledger helper so it can
    // never be edited from the client.
    walletAccounts: defineTable({
      customerId: v.id("users"),
      balance: v.number(),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_customer", ["customerId"]),

    // ── Immutable wallet ledger ──
    // Append-only. Completed transactions are never deleted; corrections are
    // posted as new transactions (WALLET_REFUND / REWARD_REVERSAL).
    walletTransactions: defineTable({
      transactionId: v.string(),
      customerId: v.id("users"),
      type: v.union(
        v.literal("REFERRAL_REWARD"),
        v.literal("WALLET_USAGE"),
        v.literal("WALLET_REFUND"),
        v.literal("ADMIN_CREDIT"),
        v.literal("ADMIN_DEBIT"),
        v.literal("REWARD_REVERSAL"),
        v.literal("REWARD_RECOVERY"),
        v.literal("REWARD_EXPIRY"),
      ),
      /** Always a positive magnitude; direction says which way it moved. */
      amount: v.number(),
      direction: v.union(v.literal("credit"), v.literal("debit")),
      reason: v.string(),
      referenceType: v.optional(v.string()),
      referenceId: v.optional(v.string()),
      status: v.union(
        v.literal("completed"),
        v.literal("reserved"),
        v.literal("released"),
        v.literal("reversed"),
      ),
      balanceAfter: v.number(),
      /**
       * Temporary hold bookkeeping. A `reserved` WALLET_USAGE row is a hold, not
       * a completed spend: `holdUntil` lets an abandoned checkout be swept back
       * to the customer, and `settledAt` records when payment made it final.
       */
      holdUntil: v.optional(v.number()),
      reservedAt: v.optional(v.number()),
      settledAt: v.optional(v.number()),
      releasedAt: v.optional(v.number()),
      metadata: v.optional(v.string()),
      createdBy: v.optional(v.id("users")),
      createdAt: v.number(),
    })
      .index("by_customer", ["customerId"])
      .index("by_customer_created", ["customerId", "createdAt"])
      .index("by_reference", ["referenceId"])
      .index("by_type", ["type"])
      .index("by_customer_reference", ["customerId", "referenceId"]),

    // ── Expirable wallet credits ──
    // Each referral reward (or manual credit, when configured) is tracked as a
    // lot with its own issue date, expiry date and remaining usable amount, so
    // expiring value can be spent first and can never be silently resurrected.
    walletCredits: defineTable({
      customerId: v.id("users"),
      sourceType: v.union(
        v.literal("REFERRAL_REWARD"),
        v.literal("ADMIN_CREDIT"),
        v.literal("WALLET_REFUND"),
      ),
      /** Idempotency key for the credit: e.g. the referral document id. */
      sourceId: v.string(),
      /** The ledger transaction that originally created this value. */
      transactionId: v.id("walletTransactions"),
      originalAmount: v.number(),
      /** Value still spendable; reduced by spends and by expiry sweeps. */
      remainingAmount: v.number(),
      issuedAt: v.number(),
      /** Absent/null = this credit never expires. */
      expiresAt: v.optional(v.number()),
      /** Set once the remaining value has been swept out as expired. */
      expiredAt: v.optional(v.number()),
      createdAt: v.number(),
    })
      .index("by_customer", ["customerId"])
      .index("by_source", ["sourceType", "sourceId"]),

    // ── Family Health ──
    // One row per family member owned by a customer account. Health data is
    // scoped by both ownerId and memberId so members are strictly isolated.
    family_members: defineTable({
      ownerId: v.id("users"),
      name: v.string(),
      relationship: v.union(
        v.literal("self"),
        v.literal("father"),
        v.literal("mother"),
        v.literal("child"),
        v.literal("spouse"),
        v.literal("other"),
      ),
      dateOfBirth: v.optional(v.number()),
      gender: v.optional(v.union(v.literal("male"), v.literal("female"), v.literal("other"))),
      bloodGroup: v.optional(v.string()),
      phone: v.optional(v.string()),
      notes: v.optional(v.string()),
      /** Optional profile photo stored in private Convex storage. */
      photoFileId: v.optional(v.string()),
      photoFileName: v.optional(v.string()),
      photoFileType: v.optional(v.string()),
      photoUpdatedAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_owner", ["ownerId"]),

    // Customer-entered health readings. Never exposed to admin lists.
    health_readings: defineTable({
      ownerId: v.id("users"),
      memberId: v.id("family_members"),
      typeKey: v.string(),
      value: v.number(),
      secondaryValue: v.optional(v.number()),
      unit: v.string(),
      /**
       * Measurement context where one is clinically relevant, e.g. fasting /
       * post-meal / random for glucose. Absent for measurements that do not
       * need it. Comparisons only ever pair the same context.
       */
      context: v.optional(v.string()),
      recordedAt: v.number(),
      notes: v.optional(v.string()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_member", ["memberId", "recordedAt"])
      .index("by_owner", ["ownerId"]),

    // Private health reports (files in private Convex storage).
    health_reports: defineTable({
      ownerId: v.id("users"),
      memberId: v.id("family_members"),
      title: v.string(),
      fileId: v.string(),
      fileName: v.string(),
      fileType: v.string(),
      fileSize: v.number(),
      recordedAt: v.number(),
      createdAt: v.number(),
    })
      .index("by_member", ["memberId", "createdAt"])
      .index("by_owner", ["ownerId"]),

    // Admin-configurable Health Tracker availability, measurement types and
    // educational content. One singleton row; absent = defaults.
    health_tracker_settings: defineTable({
      enabled: v.boolean(),
      familyHealthEnabled: v.optional(v.boolean()),
      measurementTypes: v.array(
        v.object({
          key: v.string(),
          label: v.string(),
          unit: v.string(),
          secondaryLabel: v.optional(v.string()),
          secondaryUnit: v.optional(v.string()),
          min: v.number(),
          max: v.number(),
          /** Absent = active, for backward compatibility with old settings. */
          isActive: v.optional(v.boolean()),
        }),
      ),
      educationalContent: v.string(),
      updatedBy: v.optional(v.id("users")),
      updatedAt: v.number(),
    }),

    // ── Membership ──
    membership_plans: defineTable({
      name: v.string(),
      description: v.string(),
      price: v.number(),
      durationDays: v.number(),
      benefits: v.array(v.string()),
      /** Informational restriction labels configured by the admin. */
      restrictions: v.array(v.string()),
      isActive: v.boolean(),
      sortOrder: v.number(),
      highlight: v.optional(v.boolean()),
      createdAt: v.number(),
      updatedAt: v.number(),
    }).index("by_active", ["isActive"]),

    // One row per purchase attempt. Paid rows start pending and are activated
    // only by a verified Razorpay payment; free plans activate immediately.
    membership_purchases: defineTable({
      userId: v.id("users"),
      planId: v.id("membership_plans"),
      planName: v.string(),
      amount: v.number(),
      durationDays: v.number(),
      status: v.union(v.literal("pending"), v.literal("active"), v.literal("failed")),
      paymentMethod: v.union(v.literal("free"), v.literal("razorpay")),
      razorpayOrderId: v.optional(v.string()),
      razorpayPaymentId: v.optional(v.string()),
      razorpaySignature: v.optional(v.string()),
      startedAt: v.optional(v.number()),
      expiresAt: v.optional(v.number()),
      createdAt: v.number(),
      updatedAt: v.number(),
    })
      .index("by_user", ["userId"])
      .index("by_status", ["status"])
      .index("by_plan", ["planId"]),

    // ── Language / localisation ──
    app_languages: defineTable({
      code: v.string(),
      label: v.string(),
      nativeLabel: v.string(),
      isActive: v.boolean(),
      sortOrder: v.number(),
      updatedBy: v.optional(v.id("users")),
      updatedAt: v.number(),
    }).index("by_code", ["code"]),

    app_translations: defineTable({
      languageCode: v.string(),
      key: v.string(),
      value: v.string(),
      updatedAt: v.number(),
    }).index("by_language_key", ["languageCode", "key"]),

    // ── Referral / wallet settings (singleton) ──
    referralSettings: defineTable({
      rewardAmount: v.number(),
      minQualifyingOrder: v.number(),
      maxWalletUsagePercent: v.number(),
      /** 0 = rewards never expire (the current default). */
      rewardExpiryDays: v.number(),
      /** Days a delivered reward waits before release. 0 = instant. */
      rewardHoldDays: v.optional(v.number()),
      /** Referrals per referrer per 30-day window. 0 = unlimited. */
      maxReferralsPerMonth: v.optional(v.number()),
      /** Release MEDIUM-risk referrals automatically once the hold elapses. */
      autoReleaseMediumRisk: v.optional(v.boolean()),
      updatedBy: v.optional(v.id("users")),
      updatedAt: v.number(),
    }),
  },
  {
    schemaValidation: false,
  }
);

export default schema;
