package com.example.myfullstackapp.entity;

import jakarta.persistence.*;
import lombok.*;

@Entity
@Table(name = "agri_vouchers")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Voucher {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 64)
    private String code;

    @Column(nullable = false, length = 255)
    private String title;

    @Column(length = 255)
    private String description;

    @Column(length = 64)
    private String badge;

    @Column(length = 64)
    private String badgeColor;

    @Column(length = 32)
    private String discount;

    @Column(length = 64)
    private String minOrder;

    @Column(length = 64)
    private String exp;

    @Column(name = "owner_email", length = 254)
    private String ownerEmail;

    /** Hạng hội viên tối thiểu để lưu/dùng voucher: BRONZE, SILVER, GOLD, DIAMOND. */
    @Column(name = "min_tier", length = 20)
    @Builder.Default
    private String minTier = "BRONZE";

    /** Mức giảm tối đa (VNĐ) khi dùng voucher phần trăm (%). Null = không giới hạn trần. */
    @Column(name = "max_discount")
    private Long maxDiscount;

    /** Chỉ áp dụng cho đơn hàng đầu tiên (tài khoản chưa có đơn hợp lệ). */
    @Column(name = "first_order_only")
    @Builder.Default
    private Boolean firstOrderOnly = false;

    /** Chứng nhận nông sản áp dụng (VD: VIETGAP, GLOBALGAP, ORGANIC). Null = mọi sản phẩm. */
    @Column(name = "applicable_cert", length = 32)
    private String applicableCert;

    @Builder.Default
    private Boolean active = true;
}
