package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.dto.ApiResponse;
import com.example.myfullstackapp.entity.UserAddress;
import com.example.myfullstackapp.entity.UserWishlistItem;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.UserAddressRepository;
import com.example.myfullstackapp.repository.UserWishlistRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

/** PostgreSQL persistence for customer wishlist favorites and delivery address book. */
@RestController
@RequestMapping("/api/v1/users/me")
@PreAuthorize("isAuthenticated()")
@RequiredArgsConstructor
public class CustomerAccountDataController {

    private final UserWishlistRepository wishlistRepository;
    private final UserAddressRepository addressRepository;

    public record WishlistItemResponse(
            String id,
            String name,
            long price,
            Long oldPrice,
            String unit,
            String farm,
            String origin,
            String cert,
            String image,
            String batchCode,
            Integer stockLeft,
            String addedAt
    ) {
        static WishlistItemResponse from(UserWishlistItem entity) {
            return new WishlistItemResponse(
                    entity.getProductId(),
                    entity.getProductName(),
                    entity.getPrice() != null ? entity.getPrice() : 0L,
                    entity.getOldPrice(),
                    entity.getUnit() != null ? entity.getUnit() : "KG",
                    entity.getFarm() != null ? entity.getFarm() : "",
                    entity.getOrigin(),
                    entity.getCert(),
                    entity.getImage() != null ? entity.getImage() : "",
                    entity.getBatchCode(),
                    entity.getStockLeft(),
                    entity.getCreatedAt() != null ? entity.getCreatedAt().toString() : LocalDateTime.now().toString()
            );
        }
    }

    public record ToggleWishlistRequest(
            @NotBlank String productId,
            @NotBlank String name,
            Long price,
            Long oldPrice,
            String unit,
            String farm,
            String origin,
            String cert,
            String image,
            String batchCode,
            Integer stockLeft
    ) {}

    public record ToggleWishlistResult(boolean favorite, List<WishlistItemResponse> items) {}

    public record AddressResponse(
            String id,
            String label,
            String receiverName,
            String receiverPhone,
            String address,
            boolean isDefault
    ) {
        static AddressResponse from(UserAddress entity) {
            return new AddressResponse(
                    String.valueOf(entity.getId()),
                    entity.getLabel(),
                    entity.getReceiverName(),
                    entity.getReceiverPhone(),
                    entity.getAddress(),
                    entity.isDefault()
            );
        }
    }

    public record CreateAddressRequest(
            String label,
            @NotBlank(message = "Tên người nhận không được để trống") String receiverName,
            @NotBlank(message = "Số điện thoại không được để trống") String receiverPhone,
            @NotBlank(message = "Địa chỉ giao hàng không được để trống") String address,
            boolean isDefault
    ) {}

    @GetMapping("/wishlist")
    public ApiResponse<List<WishlistItemResponse>> getWishlist(Authentication authentication) {
        String email = actorEmail(authentication);
        List<WishlistItemResponse> items = wishlistRepository
                .findByUserEmailIgnoreCaseOrderByCreatedAtDesc(email)
                .stream()
                .map(WishlistItemResponse::from)
                .toList();
        return ApiResponse.ok("Wishlist retrieved", items);
    }

    @PostMapping("/wishlist/toggle")
    @Transactional
    public ApiResponse<ToggleWishlistResult> toggleWishlist(
            @Valid @RequestBody ToggleWishlistRequest request,
            Authentication authentication
    ) {
        String email = actorEmail(authentication);
        String productId = request.productId().trim();
        Optional<UserWishlistItem> existing = wishlistRepository.findByUserEmailIgnoreCaseAndProductId(email, productId);
        boolean favorite;
        if (existing.isPresent()) {
            wishlistRepository.delete(existing.get());
            favorite = false;
        } else {
            wishlistRepository.save(UserWishlistItem.builder()
                    .userEmail(email)
                    .productId(productId)
                    .productName(request.name().trim())
                    .price(request.price() != null ? request.price() : 0L)
                    .oldPrice(request.oldPrice())
                    .unit(request.unit())
                    .farm(request.farm())
                    .origin(request.origin())
                    .cert(request.cert())
                    .image(request.image())
                    .batchCode(request.batchCode())
                    .stockLeft(request.stockLeft())
                    .createdAt(LocalDateTime.now())
                    .build());
            favorite = true;
        }
        List<WishlistItemResponse> items = wishlistRepository
                .findByUserEmailIgnoreCaseOrderByCreatedAtDesc(email)
                .stream()
                .map(WishlistItemResponse::from)
                .toList();
        return ApiResponse.ok(favorite ? "Đã lưu sản phẩm yêu thích" : "Đã bỏ khỏi danh sách yêu thích",
                new ToggleWishlistResult(favorite, items));
    }

    @DeleteMapping("/wishlist/{productId}")
    @Transactional
    public ApiResponse<List<WishlistItemResponse>> removeWishlistItem(
            @PathVariable String productId,
            Authentication authentication
    ) {
        String email = actorEmail(authentication);
        wishlistRepository.deleteByUserEmailIgnoreCaseAndProductId(email, productId.trim());
        List<WishlistItemResponse> items = wishlistRepository
                .findByUserEmailIgnoreCaseOrderByCreatedAtDesc(email)
                .stream()
                .map(WishlistItemResponse::from)
                .toList();
        return ApiResponse.ok("Đã xóa khỏi danh sách yêu thích", items);
    }

    @GetMapping("/addresses")
    public ApiResponse<List<AddressResponse>> getAddresses(Authentication authentication) {
        String email = actorEmail(authentication);
        List<AddressResponse> addresses = addressRepository
                .findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(email)
                .stream()
                .map(AddressResponse::from)
                .toList();
        return ApiResponse.ok("Addresses retrieved", addresses);
    }

    @PostMapping("/addresses")
    @Transactional
    public ApiResponse<List<AddressResponse>> addAddress(
            @Valid @RequestBody CreateAddressRequest request,
            Authentication authentication
    ) {
        String email = actorEmail(authentication);
        List<UserAddress> existing = addressRepository.findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(email);
        boolean makeDefault = existing.isEmpty() || request.isDefault();
        if (makeDefault && !existing.isEmpty()) {
            existing.forEach(a -> a.setDefault(false));
            addressRepository.saveAll(existing);
        }
        String label = (request.label() != null && !request.label().isBlank())
                ? request.label().trim()
                : (existing.isEmpty() ? "Nhà riêng" : "Địa chỉ " + (existing.size() + 1));

        addressRepository.save(UserAddress.builder()
                .userEmail(email)
                .label(label)
                .receiverName(request.receiverName().trim())
                .receiverPhone(request.receiverPhone().trim())
                .address(request.address().trim())
                .isDefault(makeDefault)
                .createdAt(LocalDateTime.now())
                .build());

        List<AddressResponse> list = addressRepository
                .findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(email)
                .stream()
                .map(AddressResponse::from)
                .toList();
        return ApiResponse.ok("Đã lưu địa chỉ giao hàng", list);
    }

    @PatchMapping("/addresses/{id}/default")
    @Transactional
    public ApiResponse<List<AddressResponse>> setDefaultAddress(
            @PathVariable Long id,
            Authentication authentication
    ) {
        String email = actorEmail(authentication);
        UserAddress target = addressRepository.findByIdAndUserEmailIgnoreCase(id, email)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy địa chỉ"));
        List<UserAddress> all = addressRepository.findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(email);
        for (UserAddress addr : all) {
            addr.setDefault(addr.getId().equals(target.getId()));
        }
        addressRepository.saveAll(all);
        List<AddressResponse> list = addressRepository
                .findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(email)
                .stream()
                .map(AddressResponse::from)
                .toList();
        return ApiResponse.ok("Đã cập nhật địa chỉ mặc định", list);
    }

    @DeleteMapping("/addresses/{id}")
    @Transactional
    public ApiResponse<List<AddressResponse>> deleteAddress(
            @PathVariable Long id,
            Authentication authentication
    ) {
        String email = actorEmail(authentication);
        UserAddress target = addressRepository.findByIdAndUserEmailIgnoreCase(id, email)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy địa chỉ"));
        boolean wasDefault = target.isDefault();
        addressRepository.delete(target);

        List<UserAddress> remaining = addressRepository.findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc(email);
        if (wasDefault && !remaining.isEmpty() && remaining.stream().noneMatch(UserAddress::isDefault)) {
            remaining.get(0).setDefault(true);
            addressRepository.save(remaining.get(0));
        }
        return ApiResponse.ok("Đã xóa địa chỉ", remaining.stream().map(AddressResponse::from).toList());
    }

    private String actorEmail(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication.getName() == null
                || "anonymousUser".equalsIgnoreCase(authentication.getName())
                || authentication instanceof AnonymousAuthenticationToken) {
            throw new AuthenticationCredentialsNotFoundException("Vui lòng đăng nhập để đồng bộ dữ liệu");
        }
        return authentication.getName().trim().toLowerCase(Locale.ROOT);
    }
}
