package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.distributor.*;
import com.example.myfullstackapp.entity.DistributorQrCode;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.ShipmentItem;
import com.example.myfullstackapp.exception.ConflictException;
import com.example.myfullstackapp.exception.ResourceNotFoundException;
import com.example.myfullstackapp.repository.DistributorQrCodeRepository;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.ShipmentItemRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class DistributorQrService {
    private final DistributorQrCodeRepository qrCodeRepository;
    private final HarvestLotRepository harvestLotRepository;
    private final DistributorShipmentService distributorShipmentService;

    @Autowired(required = false)
    private ShipmentItemRepository shipmentItemRepository;

    @Transactional
    public QrCodeResponse generate(GenerateQrCodeRequest request, String actorEmail, boolean isAdmin) {
        String batchCode = request.batchCode().trim().toUpperCase(Locale.ROOT);
        HarvestLot lot = harvestLotRepository.findByCodeIgnoreCase(batchCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy lô hàng để tạo mã QR"));
        String shipmentCode = optionalText(request.shipmentCode());
        Long shipmentItemId = request.shipmentItemId();
        String productId = optionalText(request.productId());
        if (shipmentItemId != null && shipmentItemRepository != null) {
            ShipmentItem item = shipmentItemRepository.findById(shipmentItemId)
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy ShipmentItem #" + shipmentItemId));
            String itemShipmentCode = item.getShipment() == null ? null : item.getShipment().getShipmentCode();
            if (shipmentCode != null && itemShipmentCode != null && !shipmentCode.equalsIgnoreCase(itemShipmentCode)) {
                throw new IllegalArgumentException("ShipmentItem không thuộc chuyến vận chuyển đã chọn");
            }
            if (shipmentCode == null) shipmentCode = itemShipmentCode;
            if (item.getLotCode() != null && !batchCode.equalsIgnoreCase(item.getLotCode())) {
                throw new IllegalArgumentException("Mã lô QR phải trùng với mã lô của ShipmentItem");
            }
            if (productId == null) productId = item.getProductId();
        }
        if (shipmentCode != null) {
            ShipmentResponse shipment = distributorShipmentService.get(shipmentCode, actorEmail, isAdmin);
            if (shipmentItemId == null && optionalText(shipment.lotCode()) != null && !batchCode.equalsIgnoreCase(shipment.lotCode())) {
                throw new IllegalArgumentException("Mã lô QR phải trùng với mã lô của chuyến vận chuyển");
            }
            shipmentCode = shipmentCode.toUpperCase(Locale.ROOT);
        }
        DistributorQrCode qrCode = DistributorQrCode.builder()
                .code(nextCode(batchCode))
                .batchCode(batchCode)
                .shipmentCode(shipmentCode)
                .shipmentItemId(shipmentItemId)
                .productId(productId)
                .expiresAt(request.expiresAt())
                .active(true)
                .generatedBy(actorEmail)
                .build();
        DistributorQrCode saved = qrCodeRepository.save(qrCode);
        if (shipmentItemId != null && shipmentItemRepository != null) {
            shipmentItemRepository.findById(shipmentItemId).ifPresent(item -> {
                if (item.getQrCode() == null || item.getQrCode().isBlank()) {
                    item.setQrCode(saved.getCode());
                    shipmentItemRepository.save(item);
                }
            });
        }
        return toResponse(saved, lot);
    }

    @Transactional
    public QrCodeResponse lookup(String code, String actorEmail, boolean isAdmin) {
        DistributorQrCode qrCode = find(code);
        verifyAccessByShipment(qrCode, actorEmail, isAdmin);
        qrCode.setScanCount(qrCode.getScanCount() == null ? 1L : qrCode.getScanCount() + 1L);
        return toResponse(qrCode, loadLot(qrCode.getBatchCode()));
    }

    @Transactional
    public ShipmentResponse receive(ReceiveGoodsRequest request, String actorEmail, boolean isAdmin) {
        String shipmentCode = optionalText(request.shipmentCode());
        String qrValue = optionalText(request.qrCode());
        if (qrValue != null) {
            DistributorQrCode qrCode = find(qrValue);
            verifyAccessByShipment(qrCode, actorEmail, isAdmin);
            String qrShipmentCode = optionalText(qrCode.getShipmentCode());
            if (shipmentCode != null && qrShipmentCode != null && !shipmentCode.equalsIgnoreCase(qrShipmentCode)) {
                throw new IllegalArgumentException("Mã QR không thuộc chuyến vận chuyển được chọn");
            }
            if (shipmentCode == null) shipmentCode = qrShipmentCode;
            qrCode.setScanCount(qrCode.getScanCount() == null ? 1L : qrCode.getScanCount() + 1L);
        }
        if (shipmentCode == null) {
            throw new IllegalArgumentException("QR chưa được gắn với chuyến vận chuyển hoặc thiếu shipmentCode");
        }
        return distributorShipmentService.receive(shipmentCode, new ReceiveShipmentRequest(
                request.receiverName(), request.receiverPhone(), request.note(), qrValue, request.receivedAt(), request.proofPhotoUrl()
        ), actorEmail, isAdmin);
    }

    /**
     * 6-step QR validation bound to a specific ShipmentItem:
     * 1) QR exists, 2) belongs to ShipmentItem/Shipment, 3) lot/product matches,
     * 4) actor has Shipment permission, 5) QR is active/unexpired, 6) not misused by another item.
     */
    @Transactional
    public void validateAndConsumeForShipmentItem(String code, ShipmentItem item, String actorEmail, boolean isAdmin) {
        String cleanCode = optionalText(code);
        if (cleanCode == null) {
            throw new IllegalArgumentException("Thiếu mã QR cho dòng hàng #" + item.getId());
        }
        DistributorQrCode qrCode = qrCodeRepository.findByCode(cleanCode)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy mã QR: " + cleanCode));
        verifyAccessByShipment(qrCode, actorEmail, isAdmin);
        if (!qrCode.isActive()) {
            throw new ConflictException("Mã QR " + cleanCode + " đã bị vô hiệu hóa.");
        }
        if (qrCode.getExpiresAt() != null && !qrCode.getExpiresAt().isAfter(Instant.now())) {
            throw new ConflictException("Mã QR " + cleanCode + " đã hết hạn.");
        }
        String shipmentCode = item.getShipment() == null ? null : item.getShipment().getShipmentCode();
        if (optionalText(qrCode.getShipmentCode()) != null && shipmentCode != null
                && !shipmentCode.equalsIgnoreCase(qrCode.getShipmentCode().trim())) {
            throw new ConflictException("Mã QR " + cleanCode + " không thuộc chuyến " + shipmentCode + ".");
        }
        if (qrCode.getShipmentItemId() != null && !qrCode.getShipmentItemId().equals(item.getId())) {
            throw new ConflictException("Mã QR " + cleanCode + " thuộc dòng hàng khác.");
        }
        if (optionalText(item.getLotCode()) != null && !item.getLotCode().trim().equalsIgnoreCase(qrCode.getBatchCode())) {
            throw new ConflictException("Mã lô trên QR (" + qrCode.getBatchCode() + ") không khớp lô của ShipmentItem (" + item.getLotCode() + ").");
        }
        if (optionalText(qrCode.getProductId()) != null && optionalText(item.getProductId()) != null
                && !stripSku(qrCode.getProductId()).equalsIgnoreCase(stripSku(item.getProductId()))) {
            throw new ConflictException("Sản phẩm trên QR không khớp ShipmentItem.");
        }
        boolean allowSharedShipmentQr = qrCode.getShipmentItemId() == null
                && optionalText(qrCode.getShipmentCode()) != null
                && shipmentCode != null
                && shipmentCode.equalsIgnoreCase(qrCode.getShipmentCode().trim());
        if (!allowSharedShipmentQr
                && qrCode.getUsedAt() != null
                && qrCode.getUsedByShipmentItemId() != null
                && !qrCode.getUsedByShipmentItemId().equals(item.getId())) {
            throw new ConflictException("Mã QR " + cleanCode + " đã được sử dụng cho dòng hàng khác.");
        }
        qrCode.setScanCount(qrCode.getScanCount() == null ? 1L : qrCode.getScanCount() + 1L);
        qrCode.setUsedAt(Instant.now());
        qrCode.setUsedByShipmentItemId(item.getId());
        qrCodeRepository.save(qrCode);
    }

    private void verifyAccessByShipment(DistributorQrCode qrCode, String actorEmail, boolean isAdmin) {
        if (isAdmin) return;
        String shipmentCode = optionalText(qrCode.getShipmentCode());
        if (shipmentCode == null && qrCode.getShipmentItemId() != null && shipmentItemRepository != null) {
            shipmentCode = shipmentItemRepository.findById(qrCode.getShipmentItemId())
                    .map(ShipmentItem::getShipment)
                    .map(com.example.myfullstackapp.entity.Shipment::getShipmentCode)
                    .orElse(null);
        }
        if (shipmentCode != null) {
            distributorShipmentService.get(shipmentCode, actorEmail, false);
            return;
        }
        if (!actorEmail.equalsIgnoreCase(qrCode.getGeneratedBy())) {
            throw new AccessDeniedException("Bạn không có quyền sử dụng mã QR này");
        }
    }

    private DistributorQrCode find(String code) {
        return qrCodeRepository.findByCode(code)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy mã QR"));
    }

    private String nextCode(String batchCode) {
        return "AGRITRACE-" + batchCode.trim().toUpperCase(Locale.ROOT) + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
    }

    private HarvestLot loadLot(String batchCode) {
        return harvestLotRepository.findByCodeIgnoreCase(batchCode).orElse(null);
    }

    private QrCodeResponse toResponse(DistributorQrCode qrCode, HarvestLot lot) {
        return new QrCodeResponse(
                qrCode.getCode(), qrCode.getBatchCode(), qrCode.getShipmentCode(), qrCode.getProductId(),
                qrCode.getGeneratedBy(), qrCode.getScanCount(), qrCode.getCreatedAt(),
                lot == null ? null : lot.getFarmName(),
                lot == null ? null : lot.getHarvestDate(),
                lot == null ? null : lot.getCert(),
                qrCode.getShipmentItemId(),
                qrCode.isActive(),
                qrCode.getUsedAt()
        );
    }

    private String stripSku(String productId) {
        String clean = productId.trim();
        return clean.regionMatches(true, 0, "SKU:", 0, 4) ? clean.substring(4) : clean;
    }

    private String optionalText(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
