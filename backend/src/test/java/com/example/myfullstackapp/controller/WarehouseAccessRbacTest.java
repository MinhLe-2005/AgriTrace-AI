package com.example.myfullstackapp.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.example.myfullstackapp.config.SecurityConfig;
import com.example.myfullstackapp.config.WarehouseAccessConfiguration;
import com.example.myfullstackapp.dto.warehouse.StorageLocationResponse;
import com.example.myfullstackapp.dto.warehouse.WarehouseResponse;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.entity.WarehouseUserAssignment.AccessRole;
import com.example.myfullstackapp.repository.*;
import com.example.myfullstackapp.security.*;
import com.example.myfullstackapp.service.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

@WebMvcTest({
    WarehouseController.class,
    StorageLocationController.class,
    WarehouseAccessController.class
})
@ActiveProfiles("warehouse-test")
@Import({
    SecurityConfig.class,
    RestAuthenticationEntryPoint.class,
    RestAccessDeniedHandler.class,
    WarehouseAccessConfiguration.class,
    WarehouseAccessService.class
})
class WarehouseAccessRbacTest {
    private static final UUID WH_A = UUID.randomUUID();
    private static final UUID WH_B = UUID.randomUUID();

    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private WarehouseService warehouseService;
    @MockitoBean
    private StorageLocationService locationService;
    @MockitoBean
    private WarehouseUserAssignmentRepository assignments;
    @MockitoBean
    private WarehouseRepository warehouses;
    @MockitoBean
    private UserRepository users;
    @MockitoBean
    private JwtTokenService jwtTokenService;
    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    private User operatorA;
    private User viewerA;
    private User managerA;

    @BeforeEach
    void setUp() {
        operatorA =
                User.builder()
                        .id(UUID.randomUUID())
                        .email("op-a@agritrace.vn")
                        .fullName("Nhân viên Kho A")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.WAREHOUSE).build()))
                        .build();
        viewerA =
                User.builder()
                        .id(UUID.randomUUID())
                        .email("viewer-a@agritrace.vn")
                        .fullName("Giám sát Kho A")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.WAREHOUSE).build()))
                        .build();
        managerA =
                User.builder()
                        .id(UUID.randomUUID())
                        .email("mgr-a@agritrace.vn")
                        .fullName("Quản lý Kho A")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.WAREHOUSE).build()))
                        .build();

        when(users.findByEmailIgnoreCase("op-a@agritrace.vn")).thenReturn(Optional.of(operatorA));
        when(users.findByEmailIgnoreCase("viewer-a@agritrace.vn")).thenReturn(Optional.of(viewerA));
        when(users.findByEmailIgnoreCase("mgr-a@agritrace.vn")).thenReturn(Optional.of(managerA));

        when(assignments.findByUserId(operatorA.getId()))
                .thenReturn(
                        List.of(
                                WarehouseUserAssignment.builder()
                                        .userId(operatorA.getId())
                                        .warehouseId(WH_A)
                                        .accessRole(AccessRole.OPERATOR)
                                        .assignedBy("admin")
                                        .build()));
        when(assignments.findByUserId(viewerA.getId()))
                .thenReturn(
                        List.of(
                                WarehouseUserAssignment.builder()
                                        .userId(viewerA.getId())
                                        .warehouseId(WH_A)
                                        .accessRole(AccessRole.VIEWER)
                                        .assignedBy("admin")
                                        .build()));
        when(assignments.findByUserId(managerA.getId()))
                .thenReturn(
                        List.of(
                                WarehouseUserAssignment.builder()
                                        .userId(managerA.getId())
                                        .warehouseId(WH_A)
                                        .accessRole(AccessRole.MANAGER)
                                        .assignedBy("admin")
                                        .build()));

        when(warehouses.findByManagerId(any())).thenReturn(List.of());
        when(warehouseService.getById(any()))
                .thenReturn(
                        new WarehouseResponse(
                                WH_A,
                                "Kho A",
                                "HCM",
                                null,
                                new BigDecimal("10.00"),
                                new BigDecimal("4.0"),
                                new BigDecimal("85.0"),
                                true,
                                Instant.now()));
        when(locationService.getAll(any())).thenReturn(List.of());
        when(locationService.create(any(), any()))
                .thenReturn(
                        new StorageLocationResponse(
                                UUID.randomUUID(),
                                WH_A,
                                "A-01",
                                "Kệ A1",
                                new BigDecimal("2.00"),
                                new BigDecimal("4.0"),
                                new BigDecimal("85.0"),
                                true,
                                Instant.now(),
                                Instant.now()));
    }

    @Test
    void scopedOperatorCanOperateAssignedWarehouseButIsBlockedOnOtherWarehouseAndMasterAdmin()
            throws Exception {
        var op = user("op-a@agritrace.vn").roles("WAREHOUSE");
        String rackJson =
                "{\"code\":\"A-01\",\"name\":\"Rack\",\"capacityTons\":2.00,\"tempTargetC\":4.0,\"humidityTarget\":85.0}";
        String whJson =
                "{\"name\":\"Kho A\",\"location\":\"HCM\",\"capacityTons\":10.00,\"tempTargetC\":4.0,\"humidityTarget\":85.0}";

        // Allowed on assigned Warehouse A
        mvc.perform(get("/api/v1/warehouses/" + WH_A + "/locations").with(op))
                .andExpect(status().isOk());
        mvc.perform(
                        post("/api/v1/warehouses/" + WH_A + "/locations")
                                .with(op)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(rackJson))
                .andExpect(status().isCreated());

        // Blocked on unassigned Warehouse B (read & write)
        mvc.perform(get("/api/v1/warehouses/" + WH_B + "/locations").with(op))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/warehouses/" + WH_B + "/locations")
                                .with(op)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(rackJson))
                .andExpect(status().isForbidden());

        // Blocked from MANAGER-only master updates, deactivation, assignments, and creating new warehouses
        mvc.perform(
                        put("/api/v1/warehouses/" + WH_A)
                                .with(op)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/warehouses/" + WH_A).with(op))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/warehouses/" + WH_A + "/assignments").with(op))
                .andExpect(status().isForbidden());
        mvc.perform(
                        post("/api/v1/warehouses")
                                .with(op)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isForbidden());
    }

    @Test
    void scopedViewerCanReadAssignedWarehouseOnlyAndCannotMutate() throws Exception {
        var viewer = user("viewer-a@agritrace.vn").roles("WAREHOUSE");
        String rackJson =
                "{\"code\":\"A-01\",\"name\":\"Rack\",\"capacityTons\":2.00,\"tempTargetC\":4.0,\"humidityTarget\":85.0}";

        mvc.perform(get("/api/v1/warehouses/" + WH_A + "/locations").with(viewer))
                .andExpect(status().isOk());
        mvc.perform(
                        post("/api/v1/warehouses/" + WH_A + "/locations")
                                .with(viewer)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(rackJson))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/warehouses/" + WH_B + "/locations").with(viewer))
                .andExpect(status().isForbidden());
    }

    @Test
    void scopedManagerCanManageOwnWarehouseMasterAndAssignmentsButNotOtherWarehouse()
            throws Exception {
        var mgr = user("mgr-a@agritrace.vn").roles("WAREHOUSE");
        Warehouse whEntity = Warehouse.builder().id(WH_A).name("Kho A").active(true).build();
        when(warehouses.findById(WH_A)).thenReturn(Optional.of(whEntity));
        when(warehouses.findAllById(any())).thenReturn(List.of(whEntity));
        when(assignments.findByWarehouseIdOrderByCreatedAtAsc(WH_A)).thenReturn(List.of());
        WarehouseResponse expectedResp = warehouseService.getById(WH_A);
        when(warehouseService.update(eq(WH_A), any())).thenReturn(expectedResp);

        String whJson =
                "{\"name\":\"Kho A\",\"location\":\"HCM\",\"capacityTons\":10.00,\"tempTargetC\":4.0,\"humidityTarget\":85.0}";

        mvc.perform(
                        put("/api/v1/warehouses/" + WH_A)
                                .with(mgr)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/warehouses/" + WH_A + "/assignments").with(mgr))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/warehouses/my-access").with(mgr))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scopeMode").value("SCOPED"))
                .andExpect(jsonPath("$.data.canCreateWarehouse").value(true))
                .andExpect(jsonPath("$.data.grants[0].accessRole").value("MANAGER"));
        mvc.perform(
                        put("/api/v1/warehouses/" + WH_B)
                                .with(mgr)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminBypassesWarehouseScopeRestrictions() throws Exception {
        var admin = user("admin@agritrace.vn").roles("ADMIN");
        mvc.perform(get("/api/v1/warehouses/" + WH_B + "/locations").with(admin))
                .andExpect(status().isOk());
    }

    @Test
    void warehouseListIsFilteredToAssignedScopeAndUnassignedStaffAreStrictlyDenied()
            throws Exception {
        WarehouseResponse respA =
                new WarehouseResponse(
                        WH_A,
                        "Kho A",
                        "HCM",
                        null,
                        new BigDecimal("10.00"),
                        new BigDecimal("4.0"),
                        new BigDecimal("85.0"),
                        true,
                        Instant.now());
        WarehouseResponse respB =
                new WarehouseResponse(
                        WH_B,
                        "Kho B",
                        "HN",
                        null,
                        new BigDecimal("10.00"),
                        new BigDecimal("4.0"),
                        new BigDecimal("85.0"),
                        true,
                        Instant.now());
        when(warehouseService.getAll()).thenReturn(List.of(respA, respB));

        // Scoped operator only sees WH_A in GET /api/v1/warehouses
        mvc.perform(get("/api/v1/warehouses").with(user("op-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value(WH_A.toString()));

        // Admin sees all warehouses
        mvc.perform(get("/api/v1/warehouses").with(user("admin@agritrace.vn").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        // Unassigned staff member sees empty list and is denied 403 on any warehouse
        User unassigned =
                User.builder()
                        .id(UUID.randomUUID())
                        .email("new-staff@agritrace.vn")
                        .fullName("Nhân viên mới")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.WAREHOUSE).build()))
                        .build();
        when(users.findByEmailIgnoreCase("new-staff@agritrace.vn"))
                .thenReturn(Optional.of(unassigned));
        when(assignments.findByUserId(unassigned.getId())).thenReturn(List.of());

        var newStaff = user("new-staff@agritrace.vn").roles("WAREHOUSE");
        mvc.perform(get("/api/v1/warehouses").with(newStaff))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(get("/api/v1/warehouses/" + WH_A + "/locations").with(newStaff))
                .andExpect(status().isForbidden());
    }
}
