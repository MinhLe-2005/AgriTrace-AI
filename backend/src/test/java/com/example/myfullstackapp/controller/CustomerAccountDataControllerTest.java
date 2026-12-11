package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.entity.UserAddress;
import com.example.myfullstackapp.entity.UserWishlistItem;
import com.example.myfullstackapp.repository.UserAddressRepository;
import com.example.myfullstackapp.repository.UserWishlistRepository;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class CustomerAccountDataControllerTest {

    private Authentication auth(String email) {
        return new UsernamePasswordAuthenticationToken(email, "pw", List.of());
    }

    @Test
    void toggleWishlistAddsThenRemovesProductForSignedInUser() {
        UserWishlistRepository wishlistRepo = mock(UserWishlistRepository.class);
        UserAddressRepository addressRepo = mock(UserAddressRepository.class);
        CustomerAccountDataController controller = new CustomerAccountDataController(wishlistRepo, addressRepo);

        var req = new CustomerAccountDataController.ToggleWishlistRequest(
                "prod-1", "Dâu Tây", 170100L, 210000L, "Hộp", "HTX Mộc Châu", "Sơn La", "VietGAP", "/img.jpg", "LOT-1", 10
        );

        UserWishlistItem savedItem = UserWishlistItem.builder()
                .id(1L)
                .userEmail("khach@agri.vn")
                .productId("prod-1")
                .productName("Dâu Tây")
                .price(170100L)
                .unit("Hộp")
                .farm("HTX Mộc Châu")
                .image("/img.jpg")
                .build();

        when(wishlistRepo.findByUserEmailIgnoreCaseAndProductId("khach@agri.vn", "prod-1"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(savedItem));
        when(wishlistRepo.save(any(UserWishlistItem.class))).thenReturn(savedItem);
        when(wishlistRepo.findByUserEmailIgnoreCaseOrderByCreatedAtDesc("khach@agri.vn"))
                .thenReturn(List.of(savedItem))
                .thenReturn(List.of());

        var added = controller.toggleWishlist(req, auth("khach@agri.vn"));
        assertTrue(added.data().favorite());
        assertEquals(1, added.data().items().size());

        var removed = controller.toggleWishlist(req, auth("khach@agri.vn"));
        assertFalse(removed.data().favorite());
        assertTrue(removed.data().items().isEmpty());
        verify(wishlistRepo).delete(savedItem);
    }

    @Test
    void deletingDefaultAddressPromotesNextSavedAddress() {
        UserWishlistRepository wishlistRepo = mock(UserWishlistRepository.class);
        UserAddressRepository addressRepo = mock(UserAddressRepository.class);
        CustomerAccountDataController controller = new CustomerAccountDataController(wishlistRepo, addressRepo);

        UserAddress first = UserAddress.builder()
                .id(10L)
                .userEmail("khach@agri.vn")
                .label("Nhà riêng")
                .receiverName("Minh")
                .receiverPhone("0901234567")
                .address("Quận 1")
                .isDefault(true)
                .build();
        UserAddress second = UserAddress.builder()
                .id(11L)
                .userEmail("khach@agri.vn")
                .label("Công ty")
                .receiverName("Minh")
                .receiverPhone("0901234567")
                .address("Quận 3")
                .isDefault(false)
                .build();

        when(addressRepo.findByIdAndUserEmailIgnoreCase(10L, "khach@agri.vn")).thenReturn(Optional.of(first));
        when(addressRepo.findByUserEmailIgnoreCaseOrderByIsDefaultDescCreatedAtAsc("khach@agri.vn"))
                .thenReturn(List.of(second));

        var remaining = controller.deleteAddress(10L, auth("khach@agri.vn"));
        assertEquals(1, remaining.data().size());
        assertTrue(remaining.data().get(0).isDefault());
        verify(addressRepo).save(second);
    }
}
