-- v0.5 integrity hardening: reinforce one finished jewellery item per stock record.
-- Only for independent SMD Supabase project.
ALTER TABLE erp.items
 ADD CONSTRAINT chk_smd_unique_jewellery_piece_count
 CHECK (kind <> 'JEWELLERY' OR pieces = 1);
