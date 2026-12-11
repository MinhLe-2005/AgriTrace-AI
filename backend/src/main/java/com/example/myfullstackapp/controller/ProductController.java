package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.ProductRepository;
import com.example.myfullstackapp.service.FarmerOwnershipResolver;
import com.example.myfullstackapp.service.WarehouseCatalogAvailability;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/products")
@RequiredArgsConstructor
public class ProductController {

    private final ProductRepository productRepository;
    private final FarmerOwnershipResolver ownershipResolver;
    private final WarehouseCatalogAvailability warehouseAvailability;
    private final com.example.myfullstackapp.service.WarehouseWeightService warehouseWeights;
    private final EntityManager entityManager;

    @GetMapping
    public ResponseEntity<List<Product>> getProducts(
            @RequestParam(required = false) String category,
            @RequestParam(required = false) Boolean featured,
            @RequestParam(required = false) String ownerId,
            @RequestParam(required = false) String farmCode,
            @RequestParam(required = false) String scope
    ) {
        List<Product> list;
        if (category != null && !category.equalsIgnoreCase("all")) {
            list = productRepository.findByCategoryCodeAndActiveTrue(category.toLowerCase());
        } else if (Boolean.TRUE.equals(featured)) {
            list = productRepository.findByFeaturedTrueAndActiveTrue();
        } else {
            list = productRepository.findByActiveTrue();
        }

        Authentication auth = ownershipResolver.currentAuthentication();
        boolean isFarmerPortalQuery = "farmer".equalsIgnoreCase(scope) || (ownerId != null && !ownerId.isBlank());
        if (isFarmerPortalQuery) {
            String effectiveOwner = ownershipResolver.resolveEffectiveOwnerId(ownerId, farmCode);
            if (ownershipResolver.isStrictFarmerSession(auth) || (ownerId != null && !ownerId.isBlank())) {
                list = list.stream()
                        .filter(p -> p.getOwnerId() != null && p.getOwnerId().equalsIgnoreCase(effectiveOwner))
                        .toList();
            }
        }
        if (farmCode != null && !farmCode.isBlank()) {
            String cleanFarm = farmCode.trim().toLowerCase();
            list = list.stream()
                    .filter(p -> (p.getFarmCode() != null && p.getFarmCode().equalsIgnoreCase(cleanFarm))
                            || (p.getFarm() != null && p.getFarm().toLowerCase().contains(cleanFarm)))
                    .toList();
        }

        List<Product> resolved = isFarmerPortalQuery ? list : warehouseAvailability.apply(list);
        return ResponseEntity.ok(applyLiveReviewStats(resolved));
    }

    @GetMapping("/{id}")
    public ResponseEntity<Product> getProductById(@PathVariable String id) {
        return productRepository.findById(id)
                .filter(product -> Boolean.TRUE.equals(product.getActive()))
                .map(product -> ResponseEntity.ok(applyLiveReviewStats(warehouseAvailability.apply(List.of(product))).getFirst()))
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/batch/{batchCode}")
    public ResponseEntity<Product> getProductByBatchCode(@PathVariable String batchCode) {
        return productRepository.findByBatchCode(batchCode)
                .filter(product -> Boolean.TRUE.equals(product.getActive()))
                .map(product -> ResponseEntity.ok(applyLiveReviewStats(warehouseAvailability.apply(List.of(product))).getFirst()))
                .orElse(ResponseEntity.notFound().build());
    }

    private List<Product> applyLiveReviewStats(List<Product> products) {
        if (products == null || products.isEmpty() || entityManager == null) return products;
        try {
            @SuppressWarnings("unchecked")
            List<Object[]> rows = entityManager.createQuery(
                    "SELECT LOWER(TRIM(r.productName)), COUNT(r), AVG(r.rating) FROM Review r GROUP BY LOWER(TRIM(r.productName))"
            ).getResultList();
            java.util.Map<String, Object[]> statsByName = new java.util.HashMap<>();
            for (Object[] row : rows) {
                if (row != null && row[0] != null) {
                    statsByName.put(String.valueOf(row[0]).trim().toLowerCase(), row);
                }
            }
            for (Product product : products) {
                String key = product.getName() != null ? product.getName().trim().toLowerCase() : "";
                Object[] stat = statsByName.get(key);
                if (stat != null) {
                    long count = ((Number) stat[1]).longValue();
                    double avg = stat[2] != null ? ((Number) stat[2]).doubleValue() : 5.0;
                    product.setReviews((int) count);
                    product.setRating(Math.round(avg * 10.0) / 10.0);
                } else {
                    product.setReviews(0);
                    product.setRating(5.0);
                }
            }
        } catch (Exception ignored) {
            // Keep persisted values only if aggregate query fails
        }
        return products;
    }

    @PostMapping
    @Transactional
    public ResponseEntity<?> createProduct(@RequestBody Product req) {
        if (req.getName() == null || req.getName().isBlank()) {
            return ResponseEntity.badRequest().body("Tên sản phẩm không được để trống");
        }
        if (req.getPrice() == null || req.getPrice() <= 0) {
            return ResponseEntity.badRequest().body("Giá sản phẩm phải lớn hơn 0");
        }
        if (req.getId() == null || req.getId().isBlank()) {
            req.setId("p_" + UUID.randomUUID());
        } else {
            req.setId(req.getId().trim());
        }
        if (req.getId().length() > 64) return ResponseEntity.badRequest().body("Mã mặt hàng vượt quá 64 ký tự");
        if (productRepository.existsById(req.getId())) throw new ConflictException("Mã mặt hàng đã tồn tại.");
        req.setName(req.getName().trim());
        req.setReviews(0);
        req.setRating(5.0);
        if (req.getOldPrice() == null) {
            req.setOldPrice(req.getPrice());
        }
        if (req.getUnit() == null || req.getUnit().isBlank()) {
            req.setUnit("1 kg");
        }
        if (req.getActive() == null) {
            req.setActive(true);
        }
        if (req.getUnitWeightKg() != null && req.getUnitWeightKg() <= 0) {
            return ResponseEntity.badRequest().body("Định lượng quy đổi sang kg phải lớn hơn 0");
        }
        String farmHint = req.getFarmCode() != null && !req.getFarmCode().isBlank() ? req.getFarmCode() : req.getFarm();
        req.setOwnerId(ownershipResolver.resolveEffectiveOwnerId(req.getOwnerId(), farmHint));
        entityManager.persist(req);
        Authentication auth = ownershipResolver.currentAuthentication();
        String actor = auth != null && auth.isAuthenticated() ? auth.getName() : req.getOwnerId();
        warehouseWeights.syncFromProduct(req, actor);
        return ResponseEntity.ok(req);
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> deleteProduct(@PathVariable String id) {
        Product existing = productRepository.findById(id).orElse(null);
        if (existing != null) {
            if (!ownershipResolver.canModifyOwnedResource(existing.getOwnerId())) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
            }
            existing.setActive(false);
        }
        return ResponseEntity.noContent().build();
    }
}
