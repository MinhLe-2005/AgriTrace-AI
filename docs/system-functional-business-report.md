# Báo cáo tổng hợp chức năng và nghiệp vụ hệ thống AgriTrace AI

> **Loại tài liệu:** Báo cáo mô tả chức năng hệ thống web và nghiệp vụ tổng hợp.
>
> **Phạm vi:** Cổng thông tin công khai, thương mại điện tử, truy xuất nguồn gốc, dashboard vận hành và các phân hệ Customer, Farmer, Warehouse Staff, Distributor, Admin.
>
> **Mục đích sử dụng:** Làm tài liệu báo cáo đồ án, trình bày nghiệp vụ, hướng dẫn UAT, nền tảng viết test case và tài liệu bàn giao kỹ thuật.
>
> **Lưu ý:** Tài liệu mô tả chức năng theo cấu trúc source hiện có. Những hạng mục ghi **Định hướng** hoặc **Có thể mở rộng** không được hiểu là tính năng đã hoàn thành nếu chưa được kiểm chứng trên môi trường chạy thực tế.

---

## Mục lục

1. Tổng quan dự án và bài toán
2. Mục tiêu nghiệp vụ
3. Các nhóm người dùng và phân quyền
4. Kiến trúc chức năng ở mức tổng quan
5. Cổng thông tin công khai
6. Xác thực, tài khoản và an toàn phiên đăng nhập
7. Danh mục sản phẩm và mua sắm
8. Giỏ hàng, thanh toán và đơn hàng
9. Truy xuất nguồn gốc bằng QR
10. Phân hệ Farmer
11. Phân hệ Warehouse
12. Phân hệ Distributor
13. Phân hệ Admin
14. Chat, thông báo và dữ liệu thời gian thực
15. Voucher, loyalty, đánh giá và chăm sóc khách hàng
16. Quản lý nội dung và tri thức
17. Mô hình dữ liệu nghiệp vụ
18. Danh mục API và màn hình
19. Luồng liên phòng ban end-to-end
20. Quy tắc bảo mật, kiểm toán và dữ liệu cá nhân
21. Kịch bản kiểm thử và nghiệm thu
22. Chỉ số vận hành và báo cáo đề xuất
23. Rủi ro, giới hạn và hướng phát triển
24. Kết luận

---

## 1. Tổng quan dự án và bài toán

AgriTrace AI là hệ thống web hỗ trợ quản lý chuỗi cung ứng nông sản theo hướng có thể truy xuất nguồn gốc. Hệ thống kết nối nhiều chủ thể: người sản xuất, kho, đơn vị vận chuyển, quản trị viên và khách hàng. Một sản phẩm được bán trên website không chỉ là một dòng hàng hóa; nó có thể được liên kết với lô sản xuất, nhật ký canh tác, điều kiện bảo quản kho, hành trình vận chuyển và xác nhận giao nhận.

Trong mô hình truyền thống, thông tin thường bị tách rời: nông dân ghi sổ tay, kho quản lý bằng bảng tính, tài xế báo tình trạng qua điện thoại, khách chỉ biết đơn đang “đang giao”, còn quản trị viên khó đối chiếu khi phát sinh tranh chấp. Hệ thống hướng đến việc đưa các dữ kiện đó về một luồng dữ liệu có phân quyền, có lịch sử và có khả năng hiển thị phù hợp cho từng vai trò.

### 1.1. Bài toán chính cần giải quyết

| Vấn đề thực tế | Hệ quả nếu không có hệ thống | Hướng giải quyết của AgriTrace AI |
|---|---|---|
| Khó biết nông sản đến từ đâu | Khách hàng thiếu niềm tin, khó xử lý phản ánh chất lượng | Liên kết sản phẩm với batch/lô, QR và trang truy xuất công khai có kiểm soát. |
| Nhật ký canh tác phân tán | Không có dữ liệu chứng minh quy trình trồng trọt | Farmer quản lý farm, batch, log và chứng nhận. |
| Kho khó kiểm soát tồn và điều kiện bảo quản | Hết hàng, quá hạn, thất thoát hoặc hư hỏng | Quản lý kho, vị trí, tồn, nhập/xuất, cảnh báo và telemetry. |
| Giao nhận thiếu bằng chứng | Tranh chấp số lượng, giao nhầm hoặc không xác định được trách nhiệm | Shipment, QR, tracking, receipt, ảnh và timeline. |
| Điều phối chậm | Tài xế và quản trị viên không đồng bộ khi thay đổi tuyến/trễ chuyến | Chat theo shipment, thông báo và realtime stream. |
| Khách khó theo dõi đơn | Tăng yêu cầu hỗ trợ và trải nghiệm kém | Đơn hàng, hành trình đơn, trạng thái, QR và lịch sử mua. |
| Chương trình bán hàng khó quản trị | Voucher dùng sai, khó đánh giá hiệu quả khuyến mại | Quản lý voucher, ví voucher, loyalty và báo cáo. |

### 1.2. Giá trị hệ thống mang lại

1. **Minh bạch:** Khách hàng có thể tiếp cận thông tin nguồn gốc phù hợp qua mã QR và trang truy xuất.
2. **Truy trách nhiệm:** Mỗi sự kiện quan trọng nên có actor, thời điểm, đối tượng và bằng chứng liên quan.
3. **Giảm thao tác thủ công:** Quy trình đơn hàng, kho, vận chuyển và notification được liên kết thay vì gọi điện hoặc nhắn tin rời rạc.
4. **Kiểm soát chất lượng:** Dữ liệu batch, hạn dùng, nhiệt độ, cảnh báo kho và tracking hỗ trợ phát hiện rủi ro.
5. **Tăng khả năng điều phối:** Admin theo dõi các ngoại lệ, Distributor cập nhật chuyến, Warehouse chuẩn bị/bàn giao hàng.
6. **Khả năng mở rộng:** Các mô-đun được phân theo domain nghiệp vụ, hỗ trợ bổ sung rule, báo cáo hoặc tích hợp thiết bị trong tương lai.

---

## 2. Mục tiêu nghiệp vụ

### 2.1. Mục tiêu cấp hệ thống

| Mã | Mục tiêu | Diễn giải |
|---|---|---|
| OBJ-01 | Số hóa chuỗi nông sản | Quản lý từ sản xuất, kho, phân phối đến khách nhận hàng. |
| OBJ-02 | Tạo niềm tin qua truy xuất | Cung cấp thông tin nguồn gốc đúng quyền và đúng phạm vi công bố. |
| OBJ-03 | Hỗ trợ thương mại điện tử | Cho phép xem sản phẩm, đặt hàng, thanh toán, dùng voucher và theo dõi đơn. |
| OBJ-04 | Tối ưu vận hành kho | Kiểm soát tồn, vị trí, nhập/xuất, chất lượng, cảnh báo và chứng từ. |
| OBJ-05 | Tối ưu vận chuyển | Điều phối shipment, theo dõi hành trình, kiểm soát chuỗi lạnh và giao nhận. |
| OBJ-06 | Bảo vệ dữ liệu | Phân quyền theo vai trò và theo đối tượng nghiệp vụ, không chỉ theo giao diện. |
| OBJ-07 | Hỗ trợ quyết định | Dashboard, cảnh báo, lịch sử và báo cáo giúp điều hành có cơ sở dữ liệu. |

### 2.2. Nguyên tắc nghiệp vụ xuyên suốt

- Dữ liệu nguồn gốc phải có mối liên hệ nhất quán giữa product, batch, kho, shipment và đơn hàng khi domain yêu cầu.
- Một chức năng hiển thị trên frontend không thay thế kiểm tra quyền tại backend.
- Trạng thái nghiệp vụ phải có luồng chuyển đổi hợp lệ; không cho người dùng tự nhảy trạng thái tùy ý.
- Thao tác ảnh hưởng đến số lượng, trạng thái, giao nhận hoặc tài chính cần có khả năng audit.
- Sự kiện realtime chỉ được phát sau khi dữ liệu bền vững đã được lưu thành công.
- Dữ liệu cá nhân, vị trí, thông tin liên hệ và dữ liệu điều phối nội bộ chỉ trả về cho đúng người cần biết.
- Các lỗi mạng hoặc request lặp lại phải được thiết kế để không làm phát sinh bản ghi trùng hoặc trạng thái mâu thuẫn.

---

## 3. Nhóm người dùng và mô hình phân quyền

### 3.1. Các vai trò chính

| Vai trò | Mục tiêu sử dụng | Nhóm chức năng chính |
|---|---|---|
| Guest | Xem thông tin công khai trước khi đăng nhập | Trang chủ, sản phẩm, blog, FAQ, liên hệ, QR/truy xuất công khai. |
| Customer | Mua và theo dõi nông sản | Tài khoản, địa chỉ, giỏ hàng, checkout, đơn hàng, voucher, loyalty, đánh giá. |
| Farmer | Quản lý hoạt động sản xuất | Farm, batch, nhật ký canh tác, chứng nhận, sản phẩm, báo cáo lỗi/defect. |
| Warehouse Staff | Quản lý lưu kho và xuất nhập | Kho, tồn, vị trí, chứng từ, FEFO, nhận/xuất, chất lượng, monitoring. |
| Distributor | Tiếp nhận và giao hàng | Shipment, QR, tracking, receipt, lịch sử vận chuyển, chat điều phối. |
| Admin | Điều hành, quản trị và phê duyệt | Người dùng, danh mục, sản phẩm, đơn, shipment, verification, nội dung, báo cáo. |

### 3.2. Nguyên tắc phân quyền

| Cấp kiểm tra | Ví dụ | Lý do |
|---|---|---|
| Xác thực | Có JWT/phiên đăng nhập hợp lệ | Biết actor là ai. |
| Vai trò | Chỉ Farmer có thể quản lý farm của mình | Hạn chế theo nhóm nghiệp vụ. |
| Sở hữu/phân công | Distributor chỉ sửa shipment được gán | Ngăn người cùng role xem/sửa dữ liệu người khác. |
| Phạm vi tổ chức | Warehouse Staff chỉ thao tác kho được cấp access | Hạn chế dữ liệu theo đơn vị/kho. |
| Trạng thái | Không thể xác nhận receipt cho shipment đã hủy | Ngăn thao tác sai thứ tự nghiệp vụ. |
| Dữ liệu đầu vào | Không chấp nhận quantity âm, mã rỗng, nội dung vượt giới hạn | Bảo toàn chất lượng dữ liệu. |

### 3.3. Ma trận quyền rút gọn

| Nhóm chức năng | Guest | Customer | Farmer | Warehouse | Distributor | Admin |
|---|---:|---:|---:|---:|---:|---:|
| Xem sản phẩm công khai | Có | Có | Có | Có | Có | Có |
| Đặt hàng | Không | Có | Theo chính sách | Theo chính sách | Theo chính sách | Có thể hỗ trợ |
| Quản lý farm/batch | Không | Không | Có, dữ liệu sở hữu | Không | Không | Có |
| Quản lý kho | Không | Không | Theo quyền hạn chế | Có, đúng kho | Không | Có |
| Theo dõi shipment | Công khai ở mức QR | Theo đơn của mình | Theo liên quan | Theo kho | Có, đúng phân công | Có |
| Chat điều phối | Không | Không | Không V1 | Theo quyền riêng | Có, đúng shipment | Có |
| Quản trị tài khoản/nội dung | Không | Hồ sơ cá nhân | Hồ sơ cá nhân | Hồ sơ cá nhân | Hồ sơ cá nhân | Có |

---

## 4. Kiến trúc chức năng tổng quan

```mermaid
flowchart LR
    G[Guest / Customer] --> WEB[Cổng web công khai và thương mại]
    F[Farmer] --> FARM[Farmer Portal]
    W[Warehouse Staff] --> WH[Warehouse Portal]
    D[Distributor] --> DIST[Distributor Portal]
    A[Admin] --> ADM[Admin Console]

    WEB --> API[Backend API và nghiệp vụ]
    FARM --> API
    WH --> API
    DIST --> API
    ADM --> API

    API --> DB[(Dữ liệu nghiệp vụ)]
    API --> RT[Realtime: SSE / WebSocket]
    API --> PAY[Thanh toán]
    API --> STORE[Lưu trữ ảnh/tài liệu]

    DB --> TRACE[QR và truy xuất]
    DB --> REPORT[Dashboard và báo cáo]
```

### 4.1. Nhóm mô-đun frontend

| Khu vực route | Chức năng nghiệp vụ |
|---|---|
| `/` và trang nội dung | Giới thiệu thương hiệu, tin tức, FAQ, sự kiện, kỹ thuật canh tác, liên hệ. |
| `/products` | Danh sách/chi tiết sản phẩm và tìm kiếm. |
| `/cart`, `/checkout` | Giỏ hàng, thanh toán, voucher, tạo đơn. |
| `/orders` | Theo dõi đơn hàng của khách. |
| `/traceability`, `/qr` | Tra cứu nguồn gốc và hành trình. |
| `/dashboard/farmer` | Quản lý nông trại, batch và nhật ký. |
| `/dashboard/warehouse` | Vận hành kho, tồn, chứng từ, chất lượng, monitoring. |
| `/dashboard/distributor` | Điều phối và thực hiện vận chuyển. |
| `/dashboard/admin` | Quản trị hệ thống, vận hành và hỗ trợ. |
| `/loyalty`, `/vouchers` | Tích điểm, đổi thưởng, quản lý voucher cá nhân. |
| `/login`, `/register`, `/forgot-password` | Xác thực và khôi phục tài khoản. |

### 4.2. Nhóm controller backend tiêu biểu

| Nhóm domain | Controller tiêu biểu | Trách nhiệm |
|---|---|---|
| Xác thực và tài khoản | `AuthController`, `AccountController`, `UserController` | Đăng nhập, quản trị user, hồ sơ. |
| Sản phẩm/thương mại | `ProductController`, `CategoryController`, `OrderController`, `PayOSController` | Catalog, category, order, thanh toán. |
| Truy xuất | `TraceabilityController` | Dữ liệu QR, batch, chain thông tin công bố. |
| Farmer | `FarmerController` | Farm, batch, log, certificate, timeline. |
| Warehouse | `WarehouseController`, `InventoryController`, `InboundReceiptController`, `OutboundReceiptController` | Kho, tồn, nhập/xuất, chứng từ. |
| Distributor | `DistributorShipmentController`, `DistributorReceiveController`, `DistributorOrderController` | Chuyến hàng, QR, tracking, receipt. |
| Realtime chat | `DistributorShipmentChatController`, `OrderMessageController` | Chat điều phối và chat đơn theo domain riêng. |
| Chất lượng/rủi ro kho | `WarehouseQualityController`, `WarehouseRiskController`, `WarehouseMonitoringController` | Kiểm soát chất lượng, cảnh báo và telemetry. |
| Khách hàng | `CustomerAccountDataController`, `ReviewController`, `VoucherController`, `LoyaltyController` | Địa chỉ, wishlist, review, ưu đãi, điểm. |
| Nội dung/tri thức | `ContentController`, `ContactController`, `RagKnowledgeController` | Content site, liên hệ, knowledge base. |

---

## 5. Cổng thông tin công khai

### 5.1. Trang giới thiệu và nhận diện thương hiệu

Trang công khai giúp người dùng hiểu mô hình AgriTrace AI trước khi mua hoặc đăng ký làm đối tác. Nội dung có thể gồm giới thiệu, lợi ích truy xuất, vai trò nông trại–kho–vận chuyển, thông tin liên hệ và lời mời trở thành đối tác.

**Yêu cầu nghiệp vụ:** Nội dung marketing không được khẳng định các chứng nhận, chỉ số hoặc khả năng mà dữ liệu hệ thống không hỗ trợ. Ví dụ, nếu nói sản phẩm được bảo quản lạnh, màn truy xuất hoặc chính sách vận hành phải có cách diễn giải rõ về phạm vi cam kết.

### 5.2. Blog, FAQ, sự kiện và hướng dẫn

| Chức năng | Giá trị nghiệp vụ | Kiểm soát cần có |
|---|---|---|
| Blog | Truyền thông kiến thức, câu chuyện nông sản, chiến dịch | Nội dung có ngày xuất bản, nguồn/ảnh hợp lệ, trạng thái công khai. |
| FAQ | Giảm tải hỗ trợ lặp lại | Câu trả lời phải phù hợp chính sách hiện hành. |
| Events | Thông tin sự kiện/chương trình | Không hiển thị sự kiện hết hạn nếu không có nhãn rõ. |
| Farming techniques | Kiến thức canh tác | Không thay thế tư vấn chuyên môn/pháp lý nếu có rủi ro. |
| Guides | Hướng dẫn theo vai trò | Dẫn đúng dashboard/luồng của role đăng nhập. |
| Contact | Thu nhận liên hệ/hỗ trợ | Có validation, chống spam và quy trình xử lý ticket. |

### 5.3. Đăng ký đối tác

Hệ thống có thể cho phép người dùng đăng ký trở thành Farmer hoặc Distributor. Đây là bước khởi tạo hồ sơ đối tác, không đồng nghĩa với việc được cấp toàn bộ quyền vận hành ngay lập tức.

Luồng đề xuất:

1. Người dùng điền thông tin liên hệ và năng lực hợp tác.
2. Hệ thống kiểm tra dữ liệu cơ bản, tránh gửi trùng/thiếu.
3. Tạo hồ sơ verification hoặc yêu cầu hợp tác.
4. Admin xem xét, yêu cầu bổ sung, phê duyệt hoặc từ chối.
5. Sau phê duyệt, role/quyền cụ thể mới được kích hoạt theo chính sách.

---

## 6. Xác thực, tài khoản và an toàn phiên đăng nhập

### 6.1. Chức năng xác thực

| Chức năng | Mô tả nghiệp vụ | Điều kiện thành công |
|---|---|---|
| Đăng ký | Tạo tài khoản mới theo dữ liệu hợp lệ | Email/định danh không trùng, mật khẩu đạt chính sách. |
| Đăng nhập | Xác thực danh tính và cấp phiên/JWT | Tài khoản tồn tại, hoạt động, credential hợp lệ. |
| Quên mật khẩu | Khởi tạo luồng khôi phục | Không tiết lộ email nào có trong hệ thống khi không cần thiết. |
| Đăng xuất | Kết thúc phiên phía client và/hoặc token phù hợp | Cache, socket, dữ liệu nhạy cảm theo phiên được dọn. |
| Hồ sơ | Xem/sửa dữ liệu cá nhân được phép | Không sửa role hoặc quyền vượt thẩm quyền. |
| Khóa tài khoản | Admin vô hiệu hóa user khi cần | User bị khóa không tiếp tục REST/WS session mới. |

### 6.2. Quy tắc phiên và token

- Frontend không log access token hoặc refresh token.
- API trả `401` khi token không hợp lệ/hết hạn; frontend chuyển về luồng đăng nhập khi thích hợp.
- WebSocket phải xác thực khi STOMP CONNECT, không dựa vào token trên query string nếu có thể tránh.
- Khi người dùng logout, phải đóng SSE/WebSocket để tránh tài khoản sau nhìn thấy event của tài khoản trước.
- UI có thể giữ thông tin profile cần thiết, nhưng không giữ dữ liệu nhạy cảm lâu hơn yêu cầu.

### 6.3. Quản lý người dùng bởi Admin

Admin cần xem danh sách người dùng, thông tin role, trạng thái hoạt động và thao tác quản trị theo phân quyền. Những thao tác như đổi role, khóa user hoặc xóa user có rủi ro cao và cần audit.

**Không được:** xóa cứng user nếu còn dữ liệu đơn hàng, chứng từ, batch hoặc shipment mà không có chính sách lưu trữ/ẩn danh hóa rõ ràng.

---

## 7. Danh mục sản phẩm và trải nghiệm mua sắm

### 7.1. Danh sách và chi tiết sản phẩm

Khách hàng cần có khả năng duyệt sản phẩm, tìm kiếm, xem giá, hình ảnh, mô tả, category, tình trạng có thể mua, thông tin nguồn gốc tóm tắt và chương trình áp dụng. Product là thực thể thương mại; batch là thực thể nguồn gốc/vận hành. Hai khái niệm có liên quan nhưng không nên bị lẫn lộn.

| Thành phần | Yêu cầu nghiệp vụ |
|---|---|
| Tên/mô tả | Rõ ràng, không gây hiểu nhầm về xuất xứ hoặc chứng nhận. |
| Giá | Có đơn vị tiền tệ, quy tắc khuyến mại và hiệu lực. |
| Tồn khả dụng | Không hiển thị số lượng có thể mua vượt khả năng reservation. |
| Ảnh | Có URL/storage hợp lệ, tối ưu hiển thị và fallback. |
| Category | Dùng cho điều hướng, lọc, quản trị catalog. |
| Batch/trace link | Chỉ hiển thị mức dữ liệu được phép công khai. |
| Hạn dùng | Cần rõ với hàng tươi hoặc có chính sách cận date. |

### 7.2. Danh mục và tìm kiếm

- Category cần có trạng thái hoạt động để tránh đưa danh mục cũ vào trải nghiệm mua.
- Tìm kiếm cần xử lý chuỗi rỗng, ký tự đặc biệt và kết quả không có dữ liệu.
- Lọc theo giá, category hoặc thuộc tính phải nhất quán với dữ liệu ở server.
- Sắp xếp phải mô tả rõ: giá tăng/giảm, mới nhất, phổ biến hoặc ưu tiên hàng sắp hết hạn nếu có.

### 7.3. Wishlist và dữ liệu khách hàng

Wishlist là dữ liệu cá nhân, phục vụ lưu sản phẩm quan tâm. Người dùng chỉ xem/sửa wishlist của mình. Xóa sản phẩm khỏi catalog không được làm API wishlist crash; cần có chiến lược hiển thị “sản phẩm không còn kinh doanh” hoặc dọn dữ liệu có kiểm soát.

---

## 8. Giỏ hàng, thanh toán và đơn hàng

### 8.1. Giỏ hàng

Giỏ hàng là vùng tạm trước khi đặt đơn. Các quy tắc chính:

- Số lượng phải dương và không vượt giới hạn mua/tồn khả dụng theo nghiệp vụ.
- Giá hiển thị ở giỏ có thể thay đổi theo chính sách, nhưng thời điểm chốt giá phải là lúc tạo order/thanh toán theo thiết kế.
- Không tin giá do client gửi lên; backend tính lại từ dữ liệu hợp lệ.
- Nếu một sản phẩm hết hàng hoặc không còn active, hệ thống phải báo rõ trước checkout.
- Voucher chỉ là đề xuất ở giỏ; việc áp dụng cuối cùng cần backend xác nhận.

### 8.2. Checkout

```mermaid
sequenceDiagram
    actor Customer as Khách hàng
    participant FE as Web Frontend
    participant API as Order API
    participant INV as Tồn kho/Reservation
    participant PAY as Payment Provider

    Customer->>FE: Chọn địa chỉ, sản phẩm, voucher, phương thức thanh toán
    FE->>API: Tạo yêu cầu checkout
    API->>INV: Kiểm tra/giữ tồn theo rule
    INV-->>API: Kết quả tồn
    API->>API: Tính giá, phí, giảm giá, validation
    API-->>FE: Order hoặc payment link
    FE->>PAY: Thanh toán nếu online
    PAY-->>API: Webhook/cập nhật kết quả
    API-->>FE: Trạng thái đơn hàng mới
```

### 8.3. Trạng thái đơn hàng

Trạng thái order và trạng thái shipment có thể khác nhau. Order mô tả nghĩa thương mại (đã đặt, thanh toán, xử lý, hoàn tất/hủy tùy domain), còn shipment mô tả tiến độ vận chuyển. Một order có thể có nhiều shipment; không suy ra tự động rằng “một shipment delivered” nghĩa toàn bộ order hoàn tất nếu order có nhiều đợt giao.

### 8.4. Thanh toán

Tích hợp thanh toán cần tuân thủ các nguyên tắc:

- Không tin kết quả thanh toán chỉ từ frontend redirect; backend cần xác minh qua webhook/API provider.
- Webhook phải chống giả mạo theo cơ chế provider cung cấp.
- Request/webhook lặp lại không tạo nhiều order thanh toán thành công hoặc cộng điểm nhiều lần.
- Khi thanh toán lỗi, order/reservation cần có trạng thái rõ để user thử lại hoặc hệ thống giải phóng tồn theo quy tắc.
- Không lưu thông tin thẻ đầy đủ trong hệ thống nếu không có chuẩn tuân thủ phù hợp.

### 8.5. Lịch sử và chi tiết đơn hàng

Customer cần xem danh sách đơn, chi tiết sản phẩm, tổng tiền, địa chỉ đã dùng, trạng thái thanh toán, trạng thái xử lý, voucher, hành trình và kênh hỗ trợ nếu có. Dữ liệu chỉ thuộc chính customer; không dùng `orderCode` đơn thuần làm chìa khóa truy cập nếu không kiểm tra ownership.

---

## 9. Truy xuất nguồn gốc bằng QR

### 9.1. Mục tiêu

Truy xuất giúp khách và đối tác hiểu hành trình sản phẩm, không phải mở toàn bộ dữ liệu nội bộ. Vì vậy trang traceability phải cân bằng hai điều: đủ minh bạch để tạo niềm tin, nhưng không lộ thông tin nhạy cảm như địa chỉ riêng tư, email nhân sự, nội dung chat điều phối hoặc dữ liệu thương mại nội bộ.

### 9.2. Dữ liệu có thể hiển thị

| Nhóm dữ liệu | Ví dụ hiển thị công khai phù hợp |
|---|---|
| Sản phẩm | Tên, mô tả, hình ảnh, category, đơn vị. |
| Batch | Mã lô, ngày sản xuất/thu hoạch, trạng thái kiểm định khi được duyệt. |
| Nông trại | Tên/địa điểm ở mức cho phép, phương thức canh tác, chứng nhận hợp lệ. |
| Kho | Mốc tiếp nhận/bảo quản ở mức tổng quát. |
| Vận chuyển | Mã/chặng, trạng thái, mốc thời gian phù hợp, điều kiện lạnh tổng quát. |
| Chứng nhận | Số/loại/chủ thể/thời hạn khi được công bố. |

### 9.3. Luồng quét QR

1. Người dùng quét QR trên bao bì hoặc chứng từ.
2. Website mở route QR/traceability cùng định danh phù hợp.
3. Backend kiểm tra mã hợp lệ, trạng thái công bố và quyền truy cập nếu mã không công khai.
4. Trang hiển thị chain thông tin có nguồn dữ liệu rõ ràng.
5. Nếu mã sai/hết hạn/đã thu hồi, hiển thị thông báo không xác thực được thay vì trả dữ liệu gần đúng.

### 9.4. Quy tắc an toàn QR

- QR dùng giao nhận nội bộ và QR dùng truy xuất công khai có thể có mục đích khác; không dùng lẫn không kiểm soát.
- Mã có khả năng xác nhận giao nhận phải có chống replay/expiry hoặc ràng buộc ngữ cảnh.
- Không để QR trở thành đường dẫn trực tiếp tới dữ liệu nội bộ chỉ dựa vào tính khó đoán của mã.
- Log việc quét QR nội bộ ở mức thích hợp nhưng không thu thập dữ liệu cá nhân không cần thiết.

---

## 10. Phân hệ Farmer

### 10.1. Mục tiêu nghiệp vụ Farmer Portal

Farmer Portal cho phép đối tác sản xuất quản lý thực thể nông trại và các lô sản xuất. Đây là nguồn dữ liệu đầu chuỗi, có vai trò quyết định đối với tính chính xác của truy xuất.

### 10.2. Quản lý nông trại

| Chức năng | Mô tả |
|---|---|
| Xem danh sách farm | Farmer xem farm thuộc sở hữu/quyền quản lý của mình. |
| Tạo farm | Nhập tên, vị trí, mô tả, quy mô và thông tin cần thiết. |
| Sửa farm | Chỉ sửa farm có quyền sở hữu/quản lý. |
| Tài liệu đất đai | Đính kèm/đề xuất hồ sơ phục vụ verification khi được yêu cầu. |
| Xác minh | Theo dõi trạng thái chờ duyệt, cần bổ sung, được duyệt hoặc từ chối. |

**Quy tắc:** Farmer không thể tự đánh dấu farm là đã xác minh. Quyết định verification cần do Admin/role có thẩm quyền ghi nhận, kèm lý do khi từ chối/yêu cầu bổ sung.

### 10.3. Quản lý batch/lô sản xuất

Batch biểu diễn một đơn vị sản xuất/thu hoạch có thể truy xuất. Batch cần có mã, sản phẩm/cây trồng, farm, thời gian, số lượng và trạng thái phù hợp.

| Bước | Hành động Farmer | Dữ liệu cần lưu |
|---|---|---|
| Khởi tạo | Tạo batch mới | Mã batch, farm, loại sản phẩm, ngày bắt đầu. |
| Canh tác | Ghi log | Loại công việc, thời gian, vật tư, ghi chú, bằng chứng. |
| Theo dõi | Cập nhật timeline | Sự kiện phát sinh, điều kiện, ghi nhận chất lượng. |
| Thu hoạch | Cập nhật mốc thu hoạch | Thời gian, số lượng, chất lượng sơ bộ. |
| Chuyển kho/giao tài xế | Tạo sự kiện bàn giao | Người nhận, điểm bàn giao, tham chiếu shipment nếu có. |
| Đóng batch | Hoàn tất/hủy theo quy trình | Trạng thái cuối và lý do. |

### 10.4. Nhật ký canh tác

Nhật ký không nên là một đoạn văn tự do duy nhất. Với các hoạt động có ảnh hưởng chất lượng, nên có cấu trúc: loại hoạt động, ngày giờ, người thực hiện, vật tư/định lượng (nếu có), điều kiện, ghi chú và ảnh/tài liệu. Nhờ đó, dữ liệu vừa phục vụ truy xuất vừa hỗ trợ kiểm tra nội bộ.

### 10.5. Chứng nhận

Chứng nhận có thể có số chứng nhận, loại, ngày cấp, ngày hết hạn, tài liệu minh chứng, đối tượng áp dụng và trạng thái phê duyệt. Hệ thống nên cảnh báo khi sắp hết hạn nhưng không tự khẳng định chứng nhận còn hiệu lực nếu dữ liệu nguồn không được cập nhật.

### 10.6. Defect và sự cố chất lượng

Farmer có thể nhận/ghi nhận phản ánh liên quan batch. Quy trình gồm ghi nhận, phân loại, bằng chứng, người xử lý, quyết định và timeline. Dữ liệu defect không nên xóa vật lý nếu đã liên quan tới đơn hàng, kho hoặc khiếu nại.

---

## 11. Phân hệ Warehouse

### 11.1. Mục tiêu Warehouse Portal

Warehouse Portal kiểm soát điểm trung chuyển giữa sản xuất và phân phối. Các chức năng phải bảo đảm hàng vào–ra có chứng từ, tồn chính xác, vị trí rõ ràng và điều kiện bảo quản được theo dõi.

### 11.2. Quản lý mạng lưới kho

| Hạng mục | Nội dung |
|---|---|
| Kho | Tên, mã, địa chỉ, trạng thái, công suất và người phụ trách. |
| Khu vực/zone | Phân loại nhiệt độ, khu chứa, khu nhận/xuất, khu cách ly. |
| Vị trí/storage location | Kệ, ô, tầng hoặc vị trí nghiệp vụ để tìm hàng. |
| Quyền truy cập | User nào được xem/sửa/thao tác kho nào. |
| Năng lực | Dung lượng, tải, mức sử dụng và cảnh báo quá tải. |

### 11.3. Inventory và nguyên tắc FEFO

FEFO (First Expired, First Out) là nguyên tắc ưu tiên xuất lô có hạn dùng gần hơn trước, nếu thỏa các điều kiện chất lượng và reservation. Không được chỉ sắp xếp theo thời điểm nhập kho nếu nó làm lô sắp hết hạn bị bỏ quên.

Quy tắc chính:

- Tồn phải gắn với batch/lot, vị trí và trạng thái khả dụng khi mô hình dữ liệu hỗ trợ.
- Reservation phải ngăn hai đơn cùng giữ vượt số lượng khả dụng.
- Xuất kho không được vượt tồn sau khi trừ các reservation hợp lệ.
- Điều chỉnh tồn cần lý do và audit, nhất là điều chỉnh giảm.
- Hàng hết hạn, cách ly hoặc không đạt chất lượng không được đưa vào tồn bán/giao khả dụng.

### 11.4. Nhập kho

Luồng nhập kho điển hình:

1. Xác định nguồn hàng/batch/chứng từ.
2. Kiểm tra số lượng, tình trạng bao bì, nhiệt độ/chất lượng nếu áp dụng.
3. Tạo inbound receipt.
4. Gán vị trí lưu kho.
5. Cập nhật inventory và timeline/audit.
6. Tạo alert nếu có chênh lệch hoặc vi phạm điều kiện.

### 11.5. Xuất kho và bàn giao vận chuyển

Xuất kho phải liên hệ được với order hoặc shipment. Khi bàn giao Distributor, hệ thống cần ghi nhận kho bàn giao, thời gian, người giao/nhận, lô, số lượng và tham chiếu shipment. Việc này là cầu nối quan trọng để sau này xác định thiếu hàng xảy ra trước hay sau khi rời kho.

### 11.6. Chất lượng, monitoring và rủi ro

Các controller/mô-đun như quality, monitoring, telemetry, risk, heatmap phản ánh nhu cầu giám sát sâu hơn trong kho.

| Nhóm | Mục tiêu |
|---|---|
| Quality | Ghi nhận kiểm tra chất lượng, tiêu chí, kết quả và hành động xử lý. |
| Monitoring | Theo dõi thiết bị, rule, trạng thái và reading môi trường. |
| Telemetry | Tiếp nhận/sử dụng dữ liệu cảm biến như nhiệt độ, độ ẩm. |
| Risk | Phát hiện nguy cơ, cảnh báo, lịch sử cảnh báo và quy trình xử lý. |
| Heatmap | Trực quan hóa vị trí/rủi ro/sử dụng không gian kho nếu có dữ liệu. |

**Nguyên tắc:** Sensor reading là tín hiệu dữ liệu; rule cảnh báo và quyết định loại hàng phải có quy trình xác nhận, không tự động hủy hàng chỉ vì một reading bất thường chưa được kiểm chứng.

---

## 12. Phân hệ Distributor

> Chi tiết đặc tả chuyên sâu nằm trong tài liệu `docs/distributor-business-specification.md`. Phần này tóm tắt vai trò Distributor trong bức tranh toàn hệ thống.

### 12.1. Mục tiêu

Distributor Portal chịu trách nhiệm thực thi đoạn vận chuyển: nhận hàng, cập nhật chuyến, theo dõi điều kiện, giao nhận và phối hợp điều phối. Shipment là thực thể trung tâm; `shipmentCode` là khóa nghiệp vụ điều hướng dữ liệu, tracking, receipt và chat.

### 12.2. Trạng thái shipment

| Trạng thái | Ý nghĩa |
|---|---|
| `PREPARING` | Đang chuẩn bị hàng/chuyến trước khi khởi hành. |
| `IN_TRANSIT` | Đã nhận trách nhiệm vận chuyển và đang di chuyển. |
| `DELIVERED` | Đã đến/giao tại điểm nhận, còn chờ xác nhận tiếp nhận. |
| `RECEIVED` | Điểm nhận đã xác nhận nhận hàng theo quy trình. |
| `CANCELLED` | Chuyến bị hủy với lý do/audit phù hợp. |

### 12.3. Chức năng chính

- Dashboard số chuyến hoạt động, chờ xử lý, đã giao, quá hạn và thông tin hỗ trợ điều phối.
- Danh sách shipment theo quyền/phân công.
- Chi tiết shipment: tuyến, xe, tài xế, hàng, ETA, timeline và điều kiện lạnh.
- Cập nhật trạng thái theo transition hợp lệ.
- Tạo tracking event với vị trí, thời gian, nhiệt độ, độ ẩm, ghi chú, ảnh khi phù hợp.
- Tiếp nhận/bàn giao bằng QR, receipt và xử lý chênh lệch.
- Lịch sử vận chuyển phục vụ đối soát.
- Hộp thư điều phối Admin ↔ Distributor theo shipment realtime.

### 12.4. Quy tắc quyền hạn

Distributor chỉ truy cập shipment được gán cho mình. Backend phải kiểm tra điều kiện này cho từng thao tác, bao gồm REST, QR, receipt, chat và WebSocket. Không được dựa vào việc frontend đã lọc danh sách.

### 12.5. Chuỗi lạnh

Nhiệt độ không phải chỉ để hiển thị. Dữ liệu nhiệt độ giúp đánh giá điều kiện bảo quản giữa kho và điểm giao. Event cần có thời điểm để biết con số hiện tại hay dữ liệu cũ; cảnh báo nhiệt độ cần được xử lý như rủi ro, không kết luận chất lượng cuối cùng nếu chưa có QA assessment.

---

## 13. Phân hệ Admin

### 13.1. Vai trò điều hành

Admin là vai trò điều phối/cấu hình/kiểm soát xuyên domain. Đây không có nghĩa Admin được bỏ qua mọi quy trình: các action nhạy cảm vẫn nên lưu audit để biết ai đã thay đổi dữ liệu nào, lúc nào và vì sao.

### 13.2. Nhóm nghiệp vụ Admin

| Nhóm | Nội dung |
|---|---|
| User & role | Xem user, khóa/mở, quản lý role trong phạm vi chính sách. |
| Verification | Duyệt/từ chối/yêu cầu bổ sung hồ sơ Farmer/Distributor. |
| Catalog | Quản lý category, product, trạng thái hiển thị/kinh doanh. |
| Order operations | Xem, hỗ trợ, cập nhật theo quyền và xử lý ngoại lệ đơn. |
| Logistics | Tạo/gán shipment, theo dõi tiến độ, xử lý quá hạn/chênh lệch. |
| Content | Quản lý nội dung công khai hoặc tài liệu tri thức. |
| Promotion | Quản lý voucher, thưởng loyalty, điều kiện hiệu lực. |
| Monitoring | Xem cảnh báo kho, vận chuyển, chất lượng và rủi ro. |
| Support | Theo dõi contact, support request, dispute khi có. |

### 13.3. Verification đối tác

Luồng xác minh giúp phân biệt tài khoản tự đăng ký với đối tác đã được tổ chức chấp thuận.

1. Partner nộp thông tin/tài liệu.
2. Hệ thống tạo hồ sơ trạng thái chờ xử lý.
3. Admin xem dữ liệu, có thể yêu cầu bổ sung.
4. Admin phê duyệt hoặc từ chối, kèm lý do khi phù hợp.
5. Hệ thống cập nhật trạng thái quyền/hiển thị theo rule đã chốt.

### 13.4. Không được làm trong Admin Console

- Không sửa dữ liệu lịch sử để xóa dấu vết lỗi mà không có audit.
- Không đọc nội dung chat riêng tư ngoài phạm vi chính sách/phân quyền.
- Không đổi tồn kho, số tiền hoặc trạng thái giao nhận chỉ để “khớp báo cáo” mà thiếu chứng từ/lý do.
- Không phê duyệt hồ sơ dựa vào thông tin không được lưu hoặc không thể truy vết.

---

## 14. Chat, thông báo và dữ liệu thời gian thực

### 14.1. Các luồng chat cần tách ngữ cảnh

| Loại chat | Khóa ngữ cảnh | Người tham gia điển hình | Mục đích |
|---|---|---|---|
| Chat điều phối vận chuyển | `shipmentCode` | Admin ↔ Distributor | Hướng dẫn tuyến, xử lý chậm, giao nhận, thiếu hàng. |
| Chat đơn hàng | `orderCode` | Customer, hỗ trợ, các bên theo rule | Hỏi đáp mua hàng, khiếu nại, chăm sóc khách. |

Không gộp hai loại chat vào cùng inbox nếu chưa có mô hình quyền, nhãn ngữ cảnh, read receipt và UX rõ ràng. Nếu gộp sớm, người dùng dễ gửi nhầm thông tin điều phối cho khách hoặc thấy unread không đúng.

### 14.2. Nguyên tắc realtime

- WebSocket phù hợp cho chat hai chiều, typing, echo và subscription riêng.
- SSE phù hợp cho thay đổi dữ liệu/notification một chiều ở quy mô trang tổng quát.
- Event chỉ phát sau commit transaction.
- Client cần reconnect, tải lại dữ liệu nguồn và dedupe sau mất mạng.
- Không phát nhiều socket client cho từng component một cách không cần thiết.

### 14.3. Notification Center

Notification cung cấp tín hiệu hành động, không thay thế dữ liệu nguồn. Click notification phải đưa người dùng đến shipment/order/batch phù hợp, sau đó UI tải dữ liệu thật từ API và kiểm tra quyền lại.

Ví dụ notification:

- Shipment mới được gán.
- Chuyến quá ETA.
- Có tin điều phối mới.
- Có QR/receipt đã ghi nhận.
- Có cảnh báo nhiệt độ hoặc chất lượng.
- Có yêu cầu verification cần xử lý.
- Voucher/loyalty thay đổi đối với Customer.

---

## 15. Voucher, loyalty, đánh giá và chăm sóc khách hàng

### 15.1. Voucher

Voucher có thể là giảm tiền, giảm phần trăm hoặc miễn phí vận chuyển. Các rule tối thiểu:

| Rule | Ý nghĩa |
|---|---|
| Hiệu lực thời gian | Không dùng voucher trước/sau thời hạn. |
| Điều kiện đơn tối thiểu | Kiểm tra trên subtotal phù hợp, không tin client. |
| Giới hạn lượt dùng | Có thể theo voucher, user, campaign hoặc tổng hệ thống. |
| Phạm vi sản phẩm | Có thể áp dụng toàn đơn, category hoặc product nhất định. |
| Không cộng dồn | Xác định rõ voucher nào có thể đi chung. |
| Hoàn/hủy đơn | Quy định có hoàn lượt voucher hay không và lúc nào. |

### 15.2. Loyalty

Loyalty quản lý điểm và phần thưởng. Mọi cộng/trừ điểm cần idempotency/audit để tránh webhook thanh toán hoặc retry làm cộng hai lần. Điểm thưởng nên có nguồn tham chiếu: order nào, event nào, Admin nào cấp hoặc reward nào được đổi.

### 15.3. Đánh giá sản phẩm

Review giúp tăng minh bạch nhưng cần rule:

- Xác định user nào được review, ví dụ sau đơn hợp lệ.
- Chống spam/lặp review bất thường.
- Có cơ chế ẩn/moderate nội dung vi phạm nhưng giữ audit phù hợp.
- Không cho review lộ dữ liệu cá nhân hoặc nội dung độc hại.

### 15.4. Support, dispute và contact

Một phản ánh phải có đối tượng tham chiếu (order, shipment, product hoặc batch), loại vấn đề, mô tả, evidence, trạng thái xử lý, người phụ trách và timeline. Việc xử lý dispute không được chỉ là đổi trạng thái UI; phải đảm bảo quyết định cuối có căn cứ và tác động tới hoàn tiền/điểm/tồn nếu có được kiểm soát.

---

## 16. Quản lý nội dung và tri thức

### 16.1. Nội dung công khai

Content có thể gồm banner, bài viết, FAQ, guide, event và trang giới thiệu. Admin/role nội dung cần quản lý trạng thái draft/published/archived nếu bài toán yêu cầu. Nội dung public cần được cache/SEO tốt nhưng không được làm lộ endpoint hoặc dữ liệu back-office.

### 16.2. Knowledge base và AI hub

Mô-đun tri thức/RAG có thể hỗ trợ tìm kiếm tài liệu và trả lời nội bộ. Các nguyên tắc quan trọng:

- Chỉ index tài liệu mà người dùng được phép truy cập.
- Khi trả lời, phải có khả năng dẫn về tài liệu nguồn nội bộ nếu thiết kế hỗ trợ.
- Không coi câu trả lời AI là quyết định cuối cho an toàn thực phẩm, pháp lý hoặc tài chính.
- Có luồng xóa/cập nhật embedding khi tài liệu nguồn thay đổi.
- Không đưa token, thông tin user hoặc dữ liệu nhạy cảm vào prompt/log không kiểm soát.

---

## 17. Mô hình dữ liệu nghiệp vụ ở mức khái niệm

```mermaid
erDiagram
    USER ||--o{ ORDER : places
    USER ||--o{ FARM : owns
    FARM ||--o{ BATCH : produces
    BATCH ||--o{ FARM_LOG : has
    BATCH ||--o{ INVENTORY : stored_as
    WAREHOUSE ||--o{ INVENTORY : contains
    ORDER ||--o{ ORDER_ITEM : contains
    PRODUCT ||--o{ ORDER_ITEM : sold_as
    ORDER ||--o{ SHIPMENT : fulfilled_by
    SHIPMENT }o--|| USER : assigned_distributor
    SHIPMENT ||--o{ TRACKING_EVENT : records
    SHIPMENT ||--o| RECEIPT : confirms
    SHIPMENT ||--o{ DISTRIBUTOR_MESSAGE : has
    PRODUCT }o--o{ BATCH : traceable_to
    USER ||--o{ NOTIFICATION : receives
```

### 17.1. Thực thể và trách nhiệm

| Thực thể | Ý nghĩa | Dữ liệu cần chú ý |
|---|---|---|
| User | Danh tính và role | Trạng thái active, email, role, profile; không lộ credential. |
| Product | Hàng hóa bán | Giá, category, trạng thái, hình ảnh, mô tả. |
| Batch | Lô sản xuất/truy xuất | Mã, farm, timeline, hạn dùng, chất lượng. |
| Farm | Nông trại | Chủ sở hữu, verification, vị trí công bố. |
| Warehouse | Điểm lưu kho | Vị trí, năng lực, trạng thái, access. |
| Inventory | Số lượng vận hành | Lot, vị trí, available/reserved/quarantine, expiry. |
| Order | Giao dịch thương mại | Customer, tiền, payment, status, address. |
| Shipment | Đơn vị vận chuyển | Phân công, tuyến, xe, trạng thái, ETA. |
| Tracking event | Bằng chứng hành trình | Thời gian, vị trí, nhiệt độ, note, ảnh. |
| Receipt | Xác nhận giao/nhận | Người nhận, thời điểm, QR, proof. |
| Notification | Tín hiệu tác vụ | Recipient, type, reference, read state. |
| Message | Trao đổi nghiệp vụ | Context, sender, recipient/read state, idempotency. |

### 17.2. Nguyên tắc nhất quán dữ liệu

- Không xóa dữ liệu tham chiếu nếu còn được dùng làm bằng chứng lịch sử; ưu tiên soft delete/status/archive khi phù hợp.
- Dữ liệu denormalized dùng để hiển thị nhanh phải có nguồn chính xác và cơ chế cập nhật.
- Mã nghiệp vụ như orderCode, shipmentCode, batchCode cần unique theo phạm vi đã thiết kế.
- Timestamps nên lưu UTC, frontend chuyển sang múi giờ hiển thị.
- Các bảng event/audit ưu tiên append-only; sửa sai bằng event điều chỉnh hơn là đè mất dữ liệu.

---

## 18. Danh mục màn hình và API theo domain

### 18.1. Màn hình public/customer

| Route/khu vực | Chức năng |
|---|---|
| Trang chủ | Điều hướng, thông điệp thương hiệu, sản phẩm/CTA nổi bật. |
| Sản phẩm | Duyệt, lọc, tìm và xem chi tiết hàng hóa. |
| Giỏ hàng | Quản lý item và kiểm tra sơ bộ trước checkout. |
| Checkout | Địa chỉ, voucher, thanh toán, tạo order. |
| Đơn hàng | Lịch sử, chi tiết, trạng thái, journey. |
| Voucher | Ví voucher/khám phá ưu đãi theo quyền. |
| Loyalty | Điểm và phần thưởng. |
| Traceability / QR | Xem chuỗi thông tin nguồn gốc. |
| About / Blog / FAQ / Guides | Nội dung, hướng dẫn, xây dựng niềm tin. |

### 18.2. Màn hình Farmer

| Khu vực | Nghiệp vụ |
|---|---|
| Tổng quan | Chỉ số farm/batch/công việc/cảnh báo. |
| Farms | Tạo, sửa, xem, nộp hồ sơ xác minh. |
| Batches | Tạo lô, theo dõi trạng thái, timeline. |
| Logs | Nhật ký canh tác. |
| Certificates | Hồ sơ chứng nhận và gia hạn. |
| Products | Quản lý sản phẩm thuộc phạm vi Farmer theo quyền. |

### 18.3. Màn hình Warehouse

| Khu vực | Nghiệp vụ |
|---|---|
| Overview/dashboard | Sức chứa, tồn, cảnh báo, nhận/xuất. |
| Inventory | Tồn theo lot/vị trí/trạng thái. |
| Documents | Inbound/outbound/transfer/biên bản. |
| Locations/heatmap | Khu vực, vị trí, trực quan không gian. |
| Monitoring | Thiết bị, rules, telemetry, cảnh báo. |
| Quality/risk | Kiểm tra, lỗi, xử lý rủi ro. |
| Access | Phân quyền user theo kho. |

### 18.4. Màn hình Distributor

| Khu vực | Nghiệp vụ |
|---|---|
| Tổng quan vận chuyển | Chỉ số chuyến, quá hạn, việc cần làm. |
| Quản lý đơn hàng | Đơn liên quan đến giao nhận. |
| Quản lý vận chuyển | Danh sách/chi tiết shipment và tracking. |
| Hộp thư điều phối | Inbox và chat shipment realtime. |
| Lịch sử vận chuyển | Chuyến hoàn tất/hủy và đối soát. |
| Tiếp nhận hàng & QR | Nhận hàng, quét QR, receipt. |
| Sản phẩm & truy xuất | Tra cứu product/batch phục vụ giao nhận. |
| Cài đặt | Hồ sơ/tài khoản được phép chỉnh sửa. |

### 18.5. API controller tham chiếu

| Controller | Domain |
|---|---|
| `AuthController` | Đăng nhập, đăng ký, token/phiên. |
| `ProductController`, `CategoryController` | Catalog hàng hóa. |
| `OrderController`, `OrderJourneyController`, `OrderMessageController` | Đơn hàng, hành trình, chat/order support. |
| `PayOSController` | Tích hợp thanh toán. |
| `TraceabilityController` | Tra cứu nguồn gốc. |
| `FarmerController` | Farm, batch, log, certificate. |
| `WarehouseController` và nhóm warehouse khác | Kho, tồn, chứng từ, monitoring, risk. |
| `DistributorShipmentController` và nhóm distributor | Shipment, QR, receipt, chat, inbox, SSE. |
| `VoucherController`, `LoyaltyController`, `ReviewController` | Khuyến mại, điểm, đánh giá. |
| `VerificationController` | Kiểm duyệt đối tác. |
| `ContentController`, `ContactController`, `RagKnowledgeController` | Nội dung và tri thức. |

---

## 19. Luồng liên phòng ban end-to-end

### 19.1. Luồng “từ nông trại đến khách hàng”

```mermaid
sequenceDiagram
    participant Farmer as Farmer
    participant Warehouse as Warehouse
    participant Admin as Admin
    participant Distributor as Distributor
    participant Customer as Customer

    Farmer->>Farmer: Tạo batch và nhật ký canh tác
    Farmer->>Warehouse: Bàn giao lô hàng
    Warehouse->>Warehouse: Nhập kho, kiểm tra, lưu vị trí
    Customer->>Customer: Đặt hàng và thanh toán
    Admin->>Warehouse: Điều phối chuẩn bị/xuất hàng
    Warehouse->>Distributor: Bàn giao theo shipment/QR
    Distributor->>Distributor: Tracking, nhiệt độ, giao nhận
    Distributor->>Customer: Giao hàng
    Customer->>Customer: Theo dõi order/QR, đánh giá khi đủ điều kiện
    Admin->>Admin: Xem báo cáo, xử lý ngoại lệ
```

### 19.2. Luồng kiểm tra chất lượng khi có cảnh báo

1. Thiết bị kho hoặc Distributor ghi nhận temperature/quality event bất thường.
2. Rule/risk module đánh giá điều kiện để tạo alert.
3. Notification được gửi tới role chịu trách nhiệm.
4. Nhân sự có quyền mở dữ liệu nguồn: batch, lot, vị trí, shipment hoặc evidence.
5. Quyết định xử lý được ghi nhận: tiếp tục theo dõi, cách ly, kiểm tra bổ sung, hủy hoặc điều chỉnh.
6. Timeline/audit giữ lại toàn bộ diễn biến để truy xuất sau này.

### 19.3. Luồng xử lý thiếu hàng tại điểm giao

1. Distributor chuyển shipment đến điểm nhận và kiểm đếm.
2. Người nhận phát hiện số lượng thực tế khác kế hoạch.
3. Distributor tạo báo cáo shortage/reconcile thay vì tự thay đổi số kế hoạch.
4. Ảnh, note, số lượng thực nhận và lý do được lưu.
5. Admin/kho nhận notification và đối chiếu biên bản xuất kho/bàn giao.
6. Quyết định được ghi nhận; shipment/order xử lý tiếp theo rule.

### 19.4. Luồng hoàn/hủy đơn ở mức khái niệm

- Customer gửi yêu cầu hủy hoặc hệ thống phát hiện điều kiện hủy.
- Backend kiểm tra trạng thái payment, reservation, shipment và policy.
- Nếu hàng chưa xuất, giải phóng reservation/điều chỉnh voucher theo rule.
- Nếu đã xuất hoặc đang giao, chuyển qua luồng ngoại lệ/return, không đơn giản đổi order thành hủy.
- Mọi hoàn tiền/hoàn voucher/điểm cần có idempotency và audit.

---

## 20. Bảo mật, kiểm toán và dữ liệu cá nhân

### 20.1. Dữ liệu nhạy cảm cần bảo vệ

| Loại dữ liệu | Ví dụ | Nguyên tắc |
|---|---|---|
| Credential | Password, token, reset code | Không log/không trả về API/không lưu plaintext. |
| Cá nhân | Email, số điện thoại, địa chỉ | Chỉ trả field cần thiết cho role và mục đích. |
| Vận hành | Vị trí tài xế, tuyến, kho, nội dung điều phối | Không công bố qua traceability/chat không đúng quyền. |
| Tài chính | Kết quả thanh toán, mã giao dịch | Xác minh server-side, hạn chế hiển thị. |
| Tài liệu | Chứng nhận, giấy tờ farm/đối tác | URL và quyền truy cập phải được kiểm soát. |

### 20.2. Audit log đề xuất

Các action cần audit: thay đổi role/khóa user, phê duyệt verification, điều chỉnh tồn, xác nhận nhập/xuất, chuyển trạng thái order/shipment, receipt, shortage, cancellation, xử lý dispute, phát hành voucher/điểm, và thao tác quản trị nội dung có ảnh hưởng công khai.

Một audit record có thể gồm: actor, action, object type, object id/code, timestamp, request/correlation id, before/after ở mức được phép, IP/device theo chính sách và lý do nếu action là ngoại lệ.

### 20.3. Chống lỗi bảo mật phổ biến

- Không tin ID/mã đối tượng do client gửi mà không kiểm ownership.
- Validation server-side cho mọi request.
- Dùng prepared query/ORM chuẩn, không ghép SQL từ input người dùng.
- Escape/sanitize nội dung hiển thị nếu có rich text để giảm XSS.
- Rate limit endpoint đăng nhập, reset password, chat, contact và QR nhạy cảm.
- CORS cấu hình theo origin cụ thể, không mở rộng bừa bãi trong production.
- Không bật debug log chứa thông tin request nhạy cảm trên môi trường production.

---

## 21. Kịch bản kiểm thử và nghiệm thu tổng hợp

### 21.1. Authentication và account

- [ ] Đăng ký với email hợp lệ tạo tài khoản đúng trạng thái.
- [ ] Đăng ký trùng email bị từ chối rõ ràng.
- [ ] Login sai password không tiết lộ quá nhiều thông tin.
- [ ] Token hết hạn không gọi API protected được.
- [ ] Logout xóa token/cache/socket session.
- [ ] User bị khóa không thể tạo session mới.

### 21.2. Product, cart, checkout

- [ ] Sản phẩm inactive không mua được dù user giữ URL cũ.
- [ ] Quantity âm/0/vượt tồn bị từ chối ở backend.
- [ ] Giá do client sửa bị backend tính lại đúng.
- [ ] Voucher không đủ điều kiện bị từ chối.
- [ ] Payment webhook lặp không tạo double payment/double loyalty.
- [ ] Customer chỉ xem được order của mình.

### 21.3. Farmer và traceability

- [ ] Farmer A không xem/sửa farm/batch Farmer B.
- [ ] Batch có timeline/log và dữ liệu hiển thị truy xuất đúng phạm vi.
- [ ] Farmer không tự duyệt chứng nhận/farm.
- [ ] QR invalid/thu hồi không trả dữ liệu batch công khai.
- [ ] Traceability không lộ email, chat nội bộ hoặc dữ liệu điều phối nhạy cảm.

### 21.4. Warehouse

- [ ] Warehouse Staff không thao tác kho không được gán.
- [ ] Nhập/xuất cập nhật tồn đúng và có chứng từ.
- [ ] Không xuất vượt tồn/reserved policy.
- [ ] FEFO chọn đúng lot khi nhiều lot có hạn dùng khác nhau.
- [ ] Hàng quarantine/expired không được xuất cho đơn thường.
- [ ] Alert monitoring được tạo và có lịch sử xử lý.

### 21.5. Distributor và realtime

- [ ] Distributor A không truy cập shipment B.
- [ ] State transition shipment bị chặn khi nhảy cóc.
- [ ] QR/receipt không tạo trùng khi retry.
- [ ] Tracking lưu đúng thời gian, actor và dữ liệu biên.
- [ ] Tin chat chỉ broadcast sau commit.
- [ ] REST fallback và STOMP không tạo message trùng.
- [ ] Nhiều Admin có unread độc lập.
- [ ] Logout không nhận event/tin cũ.

### 21.6. Admin và audit

- [ ] Admin action có audit phù hợp.
- [ ] Verification approve/reject có lý do và trạng thái đúng.
- [ ] Admin không làm mất lịch sử nghiệp vụ khi sửa dữ liệu.
- [ ] Dashboard số liệu khớp với danh sách nguồn.

---

## 22. Chỉ số vận hành và báo cáo đề xuất

### 22.1. Chỉ số thương mại

| Chỉ số | Ý nghĩa |
|---|---|
| Tổng số đơn | Theo khoảng thời gian và trạng thái. |
| Doanh thu hợp lệ | Cần định nghĩa theo thanh toán/hoàn/hủy. |
| Giá trị đơn trung bình | Hỗ trợ đánh giá bán hàng. |
| Tỷ lệ checkout thành công | Phát hiện điểm nghẽn thanh toán. |
| Tỷ lệ dùng voucher | Đánh giá chiến dịch khuyến mại. |
| Tỷ lệ khách quay lại | Đánh giá retention/loyalty. |

### 22.2. Chỉ số sản xuất và kho

| Chỉ số | Ý nghĩa |
|---|---|
| Batch đang hoạt động | Theo farm/sản phẩm/thời vụ. |
| Tỷ lệ batch có log đầy đủ | Đánh giá chất lượng dữ liệu truy xuất. |
| Tồn khả dụng | Hỗ trợ bán và điều phối. |
| Hàng sắp hết hạn | Hỗ trợ FEFO/khuyến mại/xử lý rủi ro. |
| Tỷ lệ chênh lệch nhập/xuất | Phát hiện vấn đề vận hành. |
| Cảnh báo nhiệt độ mở | Đánh giá rủi ro chuỗi lạnh. |

### 22.3. Chỉ số vận chuyển

| Chỉ số | Ý nghĩa |
|---|---|
| On-time delivery rate | Tỷ lệ chuyến/đơn hoàn thành trước hoặc đúng ETA. |
| Thời gian giao trung bình | Từ khởi hành đến receipt. |
| Tỷ lệ shipment quá hạn | Phát hiện vấn đề tuyến/nguồn lực. |
| Tỷ lệ giao thiếu | Theo kho, tuyến, Distributor, loại hàng. |
| Tỷ lệ có proof-of-delivery | Đánh giá độ đầy đủ evidence. |
| Tỷ lệ vi phạm nhiệt độ | Đánh giá chuỗi lạnh. |
| Thời gian phản hồi chat điều phối | Đánh giá khả năng xử lý sự cố. |

### 22.4. Chỉ số chất lượng hệ thống

- Tỷ lệ lỗi API theo endpoint/domain.
- Thời gian phản hồi P95/P99 cho catalog, checkout, tracking, inbox.
- Tỷ lệ reconnect WebSocket/SSE.
- Số message duplicate bị idempotency chặn.
- Tỷ lệ notification delivery thành công.
- Tỷ lệ job cảnh báo chạy thành công/thất bại.

---

## 23. Rủi ro, giới hạn và hướng phát triển

### 23.1. Rủi ro nghiệp vụ

| Rủi ro | Tác động | Giảm thiểu |
|---|---|---|
| Dữ liệu đầu vào không đầy đủ | Truy xuất không đáng tin | Validation, required fields, dashboard chất lượng dữ liệu. |
| Mất mạng khi giao hàng | Trùng thao tác/mất event | Idempotency, retry có kiểm soát, đồng bộ history. |
| Nhầm quyền giữa role cùng loại | Rò rỉ dữ liệu vận hành | Kiểm tra ownership/assignment server-side. |
| Nhiệt độ sensor sai | Cảnh báo giả hoặc bỏ sót | Lưu độ tin cậy, rule, xác minh thủ công. |
| Thay đổi chính sách khuyến mại | Tính tiền sai | Rule tập trung ở backend, version/audit campaign. |
| Sửa dữ liệu lịch sử | Mất khả năng đối soát | Append-only event/audit và soft delete phù hợp. |

### 23.2. Giới hạn cần nêu trong báo cáo

- Realtime phụ thuộc mạng và hạ tầng; hệ thống cần REST/history làm nguồn khôi phục.
- Dữ liệu truy xuất chỉ đáng tin bằng mức độ đầy đủ/chính xác của dữ liệu được nhập và xác minh.
- GPS/IoT cần thiết bị và chính sách vận hành ngoài phần mềm.
- Tích hợp thanh toán, email, storage và map có thể phụ thuộc dịch vụ thứ ba.
- Các quy định về bảo vệ dữ liệu cá nhân, hóa đơn/chứng từ điện tử và an toàn thực phẩm cần được đơn vị vận hành rà soát theo bối cảnh triển khai thực tế.

### 23.3. Roadmap đề xuất

1. Hoàn thiện test automation cho các luồng stateful: order, inventory, shipment, payment, chat.
2. Chuẩn hóa migration database và constraint/index production.
3. Mở rộng dashboard KPI theo quyền và thời gian thực.
4. Bổ sung quy trình dispute/return có chứng từ đầy đủ.
5. Tích hợp thiết bị telemetry/IoT theo chuẩn dữ liệu thống nhất.
6. Xây dựng offline queue có encryption cho tác vụ field của Distributor nếu cần.
7. Bổ sung observability: trace, metric, alert, audit viewer.
8. Rà soát bảo mật định kỳ và phân quyền trên toàn bộ endpoint.

---

## 24. Kết luận

AgriTrace AI là một hệ thống nghiệp vụ đa vai trò, trong đó các mô-đun không hoạt động độc lập mà tạo thành chuỗi liên kết: Farmer tạo dữ liệu nguồn, Warehouse bảo quản và xuất nhập, Distributor thực hiện vận chuyển, Customer mua và theo dõi, còn Admin điều phối và kiểm soát toàn cục.

Điểm cốt lõi của hệ thống là chuyển hóa hành trình nông sản thành dữ liệu có thể kiểm chứng. Vì vậy, chất lượng không chỉ nằm ở giao diện đẹp hay số lượng màn hình, mà nằm ở các quy tắc nền tảng: phân quyền đúng đối tượng, trạng thái đi đúng luồng, dữ liệu có audit, realtime không mâu thuẫn với database, và thông tin công khai không làm lộ dữ liệu nội bộ.

Tài liệu này có thể dùng làm phần mô tả hệ thống trong báo cáo đồ án, nền tảng cho slide bảo vệ, checklist UAT hoặc cơ sở để tiếp tục đặc tả chi tiết từng sprint. Các đặc tả chuyên sâu hơn, đặc biệt về vận chuyển/chat realtime, được tách thành tài liệu riêng để đội phát triển và kiểm thử có thể áp dụng trực tiếp.

---

## Phụ lục A. Danh mục use case chi tiết

Phụ lục này diễn giải các use case theo dạng có thể đưa trực tiếp vào báo cáo phân tích thiết kế. Mỗi use case mô tả mục tiêu, actor, điều kiện, luồng thành công, ngoại lệ và kết quả. Những use case này là khung nghiệp vụ; chi tiết field/request cần đối chiếu API schema khi lập trình hoặc kiểm thử tự động.

### A.1. Use case xác thực và tài khoản

#### UC-AUTH-01 — Đăng ký tài khoản khách hàng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Guest |
| Mục tiêu | Tạo tài khoản để mua hàng và quản lý dữ liệu cá nhân. |
| Tiền điều kiện | Người dùng chưa có tài khoản với email/định danh đăng ký. |
| Kích hoạt | Người dùng chọn Đăng ký và gửi biểu mẫu hợp lệ. |
| Luồng chính | 1) Nhập thông tin. 2) Frontend kiểm tra sơ bộ. 3) Backend validation. 4) Kiểm tra trùng. 5) Mã hóa credential. 6) Tạo user theo trạng thái hợp lệ. 7) Trả kết quả phù hợp. |
| Ngoại lệ | Email trùng, password yếu, dữ liệu thiếu, lỗi dịch vụ. |
| Hậu điều kiện | User có thể đăng nhập hoặc cần hoàn tất bước xác minh theo chính sách. |

#### UC-AUTH-02 — Đăng nhập

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Guest/User |
| Mục tiêu | Xác thực và nhận phiên làm việc hợp lệ. |
| Tiền điều kiện | Tài khoản tồn tại và đang active. |
| Luồng chính | 1) Nhập credential. 2) Server xác minh. 3) Cấp token/phiên. 4) Client tải profile/role. 5) Điều hướng dashboard phù hợp. |
| Ngoại lệ | Sai credential, token service lỗi, user bị khóa, quá nhiều lần thử. |
| Hậu điều kiện | Phiên có quyền tương ứng role; socket chỉ kết nối sau khi token hợp lệ. |

#### UC-AUTH-03 — Quên mật khẩu

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Guest/User |
| Mục tiêu | Khởi tạo quá trình đặt lại mật khẩu an toàn. |
| Tiền điều kiện | Có kênh xác minh được cấu hình theo chính sách. |
| Luồng chính | 1) Nhập email. 2) Hệ thống tạo yêu cầu reset nếu phù hợp. 3) Gửi hướng dẫn/token một lần. 4) User đặt password mới. 5) Vô hiệu token reset. |
| Ngoại lệ | Token hết hạn, dùng lại token, request quá nhiều, password mới không đạt rule. |
| Hậu điều kiện | Credential mới có hiệu lực; các phiên cũ có thể bị thu hồi theo chính sách. |

#### UC-AUTH-04 — Cập nhật hồ sơ cá nhân

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | User đã đăng nhập |
| Mục tiêu | Cập nhật thông tin liên hệ/hồ sơ được phép thay đổi. |
| Tiền điều kiện | Token hợp lệ. |
| Luồng chính | 1) Mở trang profile. 2) Sửa field được cấp quyền. 3) Server validation. 4) Lưu thay đổi. 5) Làm mới state profile. |
| Ngoại lệ | Dữ liệu không hợp lệ, email/điện thoại bị trùng theo rule, actor cố sửa role. |
| Hậu điều kiện | Thông tin profile được cập nhật và có audit khi cần. |

#### UC-AUTH-05 — Đăng xuất an toàn

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | User đã đăng nhập |
| Mục tiêu | Kết thúc phiên và không để lộ dữ liệu của phiên cũ. |
| Luồng chính | 1) User chọn Đăng xuất. 2) Client dọn token theo cơ chế dùng. 3) Đóng SSE/STOMP. 4) Xóa cache có dữ liệu cá nhân. 5) Điều hướng login/trang công khai. |
| Ngoại lệ | Mạng mất trong khi logout; client vẫn phải dọn state local an toàn. |
| Hậu điều kiện | Tab/session sau không nhận notification hoặc dữ liệu chat của user trước. |

### A.2. Use case khách hàng và thương mại điện tử

#### UC-CUS-01 — Tìm kiếm sản phẩm

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Guest, Customer |
| Mục tiêu | Tìm nhanh sản phẩm phù hợp nhu cầu. |
| Luồng chính | 1) Nhập từ khóa/filter. 2) Hệ thống chuẩn hóa query. 3) Trả danh sách sản phẩm active. 4) Hiển thị giá, ảnh, trạng thái và phân trang/lọc. |
| Ngoại lệ | Query rỗng, ký tự đặc biệt, không có kết quả, catalog tạm lỗi. |
| Hậu điều kiện | User có thể mở product detail hoặc thêm vào giỏ nếu hàng đủ điều kiện. |

#### UC-CUS-02 — Xem chi tiết sản phẩm

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Guest, Customer |
| Mục tiêu | Đánh giá thông tin trước khi mua. |
| Luồng chính | 1) Mở product detail. 2) Tải thông tin catalog. 3) Hiển thị giá, mô tả, ảnh, category, availability và liên kết truy xuất nếu có. |
| Ngoại lệ | Product không tồn tại/không active; ảnh lỗi; tồn thay đổi. |
| Hậu điều kiện | User quyết định thêm giỏ, lưu wishlist hoặc tiếp tục xem. |

#### UC-CUS-03 — Thêm sản phẩm vào giỏ

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer hoặc Guest theo chính sách |
| Mục tiêu | Lưu lựa chọn mua tạm thời. |
| Tiền điều kiện | Product active và quantity hợp lệ. |
| Luồng chính | 1) Chọn quantity. 2) Client kiểm tra cơ bản. 3) Cập nhật cart. 4) Hiển thị tổng tạm tính. |
| Ngoại lệ | Quantity bằng 0/âm, sản phẩm hết hàng, giới hạn mua bị vượt. |
| Hậu điều kiện | Cart phản ánh lựa chọn hiện tại; giá/tồn cuối cùng vẫn xác nhận ở checkout. |

#### UC-CUS-04 — Cập nhật giỏ hàng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer |
| Mục tiêu | Tăng, giảm hoặc xóa item trước thanh toán. |
| Luồng chính | 1) Thay quantity/xóa item. 2) Hệ thống tính lại tổng. 3) Báo item không còn khả dụng nếu có. |
| Ngoại lệ | Đồng thời thay đổi tồn, giá/voucher hết hiệu lực. |
| Hậu điều kiện | Giỏ hàng phản ánh dữ liệu mới nhất mà không tự tạo order. |

#### UC-CUS-05 — Quản lý địa chỉ giao hàng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer |
| Mục tiêu | Lưu và chọn địa chỉ phục vụ checkout. |
| Luồng chính | 1) Thêm/sửa/xóa địa chỉ. 2) Đánh dấu mặc định khi user yêu cầu. 3) Server bảo đảm ownership. |
| Ngoại lệ | Field thiếu, số điện thoại sai định dạng, cố sửa địa chỉ user khác. |
| Hậu điều kiện | Địa chỉ sẵn sàng chọn trong checkout. |

#### UC-CUS-06 — Áp dụng voucher

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer |
| Mục tiêu | Nhận ưu đãi hợp lệ cho order. |
| Luồng chính | 1) Chọn/nhập voucher. 2) Backend kiểm tra thời gian, ownership, điều kiện đơn, quota và phạm vi. 3) Trả mức giảm dự kiến. 4) Chốt lại lúc tạo order. |
| Ngoại lệ | Voucher hết hạn, không đủ min spend, hết lượt, không áp dụng sản phẩm. |
| Hậu điều kiện | Cart/checkout hiển thị ưu đãi nếu hợp lệ; chưa tiêu voucher cho đến khi rule chốt. |

#### UC-CUS-07 — Checkout và tạo đơn

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer |
| Mục tiêu | Chuyển cart thành order hợp lệ. |
| Tiền điều kiện | Có item, địa chỉ hợp lệ, tồn/reservation đáp ứng. |
| Luồng chính | 1) Chọn địa chỉ/thanh toán. 2) Server kiểm lại tất cả item, giá, voucher. 3) Giữ tồn nếu dùng reservation. 4) Tạo order. 5) Tạo payment link nếu online. |
| Ngoại lệ | Hết tồn, giá thay đổi, voucher không còn hợp lệ, payment provider lỗi. |
| Hậu điều kiện | Có order ở trạng thái phù hợp; không có charge trùng khi retry. |

#### UC-CUS-08 — Thanh toán trực tuyến

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer, Payment Provider |
| Mục tiêu | Xác nhận thanh toán an toàn cho order. |
| Luồng chính | 1) Chuyển đến provider. 2) Customer thanh toán. 3) Provider redirect/webhook. 4) Backend xác minh chữ ký/trạng thái. 5) Update order/payment. |
| Ngoại lệ | User hủy, provider timeout, webhook lặp/không hợp lệ, amount mismatch. |
| Hậu điều kiện | Order có trạng thái thanh toán đáng tin cậy. |

#### UC-CUS-09 — Theo dõi đơn hàng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer |
| Mục tiêu | Xem tiến độ xử lý và vận chuyển của đơn thuộc sở hữu. |
| Luồng chính | 1) Mở danh sách order. 2) Chọn order. 3) Tải detail, payment, item, journey, shipment summary nếu được phép. |
| Ngoại lệ | Order code không thuộc user, dữ liệu journey chưa có. |
| Hậu điều kiện | Customer hiểu trạng thái mà không xem dữ liệu nội bộ nhạy cảm. |

#### UC-CUS-10 — Gửi đánh giá

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Customer |
| Mục tiêu | Đánh giá trải nghiệm/sản phẩm theo điều kiện hệ thống. |
| Tiền điều kiện | Có order/product đáp ứng policy review. |
| Luồng chính | 1) Chọn sản phẩm. 2) Nhập điểm/nội dung. 3) Validate. 4) Lưu hoặc chờ moderation. |
| Ngoại lệ | Không đủ điều kiện, gửi lặp, nội dung vi phạm. |
| Hậu điều kiện | Review hiển thị theo trạng thái được duyệt/công bố. |

### A.3. Use case Farmer

#### UC-FARM-01 — Tạo nông trại

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer |
| Mục tiêu | Khai báo đơn vị sản xuất để quản lý batch và verification. |
| Luồng chính | 1) Nhập thông tin farm. 2) Backend kiểm ownership/validation. 3) Lưu farm. 4) Hiển thị trạng thái xác minh ban đầu. |
| Ngoại lệ | Thiếu tên/vị trí, mã trùng, dữ liệu địa lý lỗi. |
| Hậu điều kiện | Farm thuộc phạm vi Farmer và có thể dùng tạo batch. |

#### UC-FARM-02 — Cập nhật hồ sơ farm

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer sở hữu farm |
| Mục tiêu | Cập nhật thông tin vận hành của farm. |
| Luồng chính | 1) Mở farm. 2) Sửa field được phép. 3) Validation. 4) Lưu/audit. |
| Ngoại lệ | Actor không sở hữu, trạng thái verification hạn chế field, dữ liệu sai. |
| Hậu điều kiện | Farm có dữ liệu mới; các thay đổi quan trọng có thể yêu cầu duyệt lại. |

#### UC-FARM-03 — Nộp hồ sơ xác minh

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer |
| Mục tiêu | Gửi tài liệu chứng minh farm/đối tác để Admin xem xét. |
| Luồng chính | 1) Chọn farm. 2) Cung cấp link/tài liệu. 3) Gửi verification. 4) Nhận trạng thái pending. |
| Ngoại lệ | Link không hợp lệ, thiếu tài liệu bắt buộc, hồ sơ đang chờ. |
| Hậu điều kiện | Admin có một hồ sơ có thể duyệt/yêu cầu bổ sung. |

#### UC-FARM-04 — Tạo batch

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer |
| Mục tiêu | Khởi tạo lô sản xuất có thể truy xuất. |
| Tiền điều kiện | Farm hợp lệ, user có quyền. |
| Luồng chính | 1) Chọn farm/sản phẩm. 2) Nhập batch code và thông tin. 3) Server kiểm unique. 4) Lưu batch/timeline khởi tạo. |
| Ngoại lệ | Batch code trùng, farm không thuộc actor, field bắt buộc thiếu. |
| Hậu điều kiện | Có batch để ghi nhật ký và liên kết chuỗi cung ứng. |

#### UC-FARM-05 — Ghi nhật ký canh tác

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer |
| Mục tiêu | Ghi bằng chứng hoạt động sản xuất cho batch. |
| Luồng chính | 1) Chọn batch. 2) Chọn loại hoạt động. 3) Nhập thời gian/note/vật tư. 4) Đính evidence nếu có. 5) Lưu event. |
| Ngoại lệ | Batch không thuộc actor, thời gian không hợp lệ, file/link không hợp lệ. |
| Hậu điều kiện | Timeline batch có thêm record truy xuất. |

#### UC-FARM-06 — Cập nhật trạng thái batch

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer, Admin theo quyền |
| Mục tiêu | Phản ánh giai đoạn batch từ tạo đến thu hoạch/hoàn tất. |
| Luồng chính | 1) Chọn trạng thái hợp lệ. 2) Backend kiểm transition. 3) Lưu event/audit. |
| Ngoại lệ | Nhảy trạng thái, batch đã đóng, actor không có quyền. |
| Hậu điều kiện | Batch mang trạng thái mới và traceability có thể sử dụng dữ liệu được phép. |

#### UC-FARM-07 — Quản lý chứng nhận

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Farmer, Admin |
| Mục tiêu | Theo dõi giấy chứng nhận và hiệu lực. |
| Luồng chính | 1) Farmer khai báo/nộp chứng nhận. 2) Admin xem/ra quyết định. 3) Hệ thống lưu ngày hiệu lực/hết hạn. 4) Cảnh báo gần hết hạn. |
| Ngoại lệ | Tài liệu thiếu, ngày không hợp lệ, chứng nhận trùng hoặc đã hết hạn. |
| Hậu điều kiện | Chứng nhận có trạng thái minh bạch cho profile/truy xuất theo policy. |

### A.4. Use case Warehouse

#### UC-WH-01 — Tạo hoặc cập nhật kho

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin/Warehouse Manager |
| Mục tiêu | Khai báo điểm lưu kho trong mạng lưới. |
| Luồng chính | 1) Nhập mã/tên/vị trí/capacity. 2) Validate. 3) Lưu trạng thái hoạt động. |
| Ngoại lệ | Code trùng, capacity sai, actor không có quyền. |
| Hậu điều kiện | Kho có thể được cấp access và liên kết inventory/shipment. |

#### UC-WH-02 — Cấp quyền kho cho nhân sự

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin/Warehouse Manager |
| Mục tiêu | Bảo đảm nhân sự chỉ thao tác kho đúng phạm vi. |
| Luồng chính | 1) Chọn kho. 2) Chọn user/role. 3) Cấp hoặc thu hồi assignment. 4) Audit. |
| Ngoại lệ | User không hợp lệ, cố cấp quyền vượt thẩm quyền, duplicate assignment. |
| Hậu điều kiện | Request kho của user được filter/authorize đúng. |

#### UC-WH-03 — Nhập kho

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Warehouse Staff |
| Mục tiêu | Ghi nhận hàng/batch đi vào kho. |
| Tiền điều kiện | Actor có access kho; lô/chứng từ hợp lệ. |
| Luồng chính | 1) Chọn nguồn hàng. 2) Kiểm đếm/chất lượng. 3) Tạo inbound receipt. 4) Gán vị trí. 5) Cập nhật tồn. |
| Ngoại lệ | Số lượng sai, batch không tồn tại, kho không có sức chứa, quality fail. |
| Hậu điều kiện | Tồn kho và chứng từ có thể truy vết. |

#### UC-WH-04 — Di chuyển tồn trong kho

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Warehouse Staff |
| Mục tiêu | Chuyển hàng giữa vị trí mà không làm mất dấu vết lot. |
| Luồng chính | 1) Chọn lot/vị trí nguồn. 2) Chọn vị trí đích. 3) Nhập số lượng. 4) Validate. 5) Tạo stock movement. |
| Ngoại lệ | Không đủ tồn, location đích bị khóa/không tương thích, quantity sai. |
| Hậu điều kiện | Inventory theo vị trí được cập nhật kèm audit. |

#### UC-WH-05 — Giữ tồn cho đơn hàng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Hệ thống/Order Service |
| Mục tiêu | Tránh oversell khi checkout đồng thời. |
| Luồng chính | 1) Nhận nhu cầu order. 2) Chọn tồn khả dụng theo rule/FEFO. 3) Tạo reservation. 4) Giảm available tăng reserved. |
| Ngoại lệ | Không đủ tồn, reservation timeout, order hủy. |
| Hậu điều kiện | Hàng được giữ tạm hoặc giải phóng đúng vòng đời. |

#### UC-WH-06 — Xuất kho

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Warehouse Staff |
| Mục tiêu | Đưa hàng khỏi kho cho shipment/đơn/chuyển kho. |
| Luồng chính | 1) Chọn chứng từ/order/shipment. 2) Gợi ý lot theo FEFO. 3) Kiểm đếm. 4) Xác nhận outbound. 5) Giảm tồn/tạo chứng từ. |
| Ngoại lệ | Hàng reserved cho order khác, lot bị quarantine, số lượng vượt tồn. |
| Hậu điều kiện | Có bằng chứng xuất kho và tham chiếu chuyến nếu giao vận. |

#### UC-WH-07 — Bàn giao cho Distributor

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Warehouse Staff, Distributor |
| Mục tiêu | Ghi nhận điểm chuyển trách nhiệm từ kho sang vận chuyển. |
| Luồng chính | 1) Mở shipment. 2) Kiểm hàng/QR. 3) Nhân sự kho xác nhận xuất. 4) Distributor xác nhận nhận. 5) Lưu handover event. |
| Ngoại lệ | Shipment sai distributor, QR không đúng, số lượng chênh. |
| Hậu điều kiện | Shipment đủ điều kiện chuyển sang in-transit theo rule. |

#### UC-WH-08 — Xử lý cảnh báo nhiệt độ kho

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Warehouse Staff/Manager |
| Mục tiêu | Xử lý cảnh báo điều kiện kho trước khi ảnh hưởng hàng. |
| Luồng chính | 1) Nhận alert. 2) Xem reading/rule/zone. 3) Kiểm tra thực tế. 4) Ghi nhận hành động. 5) Đóng/escalate alert. |
| Ngoại lệ | Sensor offline, alert lặp, cần cách ly hàng. |
| Hậu điều kiện | Có lịch sử phản hồi và quyết định chất lượng phù hợp. |

### A.5. Use case Distributor

#### UC-DIST-01 — Xem danh sách shipment được phân công

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor |
| Mục tiêu | Biết những chuyến cần xử lý. |
| Luồng chính | 1) Đăng nhập portal. 2) Gọi danh sách shipment. 3) Backend filter theo assignment. 4) UI hiển thị trạng thái, tuyến, ETA. |
| Ngoại lệ | Không có shipment, token hết hạn, query filter lỗi. |
| Hậu điều kiện | Actor có thể chọn shipment được phép xem. |

#### UC-DIST-02 — Xem chi tiết shipment

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor/Admin |
| Mục tiêu | Xem đầy đủ thông tin vận hành của một chuyến. |
| Tiền điều kiện | Actor có quyền vào shipment. |
| Luồng chính | 1) Mở shipment code. 2) Backend assert access. 3) Trả tuyến, hàng, trạng thái, tracking, receipt. |
| Ngoại lệ | Shipment không tồn tại, không được gán, actor không đủ quyền. |
| Hậu điều kiện | UI cho phép action theo state và role. |

#### UC-DIST-03 — Cập nhật trạng thái vận chuyển

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor/Admin |
| Mục tiêu | Phản ánh đúng giai đoạn shipment. |
| Luồng chính | 1) Chọn action trạng thái. 2) Backend check assignment/transition. 3) Lưu status + audit. 4) Phát notification sau commit. |
| Ngoại lệ | Nhảy trạng thái, shipment đã hoàn tất/hủy, actor sai quyền. |
| Hậu điều kiện | Dashboard/list/detail đồng bộ trạng thái mới. |

#### UC-DIST-04 — Tạo tracking event

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor |
| Mục tiêu | Cập nhật diễn biến hành trình. |
| Luồng chính | 1) Chọn shipment. 2) Nhập vị trí/thời gian/nhiệt độ/note. 3) Optional ảnh. 4) Validate. 5) Lưu event. |
| Ngoại lệ | GPS sai, nhiệt độ phi lý, thời gian thiếu, shipment không thuộc actor. |
| Hậu điều kiện | Timeline shipment có event mới và bên liên quan được cập nhật khi rule yêu cầu. |

#### UC-DIST-05 — Quét QR nhận hàng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor |
| Mục tiêu | Xác nhận nhận đúng hàng/chuyến từ kho. |
| Luồng chính | 1) Mở nhận hàng. 2) Quét QR. 3) Server kiểm hiệu lực/ngữ cảnh/assignment. 4) Hiển thị đối chiếu. 5) Xác nhận receipt. |
| Ngoại lệ | QR sai, hết hạn, đã sử dụng, shipment sai phân công. |
| Hậu điều kiện | Có receipt/handover event, không tạo trùng khi quét lại. |

#### UC-DIST-06 — Báo thiếu hàng hoặc chênh lệch

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor |
| Mục tiêu | Ghi nhận chênh lệch minh bạch tại điểm bàn giao/giao nhận. |
| Luồng chính | 1) Nhập số thực tế. 2) Chọn lý do. 3) Đính evidence. 4) Gửi request. 5) Admin/kho nhận notification. |
| Ngoại lệ | Quantity âm, không có reason/evidence bắt buộc, shipment sai quyền. |
| Hậu điều kiện | Có case đối soát thay vì sửa số liệu gốc âm thầm. |

#### UC-DIST-07 — Xác nhận giao/receipt

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor/Receiver theo quyền |
| Mục tiêu | Ghi nhận người nhận đã tiếp nhận shipment. |
| Luồng chính | 1) Đến điểm giao. 2) Chuyển delivered. 3) Nhập receiver, thời gian, QR/note/proof. 4) Validate. 5) Chuyển received nếu đáp ứng rule. |
| Ngoại lệ | Thiếu evidence bắt buộc, recipient data sai, shipment không đúng state. |
| Hậu điều kiện | Chuyến kết thúc với biên nhận có thể tra cứu. |

#### UC-DIST-08 — Chat điều phối theo shipment

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor, Admin |
| Mục tiêu | Trao đổi nhanh trong đúng ngữ cảnh chuyến. |
| Luồng chính | 1) Kết nối WS có JWT. 2) Subscribe kênh shipment. 3) Tải history. 4) Gửi tin WS hoặc REST fallback. 5) Backend commit. 6) Push echo/recipient. |
| Ngoại lệ | Token WS sai, mất mạng, rate limit, distributor không thuộc shipment. |
| Hậu điều kiện | Message lưu một lần, inbox/unread của từng actor cập nhật đúng. |

#### UC-DIST-09 — Xem hộp thư điều phối

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Distributor/Admin |
| Mục tiêu | Xem các hội thoại shipment cần phản hồi. |
| Luồng chính | 1) Mở Inbox. 2) Tải conversation theo quyền. 3) Sort tin mới nhất. 4) Tìm/lọc unread. 5) Mở shipment chat. |
| Ngoại lệ | Không có conversation, SSE/WS tạm ngắt, search không kết quả. |
| Hậu điều kiện | Actor biết số unread cá nhân và ưu tiên phản hồi. |

#### UC-DIST-10 — Xử lý reconnect realtime

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Frontend system |
| Mục tiêu | Khôi phục chat/notification sau mất mạng mà không trùng tin. |
| Luồng chính | 1) Nhận disconnect. 2) Hiển thị trạng thái. 3) Reconnect theo delay. 4) Subscribe lại. 5) Reload history/inbox. 6) Merge bằng server id. |
| Ngoại lệ | Token đã đổi, reconnect thất bại liên tiếp, pending message chưa xác nhận. |
| Hậu điều kiện | UI đồng bộ với server hoặc báo rõ yêu cầu retry. |

### A.6. Use case Admin

#### UC-ADM-01 — Quản lý người dùng

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin |
| Mục tiêu | Quản lý trạng thái tài khoản theo chính sách. |
| Luồng chính | 1) Tìm user. 2) Xem role/trạng thái. 3) Thực hiện action được cấp. 4) Audit. |
| Ngoại lệ | Admin không đủ cấp để sửa role nhạy cảm, user có ràng buộc dữ liệu. |
| Hậu điều kiện | User state cập nhật mà không phá lịch sử nghiệp vụ. |

#### UC-ADM-02 — Duyệt verification đối tác

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin |
| Mục tiêu | Quyết định hồ sơ Farmer/Distributor đủ điều kiện hợp tác. |
| Luồng chính | 1) Mở hồ sơ. 2) Kiểm tài liệu. 3) Approve/reject/request changes. 4) Lưu reason. 5) Thông báo applicant. |
| Ngoại lệ | Hồ sơ hết hạn/thiếu, Admin thay đổi state sai transition. |
| Hậu điều kiện | Hồ sơ có trạng thái rõ và quyền downstream cập nhật theo policy. |

#### UC-ADM-03 — Tạo và phân công shipment

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin/Điều phối viên |
| Mục tiêu | Khởi tạo một chuyến hợp lệ và giao đúng Distributor. |
| Luồng chính | 1) Chọn order/lô/kho/tuyến. 2) Nhập xe/tài xế/ETA. 3) Chọn Distributor. 4) Validate. 5) Lưu shipment. 6) Gửi notification assignment. |
| Ngoại lệ | Distributor inactive, order không sẵn sàng, shipment code trùng, kho/tuyến thiếu. |
| Hậu điều kiện | Distributor nhìn thấy shipment và có quyền thao tác theo state. |

#### UC-ADM-04 — Điều phối qua chat shipment

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin |
| Mục tiêu | Gửi hướng dẫn hoặc xử lý ngoại lệ theo đúng chuyến. |
| Luồng chính | 1) Mở tab điều phối. 2) Chọn shipment có Distributor. 3) Đọc/gửi chat. 4) Theo dõi unread/reply. |
| Ngoại lệ | Shipment chưa gán Distributor, token/socket lỗi, actor không đủ scope. |
| Hậu điều kiện | Hai bên có lịch sử trao đổi trong context shipment. |

#### UC-ADM-05 — Xử lý request hỗ trợ hoặc shortage

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin |
| Mục tiêu | Điều tra và ra quyết định ngoại lệ có căn cứ. |
| Luồng chính | 1) Nhận notification. 2) Mở dữ liệu shipment/order/kho/evidence. 3) Phân công xử lý. 4) Ghi quyết định. 5) Cập nhật các trạng thái liên quan theo rule. |
| Ngoại lệ | Evidence không đủ, dữ liệu nguồn mâu thuẫn, cần escalation. |
| Hậu điều kiện | Case có owner, timeline, kết quả và audit. |

#### UC-ADM-06 — Quản lý voucher/campaign

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin |
| Mục tiêu | Tạo và kiểm soát ưu đãi thương mại. |
| Luồng chính | 1) Nhập rule voucher. 2) Validate thời gian/quota/loại giảm. 3) Publish/activate. 4) Theo dõi dùng. 5) Tắt/điều chỉnh theo quyền. |
| Ngoại lệ | Code trùng, giảm vượt rule, thời gian chồng chéo hoặc campaign không hợp lệ. |
| Hậu điều kiện | Voucher được backend áp dụng theo điều kiện chốt. |

#### UC-ADM-07 — Quản lý nội dung công khai

| Thuộc tính | Nội dung |
|---|---|
| Actor chính | Admin/Content Manager |
| Mục tiêu | Duy trì trang thông tin, hướng dẫn và truyền thông. |
| Luồng chính | 1) Tạo/sửa content. 2) Preview. 3) Publish/archive. 4) Kiểm tra hiển thị công khai. |
| Ngoại lệ | Asset lỗi, nội dung thiếu, user không có quyền publish. |
| Hậu điều kiện | Nội dung public cập nhật có version/audit khi cần. |

---

## Phụ lục B. Ma trận yêu cầu chức năng

| ID | Nhóm | Yêu cầu chức năng | Mức ưu tiên |
|---|---|---|---|
| FR-001 | Auth | Hệ thống cho phép user đăng ký/đăng nhập bằng credential hợp lệ. | Must |
| FR-002 | Auth | Hệ thống từ chối user inactive hoặc token không hợp lệ. | Must |
| FR-003 | Catalog | Hệ thống hiển thị product active cho khách. | Must |
| FR-004 | Catalog | Hệ thống hỗ trợ tìm kiếm/lọc sản phẩm. | Should |
| FR-005 | Cart | Hệ thống kiểm số lượng hợp lệ trước checkout. | Must |
| FR-006 | Checkout | Backend tính lại giá và ưu đãi trước tạo order. | Must |
| FR-007 | Payment | Payment result được xác minh ở backend. | Must |
| FR-008 | Order | Customer chỉ truy cập order thuộc quyền sở hữu. | Must |
| FR-009 | Trace | QR hiển thị dữ liệu truy xuất theo phạm vi công bố. | Must |
| FR-010 | Trace | QR không hợp lệ không trả dữ liệu nội bộ. | Must |
| FR-011 | Farmer | Farmer quản lý farm thuộc quyền sở hữu. | Must |
| FR-012 | Farmer | Farmer tạo batch và log canh tác. | Must |
| FR-013 | Farmer | Admin duyệt verification/certificate theo quy trình. | Must |
| FR-014 | Warehouse | Warehouse Staff chỉ thao tác kho được gán. | Must |
| FR-015 | Warehouse | Hệ thống lưu inbound/outbound receipt. | Must |
| FR-016 | Warehouse | Hệ thống quản lý tồn theo lot/vị trí khi dữ liệu hỗ trợ. | Must |
| FR-017 | Warehouse | Hệ thống hỗ trợ FEFO khi xuất hàng. | Should |
| FR-018 | Warehouse | Hệ thống tạo cảnh báo monitoring/risk. | Should |
| FR-019 | Distributor | Distributor chỉ thấy shipment được phân công. | Must |
| FR-020 | Distributor | Shipment tuân thủ state transition hợp lệ. | Must |
| FR-021 | Distributor | Hệ thống lưu tracking event và receipt. | Must |
| FR-022 | Distributor | Hệ thống hỗ trợ QR tiếp nhận hàng. | Must |
| FR-023 | Distributor | Hệ thống xử lý shortage có evidence. | Should |
| FR-024 | Chat | Admin và Distributor chat theo shipment. | Must |
| FR-025 | Chat | Chat dùng JWT, reconnect và dedupe message. | Must |
| FR-026 | Chat | Unread được tính theo từng recipient. | Must |
| FR-027 | Realtime | Notification cập nhật UI sau commit. | Should |
| FR-028 | Voucher | Voucher kiểm thời hạn/quota/điều kiện server-side. | Must |
| FR-029 | Loyalty | Cộng/trừ điểm có nguồn tham chiếu/audit. | Should |
| FR-030 | Review | Customer review theo điều kiện hợp lệ. | Should |
| FR-031 | Admin | Admin quản lý user/role theo scope. | Must |
| FR-032 | Admin | Admin phân công shipment và điều phối ngoại lệ. | Must |
| FR-033 | Content | Hệ thống quản lý nội dung công khai. | Should |
| FR-034 | Observability | Hệ thống log lỗi mà không lộ secret. | Must |
| FR-035 | Audit | Action nhạy cảm có dấu vết actor/thời gian. | Must |

---

## Phụ lục C. Ma trận yêu cầu phi chức năng

| ID | Nhóm | Yêu cầu |
|---|---|---|
| NFR-001 | Security | Mọi endpoint protected xác thực token và kiểm role/ownership. |
| NFR-002 | Security | Không log password, token, secret hoặc dữ liệu thanh toán nhạy cảm. |
| NFR-003 | Consistency | Các action cập nhật trạng thái/tồn/payment phải có transaction phù hợp. |
| NFR-004 | Reliability | Realtime có reconnect; REST history là nguồn khôi phục state. |
| NFR-005 | Reliability | Request retry không tạo bản ghi trùng ở các luồng có idempotency. |
| NFR-006 | Performance | Danh sách có filter/search/pagination khi dữ liệu tăng. |
| NFR-007 | Performance | Chat và inbox index theo shipment/sent time/recipient. |
| NFR-008 | Usability | Màn hình có loading, empty, error và retry state. |
| NFR-009 | Usability | Trạng thái nghiệp vụ hiển thị nhãn dễ hiểu, không chỉ enum kỹ thuật. |
| NFR-010 | Auditability | Event quan trọng có actor, timestamp và object reference. |
| NFR-011 | Privacy | Location/phone/document chỉ hiển thị cho role cần biết. |
| NFR-012 | Maintainability | API, type, service và UI dùng naming/domain nhất quán. |
| NFR-013 | Testability | Có test case cho authorization, transition, duplicate/retry và error. |
| NFR-014 | Observability | Có healthcheck, log structured và metric phù hợp khi vận hành. |
| NFR-015 | Compatibility | UI đáp ứng thiết bị phổ biến; thao tác field ưu tiên đơn giản, rõ ràng. |
