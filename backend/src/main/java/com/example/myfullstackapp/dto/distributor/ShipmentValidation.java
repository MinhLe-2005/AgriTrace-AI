package com.example.myfullstackapp.dto.distributor;

/** Shared, annotation-compatible operating limits for shipment telemetry. */
public final class ShipmentValidation {
    /** Supports refrigerated and deep-frozen transport while rejecting sensor errors. */
    public static final String MIN_TEMPERATURE_C = "-30.0";
    public static final String MAX_TEMPERATURE_C = "40.0";
    public static final String MIN_HUMIDITY_PERCENT = "0.0";
    public static final String MAX_HUMIDITY_PERCENT = "100.0";
    public static final String MIN_LATITUDE = "-90.0";
    public static final String MAX_LATITUDE = "90.0";
    public static final String MIN_LONGITUDE = "-180.0";
    public static final String MAX_LONGITUDE = "180.0";
    public static final String MIN_GPS_ACCURACY_METERS = "0.0";
    public static final String MAX_GPS_ACCURACY_METERS = "100000.0";
    /** Caps compressed Proof-of-Delivery images (<= ~250KB binary -> <= 350k Base64 chars). */
    public static final int MAX_PROOF_PHOTO_LENGTH = 350_000;

    private ShipmentValidation() { }

    public static boolean isValidProofPhotoUrlOrDataUri(String value) {
        if (value == null || value.isBlank()) {
            return true;
        }
        String trimmed = value.trim();
        if (trimmed.length() > MAX_PROOF_PHOTO_LENGTH) {
            return false;
        }
        String lower = trimmed.toLowerCase(java.util.Locale.ROOT);
        return lower.startsWith("data:image/webp;base64,")
                || lower.startsWith("data:image/jpeg;base64,")
                || lower.startsWith("data:image/jpg;base64,")
                || lower.startsWith("data:image/png;base64,")
                || lower.startsWith("https://")
                || lower.startsWith("http://");
    }
}
