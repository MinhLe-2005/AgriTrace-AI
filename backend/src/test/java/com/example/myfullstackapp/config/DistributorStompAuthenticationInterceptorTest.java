package com.example.myfullstackapp.config;

import com.example.myfullstackapp.security.CustomUserDetailsService;
import com.example.myfullstackapp.security.JwtTokenService;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.userdetails.User;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class DistributorStompAuthenticationInterceptorTest {
    @Test
    void rejectsMissingTokenOnStompConnect() {
        DistributorStompAuthenticationInterceptor interceptor = new DistributorStompAuthenticationInterceptor(
                mock(JwtTokenService.class), mock(CustomUserDetailsService.class));

        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(connect(null), mock(MessageChannel.class)));
    }

    @Test
    void rejectsMalformedOrExpiredTokens() {
        JwtTokenService tokens = mock(JwtTokenService.class);
        CustomUserDetailsService users = mock(CustomUserDetailsService.class);
        DistributorStompAuthenticationInterceptor interceptor = new DistributorStompAuthenticationInterceptor(tokens, users);
        when(tokens.parse("bad")).thenThrow(new IllegalArgumentException("bad token"));

        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(connect("Bearer bad"), mock(MessageChannel.class)));

        var parsed = mock(io.jsonwebtoken.Claims.class);
        when(parsed.getSubject()).thenReturn("driver@example.com");
        when(tokens.parse("expired")).thenReturn(parsed);
        var user = User.withUsername("driver@example.com").password("n/a").authorities("ROLE_DISTRIBUTOR").build();
        when(users.loadUserByUsername("driver@example.com")).thenReturn(user);
        when(tokens.isValidAccessToken("expired", "driver@example.com")).thenReturn(false);

        assertThrows(AccessDeniedException.class, () -> interceptor.preSend(connect("Bearer expired"), mock(MessageChannel.class)));
    }

    @Test
    void attachesAuthenticatedPrincipalForValidToken() {
        JwtTokenService tokens = mock(JwtTokenService.class);
        CustomUserDetailsService users = mock(CustomUserDetailsService.class);
        DistributorStompAuthenticationInterceptor interceptor = new DistributorStompAuthenticationInterceptor(tokens, users);
        var claims = mock(io.jsonwebtoken.Claims.class);
        when(claims.getSubject()).thenReturn("driver@example.com");
        when(tokens.parse("valid")).thenReturn(claims);
        var user = User.withUsername("driver@example.com").password("n/a").authorities("ROLE_DISTRIBUTOR").build();
        when(users.loadUserByUsername("driver@example.com")).thenReturn(user);
        when(tokens.isValidAccessToken("valid", "driver@example.com")).thenReturn(true);

        Message<?> result = interceptor.preSend(connect("Bearer valid"), mock(MessageChannel.class));
        assertEquals("driver@example.com", StompHeaderAccessor.wrap(result).getUser().getName());
    }

    private Message<byte[]> connect(String authorization) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        if (authorization != null) accessor.setNativeHeader("Authorization", authorization);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }
}
