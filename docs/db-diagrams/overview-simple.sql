-- FlexTrip overview: 7 domain tables, same as overview.png (for dbdiagram.io, PostgreSQL import)

CREATE TABLE "Auth_Identity" (
  "id" varchar PRIMARY KEY,
  "User" varchar,
  "UserRole" varchar,
  "AuthProvider" varchar,
  "AuthSession" varchar,
  "KycApplication" varchar,
  "TravelPreference" varchar
);

CREATE TABLE "Profiles_Admin" (
  "id" varchar PRIMARY KEY,
  "auth_identity_id" varchar,
  "ProviderProfile" varchar,
  "ProviderApplication" varchar,
  "AdminProfile" varchar,
  "StaffProfile" varchar,
  "StaffAssignmentRule" varchar,
  "SystemConfig" varchar,
  "AuditLog" varchar,
  "FaqArticle" varchar,
  "ModerationTerm" varchar
);

CREATE TABLE "Listing_Search" (
  "id" varchar PRIMARY KEY,
  "profiles_admin_id" varchar,
  "Listing" varchar,
  "ListingAvailability" varchar,
  "ListingPriceConfig" varchar,
  "PriceHistory" varchar,
  "ListingEmbedding" varchar,
  "SearchHistory" varchar,
  "Wishlist" varchar,
  "ListingFlag" varchar
);

CREATE TABLE "Booking_Contract" (
  "id" varchar PRIMARY KEY,
  "auth_identity_id" varchar,
  "listing_search_id" varchar,
  "Cart" varchar,
  "CartItem" varchar,
  "Booking" varchar,
  "BookingModifyRequest" varchar,
  "Contract" varchar,
  "Review" varchar,
  "ReviewReport" varchar
);

CREATE TABLE "Payment_Finance" (
  "id" varchar PRIMARY KEY,
  "booking_contract_id" varchar,
  "Payment" varchar,
  "PaymentMethod" varchar,
  "Wallet" varchar,
  "WalletTransaction" varchar,
  "TopupRecord" varchar,
  "RefundRecord" varchar,
  "PaymentWebhookLog" varchar,
  "CommissionLedger" varchar,
  "PlatformEscrow" varchar,
  "Payout" varchar,
  "WithdrawRequest" varchar
);

CREATE TABLE "Communication_Support" (
  "id" varchar PRIMARY KEY,
  "booking_contract_id" varchar,
  "Conversation" varchar,
  "Message" varchar,
  "AiChatConversation" varchar,
  "Notification" varchar,
  "Dispute" varchar,
  "StaffMediation" varchar,
  "SupportTicket" varchar
);

CREATE TABLE "Promo_Loyalty" (
  "id" varchar PRIMARY KEY,
  "payment_finance_id" varchar,
  "Voucher" varchar,
  "VoucherRedemption" varchar,
  "PromoBudget" varchar,
  "LoyaltyAccount" varchar,
  "LoyaltyReward" varchar,
  "Referral" varchar,
  "ProviderIncentive" varchar
);

ALTER TABLE "Profiles_Admin" ADD FOREIGN KEY ("auth_identity_id") REFERENCES "Auth_Identity" ("id");
ALTER TABLE "Listing_Search" ADD FOREIGN KEY ("profiles_admin_id") REFERENCES "Profiles_Admin" ("id");
ALTER TABLE "Booking_Contract" ADD FOREIGN KEY ("auth_identity_id") REFERENCES "Auth_Identity" ("id");
ALTER TABLE "Booking_Contract" ADD FOREIGN KEY ("listing_search_id") REFERENCES "Listing_Search" ("id");
ALTER TABLE "Payment_Finance" ADD FOREIGN KEY ("booking_contract_id") REFERENCES "Booking_Contract" ("id");
ALTER TABLE "Communication_Support" ADD FOREIGN KEY ("booking_contract_id") REFERENCES "Booking_Contract" ("id");
ALTER TABLE "Promo_Loyalty" ADD FOREIGN KEY ("payment_finance_id") REFERENCES "Payment_Finance" ("id");
