package com.example.myfullstackapp.config;

import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseUserAssignment;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.example.myfullstackapp.repository.WarehouseUserAssignmentRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** Keeps the local demo warehouse account assigned to every active warehouse. */
@Component
@Profile("dev")
@RequiredArgsConstructor
@Order(Ordered.LOWEST_PRECEDENCE)
public class DevDemoWarehouseAssignmentBootstrap implements ApplicationRunner {
    private static final String DEMO_WAREHOUSE_EMAIL = "warehouse@sportvenue.com";

    private final UserRepository userRepository;
    private final WarehouseRepository warehouseRepository;
    private final WarehouseUserAssignmentRepository assignmentRepository;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        var warehouseUser = userRepository.findByEmailIgnoreCase(DEMO_WAREHOUSE_EMAIL).orElse(null);
        if (warehouseUser == null || warehouseUser.getId() == null || !warehouseUser.isActive()) {
            return;
        }

        Set<UUID> assignedWarehouseIds = assignmentRepository.findByUserId(warehouseUser.getId())
                .stream()
                .map(WarehouseUserAssignment::getWarehouseId)
                .collect(Collectors.toSet());

        for (Warehouse warehouse : warehouseRepository.findAll()) {
            if (warehouse.isActive() && !assignedWarehouseIds.contains(warehouse.getId())) {
                assignmentRepository.save(WarehouseUserAssignment.builder()
                        .userId(warehouseUser.getId())
                        .warehouseId(warehouse.getId())
                        .accessRole(WarehouseUserAssignment.AccessRole.MANAGER)
                        .assignedBy("DEV_BOOTSTRAP")
                        .build());
            }
        }
    }
}
