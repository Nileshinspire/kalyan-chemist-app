/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as addresses from "../addresses.js";
import type * as admin from "../admin.js";
import type * as adminBrands from "../adminBrands.js";
import type * as adminCategories from "../adminCategories.js";
import type * as adminHealthKits from "../adminHealthKits.js";
import type * as adminHealthTracker from "../adminHealthTracker.js";
import type * as adminInventory from "../adminInventory.js";
import type * as adminMemberships from "../adminMemberships.js";
import type * as adminProducts from "../adminProducts.js";
import type * as adminRefills from "../adminRefills.js";
import type * as adminSettings from "../adminSettings.js";
import type * as appointments from "../appointments.js";
import type * as auth from "../auth.js";
import type * as auth_emailOtp from "../auth/emailOtp.js";
import type * as auth_phoneOtp from "../auth/phoneOtp.js";
import type * as auth_phonePassword from "../auth/phonePassword.js";
import type * as availabilityNotifications from "../availabilityNotifications.js";
import type * as batchAllocationCore from "../batchAllocationCore.js";
import type * as batches from "../batches.js";
import type * as brandEnrichment from "../brandEnrichment.js";
import type * as campaignAudit from "../campaignAudit.js";
import type * as campaigns from "../campaigns.js";
import type * as cart from "../cart.js";
import type * as categories from "../categories.js";
import type * as chatbot from "../chatbot.js";
import type * as chatbotInternal from "../chatbotInternal.js";
import type * as chatbotLlm from "../chatbotLlm.js";
import type * as couponLogic from "../couponLogic.js";
import type * as couponRedemptions from "../couponRedemptions.js";
import type * as coupons from "../coupons.js";
import type * as courier from "../courier.js";
import type * as crons from "../crons.js";
import type * as deliveryAdmin from "../deliveryAdmin.js";
import type * as deliveryConfig from "../deliveryConfig.js";
import type * as deliveryTracking from "../deliveryTracking.js";
import type * as deliveryTrackingCore from "../deliveryTrackingCore.js";
import type * as discountEngine from "../discountEngine.js";
import type * as discountHighlights from "../discountHighlights.js";
import type * as doctors from "../doctors.js";
import type * as emailService from "../emailService.js";
import type * as familyHealth from "../familyHealth.js";
import type * as healthKits from "../healthKits.js";
import type * as healthKitsCore from "../healthKitsCore.js";
import type * as healthTracker from "../healthTracker.js";
import type * as http from "../http.js";
import type * as labTests from "../labTests.js";
import type * as localization from "../localization.js";
import type * as masterCatalog from "../masterCatalog.js";
import type * as masterCatalogCore from "../masterCatalogCore.js";
import type * as memberships from "../memberships.js";
import type * as messageCampaigns from "../messageCampaigns.js";
import type * as messageCenter from "../messageCenter.js";
import type * as messageCenterCore from "../messageCenterCore.js";
import type * as messageDelivery from "../messageDelivery.js";
import type * as messageDispatch from "../messageDispatch.js";
import type * as notifications from "../notifications.js";
import type * as orderNotifications from "../orderNotifications.js";
import type * as orderWorkflow from "../orderWorkflow.js";
import type * as orderWorkflowCore from "../orderWorkflowCore.js";
import type * as orders from "../orders.js";
import type * as pillReminderDispatchCore from "../pillReminderDispatchCore.js";
import type * as pillReminders from "../pillReminders.js";
import type * as pillRingtoneCore from "../pillRingtoneCore.js";
import type * as pillScheduleCore from "../pillScheduleCore.js";
import type * as prescriptionCore from "../prescriptionCore.js";
import type * as prescriptionServer from "../prescriptionServer.js";
import type * as prescriptionValidation from "../prescriptionValidation.js";
import type * as prescriptions from "../prescriptions.js";
import type * as productBackfill from "../productBackfill.js";
import type * as productCatalogCache from "../productCatalogCache.js";
import type * as productCatalogSources from "../productCatalogSources.js";
import type * as productContent from "../productContent.js";
import type * as productDataProvider from "../productDataProvider.js";
import type * as productImageRepair from "../productImageRepair.js";
import type * as productImageResolver from "../productImageResolver.js";
import type * as productImageSearch from "../productImageSearch.js";
import type * as productInfo from "../productInfo.js";
import type * as productMetadataResolver from "../productMetadataResolver.js";
import type * as productPromotion from "../productPromotion.js";
import type * as productReference from "../productReference.js";
import type * as products from "../products.js";
import type * as publicBrands from "../publicBrands.js";
import type * as publicProducts from "../publicProducts.js";
import type * as pushDelivery from "../pushDelivery.js";
import type * as pushSubscriptions from "../pushSubscriptions.js";
import type * as razorpay from "../razorpay.js";
import type * as razorpayActions from "../razorpayActions.js";
import type * as referralWallet from "../referralWallet.js";
import type * as referralWalletCore from "../referralWalletCore.js";
import type * as refillSuggestionCore from "../refillSuggestionCore.js";
import type * as refillSuggestions from "../refillSuggestions.js";
import type * as refills from "../refills.js";
import type * as reminders from "../reminders.js";
import type * as restockAlerts from "../restockAlerts.js";
import type * as reviews from "../reviews.js";
import type * as seed from "../seed.js";
import type * as smsDiagnostics from "../smsDiagnostics.js";
import type * as smsService from "../smsService.js";
import type * as stockReservations from "../stockReservations.js";
import type * as testimonials from "../testimonials.js";
import type * as users from "../users.js";
import type * as whatsapp from "../whatsapp.js";
import type * as whatsappConversations from "../whatsappConversations.js";
import type * as whatsappEnquiries from "../whatsappEnquiries.js";
import type * as whatsappService from "../whatsappService.js";
import type * as whatsappWebhook from "../whatsappWebhook.js";
import type * as wishlist from "../wishlist.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  addresses: typeof addresses;
  admin: typeof admin;
  adminBrands: typeof adminBrands;
  adminCategories: typeof adminCategories;
  adminHealthKits: typeof adminHealthKits;
  adminHealthTracker: typeof adminHealthTracker;
  adminInventory: typeof adminInventory;
  adminMemberships: typeof adminMemberships;
  adminProducts: typeof adminProducts;
  adminRefills: typeof adminRefills;
  adminSettings: typeof adminSettings;
  appointments: typeof appointments;
  auth: typeof auth;
  "auth/emailOtp": typeof auth_emailOtp;
  "auth/phoneOtp": typeof auth_phoneOtp;
  "auth/phonePassword": typeof auth_phonePassword;
  availabilityNotifications: typeof availabilityNotifications;
  batchAllocationCore: typeof batchAllocationCore;
  batches: typeof batches;
  brandEnrichment: typeof brandEnrichment;
  campaignAudit: typeof campaignAudit;
  campaigns: typeof campaigns;
  cart: typeof cart;
  categories: typeof categories;
  chatbot: typeof chatbot;
  chatbotInternal: typeof chatbotInternal;
  chatbotLlm: typeof chatbotLlm;
  couponLogic: typeof couponLogic;
  couponRedemptions: typeof couponRedemptions;
  coupons: typeof coupons;
  courier: typeof courier;
  crons: typeof crons;
  deliveryAdmin: typeof deliveryAdmin;
  deliveryConfig: typeof deliveryConfig;
  deliveryTracking: typeof deliveryTracking;
  deliveryTrackingCore: typeof deliveryTrackingCore;
  discountEngine: typeof discountEngine;
  discountHighlights: typeof discountHighlights;
  doctors: typeof doctors;
  emailService: typeof emailService;
  familyHealth: typeof familyHealth;
  healthKits: typeof healthKits;
  healthKitsCore: typeof healthKitsCore;
  healthTracker: typeof healthTracker;
  http: typeof http;
  labTests: typeof labTests;
  localization: typeof localization;
  masterCatalog: typeof masterCatalog;
  masterCatalogCore: typeof masterCatalogCore;
  memberships: typeof memberships;
  messageCampaigns: typeof messageCampaigns;
  messageCenter: typeof messageCenter;
  messageCenterCore: typeof messageCenterCore;
  messageDelivery: typeof messageDelivery;
  messageDispatch: typeof messageDispatch;
  notifications: typeof notifications;
  orderNotifications: typeof orderNotifications;
  orderWorkflow: typeof orderWorkflow;
  orderWorkflowCore: typeof orderWorkflowCore;
  orders: typeof orders;
  pillReminderDispatchCore: typeof pillReminderDispatchCore;
  pillReminders: typeof pillReminders;
  pillRingtoneCore: typeof pillRingtoneCore;
  pillScheduleCore: typeof pillScheduleCore;
  prescriptionCore: typeof prescriptionCore;
  prescriptionServer: typeof prescriptionServer;
  prescriptionValidation: typeof prescriptionValidation;
  prescriptions: typeof prescriptions;
  productBackfill: typeof productBackfill;
  productCatalogCache: typeof productCatalogCache;
  productCatalogSources: typeof productCatalogSources;
  productContent: typeof productContent;
  productDataProvider: typeof productDataProvider;
  productImageRepair: typeof productImageRepair;
  productImageResolver: typeof productImageResolver;
  productImageSearch: typeof productImageSearch;
  productInfo: typeof productInfo;
  productMetadataResolver: typeof productMetadataResolver;
  productPromotion: typeof productPromotion;
  productReference: typeof productReference;
  products: typeof products;
  publicBrands: typeof publicBrands;
  publicProducts: typeof publicProducts;
  pushDelivery: typeof pushDelivery;
  pushSubscriptions: typeof pushSubscriptions;
  razorpay: typeof razorpay;
  razorpayActions: typeof razorpayActions;
  referralWallet: typeof referralWallet;
  referralWalletCore: typeof referralWalletCore;
  refillSuggestionCore: typeof refillSuggestionCore;
  refillSuggestions: typeof refillSuggestions;
  refills: typeof refills;
  reminders: typeof reminders;
  restockAlerts: typeof restockAlerts;
  reviews: typeof reviews;
  seed: typeof seed;
  smsDiagnostics: typeof smsDiagnostics;
  smsService: typeof smsService;
  stockReservations: typeof stockReservations;
  testimonials: typeof testimonials;
  users: typeof users;
  whatsapp: typeof whatsapp;
  whatsappConversations: typeof whatsappConversations;
  whatsappEnquiries: typeof whatsappEnquiries;
  whatsappService: typeof whatsappService;
  whatsappWebhook: typeof whatsappWebhook;
  wishlist: typeof wishlist;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
