import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgTable,
  timestamp,
  varchar,
  text,
  integer,
  boolean,
  decimal,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Session storage table for Replit Auth
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// User storage table for Replit Auth
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: varchar("email").unique().notNull(),
  password: text("password").notNull().default(''),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  plan: varchar("plan").default("free"), // free, professional, enterprise
  planUpdatedAt: timestamp("plan_updated_at"),
  apiUsage: integer("api_usage").default(0),
  apiLimit: integer("api_limit").default(5),
  // Notification settings
  notificationsEnabled: boolean("notifications_enabled").default(true),
  autoRefreshEnabled: boolean("auto_refresh_enabled").default(false),
  monitoringFrequency: varchar("monitoring_frequency").default("daily"), // daily, weekly, monthly
  emailNotifications: boolean("email_notifications").default(false),
  whatsappNotifications: boolean("whatsapp_notifications").default(false),
  notificationEmail: varchar("notification_email"),
  whatsappNumber: varchar("whatsapp_number"),
  // New profile fields
  document: varchar("document"), // CPF or CNPJ
  phone: varchar("phone"),
  state: varchar("state"),
  city: varchar("city"),
  // Admin and login tracking
  isAdmin: boolean("is_admin").default(false),
  approvalStatus: varchar("approval_status").default("approved"), // pending, approved, rejected
  requestedPlan: varchar("requested_plan"),
  mustChangePassword: boolean("must_change_password").default(false),
  approvedAt: timestamp("approved_at"),
  registrationIp: varchar("registration_ip", { length: 64 }),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("IDX_users_registration_ip").on(table.registrationIp),
]);

// Admins table
export const admins = pgTable("admins", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: varchar("username").unique().notNull(),
  password: text("password").notNull(),
  email: varchar("email").unique().notNull(),
  isActive: boolean("is_active").default(true),
  lastLoginAt: timestamp("last_login_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Suppliers table
export const suppliers = pgTable("suppliers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  cnpj: varchar("cnpj", { length: 18 }).notNull().unique(),
  companyName: text("company_name").notNull(),
  tradeName: text("trade_name"),
  legalStatus: varchar("legal_status"), // ATIVA, SUSPENSA, BAIXADA
  legalSituation: varchar("legal_situation"), // REGULAR, IRREGULAR
  companySize: varchar("company_size"), // MICRO, PEQUENO, MEDIO, GRANDE
  cnaeCode: varchar("cnae_code"),
  cnaeDescription: text("cnae_description"),
  openingDate: timestamp("opening_date"),
  shareCapital: decimal("share_capital", { precision: 15, scale: 2 }),
  address: text("address"),
  city: varchar("city"),
  state: varchar("state", { length: 2 }),
  zipCode: varchar("zip_code", { length: 20 }),
  phone: varchar("phone"),
  email: varchar("email"),
  ticker: varchar("ticker", { length: 10 }),
  legalNature: text("legal_nature"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Partners/Shareholders table
export const partners = pgTable("partners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  supplierId: varchar("supplier_id").references(() => suppliers.id),
  name: text("name").notNull(),
  cpfCnpj: varchar("cpf_cnpj"),
  qualification: varchar("qualification"), // Administrator, Partner, etc.
  sharePercentage: decimal("share_percentage", { precision: 5, scale: 2 }),
  entryDate: timestamp("entry_date"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Validations table
export const validations = pgTable("validations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  supplierId: varchar("supplier_id").references(() => suppliers.id),
  score: integer("score").notNull(), // 0-100
  status: varchar("status").notNull(), // approved, attention, critical
  category: varchar("category"), // technology, services, industry, etc.
  analysisType: varchar("analysis_type").default("complete"), // quick, complete

  // Analysis results
  cadastralStatus: jsonb("cadastral_status"), // Receita Federal data
  financialHealth: jsonb("financial_health"), // Protests, bankruptcies, etc.
  certificates: jsonb("certificates"), // Federal, state, municipal, labor
  legalIssues: jsonb("legal_issues"), // Court processes, sanctions
  riskAnalysis: jsonb("risk_analysis"), // Compliance and risk assessment data
  financialMarketData: jsonb("financial_market_data"), // Stock price and valuation data

  // Metadata
  dataSource: varchar("data_source"), // API provider used
  apiCost: decimal("api_cost", { precision: 10, scale: 4 }),
  processingTime: integer("processing_time"), // milliseconds

  // Monitoring
  monitoringEnabled: boolean("monitoring_enabled").default(false),
  nextCheck: timestamp("next_check"),

  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Alerts table for monitoring
export const alerts = pgTable("alerts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  supplierId: varchar("supplier_id").references(() => suppliers.id),
  validationId: varchar("validation_id").references(() => validations.id),
  type: varchar("type").notNull(), // status_change, score_drop, certificate_expiry
  severity: varchar("severity").notNull(), // low, medium, high, critical
  title: text("title").notNull(),
  description: text("description"),
  isRead: boolean("is_read").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

// Activity Logs table
export const activityLogs = pgTable("activity_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id),
  adminId: varchar("admin_id").references(() => admins.id),
  action: varchar("action").notNull(),
  resource: varchar("resource"),
  resourceId: varchar("resource_id"),
  details: jsonb("details"),
  ipAddress: varchar("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("IDX_activity_logs_user_id").on(table.userId),
  index("IDX_activity_logs_admin_id").on(table.adminId),
  index("IDX_activity_logs_created_at").on(table.createdAt),
]);

// Public API Keys table
export const apiKeys = pgTable("api_keys", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  name: varchar("name").notNull(),
  keyPrefix: varchar("key_prefix").notNull(),
  keyHash: varchar("key_hash").notNull().unique(),
  scopes: jsonb("scopes").$type<string[]>().default(sql`'["validate","read"]'::jsonb`),
  isActive: boolean("is_active").default(true),
  lastUsedAt: timestamp("last_used_at"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("IDX_api_keys_user_id").on(table.userId),
  index("IDX_api_keys_key_hash").on(table.keyHash),
]);

// Outbound Webhooks table
export const webhookEndpoints = pgTable("webhook_endpoints", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  name: varchar("name").notNull(),
  url: text("url").notNull(),
  signingSecret: text("signing_secret").notNull(),
  events: jsonb("events").$type<string[]>().default(sql`'["validation.completed","supplier.risk_alert"]'::jsonb`),
  payloadFormat: varchar("payload_format").default("standard"), // standard, sap_ariba, totvs_protheus, sankhya
  isActive: boolean("is_active").default(true),
  lastTriggeredAt: timestamp("last_triggered_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Outbound Webhook Delivery Logs
export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  webhookId: varchar("webhook_id").notNull().references(() => webhookEndpoints.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id),
  event: varchar("event").notNull(),
  payload: jsonb("payload"),
  status: varchar("status").notNull(), // success, failed
  httpStatus: integer("http_status"),
  responseBody: text("response_body"),
  errorMessage: text("error_message"),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("IDX_webhook_deliveries_webhook_id").on(table.webhookId),
  index("IDX_webhook_deliveries_user_id").on(table.userId),
]);

// ERP Native Connectors (SAP Ariba, TOTVS Protheus, Sankhya)
export const erpIntegrations = pgTable("erp_integrations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id),
  provider: varchar("provider").notNull(), // sap_ariba, totvs_protheus, sankhya
  name: varchar("name").notNull(),
  baseUrl: text("base_url").notNull(),
  endpointPath: text("endpoint_path"),
  authType: varchar("auth_type").notNull(), // oauth2, basic, bearer, sankhya_gateway
  config: jsonb("config"), // realm, tenantId, username, appKey, oauthUrl, fieldMapping, etc.
  encryptedSecrets: text("encrypted_secrets"), // AES-256-GCM JSON
  autoSync: boolean("auto_sync").default(false),
  autoBlockCritical: boolean("auto_block_critical").default(false),
  isActive: boolean("is_active").default(true),
  lastSyncAt: timestamp("last_sync_at"),
  lastStatus: varchar("last_status"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (table) => [
  index("IDX_erp_integrations_user_id").on(table.userId),
]);

// ERP Push Sync Logs
export const erpSyncLogs = pgTable("erp_sync_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  integrationId: varchar("integration_id").notNull().references(() => erpIntegrations.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id),
  validationId: varchar("validation_id").references(() => validations.id),
  supplierId: varchar("supplier_id").references(() => suppliers.id),
  provider: varchar("provider").notNull(),
  status: varchar("status").notNull(), // success, failed
  httpStatus: integer("http_status"),
  requestPayload: jsonb("request_payload"),
  responseBody: text("response_body"),
  errorMessage: text("error_message"),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  index("IDX_erp_sync_logs_integration_id").on(table.integrationId),
  index("IDX_erp_sync_logs_user_id").on(table.userId),
]);

// Export schemas for validation
export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertSupplierSchema = createInsertSchema(suppliers).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertValidationSchema = createInsertSchema(validations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertPartnerSchema = createInsertSchema(partners).omit({
  id: true,
  createdAt: true,
});

export const insertAlertSchema = createInsertSchema(alerts).omit({
  id: true,
  createdAt: true,
});

export const insertAdminSchema = createInsertSchema(admins).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertActivityLogSchema = createInsertSchema(activityLogs).omit({
  id: true,
  createdAt: true,
});

export const insertApiKeySchema = createInsertSchema(apiKeys).omit({
  id: true,
  lastUsedAt: true,
  createdAt: true,
});

export const insertWebhookEndpointSchema = createInsertSchema(webhookEndpoints).omit({
  id: true,
  lastTriggeredAt: true,
  createdAt: true,
  updatedAt: true,
});

export const insertWebhookDeliverySchema = createInsertSchema(webhookDeliveries).omit({
  id: true,
  createdAt: true,
});

export const insertErpIntegrationSchema = createInsertSchema(erpIntegrations).omit({
  id: true,
  lastSyncAt: true,
  lastStatus: true,
  createdAt: true,
  updatedAt: true,
});

export const insertErpSyncLogSchema = createInsertSchema(erpSyncLogs).omit({
  id: true,
  createdAt: true,
});

// Types
export type UpsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type InsertSupplier = z.infer<typeof insertSupplierSchema>;
export type Supplier = typeof suppliers.$inferSelect;
export type InsertValidation = z.infer<typeof insertValidationSchema>;
export type Validation = typeof validations.$inferSelect;
export type InsertPartner = z.infer<typeof insertPartnerSchema>;
export type Partner = typeof partners.$inferSelect;
export type InsertAlert = z.infer<typeof insertAlertSchema>;
export type Alert = typeof alerts.$inferSelect;
export type InsertAdmin = z.infer<typeof insertAdminSchema>;
export type Admin = typeof admins.$inferSelect;
export type InsertActivityLog = z.infer<typeof insertActivityLogSchema>;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type InsertApiKey = z.infer<typeof insertApiKeySchema>;
export type ApiKey = typeof apiKeys.$inferSelect;
export type InsertWebhookEndpoint = z.infer<typeof insertWebhookEndpointSchema>;
export type WebhookEndpoint = typeof webhookEndpoints.$inferSelect;
export type InsertWebhookDelivery = z.infer<typeof insertWebhookDeliverySchema>;
export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
export type InsertErpIntegration = z.infer<typeof insertErpIntegrationSchema>;
export type ErpIntegration = typeof erpIntegrations.$inferSelect;
export type InsertErpSyncLog = z.infer<typeof insertErpSyncLogSchema>;
export type ErpSyncLog = typeof erpSyncLogs.$inferSelect;
