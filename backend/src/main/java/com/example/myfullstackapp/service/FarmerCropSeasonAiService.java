package com.example.myfullstackapp.service;

import com.example.myfullstackapp.dto.farmer.ApplyCropSeasonPlanRequest;
import com.example.myfullstackapp.dto.farmer.CropSeasonPlanResponse;
import com.example.myfullstackapp.dto.farmer.CropSeasonPlanResponse.PlannedCropItem;
import com.example.myfullstackapp.dto.farmer.CropSeasonPlanResponse.RotationSuggestion;
import com.example.myfullstackapp.entity.Campaign;
import com.example.myfullstackapp.entity.CropSeason;
import com.example.myfullstackapp.entity.Farm;
import com.example.myfullstackapp.entity.HarvestLot;
import com.example.myfullstackapp.entity.Order;
import com.example.myfullstackapp.entity.OrderItem;
import com.example.myfullstackapp.entity.Product;
import com.example.myfullstackapp.repository.CampaignRepository;
import com.example.myfullstackapp.repository.CropSeasonRepository;
import com.example.myfullstackapp.repository.FarmRepository;
import com.example.myfullstackapp.repository.HarvestLotRepository;
import com.example.myfullstackapp.repository.OrderRepository;
import com.example.myfullstackapp.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * AI Crop Season Planner: reads real farm profiles, products, harvest lots,
 * 7-30 day sales velocity, and existing crop seasons from PostgreSQL to calculate
 * an optimized 12-month planting & rotation schedule within each farm's hectare budget.
 */
@Service
@RequiredArgsConstructor
public class FarmerCropSeasonAiService {

    private static final Pattern LEADING_NUMBER = Pattern.compile("(\\d+(?:[.,]\\d+)?)");
    private static final Set<String> EXCLUDED_ORDER_STATUSES = Set.of("CANCELLED", "REFUNDED");

    private final FarmRepository farmRepository;
    private final ProductRepository productRepository;
    private final HarvestLotRepository harvestLotRepository;
    private final OrderRepository orderRepository;
    private final CampaignRepository campaignRepository;
    private final CropSeasonRepository cropSeasonRepository;
    private final FarmerOwnershipResolver ownershipResolver;

    @Transactional(readOnly = true)
    public CropSeasonPlanResponse generatePlan(String requestedOwnerId, String farmCode) {
        String effectiveOwner = ownershipResolver.resolveEffectiveOwnerId(requestedOwnerId, farmCode);
        List<Farm> ownerFarms = farmRepository.findAllByOrderByIdAsc().stream()
                .filter(f -> f.getOwnerId() != null && f.getOwnerId().equalsIgnoreCase(effectiveOwner))
                .toList();

        Farm targetFarm = selectTargetFarm(ownerFarms, farmCode);
        String resolvedFarmCode = targetFarm != null ? targetFarm.getCode() : (farmCode != null && !farmCode.isBlank() ? farmCode.trim().toUpperCase(Locale.ROOT) : "NT-DL-01");
        String farmName = targetFarm != null ? targetFarm.getName() : "Nông trại " + resolvedFarmCode;
        double totalAreaHa = targetFarm != null && targetFarm.getAreaHectares() != null && targetFarm.getAreaHectares() > 0
                ? round2(targetFarm.getAreaHectares())
                : 2.5;

        ClimateProfile climate = detectClimateZone(targetFarm);

        List<Product> farmProducts = productRepository.findByOwnerIdIgnoreCaseAndActiveTrue(effectiveOwner).stream()
                .filter(p -> belongsToFarm(p.getFarmCode(), p.getFarm(), p.getOrigin(), resolvedFarmCode, targetFarm))
                .toList();
        List<HarvestLot> farmLots = harvestLotRepository.findByOwnerIdIgnoreCaseOrderByCreatedAtDesc(effectiveOwner).stream()
                .filter(l -> belongsToFarm(l.getFarmCode(), l.getFarmName(), null, resolvedFarmCode, targetFarm))
                .toList();
        List<CropSeason> existingSeasons = cropSeasonRepository.findByOwnerIdIgnoreCaseOrderByIdAsc(effectiveOwner).stream()
                .filter(s -> s.getFarmCode() == null || s.getFarmCode().isBlank() || s.getFarmCode().equalsIgnoreCase(resolvedFarmCode))
                .toList();

        LocalDate today = LocalDate.now();
        List<Order> validOrders = orderRepository.findAllWithItemsOrderByCreatedAtDesc().stream()
                .filter(o -> !EXCLUDED_ORDER_STATUSES.contains(normalizeUpper(o.getStatus())))
                .toList();
        List<Campaign> activeCampaigns = campaignRepository.findAll().stream()
                .filter(c -> Boolean.TRUE.equals(c.getActive()))
                .toList();

        // Gather distinct crop candidates from products, lots, and existing seasons
        List<CropCandidate> candidates = collectCropCandidates(farmProducts, farmLots, existingSeasons, resolvedFarmCode);

        // Compute sales & harvest stats per crop
        LocalDateTime thirtyDaysAgo = today.minusDays(30).atStartOfDay();
        Map<String, CropSeason> existingByNormName = new LinkedHashMap<>();
        for (CropSeason s : existingSeasons) {
            if (s.getProductName() != null) {
                existingByNormName.putIfAbsent(normalizeKey(s.getProductName()), s);
            }
        }

        List<String> replanReasons = new ArrayList<>();
        if (existingSeasons.isEmpty() && !candidates.isEmpty()) {
            replanReasons.add("Nông trại chưa có lịch mùa vụ nào được AI lập cho " + candidates.size() + " nông sản hiện có");
        }

        List<DraftPlan> drafts = new ArrayList<>();
        double totalWeight = 0.0;
        for (CropCandidate cand : candidates) {
            CropProfile profile = classifyCrop(cand.productName(), cand.categoryCode(), climate);

            double sales30dKg = 0.0;
            for (Order order : validOrders) {
                if (order.getItems() == null) continue;
                boolean recent = order.getCreatedAt() == null || !order.getCreatedAt().isBefore(thirtyDaysAgo);
                for (OrderItem item : order.getItems()) {
                    if (item.getName() != null && matchesCropName(item.getName(), cand.productName())) {
                        double qty = parseLeadingNumber(item.getQty(), 1.0);
                        sales30dKg += recent ? qty : qty * 0.35;
                    }
                }
            }

            double harvestHistKg = 0.0;
            for (HarvestLot lot : farmLots) {
                if (lot.getProduct() != null && matchesCropName(lot.getProduct(), cand.productName())) {
                    harvestHistKg += parseLeadingNumber(lot.getQty(), 0.0);
                }
            }

            double campaignBoost = 1.0;
            for (Campaign camp : activeCampaigns) {
                String hay = normalizeKey((camp.getTitle() != null ? camp.getTitle() : "") + " " + (camp.getDescription() != null ? camp.getDescription() : ""));
                if (hay.contains(normalizeKey(cand.productName())) || hay.contains("mua vu") || hay.contains("vietgap")) {
                    campaignBoost = 1.15;
                    break;
                }
            }

            boolean newlyDetected = !existingByNormName.containsKey(normalizeKey(cand.productName()));
            if (newlyDetected && !existingSeasons.isEmpty()) {
                replanReasons.add("Phát hiện nông sản mới \"" + cand.productName() + "\" chưa có trong lịch mùa vụ");
            }

            // Priority weight: baseline 1.0 + demand momentum + historical harvest traction
            double demandScore = 1.0 + Math.min(1.2, sales30dKg / 80.0) + Math.min(0.6, harvestHistKg / 600.0);
            demandScore = round2(demandScore * campaignBoost);
            totalWeight += demandScore;

            double demandMultiplier = round2(profile.basePeakMultiplier() * Math.min(1.20, 0.96 + (sales30dKg / 250.0)) * (campaignBoost > 1.0 ? 1.05 : 1.0));

            drafts.add(new DraftPlan(
                    cand.productName(),
                    cand.categoryCode(),
                    profile,
                    demandScore,
                    demandMultiplier,
                    round1(sales30dKg),
                    round1(harvestHistKg),
                    newlyDetected,
                    profile.startMonth(),
                    profile.endMonth()
            ));
        }

        // Check farm updatedAt vs latest CropSeason updatedAt or area mismatch
        if (targetFarm != null && targetFarm.getUpdatedAt() != null && !existingSeasons.isEmpty()) {
            LocalDateTime latestSeasonUpdate = existingSeasons.stream()
                    .map(CropSeason::getUpdatedAt)
                    .filter(Objects::nonNull)
                    .max(LocalDateTime::compareTo)
                    .orElse(null);
            if (latestSeasonUpdate != null && targetFarm.getUpdatedAt().isAfter(latestSeasonUpdate.plusSeconds(5))) {
                replanReasons.add("Hồ sơ nông trại (diện tích " + totalAreaHa + " ha / địa bàn) vừa thay đổi sau lần lập lịch gần nhất");
            }
            double existingAllocatedSum = existingSeasons.stream()
                    .map(CropSeason::getAllocatedHectares)
                    .filter(Objects::nonNull)
                    .mapToDouble(Double::doubleValue)
                    .sum();
            if (existingAllocatedSum > 0 && Math.abs(existingAllocatedSum - totalAreaHa) > 0.25) {
                replanReasons.add(String.format(Locale.US, "Tổng diện tích phân bổ cũ (%.2f ha) chưa khớp quỹ đất mới (%.2f ha)", existingAllocatedSum, totalAreaHa));
            }
        }

        // Step 3: Allocate hectares within farm totalAreaHa
        List<Double> allocatedList = allocateHectares(drafts, totalAreaHa, totalWeight);

        // Step 4: Optimize 12-month schedule (stagger short-cycle overlaps) & gather warnings/rotations
        optimizeShortCycleStagger(drafts);

        List<PlannedCropItem> items = new ArrayList<>();
        double perennialHa = 0.0;
        double shortCycleHa = 0.0;
        int[] peakLoadPerMonth = new int[13]; // 1..12

        for (int i = 0; i < drafts.size(); i++) {
            DraftPlan d = drafts.get(i);
            double ha = allocatedList.get(i);
            if ("PERENNIAL".equals(d.profile().cropGroup())) {
                perennialHa += ha;
            } else {
                shortCycleHa += ha;
            }

            List<String> phases = buildMonthlyPhases(d.startMonth(), d.endMonth());
            for (int m = 1; m <= 12; m++) {
                String p = phases.get(m - 1);
                if ("PEAK".equals(p) || "LATE".equals(p)) {
                    peakLoadPerMonth[m]++;
                }
            }

            int duration = ((d.endMonth() - d.startMonth() + 12) % 12) + 1;
            boolean crossYear = d.startMonth() > d.endMonth();
            // Multi-crop diversified garden yield: anchor near real farm lot scale (~150-550 kg/đợt)
            // instead of high-density monoculture tonnage.
            double baseFromArea = ha * d.profile().yieldKgPerHa();
            double yieldKg = d.harvestHistKg() > 0
                    ? Math.round((baseFromArea * 0.45) + (Math.min(d.harvestHistKg(), 600.0) * 0.55))
                    : Math.round(baseFromArea);
            yieldKg = Math.max(80.0, yieldKg);

            String reason = buildCropReason(d, ha, climate);

            items.add(new PlannedCropItem(
                    d.productName(),
                    d.categoryCode(),
                    d.profile().cropGroup(),
                    "PERENNIAL".equals(d.profile().cropGroup()) ? "Cây ăn quả lâu năm" : "Ngắn ngày / Luân canh",
                    ha,
                    d.startMonth(),
                    d.endMonth(),
                    duration,
                    crossYear,
                    yieldKg,
                    d.demandMultiplier(),
                    d.sales30dKg(),
                    d.harvestHistKg(),
                    reason,
                    d.newlyDetected(),
                    phases
            ));
        }

        List<String> overlapWarnings = buildOverlapWarnings(items, peakLoadPerMonth);
        List<RotationSuggestion> rotationSuggestions = buildRotationSuggestions(items, shortCycleHa, climate);

        double totalAllocated = round2(items.stream().mapToDouble(PlannedCropItem::allocatedHectares).sum());
        perennialHa = round2(perennialHa);
        shortCycleHa = round2(shortCycleHa);

        String executiveSummary = String.format(
                "%s (%.2f ha · %s) — AI phân bổ %.2f / %.2f ha cho %d nông sản (%.2f ha cây lâu năm, %.2f ha luân canh ngắn ngày).",
                farmName, totalAreaHa, climate.label(), totalAllocated, totalAreaHa, items.size(), perennialHa, shortCycleHa
        );

        return new CropSeasonPlanResponse(
                effectiveOwner,
                resolvedFarmCode,
                farmName,
                totalAreaHa,
                totalAllocated,
                perennialHa,
                shortCycleHa,
                climate.label(),
                climate.summary(),
                existingSeasons.size(),
                validOrders.size(),
                !replanReasons.isEmpty(),
                replanReasons,
                executiveSummary,
                LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")),
                items,
                overlapWarnings,
                rotationSuggestions
        );
    }

    @Transactional
    public List<CropSeason> applyPlan(ApplyCropSeasonPlanRequest req) {
        if (req == null || req.items() == null || req.items().isEmpty()) {
            throw new IllegalArgumentException("Danh sách lịch mùa vụ áp dụng không được để trống.");
        }
        String farmCode = req.farmCode() != null && !req.farmCode().isBlank()
                ? req.farmCode().trim().toUpperCase(Locale.ROOT)
                : "NT-DL-01";
        String effectiveOwner = ownershipResolver.resolveEffectiveOwnerId(req.ownerId(), farmCode);
        if (!ownershipResolver.canModifyOwnedResource(effectiveOwner)) {
            throw new IllegalArgumentException("Bạn không có quyền cập nhật lịch mùa vụ của nông trại khác.");
        }

        List<CropSeason> existingForFarm = cropSeasonRepository.findByOwnerIdIgnoreCaseOrderByIdAsc(effectiveOwner).stream()
                .filter(s -> s.getFarmCode() != null && s.getFarmCode().equalsIgnoreCase(farmCode))
                .toList();
        if (!existingForFarm.isEmpty()) {
            cropSeasonRepository.deleteAll(existingForFarm);
            cropSeasonRepository.flush();
        }

        List<CropSeason> toSave = new ArrayList<>();
        for (ApplyCropSeasonPlanRequest.PlannedSeasonInput item : req.items()) {
            if (item.productName() == null || item.productName().isBlank()) continue;
            int sMonth = clampMonth(item.startMonth(), 1);
            int eMonth = clampMonth(item.endMonth(), 12);
            double ha = item.allocatedHectares() != null && item.allocatedHectares() > 0
                    ? round2(item.allocatedHectares())
                    : 0.5;
            double estYield = item.estimatedYieldKg() != null && item.estimatedYieldKg() > 0
                    ? Math.round(item.estimatedYieldKg())
                    : Math.round(ha * 12000.0);
            double peak = item.peakMultiplier() != null && item.peakMultiplier() >= 1.0
                    ? round2(item.peakMultiplier())
                    : 1.30;

            toSave.add(CropSeason.builder()
                    .ownerId(effectiveOwner)
                    .farmCode(farmCode)
                    .productName(item.productName().trim())
                    .categoryCode(item.categoryCode() != null && !item.categoryCode().isBlank() ? item.categoryCode().trim() : "trai_cay")
                    .startMonth(sMonth)
                    .endMonth(eMonth)
                    .allocatedHectares(ha)
                    .estimatedYieldKg(estYield)
                    .peakMultiplier(peak)
                    .notes(item.notes() != null && !item.notes().isBlank()
                            ? item.notes().trim()
                            : String.format(Locale.US, "AI phân bổ %.2f ha • Sản lượng dự kiến ~%,.0f kg", ha, estYield))
                    .active(true)
                    .build());
        }

        return cropSeasonRepository.saveAll(toSave);
    }

    private Farm selectTargetFarm(List<Farm> ownerFarms, String farmCode) {
        if (ownerFarms.isEmpty()) return null;
        if (farmCode != null && !farmCode.isBlank() && !"ALL".equalsIgnoreCase(farmCode.trim())) {
            for (Farm f : ownerFarms) {
                if (f.getCode() != null && f.getCode().equalsIgnoreCase(farmCode.trim())) {
                    return f;
                }
            }
        }
        return ownerFarms.get(0);
    }

    private ClimateProfile detectClimateZone(Farm farm) {
        String loc = normalizeKey((farm != null ? farm.getProvince() + " " + farm.getAddress() : ""));
        if (loc.contains("lam dong") || loc.contains("da lat") || loc.contains("duc trong") || loc.contains("bao loc")) {
            return new ClimateProfile("HIGHLAND_DALAT", "Cao nguyên ôn đới (Đà Lạt / Lâm Đồng)",
                    "Khí hậu mát quanh năm (15–24°C), mùa khô nắng đẹp T11–T4 lý tưởng cho Dâu tây, rau thủy canh và hoa màu.");
        }
        if (loc.contains("son la") || loc.contains("moc chau") || loc.contains("tay bac")) {
            return new ClimateProfile("NORTH_HIGHLAND", "Cao nguyên Tây Bắc (Mộc Châu / Sơn La)",
                    "Mùa đông lạnh T11–T3 phù hợp Dâu tây, rau ôn đới; đầu hè T5–T7 vào chính vụ Mận hậu & cây ăn quả.");
        }
        if (loc.contains("dong thap") || loc.contains("cao lanh") || loc.contains("can tho") || loc.contains("tien giang")
                || loc.contains("ben tre") || loc.contains("vinh long") || loc.contains("long an")) {
            return new ClimateProfile("MEKONG_DELTA", "Đồng bằng sông Cửu Long",
                    "Khí hậu nhiệt đới 2 mùa mưa nắng rõ rệt; T1–T5 nắng ổn định giúp Xoài, trái cây đạt độ ngọt cao.");
        }
        if (loc.contains("da nang") || loc.contains("quang nam") || loc.contains("hue") || loc.contains("nha trang")) {
            return new ClimateProfile("CENTRAL_COAST", "Duyên hải Nam Trung Bộ",
                    "Mùa khô T2–T8 nhiều nắng; cần tránh gieo vụ rau ăn lá chính vào cao điểm mưa bão T10–T11.");
        }
        if (loc.contains("ho chi minh") || loc.contains("dong nai") || loc.contains("binh duong") || loc.contains("tay ninh")) {
            return new ClimateProfile("SOUTHEAST", "Đông Nam Bộ",
                    "Nhiệt độ ổn định, thuận lợi trồng luân canh rau quả quanh năm và cây ăn quả múi vụ Hè.");
        }
        return new ClimateProfile("NORTH_DELTA", "Đồng bằng & Trung du Bắc Bộ",
                "4 mùa rõ rệt; vụ Đông-Xuân T10–T3 mát rất hợp rau cải/cà chua/dâu tây, vụ Hè ưu tiên cây chịu nhiệt.");
    }

    private List<CropCandidate> collectCropCandidates(
            List<Product> products,
            List<HarvestLot> lots,
            List<CropSeason> existingSeasons,
            String farmCode
    ) {
        Map<String, CropCandidate> byNorm = new LinkedHashMap<>();
        for (Product p : products) {
            if (p.getName() == null || p.getName().isBlank()) continue;
            String key = normalizeKey(p.getName());
            byNorm.putIfAbsent(key, new CropCandidate(
                    p.getName().trim(),
                    p.getCategoryCode() != null && !p.getCategoryCode().isBlank() ? p.getCategoryCode() : inferCategoryFromName(p.getName())
            ));
        }
        for (HarvestLot lot : lots) {
            if (lot.getProduct() == null || lot.getProduct().isBlank()) continue;
            String key = normalizeKey(lot.getProduct());
            boolean alreadyCovered = byNorm.keySet().stream()
                    .anyMatch(existingKey -> existingKey.equals(key) || existingKey.contains(key) || key.contains(existingKey));
            if (!alreadyCovered) {
                byNorm.put(key, new CropCandidate(lot.getProduct().trim(), inferCategoryFromName(lot.getProduct())));
            }
        }
        for (CropSeason s : existingSeasons) {
            if (s.getProductName() == null || s.getProductName().isBlank()) continue;
            String key = normalizeKey(s.getProductName());
            boolean alreadyCovered = byNorm.keySet().stream()
                    .anyMatch(existingKey -> existingKey.equals(key) || existingKey.contains(key) || key.contains(existingKey));
            if (!alreadyCovered) {
                byNorm.put(key, new CropCandidate(s.getProductName().trim(),
                        s.getCategoryCode() != null ? s.getCategoryCode() : inferCategoryFromName(s.getProductName())));
            }
        }
        if (byNorm.isEmpty()) {
            byNorm.put("bo sap", new CropCandidate("Bơ Sáp 034 Đặc Sản Cao Nguyên", "trai_cay"));
            byNorm.put("dau tay", new CropCandidate("Dâu Tây Giống Nhật Đà Lạt", "trai_cay"));
            byNorm.put("xa lach", new CropCandidate("Xà Lách Lô Lô Xanh Thủy Canh", "rau_la"));
        }
        return new ArrayList<>(byNorm.values());
    }

    private CropProfile classifyCrop(String productName, String categoryCode, ClimateProfile climate) {
        String key = normalizeKey(productName);
        boolean isHighland = "HIGHLAND_DALAT".equals(climate.code()) || "NORTH_HIGHLAND".equals(climate.code());
        boolean isMekong = "MEKONG_DELTA".equals(climate.code()) || "SOUTHEAST".equals(climate.code());

        if (key.contains("bo ") || key.contains("bo sap")) {
            return new CropProfile("PERENNIAL", 5, 8, 720.0, 1.35,
                    "Cây ăn quả lâu năm trồng xen canh; cao điểm thu hoạch T5–T8, các tháng còn lại dưỡng cây và làm bông.");
        }
        if (key.contains("sau rieng")) {
            int s = isMekong ? 4 : 5;
            int e = isMekong ? 7 : 8;
            return new CropProfile("PERENNIAL", s, e, 780.0, 1.38,
                    "Cây lâu năm trồng phân khu theo vùng khí hậu " + climate.label() + ".");
        }
        if (key.contains("xoai")) {
            int s = isMekong ? 2 : 4;
            int e = isMekong ? 5 : 7;
            return new CropProfile("PERENNIAL", s, e, 700.0, 1.35,
                    "Giống xoài lâu năm thu rộ T" + s + "–T" + e + " tận dụng mùa nắng để tích đường cao.");
        }
        if (key.contains("man ") || key.contains("man hau")) {
            return new CropProfile("PERENNIAL", 5, 7, 680.0, 1.32,
                    "Đặc sản cây ăn quả ôn đới chín rộ đầu hè T5–T7.");
        }
        if (key.contains("cam ") || key.contains("buoi") || key.contains("quyt")) {
            return new CropProfile("PERENNIAL", 10, 1, 750.0, 1.34,
                    "Cây có múi lâu năm thu hoạch cao điểm cuối năm T10–T1 phục vụ Tết.");
        }
        if (key.contains("dau tay") || key.contains("dau ")) {
            int s = isHighland ? 11 : 12;
            int e = isHighland ? 3 : 2;
            String climateNote = isHighland
                    ? "Khí hậu " + climate.label() + " khô ráo mát T" + s + "–T" + e + " giúp trái ngọt cao, ít thối trái và khớp dịp Tết/Valentine."
                    : "Vùng khí hậu ấm hơn nên rút ngắn vụ mát T" + s + "–T" + e + " và lưu ý che lưới giảm nhiệt.";
            return new CropProfile("SHORT_CYCLE", s, e, 650.0, 1.38, climateNote);
        }
        if (key.contains("ca rot")) {
            return new CropProfile("SHORT_CYCLE", 10, 1, 750.0, 1.25,
                    "Cây củ ngắn ngày chu kỳ 3–4 tháng; gieo vụ Thu-Đông cho củ chắc ngọt và dễ luân canh rau ăn lá sau thu hoạch.");
        }
        if (key.contains("ca chua")) {
            return new CropProfile("SHORT_CYCLE", 12, 4, 820.0, 1.30,
                    "Cà chua ngắn ngày thích hợp mùa khô mát T12–T4, giảm bệnh sương mai trên luống xen canh.");
        }
        if (key.contains("kale") || key.contains("cai xoan") || key.contains("cai ")) {
            return new CropProfile("SHORT_CYCLE", 9, 11, 620.0, 1.24,
                    "Rau cải chu kỳ ngắn 2.5–3 tháng, phù hợp gối vụ T9–T11 làm đệm nguồn cung trước Tết.");
        }
        if (key.contains("xa lach") || "rau_la".equalsIgnoreCase(categoryCode)) {
            return new CropProfile("SHORT_CYCLE", 2, 5, 800.0, 1.25,
                    "Rau ăn lá / thủy canh chu kỳ ngắn 45–60 ngày, xếp lệch pha thu hoạch T2–T5 để tránh dồn nhân công.");
        }
        if ("trai_cay".equalsIgnoreCase(categoryCode)) {
            return new CropProfile("PERENNIAL", 4, 7, 700.0, 1.30,
                    "Nhóm cây ăn quả theo chu kỳ mùa Hè tại " + climate.label() + ".");
        }
        return new CropProfile("SHORT_CYCLE", 3, 6, 700.0, 1.22,
                "Cây ngắn ngày phân bổ luân canh tối ưu trên quỹ đất hỗn hợp của nông trại.");
    }

    private List<Double> allocateHectares(List<DraftPlan> drafts, double totalAreaHa, double totalWeight) {
        List<Double> result = new ArrayList<>(drafts.size());
        if (drafts.isEmpty()) return result;

        double safeTotalWeight = totalWeight > 0 ? totalWeight : drafts.size();
        double minSlice = totalAreaHa >= drafts.size() * 0.3 ? 0.25 : round2(totalAreaHa / drafts.size() * 0.5);
        double remainingHa = totalAreaHa;

        for (int i = 0; i < drafts.size(); i++) {
            if (i == drafts.size() - 1) {
                result.add(round2(Math.max(0.1, remainingHa)));
            } else {
                double raw = totalAreaHa * (drafts.get(i).demandScore() / safeTotalWeight);
                double maxAllowedForCurrent = Math.max(0.1, remainingHa - (drafts.size() - 1 - i) * Math.min(0.15, minSlice));
                double bounded = round2(Math.min(maxAllowedForCurrent, Math.max(minSlice, raw)));
                result.add(bounded);
                remainingHa = round2(remainingHa - bounded);
            }
        }
        return result;
    }

    private void optimizeShortCycleStagger(List<DraftPlan> drafts) {
        Map<Integer, Integer> peakCounter = new HashMap<>();
        for (DraftPlan d : drafts) {
            if ("PERENNIAL".equals(d.profile().cropGroup())) {
                for (int m = 1; m <= 12; m++) {
                    if (isMonthInWindow(d.startMonth(), d.endMonth(), m)) {
                        peakCounter.merge(m, 1, Integer::sum);
                    }
                }
            }
        }

        for (DraftPlan d : drafts) {
            if ("SHORT_CYCLE".equals(d.profile().cropGroup())) {
                int overlapHits = 0;
                for (int m = 1; m <= 12; m++) {
                    if (isMonthInWindow(d.startMonth(), d.endMonth(), m) && peakCounter.getOrDefault(m, 0) >= 2) {
                        overlapHits++;
                    }
                }
                if (overlapHits >= 2) {
                    int duration = ((d.endMonth() - d.startMonth() + 12) % 12) + 1;
                    int shiftedStart = wrapMonth(d.startMonth() + 2);
                    int shiftedEnd = wrapMonth(shiftedStart + duration - 1);
                    d.setStartMonth(shiftedStart);
                    d.setEndMonth(shiftedEnd);
                }
                for (int m = 1; m <= 12; m++) {
                    if (isMonthInWindow(d.startMonth(), d.endMonth(), m)) {
                        peakCounter.merge(m, 1, Integer::sum);
                    }
                }
            }
        }
    }

    private List<String> buildMonthlyPhases(int startMonth, int endMonth) {
        List<String> phases = new ArrayList<>(12);
        int duration = ((endMonth - startMonth + 12) % 12) + 1;
        int prepareMonth = wrapMonth(startMonth - 1);
        for (int m = 1; m <= 12; m++) {
            int dist = (m - startMonth + 12) % 12;
            if (dist < duration) {
                boolean isFinal = duration >= 2 && dist == duration - 1;
                phases.add(isFinal ? "LATE" : "PEAK");
            } else if (m == prepareMonth && duration < 11) {
                phases.add("PREPARE");
            } else {
                phases.add("REST");
            }
        }
        return phases;
    }

    private String buildCropReason(DraftPlan d, double ha, ClimateProfile climate) {
        StringBuilder sb = new StringBuilder(d.profile().reasonTemplate());
        if (d.sales30dKg() > 0) {
            sb.append(String.format(Locale.US, " Sức mua 30 ngày đạt %.0f kg nên AI ưu tiên %.2f ha.", d.sales30dKg(), ha));
        } else if (d.harvestHistKg() > 0) {
            sb.append(String.format(Locale.US, " Lịch sử thu hoạch %.0f kg phù hợp vùng %s.", d.harvestHistKg(), climate.label()));
        }
        return sb.toString();
    }

    private List<String> buildOverlapWarnings(List<PlannedCropItem> items, int[] peakLoadPerMonth) {
        List<String> warnings = new ArrayList<>();
        List<Integer> busyMonths = new ArrayList<>();
        for (int m = 1; m <= 12; m++) {
            if (peakLoadPerMonth[m] >= 3) {
                busyMonths.add(m);
            }
        }
        if (!busyMonths.isEmpty()) {
            String monthText = busyMonths.stream().map(m -> "T" + m).collect(java.util.stream.Collectors.joining(", "));
            warnings.add("Cảnh báo dồn vụ: Các tháng " + monthText + " có từ 3 nông sản thu hoạch/cuối mùa đồng thời — cần bố trí thêm nhân công thu hái và xe lạnh.");
        }
        long offSeasonCount = items.stream().filter(i -> i.crossYear()).count();
        if (offSeasonCount > 0) {
            warnings.add("Có " + offSeasonCount + " vụ thu hoạch vắt qua năm mới (Đông–Xuân): AI đã tự động giữ khung tháng liên tục qua tháng 12 → tháng 1.");
        }
        return warnings;
    }

    private List<RotationSuggestion> buildRotationSuggestions(
            List<PlannedCropItem> items,
            double shortCycleHa,
            ClimateProfile climate
    ) {
        List<RotationSuggestion> list = new ArrayList<>();
        if (shortCycleHa <= 0.05) {
            list.add(new RotationSuggestion(
                    "T1 – T4",
                    1,
                    4,
                    "Trồng xen đậu tương / cỏ lạc phủ gốc",
                    round2(Math.max(0.5, items.isEmpty() ? 0.5 : items.get(0).allocatedHectares() * 0.4)),
                    "Giữ ẩm đất và cố định đạm dưới tán cây ăn quả lâu năm trong giai đoạn dưỡng cây."
            ));
            return list;
        }

        // Find idle months across short-cycle crops
        List<PlannedCropItem> shortCrops = items.stream()
                .filter(i -> "SHORT_CYCLE".equals(i.cropGroup()))
                .toList();

        List<Integer> quietMonths = new ArrayList<>();
        for (int m = 1; m <= 12; m++) {
            final int month = m;
            boolean anyShortActive = shortCrops.stream()
                    .anyMatch(c -> isMonthInWindow(c.startMonth(), c.endMonth(), month));
            if (!anyShortActive) {
                quietMonths.add(m);
            }
        }

        if (quietMonths.size() >= 2) {
            int s = quietMonths.get(0);
            int e = quietMonths.get(Math.min(quietMonths.size() - 1, 2));
            String crop = "HIGHLAND_DALAT".equals(climate.code()) || "NORTH_HIGHLAND".equals(climate.code())
                    ? "Xà lách / Cải thảo / Đậu Hà Lan gối vụ"
                    : "Đậu xanh / Dưa leo / Rau cải ngắn ngày";
            list.add(new RotationSuggestion(
                    "T" + s + " – T" + e,
                    s,
                    e,
                    crop,
                    round2(shortCycleHa),
                    "Tận dụng " + quietMonths.size() + " tháng đất trống của nhóm ngắn ngày để tăng thêm 1 vụ thu nhập và cắt mầm bệnh đất."
            ));
        } else {
            list.add(new RotationSuggestion(
                    "T5 – T7",
                    5,
                    7,
                    "Đậu cô ve / Phân xanh cải tạo đất",
                    round2(Math.max(0.4, shortCycleHa * 0.5)),
                    "Luân canh họ đậu 45–60 ngày giữa hai lứa rau/củ giúp bổ sung đạm tự nhiên cho đất."
            ));
        }
        return list;
    }

    private static boolean belongsToFarm(
            String itemFarmCode,
            String itemFarmName,
            String itemOrigin,
            String targetFarmCode,
            Farm targetFarm
    ) {
        if (itemFarmCode != null && !itemFarmCode.isBlank()) {
            return itemFarmCode.trim().equalsIgnoreCase(targetFarmCode);
        }
        String combined = normalizeKey((itemFarmName != null ? itemFarmName : "") + " " + (itemOrigin != null ? itemOrigin : ""));
        if (combined.isBlank()) {
            return true;
        }
        if ("NT-DL-01".equalsIgnoreCase(targetFarmCode)) {
            if (combined.contains("moc chau") || combined.contains("son la") || combined.contains("cao lanh") || combined.contains("dong thap")) {
                return false;
            }
            return true;
        }
        if ("NT-MC-03".equalsIgnoreCase(targetFarmCode)) {
            return combined.contains("moc chau") || combined.contains("son la");
        }
        if ("NT-DT-02".equalsIgnoreCase(targetFarmCode)) {
            return combined.contains("cao lanh") || combined.contains("dong thap");
        }
        if (targetFarm != null && targetFarm.getName() != null) {
            return combined.contains(normalizeKey(targetFarm.getName()));
        }
        return true;
    }

    private static String inferCategoryFromName(String name) {
        String key = normalizeKey(name);
        if (key.contains("xa lach") || key.contains("cai ") || key.contains("kale") || key.contains("rau")) return "rau_la";
        if (key.contains("ca chua") || key.contains("ca rot") || key.contains("cu ") || key.contains("dua leo")) return "cu_qua";
        return "trai_cay";
    }

    private static boolean matchesCropName(String a, String b) {
        String na = normalizeKey(a);
        String nb = normalizeKey(b);
        return !na.isEmpty() && !nb.isEmpty() && (na.equals(nb) || na.contains(nb) || nb.contains(na));
    }

    private static boolean isMonthInWindow(int startMonth, int endMonth, int month) {
        int duration = ((endMonth - startMonth + 12) % 12) + 1;
        int dist = (month - startMonth + 12) % 12;
        return dist < duration;
    }

    private static int wrapMonth(int month) {
        return ((month - 1 + 120) % 12) + 1;
    }

    private static int clampMonth(Integer month, int fallback) {
        if (month == null || month < 1 || month > 12) return fallback;
        return month;
    }

    private static double parseLeadingNumber(String raw, double fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        Matcher m = LEADING_NUMBER.matcher(raw.trim());
        if (m.find()) {
            try {
                return Double.parseDouble(m.group(1).replace(",", "."));
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    private static String normalizeKey(String raw) {
        if (raw == null) return "";
        String decomposed = Normalizer.normalize(raw, Normalizer.Form.NFD);
        return decomposed.replaceAll("\\p{M}+", "")
                .replace("đ", "d")
                .replace("Đ", "d")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", " ")
                .trim();
    }

    private static String normalizeUpper(String raw) {
        return raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
    }

    private static double round1(double v) {
        return BigDecimal.valueOf(v).setScale(1, RoundingMode.HALF_UP).doubleValue();
    }

    private static double round2(double v) {
        return BigDecimal.valueOf(v).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    private record ClimateProfile(String code, String label, String summary) {}

    private record CropCandidate(String productName, String categoryCode) {}

    private record CropProfile(
            String cropGroup,
            int startMonth,
            int endMonth,
            double yieldKgPerHa,
            double basePeakMultiplier,
            String reasonTemplate
    ) {}

    private static class DraftPlan {
        private final String productName;
        private final String categoryCode;
        private final CropProfile profile;
        private final double demandScore;
        private final double demandMultiplier;
        private final double sales30dKg;
        private final double harvestHistKg;
        private final boolean newlyDetected;
        private int startMonth;
        private int endMonth;

        DraftPlan(
                String productName,
                String categoryCode,
                CropProfile profile,
                double demandScore,
                double demandMultiplier,
                double sales30dKg,
                double harvestHistKg,
                boolean newlyDetected,
                int startMonth,
                int endMonth
        ) {
            this.productName = productName;
            this.categoryCode = categoryCode;
            this.profile = profile;
            this.demandScore = demandScore;
            this.demandMultiplier = demandMultiplier;
            this.sales30dKg = sales30dKg;
            this.harvestHistKg = harvestHistKg;
            this.newlyDetected = newlyDetected;
            this.startMonth = startMonth;
            this.endMonth = endMonth;
        }

        String productName() { return productName; }
        String categoryCode() { return categoryCode; }
        CropProfile profile() { return profile; }
        double demandScore() { return demandScore; }
        double demandMultiplier() { return demandMultiplier; }
        double sales30dKg() { return sales30dKg; }
        double harvestHistKg() { return harvestHistKg; }
        boolean newlyDetected() { return newlyDetected; }
        int startMonth() { return startMonth; }
        int endMonth() { return endMonth; }
        void setStartMonth(int startMonth) { this.startMonth = startMonth; }
        void setEndMonth(int endMonth) { this.endMonth = endMonth; }
    }
}
