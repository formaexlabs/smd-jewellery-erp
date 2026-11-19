-- Stage 3: immutable physical stone allocations into existing measured jewellery.
-- New clean rebuild database only. Apply after 001 and 002.
BEGIN;

CREATE TABLE jewellery_stone_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  jewellery_item_id uuid NOT NULL,
  source_packet_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  pieces integer NOT NULL CHECK(pieces BETWEEN 1 AND 10000000),
  carats numeric(18,3) NOT NULL CHECK(carats > 0 AND carats <= 999999999999),
  reason varchar(300) NOT NULL CHECK(length(trim(reason)) >= 8),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(organisation_id,jewellery_item_id)
    REFERENCES inventory_items(organisation_id,id),
  FOREIGN KEY(organisation_id,source_packet_id)
    REFERENCES stone_packets(organisation_id,id),
  FOREIGN KEY(organisation_id,created_by)
    REFERENCES memberships(organisation_id,user_id),
  UNIQUE(organisation_id,operation_id)
);
CREATE INDEX jewellery_stone_allocations_piece_idx
  ON jewellery_stone_allocations(organisation_id,jewellery_item_id,created_at,id);
CREATE INDEX jewellery_stone_allocations_packet_idx
  ON jewellery_stone_allocations(organisation_id,source_packet_id);

-- Never rewrite a posted allocation. Future returns will use a compensating
-- stock movement and a separate explicit reversal workflow.
CREATE TRIGGER jewellery_stone_allocations_immutable
  BEFORE UPDATE OR DELETE ON jewellery_stone_allocations
  FOR EACH ROW EXECUTE FUNCTION smd_block_posted_changes();

COMMIT;
