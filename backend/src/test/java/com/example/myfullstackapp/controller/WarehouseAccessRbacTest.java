package com.example.myfullstackapp.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.example.myfullstackapp.config.SecurityConfig;
import com.example.myfullstackapp.config.WarehouseAccessConfiguration;
import com.example.myfullstackapp.dto.warehouse.StorageLocationResponse;
import com.example.myfullstackapp.dto.warehouse.WarehouseNetworkDto.ManagerOption;
import com.example.myfullstackapp.dto.warehouse.WarehouseResponse;
import com.example.myfullstackapp.entity.*;
import com.example.myfullstackapp.entity.WarehouseUserAssignment.AccessRole;
import com.example.myfullstackapp.repository.*;
import com.example.myfullstackapp.security.*;
import com.example.myfullstackapp.service.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

@WebMvcTest({
    WarehouseController.class,
    StorageLocationController.class,
    WarehouseAccessController.class,
    WarehouseNetworkController.class
})
@ActiveProfiles("warehouse-test")
@Import({
    SecurityConfig.class,
    RestAuthenticationEntryPoint.class,
    RestAccessDeniedHandler.class,
    WarehouseAccessConfiguration.class,
    WarehouseAccessService.class,
    WarehouseSecurityAuditService.class
})
class WarehouseAccessRbacTest {
    private static final UUID WH_A = UUID.randomUUID();
    private static final UUID WH_B = UUID.randomUUID();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private CorsConfigurationSource corsConfigurationSource;

    @MockitoBean
    private WarehouseService warehouseService;
    @MockitoBean
    private StorageLocationService locationService;
    @MockitoBean
    private WarehouseNetworkService networkService;
    @MockitoBean
    private FarmerMediaStorageService mediaStorageService;
    @MockitoBean
    private WarehouseUserAssignmentRepository assignments;
    @MockitoBean
    private WarehouseRepository warehouses;
    @MockitoBean
    private UserRepository users;
    @MockitoBean
    private WarehouseSecurityAuditLogRepository securityAuditLogs;
    @MockitoBean
    private JwtTokenService jwtTokenService;
    @MockitoBean
    private CustomUserDetailsService userDetailsService;

    private User operatorA;
    private User viewerA;
    private User managerA;
    private User adminUser;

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
        adminUser =
                User.builder()
                        .id(UUID.randomUUID())
                        .email("admin@agritrace.vn")
                        .fullName("Quản trị viên")
                        .active(true)
                        .roles(Set.of(Role.builder().name(RoleName.ADMIN).build()))
                        .build();

        when(users.findByEmailIgnoreCase("op-a@agritrace.vn")).thenReturn(Optional.of(operatorA));
        when(users.findByEmailIgnoreCase("viewer-a@agritrace.vn")).thenReturn(Optional.of(viewerA));
        when(users.findByEmailIgnoreCase("mgr-a@agritrace.vn")).thenReturn(Optional.of(managerA));
        when(users.findByEmailIgnoreCase("admin@agritrace.vn")).thenReturn(Optional.of(adminUser));
        when(users.findById(operatorA.getId())).thenReturn(Optional.of(operatorA));
        when(users.findById(viewerA.getId())).thenReturn(Optional.of(viewerA));
        when(users.findById(managerA.getId())).thenReturn(Optional.of(managerA));
        when(users.findById(adminUser.getId())).thenReturn(Optional.of(adminUser));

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
        when(networkService.listEligibleManagers())
                .thenReturn(
                        List.of(
                                new ManagerOption(
                                        managerA.getId(),
                                        managerA.getFullName(),
                                        managerA.getEmail(),
                                        List.of("WAREHOUSE"))));
        when(securityAuditLogs.findTop100ByWarehouseIdOrderByCreatedAtDesc(any()))
                .thenReturn(List.of());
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

        ArgumentCaptor<WarehouseSecurityAuditLog> auditCaptor =
                ArgumentCaptor.forClass(WarehouseSecurityAuditLog.class);
        verify(securityAuditLogs, atLeastOnce()).save(auditCaptor.capture());
        assertThat(auditCaptor.getAllValues())
                .anySatisfy(
                        entry -> {
                            assertThat(entry.getAction()).isEqualTo("ACCESS_DENIED");
                            assertThat(entry.getOutcome()).isEqualTo("DENY");
                            assertThat(entry.getActor()).isEqualTo("op-a@agritrace.vn");
                        });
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
    void scopedManagerCanManageOwnWarehouseMasterAndAssignmentsButCannotCreateWarehouseOrTouchOtherWarehouse()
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
                .andExpect(jsonPath("$.data.canCreateWarehouse").value(false))
                .andExpect(jsonPath("$.data.grants[0].accessRole").value("MANAGER"));
        // Non-ADMIN MANAGER cannot create new warehouses
        mvc.perform(
                        post("/api/v1/warehouses")
                                .with(mgr)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isForbidden());
        mvc.perform(
                        put("/api/v1/warehouses/" + WH_B)
                                .with(mgr)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminBypassesWarehouseScopeRestrictionsAndCanCreateWarehouse() throws Exception {
        var admin = user("admin@agritrace.vn").roles("ADMIN");
        Warehouse whEntity = Warehouse.builder().id(WH_A).name("Kho A").active(true).build();
        when(warehouses.findAll(any(org.springframework.data.domain.Sort.class)))
                .thenReturn(List.of(whEntity));
        WarehouseResponse expectedResp = warehouseService.getById(WH_A);
        when(warehouseService.create(any())).thenReturn(expectedResp);

        mvc.perform(get("/api/v1/warehouses/" + WH_B + "/locations").with(admin))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/warehouses/my-access").with(admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scopeMode").value("ADMIN"))
                .andExpect(jsonPath("$.data.canCreateWarehouse").value(true));

        String whJson =
                "{\"name\":\"Kho Mới\",\"location\":\"HCM\",\"capacityTons\":10.00,\"tempTargetC\":4.0,\"humidityTarget\":85.0}";
        mvc.perform(
                        post("/api/v1/warehouses")
                                .with(admin)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(whJson))
                .andExpect(status().isCreated());
    }

    @Test
    void networkManagersEndpointBlocksViewerAndOperatorAndAllowsManagerAndAdmin() throws Exception {
        mvc.perform(
                        get("/api/v1/warehouses/network/managers")
                                .with(user("viewer-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/v1/warehouses/network/managers")
                                .with(user("op-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/v1/warehouses/network/managers")
                                .with(user("mgr-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].email").value("mgr-a@agritrace.vn"));
        mvc.perform(
                        get("/api/v1/warehouses/network/managers")
                                .with(user("admin@agritrace.vn").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].email").value("mgr-a@agritrace.vn"));
    }

    @Test
    void securityAuditEndpointRequiresManagerOrAdmin() throws Exception {
        UUID auditId = UUID.randomUUID();
        Instant now = Instant.now();
        when(securityAuditLogs.findTop100ByWarehouseIdOrderByCreatedAtDesc(WH_A))
                .thenReturn(
                        List.of(
                                WarehouseSecurityAuditLog.builder()
                                        .id(auditId)
                                        .warehouseId(WH_A)
                                        .actor("op-a@agritrace.vn")
                                        .action("ACCESS_DENIED")
                                        .outcome("DENY")
                                        .httpMethod("GET")
                                        .requestUri("/api/v1/warehouses/" + WH_A + "/security-audit")
                                        .clientIp("127.0.0.1")
                                        .detail("Denied")
                                        .createdAt(now)
                                        .build()));

        mvc.perform(
                        get("/api/v1/warehouses/" + WH_A + "/security-audit")
                                .with(user("viewer-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/v1/warehouses/" + WH_A + "/security-audit")
                                .with(user("op-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isForbidden());
        mvc.perform(
                        get("/api/v1/warehouses/" + WH_A + "/security-audit")
                                .with(user("mgr-a@agritrace.vn").roles("WAREHOUSE")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(auditId.toString()))
                .andExpect(jsonPath("$.data[0].warehouseId").value(WH_A.toString()))
                .andExpect(jsonPath("$.data[0].actor").value("op-a@agritrace.vn"))
                .andExpect(jsonPath("$.data[0].action").value("ACCESS_DENIED"))
                .andExpect(jsonPath("$.data[0].outcome").value("DENY"))
                .andExpect(jsonPath("$.data[0].httpMethod").value("GET"))
                .andExpect(jsonPath("$.data[0].clientIp").value("127.0.0.1"))
                .andExpect(jsonPath("$.data[0].detail").value("Denied"));
        mvc.perform(
                        get("/api/v1/warehouses/" + WH_A + "/security-audit")
                                .with(user("admin@agritrace.vn").roles("ADMIN")))
                .andExpect(status().isOk());
    }

    @Test
    void managerCannotModifyOrRemoveAdminOrLastRemainingManager() throws Exception {
        var mgr = user("mgr-a@agritrace.vn").roles("WAREHOUSE");
        var admin = user("admin@agritrace.vn").roles("ADMIN");
        Warehouse whEntity = Warehouse.builder().id(WH_A).name("Kho A").active(true).build();
        WarehouseUserAssignment mgrAssignment =
                WarehouseUserAssignment.builder()
                        .id(UUID.randomUUID())
                        .userId(managerA.getId())
                        .warehouseId(WH_A)
                        .accessRole(AccessRole.MANAGER)
                        .assignedBy("admin")
                        .createdAt(Instant.now())
                        .build();

        when(warehouses.findByIdForUpdate(WH_A)).thenReturn(Optional.of(whEntity));
        when(assignments.findByWarehouseIdOrderByCreatedAtAsc(WH_A))
                .thenReturn(List.of(mgrAssignment));
        when(assignments.findByUserIdAndWarehouseId(managerA.getId(), WH_A))
                .thenReturn(Optional.of(mgrAssignment));
        when(assignments.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        // MANAGER cannot modify or remove an ADMIN user's assignment
        String upsertAdminJson =
                "{\"userId\":\"" + adminUser.getId() + "\",\"accessRole\":\"VIEWER\"}";
        mvc.perform(
                        put("/api/v1/warehouses/" + WH_A + "/assignments")
                                .with(mgr)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(upsertAdminJson))
                .andExpect(status().isForbidden());
        mvc.perform(
                        delete("/api/v1/warehouses/" + WH_A + "/assignments/" + adminUser.getId())
                                .with(mgr))
                .andExpect(status().isForbidden());

        // MANAGER cannot demote or remove the last remaining MANAGER
        String demoteLastMgrJson =
                "{\"userId\":\"" + managerA.getId() + "\",\"accessRole\":\"OPERATOR\"}";
        mvc.perform(
                        put("/api/v1/warehouses/" + WH_A + "/assignments")
                                .with(mgr)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(demoteLastMgrJson))
                .andExpect(status().isConflict());
        mvc.perform(
                        delete("/api/v1/warehouses/" + WH_A + "/assignments/" + managerA.getId())
                                .with(mgr))
                .andExpect(status().isConflict());

        // ADMIN can demote or remove even the last MANAGER
        mvc.perform(
                        put("/api/v1/warehouses/" + WH_A + "/assignments")
                                .with(admin)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(demoteLastMgrJson))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.accessRole").value("OPERATOR"));
        mvc.perform(
                        delete("/api/v1/warehouses/" + WH_A + "/assignments/" + managerA.getId())
                                .with(admin))
                .andExpect(status().isNoContent());
    }

    @Test
    void evidenceUploadRejectsInvalidMagicBytesAndAcceptsValidPng() throws Exception {
        var op = user("op-a@agritrace.vn").roles("WAREHOUSE");

        MockMultipartFile spoofed =
                new MockMultipartFile(
                        "file",
                        "fake.jpg",
                        "image/jpeg",
                        "<html><script>alert(1)</script></html>".getBytes());
        mvc.perform(
                        multipart("/api/v1/warehouses/" + WH_A + "/evidence-uploads")
                                .file(spoofed)
                                .with(op))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(mediaStorageService);

        byte[] pngBytes = new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
        MockMultipartFile validPng =
                new MockMultipartFile("file", "defect.png", "image/png", pngBytes);
        when(mediaStorageService.storeImage(any(), eq("op-a@agritrace.vn"), eq("warehouse-defect")))
                .thenReturn(
                        new FarmerMediaStorageService.StoredMediaResult(
                                UUID.randomUUID(),
                                "/api/v1/farmer/uploads/test",
                                "defect.png",
                                "image/png",
                                pngBytes.length,
                                "POSTGRES_STORAGE"));
        mvc.perform(
                        multipart("/api/v1/warehouses/" + WH_A + "/evidence-uploads")
                                .file(validPng)
                                .with(op))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.fileName").value("defect.png"));
    }

    @Test
    void nonDevProfileExcludesWildcardDevCorsOriginPatterns() {
        CorsConfiguration cors =
                corsConfigurationSource.getCorsConfiguration(
                        new MockHttpServletRequest("GET", "/api/v1/warehouses"));
        assertThat(cors).isNotNull();
        assertThat(cors.getAllowedOriginPatterns())
                .doesNotContain(
                        "http://192.168.*:*",
                        "http://10.*:*",
                        "http://172.*:*",
                        "https://*.lhr.life",
                        "https://*.trycloudflare.com");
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
