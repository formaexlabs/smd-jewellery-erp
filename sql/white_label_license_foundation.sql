-- White-label jewellery ERP: private administrative licensing foundation.
-- This migration is ADDITIVE; it DOES NOT tenantize or expose erp.* business tables.
-- Run only in the dedicated SMD Jewellery ERP Supabase project; never Bankverto.
-- No customer email addresses, tokens, photos, or paid records are seeded here.
BEGIN;

CREATE SCHEMA IF NOT EXISTS erp_control;
REVOKE ALL ON SCHEMA erp_control FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS erp_control.jewellers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trading_name text NOT NULL CHECK (length(btrim(trading_name)) BETWEEN 1 AND 160),
    approved_email text NOT NULL UNIQUE
        CHECK (
            approved_email = lower(btrim(approved_email))
            AND approved_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
            AND length(approved_email) <= 254
        ),
    -- Server binds this only after independently verifying the Supabase Auth
    -- magic-link session. A typed email is NOT proof of identity.
    auth_user_id uuid UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS erp_control.licenses (
    jeweller_id uuid PRIMARY KEY REFERENCES erp_control.jewellers(id) ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','ACTIVE','SUSPENDED')),
    expires_at timestamptz NOT NULL DEFAULT now(),
    last_renewed_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS erp_control.branding (
    jeweller_id uuid PRIMARY KEY REFERENCES erp_control.jewellers(id) ON DELETE RESTRICT,
    display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 160),
    primary_hex text NOT NULL DEFAULT '#172735'
        CHECK (primary_hex ~ '^#[0-9A-Fa-f]{6}$'),
    accent_hex text NOT NULL DEFAULT '#C2A068'
        CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
    -- Object keys only: no untrusted URLs, no secrets, no client-supplied paths.
    logo_storage_key text NOT NULL DEFAULT ''
        CHECK (
            logo_storage_key = ''
            OR (length(logo_storage_key) <= 200
                AND logo_storage_key ~ '^[a-z0-9/_-]+[.](png|webp)$'
                AND position('..' IN logo_storage_key) = 0)
        ),
    receipt_footer text NOT NULL DEFAULT '' CHECK (length(receipt_footer) <= 500),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS erp_control.cash_renewals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    jeweller_id uuid NOT NULL REFERENCES erp_control.jewellers(id) ON DELETE RESTRICT,
    -- Use the real cash-receipt reference; duplicate submissions fail atomically.
    receipt_reference text NOT NULL UNIQUE
        CHECK (length(btrim(receipt_reference)) BETWEEN 1 AND 100),
    cash_amount_inr numeric(14, 2)
        CHECK (cash_amount_inr IS NULL OR cash_amount_inr > 0),
    previous_expiry timestamptz NOT NULL,
    renewed_until timestamptz NOT NULL CHECK (renewed_until > previous_expiry),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    note text NOT NULL DEFAULT '' CHECK (length(note) <= 500)
);

-- Cash payment history is append-only. Corrections require separate auditable
-- adjustment workflows; no UPDATE or DELETE of already recorded receipts.
CREATE OR REPLACE FUNCTION erp_control.reject_renewal_history_rewrite()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    RAISE EXCEPTION 'Cash renewal history is append-only';
END;
$$;

CREATE TRIGGER cash_renewals_immutable
BEFORE UPDATE OR DELETE ON erp_control.cash_renewals
FOR EACH ROW EXECUTE FUNCTION erp_control.reject_renewal_history_rewrite();

-- ONLY a privileged database administrator may invoke this function; never
-- grant it to client/anonymous roles. It updates the licence and writes the
-- cash receipt together, in one database transaction.
CREATE OR REPLACE FUNCTION erp_control.admin_renew_one_year(
    p_email text,
    p_receipt_reference text,
    p_cash_amount_inr numeric DEFAULT NULL,
    p_note text DEFAULT ''
)
RETURNS TABLE (
    jeweller_id uuid,
    previous_expiry timestamptz,
    renewed_until timestamptz
)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
    v_jeweller_id uuid;
    v_previous timestamptz;
    v_renewed timestamptz;
    v_receipt text;
BEGIN
    IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN
        RAISE EXCEPTION 'Approved email is required';
    END IF;
    v_receipt := nullif(btrim(p_receipt_reference), '');
    IF v_receipt IS NULL OR length(v_receipt) > 100 THEN
        RAISE EXCEPTION 'Unique cash receipt reference is required';
    END IF;
    IF p_cash_amount_inr IS NOT NULL AND p_cash_amount_inr <= 0 THEN
        RAISE EXCEPTION 'Cash amount must be positive';
    END IF;
    IF p_note IS NULL OR length(p_note) > 500 THEN
        RAISE EXCEPTION 'Renewal note must be 0-500 characters';
    END IF;

    SELECT j.id, l.expires_at INTO v_jeweller_id, v_previous
    FROM erp_control.jewellers AS j
    JOIN erp_control.licenses AS l ON l.jeweller_id = j.id
    WHERE j.approved_email = lower(btrim(p_email))
      AND l.status <> 'SUSPENDED'
    FOR UPDATE OF l;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Email is not approved or licence is suspended';
    END IF;

    -- One calendar year from the later of current expiry or current time.
    -- This preserves remaining prepaid time. A reused receipt is rejected by
    -- the unique constraint; the entire transaction rolls back on failure.
    v_renewed := greatest(v_previous, now()) + interval '1 year';
    INSERT INTO erp_control.cash_renewals (
        jeweller_id, receipt_reference, cash_amount_inr,
        previous_expiry, renewed_until, note
    ) VALUES (
        v_jeweller_id, v_receipt, p_cash_amount_inr,
        v_previous, v_renewed, p_note
    );

    UPDATE erp_control.licenses
    SET expires_at = v_renewed, status = 'ACTIVE',
        last_renewed_at = now(), updated_at = now()
    WHERE erp_control.licenses.jeweller_id = v_jeweller_id;

    RETURN QUERY SELECT v_jeweller_id, v_previous, v_renewed;
END;
$$;

-- Private admin schema: block ALL direct Data API roles. RLS is enabled
-- defensively with no client policy, so publishable keys cannot access data.
ALTER TABLE erp_control.jewellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_control.licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_control.branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE erp_control.cash_renewals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA erp_control FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA erp_control FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA erp_control FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA erp_control REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA erp_control REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA erp_control REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
