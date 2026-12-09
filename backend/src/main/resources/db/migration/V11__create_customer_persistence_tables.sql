CREATE TABLE IF NOT EXISTS agri_user_wishlist (
    id BIGSERIAL PRIMARY KEY,
    user_email VARCHAR(254) NOT NULL,
    product_id VARCHAR(64) NOT NULL,
    product_name VARCHAR(255) NOT NULL,
    price BIGINT DEFAULT 0,
    old_price BIGINT,
    unit VARCHAR(64),
    farm VARCHAR(255),
    origin VARCHAR(255),
    cert VARCHAR(128),
    image VARCHAR(500),
    batch_code VARCHAR(64),
    stock_left INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_user_wishlist_email_product UNIQUE (user_email, product_id)
);

CREATE INDEX IF NOT EXISTS idx_user_wishlist_email ON agri_user_wishlist (lower(user_email));

CREATE TABLE IF NOT EXISTS agri_user_addresses (
    id BIGSERIAL PRIMARY KEY,
    user_email VARCHAR(254) NOT NULL,
    label VARCHAR(80) NOT NULL,
    receiver_name VARCHAR(128) NOT NULL,
    receiver_phone VARCHAR(32) NOT NULL,
    address VARCHAR(255) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_addresses_email ON agri_user_addresses (lower(user_email));

CREATE TABLE IF NOT EXISTS agri_review_likes (
    id BIGSERIAL PRIMARY KEY,
    review_id BIGINT NOT NULL,
    user_email VARCHAR(254) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_review_like_user UNIQUE (review_id, user_email)
);

CREATE INDEX IF NOT EXISTS idx_review_likes_email ON agri_review_likes (lower(user_email));
