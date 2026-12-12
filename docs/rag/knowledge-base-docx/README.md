# Bộ Tài Liệu DOCX Theo Phân Quyền Role — AgriTrace AI RAG

Thư mục này chứa **6 tệp `.docx`** được tạo bám sát nghiệp vụ thực tế của hệ thống AgriTrace AI để tải lên trang quản trị `/dashboard/admin/knowledge`.  
Mỗi tệp gắn với một nhóm phân quyền riêng biệt để đảm bảo **mỗi role chỉ nhận câu trả lời đúng phạm vi quyền hạn của mình (0 rò rỉ chéo quyền)**.

## 1. Bảng cấu hình khi tải lên `/dashboard/admin/knowledge`

| STT | Tệp DOCX | Phân loại (`sensitivity`) | Cho phép Gemini Embedding (`allowExternalProcessing`) | Vai trò được phép (`allowedRoles`) | Ghi chú |
|---|---|---|---|---|---|
| 1 | `01_PUBLIC_KhachHang_Va_ChinhSach_Chung.docx` | `PUBLIC` | Tự động `true` | *(Để trống — Mọi người)* | Guest, Customer và tất cả role đều hỏi được |
| 2 | `02_INTERNAL_Farmer_QuyTrinh_NongTrai_Va_LoThuHoach.docx` | `INTERNAL` | **Bật** (`true`) | `FARMER`, `ADMIN` | Chỉ Farmer & Admin thấy |
| 3 | `03_INTERNAL_Warehouse_QuyTrinh_DaKho_FEFO_Va_IoT.docx` | `INTERNAL` | **Bật** (`true`) | `WAREHOUSE`, `ADMIN` | Chỉ Warehouse & Admin thấy |
| 4 | `04_INTERNAL_Distributor_QuyTrinh_VanChuyen_Va_POD.docx` | `INTERNAL` | **Bật** (`true`) | `DISTRIBUTOR`, `ADMIN` | Chỉ Distributor & Admin thấy |
| 5 | `05_INTERNAL_Admin_QuanTri_HeThong_Va_KiemDuyet.docx` | `INTERNAL` | **Bật** (`true`) | `ADMIN` | Chỉ Admin thấy |
| 6 | `06_RESTRICTED_Admin_ChinhSach_BaoMat_Va_VanHanh_NoiBo.docx` | `RESTRICTED` | Tự động `false` | `ADMIN` | Dùng test cơ chế **chặn gửi sang Gemini** khi chưa có local embedding |

## 2. Quy trình tải lên & xuất bản cho từng tệp

1. Đăng nhập tài khoản **Admin**, mở http://localhost:3000/dashboard/admin/knowledge.
2. Bấm **Tải tài liệu**, chọn đúng tệp `.docx`, `Ngôn ngữ: Tiếng Việt`, `Phân loại`, tick `Cho phép gửi tài liệu nội bộ sang Gemini Embedding` (đối với file 02–05) và chọn đúng danh sách **Vai trò được truy cập** theo bảng trên.
3. Bấm **Xem & lịch sử** để kiểm tra trước văn bản trích xuất và danh sách Chunks.
4. Thực hiện quy trình duyệt: **Gửi duyệt** (`IN_REVIEW`) → **Phê duyệt** (`APPROVED`) → **Xuất bản** (`PUBLISHED`).

## 3. Bộ câu hỏi kiểm thử phân quyền chéo giữa các Role

- **Đăng nhập `CUSTOMER` (hoặc Khách vãng lai)**:
  - Hỏi: *"Chính sách đổi trả 1 đổi 1 và hạng thành viên AgriClub như thế nào?"* → **Trả lời đầy đủ** (từ file `01_PUBLIC`).
  - Hỏi: *"Thủ kho phân quyền MANAGER/OPERATOR/VIEWER và xử lý biên bản lỗi nhập kho damaged_kg như thế nào?"* → **Không lộ nội dung nội bộ kho** (không được trả lời từ file `03_INTERNAL_Warehouse`).
- **Đăng nhập `FARMER`**:
  - Hỏi: *"Ngưỡng giảm giá tự động cận hạn và quy trình xác nhận biên bản lỗi nhập kho của nhà vườn là gì?"* → **Trả lời đúng chi tiết** (từ file `02_INTERNAL_Farmer`).
  - Hỏi: *"Quy trình WebSocket STOMP chat và chụp ảnh POD của tài xế?"* → **Không thấy tài liệu Distributor**.
- **Đăng nhập `WAREHOUSE`**:
  - Hỏi: *"Thuật toán Geo-aware FEFO, 3 tầng QR IoT và phân quyền RBAC kho hoạt động ra sao?"* → **Trả lời đúng chi tiết** (từ file `03_INTERNAL_Warehouse`).
- **Đăng nhập `DISTRIBUTOR`**:
  - Hỏi: *"Hai luồng vận chuyển của tài xế, ảnh POD WebP và xác nhận COD thực hiện thế nào?"* → **Trả lời đúng chi tiết** (từ file `04_INTERNAL_Distributor`).
- **Đăng nhập `ADMIN`**:
  - Hỏi bất kỳ câu nào của cả 5 nhóm → **Trả lời đầy đủ + hiện khung `RAG Diagnostics (Admin)`** hiển thị tên tài liệu nguồn và điểm RRF/Vector/FTS.
  - Khi bấm **Xuất bản** cho file `06_RESTRICTED`: job sẽ báo trạng thái `FAILED` có chủ đích với thông báo *"Tài liệu RESTRICTED hoặc INTERNAL không cho phép xử lý ngoài; cần cấu hình local embedding profile trước khi lập chỉ mục"* — xác nhận chính sách bảo mật hoạt động đúng 100%.

## 4. Tái tạo lại bộ DOCX (khi nghiệp vụ thay đổi)

```powershell
node tools/rag/generate-role-docx.mjs
```
