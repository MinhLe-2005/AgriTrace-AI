# Báo cáo luồng nghiệp vụ: Chat WebSocket Distributor (`Admin ↔ Distributor`)

## 1. Mục tiêu nghiệp vụ
Cung cấp kênh trao đổi trực tiếp theo thời gian thực (WebSocket/STOMP kèm REST fallback) gắn với từng chuyến vận chuyển (`shipmentCode`) giữa **Distributor** và **Admin**, giúp:
- Điều phối giao nhận, xử lý sự cố vận chuyển kịp thời theo ngữ cảnh từng chuyến.
- Quản lý danh sách hội thoại (Inbox), đếm tin nhắn chưa đọc riêng theo từng người nhận (`readByMe` / `unreadCount`).
- Đảm bảo tin nhắn không bị trùng lặp (`clientMessageId` idempotency), chống spam (`rate limit`) và chỉ phát tán realtime sau khi lưu cơ sở dữ liệu thành công (`AFTER_COMMIT`).

---

## 2. Actor và quyền hạn
| Actor | Vai trò trong hệ thống | Quyền hạn được xác minh trong code |
| :--- | :--- | :--- |
| **DISTRIBUTOR** | Tài khoản đơn vị vận chuyển (`ROLE_DISTRIBUTOR`) | Xem Inbox các chuyến được gán cho mình; xem lịch sử, đánh dấu đã đọc và gửi tin nhắn trên các chuyến có `shipment.distributorEmail` trùng email đăng nhập. |
| **ADMIN** | Quản trị viên / điều phối (`ROLE_ADMIN`) | Xem Inbox toàn bộ các chuyến đã được gán Distributor; xem lịch sử, đánh dấu đã đọc và gửi tin nhắn trên các chuyến đó. |
| **Người dùng không hợp lệ / Distributor khác** | Tài khoản chưa đăng nhập, sai role, hoặc Distributor không được gán chuyến | Bị từ chối ở bước handshake STOMP (`AccessDeniedException`) và ở các endpoint REST/STOMP (`AccessDeniedException`). |

---

## 3. Các bước luồng chính
1. **Kết nối & xác thực WebSocket:**
   - Client mở trang Hộp thư (`/dashboard/distributor/messages`) hoặc Chi tiết chuyến (`/dashboard/distributor/shipments/[shipmentCode]`).
   - Hook `useDistributorChatSocket` kết nối STOMP tới `/ws/distributor` với header `Authorization: Bearer <accessToken>`, `heartbeat = 10s`, `reconnectDelay = 3s`.
   - `DistributorStompAuthenticationInterceptor` kiểm tra JWT hợp lệ ở frame `CONNECT` và gắn `Principal` vào phiên STOMP.
2. **Tải danh sách hội thoại (Inbox):**
   - Client gọi `GET /api/v1/distributor/chat/inbox?q=&unreadOnly=`.
   - Backend lọc chuyến theo quyền (Distributor chỉ thấy chuyến của mình; Admin thấy chuyến đã gán Distributor), lọc theo từ khóa `shipmentCode`/`orderCode`, lọc chưa đọc nếu `unreadOnly=true`, sắp xếp theo `lastMessageTime` mới nhất.
3. **Mở hội thoại & tải lịch sử:**
   - Client gọi `GET /api/v1/distributor/shipments/{shipmentCode}/messages` để lấy lịch sử tin nhắn tăng dần theo `sentAt` và đánh dấu đã đọc cho actor hiện tại.
   - Client subscribe kênh nhận tin riêng `/user/queue/distributor/chat/{shipmentCode}` và kênh lỗi `/user/queue/distributor/chat/errors`.
4. **Gửi tin nhắn:**
   - Client tạo `clientMessageId` (UUID) dùng chung cho lượt gửi.
   - Nếu STOMP đang `connected`: gửi lên `/app/distributor/shipments/{shipmentCode}/chat` với `{ content, clientMessageId }`.
   - Nếu STOMP chưa kết nối hoặc gửi lỗi: fallback sang `POST /api/v1/distributor/shipments/{shipmentCode}/messages`.
5. **Xử lý, lưu trữ & phát tán realtime:**
   - `DistributorShipmentChatService.send` chuẩn hóa `shipmentCode`, email, trim `content`; kiểm tra `assertCanAccess`, `rate limit`, và kiểm tra trùng `clientMessageId`.
   - Lưu `DistributorShipmentMessage` vào DB; tạo `DistributorNotification` loại `NEW_MESSAGE` cho phía nhận.
   - Sau khi transaction commit (`TransactionPhase.AFTER_COMMIT`), `DistributorShipmentChatStream` phát tin tới `/user/queue/distributor/chat/{shipmentCode}` cho từng người nhận (`readByMe = false`) và echo về `senderEmail` (`readByMe = true`) để đồng bộ đa tab.
6. **Đánh dấu đã đọc khi đang mở chat:**
   - Khi có tin realtime đến từ đối phương trong lúc người dùng đang mở đúng chuyến, client gọi `PATCH /api/v1/distributor/shipments/{shipmentCode}/messages/read` (kèm `messageIds` hoặc đánh dấu toàn bộ).

---

## 4. Các nhánh thành công / thất bại
| Tình huống | Kết quả xử lý |
| :--- | :--- |
| **Gửi tin hợp lệ qua STOMP / REST** | Tin được lưu DB, tạo `DistributorNotification`, phát realtime sau `AFTER_COMMIT` về người nhận và multi-tab của người gửi. |
| **Gửi trùng `clientMessageId` (fallback REST khi rớt WS)** | Unique index `(lower(sender_email), client_message_id)` chặn ghi trùng; trả lại tin nhắn cũ đã lưu, không tạo thông báo hay phát WS lần 2. |
| **Vượt giới hạn tốc độ (`> 12 tin/phút/người gửi`)** | Ném `DistributorChatRateLimitException`: REST trả HTTP `429` kèm `Retry-After`; STOMP gửi `CHAT_RATE_LIMITED` về `/user/queue/distributor/chat/errors`. |
| **Chuyến chưa được gán Distributor** | Từ chối bằng `ConflictException` (HTTP `409` ở REST) hoặc `CHAT_SEND_REJECTED` về `/user/queue/distributor/chat/errors` ở STOMP. |
| **Truy cập trái phép / thiếu quyền** | Ném `AccessDeniedException`; REST trả `403`, STOMP từ chối kết nối hoặc gửi `CHAT_SEND_REJECTED`. |
| **Access token hết hạn khi đang kết nối STOMP** | `onStompError` gọi `api.get("/users/me")` một lần cho mỗi token bị từ chối để interceptor refresh token; nếu refresh thành công, `useAuthStore.subscribe` tự nối lại bằng token mới. |

---

## 5. Trạng thái dữ liệu và điều kiện chuyển trạng thái
- **Trạng thái kết nối WebSocket (`ChatConnectionStatus`):**
  - `disconnected` → `connecting` (khi có `accessToken` và component mount `acquire`).
  - `connecting` → `connected` (khi `onConnect` thành công).
  - `connected` / `connecting` → `reconnecting` (khi `onStompError`, `onWebSocketClose`, `onWebSocketError`, hoặc lỗi `publish`).
  - Mọi trạng thái → `disconnected` (khi `accessToken` bị xóa / đăng xuất hoặc `consumers == 0`).
- **Trạng thái đọc tin nhắn (`DistributorShipmentMessageRead` & `readByMe`):**
  - Tin vừa tạo: người gửi nhận `readByMe = true`, người nhận nhận `readByMe = false`.
  - Chuyển sang đã đọc (`readByMe = true`, giảm `unreadCount`): khi người nhận gọi `GET .../messages` hoặc `PATCH .../messages/read`.

---

## 6. Bảng dữ liệu / trường quan trọng
| Bảng / DTO | Trường chính | Vai trò |
| :--- | :--- | :--- |
| **`distributor_shipment_messages`** (`V9`, `V11`) | `id` (UUID), `shipment_code`, `sender_id`, `sender_email`, `sender_name`, `sender_role` (`ADMIN`/`DISTRIBUTOR`), `content` (tối đa 2000 ký tự), `sent_at`, `client_message_id` (UUID, unique theo `lower(sender_email)`) | Lưu lịch sử tin nhắn theo chuyến và chống trùng lặp khi retry/fallback. |
| **`distributor_shipment_message_reads`** (`V10`) | Khóa chính tổng hợp `(message_id, reader_email)`, `read_at` | Theo dõi trạng thái đã đọc độc lập theo từng người nhận. |
| **`DistributorChatInboxResponse`** | `shipmentCode`, `orderCode`, `status`, `counterpartName`, `route`, `lastMessage`, `lastMessageTime`, `unreadCount` | Dữ liệu hiển thị danh sách hội thoại ở Inbox. |
| **`DistributorChatMessageResponse`** | `id`, `shipmentCode`, `senderEmail`, `senderName`, `senderRole`, `content`, `readByMe`, `sentAt`, `clientMessageId` | Payload trả về qua REST và STOMP `/user/queue/distributor/chat/{shipmentCode}`. |
| **`DistributorChatErrorResponse`** | `code` (`CHAT_RATE_LIMITED` / `CHAT_SEND_REJECTED`), `message`, `retryAfterSeconds` | Payload lỗi riêng cho người gửi qua `/user/queue/distributor/chat/errors`. |

---

## 7. API và màn hình liên quan
- **Backend Endpoints & STOMP Destinations:**
  - `WS` Handshake: `/ws/distributor`
  - `STOMP` Publish: `/app/distributor/shipments/{shipmentCode}/chat`
  - `STOMP` Subscribe tin nhắn: `/user/queue/distributor/chat/{shipmentCode}`
  - `STOMP` Subscribe lỗi: `/user/queue/distributor/chat/errors`
  - `GET /api/v1/distributor/chat/inbox?q=&unreadOnly=`
  - `GET /api/v1/distributor/shipments/{shipmentCode}/messages`
  - `POST /api/v1/distributor/shipments/{shipmentCode}/messages`
  - `PATCH /api/v1/distributor/shipments/{shipmentCode}/messages/read`
- **Frontend Modules & Màn hình:**
  - Hook & Service: `frontend/src/features/distributor/useDistributorChatSocket.ts`, `frontend/src/features/distributor/chat-types.ts`, `frontend/src/services/distributor-chat.service.ts`
  - Màn hình Hộp thư: `/dashboard/distributor/messages` (`frontend/src/app/dashboard/distributor/messages/page.tsx`)
  - Khung chat trong chi tiết chuyến: `frontend/src/features/distributor/DistributorShipmentChatPanel.tsx` gắn tại `/dashboard/distributor/shipments/[shipmentCode]`
  - Điều hướng & Badge chưa đọc: `frontend/src/components/layout/dashboard-shell.tsx`, `frontend/src/components/distributor/distributor-chat-unread-badge.tsx`

---

## 8. Quy tắc nghiệp vụ
1. **Phân quyền chặt theo chuyến:** Chỉ `ADMIN` hoặc đúng `DISTRIBUTOR` được gán trên `Shipment` mới được xem/nhắn tin; chuyến chưa gán Distributor bị từ chối.
2. **Chuẩn hóa dữ liệu đầu vào:** `shipmentCode` được chuẩn hóa trim/uppercase; email chuẩn hóa lowercase; `content` trim khoảng trắng, không rỗng, tối đa 2000 ký tự.
3. **Idempotency bắt buộc:** Client phải tạo UUID `clientMessageId` và giữ nguyên khi fallback từ STOMP sang REST để không lưu trùng 2 bản ghi.
4. **Rate limit:** Tối đa `12` tin nhắn / `1 phút` / người gửi (`DistributorShipmentChatRateLimiter`).
5. **Transaction Integrity:** WebSocket fan-out chỉ chạy ở `TransactionPhase.AFTER_COMMIT`; nếu DB rollback sẽ không phát tin ra ngoài.
6. **An toàn log:** Chỉ log sự kiện connect, reject, access denied, send, fan-out cùng metadata (`actor`, `shipment`, `messageId`); không log JWT hoặc nội dung tin nhắn.

---

## 9. Các điểm chưa rõ cần xác nhận
- **Giao diện phía Admin cho Shipment Chat:** Cần xác nhận Admin đã có màn hình/panel riêng để nhắn vào `/ws/distributor` và xem `GET /api/v1/distributor/chat/inbox` hay sẽ bổ sung ở PR tiếp theo.
- **`clientMessageId` trong payload lỗi STOMP:** `DistributorChatErrorResponse` hiện có `code`, `message`, `retryAfterSeconds`, chưa gắn `clientMessageId` để frontend định danh chính xác tin nhắn đang chờ nào bị từ chối. *(Cần xác nhận có bổ sung ở PR backend riêng hay không.)*
- **Đính kèm hình ảnh / Typing indicator / Order Chat (`orderCode` với Customer-Farmer):** Hiện luồng này chỉ hỗ trợ văn bản thuần cho `Admin ↔ Distributor` theo `shipmentCode`; các phần mở rộng khác **cần xác nhận** nếu có nhu cầu triển khai thêm.

---

## 10. Sơ đồ luồng nghiệp vụ

```mermaid
flowchart TD
    A["Distributor / Admin mở Hộp thư hoặc Chi tiết chuyến"] --> B["Kết nối STOMP /ws/distributor kèm Bearer JWT"]
    B --> C{"Xác thực JWT hợp lệ?"}
    C -- "Không" --> D["Từ chối kết nối / onStompError"]
    D --> D1["Gọi GET /users/me để refresh token nếu có"]
    C -- "Có" --> E["Tải Inbox: GET /api/v1/distributor/chat/inbox"]
    E --> F["Chọn chuyến shipmentCode"]
    F --> G["Tải lịch sử: GET /.../messages & Subscribe queue chat + errors"]
    G --> H["Người dùng nhập nội dung + tạo UUID clientMessageId"]
    H --> I{"STOMP đang connected?"}
    I -- "Có" --> J["Publish /app/distributor/shipments/shipmentCode/chat"]
    I -- "Không" --> K["Fallback REST POST /.../messages"]
    J --> L["Service kiểm tra quyền, rate limit 12 tin/phút, idempotency"]
    K --> L
    L --> M{"Hợp lệ và không vượt rate limit?"}
    M -- "Không" --> N["Trả lỗi 403/409/429 hoặc gửi lỗi về /user/queue/distributor/chat/errors"]
    M -- "Có" --> O{"Trùng clientMessageId?"}
    O -- "Có" --> P["Trả về tin nhắn đã lưu, không phát WS lần 2"]
    O -- "Không" --> Q["Lưu DB + Tạo DistributorNotification"]
    Q --> R["AFTER_COMMIT: Fan-out WS tới người nhận & Echo multi-tab người gửi"]
    R --> S["Client nhận tin, khử trùng theo id/clientMessageId và cập nhật UI"]
```

