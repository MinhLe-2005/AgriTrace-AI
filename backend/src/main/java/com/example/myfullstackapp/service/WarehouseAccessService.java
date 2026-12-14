package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.warehouse.WarehouseAccessDto.*;
import com.example.myfullstackapp.entity.RoleName;
import com.example.myfullstackapp.entity.User;
import com.example.myfullstackapp.entity.Warehouse;
import com.example.myfullstackapp.entity.WarehouseUserAssignment;
import com.example.myfullstackapp.entity.WarehouseUserAssignment.AccessRole;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.UserRepository;
import com.example.myfullstackapp.repository.WarehouseRepository;
import com.example.myfullstackapp.repository.WarehouseUserAssignmentRepository;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
@RequiredArgsConstructor
public class WarehouseAccessService {
    private final WarehouseUserAssignmentRepository assignments;
    private final WarehouseRepository warehouses;
    private final UserRepository users;

    @Autowired(required = false)
    private WarehouseSecurityAuditService securityAuditService;

    @Value("${warehouse.rbac.strict-unassigned-deny:true}")
    private boolean strictUnassignedDeny = true;

    void setStrictUnassignedDeny(boolean strictUnassignedDeny) {
        this.strictUnassignedDeny = strictUnassignedDeny;
    }

    public boolean isAdmin(Authentication auth) {
        return hasAuthority(auth, "ROLE_ADMIN");
    }

    public boolean isWarehouseStaff(Authentication auth) {
        return hasAuthority(auth, "ROLE_WAREHOUSE");
    }

    /**
     * Returns {@link Optional#empty()} when the caller has unrestricted network visibility
     * (e.g. ADMIN or legacy fallback mode), or a bounded set of permitted warehouse IDs when
     * warehouse-scoped RBAC applies.
     */
    @Transactional(readOnly = true)
    public Optional<Set<UUID>> scopedWarehouseIds(Authentication auth) {
        if (auth == null || isAdmin(auth)) {
            return Optional.empty();
        }
        User user = resolveUser(auth).orElse(null);
        if (user == null) {
            return strictUnassignedDeny ? Optional.of(Set.of()) : Optional.empty();
        }
        Map<UUID, AccessRole> effective = effectiveGrants(user);
        if (effective.isEmpty()) {
            return strictUnassignedDeny ? Optional.of(Set.of()) : Optional.empty();
        }
        return Optional.of(Collections.unmodifiableSet(effective.keySet()));
    }

    @Transactional(readOnly = true)
    public void assertCanCreateWarehouse(Authentication auth) {
        if (isAdmin(auth)) return;
        throw new AccessDeniedException(
                "Chỉ quản trị hệ thống (ADMIN) mới được tạo kho mới.");
    }

    @Transactional(readOnly = true)
    public void assertCanManageAnyWarehouse(Authentication auth) {
        if (isAdmin(auth)) return;
        String reason =
                "Chỉ quản trị hệ thống hoặc quản lý kho (MANAGER) mới được xem danh sách quản lý kho.";
        User user = resolveUser(auth).orElse(null);
        if (user == null) {
            recordDeniedIfAvailable(null, auth, reason);
            throw new AccessDeniedException(reason);
        }
        Map<UUID, AccessRole> effective = effectiveGrants(user);
        boolean isAnyManager =
                effective.values().stream().anyMatch(role -> role == AccessRole.MANAGER);
        if (!isAnyManager) {
            recordDeniedIfAvailable(null, auth, reason);
            throw new AccessDeniedException(reason);
        }
    }

    @Transactional(readOnly = true)
    public void assertWarehouseAccess(
            Authentication auth, UUID warehouseId, AccessRole requiredRole) {
        if (isAdmin(auth)) return;
        User user = resolveUser(auth).orElse(null);
        if (user == null) {
            if (strictUnassignedDeny) {
                throw new AccessDeniedException(
                        "Tài khoản chưa được phân quyền truy cập kho này.");
            }
            return;
        }
        Map<UUID, AccessRole> effective = effectiveGrants(user);
        if (effective.isEmpty()) {
            if (strictUnassignedDeny) {
                throw new AccessDeniedException(
                        "Tài khoản chưa được gán kho; liên hệ quản trị viên để phân quyền.");
            }
            return;
        }
        AccessRole actual = effective.get(warehouseId);
        if (actual == null || !actual.satisfies(requiredRole)) {
            throw new AccessDeniedException(
                    "Tài khoản không có quyền "
                            + requiredRole.name()
                            + " đối với kho này.");
        }
    }

    @Transactional(readOnly = true)
    public MyWarehouseAccessResponse myAccess(Authentication auth) {
        if (isAdmin(auth)) {
            List<WarehouseGrant> all =
                    warehouses.findAll(Sort.by("name", "id")).stream()
                            .map(
                                    w ->
                                            new WarehouseGrant(
                                                    w.getId(),
                                                    w.getCode(),
                                                    w.getName(),
                                                    w.getRegion(),
                                                    AccessRole.MANAGER.name()))
                            .toList();
            return new MyWarehouseAccessResponse("ADMIN", true, all);
        }
        User user = resolveUser(auth).orElse(null);
        if (user == null) {
            return networkFallbackResponse();
        }
        Map<UUID, AccessRole> effective = effectiveGrants(user);
        if (effective.isEmpty()) {
            if (strictUnassignedDeny) {
                return new MyWarehouseAccessResponse("SCOPED", false, List.of());
            }
            return networkFallbackResponse();
        }
        Map<UUID, Warehouse> byId = new HashMap<>();
        warehouses.findAllById(effective.keySet()).forEach(w -> byId.put(w.getId(), w));
        List<WarehouseGrant> grants =
                effective.entrySet().stream()
                        .filter(e -> byId.containsKey(e.getKey()))
                        .map(
                                e -> {
                                    Warehouse w = byId.get(e.getKey());
                                    return new WarehouseGrant(
                                            w.getId(),
                                            w.getCode(),
                                            w.getName(),
                                            w.getRegion(),
                                            e.getValue().name());
                                })
                        .sorted(Comparator.comparing(WarehouseGrant::warehouseName))
                        .toList();
        return new MyWarehouseAccessResponse("SCOPED", false, grants);
    }

    @Transactional(readOnly = true)
    public List<AssignmentView> listAssignments(UUID warehouseId) {
        Warehouse warehouse =
                warehouses
                        .findById(warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
        var rows = assignments.findByWarehouseIdOrderByCreatedAtAsc(warehouseId);
        Set<UUID> userIds = new LinkedHashSet<>();
        rows.forEach(r -> userIds.add(r.getUserId()));
        if (warehouse.getManager() != null) {
            userIds.add(warehouse.getManager().getId());
        }
        Map<UUID, User> userById = new HashMap<>();
        if (!userIds.isEmpty()) {
            users.findAllById(userIds).forEach(u -> userById.put(u.getId(), u));
        }
        List<AssignmentView> result = new ArrayList<>();
        Set<UUID> included = new HashSet<>();
        for (var row : rows) {
            User u = userById.get(row.getUserId());
            if (u == null) continue;
            included.add(u.getId());
            result.add(
                    new AssignmentView(
                            row.getId(),
                            row.getWarehouseId(),
                            u.getId(),
                            u.getFullName(),
                            u.getEmail(),
                            row.getAccessRole().name(),
                            row.getAssignedBy(),
                            row.getCreatedAt()));
        }
        if (warehouse.getManager() != null && !included.contains(warehouse.getManager().getId())) {
            User m = userById.getOrDefault(warehouse.getManager().getId(), warehouse.getManager());
            result.add(
                    new AssignmentView(
                            null,
                            warehouseId,
                            m.getId(),
                            m.getFullName(),
                            m.getEmail(),
                            AccessRole.MANAGER.name(),
                            "WAREHOUSE_MANAGER",
                            warehouse.getCreatedAt()));
        }
        return result;
    }

    @Transactional
    public AssignmentView upsertAssignment(
            UUID warehouseId, AssignmentRequest request, String actor) {
        return upsertAssignment(warehouseId, request, actor, null);
    }

    @Transactional
    public AssignmentView upsertAssignment(
            UUID warehouseId, AssignmentRequest request, String actor, Authentication auth) {
        Warehouse warehouse =
                warehouses
                        .findByIdForUpdate(warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
        User target =
                users.findById(request.userId())
                        .orElseThrow(() -> new ResourceNotFoundException("User not found"));
        if (!isAdmin(auth) && isTargetAdmin(target)) {
            throw new AccessDeniedException(
                    "Quản lý kho không được phép thay đổi phân quyền của tài khoản ADMIN.");
        }
        boolean eligible =
                target.isActive()
                        && target.getRoles().stream()
                                .anyMatch(
                                        r ->
                                                r.getName() == RoleName.WAREHOUSE
                                                        || r.getName() == RoleName.ADMIN);
        if (!eligible) {
            throw new IllegalArgumentException(
                    "Chỉ có thể phân quyền kho cho tài khoản đang hoạt động thuộc vai trò WAREHOUSE hoặc ADMIN");
        }
        AccessRole role = AccessRole.valueOf(request.accessRole().trim().toUpperCase(Locale.ROOT));
        Optional<WarehouseUserAssignment> existing =
                assignments.findByUserIdAndWarehouseId(target.getId(), warehouseId);
        AccessRole previousRole =
                existing.map(WarehouseUserAssignment::getAccessRole).orElse(null);

        if (!isAdmin(auth) && role != AccessRole.MANAGER) {
            Set<UUID> managerIds = currentManagerUserIds(warehouse);
            if (previousRole == AccessRole.MANAGER) {
                managerIds.add(target.getId());
            }
            if (managerIds.contains(target.getId()) && managerIds.size() <= 1) {
                throw new ConflictException(
                        "Không thể hạ quyền quản lý kho (MANAGER) cuối cùng của kho này.");
            }
        }

        var entity =
                existing.orElseGet(
                        () ->
                                WarehouseUserAssignment.builder()
                                        .userId(target.getId())
                                        .warehouseId(warehouseId)
                                        .build());
        entity.setAccessRole(role);
        entity.setAssignedBy(actor);
        var saved = assignments.saveAndFlush(entity);
        if (securityAuditService != null) {
            String prevLabel = previousRole != null ? previousRole.name() : "NONE";
            securityAuditService.recordCurrentRequest(
                    warehouseId,
                    actor,
                    "ASSIGNMENT_UPSERT",
                    "ALLOW",
                    target.getEmail() + ": " + prevLabel + " -> " + role.name());
        }
        return new AssignmentView(
                saved.getId(),
                saved.getWarehouseId(),
                target.getId(),
                target.getFullName(),
                target.getEmail(),
                saved.getAccessRole().name(),
                saved.getAssignedBy(),
                saved.getCreatedAt());
    }

    @Transactional
    public void removeAssignment(UUID warehouseId, UUID userId) {
        removeAssignment(warehouseId, userId, "system", null);
    }

    @Transactional
    public void removeAssignment(
            UUID warehouseId, UUID userId, String actor, Authentication auth) {
        Warehouse warehouse =
                warehouses
                        .findByIdForUpdate(warehouseId)
                        .orElseThrow(() -> new ResourceNotFoundException("Warehouse not found"));
        User target = users.findById(userId).orElse(null);
        if (!isAdmin(auth) && isTargetAdmin(target)) {
            throw new AccessDeniedException(
                    "Quản lý kho không được phép gỡ phân quyền của tài khoản ADMIN.");
        }
        if (warehouse.getManager() != null && warehouse.getManager().getId().equals(userId)) {
            throw new ConflictException(
                    "Không thể gỡ quyền người đang được gán làm quản lý chính của kho. Hãy đổi quản lý kho trước.");
        }
        Optional<WarehouseUserAssignment> existing =
                assignments.findByUserIdAndWarehouseId(userId, warehouseId);
        AccessRole previousRole =
                existing.map(WarehouseUserAssignment::getAccessRole).orElse(null);
        if (!isAdmin(auth)) {
            Set<UUID> managerIds = currentManagerUserIds(warehouse);
            if (previousRole == AccessRole.MANAGER) {
                managerIds.add(userId);
            }
            if (managerIds.contains(userId) && managerIds.size() <= 1) {
                throw new ConflictException(
                        "Không thể gỡ quyền quản lý kho (MANAGER) cuối cùng của kho này.");
            }
        }
        assignments.deleteByUserIdAndWarehouseId(userId, warehouseId);
        if (securityAuditService != null) {
            String targetLabel =
                    target != null && target.getEmail() != null
                            ? target.getEmail()
                            : userId.toString();
            String prevLabel = previousRole != null ? previousRole.name() : "UNKNOWN";
            securityAuditService.recordCurrentRequest(
                    warehouseId,
                    actor,
                    "ASSIGNMENT_REMOVE",
                    "ALLOW",
                    targetLabel + ": " + prevLabel + " -> NONE");
        }
    }

    private Set<UUID> currentManagerUserIds(Warehouse warehouse) {
        Set<UUID> managerIds = new HashSet<>();
        for (var row : assignments.findByWarehouseIdOrderByCreatedAtAsc(warehouse.getId())) {
            if (row.getAccessRole() == AccessRole.MANAGER) {
                managerIds.add(row.getUserId());
            }
        }
        if (warehouse.getManager() != null && warehouse.getManager().getId() != null) {
            managerIds.add(warehouse.getManager().getId());
        }
        return managerIds;
    }

    private boolean isTargetAdmin(User user) {
        return user != null
                && user.getRoles() != null
                && user.getRoles().stream().anyMatch(r -> r.getName() == RoleName.ADMIN);
    }

    private void recordDeniedIfAvailable(UUID warehouseId, Authentication auth, String reason) {
        if (securityAuditService == null) return;
        String actor = auth != null ? auth.getName() : "anonymous";
        securityAuditService.recordCurrentRequest(
                warehouseId, actor, "ACCESS_DENIED", "DENY", reason);
    }

    private MyWarehouseAccessResponse networkFallbackResponse() {
        List<WarehouseGrant> all =
                warehouses.findAll(Sort.by("name", "id")).stream()
                        .map(
                                w ->
                                        new WarehouseGrant(
                                                w.getId(),
                                                w.getCode(),
                                                w.getName(),
                                                w.getRegion(),
                                                AccessRole.MANAGER.name()))
                        .toList();
        return new MyWarehouseAccessResponse("NETWORK_FALLBACK", false, all);
    }

    private Map<UUID, AccessRole> effectiveGrants(User user) {
        Map<UUID, AccessRole> map = new HashMap<>();
        for (var a : assignments.findByUserId(user.getId())) {
            map.merge(
                    a.getWarehouseId(),
                    a.getAccessRole(),
                    (prev, next) -> next.rank() > prev.rank() ? next : prev);
        }
        for (var managed : warehouses.findByManagerId(user.getId())) {
            map.put(managed.getId(), AccessRole.MANAGER);
        }
        return map;
    }

    private Optional<User> resolveUser(Authentication auth) {
        if (auth == null || auth.getName() == null || auth.getName().isBlank()) {
            return Optional.empty();
        }
        String principal = auth.getName().trim();
        return users.findByEmailIgnoreCase(principal)
                .or(() -> users.findByUsernameIgnoreCase(principal));
    }

    private boolean hasAuthority(Authentication auth, String authority) {
        if (auth == null || !auth.isAuthenticated() || auth.getAuthorities() == null) return false;
        return auth.getAuthorities().stream()
                .anyMatch(a -> authority.equalsIgnoreCase(a.getAuthority()));
    }
}
