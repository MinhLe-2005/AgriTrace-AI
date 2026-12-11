-- Existing Warehouse databases with P01..P09 already installed.
-- Run with psql -f Upgrade-Warehouse.sql using the database owner's connection.
-- Each upgrade is transactional and can be rerun; execution stops on the first error.
\set ON_ERROR_STOP on
\ir P10_partial_reservations.sql
\ir P11_transfer_receiving.sql
\ir P12_inventory_indexes.sql
\ir P13_legacy_schema_alignment.sql
\ir P14_outbound_shipment.sql
\ir P15_multi_warehouse_logistics.sql
\ir P16_multi_warehouse_zones.sql
\ir P17_warehouse_domain_hardening.sql
\ir P18_inbound_defect_and_warehouse_routing.sql
\ir P19_defect_evidence_and_farmer_ack.sql
