# Danh mục kiểm thử UAT và nghiệm thu hệ thống AgriTrace AI

> **Mục đích:** Tài liệu hướng dẫn kiểm thử người dùng cuối (UAT), kiểm thử nghiệp vụ, regression test thủ công và báo cáo kết quả nghiệm thu.
>
> **Phạm vi:** Toàn bộ chức năng web: public site, tài khoản, thương mại điện tử, truy xuất QR, Farmer, Warehouse, Distributor, Admin, notification và realtime.
>
> **Nguyên tắc:** Mỗi test case cần được chạy trong môi trường có dữ liệu kiểm thử, ghi nhận người thực hiện, ngày chạy, kết quả, bằng chứng và ticket lỗi nếu thất bại.

---

## 1. Hướng dẫn sử dụng tài liệu

### 1.1. Ý nghĩa trạng thái test case

| Trạng thái | Ý nghĩa |
|---|---|
| Not Run | Chưa thực hiện kiểm thử. |
| Passed | Kết quả thực tế trùng với kết quả mong đợi. |
| Failed | Kết quả khác mong đợi; cần ghi bug/ticket/evidence. |
| Blocked | Không thể chạy do môi trường, quyền, dữ liệu hoặc dịch vụ phụ thuộc. |
| Retest | Đã có bản sửa và đang chạy lại. |
| Skipped | Không áp dụng cho release/môi trường này, cần có lý do. |

### 1.2. Mẫu ghi nhận một lần chạy

| Trường | Giá trị cần điền |
|---|---|
| Test case ID | Mã test case trong tài liệu. |
| Môi trường | Local, Dev, Staging hoặc UAT. |
| Người chạy | Họ tên/tài khoản QA hoặc nghiệp vụ. |
| Thời gian chạy | Ngày, giờ và múi giờ. |
| Build/commit | Phiên bản frontend/backend đang kiểm. |
| Dữ liệu test | Mã user, order, batch, shipment, QR liên quan. |
| Kết quả | Passed/Failed/Blocked/Retest/Skipped. |
| Evidence | Ảnh, video, log, request ID, link ticket. |
| Ghi chú | Bất kỳ khác biệt hoặc rủi ro nào phát hiện. |

### 1.3. Quy tắc ghi lỗi

- Một lỗi phải mô tả rõ bước tái hiện, kết quả thực tế, kết quả mong đợi và dữ liệu test.
- Không đính kèm password, JWT, refresh token hoặc dữ liệu cá nhân nhạy cảm vào ticket.
- Nếu lỗi liên quan phân quyền, ghi role, actor và object code nhưng che dữ liệu không cần thiết.
- Nếu lỗi realtime, ghi thời gian, trạng thái mạng, tab/trình duyệt và sự kiện trước/sau reconnect.
- Nếu lỗi payment, dùng mã giao dịch test/sandbox; không đưa dữ liệu thanh toán thật vào báo cáo.

---

## 2. Chuẩn bị môi trường và dữ liệu UAT

### 2.1. Tài khoản đề xuất

| Ký hiệu | Vai trò | Mục đích kiểm thử |
|---|---|---|
| UAT_ADMIN_01 | Admin | Quản trị tổng quát, phân công, verification. |
| UAT_ADMIN_02 | Admin | Kiểm thử unread chat độc lập và nhiều tab. |
| UAT_CUSTOMER_01 | Customer | Mua hàng, thanh toán, voucher, review. |
| UAT_CUSTOMER_02 | Customer | Kiểm ownership và dữ liệu khách khác. |
| UAT_FARMER_01 | Farmer | Quản lý farm/batch/log/certificate. |
| UAT_FARMER_02 | Farmer | Kiểm không truy cập farm/batch của người khác. |
| UAT_WAREHOUSE_01 | Warehouse Staff | Nhập/xuất, tồn, chứng từ tại kho A. |
| UAT_WAREHOUSE_02 | Warehouse Staff | Kiểm không truy cập kho A nếu chỉ có kho B. |
| UAT_DIST_01 | Distributor | Shipment được phân công A, chat/tracking/receipt. |
| UAT_DIST_02 | Distributor | Shipment được phân công B, kiểm access denial. |
| UAT_GUEST | Không đăng nhập | Kiểm các màn public và API protected. |

### 2.2. Dữ liệu nghiệp vụ đề xuất

| Ký hiệu | Mô tả |
|---|---|
| PROD_ACTIVE_01 | Product đang kinh doanh, có giá và tồn. |
| PROD_INACTIVE_01 | Product tạm ngưng/không mua được. |
| BATCH_ACTIVE_01 | Batch của Farmer 01 có log và dữ liệu truy xuất. |
| BATCH_OTHER_01 | Batch của Farmer 02. |
| WH_A | Kho mà Warehouse 01 có quyền. |
| WH_B | Kho mà Warehouse 02 có quyền. |
| LOT_FEFO_OLD | Lot có hạn dùng gần hơn. |
| LOT_FEFO_NEW | Lot cùng product có hạn dùng xa hơn. |
| ORDER_NEW_01 | Order mới của Customer 01. |
| ORDER_OTHER_01 | Order của Customer 02. |
| SHIP_PREP_A | Shipment PREPARING gán Distributor 01. |
| SHIP_TRANSIT_A | Shipment IN_TRANSIT gán Distributor 01. |
| SHIP_DELIVERED_A | Shipment DELIVERED chờ receipt. |
| SHIP_OTHER_B | Shipment gán Distributor 02. |
| SHIP_UNASSIGNED | Shipment chưa gán Distributor. |
| QR_VALID_A | QR hợp lệ thuộc shipment A. |
| QR_EXPIRED | QR hết hạn hoặc bị thu hồi. |
| VOUCHER_VALID | Voucher còn hạn và đủ điều kiện. |
| VOUCHER_EXPIRED | Voucher hết hạn. |
| VOUCHER_MIN | Voucher chưa đạt giá trị đơn tối thiểu. |

### 2.3. Thiết bị và trình duyệt

- Tối thiểu hai trình duyệt hoặc hai profile browser để kiểm đa user/đa tab.
- Một thiết bị mobile hoặc emulation để kiểm layout checkout, QR và field thao tác.
- DevTools/network throttling để mô phỏng mất mạng, chậm mạng và reconnect.
- Camera/QR scanner thật hoặc QR test image để kiểm luồng scan.
- Môi trường payment sandbox nếu test thanh toán trực tuyến.
- Database/migration đã sẵn sàng; backend healthcheck xanh trước khi chạy UAT.

---

## 3. Test suite xác thực và phân quyền

### TC-AUTH-001 — Mở trang công khai khi chưa đăng nhập

| Nội dung | Chi tiết |
|---|---|
| Mục tiêu | Bảo đảm Guest truy cập được đúng các route công khai. |
| Tiền điều kiện | Đăng xuất hoàn toàn, không còn token hợp lệ trong browser. |
| Bước thực hiện | 1) Mở trang chủ. 2) Mở products. 3) Mở blog/FAQ/traceability public. |
| Kết quả mong đợi | Nội dung công khai hiển thị; không tự chuyển sang dashboard; không lộ thông tin cá nhân/admin. |
| Evidence | Screenshot các route và Network response không có dữ liệu protected. |

### TC-AUTH-002 — Truy cập route protected khi chưa đăng nhập

| Nội dung | Chi tiết |
|---|---|
| Mục tiêu | Ngăn Guest vào dashboard hoặc API protected. |
| Bước thực hiện | 1) Dán trực tiếp URL dashboard. 2) Gọi API protected không bearer token. |
| Kết quả mong đợi | UI chuyển login hoặc báo không có quyền; API trả `401`/response chuẩn. |
| Không đạt nếu | Trang dashboard hoặc dữ liệu shipment/order hiển thị cho Guest. |

### TC-AUTH-003 — Đăng ký với dữ liệu hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_GUEST |
| Bước thực hiện | 1) Mở register. 2) Nhập email mới và password đạt rule. 3) Submit. |
| Kết quả mong đợi | Tài khoản tạo thành công hoặc xuất hiện bước xác minh theo cấu hình. |
| Kiểm tra thêm | Password không hiển thị trong response/log UI; email được chuẩn hóa theo rule. |

### TC-AUTH-004 — Đăng ký trùng email

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng email của UAT_CUSTOMER_01 để đăng ký mới. |
| Kết quả mong đợi | Request bị từ chối bằng thông báo thân thiện; không tạo user trùng. |
| Kiểm tra thêm | Không tiết lộ thông tin không cần thiết về tài khoản có sẵn. |

### TC-AUTH-005 — Validation biểu mẫu đăng ký

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu biên | Email sai format, password ngắn, confirm password khác, field bắt buộc rỗng. |
| Kết quả mong đợi | Frontend báo lỗi sớm; backend vẫn từ chối nếu bypass frontend. |
| Không đạt nếu | Tạo được tài khoản với dữ liệu không hợp lệ. |

### TC-AUTH-006 — Đăng nhập thành công theo role

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Lần lượt đăng nhập bằng Customer, Farmer, Warehouse, Distributor, Admin. |
| Kết quả mong đợi | Profile/role đúng; điều hướng và menu phù hợp role. |
| Kiểm tra thêm | Không thấy menu đặc quyền của role khác khi không có quyền. |

### TC-AUTH-007 — Đăng nhập sai password

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng email hợp lệ với password sai. |
| Kết quả mong đợi | Không cấp token/phiên; hiển thị lỗi đăng nhập chung phù hợp. |
| Không đạt nếu | Vẫn vào dashboard hoặc lỗi tiết lộ password/hash/stack trace. |

### TC-AUTH-008 — Tài khoản bị khóa

| Nội dung | Chi tiết |
|---|---|
| Tiền điều kiện | Admin khóa một user test. |
| Bước thực hiện | User đó cố login và dùng token cũ nếu có. |
| Kết quả mong đợi | Login mới bị từ chối; hành vi token cũ tuân theo chính sách vô hiệu hóa. |

### TC-AUTH-009 — Token hết hạn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng token expired gọi API protected hoặc chờ token hết hạn. |
| Kết quả mong đợi | API trả `401`; frontend không giữ state protected như thể còn login. |

### TC-AUTH-010 — Logout dọn state nhạy cảm

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Login Distributor/Admin, mở Inbox/chat, sau đó logout. |
| Kết quả mong đợi | Token/cache/unread/socket bị dọn; login user khác không thấy tin cũ. |
| Kiểm tra thêm | Network không còn WS/SSE subscription thuộc user trước. |

### TC-AUTH-011 — Customer không xem order Customer khác

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_CUSTOMER_01 |
| Bước thực hiện | Dán URL/call API dùng `ORDER_OTHER_01`. |
| Kết quả mong đợi | `403` hoặc `404` theo chính sách; không có order detail bị lộ. |

### TC-AUTH-012 — Farmer không xem batch Farmer khác

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_FARMER_01 |
| Bước thực hiện | Mở/call API `BATCH_OTHER_01`. |
| Kết quả mong đợi | Backend chặn ownership; UI không render dữ liệu. |

### TC-AUTH-013 — Warehouse access theo kho

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_WAREHOUSE_01 |
| Bước thực hiện | Mở kho `WH_B` hoặc gọi endpoint thao tác kho B. |
| Kết quả mong đợi | Access denied; kho A vẫn hoạt động bình thường. |

### TC-AUTH-014 — Distributor access theo assignment

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_DIST_01 |
| Bước thực hiện | Mở `SHIP_OTHER_B` bằng URL/call API. |
| Kết quả mong đợi | Không xem/sửa/tracking/chat/receipt shipment B. |

### TC-AUTH-015 — Admin action audit

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Admin đổi trạng thái user hoặc assignment shipment. |
| Kết quả mong đợi | Action thành công theo quyền và có dấu vết audit/log phù hợp. |
| Không đạt nếu | Action nhạy cảm không xác định được actor/thời gian. |

---

## 4. Test suite catalog, product và wishlist

### TC-CAT-001 — Danh sách sản phẩm active

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở products với Guest và Customer. |
| Kết quả mong đợi | Chỉ product active/public hiển thị; tên, giá, ảnh và category không vỡ layout. |

### TC-CAT-002 — Product inactive không mua được

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `PROD_INACTIVE_01` |
| Bước thực hiện | Mở URL product cũ, thử thêm giỏ và gọi API trực tiếp. |
| Kết quả mong đợi | Không cho mua; backend không tạo cart/order item không hợp lệ. |

### TC-CAT-003 — Tìm kiếm theo tên sản phẩm

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhập từ khóa khớp product và từ khóa không khớp. |
| Kết quả mong đợi | Kết quả đúng; không có kết quả có empty state dễ hiểu. |

### TC-CAT-004 — Tìm kiếm khoảng trắng và ký tự đặc biệt

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tìm chuỗi rỗng, nhiều space, emoji, ký tự SQL/XSS thông thường. |
| Kết quả mong đợi | Không crash, không lộ lỗi DB, query được xử lý an toàn. |

### TC-CAT-005 — Lọc category

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chọn từng category, đổi filter liên tiếp, refresh page. |
| Kết quả mong đợi | Kết quả filter đúng; URL/state đồng bộ theo thiết kế. |

### TC-CAT-006 — Hiển thị ảnh lỗi

| Nội dung | Chi tiết |
|---|---|
| Tiền điều kiện | Có product với image URL không tải được ở môi trường test. |
| Kết quả mong đợi | UI fallback hợp lý, không phá danh sách/chi tiết product. |

### TC-CAT-007 — Thêm wishlist

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_CUSTOMER_01 |
| Bước thực hiện | Chọn product active, toggle wishlist, mở khu vực wishlist. |
| Kết quả mong đợi | Product xuất hiện chính xác một lần. |

### TC-CAT-008 — Toggle wishlist nhiều lần

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhấn nhanh toggle nhiều lần hoặc refresh giữa các lần. |
| Kết quả mong đợi | Không tạo duplicate; trạng thái cuối nhất quán giữa UI/server. |

### TC-CAT-009 — Wishlist của user khác

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | UAT_CUSTOMER_01 thử gọi endpoint/ID wishlist của Customer 02. |
| Kết quả mong đợi | Bị từ chối, không lộ danh sách quan tâm của user khác. |

---

## 5. Test suite cart, checkout, voucher và payment

### TC-ORD-001 — Thêm product vào giỏ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `PROD_ACTIVE_01` |
| Bước thực hiện | Chọn quantity 1, thêm giỏ, mở cart. |
| Kết quả mong đợi | Item, quantity, giá tạm tính và tổng hiển thị đúng. |

### TC-ORD-002 — Quantity bằng 0 hoặc âm

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhập 0/-1 qua UI hoặc chỉnh payload API. |
| Kết quả mong đợi | Client và server đều từ chối; cart không chứa quantity không hợp lệ. |

### TC-ORD-003 — Quantity vượt giới hạn/tồn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhập quantity lớn hơn số có thể mua. |
| Kết quả mong đợi | Báo lỗi phù hợp; checkout không tạo reservation vượt tồn. |

### TC-ORD-004 — Cập nhật và xóa cart item

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tăng quantity, giảm quantity, xóa item, refresh trang. |
| Kết quả mong đợi | Tổng tiền chính xác; item xóa không quay lại bất thường. |

### TC-ORD-005 — Thêm địa chỉ giao hàng

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Thêm địa chỉ đủ field, sau đó chọn làm mặc định. |
| Kết quả mong đợi | Địa chỉ hiển thị trong checkout; default chỉ có một theo policy. |

### TC-ORD-006 — Validation địa chỉ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu biên | Tên rỗng, phone sai, địa chỉ quá ngắn, field có script. |
| Kết quả mong đợi | Không lưu dữ liệu sai/unsafe; thông báo rõ field lỗi. |

### TC-ORD-007 — Voucher hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `VOUCHER_VALID` |
| Bước thực hiện | Cart đủ điều kiện, áp dụng voucher, vào checkout. |
| Kết quả mong đợi | Mức giảm đúng rule; tổng không âm; backend chốt lại khi tạo order. |

### TC-ORD-008 — Voucher hết hạn

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `VOUCHER_EXPIRED` |
| Bước thực hiện | Nhập/chọn voucher hết hạn. |
| Kết quả mong đợi | Từ chối rõ ràng; tổng tiền không bị giảm. |

### TC-ORD-009 — Voucher chưa đủ điều kiện đơn tối thiểu

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `VOUCHER_MIN` |
| Bước thực hiện | Dùng cart dưới ngưỡng min spend. |
| Kết quả mong đợi | Từ chối voucher và nêu lý do có thể hiểu được. |

### TC-ORD-010 — Client sửa giá trong request

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Sử dụng DevTools sửa price/totals trong request checkout. |
| Kết quả mong đợi | Backend bỏ qua giá client, tính lại từ nguồn hợp lệ. |
| Mức độ | Bảo mật bắt buộc. |

### TC-ORD-011 — Tạo order thành công

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Checkout với product, address, phương thức hợp lệ. |
| Kết quả mong đợi | Order code sinh ra; item, giá, voucher, địa chỉ snapshot theo đúng rule. |

### TC-ORD-012 — Checkout đồng thời vượt tồn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Hai user mua lượng hàng còn giới hạn cùng thời điểm. |
| Kết quả mong đợi | Chỉ request đáp ứng tồn được thành công; request còn lại báo hết/không đủ tồn. |

### TC-ORD-013 — Thanh toán sandbox thành công

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo payment link và thực hiện payment success sandbox. |
| Kết quả mong đợi | Backend nhận/xác minh kết quả; payment/order đổi state đúng một lần. |

### TC-ORD-014 — Hủy thanh toán tại provider

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở payment link rồi cancel/return. |
| Kết quả mong đợi | Order không bị đánh dấu paid; UI nêu bước tiếp theo theo policy. |

### TC-ORD-015 — Webhook payment lặp

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi lại cùng event webhook test. |
| Kết quả mong đợi | Không tạo hai payment, không cộng voucher/loyalty hai lần. |

### TC-ORD-016 — Customer xem order của chính mình

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở list và detail `ORDER_NEW_01`. |
| Kết quả mong đợi | Thông tin đúng; không có data order khác bị trộn. |

### TC-ORD-017 — Hủy order theo trạng thái

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Thử hủy order mới, order đã xuất kho và order đã giao. |
| Kết quả mong đợi | Chỉ trạng thái được policy cho phép mới hủy; các trường hợp khác hướng dẫn quy trình phù hợp. |

### TC-ORD-018 — Loyalty phát sinh sau order

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Hoàn tất order/payment thỏa điều kiện cộng điểm. |
| Kết quả mong đợi | Point transaction có source reference và chỉ sinh một lần. |

---

## 6. Test suite QR và truy xuất nguồn gốc

### TC-TRACE-001 — Mở traceability bằng QR hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | QR/batch public hợp lệ. |
| Bước thực hiện | Quét QR hoặc mở URL traceability. |
| Kết quả mong đợi | Hiển thị thông tin product/batch/farm/timeline theo phạm vi công bố. |

### TC-TRACE-002 — QR không tồn tại

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở QR code ngẫu nhiên không có dữ liệu. |
| Kết quả mong đợi | Trang lỗi/empty rõ ràng; không trả stack trace hoặc dữ liệu fallback sai. |

### TC-TRACE-003 — QR hết hạn/thu hồi

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `QR_EXPIRED` |
| Kết quả mong đợi | Có thông báo trạng thái mã; không cho xác nhận giao nhận bằng mã đó. |

### TC-TRACE-004 — Traceability không lộ dữ liệu nội bộ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Kiểm response/UI của QR public. |
| Kết quả mong đợi | Không có access token, email nhân viên, số phone không cần thiết, chat điều phối, tọa độ chính xác nhạy cảm. |

### TC-TRACE-005 — Timeline batch theo thứ tự thời gian

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở batch có nhiều log/timeline event. |
| Kết quả mong đợi | Event có thời điểm, thứ tự hiển thị nhất quán, nhãn diễn giải dễ hiểu. |

### TC-TRACE-006 — Chứng nhận hiển thị đúng hiệu lực

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | So sánh certificate valid, expired và pending. |
| Kết quả mong đợi | Chỉ status đã duyệt/còn hiệu lực được khẳng định là chứng nhận hợp lệ theo policy. |

---

## 7. Test suite Farmer

### TC-FARM-001 — Tạo farm hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_FARMER_01 |
| Bước thực hiện | Nhập tên, địa điểm, mô tả và dữ liệu bắt buộc. |
| Kết quả mong đợi | Farm tạo thành công, thuộc actor và xuất hiện trong danh sách. |

### TC-FARM-002 — Không tạo farm với dữ liệu thiếu

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Bỏ tên/mã/vị trí bắt buộc rồi submit. |
| Kết quả mong đợi | Frontend/backend validation; không có record nửa chừng. |

### TC-FARM-003 — Farmer chỉ sửa farm của mình

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_FARMER_01 |
| Bước thực hiện | Truy cập farm UAT_FARMER_02 qua URL/API. |
| Kết quả mong đợi | Access denied; không thể đọc/sửa/xóa. |

### TC-FARM-004 — Nộp hồ sơ verification

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chọn farm, đính link/tài liệu hợp lệ, submit. |
| Kết quả mong đợi | Hồ sơ có trạng thái pending và Admin xem được. |

### TC-FARM-005 — Admin yêu cầu bổ sung verification

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_ADMIN_01 |
| Bước thực hiện | Mở hồ sơ thiếu, chọn request changes, nhập lý do. |
| Kết quả mong đợi | Farmer nhận trạng thái/lý do và có thể resubmit theo rule. |

### TC-FARM-006 — Tạo batch với mã duy nhất

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo `BATCH_ACTIVE_01`, sau đó dùng lại batch code. |
| Kết quả mong đợi | Lần đầu thành công; lần sau bị từ chối unique. |

### TC-FARM-007 — Ghi nhật ký batch

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Thêm log hoạt động có ngày, loại, note và evidence. |
| Kết quả mong đợi | Log xuất hiện timeline; actor/thời gian đúng. |

### TC-FARM-008 — Validation thời gian log

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhập event time không hợp lệ hoặc vượt policy tương lai. |
| Kết quả mong đợi | Hệ thống từ chối/hiển thị warning theo rule đã chốt. |

### TC-FARM-009 — Chuyển trạng thái batch hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Đi theo các trạng thái được phép từ batch mới đến hoàn tất. |
| Kết quả mong đợi | Mỗi transition lưu được; timeline phản ánh rõ. |

### TC-FARM-010 — Chuyển trạng thái batch không hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Cố nhảy từ initial sang final hoặc đổi trạng thái batch đã đóng. |
| Kết quả mong đợi | Backend từ chối và không cập nhật dữ liệu. |

### TC-FARM-011 — Khai báo chứng nhận

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo certificate có số, ngày cấp, ngày hết hạn và evidence. |
| Kết quả mong đợi | Certificate lưu ở trạng thái đúng; date range được validate. |

### TC-FARM-012 — Certificate hết hạn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng certificate đã qua expiry. |
| Kết quả mong đợi | UI/report cảnh báo hết hạn; không hiển thị như hợp lệ public. |

---

## 8. Test suite Warehouse

### TC-WH-001 — Xem dashboard kho được cấp quyền

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_WAREHOUSE_01 |
| Bước thực hiện | Mở dashboard/kho `WH_A`. |
| Kết quả mong đợi | Xem đúng dữ liệu kho A, không lẫn kho B. |

### TC-WH-002 — Truy cập kho không được gán

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | UAT_WAREHOUSE_01 mở/call kho B. |
| Kết quả mong đợi | Bị từ chối ở backend, không chỉ ẩn frontend. |

### TC-WH-003 — Tạo inbound receipt

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chọn batch/lot, số lượng hợp lệ, kho/vị trí, submit. |
| Kết quả mong đợi | Receipt tạo; inventory tăng đúng; audit có reference. |

### TC-WH-004 — Inbound với quantity không hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu biên | 0, âm, decimal sai định dạng, vượt policy. |
| Kết quả mong đợi | Không tạo inbound/inventory invalid. |

### TC-WH-005 — Chuyển tồn giữa storage location

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Move một phần lot từ location A sang B. |
| Kết quả mong đợi | Tồn nguồn giảm, đích tăng, tổng lot không đổi. |

### TC-WH-006 — Không move vượt tồn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chuyển quantity lớn hơn available. |
| Kết quả mong đợi | Request bị từ chối; tồn không âm. |

### TC-WH-007 — Reservation khi checkout đồng thời

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Hai checkout tranh cùng lot tồn thấp. |
| Kết quả mong đợi | Reservation/available được lock/quản lý nhất quán; không oversell. |

### TC-WH-008 — Gợi ý FEFO

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `LOT_FEFO_OLD`, `LOT_FEFO_NEW` |
| Bước thực hiện | Tạo outbound cần quantity đủ trong cả hai lot. |
| Kết quả mong đợi | Lot expiry gần hơn được ưu tiên nếu không có rule chặn. |

### TC-WH-009 — Không xuất lot quarantine/expired

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Cố chọn lot đã cách ly/hết hạn để outbound. |
| Kết quả mong đợi | Không thể xuất cho đơn thường; UI giải thích trạng thái. |

### TC-WH-010 — Outbound receipt

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Xuất đúng lot/quantity cho order/shipment. |
| Kết quả mong đợi | Tồn giảm một lần; outbound reference đúng; order/shipment link tồn tại. |

### TC-WH-011 — Handover cho Distributor

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chọn `SHIP_PREP_A`, thực hiện handover với UAT_DIST_01. |
| Kết quả mong đợi | Cả kho và Distributor thấy evidence; Distributor có thể nhận tiếp. |

### TC-WH-012 — Handover sai Distributor

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | UAT_DIST_02 cố nhận shipment gán UAT_DIST_01. |
| Kết quả mong đợi | QR/API từ chối; không tạo handover/receipt sai. |

### TC-WH-013 — Monitoring reading hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi/nhập temperature/humidity trong range hợp lý. |
| Kết quả mong đợi | Reading hiển thị với timestamp/device/zone theo thiết kế. |

### TC-WH-014 — Monitoring reading bất thường

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi reading vượt ngưỡng rule. |
| Kết quả mong đợi | Alert/risk được tạo hoặc đánh dấu theo rule; không làm hệ thống crash. |

### TC-WH-015 — Đóng alert có lý do

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở alert, ghi action/decision, close. |
| Kết quả mong đợi | Alert history giữ actor/thời gian/lý do; không mất reading nguồn. |

---

## 9. Test suite Distributor và shipment

### TC-DIST-001 — Dashboard Distributor

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_DIST_01 |
| Bước thực hiện | Login và mở dashboard vận chuyển. |
| Kết quả mong đợi | Chỉ số phản ánh shipment được gán; không tính shipment Distributor 02. |

### TC-DIST-002 — Danh sách shipment theo assignment

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở shipments, tìm `SHIP_PREP_A`, thử tìm `SHIP_OTHER_B`. |
| Kết quả mong đợi | Chỉ shipment A có thể thấy; B không bị lộ qua search. |

### TC-DIST-003 — Chi tiết shipment hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở `SHIP_PREP_A`. |
| Kết quả mong đợi | Hiển thị route, hàng, driver, vehicle, ETA, status, tracking theo dữ liệu. |

### TC-DIST-004 — Shipment chưa gán Distributor

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `SHIP_UNASSIGNED` |
| Bước thực hiện | UAT_DIST_01 truy cập endpoint/detail/chat của shipment. |
| Kết quả mong đợi | Bị chặn; không tự nhận/chuyển state/gửi chat. |

### TC-DIST-005 — PREPARING sang IN_TRANSIT

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `SHIP_PREP_A` đã có handover hợp lệ nếu workflow yêu cầu. |
| Bước thực hiện | Distributor chọn bắt đầu vận chuyển. |
| Kết quả mong đợi | Status thành `IN_TRANSIT`, event/audit/notification đúng. |

### TC-DIST-006 — PREPARING nhảy sang DELIVERED

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi request transition trực tiếp. |
| Kết quả mong đợi | Backend từ chối; status không đổi. |

### TC-DIST-007 — IN_TRANSIT sang DELIVERED

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `SHIP_TRANSIT_A` |
| Bước thực hiện | Ghi nhận đến điểm giao. |
| Kết quả mong đợi | Status `DELIVERED`; vẫn yêu cầu receipt trước `RECEIVED` nếu policy đặt ra. |

### TC-DIST-008 — DELIVERED sang RECEIVED với biên nhận

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `SHIP_DELIVERED_A` |
| Bước thực hiện | Nhập receiverName, thời gian, note/QR/proof theo form. |
| Kết quả mong đợi | Receipt được lưu; status `RECEIVED`; actual arrival hiển thị đúng. |

### TC-DIST-009 — Receipt thiếu field bắt buộc

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Submit receipt thiếu receiver name hoặc thời gian. |
| Kết quả mong đợi | Validation trả lỗi; shipment không chuyển RECEIVED. |

### TC-DIST-010 — Shipment COMPLETED không đổi lại

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Với shipment RECEIVED, thử đổi về IN_TRANSIT/PREPARING. |
| Kết quả mong đợi | Bị từ chối; lịch sử không bị sửa. |

### TC-DIST-011 — Hủy shipment theo quyền

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Thử hủy ở PREPARING, IN_TRANSIT, DELIVERED bằng Distributor và Admin. |
| Kết quả mong đợi | Chỉ role/state được phép xử lý; lý do hủy được yêu cầu/lưu. |

### TC-DIST-012 — Tạo tracking event cơ bản

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Với `SHIP_TRANSIT_A`, thêm location, eventTime, note. |
| Kết quả mong đợi | Event xuất hiện timeline và không tự đổi state trái rule. |

### TC-DIST-013 — Tracking với GPS hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi latitude/longitude/accuracy đúng WGS84. |
| Kết quả mong đợi | Tọa độ được lưu/hiển thị theo quyền; accuracy được giữ nếu có. |

### TC-DIST-014 — Tracking GPS không hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu biên | Latitude > 90, longitude > 180, null/sai kiểu. |
| Kết quả mong đợi | Backend từ chối hoặc validation chuẩn; không crash. |

### TC-DIST-015 — Tracking nhiệt độ hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi nhiệt độ thực tế hợp lý cùng event time. |
| Kết quả mong đợi | Nhiệt độ mới nhất/timeline hiển thị đúng. |

### TC-DIST-016 — Tracking nhiệt độ bất thường

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi nhiệt độ vượt range logic hoặc vượt ngưỡng chuỗi lạnh. |
| Kết quả mong đợi | Giá trị vô lý bị validation; giá trị hợp lệ nhưng vượt ngưỡng tạo warning/alert theo rule. |

### TC-DIST-017 — Scan QR hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `QR_VALID_A` |
| Bước thực hiện | UAT_DIST_01 scan QR trên shipment A. |
| Kết quả mong đợi | QR xác thực đúng, hiển thị dữ liệu đối chiếu và cho receipt/handover theo state. |

### TC-DIST-018 — Scan QR hết hạn

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu | `QR_EXPIRED` |
| Kết quả mong đợi | QR không thể dùng để xác nhận; có lý do rõ. |

### TC-DIST-019 — Quét lại QR hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Quét/lưu cùng QR hai lần do người dùng double click/mạng retry. |
| Kết quả mong đợi | Không tạo hai receipt/handover; kết quả idempotent hoặc thông báo đã xử lý. |

### TC-DIST-020 — Báo chênh lệch số lượng

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhập actual quantity khác planned và chọn reason. |
| Kết quả mong đợi | Tạo case đối soát; planned không bị ghi đè; Admin/kho được thông báo. |

### TC-DIST-021 — Báo chênh lệch thiếu evidence

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo shortage trong policy bắt buộc ảnh nhưng không đính evidence. |
| Kết quả mong đợi | UI/backend yêu cầu evidence trước submit. |

### TC-DIST-022 — Lịch sử shipment

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở history, lọc completed/cancelled, tìm code. |
| Kết quả mong đợi | Chỉ shipment thuộc role/phạm vi hiển thị, sorting/filter đúng. |

---

## 10. Test suite chat điều phối, SSE và WebSocket

### TC-RT-001 — STOMP CONNECT với JWT hợp lệ

| Nội dung | Chi tiết |
|---|---|
| Actor | UAT_DIST_01/UAT_ADMIN_01 |
| Bước thực hiện | Login, mở portal có chat, quan sát WebSocket CONNECT. |
| Kết quả mong đợi | CONNECTED; principal gắn đúng actor; UI hiển thị Đã kết nối. |

### TC-RT-002 — STOMP CONNECT thiếu token

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mô phỏng CONNECT không header Authorization. |
| Kết quả mong đợi | Kết nối bị từ chối; không có subscription/message. |

### TC-RT-003 — STOMP CONNECT token sai/hết hạn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng JWT invalid/expired. |
| Kết quả mong đợi | Bị reject; không log nguyên token. |

### TC-RT-004 — Subscribe shipment được phân công

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | UAT_DIST_01 mở chat `SHIP_TRANSIT_A`. |
| Kết quả mong đợi | Subscribe kênh private shipment thành công; history tải được. |

### TC-RT-005 — Subscribe shipment của Distributor khác

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | UAT_DIST_01 cố subscribe/send `SHIP_OTHER_B`. |
| Kết quả mong đợi | Server từ chối; không nhận message/data. |

### TC-RT-006 — Gửi text hợp lệ qua WebSocket

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Distributor gửi message ngắn trong shipment A. |
| Kết quả mong đợi | Tin pending thành sent; Admin nhận ngay; DB/history có một tin. |

### TC-RT-007 — Nội dung chat toàn khoảng trắng

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Nhập nhiều space/newline và gửi. |
| Kết quả mong đợi | Client chặn; backend cũng validation nếu request bị bypass. |

### TC-RT-008 — Nội dung vượt giới hạn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi text > 2.000 ký tự hoặc giới hạn cấu hình. |
| Kết quả mong đợi | Từ chối rõ; không cắt ngầm làm sai nội dung nếu policy không cho phép. |

### TC-RT-009 — Sender nhận echo ở tab thứ hai

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Login Admin cùng tài khoản ở hai tab, gửi tin tab A. |
| Kết quả mong đợi | Tab B nhận echo/event, history đồng bộ, không duplicate. |

### TC-RT-010 — Dedupe theo message.id

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo tình huống history và socket cùng trả một message. |
| Kết quả mong đợi | UI chỉ có một bubble/tin cho `message.id`. |

### TC-RT-011 — REST fallback khi socket offline

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Ngắt WS nhưng giữ REST, gửi tin. |
| Kết quả mong đợi | REST fallback lưu tin thành công với clientMessageId; UI trạng thái đúng. |

### TC-RT-012 — STOMP rồi REST cùng clientMessageId

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mô phỏng STOMP đã tới server nhưng client timeout rồi REST retry cùng key. |
| Kết quả mong đợi | DB có đúng một tin; request sau trả tin đã tồn tại/kết quả idempotent. |

### TC-RT-013 — Transaction rollback không push chat

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mô phỏng lỗi DB/validation sau khi handler nhận send. |
| Kết quả mong đợi | Client không nhận success/echo giả; message không xuất hiện history. |

### TC-RT-014 — Inbox sắp xếp tin mới nhất

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Có hai conversation, gửi tin mới vào conversation cũ. |
| Kết quả mong đợi | Conversation đó lên đầu theo `lastMessageTime DESC`. |

### TC-RT-015 — Search Inbox theo shipment/order

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng `q` theo shipmentCode và orderCode. |
| Kết quả mong đợi | Kết quả thuộc đúng actor; query rỗng/không có kết quả xử lý rõ. |

### TC-RT-016 — Filter unreadOnly

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo một conversation unread và một read, bật filter. |
| Kết quả mong đợi | Chỉ unread conversation hiển thị. |

### TC-RT-017 — Mark read khi mở chat

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Admin gửi tin cho Distributor; Distributor mở đúng shipment. |
| Kết quả mong đợi | Những tin đến của Distributor được `readByMe=true`; unread giảm. |

### TC-RT-018 — Tin ở shipment đang mở không tăng unread

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Giữ chat shipment A mở, Admin gửi tin A. |
| Kết quả mong đợi | Tin append và mark read; badge tổng không tăng sau đồng bộ. |

### TC-RT-019 — Tin ở shipment khác tăng unread

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Distributor đang mở A; Admin gửi tin B. |
| Kết quả mong đợi | Chat A không bị trộn; Inbox B tăng unread và lên đầu. |

### TC-RT-020 — Read state đa Admin độc lập

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Distributor gửi tin; Admin 01 mở/read, Admin 02 chưa mở. |
| Kết quả mong đợi | Admin 01 hết unread; Admin 02 vẫn unread. |

### TC-RT-021 — Typing indicator

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Admin gõ trong chat A; quan sát Distributor. Sau 3 giây không gõ, quan sát lại. |
| Kết quả mong đợi | Chỉ báo gõ hiện ngắn hạn rồi tự mất; không tạo message DB. |

### TC-RT-022 — Typing không phá trạng thái send lỗi

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mô phỏng typing bị từ chối/rate limit trong khi có message pending. |
| Kết quả mong đợi | Pending message không bị đánh dấu failed chỉ vì typing error. |

### TC-RT-023 — Reconnect sau mất mạng

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Ngắt Network 10 giây rồi bật lại. |
| Kết quả mong đợi | UI báo mất/kết nối lại; tự reconnect theo cấu hình; history/inbox đồng bộ lại. |

### TC-RT-024 — Logout đóng WS và SSE

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở DevTools network, logout. |
| Kết quả mong đợi | Subscription/deactivate đóng; không còn event push vào console/UI. |

### TC-RT-025 — SSE notification cập nhật badge

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Distributor đang ở dashboard; Admin gửi message shipment khác. |
| Kết quả mong đợi | Event `NEW_MESSAGE` làm Inbox/badge cập nhật mà không cần refresh toàn trang. |

---

## 11. Test suite Admin, verification và nội dung

### TC-ADM-001 — Danh sách user có phân trang/tìm kiếm

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Admin tìm user, thay page/filter. |
| Kết quả mong đợi | Kết quả đúng query; không lộ hash/password. |

### TC-ADM-002 — Khóa/mở user

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Khóa user test, login thử, sau đó mở lại. |
| Kết quả mong đợi | State account thay đổi đúng; action có audit. |

### TC-ADM-003 — Đổi role trái quyền

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Role không đủ cao/actor không phải Admin call endpoint sửa role. |
| Kết quả mong đợi | Bị từ chối; user role không đổi. |

### TC-ADM-004 — Duyệt verification

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở hồ sơ pending đủ tài liệu, approve. |
| Kết quả mong đợi | Status đúng; partner thấy cập nhật; audit reason/actor tồn tại. |

### TC-ADM-005 — Từ chối verification có lý do

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chọn reject/request changes và nhập reason. |
| Kết quả mong đợi | Reason hiển thị cho applicant theo policy; không mất tài liệu cũ. |

### TC-ADM-006 — Tạo shipment gán Distributor

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Chọn order/lô/kho, route, driver, vehicle, ETA, UAT_DIST_01. |
| Kết quả mong đợi | Shipment tạo thành công; notification assignment đến Distributor. |

### TC-ADM-007 — Tạo shipment thiếu dữ liệu

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Bỏ route/Distributor/code hoặc dùng code trùng. |
| Kết quả mong đợi | Validation; không tạo shipment dở dang. |

### TC-ADM-008 — Admin xem toàn bộ Inbox vận chuyển theo scope

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở tab Transport Messages, tìm shipment A/B. |
| Kết quả mong đợi | Thấy đúng phạm vi Admin; UI dùng component chung, không copy logic sai. |

### TC-ADM-009 — Tạo voucher

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo voucher percent/fixed/shipping với rule hợp lệ. |
| Kết quả mong đợi | Voucher active đúng thời gian/quota/điều kiện. |

### TC-ADM-010 — Voucher rule bất thường

| Nội dung | Chi tiết |
|---|---|
| Dữ liệu biên | Discount âm, percent > policy, end trước start, quota âm. |
| Kết quả mong đợi | Backend validation, không publish campaign lỗi. |

### TC-ADM-011 — Nội dung public draft/publish

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Tạo/sửa content, giữ draft, sau đó publish. |
| Kết quả mong đợi | Draft không public; publish hiển thị ở site sau cơ chế cache phù hợp. |

### TC-ADM-012 — Admin không xóa dấu vết lịch sử

| Nội dung | Chi tiết |
| Bước thực hiện | Thử xóa/sửa entity đã có order/shipment/audit liên quan. |
| Kết quả mong đợi | Hệ thống áp dụng policy archive/soft delete/chặn phù hợp; lịch sử truy xuất không bị gãy. |

---

## 12. Test suite hiệu năng, lỗi và khả năng dùng

### TC-NFR-001 — Loading state danh sách lớn

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Throttle network, mở product/order/shipment list. |
| Kết quả mong đợi | Có skeleton/loading, không nhấp nháy lỗi hoặc hiển thị dữ liệu cũ sai context. |

### TC-NFR-002 — Empty state

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Dùng user không có order/shipment/inbox hoặc filter không kết quả. |
| Kết quả mong đợi | Empty state rõ ràng, có CTA phù hợp và không coi đó là lỗi hệ thống. |

### TC-NFR-003 — API 500/error state

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mô phỏng backend trả lỗi 500/network error. |
| Kết quả mong đợi | UI báo lỗi có retry; không render stack trace hoặc dữ liệu undefined. |

### TC-NFR-004 — Form double submit

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Double click submit checkout/receipt/message/status. |
| Kết quả mong đợi | Button khóa/pending; backend idempotency hoặc validation ngăn duplicate. |

### TC-NFR-005 — Refresh giữa request

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Reload khi checkout/receipt/chat đang pending. |
| Kết quả mong đợi | Khi quay lại, state server là nguồn sự thật; không tạo thêm action do refresh. |

### TC-NFR-006 — Mobile layout checkout

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở mobile viewport, đi qua cart-checkout-payment return. |
| Kết quả mong đợi | Form không bị che, CTA quan trọng thao tác được, error message dễ thấy. |

### TC-NFR-007 — Mobile layout Distributor field work

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Mở shipment, tracking, QR, receipt, chat trên mobile viewport. |
| Kết quả mong đợi | Nút cập nhật/gửi/scan không bị che; dữ liệu timeline dễ đọc. |

### TC-NFR-008 — XSS hiển thị note/message

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gửi message/note có HTML/script payload vô hại test. |
| Kết quả mong đợi | Nội dung được escape/sanitize; script không chạy. |

### TC-NFR-009 — Log không lộ secret

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Gây auth/payment/chat error và kiểm application log. |
| Kết quả mong đợi | Có mã lỗi/context cần thiết nhưng không có token/password/nội dung nhạy cảm. |

### TC-NFR-010 — Healthcheck phụ thuộc database

| Nội dung | Chi tiết |
|---|---|
| Bước thực hiện | Kiểm backend khi database không chạy và khi database sẵn sàng. |
| Kết quả mong đợi | Lỗi thể hiện rõ phụ thuộc database; khi DB sẵn sàng, healthcheck xanh. |

---

## 13. Bảng tổng hợp sign-off UAT

| Nhóm | Người phụ trách ký | Điều kiện sign-off |
|---|---|---|
| Authentication/Account | QA + Product Owner | Không còn lỗi blocker/critical; quyền cơ bản đúng. |
| Catalog/Checkout | QA + Business | Giá, voucher, order và payment flow được xác nhận. |
| Farmer/Traceability | QA + Đại diện nông nghiệp | Dữ liệu lô và công bố truy xuất nhất quán. |
| Warehouse | QA + Warehouse Manager | Nhập/xuất/tồn/FEFO/chứng từ đạt quy trình. |
| Distributor | QA + Điều phối vận chuyển | State, QR, receipt, tracking và chat đúng. |
| Admin | QA + System Owner | Phân quyền, verification, audit và quản trị đúng. |
| Security/Privacy | Tech Lead + Security Owner | Không có lỗ hổng quyền rõ ràng hoặc lộ secret. |
| Realtime | QA + Tech Lead | Reconnect/dedupe/unread/notification qua các ca chính đạt. |

### 13.1. Tiêu chí không được sign-off

- Có lỗi cho phép user xem/sửa dữ liệu của người khác.
- Có lỗi tạo payment, order, receipt, inventory hoặc message trùng không kiểm soát.
- Có lỗi khiến shipment có thể nhảy trạng thái sai hoặc mất audit.
- Có lỗi công khai token/password/dữ liệu tài chính hoặc dữ liệu cá nhân nghiêm trọng.
- Backend không khởi động được trong môi trường yêu cầu do migration/dependency cấu hình không rõ.
- Realtime hiển thị thành công khi transaction dữ liệu thực tế rollback.

---

## 14. Kết luận kiểm thử

Tài liệu UAT này giúp biến các mô tả nghiệp vụ thành các kịch bản có thể chạy, có bằng chứng và có người chịu trách nhiệm xác nhận. Khi dùng cho báo cáo, nên bổ sung thêm bảng kết quả thực tế cho từng test case quan trọng, ảnh màn hình đã che dữ liệu nhạy cảm, thời gian chạy và danh sách lỗi đã xử lý.

Một hệ thống chuỗi cung ứng đáng tin cậy không chỉ cần chạy được happy path. Nó phải xử lý đúng cả các tình huống cạnh tranh tồn kho, mất mạng khi giao hàng, token hết hạn, shipment sai phân công, QR quét lại, payment webhook lặp, chat realtime reconnect và dữ liệu truy xuất thiếu/không hợp lệ. Đây là các điểm cần được ưu tiên trong buổi demo và nghiệm thu.
