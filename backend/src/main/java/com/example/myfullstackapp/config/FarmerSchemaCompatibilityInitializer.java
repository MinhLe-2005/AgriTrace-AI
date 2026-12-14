package com.example.myfullstackapp.config;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;

/**
 * Ensures existing PostgreSQL column agri_products.image is widened to TEXT
 * so product DataURLs/long image URLs persist when Hibernate ddl-auto=update
 * runs against a pre-existing database schema.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class FarmerSchemaCompatibilityInitializer implements ApplicationRunner {

    private final ObjectProvider<DataSource> dataSourceProvider;

    @Override
    public void run(ApplicationArguments args) {
        DataSource dataSource = dataSourceProvider.getIfAvailable();
        if (dataSource == null) {
            return;
        }
        try (Connection conn = dataSource.getConnection()) {
            String dbName = conn.getMetaData().getDatabaseProductName();
            if (dbName != null && dbName.toLowerCase().contains("postgres")) {
                try (Statement st = conn.createStatement()) {
                    st.execute("ALTER TABLE IF EXISTS agri_products ALTER COLUMN image TYPE TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_order_items ALTER COLUMN image TYPE TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ALTER COLUMN refund_photo_url TYPE TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ALTER COLUMN refund_note TYPE TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ADD COLUMN IF NOT EXISTS admin_support_requested BOOLEAN DEFAULT FALSE");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ADD COLUMN IF NOT EXISTS admin_support_requested_at TIMESTAMPTZ");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ADD COLUMN IF NOT EXISTS delivery_proof_photo_url TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_shipment_tracking_events ADD COLUMN IF NOT EXISTS proof_photo_url TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_shipment_receipts ADD COLUMN IF NOT EXISTS proof_photo_url TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_order_messages ALTER COLUMN image_url TYPE TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_order_messages ADD COLUMN IF NOT EXISTS channel VARCHAR(16) DEFAULT 'SHOP'");
                    st.execute("UPDATE agri_order_messages SET channel = 'ADMIN' WHERE (channel IS NULL OR channel = '') AND UPPER(sender_role) = 'ADMIN'");
                    st.execute("UPDATE agri_order_messages SET channel = 'SHOP' WHERE channel IS NULL OR channel = ''");
                    st.execute("ALTER TABLE IF EXISTS verification_requests DROP CONSTRAINT IF EXISTS verification_requests_type_check");
                    st.execute("ALTER TABLE IF EXISTS distributor_notifications DROP CONSTRAINT IF EXISTS distributor_notifications_type_check");
                    st.execute("ALTER TABLE IF EXISTS verification_requests ALTER COLUMN document_url TYPE TEXT");
                    st.execute("INSERT INTO roles (name) VALUES ('ADMIN'), ('USER'), ('FARMER'), ('WAREHOUSE'), ('DISTRIBUTOR'), ('CUSTOMER') ON CONFLICT (name) DO NOTHING");
                    st.execute("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS failed_login_attempts INT NOT NULL DEFAULT 0");
                    st.execute("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ");
                    st.execute("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS self_locked BOOLEAN NOT NULL DEFAULT FALSE");
                    st.execute("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS admin_locked BOOLEAN NOT NULL DEFAULT FALSE");
                    st.execute("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS lock_reason VARCHAR(500)");
                    st.execute("ALTER TABLE IF EXISTS agri_harvest_lots ADD COLUMN IF NOT EXISTS transport_destination VARCHAR(255)");
                    st.execute("ALTER TABLE IF EXISTS agri_harvest_lots ADD COLUMN IF NOT EXISTS transport_status VARCHAR(64) DEFAULT 'Chưa vận chuyển'");
                    st.execute("ALTER TABLE IF EXISTS agri_harvest_lots ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS agri_harvest_lots ADD COLUMN IF NOT EXISTS farm_code VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS agri_harvest_lots ADD COLUMN IF NOT EXISTS remaining_qty DOUBLE PRECISION");
                    st.execute("ALTER TABLE IF EXISTS agri_crop_seasons ADD COLUMN IF NOT EXISTS allocated_hectares DOUBLE PRECISION");
                    st.execute("ALTER TABLE IF EXISTS agri_crop_seasons ADD COLUMN IF NOT EXISTS estimated_yield_kg DOUBLE PRECISION");
                    st.execute("ALTER TABLE IF EXISTS agri_farming_logs ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS agri_products ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS agri_products ADD COLUMN IF NOT EXISTS farm_code VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS agri_products ADD COLUMN IF NOT EXISTS base_price BIGINT");
                    st.execute("ALTER TABLE IF EXISTS agri_products ADD COLUMN IF NOT EXISTS auto_expiry_discount_enabled BOOLEAN DEFAULT TRUE");
                    st.execute("ALTER TABLE IF EXISTS agri_products ADD COLUMN IF NOT EXISTS expiry_discount_percent INT DEFAULT 0");
                    st.execute("ALTER TABLE IF EXISTS agri_products ADD COLUMN IF NOT EXISTS expiry_discount_reason VARCHAR(255)");
                    st.execute("UPDATE agri_products SET base_price = price WHERE base_price IS NULL");
                    st.execute("UPDATE agri_products SET auto_expiry_discount_enabled = TRUE WHERE auto_expiry_discount_enabled IS NULL");
                    st.execute("ALTER TABLE IF EXISTS agri_farmer_certificates ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64)");
                    st.execute("UPDATE agri_harvest_lots SET owner_id = 'farmer_hung' WHERE owner_id IS NULL");
                    st.execute("UPDATE agri_farming_logs SET owner_id = 'farmer_hung' WHERE owner_id IS NULL");
                    st.execute("UPDATE agri_products SET owner_id = 'farmer_hung' WHERE owner_id IS NULL");
                    st.execute("UPDATE agri_farmer_certificates SET owner_id = 'farmer_hung' WHERE owner_id IS NULL");
                    st.execute("UPDATE agri_harvest_lots SET farm_code = 'NT-DL-01' WHERE (farm_code IS NULL OR farm_code = '') AND farm_name ILIKE '%Đà Lạt%'");
                    st.execute("UPDATE agri_harvest_lots SET farm_code = 'NT-DT-02' WHERE (farm_code IS NULL OR farm_code = '') AND farm_name ILIKE '%Cao Lãnh%'");
                    st.execute("UPDATE agri_harvest_lots SET farm_code = 'NT-MC-03' WHERE (farm_code IS NULL OR farm_code = '') AND farm_name ILIKE '%Mộc Châu%'");
                    st.execute("ALTER TABLE IF EXISTS wh_reservation_lines ADD COLUMN IF NOT EXISTS dispatched_kg NUMERIC(14,3) NOT NULL DEFAULT 0");
                    st.execute("ALTER TABLE IF EXISTS wh_documents ADD COLUMN IF NOT EXISTS in_transit BOOLEAN NOT NULL DEFAULT FALSE");
                    st.execute("ALTER TABLE IF EXISTS wh_documents ADD COLUMN IF NOT EXISTS received_by VARCHAR(254)");
                    st.execute("ALTER TABLE IF EXISTS wh_documents ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ");
                    st.execute("ALTER TABLE IF EXISTS wh_documents ADD COLUMN IF NOT EXISTS receiving_note VARCHAR(500)");
                    st.execute("ALTER TABLE IF EXISTS wh_document_lines ADD COLUMN IF NOT EXISTS received_quantity_kg NUMERIC(14,3) NOT NULL DEFAULT 0");
                    st.execute("UPDATE agri_orders SET created_at = NOW() - INTERVAL '5 days' WHERE created_at IS NULL");
                    st.execute("UPDATE agri_products SET name = 'Dâu Tây New Zealand Mộc Châu' WHERE name ILIKE 'Dau Tay New Zealand%'");
                    st.execute("UPDATE agri_products SET farm = 'Hợp Tác Xã Nông Sản Sạch Mộc Châu' WHERE farm ILIKE '%Nong San Sach Moc Chau%'");
                    st.execute("UPDATE agri_order_items SET name = 'Dâu Tây New Zealand Mộc Châu' WHERE name ILIKE 'Dau Tay New Zealand%'");
                    st.execute("UPDATE agri_order_items SET origin = 'Hợp Tác Xã Nông Sản Sạch Mộc Châu' WHERE origin ILIKE '%Nong San Sach Moc Chau%'");
                    st.execute("ALTER TABLE IF EXISTS agri_reviews ADD COLUMN IF NOT EXISTS likes_count INT DEFAULT 0");
                    st.execute("ALTER TABLE IF EXISTS agri_reviews ADD COLUMN IF NOT EXISTS reply VARCHAR(1000)");
                    st.execute("ALTER TABLE IF EXISTS agri_reviews ADD COLUMN IF NOT EXISTS reply_author VARCHAR(128)");
                    st.execute("ALTER TABLE IF EXISTS agri_reviews ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ");
                    // Flyway is disabled in the running dev profile, so retain the
                    // chat idempotency constraint when Hibernate creates columns.
                    st.execute("ALTER TABLE IF EXISTS distributor_shipment_messages ADD COLUMN IF NOT EXISTS client_message_id UUID");
                    st.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_distributor_shipment_messages_sender_client_message "
                            + "ON distributor_shipment_messages (lower(sender_email), client_message_id) "
                            + "WHERE client_message_id IS NOT NULL");
                    st.execute("ALTER TABLE IF EXISTS distributor_shipment_messages ADD COLUMN IF NOT EXISTS order_code VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS distributor_shipment_messages ADD COLUMN IF NOT EXISTS order_item_id BIGINT");
                    st.execute("ALTER TABLE IF EXISTS distributor_shipment_messages ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT");
                    st.execute("ALTER TABLE IF EXISTS distributor_shipment_messages ADD COLUMN IF NOT EXISTS lot_code VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS distributor_shipment_messages ADD COLUMN IF NOT EXISTS message_type VARCHAR(32) NOT NULL DEFAULT 'USER'");
                    st.execute("CREATE INDEX IF NOT EXISTS idx_distributor_chat_messages_shipment_item ON distributor_shipment_messages(shipment_item_id)");
                    st.execute("CREATE INDEX IF NOT EXISTS idx_distributor_chat_messages_lot ON distributor_shipment_messages(lot_code)");
                    // Flyway is disabled in the normal dev profile. Keep the
                    // per-line shipment schema available for existing databases
                    // instead of relying on ddl-auto to infer indexes/checks.
                    // This is deliberately isolated: a historical backfill must
                    // never prevent the unrelated compatibility steps below.
                    try {
                        st.execute("ALTER TABLE IF EXISTS agri_order_items ADD COLUMN IF NOT EXISTS fulfillment_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_WAREHOUSE'");
                        st.execute("UPDATE agri_order_items SET fulfillment_status = 'PENDING_WAREHOUSE' "
                                + "WHERE fulfillment_status IS NULL OR BTRIM(fulfillment_status) = ''");
                        st.execute("CREATE TABLE IF NOT EXISTS agri_shipment_items ("
                            + "id BIGSERIAL PRIMARY KEY, shipment_id BIGINT NOT NULL REFERENCES agri_shipments(id), "
                            + "order_item_id BIGINT NOT NULL REFERENCES agri_order_items(id), "
                            + "source_warehouse_id UUID REFERENCES warehouses(id), product_id VARCHAR(64), "
                            + "lot_code VARCHAR(64), qr_code VARCHAR(255), planned_quantity NUMERIC(16,3) NOT NULL, "
                            + "received_quantity NUMERIC(16,3) NOT NULL DEFAULT 0, damaged_quantity NUMERIC(16,3) NOT NULL DEFAULT 0, "
                            + "returned_quantity NUMERIC(16,3) NOT NULL DEFAULT 0, unit VARCHAR(32) NOT NULL, "
                            + "item_status VARCHAR(32) NOT NULL DEFAULT 'ASSIGNED', issue_code VARCHAR(64), issue_note VARCHAR(1000), "
                            + "proof_photo_url TEXT, received_at TIMESTAMPTZ, legacy_backfill BOOLEAN NOT NULL DEFAULT FALSE, "
                            + "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), "
                            + "CONSTRAINT chk_shipment_item_planned_positive CHECK (planned_quantity > 0), "
                            + "CONSTRAINT chk_shipment_item_quantities_nonnegative CHECK (received_quantity >= 0 AND damaged_quantity >= 0 AND returned_quantity >= 0), "
                            + "CONSTRAINT chk_shipment_item_quantities_within_plan CHECK (received_quantity + damaged_quantity + returned_quantity <= planned_quantity))");
                        // Hibernate may have already created this table without
                        // the CREATE TABLE constraints, so add each one safely.
                        st.execute("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_shipment_item_planned_positive' AND conrelid = 'agri_shipment_items'::regclass) THEN "
                                + "ALTER TABLE agri_shipment_items ADD CONSTRAINT chk_shipment_item_planned_positive CHECK (planned_quantity > 0); END IF; END $$");
                        st.execute("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_shipment_item_quantities_nonnegative' AND conrelid = 'agri_shipment_items'::regclass) THEN "
                                + "ALTER TABLE agri_shipment_items ADD CONSTRAINT chk_shipment_item_quantities_nonnegative CHECK (received_quantity >= 0 AND damaged_quantity >= 0 AND returned_quantity >= 0); END IF; END $$");
                        st.execute("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_shipment_item_quantities_within_plan' AND conrelid = 'agri_shipment_items'::regclass) THEN "
                                + "ALTER TABLE agri_shipment_items ADD CONSTRAINT chk_shipment_item_quantities_within_plan CHECK (received_quantity + damaged_quantity + returned_quantity <= planned_quantity); END IF; END $$");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_shipment ON agri_shipment_items(shipment_id)");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_order_item ON agri_shipment_items(order_item_id)");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_lot_code ON agri_shipment_items(lot_code)");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_qr_code ON agri_shipment_items(qr_code)");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_shipment_items_source_warehouse ON agri_shipment_items(source_warehouse_id)");
                        st.execute("ALTER TABLE IF EXISTS wh_document_lines ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT");
                        st.execute("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wh_document_lines_shipment_item') THEN "
                                + "ALTER TABLE wh_document_lines ADD CONSTRAINT fk_wh_document_lines_shipment_item "
                                + "FOREIGN KEY (shipment_item_id) REFERENCES agri_shipment_items(id); END IF; END $$");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_wh_document_lines_shipment_item ON wh_document_lines(shipment_item_id)");
                        st.execute("ALTER TABLE IF EXISTS agri_shipment_items ADD COLUMN IF NOT EXISTS scanned_qr_code VARCHAR(255)");
                        st.execute("ALTER TABLE IF EXISTS agri_distributor_qr_codes ADD COLUMN IF NOT EXISTS shipment_item_id BIGINT");
                        st.execute("ALTER TABLE IF EXISTS agri_distributor_qr_codes ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE");
                        st.execute("ALTER TABLE IF EXISTS agri_distributor_qr_codes ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ");
                        st.execute("ALTER TABLE IF EXISTS agri_distributor_qr_codes ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ");
                        st.execute("ALTER TABLE IF EXISTS agri_distributor_qr_codes ADD COLUMN IF NOT EXISTS used_by_shipment_item_id BIGINT");
                        st.execute("CREATE INDEX IF NOT EXISTS idx_distributor_qr_codes_shipment_item ON agri_distributor_qr_codes(shipment_item_id)");
                        st.execute("CREATE TABLE IF NOT EXISTS agri_cod_reconciliations (id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES agri_orders(id), shipment_id BIGINT NOT NULL REFERENCES agri_shipments(id), expected_amount BIGINT NOT NULL DEFAULT 0, collected_amount BIGINT NOT NULL DEFAULT 0, handed_over_amount BIGINT NOT NULL DEFAULT 0, discrepancy_amount BIGINT NOT NULL DEFAULT 0, status VARCHAR(32) NOT NULL DEFAULT 'PENDING_COLLECTION', evidence TEXT, verified_by VARCHAR(254), verified_at TIMESTAMPTZ, note VARCHAR(1000), created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT uk_cod_reconciliation_order_shipment UNIQUE (order_id, shipment_id))");
                        st.execute("CREATE TABLE IF NOT EXISTS agri_cold_chain_incidents (id BIGSERIAL PRIMARY KEY, incident_code VARCHAR(64) NOT NULL UNIQUE, shipment_item_id BIGINT NOT NULL REFERENCES agri_shipment_items(id), lot_code VARCHAR(64), order_item_id BIGINT NOT NULL REFERENCES agri_order_items(id), order_id BIGINT NOT NULL REFERENCES agri_orders(id), cod_reconciliation_id BIGINT REFERENCES agri_cod_reconciliations(id), return_shipment_id BIGINT REFERENCES agri_shipments(id), incident_type VARCHAR(32) NOT NULL, status VARCHAR(32) NOT NULL DEFAULT 'OPEN', evidence TEXT, issue_note VARCHAR(1000), decision VARCHAR(32), reviewed_by VARCHAR(254), reviewed_at TIMESTAMPTZ, inventory_adjustment_note VARCHAR(500), refund_amount BIGINT DEFAULT 0, closed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)");
                        // Do not invent a mapping for multi-order/multi-line legacy
                        // rows. planned_quantity_kg is always expressed in kg.
                        st.execute("INSERT INTO agri_shipment_items (shipment_id, order_item_id, product_id, lot_code, planned_quantity, unit, item_status, legacy_backfill, created_at, updated_at) "
                                + "SELECT s.id, oi.id, oi.product_id, s.lot_code, s.planned_quantity_kg, 'kg', 'ASSIGNED', TRUE, NOW(), NOW() "
                                + "FROM agri_shipments s JOIN agri_orders o ON BTRIM(s.order_codes) = o.order_code "
                                + "JOIN agri_order_items oi ON oi.order_id = o.id "
                                + "WHERE s.order_codes IS NOT NULL AND s.order_codes NOT LIKE '%,%' "
                                + "AND s.planned_quantity_kg IS NOT NULL AND s.planned_quantity_kg > 0 "
                                + "AND (SELECT COUNT(*) FROM agri_order_items only_item WHERE only_item.order_id = o.id) = 1 "
                                + "AND NOT EXISTS (SELECT 1 FROM agri_shipment_items si WHERE si.shipment_id = s.id)");
                    } catch (Exception shipmentItemSchemaFailure) {
                        log.warn("ShipmentItem compatibility migration was skipped: {}", shipmentItemSchemaFailure.getMessage());
                    }
                    st.execute("ALTER TABLE IF EXISTS agri_reviews ALTER COLUMN comment TYPE TEXT");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ADD COLUMN IF NOT EXISTS payos_bin VARCHAR(16)");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ADD COLUMN IF NOT EXISTS payos_account_number VARCHAR(64)");
                    st.execute("ALTER TABLE IF EXISTS agri_orders ADD COLUMN IF NOT EXISTS payos_account_name VARCHAR(128)");
                    st.execute("ALTER TABLE IF EXISTS agri_vouchers ADD COLUMN IF NOT EXISTS owner_email VARCHAR(254)");
                    st.execute("ALTER TABLE IF EXISTS agri_vouchers ADD COLUMN IF NOT EXISTS min_tier VARCHAR(20) NOT NULL DEFAULT 'BRONZE'");
                    st.execute("ALTER TABLE IF EXISTS agri_vouchers ADD COLUMN IF NOT EXISTS max_discount BIGINT");
                    st.execute("ALTER TABLE IF EXISTS agri_vouchers ADD COLUMN IF NOT EXISTS first_order_only BOOLEAN NOT NULL DEFAULT FALSE");
                    st.execute("ALTER TABLE IF EXISTS agri_vouchers ADD COLUMN IF NOT EXISTS applicable_cert VARCHAR(32)");
                    st.execute("CREATE TABLE IF NOT EXISTS user_vouchers (id BIGSERIAL PRIMARY KEY, user_email VARCHAR(254) NOT NULL, voucher_code VARCHAR(64) NOT NULL, saved_at TIMESTAMP NOT NULL DEFAULT NOW(), CONSTRAINT uk_user_voucher_email_code UNIQUE (user_email, voucher_code))");
                    st.execute("CREATE TABLE IF NOT EXISTS loyalty_rewards ("
                            + "id BIGSERIAL PRIMARY KEY, "
                            + "code_prefix VARCHAR(24) NOT NULL UNIQUE, "
                            + "title VARCHAR(150) NOT NULL, "
                            + "description VARCHAR(300), "
                            + "tag VARCHAR(40), "
                            + "points_cost INT NOT NULL, "
                            + "discount VARCHAR(32) NOT NULL, "
                            + "min_order VARCHAR(32) DEFAULT '0', "
                            + "min_tier VARCHAR(20) NOT NULL DEFAULT 'BRONZE', "
                            + "valid_days INT NOT NULL DEFAULT 30, "
                            + "reward_type VARCHAR(20) NOT NULL DEFAULT 'DISCOUNT', "
                            + "active BOOLEAN NOT NULL DEFAULT TRUE, "
                            + "created_at TIMESTAMP NOT NULL DEFAULT NOW(), "
                            + "updated_at TIMESTAMP NOT NULL DEFAULT NOW())");
                    st.execute("ALTER TABLE IF EXISTS loyalty_rewards ALTER COLUMN created_at SET DEFAULT NOW()");
                    st.execute("ALTER TABLE IF EXISTS loyalty_rewards ALTER COLUMN updated_at SET DEFAULT NOW()");
                    st.execute("CREATE TABLE IF NOT EXISTS app_bootstrap_flags (flag_key VARCHAR(64) PRIMARY KEY, completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");

                    boolean seedVouchersNeeded;
                    try (var rs = st.executeQuery("SELECT 1 FROM app_bootstrap_flags WHERE flag_key = 'SEED_STORE_VOUCHERS_V2'")) {
                        seedVouchersNeeded = !rs.next();
                    }
                    if (seedVouchersNeeded) {
                        st.execute("INSERT INTO agri_vouchers (code, title, description, badge, badge_color, discount, min_order, exp, min_tier, active) VALUES "
                                + "('AGRI30', 'Mã Trợ Giá Nông Sản Vụ Mùa -30%', 'Ưu đãi trực tiếp từ quỹ hỗ trợ tiêu thụ nông sản sạch', 'GIẢM 30%', 'bg-rose-100 text-rose-800', '30%', '100000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('FREESHIP', 'Miễn Phí Vận Chuyển Xe Lạnh 25K', 'Giảm tối đa 25.000đ phí vận chuyển xe lạnh cho đơn từ 150.000đ', 'FREESHIP', 'bg-emerald-100 text-emerald-800', '25000', '150000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('FREESHIP25', 'Miễn Phí Vận Chuyển Xe Lạnh Toàn Quốc', 'Giảm tối đa 25.000đ phí giao hàng xe lạnh bảo quản nông sản tươi', 'FREESHIP', 'bg-emerald-100 text-emerald-800', '25000', '100000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('MUAVU10', 'Ưu Đãi Trái Cây & Nông Sản Chính Vụ', 'Giảm 10% đơn hàng nông sản tươi vào vụ thu hoạch', 'Giảm 10%', 'bg-amber-100 text-amber-800', '10%', '150000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('CHAOBANMOI', 'Voucher Chào Mừng Khách Hàng Mới', 'Giảm trực tiếp 20.000đ cho khách hàng mới trên AgriTrace', 'Giảm 20K', 'bg-blue-100 text-blue-800', '20000', '120000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('VANGVIP5', 'Đặc Quyền Thành Viên Hạng Vàng & Kim Cương', 'Chiết khấu 5% dành cho hội viên thân thiết hạng Vàng trở lên', 'VIP -5%', 'bg-amber-100 text-amber-800', '5%', '300000', '31/12/2026', 'GOLD', TRUE), "
                                + "('RAUSACH50', 'Siêu Sale Nông Sản Đầu Tuần', 'Giảm 15% cho đơn hàng rau củ hữu cơ VietGAP', 'Giảm 15%', 'bg-rose-100 text-rose-800', '15%', '250000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('VIETGAP10', 'Khuyến Mãi Nông Sản VietGAP', 'Giảm 10% cho tất cả nông sản đạt chứng nhận VietGAP', 'VietGAP 10%', 'bg-emerald-100 text-emerald-800', '10%', '120000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('VIP-FREESHIP', 'Voucher Freeship Xe Lạnh Hội Viên', 'Đặc quyền miễn phí ship xe lạnh 2°C - 5°C hàng tháng', 'FREESHIP 25K', 'bg-emerald-100 text-emerald-800', '25000', '100000', '31/12/2026', 'BRONZE', TRUE), "
                                + "('VIP-GOLD5', 'Voucher Giảm 5% Toàn Giỏ Hàng VIP', 'Chiết khấu độc quyền cho thành viên đạt hạng Vàng & Kim Cương', 'GIẢM 5%', 'bg-amber-100 text-amber-800', '5%', '300000', '31/12/2026', 'GOLD', TRUE) "
                                + "ON CONFLICT (code) DO NOTHING");
                        st.execute("UPDATE agri_vouchers SET min_tier = 'GOLD' WHERE UPPER(code) IN ('VANGVIP5', 'VIP-GOLD5') AND (min_tier IS NULL OR UPPER(min_tier) = 'BRONZE')");
                        st.execute("INSERT INTO app_bootstrap_flags (flag_key) VALUES ('SEED_STORE_VOUCHERS_V2') ON CONFLICT (flag_key) DO NOTHING");
                    }

                    boolean seedRewardsNeeded;
                    try (var rs = st.executeQuery("SELECT 1 FROM app_bootstrap_flags WHERE flag_key = 'SEED_LOYALTY_REWARDS_V1'")) {
                        seedRewardsNeeded = !rs.next();
                    }
                    if (seedRewardsNeeded) {
                        st.execute("INSERT INTO loyalty_rewards (code_prefix, title, description, tag, points_cost, discount, min_order, min_tier, valid_days, reward_type, active, created_at, updated_at) VALUES "
                                + "('AGRI10K-', 'Voucher Giảm 10.000 đ', 'Áp dụng cho tất cả đơn hàng rau củ quả tươi', 'Phổ biến', 100, '10000', '0', 'BRONZE', 30, 'DISCOUNT', TRUE, NOW(), NOW()), "
                                + "('FREESHIP-', 'Freeship Xe Lạnh 25.000 đ', 'Miễn phí vận chuyển bảo quản nhiệt độ chuẩn 2-5°C', 'Freeship', 200, '25000', '100000', 'BRONZE', 30, 'FREESHIP', TRUE, NOW(), NOW()), "
                                + "('AGRI30K-', 'Voucher Giảm 30.000 đ', 'Áp dụng cho giỏ hàng trái cây & rau củ mùa vụ', 'Tiết kiệm', 280, '30000', '150000', 'SILVER', 30, 'DISCOUNT', TRUE, NOW(), NOW()), "
                                + "('VIPGOLD-', 'Voucher Giảm 50.000 đ (Đặc quyền VIP)', 'Đặc quyền đổi điểm dành cho hội viên Hạng Vàng trở lên', 'Đặc quyền VIP', 500, '50000', '200000', 'GOLD', 30, 'DISCOUNT', TRUE, NOW(), NOW()) "
                                + "ON CONFLICT (code_prefix) DO NOTHING");
                        st.execute("INSERT INTO app_bootstrap_flags (flag_key) VALUES ('SEED_LOYALTY_REWARDS_V1') ON CONFLICT (flag_key) DO NOTHING");
                    }
                    boolean shopeeVoucherRulesNeeded;
                    try (var rs = st.executeQuery("SELECT 1 FROM app_bootstrap_flags WHERE flag_key = 'VOUCHER_SHOPEE_RULES_V3'")) {
                        shopeeVoucherRulesNeeded = !rs.next();
                    }
                    if (shopeeVoucherRulesNeeded) {
                        st.execute("UPDATE agri_vouchers SET discount = '30%', min_order = '100000', max_discount = 50000, title = 'Mã Trợ Giá Nông Sản Vụ Mùa -30%', description = 'Giảm 30% tối đa 50.000đ cho đơn nông sản từ 100.000đ' WHERE UPPER(code) = 'AGRI30'");
                        st.execute("UPDATE agri_vouchers SET discount = '25000', min_order = '150000', description = 'Miễn phí vận chuyển xe lạnh tối đa 25.000đ cho đơn từ 150.000đ' WHERE UPPER(code) = 'FREESHIP'");
                        st.execute("UPDATE agri_vouchers SET discount = '50000', min_order = '300000', min_tier = 'GOLD', description = 'Đặc quyền hội viên Vàng trở lên: Giảm thẳng 50.000đ cho đơn từ 300.000đ' WHERE UPPER(code) = 'VIPGOLD'");
                        st.execute("UPDATE agri_vouchers SET max_discount = 30000, min_order = '150000' WHERE UPPER(code) = 'MUAVU10' AND max_discount IS NULL");
                        st.execute("UPDATE agri_vouchers SET first_order_only = TRUE, min_order = '120000', description = 'Giảm trực tiếp 20.000đ cho đơn hàng đầu tiên trên AgriTrace (đơn từ 120.000đ)' WHERE UPPER(code) = 'CHAOBANMOI'");
                        st.execute("UPDATE agri_vouchers SET applicable_cert = 'VIETGAP', max_discount = 50000, min_order = '250000', description = 'Giảm 15% tối đa 50.000đ cho sản phẩm đạt chuẩn VietGAP (đơn từ 250.000đ)' WHERE UPPER(code) = 'RAUSACH50'");
                        st.execute("UPDATE agri_vouchers SET applicable_cert = 'VIETGAP', max_discount = 40000, min_order = '120000', description = 'Giảm 10% tối đa 40.000đ cho nông sản đạt chuẩn VietGAP (đơn từ 120.000đ)' WHERE UPPER(code) = 'VIETGAP10'");
                        st.execute("UPDATE agri_vouchers SET max_discount = 100000, min_tier = 'GOLD', description = 'Chiết khấu 5% tối đa 100.000đ cho hội viên từ Hạng Vàng (đơn từ 300.000đ)' WHERE UPPER(code) = 'VANGVIP5'");
                        st.execute("UPDATE agri_vouchers SET min_tier = 'SILVER', description = 'Miễn phí giao xe lạnh 2°C - 5°C (25K) dành riêng cho hội viên từ Hạng Bạc' WHERE UPPER(code) = 'VIP-FREESHIP'");
                        st.execute("UPDATE agri_vouchers SET active = FALSE, max_discount = 100000 WHERE UPPER(code) = 'VIP-GOLD5'");
                        st.execute("INSERT INTO app_bootstrap_flags (flag_key) VALUES ('VOUCHER_SHOPEE_RULES_V3') ON CONFLICT (flag_key) DO NOTHING");
                    }

                    boolean demoVouchersV4Needed;
                    try (var rs = st.executeQuery("SELECT 1 FROM app_bootstrap_flags WHERE flag_key = 'VOUCHER_DEMO_PACK_V4'")) {
                        demoVouchersV4Needed = !rs.next();
                    }
                    if (demoVouchersV4Needed) {
                        st.execute("INSERT INTO agri_vouchers (code, title, description, badge, badge_color, discount, min_order, max_discount, first_order_only, applicable_cert, exp, min_tier, active) VALUES "
                                + "('FREESHIP0D', 'Miễn Phí Giao Xe Lạnh Mọi Đơn', 'Hỗ trợ 25.000đ phí vận chuyển xe lạnh cho đơn từ 0đ', 'FREESHIP', 'bg-emerald-100 text-emerald-800', '25000', '0', NULL, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('SHIPMAT50', 'Hỗ Trợ 20K Phí Xe Lạnh Đơn Từ 50K', 'Giảm 20.000đ phí giao xe lạnh 2°C - 5°C cho đơn từ 50.000đ', 'FREESHIP 20K', 'bg-emerald-100 text-emerald-800', '20000', '50000', NULL, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('FREESHIP80', 'Miễn Phí Vận Chuyển Đơn Từ 80K', 'Giảm tối đa 25.000đ phí giao hàng xe lạnh cho đơn từ 80.000đ', 'FREESHIP 25K', 'bg-emerald-100 text-emerald-800', '25000', '80000', NULL, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('CHAO2026', 'Ưu Đãi Nông Sản Sạch Giảm 15K', 'Giảm trực tiếp 15.000đ cho mọi đơn nông sản từ 0đ', 'GIẢM 15K', 'bg-rose-100 text-rose-800', '15000', '0', NULL, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('RAUTUOI20', 'Giảm 20K Đơn Rau Củ Từ 50K', 'Áp dụng cho mọi sản phẩm rau củ quả tươi sạch từ 50.000đ', 'GIẢM 20K', 'bg-amber-100 text-amber-800', '20000', '50000', NULL, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('VUONXANH15', 'Giảm 15% Tối Đa 35K Đơn Từ 60K', 'Ưu đãi trực tiếp 15% tối đa 35.000đ cho đơn từ 60.000đ', 'GIẢM 15%', 'bg-orange-100 text-orange-800', '15%', '60000', 35000, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('NONGSAN25', 'Giảm 25K Đơn Nông Sản Từ 90K', 'Tiết kiệm ngay 25.000đ khi đặt mua từ 90.000đ', 'GIẢM 25K', 'bg-emerald-100 text-emerald-800', '25000', '90000', NULL, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE), "
                                + "('TUOISACH20', 'Giảm 20% Tối Đa 45K Đơn Từ 120K', 'Chiết khấu 20% tối đa 45.000đ cho giỏ nông sản sạch từ 120.000đ', 'GIẢM 20%', 'bg-rose-100 text-rose-800', '20%', '120000', 45000, FALSE, NULL, '31/12/2027', 'BRONZE', TRUE) "
                                + "ON CONFLICT (code) DO NOTHING");
                        st.execute("INSERT INTO app_bootstrap_flags (flag_key) VALUES ('VOUCHER_DEMO_PACK_V4') ON CONFLICT (flag_key) DO NOTHING");
                    }

                    st.execute("UPDATE agri_vouchers v SET owner_email = u.email FROM users u WHERE v.owner_email IS NULL AND v.description ILIKE ('%dành cho ' || u.full_name || '%') AND (SELECT COUNT(*) FROM users u2 WHERE LOWER(u2.full_name) = LOWER(u.full_name)) = 1");
                    st.execute("INSERT INTO user_vouchers (user_email, voucher_code, saved_at) SELECT LOWER(owner_email), UPPER(code), NOW() FROM agri_vouchers WHERE owner_email IS NOT NULL AND active = TRUE ON CONFLICT (user_email, voucher_code) DO NOTHING");
                    st.execute("DELETE FROM loyalty_transactions t1 USING loyalty_transactions t2 WHERE t1.user_id = t2.user_id AND t1.transaction_type = 'BONUS' AND t2.transaction_type = 'BONUS' AND t1.description = t2.description AND t1.description ILIKE '%Đánh giá đơn #%' AND (t1.created_at > t2.created_at OR (t1.created_at = t2.created_at AND t1.id > t2.id))");
                    st.execute("UPDATE loyalty_memberships m SET current_points = COALESCE((SELECT SUM(points) FROM loyalty_transactions t WHERE t.user_id = m.user_id), 0), lifetime_points = COALESCE((SELECT SUM(CASE WHEN points > 0 THEN points ELSE 0 END) FROM loyalty_transactions t WHERE t.user_id = m.user_id), 0)");
                    st.execute("UPDATE agri_products SET harvest = 'Thu hoạch sáng sớm theo đơn' WHERE name ILIKE '%Dâu Tây%'");
                    st.execute("UPDATE agri_products SET harvest = 'Thu hoạch đúng độ già 8.5 tuổi' WHERE name ILIKE '%Bơ Sáp%'");
                    st.execute("UPDATE agri_products SET harvest = 'Thu hoạch thủy canh hằng ngày' WHERE name ILIKE '%Xà Lách%'");
                    st.execute("UPDATE agri_products SET harvest = 'Thu hoạch tươi sáng sớm' WHERE name ILIKE '%Cải Xoăn%' OR name ILIKE '%Kale%'");
                    st.execute("UPDATE agri_products SET harvest = 'Thu hoạch lứa chín mọng' WHERE name ILIKE '%Cà Chua%'");
                    st.execute("UPDATE agri_products SET harvest = 'Chính vụ thu hoạch tươi' WHERE name ILIKE '%Cam Sành%'");
                    st.execute("UPDATE agri_products SET harvest = 'Thu hoạch tươi theo đơn' WHERE harvest = 'Hôm nay, 05:30 Sáng' OR harvest IS NULL");
                    st.execute("UPDATE agri_products p SET "
                            + "reviews = COALESCE((SELECT COUNT(*)::int FROM agri_reviews r WHERE LOWER(TRIM(r.product_name)) = LOWER(TRIM(p.name))), 0), "
                            + "rating = COALESCE((SELECT ROUND(AVG(r.rating)::numeric, 1)::double precision FROM agri_reviews r WHERE LOWER(TRIM(r.product_name)) = LOWER(TRIM(p.name))), 5.0)");
                    log.info("Database schema compatibility check & Sprint 3 column auto-migration completed.");
                }
            }
        } catch (Exception ex) {
            log.debug("Skipped agri_products.image schema widening check: {}", ex.getMessage());
        }
    }
}
