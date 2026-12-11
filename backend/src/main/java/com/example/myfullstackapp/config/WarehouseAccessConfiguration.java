package com.example.myfullstackapp.config;

import com.example.myfullstackapp.security.WarehouseAccessInterceptor;
import com.example.myfullstackapp.service.WarehouseAccessService;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@RequiredArgsConstructor
public class WarehouseAccessConfiguration implements WebMvcConfigurer {
    private final ObjectProvider<WarehouseAccessService> accessServiceProvider;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        WarehouseAccessService accessService = accessServiceProvider.getIfAvailable();
        if (accessService != null) {
            registry.addInterceptor(new WarehouseAccessInterceptor(accessService))
                    .addPathPatterns("/api/v1/warehouses", "/api/v1/warehouses/**");
        }
    }
}
