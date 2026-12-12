# Đặc tả nghiệp vụ đầy đủ — Phân hệ Nhà phân phối (Distributor)

> **Phạm vi tài liệu:** Distributor Portal của AgriTrace AI, bao gồm điều phối chuyến hàng, tiếp nhận hàng, theo dõi chuỗi lạnh, giao nhận, QR, lịch sử, trao đổi điều phối thời gian thực và thông báo.
>
> **Đối tượng sử dụng:** Product Owner, BA, QA, Backend Developer, Frontend Developer, vận hành kho, điều phối viên và đối tác vận chuyển.
>
> **Nguyên tắc đọc tài liệu:** Các mục gắn nhãn **[Hiện có]** mô tả chức năng đã hiện diện trong source/API. Các mục gắn nhãn **[Quy tắc nghiệp vụ]** là điều kiện bắt buộc khi phát triển hoặc kiểm thử. Các mục gắn nhãn **[Mở rộng]** là định hướng sau V1, không được hiểu là đã triển khai nếu chưa có ticket riêng.

---

## 1. Mục tiêu nghiệp vụ

Nhà phân phối là mắt xích chịu trách nhiệm biến một đơn hàng hoặc một lô hàng đã sẵn sàng xuất kho thành một hành trình giao nhận có thể kiểm soát, có bằng chứng và có khả năng truy xuất. Phân hệ Distributor không chỉ là màn hình đổi trạng thái đơn; đây là nơi ghi nhận trách nhiệm vận chuyển, điều kiện chuỗi lạnh, các điểm dừng, chênh lệch số lượng, xác nhận người nhận và trao đổi với điều phối viên.

Các mục tiêu chính của phân hệ là:

1. Bảo đảm người vận chuyển chỉ nhìn thấy và thao tác trên các chuyến hàng được phân công cho chính mình.
2. Cho phép bộ phận điều phối/Admin tạo, phân công, theo dõi và can thiệp vào hành trình giao nhận.
3. Ghi lại đầy đủ lịch sử vận chuyển: thời gian, vị trí, nhiệt độ, độ ẩm, ghi chú, ảnh bằng chứng và trạng thái.
4. Hạn chế thất thoát hoặc sai lệch qua quy trình quét QR, đối chiếu số lượng và xác nhận người nhận.
5. Hiển thị dữ liệu thời gian thực để Distributor, Admin và các bên liên quan không phải tự làm mới trang thủ công.
6. Tách rõ trao đổi vận chuyển theo `shipmentCode` khỏi trao đổi thương mại/chăm sóc khách theo `orderCode`.
7. Duy trì dữ liệu đủ tin cậy để phục vụ truy xuất nguồn gốc, xử lý khiếu nại, đánh giá chất lượng và đối soát sau giao hàng.

### 1.1. Giá trị mà nghiệp vụ cần đạt

Một chuyến hàng tốt không chỉ có trạng thái “đã giao”. Hệ thống cần trả lời được các câu hỏi sau mà không phụ thuộc vào trí nhớ của tài xế:

- Ai phụ trách chuyến hàng này và được phân công vào lúc nào?
- Hàng được nhận từ kho/điểm xuất nào, đi đến đâu, bằng xe nào?
- Tại thời điểm nhận hàng, mã QR có hợp lệ không và có thuộc đúng chuyến không?
- Trong quá trình di chuyển, tình trạng hàng hóa và điều kiện nhiệt độ có được cập nhật không?
- Chuyến đang ở giai đoạn chuẩn bị, đang vận chuyển, đã đến điểm giao hay đã được tiếp nhận?
- Người nhận là ai, nhận bao nhiêu hàng, thời điểm nhận là khi nào và có bằng chứng gì?
- Nếu bị thiếu hàng, hỏng hàng, chậm chuyến hoặc đổi tuyến, ai đã báo và ai đã xử lý?
- Admin đã gửi hướng dẫn gì, Distributor đã phản hồi gì, và mỗi bên đã đọc thông tin đó hay chưa?

---

## 2. Vai trò, thuật ngữ và phạm vi quyền hạn

### 2.1. Các vai trò tham gia

| Vai trò | Trách nhiệm chính trong phân hệ Distributor | Không được làm |
|---|---|---|
| **Distributor** | Nhận các chuyến được giao, cập nhật hành trình, trạng thái, QR, bằng chứng giao nhận và trao đổi với điều phối viên. | Không được truy cập chuyến của Distributor khác; không được tự gán mình vào chuyến; không được sửa dữ liệu đã khóa sau khi hoàn tất nếu không có quyền đặc biệt. |
| **Admin / Điều phối viên** | Tạo hoặc điều chỉnh chuyến, phân công Distributor, giám sát, trao đổi điều phối, xử lý ngoại lệ và xem toàn bộ chuyến thuộc phạm vi quản trị. | Không được dùng quyền Admin để sửa lịch sử theo cách làm mất dấu vết nghiệp vụ. |
| **Warehouse Staff** | Chuẩn bị hàng, bàn giao hàng và có thể phối hợp theo dõi chuyến gắn với kho. | Không thay Distributor xác nhận giao cuối nếu quy trình không cấp quyền. |
| **Receiver / Điểm nhận** | Nhận hàng, xác nhận thông tin thực tế, phản ánh chênh lệch hoặc hư hỏng khi có. | Không có quyền truy cập toàn bộ portal Distributor trừ khi có tài khoản hợp lệ. |
| **Customer** | Theo dõi tiến trình đơn hàng ở mức được công bố; có thể thấy thông tin truy xuất phù hợp. | Không xem tin điều phối nội bộ, dữ liệu cá nhân tài xế hoặc thông tin nhạy cảm của các chuyến khác. |

### 2.2. Thuật ngữ chuẩn

| Thuật ngữ | Ý nghĩa nghiệp vụ |
|---|---|
| **Order / Đơn hàng** | Giao dịch thương mại với khách hàng. Một đơn có thể được giao bằng một hoặc nhiều chuyến tùy mô hình vận hành. |
| **Shipment / Chuyến hàng** | Đơn vị vận hành vận chuyển, định danh bằng `shipmentCode`. Đây là ngữ cảnh chính của Distributor Portal. |
| **Lot / Lô hàng** | Lô nông sản có thông tin nguồn gốc, sản xuất, chất lượng và hạn dùng. Một chuyến có thể mang một hoặc nhiều lô. |
| **Tracking event / Sự kiện hành trình** | Một lần ghi nhận vị trí, điều kiện vận chuyển hoặc diễn biến nghiệp vụ trong hành trình. |
| **Receipt / Biên nhận** | Bằng chứng người nhận đã tiếp nhận hàng, gồm tối thiểu thời điểm và người nhận; có thể gồm QR, ảnh, số điện thoại và ghi chú. |
| **Proof photo / Ảnh bằng chứng** | Ảnh giao nhận, niêm phong, nhiệt kế, hàng hư hỏng hoặc tài liệu liên quan. |
| **Cold chain / Chuỗi lạnh** | Kiểm soát điều kiện bảo quản, đặc biệt nhiệt độ, trong quá trình di chuyển. |
| **Inbox điều phối** | Danh sách hội thoại giữa Admin và Distributor, nhóm theo `shipmentCode`. |
| **Unread / Chưa đọc** | Tin nhắn đến mà đúng người dùng hiện tại chưa đánh dấu đọc. Không được dùng một cờ chung nếu có nhiều Admin. |

### 2.3. Nguyên tắc định danh

- `shipmentCode` là khóa nghiệp vụ của hành trình và là ngữ cảnh bắt buộc của chat điều phối.
- `orderCode` là mã đơn thương mại; có thể được hiển thị trên shipment để truy vết nhưng không thay thế `shipmentCode` trong quyền truy cập chat.
- Mã nhập từ người dùng phải được trim khoảng trắng đầu/cuối trước khi xử lý.
- Email định danh actor phải được chuẩn hóa nhất quán, ưu tiên lưu ở dạng chữ thường.
- Client không được tự tin vào mã gửi lên: backend luôn xác minh shipment tồn tại, actor đang hoạt động và actor có quyền trên shipment đó.

---

## 3. Bản đồ chức năng Distributor Portal

Distributor Portal bao gồm các khu vực nghiệp vụ sau:

| Khu vực | Mục đích | Kết quả mong muốn |
|---|---|---|
| **Tổng quan vận chuyển** | Cung cấp bức tranh hoạt động ngay khi đăng nhập. | Distributor biết ngay có bao nhiêu chuyến chờ xử lý, đang đi, đã giao, quá hạn hoặc cần tiếp nhận. |
| **Quản lý đơn hàng** | Xem các đơn liên quan tới trách nhiệm giao nhận. | Người vận chuyển hiểu đơn nào đang cần xử lý và liên kết với chuyến tương ứng. |
| **Quản lý vận chuyển** | Danh sách và chi tiết shipment. | Có thể lọc, tìm, xem tuyến, hàng, xe, nhiệt độ, lịch sử và hành động theo trạng thái. |
| **Tiếp nhận hàng & QR** | Xác nhận nhận bàn giao bằng mã QR. | Giảm giao nhầm, đảm bảo đúng hàng–đúng chuyến–đúng người nhận. |
| **Hộp thư điều phối** | Trao đổi Admin ↔ Distributor theo chuyến. | Chỉ dẫn, phản hồi và xử lý bất thường đến ngay, có lịch sử và quyền truy cập rõ ràng. |
| **Lịch sử vận chuyển** | Xem các chuyến đã kết thúc hoặc đã hủy. | Hỗ trợ đối soát, tra cứu và xử lý khiếu nại. |
| **Sản phẩm & truy xuất** | Tra cứu dữ liệu lô/sản phẩm liên quan. | Xác minh lô hàng, chất lượng, nguồn gốc và thông tin có thể công bố. |
| **Thông báo** | Tổng hợp các sự kiện cần chú ý. | Không bỏ lỡ phân công mới, tin nhắn, thay đổi trạng thái hay cảnh báo quá hạn. |
| **Cài đặt tài khoản** | Quản lý thông tin tài khoản và dữ liệu liên hệ được phép sửa. | Dữ liệu tài xế/đơn vị vận chuyển chính xác để vận hành. |

---

## 4. Luồng nghiệp vụ tổng thể từ đơn đến giao nhận

```mermaid
flowchart TD
    A[Đơn hàng đủ điều kiện giao] --> B[Kho chuẩn bị / giữ hàng theo FEFO]
    B --> C[Admin tạo hoặc xác nhận shipment]
    C --> D[Phân công Distributor]
    D --> E[Distributor nhận thông báo và xem chuyến]
    E --> F[Nhận bàn giao hàng / quét QR]
    F --> G[Chuyển trạng thái IN_TRANSIT]
    G --> H[Cập nhật tracking, nhiệt độ, ghi chú, ảnh]
    H --> I{Đến điểm giao?}
    I -- Chưa --> H
    I -- Có --> J[Chuyển DELIVERED]
    J --> K[Người nhận xác nhận / nhập biên nhận]
    K --> L[Chuyển RECEIVED]
    L --> M[Lưu lịch sử, số liệu dashboard, truy xuất]
```

### 4.1. Điểm kiểm soát bắt buộc

1. Không có phân công hợp lệ thì Distributor không được nhận hoặc thay đổi shipment.
2. QR nhận hàng phải được đối chiếu với ngữ cảnh giao nhận; quét thành công không được mặc định đồng nghĩa với “đã giao cho khách”.
3. Thay đổi trạng thái phải theo chiều tiến trình cho phép, không được nhảy cóc hay quay lùi tùy ý.
4. Mỗi tracking event cần giữ thời gian tạo và actor tạo để phục vụ kiểm toán.
5. Khi hoàn tất, các bằng chứng nhận hàng phải gắn với shipment; không gắn vào đơn hàng không liên quan.
6. Nếu có chênh lệch số lượng, không được âm thầm sửa số nhận; phải ghi nhận lý do và dữ liệu đối chiếu.
7. Tin chat, notification hoặc SSE chỉ được phát sau khi thay đổi dữ liệu đã commit thành công.

---

## 5. Dashboard vận chuyển

### 5.1. Mục tiêu của màn tổng quan

Dashboard không thay thế danh sách shipment; nó hỗ trợ ra quyết định nhanh. Một Distributor khi vào portal cần nhìn thấy việc cần làm hôm nay, tình trạng rủi ro và các chuyến không thể bỏ qua. Các chỉ số không chỉ là số trang trí: mỗi chỉ số phải có thể nhấp để dẫn tới danh sách dữ liệu nguồn.

### 5.2. Chỉ số nghiệp vụ

| Chỉ số | Định nghĩa | Cách dùng |
|---|---|---|
| **Chuyến đang hoạt động** | Shipment ở `PREPARING`, `IN_TRANSIT` hoặc giai đoạn cần hành động tùy cấu hình. | Ưu tiên điều phối công việc trong ngày. |
| **Chuyến đang chuẩn bị** | Shipment `PREPARING`. | Nhắc tài xế/kho về các đơn chờ bàn giao. |
| **Đã giao hôm nay** | Shipment chuyển `DELIVERED` hoặc `RECEIVED` trong ngày, theo định nghĩa báo cáo đã chốt. | Đánh giá năng suất giao nhận. |
| **Chờ tiếp nhận** | Shipment `DELIVERED` nhưng chưa `RECEIVED`. | Phát hiện điểm giao chưa xác nhận hoặc thiếu biên nhận. |
| **Nhiệt độ trung bình** | Trung bình của các lần đo hợp lệ trên shipment đang theo dõi. | Phát hiện nguy cơ vi phạm chuỗi lạnh. |
| **Chuyến quá hạn** | ETA đã qua nhưng shipment chưa hoàn tất. | Ưu tiên liên hệ và xử lý ngoại lệ. |
| **Tin điều phối chưa đọc** | Tổng unread theo actor hiện tại trong Inbox shipment chat. | Không bỏ lỡ chỉ dẫn từ Admin. |

### 5.3. Quy tắc hiển thị

- Chỉ hiển thị dữ liệu thuộc quyền actor hiện tại, trừ Admin được cấp quyền giám sát.
- Số liệu phải đồng bộ với danh sách chi tiết; không dùng một thuật toán khác khiến dashboard và danh sách mâu thuẫn.
- Nếu chưa có dữ liệu, hiển thị trạng thái trống rõ ràng thay vì `0` có thể gây hiểu nhầm rằng hệ thống đã tính toán hoàn chỉnh.
- Những chỉ số có độ trễ hoặc cập nhật theo đợt phải ghi rõ “cập nhật lúc …” nếu UI có hiển thị thời điểm đồng bộ.

---

## 6. Quản lý shipment

### 6.1. Dữ liệu cốt lõi của một shipment

Một chuyến hàng cần tối thiểu các nhóm dữ liệu sau:

| Nhóm | Trường nghiệp vụ tiêu biểu | Ý nghĩa |
|---|---|---|
| Nhận diện | `shipmentCode`, mã đơn liên quan, mã lô | Dùng để liên kết mọi thao tác và truy xuất. |
| Phân công | Distributor, tài xế, số điện thoại, xe | Xác định bên chịu trách nhiệm thực hiện. |
| Tuyến | Điểm đi, kho đi, điểm đến, kho đến | Xác định ngữ cảnh vận hành và điều hướng. |
| Hàng hóa | Tóm tắt sản phẩm, lot code, số lượng kế hoạch | Đối chiếu với lúc giao nhận. |
| Thời gian | Thời điểm xuất, ETA, thời điểm đến thực tế | Đo SLA và phát hiện trễ. |
| Điều kiện | Nhiệt độ, độ ẩm nếu có, yêu cầu bảo quản | Bảo đảm chuỗi lạnh. |
| Trạng thái | `PREPARING`, `IN_TRANSIT`, `DELIVERED`, `RECEIVED`, `CANCELLED` | Điều khiển hành động được phép. |
| Minh chứng | tracking events, ảnh, receipt, QR | Kiểm toán và giải quyết tranh chấp. |

### 6.2. Danh sách shipment

Danh sách shipment cần hỗ trợ tối thiểu:

- Tìm theo `shipmentCode`, `orderCode`, biển số xe, tên tài xế, điểm đi hoặc điểm đến khi dữ liệu phù hợp.
- Lọc theo trạng thái, khoảng thời gian, tuyến hoặc tình trạng quá hạn khi nghiệp vụ yêu cầu.
- Sắp xếp ưu tiên: chuyến cần xử lý, quá hạn, sắp đến ETA, sau đó mới đến dữ liệu lịch sử.
- Hiển thị nhận diện rõ: mã chuyến, đơn liên quan, tuyến, tài xế, phương tiện, trạng thái, ETA và nhiệt độ mới nhất.
- Không hiển thị shipment của Distributor khác dù người dùng cố thay đổi query parameter hoặc URL.

### 6.3. Chi tiết shipment

Màn chi tiết là hồ sơ vận hành của chuyến. Nó nên có các vùng thông tin sau:

1. **Header:** mã chuyến, trạng thái, mức độ ưu tiên, tuyến đường, ETA, tài xế/xe.
2. **Hàng hóa:** đơn liên quan, lô, sản phẩm tóm tắt, số lượng dự kiến, số lượng nhận thực tế nếu có.
3. **Hành trình:** timeline các tracking event theo thời gian tăng dần hoặc giao diện mới nhất ở trên nhưng phải ghi rõ cách sắp xếp.
4. **Điều kiện chuỗi lạnh:** nhiệt độ mới nhất, ngưỡng cảnh báo và lịch sử đo nếu được cung cấp.
5. **Biên nhận:** người nhận, thời gian, số điện thoại, QR, ảnh và ghi chú.
6. **Ngoại lệ:** thiếu hàng, hỏng hàng, hỗ trợ hoặc ghi chú điều phối.
7. **Trao đổi điều phối:** chat Admin ↔ Distributor theo chính `shipmentCode`.

### 6.4. Tạo và chỉnh sửa shipment

Việc tạo/chỉnh sửa shipment thường do Admin hoặc điều phối viên thực hiện. Distributor chỉ có thể chỉnh các trường được cấp quyền, ví dụ dữ liệu thực tế trong hành trình. Điều này tránh tình trạng một tài xế đổi tuyến, người phụ trách hoặc số lượng kế hoạch mà không có kiểm soát.

**Quy tắc bắt buộc:**

- Không tạo shipment thiếu mã nghiệp vụ, điểm đi, điểm đến hoặc dữ liệu phân công cần thiết.
- Nếu shipment gắn với đơn/lô, hệ thống phải kiểm tra tham chiếu tồn tại và hợp lệ.
- Không đổi Distributor sau khi chuyến đã có event quan trọng nếu không ghi audit hoặc không thông báo cho các bên liên quan.
- Nếu thay đổi tài xế/xe giữa hành trình, cần tạo event hoặc ghi chú để lịch sử không bị đứt đoạn.
- Mọi cập nhật phải kiểm tra actor có quyền trên shipment tại thời điểm xử lý, không chỉ kiểm tra vai trò chung.

---

## 7. Vòng đời và chuyển trạng thái shipment

### 7.1. Trạng thái chuẩn

| Mã trạng thái | Nhãn hiển thị | Ý nghĩa | Actor thường thao tác |
|---|---|---|---|
| `PREPARING` | Đang chuẩn bị | Hàng/chuyến đang chờ sẵn sàng bàn giao hoặc hoàn tất chuẩn bị. | Admin, kho, Distributor theo quyền. |
| `IN_TRANSIT` | Đang vận chuyển | Distributor đã nhận trách nhiệm di chuyển hàng hóa. | Distributor hoặc Admin. |
| `DELIVERED` | Đã giao - chờ tiếp nhận | Hàng đã đến điểm giao nhưng chưa có xác nhận tiếp nhận cuối cùng. | Distributor hoặc Admin theo quy trình. |
| `RECEIVED` | Đã tiếp nhận | Điểm nhận đã được xác nhận, có biên nhận phù hợp. | Distributor/receiver theo quy trình; Admin giám sát. |
| `CANCELLED` | Đã hủy | Chuyến bị hủy theo quy trình. | Admin; Distributor chỉ đề xuất/hỗ trợ nếu không được cấp quyền hủy. |

### 7.2. Sơ đồ chuyển trạng thái hợp lệ

```mermaid
stateDiagram-v2
    [*] --> PREPARING
    PREPARING --> IN_TRANSIT: Đã bàn giao và khởi hành
    PREPARING --> CANCELLED: Hủy trước khi xuất phát
    IN_TRANSIT --> DELIVERED: Đến điểm giao
    IN_TRANSIT --> CANCELLED: Hủy theo ngoại lệ được duyệt
    DELIVERED --> RECEIVED: Có xác nhận tiếp nhận
    RECEIVED --> [*]
    CANCELLED --> [*]
```

### 7.3. Ma trận chuyển trạng thái

| Từ trạng thái | Được chuyển tới | Không được chuyển trực tiếp tới | Lý do |
|---|---|---|---|
| `PREPARING` | `IN_TRANSIT`, `CANCELLED` | `DELIVERED`, `RECEIVED` | Không thể xác nhận đã giao/nhận khi chưa khởi hành. |
| `IN_TRANSIT` | `DELIVERED`, `CANCELLED` | `PREPARING`, `RECEIVED` | Không quay lùi tiến trình tự do; nhận hàng cần đi qua điểm giao. |
| `DELIVERED` | `RECEIVED` | `PREPARING`, `IN_TRANSIT`, `CANCELLED` theo luồng chuẩn | Đang chờ xác nhận nhận; ngoại lệ cần quy trình riêng. |
| `RECEIVED` | Không có | Mọi trạng thái khác | Đây là trạng thái kết thúc nghiệp vụ chuẩn. |
| `CANCELLED` | Không có | Mọi trạng thái khác | Hủy là trạng thái kết thúc; nếu cần giao lại nên tạo chuyến mới có liên kết tham chiếu. |

### 7.4. Quy tắc chống sai trạng thái

- Backend phải là nơi quyết định chuyển trạng thái có hợp lệ, không dựa vào việc frontend đã ẩn nút.
- Tracking event có thể phản ánh vị trí/điều kiện nhưng không được tự ý đổi trạng thái shipment trừ khi API nghiệp vụ quy định rõ.
- Không được đặt `RECEIVED` nếu thiếu thông tin biên nhận bắt buộc theo cấu hình vận hành.
- Một request lặp lại do mất mạng cần được xử lý idempotent hoặc trả kết quả rõ ràng, không tạo hai trạng thái/biên nhận mâu thuẫn.
- Với hành động hủy, cần ghi lý do, actor, thời điểm và tác động tới đơn/lô liên quan.

---

## 8. Tiếp nhận hàng và quét QR

### 8.1. Mục đích

Quét QR là điểm kiểm soát giữa kho và Distributor hoặc giữa Distributor và điểm nhận. Nó giúp giảm nguy cơ nhận nhầm lô, nhầm chuyến, bàn giao sai tài xế hoặc dùng chứng từ không thuộc hàng đang xử lý.

### 8.2. Luồng tiếp nhận từ kho

```mermaid
sequenceDiagram
    actor Warehouse as Nhân viên kho
    actor Distributor as Distributor
    participant FE as Distributor Portal
    participant API as Backend API
    participant DB as Database

    Warehouse->>Distributor: Bàn giao hàng và QR
    Distributor->>FE: Mở Tiếp nhận hàng & QR
    Distributor->>FE: Quét hoặc nhập QR
    FE->>API: Xác thực QR / mã shipment
    API->>DB: Kiểm tra mã, trạng thái, phân công, hiệu lực
    DB-->>API: Kết quả đối chiếu
    API-->>FE: Hợp lệ / từ chối có lý do
    Distributor->>FE: Xác nhận tiếp nhận
    FE->>API: Lưu receipt / event tiếp nhận
    API->>DB: Commit dữ liệu và audit
    API-->>FE: Trạng thái cập nhật thành công
```

### 8.3. Dữ liệu cần kiểm tra khi quét

1. Mã QR có tồn tại, còn hiệu lực và không bị thu hồi hay không.
2. QR có tham chiếu đúng shipment/lô/biên bản đang thao tác hay không.
3. Shipment có được gán cho Distributor hiện tại hoặc actor có quyền tương đương không.
4. Shipment có đang ở trạng thái cho phép nhận hàng không.
5. QR có bị sử dụng lại trái phép không; trường hợp quét lại hợp lệ phải trả kết quả idempotent, không tạo receipt trùng.
6. Nếu QR chỉ dùng để tra cứu, UI phải phân biệt với QR là bằng chứng giao nhận.

### 8.4. Quy tắc tiếp nhận

- Không cho phép “xác nhận nhận” chỉ bằng cách nhập tay `shipmentCode` nếu quy trình bắt buộc QR; chỉ cho phép phương án dự phòng có quyền và lý do.
- Khi số lượng thực tế khác số kế hoạch, Distributor phải tạo luồng chênh lệch thay vì xác nhận im lặng.
- Ảnh bằng chứng không bắt buộc trong mọi trường hợp, nhưng phải bắt buộc khi có thiếu hàng, hỏng hàng, niêm phong rách hoặc tranh chấp.
- Dữ liệu người nhận gồm tên và thời điểm nhận là tối thiểu; số điện thoại/ảnh/ghi chú áp dụng theo chính sách vận hành và pháp lý.
- Không lưu dữ liệu QR nhạy cảm ra log ứng dụng nếu nó có thể bị tái sử dụng.

---

## 9. Theo dõi hành trình, vị trí và chuỗi lạnh

### 9.1. Tracking event

Mỗi tracking event là một lát cắt sự thật tại thời điểm phát sinh. Event nên hỗ trợ các thông tin:

| Trường | Ý nghĩa | Quy tắc |
|---|---|---|
| `eventTime` | Thời điểm thực tế của diễn biến | Bắt buộc; phải nhất quán múi giờ, khuyến nghị lưu UTC. |
| `location` | Mô tả điểm dừng/vị trí | Có thể là địa chỉ, điểm giao, khu vực hoặc mô tả vận hành. |
| `latitude`, `longitude` | Tọa độ GPS | Phải được kiểm tra phạm vi hợp lệ nếu có. |
| `accuracyMeters` | Độ chính xác GPS | Cần hiển thị để vận hành biết độ tin cậy vị trí. |
| `temperatureC` | Nhiệt độ khoang hàng | Không được chấp nhận giá trị phi lý; ngưỡng cảnh báo tùy mặt hàng. |
| `humidityPercent` | Độ ẩm nếu thiết bị hỗ trợ | Giá trị phải nằm trong khoảng hợp lệ. |
| `status` | Trạng thái ghi nhận cùng event | Không thay thế API chuyển trạng thái nếu không được thiết kế như vậy. |
| `note` | Diễn giải sự kiện | Không chứa bí mật, thông tin thẻ hoặc dữ liệu cá nhân không cần thiết. |
| `proofPhotoUrl` | Bằng chứng ảnh | Phải gắn với quyền xem phù hợp và chính sách lưu trữ. |

### 9.2. Quy tắc chất lượng dữ liệu GPS

- Không coi GPS là tuyệt đối: cần lưu `accuracyMeters` nếu thiết bị gửi được.
- Nếu ứng dụng không lấy được vị trí, cho phép ghi chú thủ công nhưng phải hiển thị đó là dữ liệu nhập tay.
- Không được đè event cũ; nếu nhập sai, tạo event điều chỉnh/audit thay vì thay thế mất dấu vết.
- Dữ liệu vị trí là dữ liệu nhạy cảm vận hành. Chỉ người có quyền mới xem vị trí chi tiết theo chính sách tổ chức.

### 9.3. Kiểm soát nhiệt độ chuỗi lạnh

Với nông sản yêu cầu lạnh, nhiệt độ là dữ liệu chất lượng chứ không chỉ là trường thông tin. Hệ thống cần hỗ trợ:

- Ghi nhận nhiệt độ tại thời điểm nhận hàng, trong quá trình đi, khi đến điểm giao và khi có sự cố.
- Hiển thị nhiệt độ mới nhất cùng thời gian đo để tránh hiểu nhầm số liệu cũ là hiện tại.
- Cảnh báo khi vượt ngưỡng cấu hình của sản phẩm/lô hoặc khi thiếu dữ liệu quá lâu.
- Giữ nguyên lịch sử đo để QA/Admin đánh giá cả quá trình, không chỉ một con số trung bình.
- Liên kết ảnh nhiệt kế/thiết bị khi có tranh chấp hoặc kiểm định.

**Ví dụ nghiệp vụ:** Chuyến chở rau cần duy trì 2°C–5°C. Nếu event ghi nhận 8°C trong 30 phút, hệ thống không tự khẳng định hàng hỏng, nhưng phải tạo cờ rủi ro, thông báo Admin và yêu cầu đánh giá chất lượng trước khi đóng sự cố.

---

## 10. Giao hàng, biên nhận và xử lý chênh lệch

### 10.1. Phân biệt “đã giao” và “đã tiếp nhận”

`DELIVERED` nghĩa là Distributor đã đến và thực hiện bàn giao tại điểm giao. `RECEIVED` nghĩa là phía nhận đã xác nhận tiếp nhận theo điều kiện quy định. Việc tách hai trạng thái giúp xử lý các tình huống phổ biến: người nhận chưa có mặt, hàng đang chờ kiểm đếm, người nhận phản ánh chênh lệch, hoặc proof-of-delivery chưa đủ.

### 10.2. Dữ liệu biên nhận

| Dữ liệu | Tối thiểu / điều kiện | Ý nghĩa |
|---|---|---|
| Tên người nhận | Tối thiểu | Xác định người đã tiếp nhận. |
| Thời điểm nhận | Tối thiểu | Phục vụ SLA, tra cứu, đối soát. |
| Số điện thoại | Theo chính sách | Hỗ trợ liên hệ; cần bảo vệ dữ liệu cá nhân. |
| QR / mã xác nhận | Khi quy trình yêu cầu | Ràng buộc xác nhận với chứng từ hoặc shipment đúng. |
| Ảnh bằng chứng | Khuyến nghị; có thể bắt buộc với ngoại lệ | Xác nhận hàng, chữ ký, vị trí hoặc tình trạng bao bì. |
| Ghi chú | Tùy chọn nhưng cần khi có đặc biệt | Ví dụ: giao bảo vệ nhận hộ, chờ kiểm đếm, hẹn lại. |

### 10.3. Chênh lệch và thiếu hàng

Khi số lượng thực nhận khác kế hoạch, Distributor phải đi qua luồng đối soát, không được tự sửa “số lượng kế hoạch” cho khớp thực tế. Luồng tối thiểu:

1. Ghi nhận số lượng thực tế và loại chênh lệch.
2. Nhập lý do có cấu trúc: thiếu khi xuất kho, thất thoát/nhầm trong vận chuyển, từ chối một phần, hàng hỏng hoặc chưa kiểm xong.
3. Đính kèm ảnh/biên bản nếu chính sách yêu cầu.
4. Thông báo điều phối/Admin.
5. Chỉ người có thẩm quyền mới đóng hoặc chấp nhận kết quả đối soát.
6. Lịch sử cần giữ cả kế hoạch ban đầu, số thực nhận, actor xác nhận và quyết định cuối.

### 10.4. Hủy chuyến và giao lại

- Hủy không được dùng để che lỗi giao nhận; phải ghi nhận lý do và thời điểm.
- Shipment `CANCELLED` không quay lại `IN_TRANSIT`. Nếu cần giao lại, tạo shipment mới liên kết với chuyến đã hủy để truy xuất.
- Nếu hàng đã được nhận một phần, không dùng hủy chuyến để kết thúc toàn bộ nghiệp vụ mà không có biên bản phần đã nhận.
- Hủy do khách đổi ý, do xe sự cố, do hàng không đạt chất lượng hoặc do sai phân công cần được phân loại để báo cáo.

---

## 11. Hộp thư điều phối và chat realtime theo shipment

### 11.1. Mục tiêu và phạm vi V1

Chat điều phối phục vụ phối hợp vận hành giữa **Admin ↔ Distributor** theo từng `shipmentCode`. Đây là chat nội bộ, không phải chat mua bán với khách hàng. V1 chỉ hỗ trợ nội dung văn bản, tối đa 2.000 ký tự, trừ khi có quyết định riêng về ảnh/tệp.

**Không gộp chung với Order Chat.** Nếu hệ thống có chat theo `orderCode`, hai loại phải ở tab/khu vực khác nhau để tránh nhầm bối cảnh, nhầm quyền truy cập và nhầm dữ liệu unread.

### 11.2. Quy tắc quyền truy cập chat

| Actor | Được xem/gửi chat shipment khi nào? |
|---|---|
| Distributor | Chỉ khi là Distributor được phân công đúng shipment. |
| Admin | Khi có quyền quản trị/điều phối theo phạm vi hệ thống. |
| Warehouse Staff | Chỉ khi hệ thống cấp quyền rõ ràng; không mặc định vì có thể lộ trao đổi nội bộ. |
| Customer/Farmer | Không thuộc phạm vi chat điều phối V1. |

Backend phải thực hiện `assertCanAccess` cho mọi REST API và mọi lệnh STOMP. UI ẩn nút không phải là cơ chế bảo mật.

### 11.3. Luồng kết nối WebSocket

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant WS as /ws/distributor
    participant Auth as STOMP Auth Interceptor
    participant BE as Chat Service

    FE->>WS: STOMP CONNECT + Authorization: Bearer JWT
    WS->>Auth: Xác thực token, tài khoản hoạt động
    Auth-->>WS: Gắn Principal nếu hợp lệ
    WS-->>FE: CONNECTED
    FE->>WS: Subscribe kênh private theo shipment
    Note over FE,WS: heartbeat 10 giây; reconnect sau 3 giây
    FE->>BE: SEND chat/typing khi có thao tác
    BE-->>FE: Echo/push sau commit dữ liệu
```

Quy tắc cấu hình frontend dùng chung:

- Endpoint: `/ws/distributor`.
- JWT được gửi trong STOMP `CONNECT` qua header `Authorization: Bearer <token>`.
- `heartbeatIncoming: 10000` và `heartbeatOutgoing: 10000`.
- `reconnectDelay: 3000`.
- Chỉ tạo một STOMP client dùng chung trong khu vực Admin/Distributor, không tạo client mới theo từng component.
- Khi token đổi hoặc logout, bắt buộc unsubscribe, `deactivate()` và xóa state chat nhạy cảm.
- Trạng thái kết nối cần phân biệt: **Đang kết nối**, **Đã kết nối**, **Mất kết nối**, **Đang kết nối lại**.

### 11.4. Kênh private và chống lộ tin

Client subscribe kênh riêng dạng:

```text
/user/queue/distributor/chat/{shipmentCode}
```

Không dùng topic công khai kiểu `/topic/chat.{shipmentCode}` cho nội dung điều phối nhạy cảm, vì điều đó làm tăng rủi ro người không liên quan subscribe nghe lén. Server phải quyết định người nhận, không để client tự truyền email nhận tin rồi tin tưởng giá trị đó.

### 11.5. Luồng gửi tin

1. Người dùng nhập nội dung; frontend trim khoảng trắng.
2. Nếu nội dung rỗng sau khi trim hoặc dài quá 2.000 ký tự, không gửi.
3. Frontend tạo `clientMessageId` duy nhất cho lần gửi đó.
4. Nếu socket đang `connected`, gửi STOMP đến mapping chat của shipment.
5. Nếu socket không kết nối hoặc gửi không thành công theo điều kiện fallback, gọi REST fallback với cùng `clientMessageId`.
6. Backend kiểm tra JWT/Principal, shipment, quyền actor, phân công Distributor, rate limit và nội dung.
7. Backend lưu message cùng snapshot người nhận và trạng thái đọc theo từng người nhận.
8. Chỉ sau khi transaction commit thành công, backend mới phát event WebSocket và SSE notification.
9. Sender cũng nhận echo để đồng bộ nhiều tab; client merge theo `message.id` và không append mù.

### 11.6. Chống gửi trùng khi WebSocket chập chờn

Trường hợp dễ xảy ra: frontend gửi STOMP, mạng đứt ngay lúc đó, không biết server đã lưu hay chưa, rồi REST fallback gửi lần thứ hai. Vì vậy:

- `clientMessageId` là idempotency key do client tạo, không dùng timestamp đơn thuần.
- Database phải có ràng buộc duy nhất theo `(sender_email, client_message_id)` khi `client_message_id` khác null.
- Khi request thứ hai gặp xung đột unique index, backend cần truy lại bản tin đã tồn tại và trả về bản tin đó thay vì trả 500 hoặc tạo tin thứ hai.
- `clientMessageId` nên được trả trong response/event để client đối chiếu tin đang chờ với tin đã được xác nhận.
- Client dùng `message.id` của server làm khóa chống trùng tuyệt đối sau khi message đã tồn tại.

### 11.7. Inbox chat

Endpoint nghiệp vụ là `GET /api/v1/distributor/chat/inbox`.

Mỗi conversation trả về tối thiểu:

| Trường | Ý nghĩa |
|---|---|
| `shipmentCode` | Khóa của hội thoại điều phối. |
| `orderCode` | Mã đơn liên quan để vận hành nhận diện. |
| `status` | Trạng thái shipment hiện tại. |
| `counterpart` hoặc tuyến | Đối phương/tuyến liên quan tùy vai trò. |
| `lastMessage` | Preview tin gần nhất được phép xem. |
| `lastMessageTime` | Thời điểm tin gần nhất để sắp xếp. |
| `unreadCount` | Số tin đến chưa đọc của chính actor. |

Quy tắc Inbox:

- Distributor chỉ thấy shipment được phân công cho mình.
- Admin thấy shipment đã gán Distributor trong phạm vi quản trị.
- Sắp theo `lastMessageTime DESC`; hội thoại có tin mới phải lên đầu.
- Hỗ trợ `q` tìm theo `shipmentCode`/`orderCode`.
- Hỗ trợ `unreadOnly=true`.
- Inbox phải có trạng thái loading, empty, lỗi, retry và badge unread tổng ở Sidebar.

### 11.8. Lịch sử và đánh dấu đã đọc

Khi mở shipment chat:

1. Subscribe shipment mới trước để không bỏ lỡ tin đến giữa lúc tải lịch sử.
2. Tải REST history theo `sentAt` tăng dần.
3. Merge với tin đã nhận qua socket bằng `message.id`.
4. Đánh dấu các tin **đến cho actor hiện tại** là đã đọc.
5. Khi đóng/rời shipment, unsubscribe kênh cũ.

`readByMe` là cách biểu diễn an toàn cho V1. Không dùng một cột `isRead` toàn cục nếu nhiều Admin có inbox cá nhân, vì một Admin đọc không được làm tin biến mất khỏi unread của Admin còn lại.

### 11.9. Mô hình read receipt theo người nhận

Khuyến nghị dùng bảng trạng thái đọc riêng, ví dụ `distributor_shipment_message_reads`:

| Cột | Ý nghĩa |
|---|---|
| `message_id` | Tin nhắn được đánh dấu. |
| `recipient_email` | Người nhận cụ thể. |
| `read_at` | Thời điểm người đó đọc. |

Ràng buộc unique `(message_id, recipient_email)` đảm bảo một người không tạo nhiều bản ghi đọc cho cùng một tin. Khi gửi tin, backend snapshot người nhận tại thời điểm gửi. Không tạo read record cho chính người gửi.

### 11.10. Typing indicator

Typing indicator là tính năng hỗ trợ trải nghiệm, không phải bản ghi nghiệp vụ và không được lưu database.

- Chỉ phát khi trạng thái từ không gõ sang đang gõ hoặc ngược lại, không phát theo từng phím.
- Debounce và auto-stop khoảng 2,5–3 giây.
- Server vẫn xác minh quyền truy cập shipment trước khi chuyển tiếp tín hiệu.
- Lỗi typing không được làm tin đang gửi bị đánh dấu thất bại.
- Không suy ra trạng thái online từ typing indicator.
- Cần rate limit nhẹ ở server nếu tín hiệu gây truy vấn hoặc tải đáng kể.

---

## 12. Thông báo và cập nhật thời gian thực

### 12.1. Các loại thông báo vận hành

| Type | Khi phát sinh | Người nhận điển hình | Hành động UI |
|---|---|---|---|
| `SHIPMENT_ASSIGNED` | Shipment được gán Distributor | Distributor | Mở shipment tương ứng. |
| `SHIPMENT_CANCELLED` | Chuyến bị hủy | Distributor và Admin liên quan | Mở chi tiết/lý do hủy. |
| `SHIPMENT_OVERDUE` | Quá ETA nhưng chưa hoàn tất | Distributor, Admin | Mở chuyến và ưu tiên xử lý. |
| `NEW_MESSAGE` | Có message điều phối mới | Người nhận tin | Cập nhật Inbox/badge; mở chat khi người dùng chọn. |
| `STATUS_UPDATED` | Có thay đổi trạng thái shipment | Bên liên quan | Reload dữ liệu hoặc patch state. |
| `QR_RECEIVED` | QR/biên nhận giao nhận thành công | Admin/điều phối | Xem receipt và trạng thái. |
| `SHORTAGE_REPORTED` | Báo thiếu/chênh lệch | Admin, kho liên quan | Mở luồng đối soát. |
| `TEMPERATURE_ALERT` | Nhiệt độ vượt ngưỡng | Admin/QA/Distributor | Mở event và quy trình xử lý. |

### 12.2. Phân vai WebSocket và SSE

- **WebSocket STOMP:** truyền chat, echo gửi tin, typing và các interaction hai chiều cần độ trễ thấp.
- **SSE `/api/v1/distributor/stream`:** phát event thay đổi dữ liệu/notification toàn cục để dashboard, danh sách và badge cập nhật dù người dùng không mở chat.
- Không tạo thêm WebSocket notification channel nếu SSE hiện đáp ứng tốt; duy trì hai cơ chế trùng nhiệm vụ làm tăng lỗi reconnect và khó debug.

### 12.3. Quy tắc AFTER_COMMIT

Mọi sự kiện thông báo/chat liên quan dữ liệu bền vững phải phát **sau khi database commit**. Nếu transaction rollback, UI không được nhận event khẳng định thay đổi đã thành công. Đây là yêu cầu bảo toàn sự thật giữa giao diện và database.

### 12.4. Badge unread toàn cục

- Khi có `NEW_MESSAGE`, frontend phải cập nhật/reload Inbox và tổng unread dù người dùng đang ở Dashboard, Orders hoặc shipment khác.
- Nếu tin thuộc shipment đang mở và được đánh dấu đọc thành công, badge không tăng.
- Nếu tin thuộc shipment khác, unread tăng và conversation được đưa lên đầu Inbox.
- Khi logout/token thay đổi, xóa state unread thuộc phiên cũ để tránh lộ dữ liệu người dùng trước.

---

## 13. Phân quyền, bảo mật và quyền riêng tư

### 13.1. Chính sách truy cập shipment

Điều kiện cho Distributor truy cập shipment là: actor có role phù hợp **và** shipment được phân công đúng actor. Điều kiện role một mình không đủ. Admin có thể có phạm vi rộng hơn theo cấu hình, nhưng vẫn cần audit hành động nhạy cảm.

Các request cần kiểm tra quyền ở backend:

- Xem danh sách và chi tiết shipment.
- Cập nhật trạng thái.
- Tạo tracking event.
- Nhận hàng/QR/receipt.
- Báo chênh lệch, tạo yêu cầu hỗ trợ.
- Xem inbox/lịch sử chat.
- Gửi chat qua REST hoặc STOMP.
- Gửi typing qua STOMP.

### 13.2. JWT và WebSocket

- REST sử dụng JWT theo cơ chế xác thực hiện có.
- STOMP `CONNECT` phải mang `Authorization: Bearer <token>`.
- Token thiếu, sai chữ ký, hết hạn hoặc tài khoản bị khóa phải bị từ chối kết nối.
- Interceptor gắn `Principal` sau khi token hợp lệ; handler không tin user identity do client truyền trong payload.
- Không log access token, refresh token, mật khẩu hoặc nguyên văn nội dung nhạy cảm.

### 13.3. Audit log tối thiểu

Nên log ở mức phù hợp cho các event:

- Kết nối WebSocket thành công/thất bại, lý do token bị từ chối nhưng không log token.
- Access denied theo shipment code đã chuẩn hóa.
- Gửi message lỗi, rate limit, lỗi phát event sau commit.
- Cập nhật trạng thái, receipt, shortage, cancellation.
- Hành động Admin thay đổi phân công Distributor.

Audit không nên chỉ là console log. Với các hành động ảnh hưởng nghiệp vụ, cần lưu actor, thời gian, đối tượng, giá trị trước/sau khi phù hợp và correlation/request ID nếu hệ thống có.

### 13.4. Dữ liệu cá nhân

- Số điện thoại người nhận, vị trí tài xế, ảnh giao nhận là dữ liệu cần kiểm soát.
- Chỉ trả về field cần thiết theo màn hình và role.
- URL ảnh cần có kiểm soát quyền hoặc cơ chế ký URL theo thiết kế storage.
- Không đưa toàn bộ nội dung chat nội bộ vào traceability công khai.

---

## 14. API nghiệp vụ tham chiếu

> Đường dẫn có thể có tiền tố API chung theo cấu hình hệ thống. Tài liệu này mô tả ý nghĩa nghiệp vụ, không thay thế OpenAPI/Swagger chi tiết về schema.

### 14.1. Shipment và notification

| Method | Endpoint | Mục đích |
|---|---|---|
| `GET` | `/api/v1/distributor/dashboard` | Lấy số liệu dashboard Distributor. |
| `GET` | `/api/v1/distributor/stream` | Mở SSE nhận event thay đổi/notification. |
| `GET` | `/api/v1/distributor/shipments` | Danh sách shipment trong phạm vi quyền. |
| `GET` | `/api/v1/distributor/shipments/history` | Lịch sử shipment kết thúc/hủy theo bộ lọc. |
| `GET` | `/api/v1/distributor/shipments/{shipmentCode}` | Chi tiết một shipment có kiểm tra quyền. |
| `POST` | `/api/v1/distributor/shipments` | Tạo shipment, thường dành cho Admin. |
| `PUT` | `/api/v1/distributor/shipments/{shipmentCode}` | Cập nhật dữ liệu shipment theo quyền. |
| `PUT/PATCH` | `/api/v1/distributor/shipments/{shipmentCode}/status` | Chuyển trạng thái hợp lệ. |
| `POST` | `/api/v1/distributor/shipments/{shipmentCode}/tracking-events` | Thêm event theo dõi. |
| `GET` | `/api/v1/distributor/shipments/{shipmentCode}/tracking` | Lấy lịch sử tracking. |
| `POST` | `/api/v1/distributor/shipments/{shipmentCode}/reconcile-shortage` | Báo/đối soát chênh lệch. |
| `POST` | `/api/v1/distributor/shipments/{shipmentCode}/receive` | Xác nhận tiếp nhận/biên nhận. |
| `GET` | `/api/v1/distributor/notifications` | Danh sách thông báo. |
| `GET` | `/api/v1/distributor/notifications/unread-count` | Tổng thông báo chưa đọc. |
| `POST` | `/api/v1/distributor/notifications/{notificationId}/read` | Đánh dấu một notification đã đọc. |
| `POST` | `/api/v1/distributor/notifications/read-all` | Đánh dấu tất cả notification đã đọc. |
| `POST` | `/api/v1/distributor/shipments/{shipmentCode}/support-requests` | Tạo yêu cầu hỗ trợ liên quan chuyến. |

### 14.2. Tiếp nhận và QR

| Method | Endpoint | Mục đích |
|---|---|---|
| `POST` | `/api/v1/distributor/receive` | Luồng nhận hàng chung theo request nghiệp vụ. |
| `POST` | `/api/v1/distributor/qr/generate` | Tạo QR khi actor có quyền. |
| `GET` | `/api/v1/distributor/qr/{code}` | Tra cứu/xác thực QR theo quyền. |

### 14.3. Chat điều phối

| Method | Endpoint | Mục đích |
|---|---|---|
| `GET` | `/api/v1/distributor/chat/inbox` | Lấy Inbox group theo shipment. Hỗ trợ `q`, `unreadOnly`. |
| `GET` | `/api/v1/distributor/shipments/{shipmentCode}/messages` | Lấy history tăng dần theo `sentAt`; có thể đánh dấu tin đến là đã đọc. |
| `POST` | `/api/v1/distributor/shipments/{shipmentCode}/messages` | REST fallback gửi tin với `clientMessageId`. |
| `PATCH` | `/api/v1/distributor/shipments/{shipmentCode}/messages/read` | Đánh dấu các `messageIds` đã đọc cho actor hiện tại. |
| `STOMP SEND` | `/app/distributor/shipments/{shipmentCode}/chat` | Gửi tin realtime. |
| `STOMP SEND` | `/app/distributor/shipments/{shipmentCode}/typing` | Gửi tín hiệu đang gõ/đã ngừng gõ. |
| `STOMP SUBSCRIBE` | `/user/queue/distributor/chat/{shipmentCode}` | Nhận tin private theo shipment. |

---

## 15. Quy tắc lỗi, retry và vận hành khi mất mạng

### 15.1. Nguyên tắc trải nghiệm

Người dùng di chuyển ngoài thực địa có thể mất mạng. Hệ thống phải minh bạch: không giả vờ đã lưu khi chưa lưu, không im lặng làm mất dữ liệu, và không gửi trùng khi kết nối trở lại.

### 15.2. Trạng thái hiển thị đề xuất

| Tình huống | Trạng thái UI | Hành vi |
|---|---|---|
| Socket kết nối bình thường | Đã kết nối | Gửi chat qua WS, nhận realtime. |
| Socket vừa mất | Mất kết nối | Cho phép REST fallback nếu API còn mạng; không hứa tin realtime. |
| Socket reconnect | Đang kết nối lại | Không tạo nhiều client; reload/merge history sau khi kết nối ổn định. |
| REST/WS chưa xác nhận | Đang gửi | Khóa nút gửi tránh double click; hiển thị pending rõ ràng. |
| Server từ chối | Gửi thất bại | Hiển thị lý do phù hợp và cho phép thử lại có kiểm soát. |
| Đồng bộ thành công | Đã gửi | Chờ/nhận echo và dedupe bằng server `message.id`. |

### 15.3. Retry

- Retry chỉ áp dụng cho lỗi tạm thời như network timeout; không tự retry vô hạn với lỗi quyền, validation hoặc rate limit.
- Cùng một `clientMessageId` phải được dùng cho lần gửi lại của cùng message.
- Không tự retry action nhạy cảm như `RECEIVED`, hủy chuyến hoặc đối soát thiếu hàng nếu backend chưa hỗ trợ idempotency rõ ràng.
- Khi reconnect, tải history rồi merge/dedupe, không thay thế toàn bộ state theo cách mất pending local chưa xử lý.

### 15.4. Rate limit và chống spam

- Tin chat có giới hạn tốc độ theo actor để chống spam, nhưng thông báo lỗi phải rõ và không làm client hiểu nhầm lỗi kết nối.
- Rate limit in-memory chỉ đáng tin khi một instance. Khi scale ngang, cần Redis/distributed limiter.
- Dữ liệu limiter phải có TTL/dọn dẹp để không tăng bộ nhớ vô hạn.
- Typing signal cần giới hạn riêng, nhẹ hơn message nhưng không được gây truy vấn DB/lock theo từng phím.

---

## 16. Các tình huống ngoại lệ cần xử lý

### 16.1. Distributor A truy cập shipment của Distributor B

Kết quả đúng: `403 Forbidden` hoặc phản hồi quyền phù hợp, không tiết lộ dữ liệu shipment. Áp dụng tương tự cho REST history, gửi chat REST, chat STOMP, typing và QR/receipt.

### 16.2. Shipment chưa được gán Distributor

Không chấp nhận Distributor tự nhận hoặc chat vào shipment. Nên kiểm tra quyền trước rồi mới trả lỗi trạng thái phân công để tránh tiết lộ shipment chưa phân công cho người không có quyền.

### 16.3. Tin đến khi đang mở chat

Nếu shipment đúng đang mở, client append/merge tin theo `message.id`, tự cuộn phù hợp và gọi mark-read. Unread của conversation đó không tăng sau khi đánh dấu thành công.

### 16.4. Tin đến ở shipment khác

Không chen tin vào khung chat hiện tại. Client cập nhật Inbox, tăng unread đúng actor và đưa conversation lên đầu danh sách.

### 16.5. Nhiều Admin cùng theo dõi

Tin Distributor gửi có thể tới nhiều Admin active theo snapshot người nhận. Trạng thái đọc của mỗi Admin phải độc lập. Một Admin mở tin không được làm badge của Admin khác giảm.

### 16.6. Transaction rollback sau thao tác

Không được phát WS/SSE notification “đã thành công”. Nếu frontend đã hiện optimistic UI, phải nhận lỗi hoặc tự đồng bộ lại để không tạo trạng thái ảo.

### 16.7. Logout khi còn socket

Unsubscribe toàn bộ shipment, `deactivate()` STOMP, xóa unread/cache nhạy cảm và không hiển thị lịch sử của phiên cũ cho người đăng nhập sau trên cùng thiết bị.

---

## 17. Ma trận quyền nghiệp vụ

| Chức năng | Distributor được phân công | Distributor không được phân công | Admin | Warehouse Staff |
|---|---:|---:|---:|---:|
| Xem shipment được giao | Có | Không | Có theo phạm vi | Theo quyền riêng |
| Xem tất cả shipment | Không | Không | Có theo phạm vi | Không mặc định |
| Cập nhật tracking | Có | Không | Có | Theo quyền riêng |
| Chuyển trạng thái | Có trong luồng cho phép | Không | Có | Theo quyền riêng |
| Quét QR/tiếp nhận | Có nếu đúng ngữ cảnh | Không | Có khi vận hành | Có theo vai trò kho |
| Xác nhận giao/receipt | Có theo quy trình | Không | Có khi cần hỗ trợ | Không mặc định |
| Báo chênh lệch | Có | Không | Có | Có thể tạo bằng chứng |
| Chat shipment | Có | Không | Có | Không mặc định |
| Xem Inbox điều phối | Chỉ shipment của mình | Không | Toàn bộ phạm vi | Không mặc định |
| Hủy shipment | Đề xuất hoặc theo quyền hạn chế | Không | Có | Không mặc định |

---

## 18. Yêu cầu dữ liệu, index và tính nhất quán

### 18.1. Dữ liệu chat

Đề xuất tối thiểu cho message:

| Cột | Mục đích |
|---|---|
| `id` | Khóa ổn định để dedupe frontend. |
| `shipment_code` | Ràng buộc message với đúng ngữ cảnh vận chuyển. |
| `sender_email` | Actor gửi, đã chuẩn hóa. |
| `sender_role` | Nhãn role tại thời điểm gửi để hiển thị/audit. |
| `content` | Nội dung đã trim, giới hạn độ dài. |
| `sent_at` | Thời điểm server nhận/lưu tin. |
| `client_message_id` | Idempotency key từ client, nullable với dữ liệu cũ. |

Index cần xem xét:

- `shipment_code, sent_at` cho lịch sử theo chuyến.
- `sender_email, client_message_id` unique có điều kiện `client_message_id IS NOT NULL`.
- `recipient_email, read_at` trong bảng read để tính unread.
- `message_id, recipient_email` unique để không tạo read record trùng.

### 18.2. Dữ liệu shipment

- `shipmentCode` phải unique theo quy ước toàn hệ thống hoặc theo tenant nếu kiến trúc đa tenant.
- Các foreign key/tương quan order, lot, warehouse, Distributor cần có chiến lược khi bản ghi nguồn bị vô hiệu hóa.
- Không dùng `ddl-auto: update` làm chiến lược migration production duy nhất. Migration phải được version hóa và chạy có kiểm soát.
- Nếu môi trường hiện tắt Flyway, mọi index/constraint nghiệp vụ mới phải được đảm bảo tạo ra thực tế, không chỉ nằm trong file migration không chạy.

---

## 19. Kịch bản kiểm thử bắt buộc

### 19.1. Phân quyền và xác thực

- [ ] JWT thiếu, sai hoặc hết hạn không thể STOMP CONNECT.
- [ ] Tài khoản bị vô hiệu hóa không thể kết nối WS hoặc gửi REST.
- [ ] Distributor A không xem được, không sửa được và không chat được shipment của Distributor B.
- [ ] Distributor không thể truy cập shipment chưa được gán.
- [ ] Admin có đúng phạm vi có thể giám sát/chat; actor ngoài phạm vi bị từ chối.
- [ ] Logout xóa subscription, unread cache và nội dung chat cũ.

### 19.2. Vòng đời shipment

- [ ] `PREPARING → IN_TRANSIT` thành công khi điều kiện bàn giao đáp ứng.
- [ ] Không thể `PREPARING → RECEIVED` trực tiếp.
- [ ] `IN_TRANSIT → DELIVERED → RECEIVED` tạo audit/event đúng.
- [ ] `RECEIVED` và `CANCELLED` không thể chuyển tiếp bằng endpoint thông thường.
- [ ] Hủy phải lưu lý do và không làm mất event lịch sử.

### 19.3. QR, receipt và chênh lệch

- [ ] QR đúng shipment, đúng Distributor được chấp nhận.
- [ ] QR của shipment khác hoặc QR hết hạn bị từ chối có thông báo rõ.
- [ ] Quét lại cùng QR không tạo receipt trùng.
- [ ] Receipt thiếu trường bắt buộc bị từ chối.
- [ ] Báo thiếu hàng lưu số kế hoạch, số thực tế, lý do và evidence.

### 19.4. Realtime chat

- [ ] Tin chỉ push WS sau khi transaction commit.
- [ ] Sender nhận echo ở tab thứ hai.
- [ ] REST fallback cùng `clientMessageId` không tạo tin trùng với STOMP.
- [ ] Mất mạng, reconnect, history được tải lại và merge không trùng.
- [ ] Tin mới đúng shipment đang mở không tăng unread sau mark-read.
- [ ] Tin mới shipment khác tăng Inbox badge và conversation lên đầu.
- [ ] Nhiều Admin đọc một tin nhưng unread độc lập.
- [ ] Nội dung toàn khoảng trắng, quá dài hoặc vượt rate limit bị xử lý rõ ràng.
- [ ] Distributor typing không gây lock ghi trong transaction read-only; typing không lưu DB.

### 19.5. Chất lượng dữ liệu và hiển thị

- [ ] Event nhiệt độ có timestamp và không nhận giá trị ngoài biên hợp lý.
- [ ] GPS có tọa độ không hợp lệ bị từ chối/đánh dấu đúng.
- [ ] Dashboard, danh sách và chi tiết cho cùng kết quả trạng thái.
- [ ] Loading/empty/error state có thể hiểu được và không để UI trắng.
- [ ] Thời gian hiển thị đúng múi giờ người dùng theo quy ước hệ thống.

---

## 20. Tiêu chí nghiệm thu V1

V1 được coi là đạt khi thỏa toàn bộ điều kiện dưới đây:

1. Distributor đăng nhập và chỉ thấy các shipment được phân công.
2. Admin có thể theo dõi và trao đổi điều phối với Distributor theo từng shipment.
3. Trạng thái shipment chỉ di chuyển theo sơ đồ đã chốt.
4. Distributor có thể ghi nhận tracking, nhiệt độ, ghi chú và bằng chứng theo quyền.
5. Quy trình QR/receipt có kiểm tra đúng shipment và chống tạo trùng cơ bản.
6. Inbox chat hiển thị unread cá nhân, tìm kiếm và lọc chưa đọc.
7. Chat realtime hoạt động với JWT, heartbeat, reconnect, REST fallback và dedupe.
8. Notification/SSE cập nhật badge và dữ liệu liên quan khi người dùng không mở đúng trang chat.
9. Các hành động quan trọng có audit/log đủ để điều tra sự cố mà không lộ token/nội dung nhạy cảm.
10. Các kịch bản kiểm thử bắt buộc ở mục 19 đã được chạy và ghi nhận kết quả.

---

## 21. Định hướng mở rộng sau V1

Các hạng mục dưới đây có thể triển khai sau khi V1 ổn định, không nên tự động đưa vào V1 nếu chưa chốt schema, SLA và quyền:

| Hạng mục | Giá trị | Điều kiện cần chốt trước |
|---|---|---|
| Gửi ảnh/tệp trong chat | Chia sẻ proof-of-delivery nhanh hơn | Storage, quét malware, giới hạn dung lượng, quyền URL, retention. |
| Nhóm điều phối nhiều vai trò | Kho/QA cùng trao đổi trên shipment | Read receipt, recipient snapshot, quyền từng role. |
| Bản đồ realtime | Quan sát vị trí xe trực quan | Đồng ý quyền riêng tư, độ chính xác GPS, tần suất gửi, chi phí map. |
| Cảnh báo IoT nhiệt độ | Phát hiện rủi ro tự động | Chuẩn thiết bị, độ tin cậy dữ liệu, rule engine, quy trình xử lý. |
| Chứng từ điện tử/chữ ký số | Đối soát và pháp lý tốt hơn | Quy trình ký, lưu trữ, pháp chế, xác thực danh tính. |
| Tối ưu tuyến và ETA | Giảm chi phí/giao trễ | Dữ liệu lịch sử đủ sạch, nguồn bản đồ và ràng buộc vận hành. |
| Đối soát cước vận chuyển | Minh bạch thanh toán Distributor | Công thức cước, chứng từ, chu kỳ thanh toán và phê duyệt. |
| Offline-first hoàn chỉnh | Phù hợp vùng mạng yếu | Queue cục bộ, conflict resolution, mã hóa dữ liệu trên thiết bị. |

---

## 22. Checklist triển khai cho đội phát triển

### Backend

- [ ] Mọi endpoint shipment và chat dùng một hàm kiểm tra quyền thống nhất.
- [ ] Chuẩn hóa `shipmentCode`, email và nội dung trước truy vấn/lưu trữ.
- [ ] Constraint/index idempotency được tạo thật ở database đang chạy.
- [ ] Event realtime chạy AFTER_COMMIT.
- [ ] Có log không lộ token, password hoặc nội dung nhạy cảm.
- [ ] Có test unit/integration cho access denial, state transition, duplicate send và read receipt đa Admin.
- [ ] Có healthcheck rõ để môi trường local báo đúng lỗi database thay vì chỉ Maven exit code.

### Frontend

- [ ] Một service/hook dùng chung cho Distributor Chat Socket.
- [ ] Socket được deactivate khi logout/token thay đổi.
- [ ] Message merge bằng `message.id`; REST fallback dùng `clientMessageId`.
- [ ] Inbox có loading/empty/error/search/unread filter và sidebar badge.
- [ ] Detail chat subscribe trước, tải history sau, merge/dedupe sau.
- [ ] Tin đang gửi có trạng thái pending/success/error; không append trùng khi WS echo về.
- [ ] SSE `notification` làm mới unread Inbox toàn cục.

### QA/UAT

- [ ] Chuẩn bị tối thiểu hai Distributor và hai Admin để thử đúng quyền/read receipt.
- [ ] Chuẩn bị shipment chưa gán, gán A, gán B, đã giao, đã nhận, đã hủy.
- [ ] Thử mất mạng ở thời điểm gửi chat và trong lúc cập nhật tracking.
- [ ] Thử các giá trị biên: nội dung rỗng, 2.000 ký tự, QR sai, GPS sai, nhiệt độ bất thường.
- [ ] Xác nhận log/audit và dữ liệu database sau từng hành động quan trọng.

---

## 23. Kết luận

Phân hệ Distributor là trung tâm điều phối thực thi giao nhận trong chuỗi nông sản. Chất lượng của phân hệ không được đánh giá chỉ bằng việc “bấm đổi trạng thái được”, mà bằng khả năng bảo đảm đúng người, đúng chuyến, đúng hàng, đúng bằng chứng và đúng luồng dữ liệu thời gian thực.

Ba nguyên tắc cần được giữ xuyên suốt khi mở rộng hệ thống là:

1. **Quyền theo shipment:** vai trò không đủ; phải đúng phân công và đúng phạm vi.
2. **Dữ liệu có thể kiểm chứng:** trạng thái, QR, tracking, receipt, chênh lệch và chat đều cần dấu vết rõ ràng.
3. **Realtime nhưng nhất quán:** chỉ thông báo sau commit, chống trùng khi retry, và luôn có REST/history làm nguồn khôi phục khi mạng không ổn định.

Khi các nguyên tắc này được thực hiện đúng, Distributor Portal sẽ vừa giúp đội vận chuyển thao tác nhanh ngoài hiện trường, vừa cung cấp cho Admin, kho, QA và khách hàng một chuỗi thông tin đáng tin cậy từ lúc bàn giao đến khi hoàn tất tiếp nhận.
