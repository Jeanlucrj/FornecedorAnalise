-- Migration: Add API Keys, Webhooks, and ERP Integrations (SAP Ariba, TOTVS Protheus, Sankhya)

CREATE TABLE IF NOT EXISTS public.api_keys (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id varchar NOT NULL REFERENCES public.users(id),
  name varchar NOT NULL,
  key_prefix varchar NOT NULL,
  key_hash varchar NOT NULL UNIQUE,
  scopes jsonb DEFAULT '["validate","read"]'::jsonb,
  is_active boolean DEFAULT true,
  last_used_at timestamp,
  expires_at timestamp,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IDX_api_keys_user_id" ON public.api_keys (user_id);
CREATE INDEX IF NOT EXISTS "IDX_api_keys_key_hash" ON public.api_keys (key_hash);

CREATE TABLE IF NOT EXISTS public.webhook_endpoints (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id varchar NOT NULL REFERENCES public.users(id),
  name varchar NOT NULL,
  url text NOT NULL,
  signing_secret text NOT NULL,
  events jsonb DEFAULT '["validation.completed","supplier.risk_alert"]'::jsonb,
  payload_format varchar DEFAULT 'standard',
  is_active boolean DEFAULT true,
  last_triggered_at timestamp,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
  webhook_id varchar NOT NULL REFERENCES public.webhook_endpoints(id) ON DELETE CASCADE,
  user_id varchar NOT NULL REFERENCES public.users(id),
  event varchar NOT NULL,
  payload jsonb,
  status varchar NOT NULL,
  http_status integer,
  response_body text,
  error_message text,
  duration_ms integer,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IDX_webhook_deliveries_webhook_id" ON public.webhook_deliveries (webhook_id);
CREATE INDEX IF NOT EXISTS "IDX_webhook_deliveries_user_id" ON public.webhook_deliveries (user_id);

CREATE TABLE IF NOT EXISTS public.erp_integrations (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id varchar NOT NULL REFERENCES public.users(id),
  provider varchar NOT NULL,
  name varchar NOT NULL,
  base_url text NOT NULL,
  endpoint_path text,
  auth_type varchar NOT NULL,
  config jsonb,
  encrypted_secrets text,
  auto_sync boolean DEFAULT false,
  auto_block_critical boolean DEFAULT false,
  is_active boolean DEFAULT true,
  last_sync_at timestamp,
  last_status varchar,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IDX_erp_integrations_user_id" ON public.erp_integrations (user_id);

CREATE TABLE IF NOT EXISTS public.erp_sync_logs (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,
  integration_id varchar NOT NULL REFERENCES public.erp_integrations(id) ON DELETE CASCADE,
  user_id varchar NOT NULL REFERENCES public.users(id),
  validation_id varchar REFERENCES public.validations(id),
  supplier_id varchar REFERENCES public.suppliers(id),
  provider varchar NOT NULL,
  status varchar NOT NULL,
  http_status integer,
  request_payload jsonb,
  response_body text,
  error_message text,
  duration_ms integer,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "IDX_erp_sync_logs_integration_id" ON public.erp_sync_logs (integration_id);
CREATE INDEX IF NOT EXISTS "IDX_erp_sync_logs_user_id" ON public.erp_sync_logs (user_id);
