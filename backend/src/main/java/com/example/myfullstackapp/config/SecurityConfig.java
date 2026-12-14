package com.example.myfullstackapp.config;

import com.example.myfullstackapp.security.*;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final CustomUserDetailsService userDetailsService;
    private final RestAuthenticationEntryPoint authenticationEntryPoint;
    private final RestAccessDeniedHandler accessDeniedHandler;
    private final AppProperties properties;
    private final Environment environment;

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        return http.csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(ex -> ex.authenticationEntryPoint(authenticationEntryPoint).accessDeniedHandler(accessDeniedHandler))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/v1/auth/**", "/actuator/health", "/v3/api-docs/**", "/api-docs/**", "/swagger-ui/**", "/swagger-ui.html", "/ws/distributor", "/ws/distributor/**").permitAll()
                        // A self-locked user cannot create a JWT; this endpoint
                        // verifies the current password and clears self-locks only.
                        .requestMatchers(HttpMethod.DELETE, "/api/v1/users/me/lock").permitAll()
                        .requestMatchers("/api/v1/users/**", "/api/v1/verifications/**").authenticated()
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/farmer/farms/*/verification-decision",
                                "/api/v1/farmer/certificates/*/decision").hasRole("ADMIN")
                        .requestMatchers("/api/v1/loyalty/**").authenticated()
                        .requestMatchers(HttpMethod.POST, "/api/v1/payment/payos/webhook", "/api/v1/payment/payos/create-payment-link").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/payment/payos/check-status/*").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/knowledge/search").permitAll()
                        .requestMatchers("/api/v1/campaigns/**", "/api/v1/blog-posts/**", "/api/v1/vouchers/**", "/api/v1/contact/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/categories/**", "/api/v1/products/**", "/api/v1/traceability/**", "/api/v1/orders/**", "/api/v1/reviews/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/orders/**", "/api/v1/farmer/**", "/api/v1/products/**", "/api/v1/reviews/**").permitAll()
                        .requestMatchers(HttpMethod.PATCH, "/api/v1/orders/**", "/api/v1/farmer/**").permitAll()
                        .requestMatchers(HttpMethod.PUT, "/api/v1/farmer/**").permitAll()
                        .requestMatchers(HttpMethod.DELETE, "/api/v1/farmer/**", "/api/v1/products/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/farmer/**").permitAll()
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .anyRequest().authenticated())
                .authenticationProvider(authenticationProvider())
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                .build();
    }

    @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }

    @Bean
    DaoAuthenticationProvider authenticationProvider() {
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider();
        provider.setUserDetailsService(userDetailsService);
        provider.setPasswordEncoder(passwordEncoder());
        return provider;
    }

    @Bean
    AuthenticationManager authenticationManager(AuthenticationConfiguration configuration) throws Exception {
        return configuration.getAuthenticationManager();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        List<String> originPatterns = new java.util.ArrayList<>(
                Arrays.stream(properties.getCors().getAllowedOrigins().split(","))
                        .map(String::trim)
                        .filter(origin -> !origin.isEmpty())
                        .toList()
        );
        boolean isDevProfile = environment != null
                && Arrays.stream(environment.getActiveProfiles())
                        .anyMatch(profile -> "dev".equalsIgnoreCase(profile));
        if (isDevProfile) {
            originPatterns.add("http://192.168.*:*");
            originPatterns.add("http://10.*:*");
            originPatterns.add("http://172.*:*");
            originPatterns.add("https://*.lhr.life");
            originPatterns.add("https://*.trycloudflare.com");
        }
        configuration.setAllowedOriginPatterns(originPatterns);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Authorization", "Content-Type"));
        configuration.setExposedHeaders(List.of("Authorization"));
        configuration.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
