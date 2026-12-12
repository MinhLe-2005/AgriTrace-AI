import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// Minimal CRC32 + ZIP builder (zero external deps, 100% standard OOXML .docx)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // DEFLATE
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralBuf.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, endRecord]);
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function paragraphXml(text, style = null) {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function tableXml(headers, rows) {
  const allRows = [headers, ...rows];
  const trXml = allRows
    .map(
      (row) =>
        `<w:tr>${row
          .map(
            (cell) =>
              `<w:tc><w:p><w:r><w:t xml:space="preserve">${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`
          )
          .join("")}</w:tr>`
    )
    .join("");
  return `<w:tbl>${trXml}</w:tbl>`;
}

function buildDocxBuffer(docSpec) {
  const bodyBlocks = [];
  bodyBlocks.push(paragraphXml(docSpec.title, "Title"));
  bodyBlocks.push(paragraphXml(docSpec.subtitle));

  for (const section of docSpec.sections) {
    bodyBlocks.push(paragraphXml(section.heading, "Heading1"));
    for (const p of section.paragraphs || []) {
      bodyBlocks.push(paragraphXml(p));
    }
    for (const bullet of section.bullets || []) {
      bodyBlocks.push(paragraphXml(`- ${bullet}`));
    }
    if (section.table) {
      bodyBlocks.push(tableXml(section.table.headers, section.table.rows));
    }
  }

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/></w:rPr></w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyBlocks.join("\n    ")}
    <w:sectPr/>
  </w:body>
</w:document>`;

  return createZip([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "word/_rels/document.xml.rels", content: docRels },
    { name: "word/styles.xml", content: stylesXml },
    { name: "word/document.xml", content: documentXml },
  ]);
}

const DOCUMENTS = [
  {
    filename: "01_PUBLIC_KhachHang_Va_ChinhSach_Chung.docx",
    title: "AGRITRACE AI — CẨM NANG KHÁCH HÀNG & CHÍNH SÁCH CÔNG KHAI",
    subtitle: "Phân loại: PUBLIC | Đối tượng áp dụng: Khách vãng lai (GUEST), Khách hàng (CUSTOMER) và toàn bộ người dùng.",
    sections: [
      {
        heading: "1. Giới thiệu nền tảng AgriTrace AI",
        paragraphs: [
          "AgriTrace AI là nền tảng thương mại điện tử nông sản sạch kết hợp truy xuất nguồn gốc bằng mã QR chuẩn GS1 và chuỗi cung ứng lạnh 2°C – 5°C từ nông trại đến bàn ăn.",
          "Mọi sản phẩm mở bán đều có tồn kho đồng bộ trực tiếp từ hệ thống kho lạnh thực tế; hệ thống tự động chặn đặt mua vượt tồn kho khả dụng để đảm bảo giao đủ hàng tươi mới."
        ],
      },
      {
        heading: "2. Truy xuất nguồn gốc mã QR GS1 & Chứng nhận chất lượng",
        bullets: [
          "Khách hàng có thể quét mã QR trên bao bì hoặc nhập mã lô (ví dụ: LOT-XL-2026-08, LOT-DT-2026-11) tại trang /traceability.",
          "Thông tin minh bạch bao gồm: tên nông trại, địa chỉ & GPS, chứng nhận VietGAP / GlobalGAP / Organic BioCert, nhật ký canh tác, kết quả kiểm nghiệm dư lượng BVTV = 0 (NIFC, QUACERT, Quatest 1) và nhiệt độ lưu kho/xe lạnh.",
          "Số sao và lượt đánh giá trên trang sản phẩm được đồng bộ 100% từ dữ liệu đánh giá thực tế của khách đã mua hàng (agri_reviews)."
        ],
      },
      {
        heading: "3. Thanh toán, Giao hàng chuỗi lạnh & Chính sách Đổi trả 24H",
        bullets: [
          "Thanh toán hỗ trợ 2 hình thức chính thức: (1) PayOS VietQR 24/7 tự động xác nhận sau khoảng 2 giây, giữ hàng 30 phút chờ thanh toán; (2) Tiền mặt khi nhận hàng (COD), khách kiểm tra hàng cùng tài xế trước khi thanh toán.",
          "Phí vận chuyển xe lạnh tiêu chuẩn là 25.000 đ/đơn; có thể áp dụng tối đa 1 mã giảm giá + 1 mã Freeship trong giỏ hàng.",
          "Giao hàng theo 3 khung giờ: Sáng (08:00–11:00), Chiều (14:00–17:00), Tối (18:00–21:00) bằng xe lạnh AgriCold-Chain 2°C – 5°C.",
          "Chính sách 1-đổi-1 hoặc hoàn tiền 100% trong 24 giờ nếu nông sản dập nát, hư hỏng, sai loại hoặc lỗi chuỗi lạnh (không cần gửi trả hàng hỏng). Khách vào Đơn Mua chọn Khiếu nại/Hoàn tiền và tải ảnh mở thùng."
        ],
      },
      {
        heading: "4. Chương trình hội viên AgriClub & Tích điểm đổi Voucher",
        paragraphs: [
          "Mỗi 10.000 VNĐ giá trị nông sản thanh toán (không tính phí ship) được tích 1 điểm cơ bản nhân với hệ số hạng thành viên, cộng thêm +20 điểm thưởng khi đánh giá đơn hàng đã giao (1 lần/đơn)."
        ],
        table: {
          headers: ["Hạng thành viên", "Mức chi tiêu tích lũy", "Hệ số tích điểm", "Đặc quyền tiêu biểu"],
          rows: [
            ["BRONZE (Đồng)", "0 đ – dưới 1.000.000 đ", "x1.0", "Tích điểm tiêu chuẩn, voucher chào mừng"],
            ["SILVER (Bạc)", "Từ 1.000.000 đ", "x1.2", "Ưu đãi freeship xe lạnh định kỳ"],
            ["GOLD (Vàng)", "Từ 3.000.000 đ", "x1.5", "Ưu tiên xuất kho nhanh 2 giờ, gói đổi voucher hạng Vàng"],
            ["DIAMOND (Kim Cương)", "Từ 7.000.000 đ", "x2.0", "Freeship xe lạnh đặc quyền, hỗ trợ CSKH ưu tiên 24/7"]
          ],
        },
      },
      {
        heading: "5. Kênh hỗ trợ khách hàng",
        bullets: [
          "Hotline chăm sóc khách hàng (07:00 – 21:00): 1900 888 666 | Email: support@agritrace.vn.",
          "Trong mỗi đơn hàng, khách có thể trao đổi trực tiếp với Nhà vườn (Shop), Tài xế giao hàng hoặc CSKH AgriTrace, và có nút Báo cáo đoạn chat nếu cần Admin can thiệp."
        ],
      },
    ],
  },
  {
    filename: "02_INTERNAL_Farmer_QuyTrinh_NongTrai_Va_LoThuHoach.docx",
    title: "AGRITRACE AI — SỔ TAY NGHIỆP VỤ NHÀ VƯỜN (FARMER)",
    subtitle: "Phân loại: INTERNAL (allowExternalProcessing=true) | Vai trò được phép: FARMER, ADMIN.",
    sections: [
      {
        heading: "1. Quản lý Hồ sơ Nông trại & Quy trình duyệt lại",
        bullets: [
          "Nhà vườn quản lý thông tin cá nhân và hồ sơ trang trại (kèm tối thiểu 2 ảnh thực tế nông trại) tại /dashboard/farmer.",
          "Khi chỉnh sửa thông tin quan trọng của trang trại đã duyệt (tên nông trại, địa chỉ, diện tích, ảnh chứng minh), trạng thái trang trại sẽ chuyển về chờ Admin duyệt lại nhằm đảm bảo tính xác thực nguồn gốc.",
          "Mỗi nhà vườn chỉ được xem và thao tác trên dữ liệu trang trại, mùa vụ, lô thu hoạch và đánh giá thuộc quyền sở hữu của chính mình (phân quyền dữ liệu chủ vườn)."
        ],
      },
      {
        heading: "2. Quản lý Chứng nhận VietGAP / GlobalGAP / Organic & Gia hạn",
        bullets: [
          "Chứng nhận mới tạo cần tải ảnh minh chứng và số chứng nhận để Admin phê duyệt trước khi hiển thị công khai trên mã QR truy xuất.",
          "Hệ thống chạy Cron Job tự động 24/7 quét các chứng nhận sắp hết hạn và gửi email cảnh báo tới địa chỉ alert_email của nhà vườn.",
          "Khi chứng nhận sắp hết hạn, nhà vườn gửi yêu cầu gia hạn (số chứng nhận mới, ngày hết hạn mới, ảnh chứng từ mới) ngay trên tab Chứng nhận để Admin phê duyệt."
        ],
      },
      {
        heading: "3. Nhật ký canh tác & Lô thu hoạch 3 giai đoạn",
        bullets: [
          "Tab Nhật ký canh tác tách thành 2 sub-tab: Đang canh tác và Đã hoàn thành. Khi thêm nhật ký mới, cây trồng/lô canh tác được khóa chọn đúng đối tượng để tránh ghi nhầm nhật ký.",
          "Vòng đời lô thu hoạch gồm 3 giai đoạn rõ ràng: (1) Duyệt xuất kho từ vườn → (2) Đang vận chuyển tới kho (sau khi Distributor xác nhận nhận hàng / đã giao đến kho) → (3) Đã nhập kho (sau khi Thủ kho xác nhận phiếu nhập kho).",
          "Nhà vườn có thể in nhãn mã QR lô thu hoạch trực tiếp từ màn hình quản lý lô để dán lên thùng hàng trước khi bàn giao cho tài xế."
        ],
      },
      {
        heading: "4. Quản lý Tồn kho Nhà vườn, Giảm giá cận hạn & Xử lý biên bản lỗi nhập kho",
        bullets: [
          "Tab Tồn kho tách rõ 2 nhóm: tab Đang Giữ Kiểm Dịch (hàng hết hạn/đang giữ kiểm dịch, không tính vào tồn khả dụng bán) và tab Hàng Khả Dụng.",
          "Ngưỡng cảnh báo cận hạn thống nhất là 10 ngày trước HSD. Trên tab Hàng Khả Dụng, nhà vườn có thể bật công tắc Giảm giá tự động cận hạn (auto_expiry_discount_enabled) để hệ thống tự áp % ưu đãi đẩy hàng trước khi hỏng.",
          "Nếu Thủ kho ghi nhận số lượng hư hỏng/dập nát (damaged_kg) khi nhập kho kèm ảnh chứng cứ qua email, nhà vườn có quyền vào hệ thống để Xác nhận (Ack) hoặc Khiếu nại (Dispute) 2 chiều đối với biên bản lỗi nhập kho đó."
        ],
      },
    ],
  },
  {
    filename: "03_INTERNAL_Warehouse_QuyTrinh_DaKho_FEFO_Va_IoT.docx",
    title: "AGRITRACE AI — QUY TRÌNH VẬN HÀNH ĐA KHO, FEFO & GIÁM SÁT IoT (WAREHOUSE)",
    subtitle: "Phân loại: INTERNAL (allowExternalProcessing=true) | Vai trò được phép: WAREHOUSE, ADMIN.",
    sections: [
      {
        heading: "1. Kiến trúc mạng lưới Đa kho, Phân khu (Zone) & Phân quyền RBAC kho",
        bullets: [
          "AgriTrace vận hành mạng lưới nhiều kho lạnh theo khu vực/tỉnh thành (warehouses), bên trong mỗi kho chia thành các Phân khu (warehouse_zones) và Vị trí lưu trữ (storage_locations) với nhiệt độ và độ ẩm mục tiêu riêng.",
          "Nhân sự kho được phân quyền chi tiết theo từng kho qua WarehouseUserAssignment gồm 3 cấp: MANAGER (quản lý toàn kho & phân quyền), OPERATOR (lập phiếu nhập/xuất/chuyển kho, ghi nhận IoT), và VIEWER (chỉ xem sơ đồ nhiệt và báo cáo, không được sửa dữ liệu).",
          "Hàng đợi thao tác (Ops Queue) hiển thị các lô thu hoạch đang vận chuyển tới đúng kho đích (target warehouse routing) để thủ kho xác nhận nhập kho 1 chạm."
        ],
      },
      {
        heading: "2. Quy trình Nhập kho (Inbound) & Biên bản lỗi hàng hỏng 2 chiều",
        bullets: [
          "Khi nhận lô hàng từ tài xế/nhà vườn, thủ kho kiểm tra sức chứa vị trí đích, nhập khối lượng đạt chuẩn và khối lượng hư hỏng (damaged_kg nếu có).",
          "Nếu phát sinh hàng lỗi/dập nát, thủ kho đính kèm ảnh chứng cứ và in phiếu lỗi nhập kho; hệ thống tự động gửi email CID kèm ảnh tới Farmer để Farmer xác nhận hoặc khiếu nại 2 chiều.",
          "Chỉ khối lượng đạt chuẩn được cộng vào tồn kho khả dụng (wh_stock_balances) và tự động đồng bộ lên storefront."
        ],
      },
      {
        heading: "3. Xuất kho FEFO theo địa lý, Giữ chỗ tồn kho & Chuyển kho / Tiêu hủy",
        bullets: [
          "Hệ thống áp dụng thuật toán Geo-aware FEFO (First-Expired, First-Out): ưu tiên kho gần khu vực giao hàng và bắt buộc xuất lô có hạn sử dụng gần nhất còn đạt chuẩn trước.",
          "Khi khách tạo đơn, hệ thống tạo bản ghi giữ chỗ tồn kho (wh_reservations) dùng advisory lock để tránh bán quá tồn kho thực tế.",
          "Khi bàn giao xuất kho cho Distributor hoặc từ chối đơn do thiếu hàng, WarehouseCustomerOrderSyncService tự động đồng bộ trạng thái đơn hàng của khách, gửi Gmail thông báo và đẩy đơn vào hàng đợi lấy hàng (pickup shipments) cho Distributor.",
          "Các lô quá hạn hoặc không đạt chất lượng phải lập phiếu Trả hàng (Return) hoặc Tiêu hủy (Disposal) kèm lý do để loại khỏi tồn kho khả dụng."
        ],
      },
      {
        heading: "4. Giám sát cảm biến IoT 3 tầng & Cảnh báo Telegram",
        table: {
          headers: ["Tầng giám sát", "Cơ chế ghi nhận", "Ngưỡng cảnh báo mặc định", "Kênh cảnh báo"],
          rows: [
            ["Kho (Warehouse)", "Cảm biến thật hoặc nhập chỉ số thủ công qua QR", "Nhiệt độ vượt ngưỡng mục tiêu (ví dụ > 10°C)", "Bảng Risk Alerts + Telegram"],
            ["Phân khu (Zone)", "Quét mã QR tầng Zone nhập/đọc nhiệt độ & độ ẩm", "Lệch dải nhiệt độ/độ ẩm chuẩn của Zone", "Bảng Risk Alerts + Telegram"],
            ["Vị trí (Location)", "Cảm biến gắn kệ/ô lạnh & heatmap trực quan", "Vượt tải trọng tấn hoặc quá nhiệt kéo dài", "Cảnh báo đỏ trên Heatmap kho"]
          ],
        },
      },
    ],
  },
  {
    filename: "04_INTERNAL_Distributor_QuyTrinh_VanChuyen_Va_POD.docx",
    title: "AGRITRACE AI — QUY TRÌNH VẬN CHUYỂN, POD & CHAT REALTIME (DISTRIBUTOR)",
    subtitle: "Phân loại: INTERNAL (allowExternalProcessing=true) | Vai trò được phép: DISTRIBUTOR, ADMIN.",
    sections: [
      {
        heading: "1. Hai luồng vận chuyển chính của Nhà phân phối / Tài xế",
        bullets: [
          "Luồng 1 — Gom hàng từ Nông trại về Kho (/dashboard/distributor/receive): nhận chuyến lấy lô thu hoạch đã được duyệt xuất từ vườn, quét QR xác nhận nhận hàng và bàn giao tới kho đích (cập nhật trạng thái 'Đã giao đến kho' để Thủ kho nhập kho).",
          "Luồng 2 — Giao đơn hàng từ Kho đến Khách hàng (/dashboard/distributor/orders): nhận đơn từ hàng đợi pickup shipments sau khi kho xuất FEFO, duy trì nhiệt độ xe lạnh 2°C – 5°C suốt tuyến."
        ],
      },
      {
        heading: "2. Cập nhật GPS hành trình, Ảnh POD & Xác nhận thu hộ COD",
        bullets: [
          "Tài xế cập nhật từng mốc trạng thái vận chuyển kèm tọa độ GPS (shipment_tracking_events) để khách hàng và Admin theo dõi hành trình trực tiếp.",
          "Khi giao hàng thành công, tài xế chụp Ảnh bằng chứng giao hàng (POD — Proof of Delivery) được nén WebP tối ưu dung lượng; ảnh POD hiển thị đồng bộ trên màn hình Đơn mua của Khách hàng và trang quản trị Admin.",
          "Với đơn thanh toán COD, tài xế bắt buộc xác nhận đã thu đủ tiền mặt từ khách ngay trên chuyến giao. Hệ thống không hỗ trợ chuyển khoản ngân hàng thủ công ngoài luồng PayOS VietQR và COD."
        ],
      },
      {
        heading: "3. Kênh Chat vận chuyển thời gian thực (WebSocket STOMP)",
        bullets: [
          "Mỗi mã chuyến (shipmentCode) có khung chat trực tiếp chạy qua WebSocket STOMP (/ws/distributor) hỗ trợ chống gửi trùng (clientMessageId idempotency), giới hạn tốc độ (rate limit), hiển thị trạng thái đang nhập (typing), xác nhận đã đọc (read receipts) và badge chưa đọc qua SSE.",
          "Tài xế có thể trao đổi trực tiếp với Khách hàng (hẹn giờ giao, xác nhận địa chỉ), Thủ kho (xác nhận bàn giao hàng) và Admin (xử lý sự cố dọc đường) trong hộp thư /dashboard/distributor/messages."
        ],
      },
    ],
  },
  {
    filename: "05_INTERNAL_Admin_QuanTri_HeThong_Va_KiemDuyet.docx",
    title: "AGRITRACE AI — CẨM NANG QUẢN TRỊ HỆ THỐNG, KIỂM DUYỆT & KHO TRI THỨC AI (ADMIN)",
    subtitle: "Phân loại: INTERNAL (allowExternalProcessing=true) | Vai trò được phép: ADMIN.",
    sections: [
      {
        heading: "1. Kiểm duyệt Đối tác, Nông trại, Chứng nhận & Tài khoản",
        bullets: [
          "Admin xét duyệt yêu cầu đăng ký vai trò đối tác (FARMER, WAREHOUSE, DISTRIBUTOR), duyệt hồ sơ nông trại mới hoặc chỉnh sửa lại, và duyệt/từ chối chứng nhận VietGAP/GlobalGAP/Organic (bắt buộc nhập lý do khi từ chối).",
          "Quản lý trạng thái tài khoản: phân biệt rõ tài khoản bị Admin khóa (admin_locked) với tài khoản người dùng tự khóa (self_locked — người dùng có thể tự mở bằng mật khẩu hiện tại)."
        ],
      },
      {
        heading: "2. Quản trị Chiến dịch, Voucher, AgriClub & Xử lý tranh chấp",
        bullets: [
          "Tạo và bật/tắt chiến dịch khuyến mãi theo mùa vụ; giá giảm được tự động áp dụng đồng bộ trên Storefront, Giỏ hàng và Chatbot AI.",
          "Quản lý danh mục gói đổi điểm thưởng AgriClub (LoyaltyReward) và mã Voucher công khai/hạng thành viên.",
          "Giám sát Không gian chat vận chuyển chung (AdminTransportChatPanel) và xử lý các đoạn chat bị báo cáo hoặc yêu cầu khiếu nại đổi trả/hoàn tiền."
        ],
      },
      {
        heading: "3. Quản trị Kho Tri Thức AI (RAG) & Ma trận phân quyền",
        bullets: [
          "Truy cập /dashboard/admin/knowledge để tải lên tài liệu PDF, DOCX, TXT (tối đa 6 MB, tự động kiểm tra magic bytes, chống macro và XXE).",
          "Vòng đời kiểm duyệt tài liệu: DRAFT → IN_REVIEW → APPROVED → PUBLISHED (sau khi background indexing job hoàn tất) → ARCHIVED (ngay lập tức gỡ khỏi kết quả truy xuất bằng cách tăng knowledge_revisions).",
          "Phân loại nhạy cảm: PUBLIC (khách vãng lai & mọi role), INTERNAL (chỉ role được chọn; bật allowExternalProcessing nếu cho phép gửi Gemini Embedding), RESTRICTED (chỉ role được chọn; tuyệt đối không gửi sang Gemini).",
          "Sử dụng nút Đồng bộ repo để tự động cập nhật file tri thức trong mã nguồn theo SHA-256 checksum, và dùng endpoint POST /api/v1/admin/knowledge/retrieval-debug (hỗ trợ simulateRoles) cùng khung RAG Diagnostics (Admin) trên chatbot để kiểm tra độ chính xác và xác nhận 0 rò rỉ quyền.",
          "Khi cần rollback khẩn cấp chatbot về luồng cũ mà không xóa dữ liệu RAG: đặt RAG_CHAT_MODE=off hoặc RAG_CHAT_ENABLED=false ở frontend."
        ],
      },
    ],
  },
  {
    filename: "06_RESTRICTED_Admin_ChinhSach_BaoMat_Va_VanHanh_NoiBo.docx",
    title: "AGRITRACE AI — CHÍNH SÁCH BẢO MẬT HẠ TẦNG & VẬN HÀNH HẠN CHẾ (RESTRICTED)",
    subtitle: "Phân loại: RESTRICTED (allowExternalProcessing=false) | Vai trò được phép: ADMIN | KHÔNG GỬI QUA GEMINI.",
    sections: [
      {
        heading: "1. Quy định bảo vệ khóa bí mật & Thông tin định danh (PII)",
        bullets: [
          "Mọi khóa bí mật (JWT_SECRET, GEMINI_API_KEY, PAYOS_CHECKSUM_KEY, MAIL_PASSWORD, mật khẩu Supabase PostgreSQL) chỉ được lưu trong file .env không commit lên Git và phải xoay vòng định kỳ 90 ngày hoặc ngay khi nghi ngờ lộ lọt.",
          "Nhật ký truy xuất RAG (rag.knowledge_retrieval_audits) chỉ lưu mã băm SHA-256 của câu hỏi (query_fingerprint) và email đã che (a***@domain), không lưu thô câu hỏi chứa PII nhạy cảm."
        ],
      },
      {
        heading: "2. Chính sách xử lý tài liệu RESTRICTED trên hệ thống AI",
        bullets: [
          "Tài liệu phân loại RESTRICTED tuyệt đối không được gửi sang bất kỳ dịch vụ embedding hoặc LLM bên ngoài nào (bao gồm Gemini API).",
          "EmbeddingPolicyRouter ở Backend chặn lập chỉ mục tài liệu RESTRICTED cho tới khi hạ tầng Local Embedding được kích hoạt; GenerationPolicyRouter ở Next.js chặn gửi ngữ cảnh RESTRICTED ra Gemini và chỉ trả trích xuất an toàn nội bộ."
        ],
      },
      {
        heading: "3. Quy trình ứng phó sự cố bảo mật & Rollback",
        bullets: [
          "Nếu phát hiện bất thường phân quyền hoặc độ trễ P90 > 5 giây: (1) Đặt RAG_CHAT_MODE=off để đưa chatbot về chế độ Live API an toàn ngay lập tức; (2) Lưu trữ (ARCHIVE) tài liệu nghi vấn để tăng knowledge_revisions và vô hiệu cache ngay lập tức; (3) Kiểm tra rag.knowledge_retrieval_audits để truy vết."
        ],
      },
    ],
  },
];

const outDir = path.resolve("docs/rag/knowledge-base-docx");
fs.mkdirSync(outDir, { recursive: true });

for (const doc of DOCUMENTS) {
  const buf = buildDocxBuffer(doc);
  const target = path.join(outDir, doc.filename);
  fs.writeFileSync(target, buf);
  console.log(`Generated ${doc.filename} (${buf.length} bytes)`);
}
