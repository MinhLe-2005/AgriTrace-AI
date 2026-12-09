package com.example.myfullstackapp.controller;

import com.example.myfullstackapp.entity.Review;
import com.example.myfullstackapp.entity.ReviewLike;
import com.example.myfullstackapp.repository.*;
import com.example.myfullstackapp.service.LoyaltyService;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ReviewControllerLikeTest {

    @Test
    void authenticatedUserCannotDoubleLikeAndUnlikeDecrementsOnce() {
        ReviewRepository reviewRepo = mock(ReviewRepository.class);
        ReviewLikeRepository likeRepo = mock(ReviewLikeRepository.class);
        ReviewController controller = new ReviewController(
                reviewRepo,
                mock(OrderRepository.class),
                mock(ProductRepository.class),
                mock(UserRepository.class),
                mock(LoyaltyService.class)
        );
        ReflectionTestUtils.setField(controller, "reviewLikeRepository", likeRepo);

        Review review = Review.builder().id(5L).orderCode("AGRI-1").productName("Kale").rating(5).likesCount(0).build();
        when(reviewRepo.findById(5L)).thenReturn(Optional.of(review));
        when(reviewRepo.save(any(Review.class))).thenAnswer(inv -> inv.getArgument(0));

        Authentication userAuth = new UsernamePasswordAuthenticationToken("buyer@agri.vn", "pw", List.of());

        when(likeRepo.existsByReviewIdAndUserEmailIgnoreCase(5L, "buyer@agri.vn"))
                .thenReturn(false)
                .thenReturn(true);

        var firstLike = controller.likeReview(5L, null, userAuth);
        assertEquals(1, firstLike.data().getLikesCount());

        var duplicateLike = controller.likeReview(5L, null, userAuth);
        assertEquals(1, duplicateLike.data().getLikesCount());

        ReviewLike persistedLike = ReviewLike.builder().id(1L).reviewId(5L).userEmail("buyer@agri.vn").build();
        when(likeRepo.findByReviewIdAndUserEmailIgnoreCase(5L, "buyer@agri.vn")).thenReturn(Optional.of(persistedLike));
        when(likeRepo.findByUserEmailIgnoreCase("buyer@agri.vn")).thenReturn(List.of(persistedLike));

        assertEquals(List.of(5L), controller.getLikedReviewIds(null, userAuth).data());

        var unliked = controller.unlikeReview(5L, null, userAuth);
        assertEquals(0, unliked.data().getLikesCount());
        verify(likeRepo).delete(persistedLike);
    }
}
