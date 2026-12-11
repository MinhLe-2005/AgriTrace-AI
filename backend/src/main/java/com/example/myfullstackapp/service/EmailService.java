package com.example.myfullstackapp.service;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.web.util.HtmlUtils;

import java.nio.charset.StandardCharsets;

@Slf4j
@Service
@RequiredArgsConstructor
public class EmailService {

    private final JavaMailSender mailSender;

    @Value("${spring.mail.username:lequangminhqwer@gmail.com}")
    private String fromEmail;

    public void sendOtpEmail(String toEmail, String otpCode) {
        sendHtmlEmail(
                toEmail,
                "[AgriTrace] Mã xác thực đăng ký tài khoản: " + otpCode,
                "Đăng Ký Tài Khoản Mới",
                "Bạn đang thực hiện đăng ký tài khoản trên hệ thống <strong>AgriTrace</strong>.<br>Vui lòng sử dụng mã OTP dưới đây để hoàn tất việc đăng ký:",
                otpCode
        );
    }

    public void sendPasswordResetEmail(String toEmail, String otpCode) {
        sendHtmlEmail(
                toEmail,
                "[AgriTrace] Mã xác thực khôi phục mật khẩu: " + otpCode,
                "Khôi Phục Mật Khẩu",
                "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>AgriTrace</strong> của bạn.<br>Vui lòng nhập mã OTP dưới đây để tiến hành đổi mật khẩu mới:",
                otpCode
        );
    }

    public void sendCertificateExpiryWarningEmail(
            String toEmail,
            String certName,
            String certNumber,
            String farmName,
            int daysLeft,
            String expiryDate
    ) {
        String subject = String.format("[AgriTrace] CẢNH BÁO: Chứng nhận %s (%s) sắp hết hạn sau %d ngày",
                certName != null ? certName : "Chất lượng",
                certNumber != null ? certNumber : "N/A",
                daysLeft);
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message,
                    MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED,
                    StandardCharsets.UTF_8.name()
            );

            helper.setFrom(fromEmail, "AgriTrace AI - Quản Lý Chứng Nhận");
            helper.setTo(toEmail);
            helper.setSubject(subject);

            String htmlTemplate = """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                    <meta charset="UTF-8">
                    <style>
                        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f6fbf7; margin: 0; padding: 24px; color: #2d3748; }
                        .container { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.06); border: 1px solid #fed7aa; }
                        .header { background: linear-gradient(135deg, #9a3412 0%, #ea580c 100%); padding: 32px 24px; text-align: center; color: #ffffff; }
                        .header h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.5px; }
                        .header p { margin: 8px 0 0; font-size: 13px; color: #ffedd5; }
                        .content { padding: 32px 28px; }
                        .badge-alert { display: inline-block; background: #fee2e2; color: #b91c1c; font-weight: 800; font-size: 12px; padding: 6px 14px; border-radius: 9999px; text-transform: uppercase; margin-bottom: 16px; }
                        .greeting { font-size: 18px; font-weight: 700; color: #1f2937; margin-bottom: 12px; }
                        .desc { font-size: 14px; color: #4b5563; line-height: 1.6; margin-bottom: 24px; }
                        .card-info { background: #fffbeb; border: 1px solid #fef3c7; border-left: 4px solid #f59e0b; border-radius: 12px; padding: 18px; margin-bottom: 24px; }
                        .card-row { display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 13px; }
                        .card-row:last-child { margin-bottom: 0; }
                        .card-label { color: #6b7280; font-weight: 600; }
                        .card-value { color: #111827; font-weight: 700; text-align: right; }
                        .days-left { color: #dc2626; font-size: 16px; font-weight: 800; }
                        .warning { font-size: 12px; color: #6b7280; line-height: 1.5; border-top: 1px solid #f3f4f6; padding-top: 20px; margin-top: 24px; }
                        .footer { background: #f9fafb; padding: 18px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1>🌿 AgriTrace AI</h1>
                            <p>Hệ Thống Quản Lý Chất Lượng & Chứng Nhận Nông Sản</p>
                        </div>
                        <div class="content">
                            <div style="text-align: center;">
                                <span class="badge-alert">⚠️ Cảnh Báo Khẩn Cấp</span>
                            </div>
                            <div class="greeting">Kính gửi Chủ Nông Trại / Quản lý nông nghiệp,</div>
                            <div class="desc">
                                Hệ thống AgriTrace phát hiện chứng nhận tiêu chuẩn chất lượng của bạn sắp hết hạn trong <strong>{{DAYS_LEFT}} ngày tới</strong>. 
                                Vui lòng kiểm tra và tiến hành gia hạn ngay để không ảnh hưởng đến việc phân phối nông sản và xuất khẩu:
                            </div>
                            <div class="card-info">
                                <div class="card-row">
                                    <span class="card-label">Tên chứng nhận:</span>
                                    <span class="card-value">{{CERT_NAME}}</span>
                                </div>
                                <div class="card-row">
                                    <span class="card-label">Số hiệu chứng chỉ:</span>
                                    <span class="card-value" style="font-family: monospace;">{{CERT_NUMBER}}</span>
                                </div>
                                <div class="card-row">
                                    <span class="card-label">Nông trại:</span>
                                    <span class="card-value">{{FARM_NAME}}</span>
                                </div>
                                <div class="card-row">
                                    <span class="card-label">Ngày hết hạn:</span>
                                    <span class="card-value">{{EXPIRY_DATE}}</span>
                                </div>
                                <div class="card-row" style="border-top: 1px dashed #d1d5db; padding-top: 8px; margin-top: 8px;">
                                    <span class="card-label" style="color: #dc2626;">Thời gian còn lại:</span>
                                    <span class="days-left">{{DAYS_LEFT}} ngày</span>
                                </div>
                            </div>
                            <div class="warning">
                                📌 <strong>Khuyến nghị hành động:</strong><br>
                                1. Liên hệ với tổ chức đánh giá chứng nhận để hoàn thiện hồ sơ tái cấp.<br>
                                2. Cập nhật hồ sơ gia hạn mới trực tiếp tại tab <strong>Chứng nhận & Cảnh báo</strong> trên Cổng nông dân AgriTrace.<br>
                                3. Nếu nông trại đã có chứng nhận mới, vui lòng bấm nút <em>"Gia hạn +1 năm"</em> hoặc tải ảnh chứng chỉ mới lên hệ thống.
                            </div>
                        </div>
                        <div class="footer">
                            © 2026 AgriTrace Ecosystem. Nông sản sạch từ trang trại đến bàn ăn.
                        </div>
                    </div>
                </body>
                </html>
                """;

            String htmlContent = htmlTemplate
                    .replace("{{CERT_NAME}}", certName != null ? certName : "Chứng nhận Nông nghiệp")
                    .replace("{{CERT_NUMBER}}", certNumber != null ? certNumber : "N/A")
                    .replace("{{FARM_NAME}}", farmName != null ? farmName : "Nông trại AgriTrace")
                    .replace("{{EXPIRY_DATE}}", expiryDate != null ? expiryDate : "Sắp tới")
                    .replace("{{DAYS_LEFT}}", String.valueOf(daysLeft));

            helper.setText(htmlContent, true);
            mailSender.send(message);
            log.info("Successfully sent cert expiry warning email for [{}] to: {}", certNumber, toEmail);
        } catch (Exception e) {
            log.error("Failed to send cert expiry email to {}: {}", toEmail, e.getMessage(), e);
            throw new RuntimeException("Không thể gửi email cảnh báo chứng nhận: " + e.getMessage(), e);
        }
    }

    public void sendWarehouseInboundDefectEmail(
            String toEmail,
            String farmerName,
            String lotCode,
            String productName,
            String warehouseName,
            String rackSummary,
            String declaredKg,
            String goodKg,
            String damagedKg,
            String defectPercent,
            String defectReason,
            String staffName,
            String confirmedAtText
    ) {
        sendWarehouseInboundDefectEmail(
                toEmail,
                farmerName,
                lotCode,
                productName,
                warehouseName,
                rackSummary,
                declaredKg,
                goodKg,
                damagedKg,
                defectPercent,
                defectReason,
                staffName,
                confirmedAtText,
                null,
                null,
                null
        );
    }

    public void sendWarehouseInboundDefectEmail(
            String toEmail,
            String farmerName,
            String lotCode,
            String productName,
            String warehouseName,
            String rackSummary,
            String declaredKg,
            String goodKg,
            String damagedKg,
            String defectPercent,
            String defectReason,
            String staffName,
            String confirmedAtText,
            byte[] evidenceBytes,
            String evidenceContentType,
            String evidencePublicUrl
    ) {
        String safeLot = HtmlUtils.htmlEscape(lotCode != null ? lotCode : "N/A");
        String safeProduct = HtmlUtils.htmlEscape(productName != null ? productName : "Nông sản");
        String safeWarehouse = HtmlUtils.htmlEscape(warehouseName != null ? warehouseName : "Kho AgriTrace");
        String safeRack = HtmlUtils.htmlEscape(rackSummary != null && !rackSummary.isBlank() ? rackSummary : "Khu tiếp nhận");
        String safeFarmer = HtmlUtils.htmlEscape(farmerName != null && !farmerName.isBlank() ? farmerName : "Chủ vườn");
        String safeReason = HtmlUtils.htmlEscape(defectReason != null && !defectReason.isBlank() ? defectReason : "Không đạt tiêu chuẩn kiểm nhận đầu vào");
        String safeStaff = HtmlUtils.htmlEscape(staffName != null ? staffName : "Thủ kho");
        String safeTime = HtmlUtils.htmlEscape(confirmedAtText != null ? confirmedAtText : "");

        String subject = String.format(
                "[AgriTrace] BÁO CÁO HÀNG LỖI NHẬP KHO · Lô %s (Lỗi %s/%s kg)",
                lotCode != null ? lotCode : "N/A",
                damagedKg,
                declaredKg
        );
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message,
                    MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED,
                    StandardCharsets.UTF_8.name()
            );
            helper.setFrom(fromEmail, "AgriTrace AI - Trung Tâm Kho Lạnh");
            helper.setTo(toEmail);
            helper.setSubject(subject);

            String html = """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                  <meta charset="UTF-8">
                  <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f6fbf7; margin: 0; padding: 24px; color: #1f2937; }
                    .box { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #fecdd3; box-shadow: 0 10px 25px rgba(0,0,0,0.06); }
                    .hdr { background: linear-gradient(135deg, #991b1b 0%, #dc2626 100%); padding: 26px 24px; color: #ffffff; }
                    .hdr h1 { margin: 0; font-size: 20px; }
                    .hdr p { margin: 6px 0 0; font-size: 13px; color: #fee2e2; }
                    .body { padding: 26px 24px; font-size: 14px; line-height: 1.6; }
                    .tbl { width: 100%; border-collapse: collapse; margin: 18px 0; font-size: 13px; }
                    .tbl td { padding: 9px 12px; border-bottom: 1px solid #f1f5f9; }
                    .lbl { color: #64748b; font-weight: 600; width: 42%; }
                    .val { color: #0f172a; font-weight: 700; text-align: right; }
                    .good { color: #166534; }
                    .bad { color: #b91c1c; }
                    .reason { background: #fff1f2; border: 1px solid #fecdd3; border-left: 4px solid #e11d48; border-radius: 10px; padding: 14px; margin: 16px 0; font-size: 13px; color: #881337; }
                    .ftr { background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
                  </style>
                </head>
                <body>
                  <div class="box">
                    <div class="hdr">
                      <h1>Biên Bản Kiểm Nhận &amp; Báo Hàng Lỗi Nhập Kho</h1>
                      <p>Hệ thống quản lý chuỗi lạnh &amp; truy xuất nguồn gốc AgriTrace AI</p>
                    </div>
                    <div class="body">
                      <p>Xin chào <strong>{{FARMER}}</strong>,</p>
                      <p>Kho tiếp nhận vừa hoàn tất kiểm đếm đầu vào cho lô <strong>{{LOT}}</strong> và phát hiện một phần hàng bị hư hỏng / không đạt chuẩn:</p>
                      <table class="tbl">
                        <tr><td class="lbl">Mã lô / Nông sản</td><td class="val">{{LOT}} · {{PRODUCT}}</td></tr>
                        <tr><td class="lbl">Kho tiếp nhận</td><td class="val">{{WAREHOUSE}}</td></tr>
                        <tr><td class="lbl">Gian / Vị trí lưu trữ</td><td class="val">{{RACK}}</td></tr>
                        <tr><td class="lbl">Sản lượng nông trại khai báo</td><td class="val">{{DECLARED}} kg</td></tr>
                        <tr><td class="lbl">Thực nhận đạt chuẩn nhập kho</td><td class="val good">{{GOOD}} / {{DECLARED}} kg</td></tr>
                        <tr><td class="lbl">Hư hỏng / lỗi loại bỏ</td><td class="val bad">{{DAMAGED}} kg ({{PCT}}%)</td></tr>
                        <tr><td class="lbl">Thủ kho kiểm nhận</td><td class="val">{{STAFF}} · {{TIME}}</td></tr>
                      </table>
                      <div class="reason">
                        <strong>Lý do báo lỗi từ thủ kho:</strong><br/>
                        {{REASON}}
                      </div>
                      {{EVIDENCE_BLOCK}}
                      <p style="font-size:12px;color:#475569;">
                        Chỉ phần đạt chuẩn (<strong>{{GOOD}} kg</strong>) được nhập vào tồn kho bán. Phần hư hỏng (<strong>{{DAMAGED}} kg</strong>) đã được tách loại và đồng bộ đầy đủ lên trang Tồn Kho &amp; lịch sử truy xuất QR của nông trại. Chủ vườn có thể vào mục <strong>Tồn Kho</strong> để <strong>Xác nhận biên bản</strong> hoặc gửi <strong>Khiếu nại đối soát</strong> trực tiếp về Kho.
                      </p>
                    </div>
                    <div class="ftr">AgriTrace AI · Thông báo tự động từ Trung Tâm Kho Lạnh</div>
                  </div>
                </body>
                </html>
                """
                    .replace("{{FARMER}}", safeFarmer)
                    .replace("{{LOT}}", safeLot)
                    .replace("{{PRODUCT}}", safeProduct)
                    .replace("{{WAREHOUSE}}", safeWarehouse)
                    .replace("{{RACK}}", safeRack)
                    .replace("{{DECLARED}}", HtmlUtils.htmlEscape(declaredKg))
                    .replace("{{GOOD}}", HtmlUtils.htmlEscape(goodKg))
                    .replace("{{DAMAGED}}", HtmlUtils.htmlEscape(damagedKg))
                    .replace("{{PCT}}", HtmlUtils.htmlEscape(defectPercent))
                    .replace("{{STAFF}}", safeStaff)
                    .replace("{{TIME}}", safeTime)
                    .replace("{{REASON}}", safeReason);

            boolean hasInlineEvidence = evidenceBytes != null && evidenceBytes.length > 0;
            String evidenceHtml = "";
            if (hasInlineEvidence) {
                evidenceHtml = """
                    <div style="margin:16px 0;padding:12px;border:1px solid #fecdd3;border-radius:10px;background:#fff;">
                      <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#991b1b;">Ảnh bằng chứng kiểm nhận tại kho:</p>
                      <img src="cid:defectPhoto" alt="Ảnh bằng chứng hàng lỗi" style="max-width:100%;max-height:280px;border-radius:8px;border:1px solid #e2e8f0;display:block;" />
                    </div>
                    """;
            } else if (evidencePublicUrl != null && evidencePublicUrl.startsWith("https://")) {
                String safeUrl = HtmlUtils.htmlEscape(evidencePublicUrl);
                evidenceHtml = """
                    <div style="margin:16px 0;padding:12px;border:1px solid #fecdd3;border-radius:10px;background:#fff;">
                      <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#991b1b;">Ảnh bằng chứng kiểm nhận tại kho:</p>
                      <img src="%s" alt="Ảnh bằng chứng hàng lỗi" style="max-width:100%%;max-height:280px;border-radius:8px;border:1px solid #e2e8f0;display:block;" />
                    </div>
                    """.formatted(safeUrl);
            }
            html = html.replace("{{EVIDENCE_BLOCK}}", evidenceHtml);

            helper.setText(html, true);
            if (hasInlineEvidence) {
                String mime = (evidenceContentType != null && !evidenceContentType.isBlank())
                        ? evidenceContentType
                        : "image/jpeg";
                helper.addInline("defectPhoto", new ByteArrayResource(evidenceBytes), mime);
            }
            mailSender.send(message);
            log.info("Sent inbound defect email for lot {} to {}", lotCode, toEmail);
        } catch (Exception e) {
            log.error("Failed to send inbound defect email for lot {} to {}: {}", lotCode, toEmail, e.getMessage());
            throw new RuntimeException("Không thể gửi email báo hàng lỗi: " + e.getMessage(), e);
        }
    }

    public void sendCustomerOrderWarehouseDecisionEmail(
            String toEmail,
            String receiverName,
            String orderCode,
            String warehouseName,
            boolean approved,
            String detailNote,
            String shipmentCode,
            String handoverReference,
            boolean wasPaid
    ) {
        String safeName = HtmlUtils.htmlEscape(receiverName != null && !receiverName.isBlank() ? receiverName : "Quý khách");
        String safeOrder = HtmlUtils.htmlEscape(orderCode != null ? orderCode : "N/A");
        String safeWarehouse = HtmlUtils.htmlEscape(warehouseName != null && !warehouseName.isBlank() ? warehouseName : "Kho phân phối AgriTrace");
        String safeDetail = HtmlUtils.htmlEscape(detailNote != null ? detailNote : "");
        String safeShipment = HtmlUtils.htmlEscape(shipmentCode != null && !shipmentCode.isBlank() ? shipmentCode : "Đang điều phối tài xế");
        String safeRef = HtmlUtils.htmlEscape(handoverReference != null && !handoverReference.isBlank() ? handoverReference : "—");

        String subject = approved
                ? String.format("[AgriTrace] Đơn hàng #%s đã xuất kho & bàn giao vận chuyển", orderCode)
                : String.format("[AgriTrace] Thông báo hủy đơn hàng #%s từ Kho phân phối", orderCode);
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message,
                    MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED,
                    StandardCharsets.UTF_8.name()
            );
            helper.setFrom(fromEmail, "AgriTrace AI - Trung Tâm Kho Lạnh");
            helper.setTo(toEmail);
            helper.setSubject(subject);

            String headerBg = approved
                    ? "linear-gradient(135deg, #166534 0%, #15803d 100%)"
                    : "linear-gradient(135deg, #991b1b 0%, #dc2626 100%)";
            String title = approved
                    ? "Đơn Hàng Đã Xuất Kho &amp; Bàn Giao Vận Chuyển"
                    : "Thông Báo Hủy Đơn Hàng Từ Kho Phân Phối";
            String intro = approved
                    ? "Kho lạnh đã hoàn tất kiểm định FEFO, đóng gói và bàn giao đơn hàng <strong>#" + safeOrder + "</strong> cho đơn vị vận chuyển:"
                    : "Chúng tôi rất tiếc phải thông báo Kho phân phối không thể tiếp tục xuất giao đơn hàng <strong>#" + safeOrder + "</strong> và đã thực hiện hủy đơn thực tế trên hệ thống:";
            String extraRows = approved
                    ? "<tr><td class=\"lbl\">Mã biên bản bàn giao</td><td class=\"val\">" + safeRef + "</td></tr>"
                      + "<tr><td class=\"lbl\">Mã chuyến vận chuyển</td><td class=\"val\">" + safeShipment + "</td></tr>"
                    : "";
            String refundBlock = (!approved && wasPaid)
                    ? "<div class=\"note\" style=\"background:#eff6ff;border-color:#bfdbfe;border-left-color:#2563eb;color:#1e3a8a;\"><strong>Hoàn tiền thanh toán:</strong> Đơn hàng đã thanh toán trước của quý khách đã được tự động đánh dấu hoàn tiền (<code>REFUND-VIETQR-" + safeOrder + "</code>).</div>"
                    : "";
            String noteTitle = approved ? "Ghi chú từ kho xuất hàng:" : "Lý do từ chối / hủy đơn từ Kho:";
            String noteBg = approved ? "#f0fdf4" : "#fff1f2";
            String noteBorder = approved ? "#bbf7d0" : "#fecdd3";
            String noteAccent = approved ? "#15803d" : "#e11d48";
            String noteColor = approved ? "#14532d" : "#881337";

            String html = """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                  <meta charset="UTF-8">
                  <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f6fbf7; margin: 0; padding: 24px; color: #1f2937; }
                    .box { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(0,0,0,0.06); }
                    .hdr { background: {{HDR_BG}}; padding: 24px; color: #ffffff; }
                    .hdr h1 { margin: 0; font-size: 19px; }
                    .hdr p { margin: 6px 0 0; font-size: 13px; opacity: 0.9; }
                    .body { padding: 24px; font-size: 14px; line-height: 1.6; }
                    .tbl { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
                    .tbl td { padding: 8px 12px; border-bottom: 1px solid #f1f5f9; }
                    .lbl { color: #64748b; font-weight: 600; width: 42%; }
                    .val { color: #0f172a; font-weight: 700; text-align: right; }
                    .note { background: {{NOTE_BG}}; border: 1px solid {{NOTE_BORDER}}; border-left: 4px solid {{NOTE_ACCENT}}; border-radius: 10px; padding: 13px; margin: 14px 0; font-size: 13px; color: {{NOTE_COLOR}}; }
                    .ftr { background: #f8fafc; padding: 14px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
                  </style>
                </head>
                <body>
                  <div class="box">
                    <div class="hdr">
                      <h1>{{TITLE}}</h1>
                      <p>Hệ thống quản lý chuỗi lạnh &amp; giao nhận AgriTrace AI</p>
                    </div>
                    <div class="body">
                      <p>Xin chào <strong>{{NAME}}</strong>,</p>
                      <p>{{INTRO}}</p>
                      <table class="tbl">
                        <tr><td class="lbl">Mã đơn hàng</td><td class="val">#{{ORDER}}</td></tr>
                        <tr><td class="lbl">Kho xử lý</td><td class="val">{{WAREHOUSE}}</td></tr>
                        <tr><td class="lbl">Trạng thái mới</td><td class="val">{{STATUS_TEXT}}</td></tr>
                        {{EXTRA_ROWS}}
                      </table>
                      <div class="note">
                        <strong>{{NOTE_TITLE}}</strong><br/>
                        {{DETAIL}}
                      </div>
                      {{REFUND_BLOCK}}
                    </div>
                    <div class="ftr">AgriTrace AI · Thông báo tự động từ Trung Tâm Kho Lạnh</div>
                  </div>
                </body>
                </html>
                """
                    .replace("{{HDR_BG}}", headerBg)
                    .replace("{{TITLE}}", title)
                    .replace("{{NAME}}", safeName)
                    .replace("{{INTRO}}", intro)
                    .replace("{{ORDER}}", safeOrder)
                    .replace("{{WAREHOUSE}}", safeWarehouse)
                    .replace("{{STATUS_TEXT}}", approved ? "Đang giao hàng (SHIPPING)" : "Đã hủy (CANCELLED)")
                    .replace("{{EXTRA_ROWS}}", extraRows)
                    .replace("{{NOTE_BG}}", noteBg)
                    .replace("{{NOTE_BORDER}}", noteBorder)
                    .replace("{{NOTE_ACCENT}}", noteAccent)
                    .replace("{{NOTE_COLOR}}", noteColor)
                    .replace("{{NOTE_TITLE}}", noteTitle)
                    .replace("{{DETAIL}}", safeDetail)
                    .replace("{{REFUND_BLOCK}}", refundBlock);

            helper.setText(html, true);
            mailSender.send(message);
            log.info("Sent customer order warehouse decision email ({}) for order #{} to {}",
                    approved ? "HANDOVER" : "CANCELLED", orderCode, toEmail);
        } catch (Exception e) {
            log.error("Failed to send customer order warehouse decision email for order #{} to {}: {}",
                    orderCode, toEmail, e.getMessage());
            throw new RuntimeException("Không thể gửi email thông báo đơn hàng: " + e.getMessage(), e);
        }
    }

    public void sendContactEmail(
            String targetEmail,
            String senderName,
            String senderEmail,
            String senderPhone,
            String senderRole,
            String subject,
            String messageBody
    ) {
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message,
                    MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED,
                    StandardCharsets.UTF_8.name()
            );

            helper.setFrom(fromEmail, "AgriTrace AI - Hộp Thư Liên Hệ");
            helper.setTo(targetEmail);
            if (senderEmail != null && !senderEmail.isBlank()) {
                helper.setReplyTo(senderEmail, senderName != null ? senderName : "Khách hàng");
            }
            String emailSubject = "[AgriTrace Liên Hệ] " + (subject != null && !subject.isBlank() ? subject : ("Tin nhắn từ " + senderName));
            helper.setSubject(emailSubject);

            String htmlTemplate = """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                    <meta charset="UTF-8">
                    <style>
                        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f6fbf7; margin: 0; padding: 24px; color: #2d3748; }
                        .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.06); border: 1px solid #d1fae5; }
                        .header { background: linear-gradient(135deg, #064e3b 0%, #047857 100%); padding: 28px 24px; text-align: center; color: #ffffff; }
                        .header h1 { margin: 0; font-size: 22px; font-weight: 700; }
                        .header p { margin: 6px 0 0; font-size: 13px; color: #a7f3d0; }
                        .content { padding: 28px 24px; }
                        .info-grid { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 16px; margin-bottom: 20px; font-size: 13px; line-height: 1.6; }
                        .msg-box { background: #fafafa; border: 1px solid #e5e7eb; border-left: 4px solid #10b981; border-radius: 8px; padding: 18px; margin-bottom: 20px; font-size: 14px; line-height: 1.6; white-space: pre-wrap; color: #1f2937; }
                        .footer { background: #f9fafb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1>🌿 AgriTrace AI - Tin Nhắn Liên Hệ Mới</h1>
                            <p>Yêu cầu hỗ trợ & liên hệ đối tác từ cổng website</p>
                        </div>
                        <div class="content">
                            <div class="info-grid">
                                <div><strong>Họ và tên:</strong> {{SENDER_NAME}}</div>
                                <div><strong>Email người gửi:</strong> <a href="mailto:{{SENDER_EMAIL}}">{{SENDER_EMAIL}}</a></div>
                                <div><strong>Số điện thoại:</strong> {{SENDER_PHONE}}</div>
                                <div><strong>Vai trò hệ thống:</strong> {{SENDER_ROLE}}</div>
                                <div><strong>Tiêu đề:</strong> {{SUBJECT}}</div>
                            </div>
                            <div style="font-size: 13px; font-weight: bold; color: #374151; margin-bottom: 6px;">Nội dung tin nhắn:</div>
                            <div class="msg-box">{{MESSAGE_BODY}}</div>
                        </div>
                        <div class="footer">
                            Email này được gửi tự động từ biểu mẫu liên hệ trên hệ thống AgriTrace AI.
                        </div>
                    </div>
                </body>
                </html>
                """;

            String htmlContent = htmlTemplate
                    .replace("{{SENDER_NAME}}", senderName != null ? senderName : "Ẩn danh")
                    .replace("{{SENDER_EMAIL}}", senderEmail != null ? senderEmail : "N/A")
                    .replace("{{SENDER_PHONE}}", senderPhone != null && !senderPhone.isBlank() ? senderPhone : "Chưa cung cấp")
                    .replace("{{SENDER_ROLE}}", senderRole != null ? senderRole : "Khách hàng")
                    .replace("{{SUBJECT}}", subject != null && !subject.isBlank() ? subject : "Yêu cầu chung")
                    .replace("{{MESSAGE_BODY}}", messageBody != null ? messageBody : "");

            helper.setText(htmlContent, true);
            mailSender.send(message);
            log.info("Successfully sent contact message from [{}] to: {}", senderEmail, targetEmail);
        } catch (Exception e) {
            log.error("Failed to send contact email to {}: {}", targetEmail, e.getMessage(), e);
            throw new RuntimeException("Không thể gửi email liên hệ: " + e.getMessage(), e);
        }
    }

    private void sendHtmlEmail(String toEmail, String subject, String title, String description, String otpCode) {
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(
                    message,
                    MimeMessageHelper.MULTIPART_MODE_MIXED_RELATED,
                    StandardCharsets.UTF_8.name()
            );

            helper.setFrom(fromEmail, "AgriTrace AI - Nông Sản Sạch");
            helper.setTo(toEmail);
            helper.setSubject(subject);

            String htmlTemplate = """
                <!DOCTYPE html>
                <html lang="vi">
                <head>
                    <meta charset="UTF-8">
                    <style>
                        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f6fbf7; margin: 0; padding: 24px; color: #2d3748; }
                        .container { max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.06); border: 1px solid #e6f4ea; }
                        .header { background: linear-gradient(135deg, #064e3b 0%, #047857 100%); padding: 32px 24px; text-align: center; color: #ffffff; }
                        .header h1 { margin: 0; font-size: 24px; font-weight: 700; letter-spacing: -0.5px; }
                        .header p { margin: 8px 0 0; font-size: 13px; color: #a7f3d0; }
                        .content { padding: 32px 28px; text-align: center; }
                        .greeting { font-size: 18px; font-weight: 700; color: #1f2937; margin-bottom: 12px; }
                        .desc { font-size: 14px; color: #4b5563; line-height: 1.6; margin-bottom: 28px; }
                        .otp-box { background: #f0fdf4; border: 2px dashed #10b981; border-radius: 14px; padding: 20px; display: inline-block; margin: 0 auto 24px; }
                        .otp-code { font-size: 38px; font-weight: 800; letter-spacing: 12px; color: #047857; font-family: 'Courier New', Courier, monospace; }
                        .timer { font-size: 13px; color: #6b7280; margin-top: 6px; }
                        .warning { font-size: 12px; color: #9ca3af; line-height: 1.5; border-top: 1px solid #f3f4f6; padding-top: 20px; margin-top: 24px; }
                        .footer { background: #f9fafb; padding: 18px 24px; text-align: center; font-size: 12px; color: #9ca3af; border-top: 1px solid #f3f4f6; }
                    </style>
                </head>
                <body>
                    <div class="container">
                        <div class="header">
                            <h1>🌿 AgriTrace AI</h1>
                            <p>Hệ Thống Nông Sản Sạch & Truy Xuất Nguồn Gốc</p>
                        </div>
                        <div class="content">
                            <div class="greeting">{{TITLE}}</div>
                            <div class="desc">{{DESCRIPTION}}</div>
                            <div class="otp-box">
                                <div class="otp-code">{{OTP_CODE}}</div>
                                <div class="timer">⏱️ Mã có hiệu lực trong vòng <strong>5 phút</strong></div>
                            </div>
                            <div class="warning">
                                ⚠️ <strong>Lưu ý bảo mật:</strong> Tuyệt đối không chia sẻ mã này cho bất kỳ ai. Nếu bạn không gửi yêu cầu này, vui lòng đổi mật khẩu ngay để bảo vệ tài khoản.
                            </div>
                        </div>
                        <div class="footer">
                            © 2026 AgriTrace Ecosystem. Nông sản sạch từ trang trại đến bàn ăn.
                        </div>
                    </div>
                </body>
                </html>
                """;

            String htmlContent = htmlTemplate
                    .replace("{{TITLE}}", title)
                    .replace("{{DESCRIPTION}}", description)
                    .replace("{{OTP_CODE}}", otpCode);

            helper.setText(htmlContent, true);
            mailSender.send(message);
            log.info("Successfully sent email [{}] to: {}", title, toEmail);
        } catch (MessagingException | RuntimeException | java.io.UnsupportedEncodingException e) {
            log.error("Failed to send email to {}: {}", toEmail, e.getMessage(), e);
            throw new RuntimeException("Không thể gửi email OTP: " + e.getMessage(), e);
        }
    }
}
