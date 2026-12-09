import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useAuth } from "@/context/AuthContext";
import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  MapPin,
  FileText,
  CheckCircle2,
  CreditCard,
  Truck,
  Pill,
  ShieldCheck,
  Loader2,
  PlusCircle,
  AlertTriangle,
  IndianRupee,
  MessageCircle,
  Check,
  Lock,
  Tag,
  X,
  Wallet,
  Upload,
  Users,
} from "lucide-react";
import { usePrescriptionUpload } from "@/hooks/usePrescriptionUpload";
import { Checkbox } from "@/components/ui/checkbox";
import { computeMaxWalletUsage } from "@/convex/referralWalletCore";
import { formatCurrency } from "@/lib/auth-utils";
import { geocodeAddress } from "@/lib/geocode";
import { computeDeliveryFee } from "@/lib/deliveryFee";
import { toast } from "sonner";
import { openStoreWhatsApp } from "@/lib/whatsappConfig";
import { loadRazorpayScript } from "@/lib/razorpay";
import { parseKitSelection } from "@/lib/healthKitQuote";
import { CheckCircle2 as CheckCircle, XCircle } from "lucide-react";
import type { RazorpayResponse } from "@/types/global";

const STEPS = [
  { id: "address", label: "Address", icon: MapPin },
  { id: "prescription", label: "Prescription", icon: FileText },
  { id: "summary", label: "Summary", icon: CheckCircle2 },
  { id: "payment", label: "Payment", icon: CreditCard },
];

function addressToString(addr: any): string {
  const parts = [
    addr.fullName,
    addr.houseFlat,
    addr.building,
    addr.street,
    addr.area,
    addr.city,
    addr.state,
    addr.pincode,
  ].filter(Boolean);
  return parts.join(", ");
}

export default function Checkout() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [step, setStep] = useState(0);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [selectedFamilyMemberId, setSelectedFamilyMemberId] = useState<string>("");
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState<string | null>(null);
  const [showRxUpload, setShowRxUpload] = useState(false);
  const [rxFile, setRxFile] = useState<File | null>(null);
  const [rxPatient, setRxPatient] = useState("");
  const [rxDoctor, setRxDoctor] = useState("");
  const [rxDate, setRxDate] = useState("");
  const rxFileInputRef = useRef<HTMLInputElement>(null);
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "online">("cod");
  const [useWallet, setUseWallet] = useState(false);
  const [notes, setNotes] = useState("");
  const [placing, setPlacing] = useState(false);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  // `couponCode` is what the customer is typing; `appliedCode` is the coupon
  // they explicitly chose. The live discount is always re-derived from the
  // server's evaluation below, so it follows cart changes instead of a stale
  // snapshot — and the server recomputes it again during order creation.
  const [appliedCode, setAppliedCode] = useState<string | null>(null);

  const [searchParams] = useSearchParams();
  const buyNowProductId = searchParams.get("buyNow");
  const isBuyNow = !!buyNowProductId;

  const buyNowProduct = useQuery(
    api.products.getById,
    isBuyNow && buyNowProductId ? { productId: buyNowProductId as any } : "skip"
  );
  const buyNowKitSelection = useMemo(
    () => parseKitSelection(searchParams.get("kitSelection")),
    [searchParams],
  );
  const buyNowKitQuote = useQuery(
    api.healthKits.getQuote,
    isBuyNow && buyNowProductId
      ? {
          productId: buyNowProductId as any,
          ...(buyNowKitSelection.length > 0
            ? { selection: buyNowKitSelection.map((line) => ({ ...line, productId: line.productId as any })) }
            : {}),
        }
      : "skip",
  );
  const buyNowQuantity = useMemo(() => {
    const requested = Number(searchParams.get("qty") || 1);
    const safe = Number.isInteger(requested) && requested > 0 ? requested : 1;
    const max = buyNowKitQuote?.quote.available
      ? Math.max(1, buyNowKitQuote.quote.maxQuantity)
      : safe;
    return Math.min(safe, max);
  }, [searchParams, buyNowKitQuote]);

  const cartItemsRaw = useQuery(api.cart.list);
  // In buyNow mode, create a synthetic cart item from the product. A kit's
  // price comes from the server quote for the exact selected composition.
  const cartItems = useMemo(() => {
    if (isBuyNow && buyNowProduct) {
      const quote = buyNowKitQuote?.quote;
      const product = quote
        ? {
            ...buyNowProduct,
            price: quote.selectedMrp,
            discountPrice:
              quote.customizedPrice < quote.selectedMrp ? quote.customizedPrice : undefined,
            stockQuantity: quote.maxQuantity,
          }
        : buyNowProduct;
      return [{
        _id: "buynow" as any,
        productId: buyNowProduct._id,
        quantity: buyNowQuantity,
        product,
        kitQuote: quote ?? null,
      }];
    }
    return cartItemsRaw;
  }, [isBuyNow, buyNowProduct, buyNowKitQuote, buyNowQuantity, cartItemsRaw]);

  const addresses = useQuery(api.addresses.list);
  const familyMembers = useQuery(api.familyHealth.list);
  // Server-evaluated reuse rules: ownership, pharmacist approval, 180-day
  // validity and the medicines the prescription was approved for.
  const prescriptions = useQuery(
    api.prescriptions.forCheckout,
    isBuyNow && buyNowProductId ? { productId: buyNowProductId as any } : {},
  );
  const { uploading: rxUploading, uploadPrescription } = usePrescriptionUpload();
  const validateRx = useQuery(api.prescriptionValidation.validateCartPrescription);
  const createOrder = useMutation(api.orders.create);
  const createDirectOrder = useMutation(api.orders.createDirectOrder);
  const createRazorpayOrder = useAction(api.razorpayActions.createOrder);
  const verifyPayment = useAction(api.razorpayActions.verifyPayment);
  const getRazorpayKeyId = useAction(api.razorpayActions.getKeyId);
  const markPaymentFailed = useMutation(api.razorpay.markPaymentFailed);
  const deliveryConfig = useQuery(api.deliveryConfig.getPublic);
  const walletBalance = useQuery(api.referralWallet.getWalletBalance);
  const walletSettings = useQuery(api.referralWallet.getWalletSettings);

  // Chosen delivery address — feeds the fee calculation below (the server
  // extracts the pincode from the same address string at order time).
  const selectedAddress = addresses?.find((a: any) => a._id === selectedAddressId);

  // Calculate totals (product-level discounts only — coupons are applied
  // below, on top of these, exactly the way the server does it).
  const { subtotal, totalDiscount, deliveryFee, totalItems, hasRxItems, couponItems } = useMemo(() => {
    if (!cartItems) {
      return {
        subtotal: 0,
        totalDiscount: 0,
        deliveryFee: 0,
        totalItems: 0,
        hasRxItems: false,
        couponItems: undefined,
      };
    }

    let sub = 0;
    let disc = 0;
    let rx = false;
    const lines: { categoryId?: string; amount: number }[] = [];
    for (const item of cartItems) {
      const p = item.product;
      if (!p) continue;
      if (p.prescriptionRequired) rx = true;
      const unitPrice = p.discountPrice && p.discountPrice < p.price ? p.discountPrice : p.price;
      sub += unitPrice * item.quantity;
      disc += (p.price - unitPrice) * item.quantity;
      // Per-line category + amount so category-restricted coupons can be
      // checked against exactly what is in the cart.
      lines.push({
        categoryId: (p as any).categoryId ?? undefined,
        amount: unitPrice * item.quantity,
      });
    }
    // Configuration-driven fee — identical to what src/convex/orders.ts
    // charges on the server, so the displayed total always matches the order.
    const delivery = computeDeliveryFee(
      deliveryConfig,
      sub,
      selectedAddress ? addressToString(selectedAddress) : undefined
    );
    return {
      subtotal: sub,
      totalDiscount: disc,
      deliveryFee: delivery,
      totalItems: cartItems.reduce((s, i) => s + i.quantity, 0),
      hasRxItems: rx,
      couponItems: lines,
    };
  }, [cartItems, deliveryConfig, selectedAddress]);

  // ── Coupon: live server evaluation for the applied/typed code ──
  // Runs whenever the code, the cart, the delivery fee or the address
  // changes, so the shown discount, the offers list and the best-coupon
  // recommendation always reflect the current cart.
  const trimmedCouponInput = couponCode.trim();
  const activeCouponCode = appliedCode ?? (trimmedCouponInput.length >= 3 ? trimmedCouponInput : null);
  const couponValidation = useQuery(
    api.coupons.computeDiscount,
    activeCouponCode && subtotal > 0
      ? {
          code: activeCouponCode,
          subtotal,
          deliveryFee,
          items: couponItems,
        }
      : "skip"
  );

  // All offers eligible for this customer + cart, sorted by actual saving.
  const availableOffers = useQuery(
    api.coupons.listAvailable,
    subtotal > 0
      ? { subtotal, deliveryFee, items: couponItems, limit: 6 }
      : "skip"
  );

  // The query above is skipped until 3+ characters are typed, so "pending" is
  // only true while a validation request is genuinely still in flight.
  const couponPending =
    !appliedCode &&
    trimmedCouponInput.length >= 3 &&
    subtotal > 0 &&
    couponValidation === undefined;

  // The applied coupon's live result (never a stale snapshot).
  const appliedCoupon = useMemo(() => {
    if (!appliedCode || !couponValidation) return null;
    if (!couponValidation.valid) return null;
    if (couponValidation.code !== appliedCode) return null;
    return {
      code: couponValidation.code,
      discount: couponValidation.discount || 0,
      deliveryWaived: couponValidation.deliveryWaived || 0,
      savings: couponValidation.savings || 0,
      message: couponValidation.message || "Coupon applied",
    };
  }, [appliedCode, couponValidation]);

  // The applied coupon stopped being valid (limit reached, cart shrank
  // below the minimum, …). Say so instead of silently dropping the discount.
  const appliedCouponProblem =
    appliedCode && couponValidation && !couponValidation.valid
      ? couponValidation.reason || "This coupon can no longer be applied"
      : null;

  // ── Pricing: one calculation, same as the server's order-creation math ──
  // 1. product-level discounts (from the totals memo above), 2. the coupon,
  // 3. GST on the discounted base, 4. the delivery charge (after any
  // free-delivery waiver). Nothing is counted twice and the payable can
  // never go negative.
  const couponItemDiscount = appliedCoupon?.discount ?? 0;
  const couponDeliveryWaived = appliedCoupon?.deliveryWaived ?? 0;
  const effectiveDeliveryFee = Math.max(0, deliveryFee - couponDeliveryWaived);
  const tax = Math.round(Math.max(0, subtotal - couponItemDiscount) * 0.12);
  const finalTotal = Math.max(
    0,
    Math.max(0, subtotal - couponItemDiscount) + effectiveDeliveryFee + tax
  );

  const walletAllowed = useMemo(() => {
    if (!walletBalance || !walletSettings) return 0;
    return computeMaxWalletUsage({
      balance: walletBalance,
      payable: finalTotal,
      percent: walletSettings.maxWalletUsagePercent,
    });
  }, [walletBalance, walletSettings, finalTotal]);
  const walletApplied = useWallet ? walletAllowed : 0;
  const payableNow = Math.max(0, finalTotal - walletApplied);

  // Extract pincode from selected address for serviceability check
  const pincodeFromAddr = selectedAddress?.pincode || "";
  const pincodeCheck = useQuery(
    api.deliveryConfig.checkPincode,
    pincodeFromAddr && pincodeFromAddr.length === 6 ? { pincode: pincodeFromAddr } : "skip"
  );

  // One confirmation per applied-code result: success when it applies, a
  // clear reason when it stops applying (cart shrank, limit reached, …).
  const lastCouponToast = useRef<string | null>(null);
  // A coupon chosen on the cart page arrives as ?coupon=CODE. Applied once.
  const couponParam = searchParams.get("coupon");
  const couponParamConsumed = useRef(false);
  useEffect(() => {
    if (!couponParam || couponParamConsumed.current) return;
    couponParamConsumed.current = true;
    const code = couponParam.trim().toUpperCase();
    if (code) setAppliedCode(code);
  }, [couponParam]);

  const handleApplyCoupon = () => {
    if (!couponCode.trim()) {
      toast.error("Please enter a coupon code");
      return;
    }
    // Validation not ready yet — the Apply button is disabled meanwhile.
    if (couponPending) return;
    if (couponValidation && couponValidation.valid) {
      setAppliedCode(couponValidation.code || couponCode.trim().toUpperCase());
      setCouponCode("");
      // Success is toasted by the effect below, once the live result for the
      // applied code actually lands.
    } else if (couponValidation && !couponValidation.valid) {
      toast.error(couponValidation.reason || "Invalid coupon");
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCode(null);
    setCouponCode("");
    lastCouponToast.current = null;
  };

  /** Apply one of the listed offers (copy-apply from the offers panel). */
  const handleApplyOffer = (code: string) => {
    lastCouponToast.current = null;
    setAppliedCode(code);
    setCouponCode("");
  };

  /**
   * Apply the coupon that leaves the lowest payable amount. Only ever runs on
   * an explicit click — a customer's manual choice is never replaced.
   */
  const bestOffer = useMemo(() => {
    const eligible = (availableOffers?.offers ?? []).filter((o) => o.valid);
    if (eligible.length === 0) return null;
    return eligible.reduce((best, o) => (o.savings > best.savings ? o : best));
  }, [availableOffers]);

  const handleApplyBestCoupon = () => {
    if (!bestOffer) {
      toast.info("No applicable coupon for this cart");
      return;
    }
    handleApplyOffer(bestOffer.code);
    toast.success(`Best offer applied: ${bestOffer.code} — you save ₹${bestOffer.savings}`);
  };

  // One confirmation per applied-code result: success when it applies, a
  // clear reason when it stops applying (cart shrank, limit reached, …).
  useEffect(() => {
    if (!appliedCode || !couponValidation) return;
    if (couponValidation.code !== appliedCode) return;
    const key = `${appliedCode}:${couponValidation.valid}:${couponValidation.reason ?? ""}`;
    if (lastCouponToast.current === key) return;
    lastCouponToast.current = key;
    if (couponValidation.valid) {
      toast.success(couponValidation.message || "Coupon applied");
    } else {
      toast.error(couponValidation.reason || "Invalid coupon");
    }
  }, [appliedCode, couponValidation]);

  // Auto-select default address
  if (addresses && addresses.length > 0 && !selectedAddressId) {
    const defaultAddr = addresses.find((a: any) => a.isDefault);
    if (defaultAddr) setSelectedAddressId(defaultAddr._id);
    else setSelectedAddressId(addresses[0]._id);
  }

  const canProceed = (): boolean => {
    switch (step) {
      case 0: return !!selectedAddressId;
      case 1: return !hasRxItems || !!selectedPrescriptionId;
      case 2: return true;
      case 3: return true;
      default: return false;
    }
  };

  // Warm up the Razorpay widget once checkout opens so paying is instant. It
  // loads lazily in the background and never blocks rendering or navigation.
  useEffect(() => {
    void loadRazorpayScript();
  }, []);

  // ── Open Razorpay checkout widget ──
  const openRazorpayCheckout = useCallback(async (orderId: string, invoiceNumber: string, amount: number) => {
    setPaymentProcessing(true);
    try {
      // 1. Create a Razorpay order on the backend
      const rpOrder = await createRazorpayOrder({
        amount,
        receipt: invoiceNumber,
      });

      // Load the Razorpay widget on demand (skip demo mode) — see lib/razorpay.
      if (!rpOrder._demo) await loadRazorpayScript();

      // 2. Build Razorpay options
      const razorpayKeyId = rpOrder._demo ? "rzp_test_demo" : await getRazorpayKeyId();

      const options: any = {
        key: razorpayKeyId,
        amount: rpOrder.amount, // already in paise
        currency: rpOrder.currency || "INR",
        name: "Kalyan Chemist",
        description: `Order ${invoiceNumber}`,
        order_id: rpOrder.id,
        handler: async (response: RazorpayResponse) => {
          // Payment successful — verify server-side
          try {
            await verifyPayment({
              orderId: orderId as any,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            toast.success("Payment verified! Order confirmed.");
            setPaymentProcessing(false);
            navigate(`/orders/${orderId}`);
          } catch (err: any) {
            toast.error(err.message || "Payment verification failed. Please contact support.");
            setPaymentProcessing(false);
            navigate(`/orders/${orderId}`);
          }
        },
        prefill: {
          name: user?.name || "",
          contact: selectedAddress?.phone || "",
        },
        notes: {
          order_id: orderId,
        },
        theme: {
          color: "#059669", // Kalyan Chemist brand green
        },
        modal: {
          confirm_close: true,
          escape: false,
          ondismiss: async () => {
            // User closed/cancelled the Razorpay modal
            setPaymentProcessing(false);
            toast.info("Payment was not completed. You can retry from your order.");
            navigate(`/orders/${orderId}`);
          },
        },
      };

      // 3. Open the Razorpay widget
      if (typeof window !== "undefined" && window.Razorpay) {
        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", async (response: any) => {
          // Payment failed — mark on backend so order isn't left in limbo
          try {
            await markPaymentFailed({
              orderId: orderId as any,
              reason: response?.error?.description || "Payment failed",
            });
          } catch {
            // Non-critical — order stays pending
          }
          setPaymentProcessing(false);
          const desc = response?.error?.description || "Payment failed";
          toast.error(`${desc}. You can retry from your order.`);
          navigate(`/orders/${orderId}`);
        });
        rzp.open();
      } else {
        // Fallback: Razorpay script not loaded
        // In demo mode, treat as successful
        if (rpOrder._demo) {
          toast.success("Demo mode: Payment simulated successfully.");
          setPaymentProcessing(false);
          navigate(`/orders/${orderId}`);
        } else {
          throw new Error("Razorpay not loaded. Please refresh and try again.");
        }
      }
    } catch (err: any) {
      setPaymentProcessing(false);
      toast.error(err.message || "Failed to initiate payment");
    }
  }, [createRazorpayOrder, verifyPayment, getRazorpayKeyId, markPaymentFailed, navigate, user, selectedAddress]);

  // ── Place Order ──
  const handlePlaceOrder = async () => {
    if (!selectedAddress || !selectedAddressId) {
      toast.error("Please select a delivery address");
      return;
    }
    setPlacing(true);
    try {
      // Auto-geocode the delivery address if no coordinates are stored yet
      let deliveryLatitude = selectedAddress.latitude ?? undefined;
      let deliveryLongitude = selectedAddress.longitude ?? undefined;
      if (!deliveryLatitude || !deliveryLongitude) {
        const geo = await geocodeAddress(addressToString(selectedAddress));
        if (geo) {
          deliveryLatitude = geo.latitude;
          deliveryLongitude = geo.longitude;
        }
      }

      // Create order — use direct order for Buy Now, cart-based for normal flow
      let result;
      if (isBuyNow && buyNowProduct) {
        result = await createDirectOrder({
          productId: buyNowProduct._id,
          quantity: buyNowQuantity,
          ...(buyNowKitSelection.length > 0
            ? {
                kitSelection: buyNowKitSelection.map((line) => ({
                  productId: line.productId as any,
                  quantity: line.quantity,
                })),
              }
            : {}),
          shippingAddress: addressToString(selectedAddress),
          addressId: selectedAddressId as any,
          phone: selectedAddress.phone,
          paymentMethod,
          notes: notes.trim() || undefined,
          prescriptionId: (selectedPrescriptionId as any) || undefined,
          couponCode: appliedCoupon?.code,
          couponDiscount: appliedCoupon?.discount,
          deliveryLatitude,
          deliveryLongitude,
          walletAmount: useWallet ? walletAllowed : 0,
          familyMemberId: (selectedFamilyMemberId as any) || undefined,
        });
      } else {
        result = await createOrder({
          shippingAddress: addressToString(selectedAddress),
          addressId: selectedAddressId as any,
          phone: selectedAddress.phone,
          paymentMethod,
          notes: notes.trim() || undefined,
          prescriptionId: (selectedPrescriptionId as any) || undefined,
          couponCode: appliedCoupon?.code,
          couponDiscount: appliedCoupon?.discount,
          deliveryLatitude,
          deliveryLongitude,
          walletAmount: useWallet ? walletAllowed : 0,
          familyMemberId: (selectedFamilyMemberId as any) || undefined,
        });
      }

      if (paymentMethod === "online") {
        // Charge only the remaining payable after the server-side wallet hold.
        setPlacing(false);
        await openRazorpayCheckout(result.orderId, result.invoiceNumber, result.payableAmount);
      } else {
        // COD — order placed directly
        toast.success(`Order placed! Invoice: ${result.invoiceNumber}`);
        navigate(`/orders/${result.orderId}`);
      }
    } catch (error: any) {
      toast.error(error.message || "Failed to place order");
    } finally {
      if (paymentMethod === "cod") {
        setPlacing(false);
      }
    }
  };

  const isProcessing = placing || paymentProcessing;

  // ── Checkout prescription: reuse an applicable one or upload a new one ──
  const usablePrescriptions = (prescriptions ?? []).filter((rx) => rx.usable);
  const unusablePrescriptions = (prescriptions ?? []).filter((rx) => !rx.usable);
  const selectedRx = prescriptions?.find(
    (rx) => rx._id === selectedPrescriptionId,
  );

  // If the cart changes (or an upload is reviewed) and the chosen prescription
  // is no longer usable, clear it instead of letting the server reject later.
  useEffect(() => {
    if (!selectedPrescriptionId || !prescriptions) return;
    const match = prescriptions.find(
      (rx) => rx._id === selectedPrescriptionId,
    );
    if (match && !match.usable) setSelectedPrescriptionId(null);
  }, [prescriptions, selectedPrescriptionId]);

  const openRxUpload = () => {
    setShowRxUpload(true);
    if (!rxPatient) setRxPatient(user?.name?.trim() || "");
  };

  const handleRxFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (!["image/jpeg", "image/png", "application/pdf"].includes(selected.type)) {
      toast.error("Please choose a JPG, PNG or PDF file.");
      e.target.value = "";
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      toast.error("File size must be 10 MB or less.");
      e.target.value = "";
      return;
    }
    setRxFile(selected);
  };

  const handleRxUpload = async () => {
    if (!rxFile) {
      toast.error("Please choose a prescription file");
      return;
    }
    if (rxPatient.trim().length < 2) {
      toast.error("Please enter the patient name");
      return;
    }

    try {
      const prescriptionId = await uploadPrescription(rxFile, {
        patientName: rxPatient.trim(),
        doctorName: rxDoctor.trim() || undefined,
        prescriptionDate: rxDate ? new Date(rxDate).getTime() : undefined,
        notes: "Uploaded at checkout",
      });
      setSelectedPrescriptionId(prescriptionId);
      setShowRxUpload(false);
      setRxFile(null);
      setRxDoctor("");
      setRxDate("");
      if (rxFileInputRef.current) rxFileInputRef.current.value = "";
      toast.success(
        "Prescription uploaded and attached to this order. Our pharmacist will review it.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to upload prescription",
      );
    }
  };

  const handleWhatsAppOrder = () => {
    const lines: string[] = [];
    lines.push("💊 *Kalyan Chemist — Order via WhatsApp*");
    lines.push("");
    lines.push("*Items:*");
    for (const item of cartItems ?? []) {
      const p = item.product;
      if (!p) continue;
      const hasDiscount = p.discountPrice && p.discountPrice < p.price;
      const unitPrice = hasDiscount ? p.discountPrice! : p.price;
      lines.push(`• ${p.name} × ${item.quantity} — ₹${(unitPrice * item.quantity).toLocaleString("en-IN")}`);
    }
    lines.push("");
    lines.push(`*Subtotal:* ₹${subtotal.toLocaleString("en-IN")}`);
    if (totalDiscount > 0) lines.push(`*Discount:* -₹${totalDiscount.toLocaleString("en-IN")}`);
    lines.push(`*Delivery:* ${deliveryFee === 0 ? "Free" : `₹${deliveryFee.toLocaleString("en-IN")}`}`);
    lines.push(`*Total:* ₹${finalTotal.toLocaleString("en-IN")}`);
    lines.push("");
    if (selectedAddress) {
      lines.push(`*Delivery Address:*`);
      lines.push(addressToString(selectedAddress));
    }
    lines.push("");
    lines.push("Please confirm this order.");
    openStoreWhatsApp(lines.join("\n"));
  };

  // Empty cart (skip for buyNow mode). This must stay after every hook: an
  // early return above them changes the hook count between the first render
  // (cart still loading) and the next one, which crashes the page (#300).
  if (!isBuyNow && cartItemsRaw && cartItemsRaw.length === 0 && step === 0) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        <Navbar />
        <main className="flex-1 flex flex-col items-center justify-center text-center px-4">
          <Pill className="size-12 text-muted-foreground/30 mb-4" />
          <h2 className="text-xl font-bold text-foreground">Your cart is empty</h2>
          <p className="text-sm text-muted-foreground mt-2">Add items to your cart before checkout.</p>
          <Button className="mt-4 gradient-primary text-white" onClick={() => navigate("/products")}>Browse Medicines</Button>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <main className="flex-1 mx-auto max-w-6xl w-full px-4 sm:px-6 py-8">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-2xl font-bold tracking-tight text-foreground mb-6">Checkout</h1>
        </motion.div>

        {/* Step Progress */}
        <div className="flex items-center gap-2 mb-8 overflow-x-auto pb-2">
          {STEPS.map((s, i) => {
            const isActive = i === step;
            const isComplete = i < step;
            return (
              <div key={s.id} className="flex items-center gap-2 shrink-0">
                <button
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                    isActive ? "bg-primary text-primary-foreground shadow-glow" :
                    isComplete ? "bg-primary/10 text-primary" :
                    "bg-muted text-muted-foreground"
                  }`}
                  onClick={() => isComplete && setStep(i)}
                  disabled={!isComplete && i !== step}
                >
                  {isComplete ? <Check className="size-3" /> : <s.icon className="size-3" />}
                  <span className="hidden sm:inline">{s.label}</span>
                  <span className="sm:hidden">{i + 1}</span>
                </button>
                {i < STEPS.length - 1 && <div className={`w-6 h-px ${i < step ? "bg-primary" : "bg-border"}`} />}
              </div>
            );
          })}
        </div>

        <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
          {/* Step Content */}
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.2 }}
            >
              {/* Step 0: Address */}                {step === 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">Delivery Address</h2>
                    <Button variant="outline" size="sm" onClick={() => navigate("/account/addresses")} className="gap-1.5">
                      <PlusCircle className="size-3.5" /> Add New
                    </Button>
                  </div>

                  {addresses === undefined ? (
                    <div className="flex items-center justify-center py-12"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
                  ) : addresses.length === 0 ? (
                    <Card className="border-border/60"><CardContent className="py-12 text-center">
                      <MapPin className="size-10 text-muted-foreground/30 mx-auto mb-3" />
                      <p className="text-sm text-muted-foreground mb-3">No saved addresses</p>
                      <Button onClick={() => navigate("/account/addresses")} className="gradient-primary text-white gap-2">
                        <PlusCircle className="size-4" /> Add Address
                      </Button>
                    </CardContent></Card>
                  ) : (
                    <RadioGroup value={selectedAddressId || ""} onValueChange={setSelectedAddressId} className="space-y-3">
                      {addresses.map((addr: any) => (
                        <label key={addr._id} className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${selectedAddressId === addr._id ? "border-primary bg-primary/[0.03] shadow-sm" : "border-border/60 hover:border-border"}`}>
                          <RadioGroupItem value={addr._id} className="mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="text-sm font-semibold text-foreground">{addr.fullName}</span>
                              <Badge variant="outline" className="text-[10px] capitalize">{addr.addressType}</Badge>
                              {addr.isDefault && <Badge className="text-[10px] bg-primary/10 text-primary">Default</Badge>}
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">{addressToString(addr)}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">Phone: {addr.phone}</p>
                          </div>
                        </label>
                      ))}
                    </RadioGroup>
                  )}

                  {/* Pincode Serviceability Check */}
                  {selectedAddress && pincodeFromAddr && (
                    <div className="mt-3">
                      {pincodeCheck === undefined ? (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="size-3 animate-spin" /> Checking delivery availability...
                        </div>
                      ) : pincodeCheck.available ? (
                        <div className="flex items-center gap-2 p-3 rounded-xl bg-green-50 border border-green-200">
                          <CheckCircle className="size-4 text-green-600 shrink-0" />
                          <div>
                            <p className="text-sm font-semibold text-green-800">Delivery available to {pincodeFromAddr}</p>
                            <p className="text-xs text-green-700">
                              {pincodeCheck.area} · Delivery fee: {pincodeCheck.deliveryFee === 0 ? <span className="text-green-600 font-semibold">Free</span> : `₹${pincodeCheck.deliveryFee}`} · Est. {pincodeCheck.estimatedDeliveryTime}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200">
                          <XCircle className="size-4 text-red-600 shrink-0" />
                          <p className="text-sm text-red-700">{pincodeCheck.reason || "Delivery not available to this pincode"}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Step 1: Prescription */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold">Prescription</h2>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1 text-xs text-muted-foreground"
                      onClick={() => navigate("/account/prescriptions")}
                    >
                      My Prescriptions <ArrowRight className="size-3" />
                    </Button>
                  </div>

                  {hasRxItems ? (
                    <>
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="size-4 text-amber-600 mt-0.5 shrink-0" />
                          <div>
                            <p className="text-sm font-semibold text-amber-800">Prescription Required</p>
                            <p className="text-xs text-amber-700 mt-1">
                              Select an applicable prescription or upload a new one. Our
                              pharmacist verifies every prescription before medicines are
                              dispatched.
                            </p>
                          </div>
                        </div>
                      </div>

                      {prescriptions === undefined ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2 className="size-6 animate-spin text-muted-foreground" />
                        </div>
                      ) : (
                        <>
                          {usablePrescriptions.length > 0 ? (
                            <RadioGroup
                              value={selectedPrescriptionId || ""}
                              onValueChange={setSelectedPrescriptionId}
                              className="space-y-3"
                            >
                              {usablePrescriptions.map((rx) => {
                                const approved = rx.status === "approved";
                                return (
                                  <label
                                    key={rx._id}
                                    className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${selectedPrescriptionId === rx._id ? "border-primary bg-primary/[0.03]" : "border-border/60 hover:border-border"}`}
                                  >
                                    <RadioGroupItem value={rx._id} className="mt-0.5" />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="min-w-0 flex-1 truncate text-sm font-semibold">
                                          {rx.fileName}
                                        </p>
                                        <Badge
                                          className={`text-[10px] ${approved ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}
                                        >
                                          {approved ? "Approved" : "Pending review"}
                                        </Badge>
                                      </div>
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        Patient: {rx.patientName}
                                        {rx.doctorName ? ` · Dr. ${rx.doctorName}` : ""}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        {approved
                                          ? `Valid until ${new Date(rx.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
                                          : rx.reason}
                                      </p>
                                    </div>
                                  </label>
                                );
                              })}
                            </RadioGroup>
                          ) : (
                            <Card className="border-border/60">
                              <CardContent className="py-8 text-center">
                                <FileText className="size-8 text-muted-foreground/30 mx-auto mb-2" />
                                <p className="text-sm font-medium text-foreground">
                                  No applicable prescription yet
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  Upload one below — it will be saved to My Prescriptions
                                  and reviewed by our pharmacist.
                                </p>
                              </CardContent>
                            </Card>
                          )}

                          {unusablePrescriptions.length > 0 && (
                            <details className="rounded-xl border border-border/60 bg-muted/20 p-3 text-xs">
                              <summary className="cursor-pointer font-medium text-muted-foreground">
                                Other prescriptions ({unusablePrescriptions.length}) — not
                                usable for this order
                              </summary>
                              <div className="mt-3 space-y-3">
                                {unusablePrescriptions.map((rx) => (
                                  <div key={rx._id}>
                                    <p className="font-medium text-foreground">
                                      {rx.fileName} · {rx.patientName}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                                      {rx.reason}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </details>
                          )}
                        </>
                      )}

                      {/* Upload a new prescription without leaving checkout */}
                      <Card className="border-border/60">
                        <CardContent className="space-y-3 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-foreground">
                                Upload a new prescription
                              </p>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                JPG, PNG or PDF · up to 10MB. Saved to My Prescriptions.
                              </p>
                            </div>
                            <Button
                              variant={showRxUpload ? "ghost" : "outline"}
                              size="sm"
                              className="shrink-0 gap-1.5 text-xs"
                              onClick={() => {
                                if (showRxUpload) setShowRxUpload(false);
                                else openRxUpload();
                              }}
                            >
                              <Upload className="size-3.5" />
                              {showRxUpload ? "Close" : "Choose file"}
                            </Button>
                          </div>

                          {showRxUpload && (
                            <div className="space-y-3">
                              <div
                                className="cursor-pointer rounded-xl border-2 border-dashed border-border/60 p-4 text-center transition-colors hover:border-primary/30 hover:bg-primary/[0.02]"
                                onClick={() => rxFileInputRef.current?.click()}
                              >
                                <input
                                  ref={rxFileInputRef}
                                  type="file"
                                  accept="image/jpeg,image/png,application/pdf"
                                  className="hidden"
                                  onChange={handleRxFileSelect}
                                />
                                {rxFile ? (
                                  <p className="text-sm font-medium text-foreground">
                                    {rxFile.name}{" "}
                                    <span className="text-xs font-normal text-muted-foreground">
                                      ({(rxFile.size / 1024).toFixed(1)} KB)
                                    </span>
                                  </p>
                                ) : (
                                  <p className="text-sm text-muted-foreground">
                                    Click to select your prescription
                                  </p>
                                )}
                              </div>

                              <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                  <Label className="text-xs">Patient name *</Label>
                                  <Input
                                    value={rxPatient}
                                    onChange={(e) => setRxPatient(e.target.value)}
                                    placeholder="Patient name"
                                    className="h-9 text-sm"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <Label className="text-xs">Doctor name (optional)</Label>
                                  <Input
                                    value={rxDoctor}
                                    onChange={(e) => setRxDoctor(e.target.value)}
                                    placeholder="Prescribing doctor"
                                    className="h-9 text-sm"
                                  />
                                </div>
                                <div className="space-y-1 sm:col-span-2">
                                  <Label className="text-xs">Prescription date (optional)</Label>
                                  <Input
                                    type="date"
                                    value={rxDate}
                                    onChange={(e) => setRxDate(e.target.value)}
                                    max={new Date().toISOString().split("T")[0]}
                                    className="h-9 text-sm"
                                  />
                                </div>
                              </div>

                              <Button
                                onClick={handleRxUpload}
                                disabled={
                                  rxUploading || !rxFile || rxPatient.trim().length < 2
                                }
                                className="w-full gap-2 gradient-primary text-white"
                                size="sm"
                              >
                                {rxUploading ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : (
                                  <Upload className="size-4" />
                                )}
                                {rxUploading
                                  ? "Uploading…"
                                  : "Upload and use this prescription"}
                              </Button>
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      {selectedRx && (
                        <div className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-xs text-green-800">
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                          <p>
                            <span className="font-semibold">
                              {selectedRx.fileName}
                            </span>{" "}
                            attached to this order.{" "}
                            {selectedRx.status === "approved"
                              ? "Approved prescription selected."
                              : "Pending pharmacist approval — we verify it before dispatch."}
                          </p>
                        </div>
                      )}
                    </>
                  ) : (
                    <Card className="border-border/60"><CardContent className="py-8 text-center">
                      <CheckCircle2 className="size-10 text-green-500/40 mx-auto mb-3" />
                      <p className="text-sm font-medium text-foreground">No Prescription Required</p>
                      <p className="text-xs text-muted-foreground mt-1">Your cart only contains OTC products. You can proceed.</p>
                    </CardContent></Card>
                  )}
                </div>
              )}

              {/* Step 2: Order Summary */}
              {step === 2 && (
                <div className="space-y-4">
                  <h2 className="text-lg font-bold">Order Summary</h2>
                  <Card className="border-border/60">
                    <CardContent className="p-4 space-y-3">
                      {cartItems?.map((item: any) => {
                        const p = item.product;
                        if (!p) return null;
                        const unitPrice = p.discountPrice && p.discountPrice < p.price ? p.discountPrice : p.price;
                        return (
                          <div key={item._id} className="flex items-center gap-3">
                            <div className="size-10 rounded-lg bg-primary/[0.06] flex items-center justify-center shrink-0">
                              <Pill className="size-4 text-primary/40" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate">{p.name}</p>
                              <p className="text-xs text-muted-foreground">Qty: {item.quantity} × {formatCurrency(unitPrice)}</p>
                            </div>
                            <p className="text-sm font-semibold">{formatCurrency(unitPrice * item.quantity)}</p>
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>

                  {selectedAddress && (
                    <Card className="border-border/60">
                      <CardContent className="p-4">
                        <div className="flex items-start gap-2">
                          <MapPin className="size-4 text-primary mt-0.5 shrink-0" />
                          <div>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Delivering to</p>
                            <p className="text-sm font-medium mt-0.5">{selectedAddress.fullName}</p>
                            <p className="text-xs text-muted-foreground">{addressToString(selectedAddress)}</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {(familyMembers ?? []).length > 0 && (
                    <Card className="border-border/60">
                      <CardContent className="p-4">
                        <div className="flex items-start gap-2.5">
                          <Users className="mt-0.5 size-4 shrink-0 text-primary" />
                          <div className="min-w-0 flex-1">
                            <Label htmlFor="order-for-member" className="text-xs font-semibold">
                              Order for
                            </Label>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              Choose a family member from Family Health. Their name is attached
                              to this order for your records.
                            </p>
                            <select
                              id="order-for-member"
                              value={selectedFamilyMemberId}
                              onChange={(e) => setSelectedFamilyMemberId(e.target.value)}
                              className="mt-2 h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                            >
                              <option value="">Myself</option>
                              {(familyMembers ?? [])
                                .filter((member: any) => member.relationship !== "self")
                                .map((member: any) => (
                                  <option key={member._id} value={member._id}>
                                    {member.name} ({member.relationship})
                                  </option>
                                ))}
                            </select>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  <div className="space-y-1.5">
                    <Label>Notes for pharmacy (optional)</Label>
                    <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any special instructions for your order..." rows={2} />
                  </div>
                </div>
              )}

              {/* Step 3: Payment */}
              {step === 3 && (
                <div className="space-y-4">
                  <h2 className="text-lg font-bold">Payment Method</h2>
                  <RadioGroup value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as "cod" | "online")} className="space-y-3">
                    <label className={`flex items-center gap-4 p-4 rounded-xl border cursor-pointer transition-all ${paymentMethod === "cod" ? "border-primary bg-primary/[0.03]" : "border-border/60 hover:border-border"}`}>
                      <RadioGroupItem value="cod" />
                      <div className="flex-1">
                        <p className="text-sm font-semibold">Cash on Delivery</p>
                        <p className="text-xs text-muted-foreground">Pay when your order is delivered</p>
                      </div>
                      <IndianRupee className="size-5 text-muted-foreground" />
                    </label>
                    <label className={`flex items-center gap-4 p-4 rounded-xl border cursor-pointer transition-all ${paymentMethod === "online" ? "border-primary bg-primary/[0.03]" : "border-border/60 hover:border-border"}`}>
                      <RadioGroupItem value="online" />
                      <div className="flex-1">
                        <p className="text-sm font-semibold">Online Payment</p>
                        <p className="text-xs text-muted-foreground">Pay now via Razorpay (UPI, Cards, Netbanking)</p>
                      </div>
                      <CreditCard className="size-5 text-muted-foreground" />
                    </label>
                  </RadioGroup>

                  {walletAllowed > 0 && (
                    <label className={`flex items-center gap-4 p-4 rounded-xl border cursor-pointer transition-all ${useWallet ? "border-primary bg-primary/[0.03]" : "border-border/60 hover:border-border"}`}>
                      <Checkbox checked={useWallet} onCheckedChange={(v) => setUseWallet(v === true)} />
                      <div className="flex-1">
                        <p className="text-sm font-semibold flex items-center gap-1.5">
                          <Wallet className="size-4 text-primary" /> Use Wallet Balance
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Wallet balance {formatCurrency(walletBalance ?? 0)} · you can use{" "}
                          {formatCurrency(walletAllowed)} on this order
                        </p>
                      </div>
                    </label>
                  )}

                  {paymentMethod === "cod" && (
                    <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800">
                      <p className="font-semibold">Payment on delivery</p>
                      <p className="mt-1">Please keep exact change ready. Our delivery partner will collect ₹{finalTotal.toLocaleString("en-IN")} at the time of delivery.</p>
                    </div>
                  )}

                  {paymentMethod === "online" && (
                    <div className="rounded-xl bg-green-50 border border-green-200 p-3 text-xs text-green-800">
                      <div className="flex items-center gap-2 font-semibold">
                        <Lock className="size-3" /> Secure Payment via Razorpay
                      </div>
                      <p className="mt-1">You will be redirected to Razorpay's secure checkout. Supports UPI, Credit/Debit Cards, and Net Banking.</p>
                      <p className="mt-1">If the payment fails or you cancel, you can retry from your order details page.</p>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Order Summary Sidebar */}
          <div className="lg:sticky lg:top-24 lg:self-start">
            <Card className="border-border/60">
              <CardContent className="p-6 space-y-4">
                <h3 className="font-bold text-foreground">Order Details</h3>

                {(cartItems ?? []).some((item: any) => item.kitQuote?.isCustomized) && (
                  <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.03] p-3">
                    {(cartItems ?? [])
                      .filter((item: any) => item.kitQuote?.isCustomized)
                      .map((item: any) => (
                        <div key={item._id}>
                          <p className="text-xs font-semibold text-primary">
                            Customized kit · {item.product?.name}
                          </p>
                          <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                            {item.kitQuote.components
                              .filter((line: any) => line.selectedQuantity > 0)
                              .map((line: any) => `${line.name} × ${line.selectedQuantity}`)
                              .join(" · ")}
                          </p>
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            Original {formatCurrency(item.kitQuote.basePrice)} · customized {formatCurrency(item.kitQuote.customizedPrice)}
                          </p>
                        </div>
                      ))}
                  </div>
                )}

                <div className="space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Subtotal ({totalItems} items)</span>
                    <span className="font-medium">{formatCurrency(subtotal + totalDiscount)}</span>
                  </div>
                  {totalDiscount > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>Discount</span>
                      <span className="font-medium">-{formatCurrency(totalDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">GST (12%)</span>
                    <span className="font-medium">{formatCurrency(tax)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Delivery</span>
                    <span className={`font-medium ${effectiveDeliveryFee === 0 ? "text-green-600" : ""}`}>
                      {effectiveDeliveryFee === 0 ? "Free" : formatCurrency(effectiveDeliveryFee)}
                    </span>
                  </div>
                  {appliedCoupon && (
                    <div className="flex justify-between text-green-600">
                      <span className="flex items-center gap-1 min-w-0">
                        <Tag className="size-3 shrink-0" />
                        <span className="truncate">{appliedCoupon.code}</span>
                        {couponDeliveryWaived > 0 && (
                          <span className="text-[10px] text-green-700 shrink-0">· free delivery</span>
                        )}
                      </span>
                      <span className="font-medium">
                        -{formatCurrency(appliedCoupon.discount + couponDeliveryWaived)}
                      </span>
                    </div>
                  )}
                  <Separator className="my-2" />
                  <div className="flex justify-between">
                    <span className="font-bold text-foreground">Total</span>
                    <span className="font-extrabold text-lg text-foreground">{formatCurrency(finalTotal)}</span>
                  </div>
                  {walletApplied > 0 && (
                    <>
                      <div className="flex justify-between text-green-600">
                        <span className="flex items-center gap-1">
                          <Wallet className="size-3" /> Wallet amount used
                        </span>
                        <span className="font-medium">-{formatCurrency(walletApplied)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-bold text-foreground">Remaining amount to pay</span>
                        <span className="font-extrabold text-lg text-primary">{formatCurrency(payableNow)}</span>
                      </div>
                    </>
                  )}
                </div>

                {effectiveDeliveryFee > 0 && (
                  <p className="text-[10px] text-muted-foreground text-center">
                    Add {formatCurrency(Math.max(0, 500 - subtotal))} more for free delivery
                  </p>
                )}

                {/* Coupon Code */}
                {appliedCoupon ? (
                  <div className="flex items-center justify-between p-2 rounded-lg bg-green-50 border border-green-200">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Tag className="size-3 text-green-600 shrink-0" />
                      <span className="text-xs font-semibold text-green-800">{appliedCoupon.code}</span>
                      <span className="text-[10px] text-green-700 truncate">
                        applied · saves {formatCurrency(appliedCoupon.savings)}
                      </span>
                    </div>
                    <button
                      onClick={handleRemoveCoupon}
                      aria-label="Remove coupon"
                      className="text-green-600 hover:text-green-800 shrink-0"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ) : appliedCode ? (
                  /* The chosen coupon stopped applying — say why, and let the
                     customer remove it. The order is never charged a discount
                     the server would reject anyway. */
                  <div className="flex items-start justify-between gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <AlertTriangle className="size-3.5 text-amber-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-amber-800">{appliedCode}</p>
                        <p className="text-[10px] text-amber-700">
                          {appliedCouponProblem || "Checking coupon…"}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={handleRemoveCoupon}
                      aria-label="Remove coupon"
                      className="text-amber-600 hover:text-amber-800 shrink-0"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Input
                      placeholder="Coupon code"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      className="flex-1 h-9 text-xs uppercase"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 text-xs"
                      onClick={handleApplyCoupon}
                      disabled={!couponCode.trim() || couponPending}
                    >
                      {couponPending ? (
                        <>
                          <Loader2 className="size-3 animate-spin" />
                          Checking…
                        </>
                      ) : (
                        "Apply"
                      )}
                    </Button>
                  </div>
                )}

                {/* Available offers — only coupons this cart and customer can
                    actually use, ranked by real saving (not by percentage). */}
                {!appliedCode &&
                  (availableOffers?.offers ?? []).some((o) => o.valid) && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-foreground flex items-center gap-1">
                          <Tag className="size-3 text-primary" /> Available offers
                        </p>
                        {bestOffer && (
                          <button
                            type="button"
                            onClick={handleApplyBestCoupon}
                            className="text-[11px] font-semibold text-primary hover:underline"
                          >
                            Apply best coupon
                          </button>
                        )}
                      </div>
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                        {(availableOffers?.offers ?? [])
                          .filter((offer) => offer.valid)
                          .map((offer) => (
                            <div
                              key={offer.code}
                              className="flex items-center gap-2 p-2 rounded-lg border border-dashed border-primary/30 bg-primary/[0.03]"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-foreground truncate">
                                  {offer.name || offer.code}
                                </p>
                                <p className="text-[10px] text-muted-foreground truncate">
                                  {offer.offerText || offer.message}
                                  {offer.minOrder > 0 &&
                                    ` · above ${formatCurrency(offer.minOrder)}`}
                                  {offer.expiresAt > 0 &&
                                    ` · valid till ${new Date(offer.expiresAt).toLocaleDateString("en-IN", {
                                      day: "numeric",
                                      month: "short",
                                    })}`}
                                  {offer.firstOrderOnly && " · first order only"}
                                </p>
                              </div>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-[10px] px-2 shrink-0"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(offer.code);
                                    toast.success(`${offer.code} copied`);
                                  } catch {
                                    toast.error("Could not copy the code");
                                  }
                                }}
                              >
                                Copy
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-[10px] px-2 shrink-0 border-primary/40 text-primary hover:bg-primary/5"
                                onClick={() => handleApplyOffer(offer.code)}
                              >
                                Apply
                              </Button>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                {step < 3 ? (
                  <Button
                    className="w-full h-11 text-sm font-semibold gradient-primary text-white shadow-glow rounded-xl"
                    onClick={() => canProceed() && setStep(step + 1)}
                    disabled={!canProceed()}
                  >
                    Continue
                    <ArrowRight className="ml-2 size-4" />
                  </Button>
                ) : (
                  <Button
                    className="w-full h-11 text-sm font-semibold gradient-primary text-white shadow-glow rounded-xl"
                    onClick={handlePlaceOrder}
                    disabled={isProcessing}
                  >
                    {isProcessing ? <Loader2 className="size-4 animate-spin mr-2" /> : <CheckCircle2 className="size-4 mr-2" />}
                    {paymentProcessing ? "Processing Payment..." :
                     placing ? "Placing Order..." :
                     paymentMethod === "online" ? `Pay ${formatCurrency(payableNow)} Securely` :
                     `Place Order · ${formatCurrency(payableNow)}`}
                  </Button>
                )}

                {/* Order on WhatsApp */}
                {deliveryConfig?.storeWhatsApp || deliveryConfig?.storePhone ? (
                  <Button
                    variant="outline"
                    className="w-full h-11 text-sm font-semibold gap-2 rounded-xl border-green-200 text-green-700 hover:bg-green-50 hover:border-green-300 mt-2"
                    onClick={handleWhatsAppOrder}
                  >
                    <MessageCircle className="size-4" />
                    Order on WhatsApp
                  </Button>
                ) : null}

                <div className="flex flex-col gap-2 pt-1 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-3.5 text-primary shrink-0" />
                    100% Genuine medicines
                  </div>
                  <div className="flex items-center gap-2">
                    <Truck className="size-3.5 text-primary shrink-0" />
                    {deliveryConfig && deliveryConfig.defaultDeliveryFee > 0
                      ? `Free delivery on orders above ${formatCurrency(deliveryConfig.freeDeliveryThreshold)}`
                      : "Free delivery on all orders"}
                  </div>
                  {paymentMethod === "online" && (
                    <div className="flex items-center gap-2">
                      <Lock className="size-3.5 text-primary shrink-0" />
                      Razorpay encrypted payment
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
