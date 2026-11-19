"""Catalogue metadata for individual physical stock tags.

The custody engine remains authoritative for holder, ownership and book cost.
These optional records cannot silently alter monetary or metal balances.
No real customer photos, encrypted media or authenticated APIs are provided.
"""

CATALOGUE_SCHEMA = """
CREATE TABLE IF NOT EXISTS catalogue_profiles (
    tenant_id TEXT NOT NULL,
    tag TEXT NOT NULL,
    jewellery_type TEXT CHECK(jewellery_type IS NULL OR jewellery_type IN
      ('PLAIN_GOLD','DIAMOND_STUDDED','GEMSTONE_STUDDED','OTHER')),
    category TEXT CHECK(category IS NULL OR category IN
      ('RING','BANGLE','CHAIN','NECKLACE','EARRINGS','PENDANT','BRACELET','KADA','COIN','OTHER')),
    metal TEXT CHECK(metal IS NULL OR metal IN ('GOLD','SILVER','PLATINUM','MIXED')),
    purity TEXT,
    design_code TEXT, collection TEXT,
    gross_weight_g TEXT, net_weight_g TEXT,
    location TEXT, hallmark TEXT,
    stone_origin TEXT CHECK(stone_origin IS NULL OR stone_origin IN ('NATURAL','LAB_GROWN','UNDETERMINED')),
    stone_shape TEXT,
    stone_count INTEGER CHECK(stone_count IS NULL OR stone_count >= 0),
    stone_colour TEXT, stone_clarity TEXT,
    certificate_lab TEXT, certificate_number TEXT,
    PRIMARY KEY (tenant_id,tag),
    FOREIGN KEY (tenant_id,tag) REFERENCES stock(tenant_id,tag)
);
CREATE INDEX IF NOT EXISTS catalogue_category_idx
  ON catalogue_profiles(tenant_id,jewellery_type,category,metal,purity);
CREATE TABLE IF NOT EXISTS catalogue_photo_manifest (
    tenant_id TEXT NOT NULL, tag TEXT NOT NULL,
    media_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('PRIMARY','DETAIL')),
    sha256 TEXT NOT NULL CHECK(length(sha256)=64),
    mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp')),
    byte_length INTEGER NOT NULL CHECK(byte_length>0),
    private_storage_key TEXT NOT NULL,
    PRIMARY KEY(tenant_id,tag,media_id),
    FOREIGN KEY(tenant_id,tag) REFERENCES stock(tenant_id,tag)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_primary_photo_per_tag
  ON catalogue_photo_manifest(tenant_id,tag) WHERE role='PRIMARY';
"""
