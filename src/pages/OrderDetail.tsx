import { useParams, useNavigate } from "react-router";
import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useIsInsideAccountLayout } from "@/context/AccountLayoutContext";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { motion } from "framer-motion";
import { loadRazorpayScript } from "@/lib/razorpay";
import {
  Package,
  Loader2,
  CheckCircle2,
  Circle,
  XCircle,
  MapPin,
  CreditCard,
  FileText,
  Pill,
  RefreshCw,
  X,
  RotateCcw,
  Lock,
  Navigation,
  ExternalLink,
  Clock,
  Phone,
  Building2,
  Truck,
  CalendarClock,
  KeyRound,
} from "lucide-react";
import { formatCurrency, getStatusColor } from "@/lib/auth-utils";
import { getOrderStatusLabel } from "@/convex/orderWorkflowCore";
import { toast } from "sonner";

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  processing: "Processing",
  ready_for_dispatch: "Ready for Dispatch",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refund_initiated: "Refund Initiated",
  refunded: "Refunded",
};

export default function OrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const insideAccountLayout = useIsInsideAccountLayout();
  const showChrome = !insideAccountLayout;
  // The Account Layout already renders the page's <main> landmark, so render
  // this wrapper as a plain <div> while nested to avoid a duplicate landmark.
  const MainTag = insideAccountLayout ? "div" : "main";

  // A malformed id (for example a truncated shared link) must show the
  // not-found state. Passing it to the v.id() validator throws a server error
  // that would crash the whole page.
  const validOrderId = id && /^[a-z0-9]{32}$/.test(id) ? id : null;

  const order = useQuery(api.orders.getById, validOrderId ? { orderId: validOrderId as any } : "skip");
  const tracking = useQuery(api.orders.getTracking, validOrderId ? { orderId: validOrderId as any } : "skip");
  const cancelOrder = useMutation(api.orders.cancel);
  const reorder = useMutation(api.orders.reorder);
  const resetForRetry = useMutation(api.razorpay.resetForRetry);
  const createRazorpayOrder = useAction(api.razorpayActions.createOrder);
  const verifyPayment = useAction(api.razorpayActions.verifyPayment);
  const getRazorpayKeyId = useAction(api.razorpayActions.getKeyId);
  const markPaymentFailed = useMutation(api.razorpay.markPaymentFailed);

  const handleCancel = async () => {
    if (!id) return;
    if (!confirm("Are you sure you want to cancel this order?")) return;
    try {
      await cancelOrder({ orderId: id as any });
      toast.success("Order cancelled successfully");
    } catch (error: any) {
      toast.error(error.message || "Failed to cancel order");
    }
  };

  const handleReorder = async () => {
    if (!id) return;
    try {
      const result = await reorder({ orderId: id as any });
      toast.success(`${result.added} item(s) added to cart`);
      navigate("/cart");
    } catch (error: any) {
      toast.error(error.message || "Failed to reorder");
    }
  };

  const handleRetryPayment = async () => {
    if (!id) return;
    try {
      const resetResult = await resetForRetry({ orderId: id as any });
      // Create a new Razorpay order
      const rpOrder = await createRazorpayOrder({
        amount: resetResult.amount,
        receipt: resetResult.receipt,
      });

      // Load the Razorpay widget on demand (skip demo mode) — see lib/razorpay.
      if (!rpOrder._demo) await loadRazorpayScript();

      const options: any = {
        key: rpOrder._demo ? "rzp_test_demo" : await getRazorpayKeyId(),
        amount: rpOrder.amount,
        currency: rpOrder.currency || "INR",
        name: "Kalyan Chemist",
        description: `Order ${resetResult.receipt}`,
        order_id: rpOrder.id,
        handler: async (response: any) => {
          try {
            await verifyPayment({
              orderId: id as any,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            toast.success("Payment verified! Order confirmed.");
          } catch (err: any) {
            toast.error(err.message || "Payment verification failed");
          }
        },
        theme: { color: "#059669" },
        modal: {
          ondismiss: async () => {
            toast.info("Payment not completed. You can retry again.");
          },
        },
      };

      if (typeof window !== "undefined" && window.Razorpay) {
        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", async (response: any) => {
          try {
            await markPaymentFailed({ orderId: id as any, reason: response?.error?.description });
          } catch { /* non-critical */ }
          toast.error(response?.error?.description || "Payment failed. You can retry again.");
        });
        rzp.open();
      } else if (rpOrder._demo) {
        toast.success("Demo mode: Payment simulated.");
      } else {
        throw new Error("Razorpay not loaded. Please refresh.");
      }
    } catch (error: any) {
      toast.error(error.message || "Failed to retry payment");
    }
  };

  // Only a valid id can resolve to a record, so an invalid one goes straight to
  // the not-found state instead of waiting for a query that never runs.
  if (order === undefined && validOrderId) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        {showChrome && <Navbar />}
        <MainTag className="flex-1 flex items-center justify-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </MainTag>
        {showChrome && <Footer />}
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        {showChrome && <Navbar />}
        <MainTag className="flex-1 flex flex-col items-center justify-center text-center px-4">
          <Package className="size-12 text-muted-foreground/30 mb-4" />
          <h2 className="text-xl font-bold">Order not found</h2>
          <Button className="mt-4 gradient-primary text-white" onClick={() => navigate("/orders")}>View Orders</Button>
        </MainTag>
        {showChrome && <Footer />}
      </div>
    );
  }

  const canCancel = order.status === "pending" || order.status === "confirmed";
  const canReorder = order.status === "delivered" || order.status === "cancelled";
  const canRetryPayment = order.paymentMethod === "online" && order.paymentStatus === "failed" && order.status !== "cancelled";

  return (
    <div className="min-h-screen flex flex-col bg-background">
      {showChrome && <Navbar />}
      <MainTag className="flex-1 mx-auto max-w-4xl w-full px-4 sm:px-6 py-8">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-foreground">
                Order #{order.invoiceNumber || order._id.slice(-6).toUpperCase()}
              </h1>
              <p className="text-sm text-muted-foreground mt-0.5">
                Placed on {new Date(order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge className={`text-xs capitalize ${getStatusColor(order.status)}`}>
                {getOrderStatusLabel(order, STATUS_LABELS)}
              </Badge>
              {canCancel && (
                <Button variant="outline" size="sm" className="gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/5" onClick={handleCancel}>
                  <X className="size-3.5" /> Cancel
                </Button>
              )}
              {canRetryPayment && (
                <Button variant="outline" size="sm" className="gap-1.5 border-amber-300 text-amber-700 hover:bg-amber-50" onClick={handleRetryPayment}>
                  <RotateCcw className="size-3.5" /> Retry Payment
                </Button>
              )}
              {canReorder && (
                <Button variant="outline" size="sm" className="gap-1.5" onClick={handleReorder}>
                  <RefreshCw className="size-3.5" /> Reorder
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Left: Tracking + Items */}
            <div className="space-y-6">
              {/* Tracking Timeline */}
              {tracking && tracking.steps && order.status !== "cancelled" && (
                <Card className="border-border/60">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-bold">Order Tracking</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    {/* Progress Bar */}
                    {tracking.progressPercent !== undefined && (
                      <div className="mb-5">
                        <div className="flex items-center justify-between mb-1.5">
                          <p className="text-xs text-muted-foreground">
                            {tracking.currentStep >= tracking.totalSteps - 1
                              ? "Order delivered"
                              : `Step ${(tracking.currentStep ?? 0) + 1} of ${tracking.totalSteps}`}
                          </p>
                          <p className="text-xs font-semibold text-primary">{tracking.progressPercent}%</p>
                        </div>
                        <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                          <motion.div
                            className="h-full rounded-full bg-primary"
                            initial={{ width: 0 }}
                            animate={{ width: `${tracking.progressPercent}%` }}
                            transition={{ duration: 0.8, ease: "easeOut" }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Estimated Delivery */}
                    {tracking.estimatedDeliveryWindow && (
                      <div className="mb-5 p-3 rounded-xl bg-primary/[0.04] border border-primary/10">
                        <div className="flex items-center gap-2">
                          <CalendarClock className="size-4 text-primary shrink-0" />
                          <div>
                            <p className="text-sm font-semibold text-foreground">Estimated Delivery</p>
                            {tracking.estimatedDeliveryWindow.from === tracking.estimatedDeliveryWindow.to ? (
                              <p className="text-xs text-muted-foreground">{tracking.estimatedDeliveryWindow.from}</p>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                {tracking.estimatedDeliveryWindow.from} — {tracking.estimatedDeliveryWindow.to}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-0">
                      {tracking.steps.map((step: any, i: number) => (
                        <div key={step.status} className="flex items-start gap-3">
                          <div className="flex flex-col items-center">
                            {step.completed ? (
                              <CheckCircle2 className={`size-5 shrink-0 ${step.current ? "text-primary" : "text-green-500"}`} />
                            ) : (
                              <Circle className="size-5 shrink-0 text-muted-foreground/30" />
                            )}
                            {i < tracking.steps.length - 1 && (
                              <div className={`w-px h-8 ${step.completed ? "bg-primary/30" : "bg-border"}`} />
                            )}
                          </div>
                          <div className="pb-6">
                            <p className={`text-sm font-medium ${step.completed ? "text-foreground" : "text-muted-foreground"}`}>
                              {step.label}
                            </p>
                            <p className="text-xs text-muted-foreground">{step.description}</p>
                            {step.timestamp && (
                              <p className="text-[10px] text-muted-foreground/70 mt-0.5">
                                {new Date(step.timestamp).toLocaleString("en-IN", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Cancelled notice */}
              {order.status === "cancelled" && (
                <Card className="border-destructive/20 bg-destructive/5">
                  <CardContent className="py-4 flex items-center gap-3">
                    <XCircle className="size-5 text-destructive shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-destructive">Order Cancelled</p>
                      <p className="text-xs text-muted-foreground">This order has been cancelled.{order.paymentMethod === "online" ? " A refund will be processed." : ""}</p>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Prescription review is a separate state from fulfillment */}
              {tracking?.prescriptionVerification?.required &&
                tracking.prescriptionVerification.state !== "approved" && (
                  <Card
                    className={`border ${
                      tracking.prescriptionVerification.state === "rejected"
                        ? "border-destructive/20 bg-destructive/5"
                        : "border-amber-200 bg-amber-50"
                    }`}
                  >
                    <CardContent className="flex items-start gap-3 py-4">
                      {tracking.prescriptionVerification.state === "rejected" ? (
                        <XCircle className="size-5 shrink-0 text-destructive" />
                      ) : (
                        <FileText className="size-5 shrink-0 text-amber-700" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold ${
                            tracking.prescriptionVerification.state === "rejected"
                              ? "text-destructive"
                              : "text-amber-900"
                          }`}
                        >
                          {tracking.prescriptionVerification.state === "pending"
                            ? "Order Received – Prescription Verification Pending"
                            : tracking.prescriptionVerification.state === "rejected"
                              ? "Prescription Rejected"
                              : "Prescription Clarification Needed"}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          {tracking.prescriptionVerification.rejectionReason ||
                            tracking.prescriptionVerification.clarificationNote ||
                            "Our pharmacist is verifying your prescription. Your order will be confirmed automatically once it is approved."}
                        </p>
                        {tracking.prescriptionVerification.reviewedAt && (
                          <p className="mt-1 text-[10px] text-muted-foreground">
                            Reviewed{" "}
                            {new Date(
                              tracking.prescriptionVerification.reviewedAt,
                            ).toLocaleString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

              {/* Delivery OTP for internal delivery partners */}
              {tracking?.deliveryOtp && order.status !== "delivered" && (
                <Card className="border-primary/20 bg-primary/[0.03]">
                  <CardContent className="flex flex-wrap items-center justify-between gap-2 py-4">
                    <div className="flex items-center gap-2">
                      <KeyRound className="size-5 text-primary" />
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Delivery OTP
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Share this only with your assigned delivery partner.
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xl font-bold tracking-[0.35em] text-primary">
                      {tracking.deliveryOtp}
                    </span>
                  </CardContent>
                </Card>
              )}

              {/* Third-party courier shipment (verified data only) */}
              {tracking?.courier && (
                <Card className="border-border/60">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-bold">
                      <Truck className="size-4" /> Courier Shipment
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1.5 pt-0 text-sm">
                    <p>
                      Courier:{" "}
                      <span className="font-medium">{tracking.courier.provider}</span>
                    </p>
                    <p>
                      AWB:{" "}
                      <span className="font-mono font-medium">
                        {tracking.courier.awb}
                      </span>
                    </p>
                    <p className="capitalize text-muted-foreground">
                      Shipment status:{" "}
                      {tracking.courier.status.replace(/_/g, " ")}
                    </p>
                    {tracking.courier.trackingUrl && (
                      <a
                        href={tracking.courier.trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        Track with courier <ExternalLink className="size-3" />
                      </a>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Store Contact Info */}
              {tracking && tracking.storeName && (
                <Card className="border-border/60">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-bold flex items-center gap-2">
                      <Building2 className="size-4" /> Store Information
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-2">
                    <p className="text-sm font-medium">{tracking.storeName}</p>
                    {tracking.storeAddress && (
                      <p className="text-xs text-muted-foreground leading-relaxed">{tracking.storeAddress}</p>
                    )}
                    <div className="flex flex-wrap gap-3">
                      {tracking.storePhone && (
                        <a href={`tel:${tracking.storePhone}`} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
                          <Phone className="size-3" /> {tracking.storePhone}
                        </a>
                      )}
                      {tracking.storeBusinessHours && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Clock className="size-3" /> {tracking.storeBusinessHours}
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Items */}
              <Card className="border-border/60">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold">Items ({order.items?.length || 0})</CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-3">
                  {order.items?.map((item: any, i: number) => (
                    <div key={i} className="flex items-center gap-3">
                      <div className="size-10 rounded-lg bg-primary/[0.06] flex items-center justify-center shrink-0">
                        <Pill className="size-4 text-primary/40" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{item.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Qty: {item.quantity} × {formatCurrency(item.price)}
                        </p>
                        {item.kitCustomization && (
                          <div className="mt-1 rounded-lg border border-primary/15 bg-primary/[0.03] px-2 py-1.5">
                            <p className="text-[10px] font-semibold text-primary">Customized kit contents</p>
                            <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                              {item.kitCustomization.items
                                .map((line: any) => `${line.name} × ${line.quantity}`)
                                .join(" · ")}
                            </p>
                            <p className="mt-0.5 text-[9.5px] text-muted-foreground">
                              Original {formatCurrency(item.kitCustomization.basePrice)} · customized {formatCurrency(item.kitCustomization.customizedPrice)}
                            </p>
                          </div>
                        )}
                      </div>
                      <p className="text-sm font-semibold">{formatCurrency(item.price * item.quantity)}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>

            {/* Right: Payment + Address */}
            <div className="space-y-6">
              {/* Payment Summary */}
              <Card className="border-border/60">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold">Payment Summary</CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span>{formatCurrency(order.subtotal)}</span>
                  </div>
                  {order.discount > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>Discount</span>
                      <span>-{formatCurrency(order.discount)}</span>
                    </div>
                  )}
                  {order.tax > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">GST (12%)</span>
                      <span>{formatCurrency(order.tax)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Delivery</span>
                    <span className={order.deliveryFee === 0 ? "text-green-600" : ""}>
                      {order.deliveryFee === 0 ? "Free" : formatCurrency(order.deliveryFee)}
                    </span>
                  </div>
                  <Separator className="my-1" />
                  <div className="flex justify-between font-bold">
                    <span>Total</span>
                    <span>{formatCurrency(order.totalAmount)}</span>
                  </div>
                </CardContent>
              </Card>

              {/* Delivery Address */}
              <Card className="border-border/60">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <MapPin className="size-4" /> Delivery Address
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-3">
                  <p className="text-sm text-muted-foreground leading-relaxed">{order.shippingAddress}</p>
                  {order.address && (
                    <div className="text-xs text-muted-foreground space-y-0.5">
                      <p>Contact: {order.address.fullName} · {order.address.phone}</p>
                    </div>
                  )}
                  {((order.deliveryLatitude && order.deliveryLongitude) ||
                    (order.address?.latitude && order.address?.longitude)) && (
                    <div className="space-y-2">
                      {(() => {
                        const lat = order.deliveryLatitude ?? order.address?.latitude;
                        const lng = order.deliveryLongitude ?? order.address?.longitude;
                        const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${(lng as number) - 0.01}%2C${(lat as number) - 0.01}%2C${(lng as number) + 0.01}%2C${(lat as number) + 0.01}&layer=mapnik&marker=${lat}%2C${lng}`;
                        const gmapUrl = `https://www.google.com/maps?q=${lat},${lng}`;
                        return (
                          <>
                            <div className="relative w-full h-40 rounded-lg overflow-hidden border border-border/60">
                              <iframe
                                src={osmUrl}
                                className="w-full h-full border-0"
                                loading="lazy"
                                title="Delivery location map"
                              />
                            </div>
                            <div className="flex items-center justify-between">
                              <p className="text-xs text-muted-foreground flex items-center gap-1">
                                <Navigation className="size-3 text-primary" />
                                {lat}, {lng}
                              </p>
                              <a
                                href={gmapUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                              >
                                View on Google Maps <ExternalLink className="size-3" />
                              </a>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Payment Info */}
              <Card className="border-border/60">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <CreditCard className="size-4" /> Payment
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 space-y-2">
                  <p className="text-sm">Method: <span className="font-medium capitalize">{order.paymentMethod === "cod" ? "Cash on Delivery" : "Online Payment"}</span></p>
                  <div className="flex items-center gap-2">
                    <p className="text-sm">Status:</p>
                    <Badge className={`text-[10px] capitalize ${
                      order.paymentStatus === "paid" ? "bg-green-100 text-green-800" :
                      order.paymentStatus === "failed" ? "bg-red-100 text-red-800" :
                      "bg-yellow-100 text-yellow-800"
                    }`}>{order.paymentStatus || "Pending"}</Badge>
                  </div>
                  {order.razorpayPaymentId && (
                    <div className="rounded-lg bg-muted/50 p-2">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Transaction ID</p>
                      <p className="text-xs font-mono font-medium break-all">{order.razorpayPaymentId}</p>
                    </div>
                  )}
                  {order.razorpayOrderId && (
                    <div className="rounded-lg bg-muted/50 p-2">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Razorpay Order</p>
                      <p className="text-xs font-mono font-medium break-all">{order.razorpayOrderId}</p>
                    </div>
                  )}
                  {canRetryPayment && (
                    <Button variant="outline" size="sm" className="w-full gap-1.5 mt-2" onClick={handleRetryPayment}>
                      <RotateCcw className="size-3.5" /> Retry Payment
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </motion.div>
      </MainTag>
      {showChrome && <Footer />}
    </div>
  );
}
