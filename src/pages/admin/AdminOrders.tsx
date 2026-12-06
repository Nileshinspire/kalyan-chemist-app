import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import { useSearchParams } from "react-router";
import { api } from "@/convex/_generated/api";
import AdminLayout from "@/components/admin/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { motion } from "framer-motion";
import {
  ClipboardList,
  Loader2,
  Search,
  Eye,
  CheckCircle2,
  XCircle,
  ChevronRight,
  MapPin,
  CreditCard,
  Pill,
  Package,
  User,
  FileText,
  Navigation,
  ExternalLink,
  Truck,
  UserPlus,
  Radio,
  MessageCircle,
  CalendarDays,
  CalendarRange,
  RotateCcw,
  TrendingUp,
  BarChart3,
} from "lucide-react";
import {
  ADMIN_WHATSAPP_TEMPLATES,
  generateAdminOrderMessage,
  openWhatsApp,
  type AdminWhatsAppTemplateId,
} from "@/lib/whatsapp";
import { formatCurrency, getStatusColor } from "@/lib/auth-utils";
import { getOrderStatusLabel } from "@/convex/orderWorkflowCore";
import { toast } from "sonner";
import { geocodeAddress } from "@/lib/geocode";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ChartTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  DATE_RANGE_PRESETS,
  buildDayBuckets,
  buildTrendBuckets,
  formatRangeLabel,
  istDateKey,
  isDateRangePreset,
  isReportEvent,
  orderEventTimestamp,
  previousRange,
  resolveDateRange,
  startOfISTDay,
  summarizeOrders,
  type DateRange,
  type DateRangePreset,
  type ReportEvent,
  type TrendGranularity,
} from "@/lib/orderDateRange";

// ── DeliveryMap: shows a map from stored coords, or geocodes the address text on the fly ──
export function DeliveryMap({
  latitude,
  longitude,
  addressText,
}: {
  latitude: number | null;
  longitude: number | null;
  addressText: string;
}) {
  const [coords, setCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(
    latitude && longitude ? { lat: latitude, lng: longitude } : null
  );
  const [geocoding, setGeocoding] = useState(false);
  const geocodingRef = useRef(false);

  // Sync when stored coords arrive later (dialog opens with new order)
  useEffect(() => {
    if (latitude && longitude) {
      setCoords({ lat: latitude, lng: longitude });
    }
  }, [latitude, longitude]);

  // If no coords, auto-geocode the address text once
  useEffect(() => {
    if (coords || geocodingRef.current || !addressText) return;
    geocodingRef.current = true;
    setGeocoding(true);
    let cancelled = false;
    geocodeAddress(addressText).then((geo) => {
      if (!cancelled) {
        if (geo) setCoords({ lat: geo.latitude, lng: geo.longitude });
        setGeocoding(false);
      }
    }).catch(() => {
      if (!cancelled) {
        setGeocoding(false);
      }
    });
    return () => { cancelled = true; };
  }, [coords, addressText]);

  const lat = coords?.lat ?? latitude;
  const lng = coords?.lng ?? longitude;
  const hasMap = lat != null && lng != null;

  const gmapUrl = hasMap
    ? `https://www.google.com/maps?q=${lat},${lng}`
    : null;
  const gmapAddrUrl = addressText
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressText)}`
    : null;
  const osmUrl = hasMap
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${(lng as number) - 0.01}%2C${(lat as number) - 0.01}%2C${(lng as number) + 0.01}%2C${(lat as number) + 0.01}&layer=mapnik&marker=${lat}%2C${lng}`
    : null;

  // Always show at least the "View Delivery Location on Map" button
  // (falls back to Google Maps address search when no coords)
  return (
    <div className="mt-3 space-y-2">
      {hasMap ? (
        <>
          <div className="relative w-full h-40 rounded-lg overflow-hidden border border-border/60">
            <iframe
              src={osmUrl!}
              className="w-full h-full border-0"
              loading="lazy"
              title="Delivery location map"
            />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Navigation className="size-3 text-primary" />
              Lat: {lat}, Lng: {lng}
              {geocoding && <Loader2 className="size-3 animate-spin ml-1" />}
            </p>
            <a
              href={gmapUrl!}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              View Delivery Location on Map <ExternalLink className="size-3" />
            </a>
          </div>
        </>
      ) : (
        <a
          href={gmapAddrUrl!}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline mt-2"
        >
          {geocoding ? (
            <>
              <Loader2 className="size-3 animate-spin" /> Finding location on map...
            </>
          ) : (
            <>
              <MapPin className="size-3" /> View Delivery Location on Map <ExternalLink className="size-3" />
            </>
          )}
        </a>
      )}
    </div>
  );
}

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

const STATUS_OPTIONS = [
  "pending", "confirmed", "processing", "ready_for_dispatch",
  "out_for_delivery", "delivered", "cancelled", "refund_initiated", "refunded",
];

/** Statuses that always get their own summary card on this page. */
const PRIMARY_STATUSES = ["pending", "confirmed", "processing", "delivered", "cancelled"];

/**
 * Pick the reporting period out of the URL so dashboard cards can deep-link
 * straight into a filtered view (`?range=today`, `?status=pending`, ...).
 */
function readRangeState(searchParams: URLSearchParams) {
  const day = searchParams.get("date") ?? "";
  const from = searchParams.get("from") ?? day;
  const to = searchParams.get("to") ?? day;
  const rangeParam = searchParams.get("range");
  const preset: DateRangePreset = isDateRangePreset(rangeParam)
    ? rangeParam
    : from || to
      ? "custom"
      : "all";
  const status = searchParams.get("status");
  const eventParam = searchParams.get("event");
  return {
    preset,
    from,
    to,
    status: status && STATUS_OPTIONS.includes(status) ? status : "all",
    // Which stored timestamp the period applies to. `created` (the default)
    // means "orders placed in this period"; `delivered` / `cancelled` mean
    // "orders whose delivery/cancellation event falls in this period".
    event: (isReportEvent(eventParam) ? eventParam : "created") as ReportEvent,
  };
}

/** Zeroed summary, used until the backend report arrives. */
const EMPTY_SUMMARY = {
  totalOrders: 0,
  salesOrders: 0,
  revenue: 0,
  averageOrderValue: 0,
  counts: {} as Record<string, number>,
};

/** Revenue-trend granularities offered by the report charts. */
const TREND_GRANULARITIES: { value: TrendGranularity; label: string }[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
];

/** Order creation time in IST, e.g. "04 Dec, 03:20 pm". */
function formatOrderDateTime(ms: number) {
  return new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AdminOrders() {
  const [searchParams, setSearchParams] = useSearchParams();
  // The URL is the single source of truth for the reporting period and the
  // status filter. Dashboard cards deep-link into `/admin/orders?range=today`,
  // and because these values are *derived* from that URL on every render (not
  // sampled once at mount), the filtered view cannot fall back to all-time
  // data — not on a fresh navigation, a reload, or the browser's back button.
  const {
    preset: rangePreset,
    from: customFrom,
    to: customTo,
    status: filterStatus,
    event: reportEvent,
  } = readRangeState(searchParams);
  const [search, setSearch] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [showAddDeliveryBoy, setShowAddDeliveryBoy] = useState(false);
  const [addingDeliveryBoy, setAddingDeliveryBoy] = useState(false);
  const [newDeliveryBoy, setNewDeliveryBoy] = useState({
    name: "",
    phone: "",
    password: "",
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [courierProvider, setCourierProvider] = useState("");
  const [courierAwb, setCourierAwb] = useState("");
  const [courierTrackingUrl, setCourierTrackingUrl] = useState("");

  const orderDetail = useQuery(
    api.admin.getOrderById,
    selectedOrder ? { orderId: selectedOrder._id } : "skip"
  );
  const confirmOrder = useMutation(api.admin.confirmOrder);
  const startProcessing = useMutation(api.admin.startProcessing);
  const completePacking = useMutation(api.admin.completePacking);
  const cancelOrder = useMutation(api.admin.cancelOrder);
  const confirmDelivery = useMutation(api.admin.confirmDelivery);
  const initiateRefund = useMutation(api.admin.initiateRefund);
  const completeRefund = useMutation(api.admin.completeRefund);
  const bookCourier = useMutation(api.courier.bookCourier);
  const sendEmail = useAction(api.emailService.sendOrderStatusEmail);
  const sendSms = useAction(api.smsService.sendOrderStatusSms);
  const deliveryBoys = useQuery(api.deliveryAdmin.listDeliveryBoys);
  const assignDelivery = useMutation(api.deliveryAdmin.assignOrder);
  const createDeliveryBoy = useAction(api.deliveryAdmin.createDeliveryBoy);

  const listRef = useRef<HTMLDivElement | null>(null);

  // ── Reporting period ──
  // The selected period is resolved to explicit IST epoch bounds and sent to
  // the backend, which filters orders by `createdAt` through its date index.
  // A "Today" view therefore receives today's rows only — there is no
  // unfiltered payload for the page to fall back to. `allTime` is a separate
  // summary returned alongside, so lifetime figures are never mixed into the
  // period above. Nothing is counted twice: each order has exactly one bucket
  // day (its createdAt, in IST) and belongs to exactly one period.
  const range = useMemo(
    () => resolveDateRange(rangePreset, Date.now(), customFrom, customTo),
    [rangePreset, customFrom, customTo],
  );
  // Comparison window: the equal-length period immediately before this one.
  // Resolved to the same IST boundaries and summarised by the backend.
  const prevRange = useMemo(() => previousRange(range), [range]);
  // The status filter is part of the backend request, so the list, the summary
  // cards, the charts and the comparison strip are all computed from the same
  // status-scoped rows. A "Pending" report therefore shows pending figures —
  // it is not the whole period's totals with some rows hidden in the browser.
  const reportArgs = useMemo(
    () => ({
      ...(range
        ? {
            from: range.start,
            to: range.end,
            previousFrom: prevRange?.start,
            previousTo: prevRange?.end,
          }
        : {}),
      ...(filterStatus === "all" ? {} : { status: filterStatus }),
      ...(reportEvent === "created" ? {} : { event: reportEvent }),
    }),
    [range, prevRange, filterStatus, reportEvent],
  );
  const report = useQuery(api.admin.reportOrders, reportArgs);
  const periodOrders = useMemo<any[]>(
    () => (report ? [...report.orders] : []),
    [report],
  );
  const periodStats = report?.summary ?? EMPTY_SUMMARY;
  const allTimeStats = report?.allTime ?? EMPTY_SUMMARY;
  const previousStats = report?.previous ?? null;
  const revenueChange =
    previousStats && previousStats.revenue > 0
      ? ((periodStats.revenue - previousStats.revenue) / previousStats.revenue) * 100
      : null;

  // Charts bucket each order by the same timestamp as the report, so a
  // "delivered today" chart plots today's deliveries even when the order itself
  // was placed days earlier.
  const timestampOf = useMemo(
    () => (order: any) => orderEventTimestamp(order, reportEvent) ?? order.createdAt,
    [reportEvent],
  );

  const chartRange = useMemo<DateRange | null>(() => {
    if (range) return range;
    if (periodOrders.length === 0) return null;
    const earliest = periodOrders.reduce(
      (min, order) => Math.min(min, timestampOf(order)),
      Number.POSITIVE_INFINITY,
    );
    return {
      start: startOfISTDay(earliest),
      end: startOfISTDay(Date.now()) + 24 * 60 * 60 * 1000,
    };
  }, [range, periodOrders, timestampOf]);

  const dayBuckets = useMemo(
    () => (chartRange ? buildDayBuckets(chartRange, periodOrders, 366, timestampOf) : []),
    [chartRange, periodOrders, timestampOf],
  );
  const [trendGranularity, setTrendGranularity] = useState<TrendGranularity>("day");
  const trendBuckets = useMemo(
    () =>
      chartRange
        ? buildTrendBuckets(chartRange, periodOrders, trendGranularity, 200, timestampOf)
        : [],
    [chartRange, periodOrders, trendGranularity, timestampOf],
  );
  const granularityLabel =
    trendGranularity === "day" ? "days" : trendGranularity === "week" ? "weeks" : "months";

  const filteredOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return periodOrders.filter((o: any) => {
      const matchesSearch =
        !term ||
        o.invoiceNumber?.toLowerCase().includes(term) ||
        o.userName?.toLowerCase().includes(term) ||
        o._id.toLowerCase().includes(term);
      const matchesStatus = filterStatus === "all" || o.status === filterStatus;
      return matchesSearch && matchesStatus;
    });
  }, [periodOrders, search, filterStatus]);

  const rangeLabel = useMemo(() => {
    if (!range) {
      if (reportEvent === "delivered") return "All time · every delivered order";
      if (reportEvent === "cancelled") return "All time · every cancelled order";
      return "All time · complete order history";
    }
    const presetLabel =
      rangePreset === "custom"
        ? "Custom range"
        : DATE_RANGE_PRESETS.find((preset) => preset.value === rangePreset)?.label ??
          "Selected range";
    const base = `${presetLabel} · ${formatRangeLabel(range)}`;
    if (reportEvent === "delivered") return `${base} · by delivery date`;
    if (reportEvent === "cancelled") return `${base} · by cancellation date`;
    return base;
  }, [range, rangePreset, reportEvent]);

  const otherStatusCounts = useMemo(
    () => Object.entries(periodStats.counts).filter(([status]) => !PRIMARY_STATUSES.includes(status)),
    [periodStats],
  );

  const periodCards: { label: string; value: string | number; color: string; status: string | null }[] = [
    { label: "Orders", value: periodStats.totalOrders, color: "text-foreground", status: "all" },
    { label: "Sales", value: formatCurrency(periodStats.revenue), color: "text-primary", status: null },
    { label: "Avg Order", value: formatCurrency(periodStats.averageOrderValue), color: "text-foreground", status: null },
    { label: "Pending", value: periodStats.counts.pending ?? 0, color: "text-yellow-600", status: "pending" },
    { label: "Processing", value: periodStats.counts.processing ?? 0, color: "text-purple-600", status: "processing" },
    { label: "Confirmed", value: periodStats.counts.confirmed ?? 0, color: "text-blue-600", status: "confirmed" },
    { label: "Delivered", value: periodStats.counts.delivered ?? 0, color: "text-green-600", status: "delivered" },
    { label: "Cancelled", value: periodStats.counts.cancelled ?? 0, color: "text-red-600", status: "cancelled" },
    { label: "Refunded", value: periodStats.counts.refunded ?? 0, color: "text-orange-600", status: "refunded" },
  ];

  const allTimeCards: { label: string; value: string | number; color: string; status: string | null }[] = [
    { label: "All-Time Sales", value: formatCurrency(allTimeStats.revenue), color: "text-primary", status: null },
    { label: "All-Time Orders", value: allTimeStats.totalOrders, color: "text-foreground", status: "all" },
    { label: "All-Time Pending", value: allTimeStats.counts.pending ?? 0, color: "text-yellow-600", status: "pending" },
    { label: "All-Time Processing", value: allTimeStats.counts.processing ?? 0, color: "text-purple-600", status: "processing" },
    { label: "All-Time Confirmed", value: allTimeStats.counts.confirmed ?? 0, color: "text-blue-600", status: "confirmed" },
    { label: "All-Time Delivered", value: allTimeStats.counts.delivered ?? 0, color: "text-green-600", status: "delivered" },
    { label: "All-Time Cancelled", value: allTimeStats.counts.cancelled ?? 0, color: "text-red-600", status: "cancelled" },
    { label: "All-Time Refunded", value: allTimeStats.counts.refunded ?? 0, color: "text-orange-600", status: "refunded" },
  ];

  /**
   * Write the visible filters into the URL, which is what the page renders
   * from. Changing a filter therefore changes the query the backend receives,
   * and the resulting view is reloadable and shareable.
   */
  const updateQuery = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  };

  const selectPreset = (preset: DateRangePreset) => {
    if (preset === "custom") {
      const from = customFrom || istDateKey(Date.now());
      updateQuery({ range: "custom", from, to: customTo || from });
      return;
    }
    // No `range` param at all means the complete all-time history.
    updateQuery({
      range: preset === "all" ? null : preset,
      from: null,
      to: null,
      date: null,
    });
  };

  /** Open one IST calendar day's orders (chart bar or daily report row). */
  const showDay = (dateKey: string) => {
    updateQuery({ range: "custom", from: dateKey, to: dateKey, status: null });
    requestAnimationFrame(() => {
      listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  /** Open the days behind a trend bar (a day, an IST week or an IST month). */
  const showPeriod = (start: number, end: number) => {
    updateQuery({
      range: "custom",
      from: istDateKey(start),
      to: istDateKey(end - 1),
      status: null,
    });
    requestAnimationFrame(() => {
      listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  // Status cards describe orders PLACED in the period with that status, so
  // clicking one drops a delivery/cancellation-date basis (the period stays).
  const toggleStatus = (status: string) => {
    updateQuery({
      status: filterStatus === status ? null : status,
      event: null,
    });
  };

  const showAllTimeStatus = (status: string) => {
    updateQuery({
      range: null,
      from: null,
      to: null,
      event: null,
      status: rangePreset === "all" && filterStatus === status ? null : status,
    });
  };

  const resetFilters = () => {
    setSearch("");
    updateQuery({ range: null, from: null, to: null, status: null, date: null, event: null });
  };

  const handleChartClick = (state: any) => {
    const payload = state?.activePayload?.[0]?.payload;
    if (typeof payload?.start === "number" && typeof payload?.end === "number") {
      showPeriod(payload.start, payload.end);
    } else if (payload?.dateKey) {
      showDay(payload.dateKey);
    }
  };

  const notifyCustomer = (newStatus: string) => {
    if (!orderDetail) return;
    const invoiceNumber =
      orderDetail.invoiceNumber || orderDetail._id.slice(-6);
    if (orderDetail.userEmail) {
      sendEmail({
        toEmail: orderDetail.userEmail,
        toName: orderDetail.userName || "Customer",
        status: newStatus,
        invoiceNumber,
        paymentMethod: orderDetail.paymentMethod || "cod",
      }).catch(() => {});
    }
    if (orderDetail.userPhone || orderDetail.phone) {
      sendSms({
        toPhone: orderDetail.userPhone || orderDetail.phone,
        status: newStatus,
        invoiceNumber,
      }).catch(() => {});
    }
  };

  const runOrderAction = async (
    key: string,
    successMessage: string,
    action: () => Promise<unknown>,
    nextStatus?: string,
  ) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      await action();
      toast.success(successMessage);
      if (nextStatus) notifyCustomer(nextStatus);
    } catch (error: any) {
      toast.error(error?.message ?? "The action could not be completed");
    } finally {
      setBusyAction(null);
    }
  };

  const openDetail = (order: any) => {
    setSelectedOrder(order);
    setShowDetail(true);
    setCancelReason("");
    setCourierProvider("");
    setCourierAwb("");
    setCourierTrackingUrl("");
  };

  /**
   * Open WhatsApp with the customer's chat and a pre-filled professional
   * message. Nothing is sent automatically and no order data is modified.
   */
  const handleWhatsAppCustomer = (template?: AdminWhatsAppTemplateId) => {
    if (!orderDetail) return;
    const phone =
      orderDetail.userPhone ||
      orderDetail.address?.phone ||
      orderDetail.phone ||
      "";
    if (!phone) {
      toast.error("No phone number on this order");
      return;
    }
    const msg = generateAdminOrderMessage({
      template,
      order: {
        customerName: orderDetail.userName,
        orderId: orderDetail.invoiceNumber || orderDetail._id.slice(-6),
        status: orderDetail.status,
        items: (orderDetail.items ?? []).map((item: any) => ({
          name: item.name,
          quantity: item.quantity,
          price: item.price,
        })),
        total: orderDetail.totalAmount,
        paymentStatus: orderDetail.paymentStatus,
        hasPrescription: Boolean(orderDetail.prescriptionId),
        prescriptionItems: (orderDetail.items ?? [])
          .filter((item: any) => item.product?.prescriptionRequired)
          .map((item: any) => item.name),
      },
    });
    openWhatsApp(phone, msg);
  };

  const handleAssignDelivery = async (orderId: string, value: string) => {
    setAssigning(true);
    try {
      await assignDelivery({
        orderId: orderId as any,
        deliveryBoyId: value === "unassigned" ? null : (value as any),
      });
      toast.success(
        value === "unassigned"
          ? "Delivery partner removed"
          : "Delivery partner assigned",
      );
    } catch (error: any) {
      toast.error(error?.message ?? "Could not assign the delivery partner");
    } finally {
      setAssigning(false);
    }
  };

  const handleCreateDeliveryBoy = async (event: React.FormEvent) => {
    event.preventDefault();
    setAddingDeliveryBoy(true);
    try {
      await createDeliveryBoy(newDeliveryBoy);
      toast.success("Delivery partner account created");
      setShowAddDeliveryBoy(false);
      setNewDeliveryBoy({ name: "", phone: "", password: "" });
    } catch (error: any) {
      toast.error(error?.message ?? "Could not create the delivery account");
    } finally {
      setAddingDeliveryBoy(false);
    }
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Orders</h1>
          <p className="text-sm text-muted-foreground">
            Manage customer orders and track deliveries · dates and times in IST
          </p>
        </motion.div>

        {/* Reporting period */}
        <Card className="border-border/60 rounded-2xl">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <CalendarDays className="size-3.5" /> Period
              </span>
              {DATE_RANGE_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={rangePreset === preset.value}
                  onClick={() => selectPreset(preset.value)}
                  className={`h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                    rangePreset === preset.value
                      ? "border-primary/40 bg-primary text-primary-foreground"
                      : "border-border/60 bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={rangePreset === "custom"}
                onClick={() => selectPreset("custom")}
                className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                  rangePreset === "custom"
                    ? "border-primary/40 bg-primary text-primary-foreground"
                    : "border-border/60 bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground"
                }`}
              >
                <CalendarRange className="size-3" /> Custom
              </button>
            </div>

            {rangePreset === "custom" && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="orders-from" className="text-[11px] text-muted-foreground">
                    From
                  </Label>
                  <Input
                    id="orders-from"
                    type="date"
                    value={customFrom}
                    max={customTo || undefined}
                    onChange={(event) => {
                      const value = event.target.value;
                      updateQuery({
                        range: "custom",
                        from: value,
                        to: customTo || value,
                      });
                    }}
                    className="h-8 w-[145px] text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="orders-to" className="text-[11px] text-muted-foreground">
                    To
                  </Label>
                  <Input
                    id="orders-to"
                    type="date"
                    value={customTo}
                    min={customFrom || undefined}
                    onChange={(event) => {
                      const value = event.target.value;
                      updateQuery({
                        range: "custom",
                        from: customFrom || value,
                        to: value,
                      });
                    }}
                    className="h-8 w-[145px] text-xs"
                  />
                </div>
                <p className="pb-1.5 text-[11px] text-muted-foreground">
                  Both days are included in full (IST).
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-primary/10 bg-primary/[0.04] px-3 py-2">
              <CalendarDays className="size-3.5 text-primary" />
              <p className="text-xs font-semibold text-foreground" data-testid="orders-range-label">
                {filterStatus === "all"
                  ? rangeLabel
                  : `${STATUS_LABELS[filterStatus] ?? filterStatus} · ${range ? rangeLabel : "All time"}`}
              </p>
              <p className="text-[11px] text-muted-foreground">
                · {periodStats.totalOrders} {periodStats.totalOrders === 1 ? "order" : "orders"} ·{" "}
                {formatCurrency(periodStats.revenue)} sales
              </p>
              {(range || filterStatus !== "all" || search || reportEvent !== "created") && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-7 gap-1 px-2 text-[11px] text-primary"
                  onClick={resetFilters}
                >
                  <RotateCcw className="size-3" /> Reset filters
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Summary for the selected period */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
          {periodCards.map((stat) => {
            const interactive = stat.status !== null;
            const active = interactive && filterStatus === stat.status;
            const body = (
              <>
                <p className={`text-lg font-bold ${stat.color}`}>{stat.value}</p>
                <p className="text-xs text-muted-foreground truncate">{stat.label}</p>
              </>
            );
            const className = `p-3 rounded-xl border text-left transition-all ${
              active
                ? "bg-primary/[0.08] border-primary/40 ring-1 ring-primary/20"
                : "bg-muted/30 border-border/40 hover:bg-muted/50 hover:border-border/60"
            }`;
            return interactive ? (
              <button
                key={stat.label}
                type="button"
                aria-pressed={active}
                onClick={() => toggleStatus(stat.status as string)}
                className={`${className} cursor-pointer`}
              >
                {body}
              </button>
            ) : (
              <div key={stat.label} className={className}>
                {body}
              </div>
            );
          })}
        </div>

        {/* Comparison with the previous equivalent period (backend aggregate) */}
        {range && prevRange && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border/50 bg-muted/20 px-3 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              vs previous period
            </span>
            <span className="text-[11px] text-muted-foreground">
              {formatRangeLabel(prevRange)}
            </span>
            {previousStats && previousStats.totalOrders > 0 ? (
              <>
                <span
                  className={`text-[11px] font-semibold ${
                    revenueChange === null
                      ? "text-muted-foreground"
                      : revenueChange >= 0
                        ? "text-green-600"
                        : "text-red-600"
                  }`}
                >
                  {revenueChange === null
                    ? "sales —"
                    : `sales ${revenueChange >= 0 ? "+" : "-"}${Math.abs(revenueChange).toFixed(1)}%`}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {formatCurrency(previousStats.revenue)} → {formatCurrency(periodStats.revenue)}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  orders {periodStats.totalOrders - previousStats.totalOrders >= 0 ? "+" : "-"}
                  {Math.abs(periodStats.totalOrders - previousStats.totalOrders)} (
                  {previousStats.totalOrders} → {periodStats.totalOrders})
                </span>
              </>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                No orders in the previous equivalent period
              </span>
            )}
          </div>
        )}

        {otherStatusCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              Other statuses in this period:
            </span>
            {otherStatusCounts.map(([status, count]) => (
              <button
                key={status}
                type="button"
                onClick={() => toggleStatus(status)}
                aria-pressed={filterStatus === status}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize transition-colors ${
                  filterStatus === status
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border/60 bg-muted/30 text-muted-foreground hover:border-primary/30"
                }`}
              >
                {STATUS_LABELS[status] ?? status} · {count}
              </button>
            ))}
          </div>
        )}

        {/* Daily charts — clicking a bar opens that day's orders */}
        {dayBuckets.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="border-border/60 rounded-2xl">
              <CardHeader className="pb-3">
                <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                  <span className="flex items-center gap-2">
                    <TrendingUp className="size-4 text-primary" /> Revenue trend
                  </span>
                  <span className="flex items-center gap-0.5 rounded-full border border-border/60 bg-muted/30 p-0.5">
                    {TREND_GRANULARITIES.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={trendGranularity === option.value}
                        onClick={() => setTrendGranularity(option.value)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                          trendGranularity === option.value
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </span>
                </CardTitle>
                <p className="text-[11px] font-normal text-muted-foreground">
                  {formatCurrency(periodStats.revenue)} over {trendBuckets.length}{" "}
                  {granularityLabel} · tap a bar to open that period
                </p>
              </CardHeader>
              <CardContent className="pt-0">
                <ResponsiveContainer width="100%" height={210}>
                  <BarChart data={trendBuckets} margin={{ top: 5, right: 5, left: 0, bottom: 5 }} onClick={handleChartClick}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#9ca3af" }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 10, fill: "#9ca3af" }} tickFormatter={(value) => `₹${value >= 1000 ? `${(value / 1000).toFixed(0)}k` : value}`} />
                    <ChartTooltip
                      contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }}
                      formatter={(value: number) => [formatCurrency(value), "Sales"]}
                    />
                    <Bar dataKey="revenue" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} className="cursor-pointer" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card className="border-border/60 rounded-2xl">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between gap-2 text-sm font-bold">
                  <span className="flex items-center gap-2">
                    <BarChart3 className="size-4 text-primary" /> Orders per day
                  </span>
                  <span className="text-[10px] font-normal text-muted-foreground">
                    Tap a bar to open that day
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <ResponsiveContainer width="100%" height={210}>
                  <BarChart data={dayBuckets} margin={{ top: 5, right: 5, left: 0, bottom: 5 }} onClick={handleChartClick}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#9ca3af" }} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#9ca3af" }} />
                    <ChartTooltip
                      contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }}
                      formatter={(value: number) => [value, "Orders"]}
                    />
                    <Bar dataKey="orderCount" fill="#3b82f6" radius={[4, 4, 0, 0]} className="cursor-pointer" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Order status breakdown for the selected period */}
        {periodStats.totalOrders > 0 && (
          <Card className="border-border/60 rounded-2xl">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-bold">
                <BarChart3 className="size-4 text-primary" /> Order Status
              </CardTitle>
              <p className="text-[11px] text-muted-foreground">
                {periodStats.totalOrders} orders in this period · {formatCurrency(periodStats.revenue)} sales
              </p>
            </CardHeader>
            <CardContent className="pt-0">
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={Object.entries(periodStats.counts).map(([status, count]) => ({
                      name: STATUS_LABELS[status] || status,
                      value: count,
                    }))}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={3}
                    dataKey="value"
                    label={({ name, value }) => `${name} ${value}`}
                  >
                    {Object.entries(periodStats.counts).map((_, i) => (
                      <Cell
                        key={i}
                        fill={[
                          "#eab308",
                          "#3b82f6",
                          "#3b82f6",
                          "#a855f7",
                          "#22c55e",
                          "#ef4444",
                          "#9ca3af",
                          "#f97316",
                          "#14b8a6",
                        ][i % 9]}
                      />
                    ))}
                  </Pie>
                  <ChartTooltip
                    contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}

        {/* Daily sales report for the selected period */}
        {dayBuckets.length > 0 && (
          <Card className="border-border/60 rounded-2xl">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-bold">
                <CalendarRange className="size-4 text-primary" /> Daily sales report
              </CardTitle>
              <p className="text-[11px] text-muted-foreground">
                Total sales {formatCurrency(periodStats.revenue)} ·{" "}
                {periodStats.totalOrders} orders · average order value{" "}
                {formatCurrency(periodStats.averageOrderValue)}
              </p>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border/60 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 pr-3 font-semibold">Date</th>
                      <th className="py-2 pr-3 text-right font-semibold">Orders</th>
                      <th className="py-2 pr-3 text-right font-semibold">Sales</th>
                      <th className="py-2 pr-3 text-right font-semibold">Pending</th>
                      <th className="py-2 pr-3 text-right font-semibold">Delivered</th>
                      <th className="py-2 pr-3 text-right font-semibold">Cancelled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...dayBuckets]
                      .reverse()
                      .slice(0, 60)
                      .map((bucket) => {
                        const bucketStats = summarizeOrders(bucket.orders);
                        return (
                          <tr
                            key={bucket.dateKey}
                            role="button"
                            tabIndex={0}
                            onClick={() => showDay(bucket.dateKey)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                showDay(bucket.dateKey);
                              }
                            }}
                            className="cursor-pointer border-b border-border/40 transition-colors last:border-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                          >
                            <td className="py-2 pr-3 font-medium">{bucket.label}</td>
                            <td className="py-2 pr-3 text-right">{bucketStats.totalOrders}</td>
                            <td className="py-2 pr-3 text-right">{formatCurrency(bucketStats.revenue)}</td>
                            <td className="py-2 pr-3 text-right">{bucketStats.counts.pending ?? 0}</td>
                            <td className="py-2 pr-3 text-right">{bucketStats.counts.delivered ?? 0}</td>
                            <td className="py-2 pr-3 text-right">{bucketStats.counts.cancelled ?? 0}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              {dayBuckets.length > 60 && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Showing the latest 60 days of this period. Pick a shorter period to see older days.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {/* Lifetime totals belong to the unfiltered All Time view only.
            They used to render underneath every filtered report, and because
            that card is a full row of large lifetime figures sitting directly
            above the order list, a "Today" report read as all-time data
            (₹17,670 / 63 orders instead of today's orders) and a "Pending"
            view showed the whole history's totals next to a pending-only list. */}
        {!range && filterStatus === "all" && reportEvent === "created" && (
        <Card className="border-border/60 rounded-2xl">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-bold">
              <TrendingUp className="size-4 text-primary" /> All-Time Business Overview
            </CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Complete history — every order ever placed, independent of the period selected above.
            </p>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
              {allTimeCards.map((stat) => {
                const interactive = stat.status !== null && stat.label !== "All-Time Orders";
                const active = interactive && rangePreset === "all" && filterStatus === stat.status;
                const body = (
                  <>
                    <p className={`text-base font-bold ${stat.color}`}>{stat.value}</p>
                    <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                  </>
                );
                const className = `rounded-xl border p-3 text-left transition-all ${
                  active
                    ? "bg-primary/[0.08] border-primary/40 ring-1 ring-primary/20"
                    : "bg-muted/30 border-border/40 hover:bg-muted/50 hover:border-border/60"
                }`;
                return interactive ? (
                  <button
                    key={stat.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => showAllTimeStatus(stat.status as string)}
                    className={`${className} cursor-pointer`}
                  >
                    {body}
                  </button>
                ) : (
                  <div key={stat.label} className={className}>
                    {body}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
        )}

        {/* Search & status filters */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              placeholder="Search by invoice, customer, or order ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select
            value={filterStatus}
            onValueChange={(value) =>
              updateQuery({ status: value === "all" ? null : value })
            }
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              {STATUS_OPTIONS.map((s) => (
                <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Orders Table */}
        <div ref={listRef} />
        {report === undefined ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : filteredOrders.length === 0 ? (
          <Card className="border-border/60">
            <CardContent className="py-16 text-center">
              <ClipboardList className="size-12 text-muted-foreground/30 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-foreground mb-1">No orders found</h3>
              <p className="text-sm text-muted-foreground">
                {search
                  ? "Try adjusting your filters"
                  : filterStatus !== "all"
                    ? `No ${(STATUS_LABELS[filterStatus] ?? filterStatus).toLowerCase()} orders ${range ? "in this period" : "in the order history"}.`
                    : range
                      ? reportEvent === "delivered"
                        ? "No orders were delivered in this period."
                        : reportEvent === "cancelled"
                          ? "No orders were cancelled in this period."
                          : rangePreset === "today"
                            ? "No orders were placed today."
                            : "No orders were placed in this period."
                      : "Orders will appear here once customers start placing them."}
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((order: any) => (
              <Card key={order._id} className="border-border/60 hover:shadow-sm transition-all cursor-pointer" onClick={() => openDetail(order)}>
                <CardContent className="p-4">
                  <div className="flex items-center gap-4">
                    <div className="size-10 rounded-xl bg-primary/[0.06] flex items-center justify-center shrink-0">
                      <Package className="size-5 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <p className="text-xs text-muted-foreground">Order</p>
                        <p className="text-sm font-semibold truncate">{order.invoiceNumber || order._id.slice(-6)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Customer</p>
                        <p className="text-sm font-medium truncate">{order.userName}</p>
                        {order.deliveryBoyName && (
                          <p className="text-[10px] text-muted-foreground truncate">
                            Delivery: {order.deliveryBoyName}
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Amount</p>
                        <p className="text-sm font-semibold">{formatCurrency(order.totalAmount)}</p>
                        <p className="text-[10px] capitalize text-muted-foreground">
                          Payment: {order.paymentStatus ?? "pending"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Order date &amp; time</p>
                        <p className="text-sm">{formatOrderDateTime(order.createdAt)}</p>
                        <p className="text-[10px] text-muted-foreground">IST</p>
                        {reportEvent !== "created" && (
                          <p className="text-[10px] text-muted-foreground">
                            {reportEvent === "delivered" ? "Delivered" : "Cancelled"}{" "}
                            {orderEventTimestamp(order, reportEvent) !== null
                              ? formatOrderDateTime(orderEventTimestamp(order, reportEvent)!)
                              : "—"}{" "}
                            IST
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge className={`text-[10px] capitalize ${getStatusColor(order.status)}`}>
                        {getOrderStatusLabel(order, STATUS_LABELS)}
                      </Badge>
                      {order.trackingActive && (
                        <span className="flex items-center gap-1 text-[9px] font-medium text-emerald-600">
                          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" /> Live
                        </span>
                      )}
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Order Detail Dialog */}
      <Dialog open={showDetail} onOpenChange={setShowDetail}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          {orderDetail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  Order #{orderDetail.invoiceNumber || orderDetail._id.slice(-6)}
                  <Badge className={`text-[10px] capitalize ${getStatusColor(orderDetail.status)}`}>
                    {getOrderStatusLabel(orderDetail, STATUS_LABELS)}
                  </Badge>
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-4">
                {/* Action-based order management */}
                <div className="p-3 rounded-xl bg-muted/30 border border-border/40">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">Order actions</Label>

                  {orderDetail.prescriptionId && orderDetail.prescriptionStatus !== "approved" && (
                    <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      <p className="font-semibold capitalize">
                        Prescription {(orderDetail.prescriptionStatus || "pending").replace(/_/g, " ")}
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        {orderDetail.prescriptionRejectionReason ||
                          orderDetail.prescriptionClarificationNote ||
                          "Verify the prescription before this order can be confirmed."}
                      </p>
                      <Button asChild variant="outline" size="sm" className="mt-2 h-7 gap-1 text-[11px]">
                        <a href="/admin/prescriptions">Verify prescription</a>
                      </Button>
                    </div>
                  )}

                  <div className="flex items-center gap-2 flex-wrap">
                    {orderDetail.status === "pending" &&
                      (orderDetail.prescriptionId &&
                      orderDetail.prescriptionStatus !== "approved" ? (
                        <span className="text-[11px] text-muted-foreground">
                          Waiting for prescription verification.
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          className="text-[10px] gradient-primary text-white"
                          disabled={busyAction === "confirm"}
                          onClick={() =>
                            runOrderAction(
                              "confirm",
                              "Order confirmed",
                              () => confirmOrder({ orderId: orderDetail._id }),
                              "confirmed",
                            )
                          }
                        >
                          {busyAction === "confirm" ? <Loader2 className="size-3 animate-spin" /> : <CheckCircle2 className="size-3" />}
                          Confirm order
                        </Button>
                      ))}

                    {orderDetail.status === "confirmed" && (
                      <Button
                        size="sm"
                        className="text-[10px] gradient-primary text-white"
                        disabled={busyAction === "processing"}
                        onClick={() =>
                          runOrderAction(
                            "processing",
                            "Processing started",
                            () => startProcessing({ orderId: orderDetail._id }),
                            "processing",
                          )
                        }
                      >
                        {busyAction === "processing" ? <Loader2 className="size-3 animate-spin" /> : <Package className="size-3" />}
                        Start processing
                      </Button>
                    )}

                    {orderDetail.status === "processing" && (
                      <Button
                        size="sm"
                        className="text-[10px] gradient-primary text-white"
                        disabled={busyAction === "packing"}
                        onClick={() =>
                          runOrderAction(
                            "packing",
                            "Packing completed — ready for dispatch",
                            () => completePacking({ orderId: orderDetail._id }),
                            "ready_for_dispatch",
                          )
                        }
                      >
                        {busyAction === "packing" ? <Loader2 className="size-3 animate-spin" /> : <Package className="size-3" />}
                        Complete packing
                      </Button>
                    )}

                    {orderDetail.status === "ready_for_dispatch" && (
                      <span className="text-[11px] text-muted-foreground">
                        Packed and ready. Assign a delivery partner or book a courier below.
                      </span>
                    )}
                    {orderDetail.status === "out_for_delivery" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          Out for delivery. Completion is confirmed by OTP or a verified courier event.
                        </span>
                        <Button
                          size="sm"
                          className="h-7 text-[10px] bg-emerald-600 text-white hover:bg-emerald-700"
                          disabled={busyAction === "deliver"}
                          onClick={() =>
                            runOrderAction(
                              "deliver",
                              "Delivery confirmed",
                              () => confirmDelivery({ orderId: orderDetail._id }),
                              "delivered",
                            )
                          }
                        >
                          {busyAction === "deliver" ? <Loader2 className="size-3 animate-spin" /> : <CheckCircle2 className="size-3" />}
                          Confirm delivery
                        </Button>
                      </div>
                    )}
                    {orderDetail.status === "delivered" && (
                      <span className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">
                        Delivered {"deliveredAt" in orderDetail && orderDetail.deliveredAt ? new Date(orderDetail.deliveredAt).toLocaleString("en-IN") : ""}
                      </span>
                    )}
                  </div>

                  {!["delivered", "cancelled", "refunded"].includes(orderDetail.status) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/40 pt-3">
                      <Input
                        value={cancelReason}
                        onChange={(event) => setCancelReason(event.target.value)}
                        placeholder="Cancellation reason (shown to the customer)"
                        className="h-8 max-w-xs text-xs"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-[11px] text-destructive border-destructive/30 hover:bg-destructive/5"
                        disabled={busyAction === "cancel"}
                        onClick={() => {
                          if (!confirm("Cancel this order and release its stock?")) return;
                          runOrderAction(
                            "cancel",
                            "Order cancelled",
                            () =>
                              cancelOrder({
                                orderId: orderDetail._id,
                                reason: cancelReason.trim() || undefined,
                              }),
                            "cancelled",
                          );
                        }}
                      >
                        {busyAction === "cancel" ? <Loader2 className="size-3 animate-spin" /> : <XCircle className="size-3" />}
                        Cancel order
                      </Button>
                    </div>
                  )}

                  {(orderDetail.paymentStatus === "paid" ||
                    orderDetail.paymentStatus === "refund_initiated") &&
                    ["cancelled", "delivered"].includes(orderDetail.status) && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/40 pt-3">
                        {orderDetail.paymentStatus === "paid" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-[11px]"
                            disabled={busyAction === "refund-initiate"}
                            onClick={() =>
                              runOrderAction(
                                "refund-initiate",
                                "Refund initiated",
                                () => initiateRefund({ orderId: orderDetail._id }),
                              )
                            }
                          >
                            {busyAction === "refund-initiate" ? <Loader2 className="size-3 animate-spin" /> : <CreditCard className="size-3" />}
                            Initiate refund
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-[11px]"
                            disabled={busyAction === "refund-complete"}
                            onClick={() =>
                              runOrderAction(
                                "refund-complete",
                                "Refund completed",
                                () => completeRefund({ orderId: orderDetail._id }),
                              )
                            }
                          >
                            {busyAction === "refund-complete" ? <Loader2 className="size-3 animate-spin" /> : <CreditCard className="size-3" />}
                            Mark refunded
                          </Button>
                        )}
                      </div>
                    )}

                  {/* WhatsApp customer communication — pre-filled only */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/40 pt-3">
                    <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <MessageCircle className="size-3.5" /> WhatsApp
                    </Label>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 px-2 text-[11px] border-green-200 text-green-700 hover:bg-green-50 hover:border-green-300"
                      onClick={() => handleWhatsAppCustomer()}
                    >
                      <MessageCircle className="size-3" /> Message customer
                    </Button>
                    <Select
                      value=""
                      onValueChange={(value) =>
                        handleWhatsAppCustomer(value as AdminWhatsAppTemplateId)
                      }
                    >
                      <SelectTrigger className="h-7 w-[180px] text-[11px]">
                        <SelectValue placeholder="Message template" />
                      </SelectTrigger>
                      <SelectContent>
                        {ADMIN_WHATSAPP_TEMPLATES.filter(
                          (template) =>
                            !template.requiresRefundedOrder ||
                            orderDetail.status === "refunded" ||
                            orderDetail.paymentStatus === "refunded"
                        ).map((template) => (
                          <SelectItem
                            key={template.id}
                            value={template.id}
                            className="text-xs"
                          >
                            {template.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Delivery partner assignment & live tracking */}
                <div className="p-3 rounded-xl bg-muted/30 border border-border/40">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <Truck className="size-3.5" /> Delivery partner
                    </Label>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 gap-1 px-2 text-[11px] text-primary"
                      onClick={() => setShowAddDeliveryBoy(true)}
                    >
                      <UserPlus className="size-3" /> Add delivery boy
                    </Button>
                  </div>

                  {["delivered", "cancelled", "refund_initiated", "refunded"].includes(orderDetail.status) ? (
                    <p className="text-xs text-muted-foreground">
                      This order is closed. Delivery assignment and live tracking are no longer available.
                    </p>
                  ) : (
                    <Select
                      value={orderDetail.deliveryBoyId || "unassigned"}
                      onValueChange={(value) => handleAssignDelivery(orderDetail._id, value)}
                      disabled={
                        assigning ||
                        !["ready_for_dispatch", "out_for_delivery"].includes(
                          orderDetail.status,
                        )
                      }
                    >
                      <SelectTrigger className="h-9 bg-background">
                        <SelectValue placeholder="Unassigned" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="unassigned">Unassigned</SelectItem>
                        {deliveryBoys?.map((boy: any) => (
                          <SelectItem key={boy._id} value={boy._id}>
                            {boy.name}{boy.phone ? ` · ${boy.phone}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    {orderDetail.trackingActive ? (
                      <Badge className="border-0 bg-emerald-100 text-[10px] text-emerald-700">
                        <Radio className="size-2.5 mr-1 animate-pulse" /> Live location sharing
                      </Badge>
                    ) : orderDetail.deliveryBoyId ? (
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {String(
                          orderDetail.deliveryAssignmentStatus || "assigned",
                        ).replace(/_/g, " ")}{" "}
                        · not sharing
                      </Badge>
                    ) : (
                      <span>
                        {["ready_for_dispatch", "out_for_delivery"].includes(
                          orderDetail.status,
                        )
                          ? "No delivery partner assigned yet."
                          : "Complete packing before assigning a delivery partner."}
                      </span>
                    )}
                    {orderDetail.trackingActive && orderDetail.lastLocationAt && (
                      <span>
                        Updated {new Date(orderDetail.lastLocationAt).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    )}
                    {orderDetail.deliveryBoyPhone && (
                      <span>· {orderDetail.deliveryBoyPhone}</span>
                    )}
                  </div>
                  {deliveryBoys && deliveryBoys.length === 0 && (
                    <p className="mt-2 text-[11px] text-amber-700">
                      No delivery partners yet. Use “Add delivery boy” to create a login.
                    </p>
                  )}

                  {orderDetail.deliveryOtp &&
                    !["delivered", "cancelled"].includes(orderDetail.status) && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/[0.04] px-2.5 py-2 text-[11px]">
                        <span className="font-medium text-foreground">
                          Delivery OTP (customer sees this)
                        </span>
                        <span className="font-mono text-base font-bold tracking-[0.3em] text-primary">
                          {orderDetail.deliveryOtp}
                        </span>
                      </div>
                    )}

                  {/* Third-party courier */}
                  <div className="mt-3 border-t border-border/40 pt-3">
                    <Label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Third-party courier
                    </Label>
                    {orderDetail.shipment ? (
                      <div className="space-y-1 rounded-lg border border-border/60 bg-background p-2.5 text-[11px]">
                        <p className="font-medium text-foreground">
                          {orderDetail.shipment.provider} · AWB{" "}
                          <span className="font-mono">{orderDetail.shipment.awb}</span>
                        </p>
                        <p className="capitalize text-muted-foreground">
                          Shipment status:{" "}
                          {String(orderDetail.shipment.status).replace(/_/g, " ")}
                        </p>
                        <p className="leading-relaxed text-muted-foreground">
                          Status changes are applied only from verified courier
                          callbacks; no tracking events are generated locally.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            value={courierProvider}
                            onValueChange={setCourierProvider}
                          >
                            <SelectTrigger className="h-8 w-[150px] text-[11px]">
                              <SelectValue placeholder="Select courier" />
                            </SelectTrigger>
                            <SelectContent>
                              {[
                                "Delhivery",
                                "Blue Dart",
                                "India Post",
                                "DTDC",
                                "Shadowfax",
                                "Other",
                              ].map((provider) => (
                                <SelectItem key={provider} value={provider}>
                                  {provider}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            value={courierAwb}
                            onChange={(event) => setCourierAwb(event.target.value)}
                            placeholder="AWB / tracking number"
                            className="h-8 w-[170px] text-[11px]"
                          />
                          <Input
                            value={courierTrackingUrl}
                            onChange={(event) =>
                              setCourierTrackingUrl(event.target.value)
                            }
                            placeholder="Tracking URL (optional)"
                            className="h-8 w-[190px] text-[11px]"
                          />
                          <Button
                            size="sm"
                            className="h-8 text-[11px]"
                            disabled={
                              busyAction === "courier" ||
                              !courierProvider.trim() ||
                              courierAwb.trim().length < 4 ||
                              !["ready_for_dispatch", "out_for_delivery"].includes(
                                orderDetail.status,
                              )
                            }
                            onClick={() =>
                              runOrderAction(
                                "courier",
                                "Courier booking recorded",
                                () =>
                                  bookCourier({
                                    orderId: orderDetail._id,
                                    provider: courierProvider,
                                    awb: courierAwb,
                                    trackingUrl:
                                      courierTrackingUrl.trim() || undefined,
                                  }),
                              )
                            }
                          >
                            {busyAction === "courier" ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <Truck className="size-3" />
                            )}
                            Record booking
                          </Button>
                        </div>
                        <p className="text-[10px] leading-relaxed text-muted-foreground">
                          No courier API credentials are bundled. Book with the courier
                          and record the real AWB here; verified status updates then
                          arrive through <span className="font-mono">/courier-webhook</span>{" "}
                          (requires COURIER_WEBHOOK_SECRET). Packing must be completed
                          first, and an internal partner cannot also be assigned.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Status History Timeline */}
                {orderDetail.statusHistory && orderDetail.statusHistory.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Status History</p>
                    <div className="space-y-0">
                      {[...orderDetail.statusHistory].reverse().map((entry: any, i: number) => (
                        <div key={i} className="flex items-start gap-3">
                          <div className="flex flex-col items-center">
                            <div className={`size-2.5 rounded-full mt-1.5 ${i === 0 ? "bg-primary" : "bg-muted-foreground/30"}`} />
                            {i < (orderDetail.statusHistory?.length ?? 0) - 1 && (
                              <div className="w-px h-6 bg-border" />
                            )}
                          </div>
                          <div className="pb-3">
                            <p className="text-sm font-medium capitalize">
                              {entry.status.replace(/_/g, " ")}
                              {entry.source && (
                                <span className="ml-1.5 text-[10px] font-normal lowercase text-muted-foreground">
                                  · {entry.source.replace(/_/g, " ")}
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {new Date(entry.timestamp).toLocaleString("en-IN", {
                                day: "numeric", month: "short", year: "numeric",
                                hour: "2-digit", minute: "2-digit",
                              })}
                            </p>
                            {entry.note && <p className="text-xs text-muted-foreground mt-0.5 italic">{entry.note}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Customer */}
                <div className="flex items-start gap-3 p-3 rounded-xl bg-muted/30">
                  <User className="size-5 text-primary shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold">{orderDetail.userName}</p>
                    <p className="text-xs text-muted-foreground">{orderDetail.userEmail}</p>
                    {orderDetail.userPhone && <p className="text-xs text-muted-foreground">Phone: {orderDetail.userPhone}</p>}
                  </div>
                </div>

                {/* Items */}
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Items</p>
                  <div className="space-y-2">
                    {orderDetail.items?.map((item: any, i: number) => (
                      <div key={i} className="flex items-center gap-3 p-2 rounded-lg">
                        <Pill className="size-4 text-primary/40 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{item.name}</p>
                          <p className="text-xs text-muted-foreground">Qty: {item.quantity} × {formatCurrency(item.price)}</p>
                          {item.kitCustomization && (
                            <p className="mt-0.5 text-[10px] leading-relaxed text-primary/80">
                              Customized: {item.kitCustomization.items
                                .map((line: any) => `${line.name} × ${line.quantity}`)
                                .join(" · ")}
                            </p>
                          )}
                        </div>
                        <p className="text-sm font-semibold">{formatCurrency(item.price * item.quantity)}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <Separator />

                {/* Payment Summary */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Payment</p>
                    <p className="text-sm">Method: <span className="font-medium capitalize">{orderDetail.paymentMethod === "cod" ? "COD" : "Online"}</span></p>
                    <div className="flex items-center gap-2">
                      <p className="text-sm">Status:</p>
                      <Badge className={`text-[10px] capitalize ${
                        orderDetail.paymentStatus === "paid" ? "bg-green-100 text-green-800" :
                        orderDetail.paymentStatus === "failed" ? "bg-red-100 text-red-800" :
                        "bg-yellow-100 text-yellow-800"
                      }`}>{orderDetail.paymentStatus || "Pending"}</Badge>
                    </div>
                    {orderDetail.razorpayPaymentId && (
                      <div className="mt-2 rounded-lg bg-muted/50 p-2">
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Transaction ID</p>
                        <p className="text-xs font-mono font-medium break-all">{orderDetail.razorpayPaymentId}</p>
                      </div>
                    )}
                    {orderDetail.razorpayOrderId && (
                      <div className="mt-1.5 rounded-lg bg-muted/50 p-2">
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Razorpay Order ID</p>
                        <p className="text-xs font-mono font-medium break-all">{orderDetail.razorpayOrderId}</p>
                      </div>
                    )}
                    <p className="text-sm mt-1">Subtotal: <span className="font-medium">{formatCurrency(orderDetail.subtotal)}</span></p>
                    {orderDetail.discount > 0 && <p className="text-sm">Discount: <span className="font-medium text-green-600">-{formatCurrency(orderDetail.discount)}</span></p>}
                    {orderDetail.tax > 0 && <p className="text-sm">GST: <span className="font-medium">{formatCurrency(orderDetail.tax)}</span></p>}
                    <p className="text-sm">Delivery: <span className="font-medium">{orderDetail.deliveryFee === 0 ? "Free" : formatCurrency(orderDetail.deliveryFee)}</span></p>
                    <p className="text-sm font-bold mt-1">Total: {formatCurrency(orderDetail.totalAmount)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                      <MapPin className="size-3" /> Delivery Address
                    </p>
                    <div className="space-y-1">
                      {orderDetail.address && (
                        <>
                          <p className="text-sm font-medium text-foreground">{orderDetail.address.fullName}</p>
                          <p className="text-xs text-muted-foreground">Phone: {orderDetail.address.phone}</p>
                        </>
                      )}
                      <p className="text-sm text-muted-foreground leading-relaxed">{orderDetail.shippingAddress}</p>
                      {orderDetail.address && (
                        <p className="text-xs text-muted-foreground capitalize">{orderDetail.address.addressType} address</p>
                      )}
                    </div>
                    {/* Delivery Map — geocodes address text when coordinates are missing */}
                    <DeliveryMap
                      latitude={orderDetail.deliveryLatitude ?? orderDetail.address?.latitude ?? null}
                      longitude={orderDetail.deliveryLongitude ?? orderDetail.address?.longitude ?? null}
                      addressText={orderDetail.shippingAddress}
                    />
                  </div>
                </div>

                {/* Prescription */}
                {orderDetail.prescriptionId && (
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                    <p className="text-xs font-semibold text-blue-700 flex items-center gap-1">
                      <FileText className="size-3" /> Prescription linked to this order
                    </p>
                  </div>
                )}

                {/* Notes */}
                {orderDetail.notes && (
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Notes</p>
                    <p className="text-sm text-muted-foreground">{orderDetail.notes}</p>
                  </div>
                )}

                <div className="text-xs text-muted-foreground">
                  Placed: {new Date(orderDetail.createdAt).toLocaleString("en-IN")} · Last updated: {new Date(orderDetail.updatedAt).toLocaleString("en-IN")}
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add delivery partner account */}
      <Dialog open={showAddDeliveryBoy} onOpenChange={setShowAddDeliveryBoy}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add delivery boy</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateDeliveryBoy} className="space-y-3">
            <div>
              <Label htmlFor="delivery-boy-name">Full name</Label>
              <Input
                id="delivery-boy-name"
                value={newDeliveryBoy.name}
                onChange={(event) =>
                  setNewDeliveryBoy((prev) => ({ ...prev, name: event.target.value }))
                }
                placeholder="Delivery partner name"
                required
              />
            </div>
            <div>
              <Label htmlFor="delivery-boy-phone">Phone number</Label>
              <Input
                id="delivery-boy-phone"
                type="tel"
                value={newDeliveryBoy.phone}
                onChange={(event) =>
                  setNewDeliveryBoy((prev) => ({ ...prev, phone: event.target.value }))
                }
                placeholder="10-digit phone number"
                required
              />
            </div>
            <div>
              <Label htmlFor="delivery-boy-password">Password</Label>
              <Input
                id="delivery-boy-password"
                type="password"
                value={newDeliveryBoy.password}
                onChange={(event) =>
                  setNewDeliveryBoy((prev) => ({ ...prev, password: event.target.value }))
                }
                placeholder="At least 8 characters"
                minLength={8}
                required
              />
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              The delivery partner signs in at <span className="font-medium">/delivery/login</span>{" "}
              with this phone number and password, and only sees orders assigned to them.
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowAddDeliveryBoy(false)}
                disabled={addingDeliveryBoy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="gradient-primary text-white"
                disabled={addingDeliveryBoy}
              >
                {addingDeliveryBoy ? <Loader2 className="size-4 animate-spin mr-1.5" /> : null}
                Create account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
