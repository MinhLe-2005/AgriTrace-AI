package com.example.myfullstackapp.service;

import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class OtpServiceTest {

    private EmailService emailService;
    private UserRepository userRepository;
    private OtpService otpService;

    @BeforeEach
    void setUp() {
        emailService = mock(EmailService.class);
        userRepository = mock(UserRepository.class);
        otpService = new OtpService(emailService, userRepository);
    }

    @Test
    void rejectsRegisteredEmailBeforeSendingOtp() {
        when(userRepository.existsByEmailIgnoreCase("used@example.com")).thenReturn(true);

        assertThrows(
                ConflictException.class,
                () -> otpService.generateAndSendOtp(" Used@Example.com ", "new_user")
        );

        verifyNoInteractions(emailService);
        verify(userRepository, never()).existsByUsernameIgnoreCase(org.mockito.ArgumentMatchers.anyString());
    }

    @Test
    void rejectsRegisteredUsernameBeforeSendingOtp() {
        when(userRepository.existsByUsernameIgnoreCase("used_user")).thenReturn(true);

        assertThrows(
                ConflictException.class,
                () -> otpService.generateAndSendOtp("new@example.com", " Used_User ")
        );

        verifyNoInteractions(emailService);
    }
}
