# Nhật ký thay đổi

Mọi thay đổi đáng chú ý của dự án được ghi ở đây.

- Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/).
- Số phiên bản theo dạng `<bản AutoColor gốc>-mobile.<n>`. Ví dụ `1.0.28-mobile.4` là bản mobile thứ 4 dựa trên AutoColor 1.0.28.
- `versionCode` của Android bằng `10028 × 100 + n`.

> Các bản `mobile.1` đến `mobile.3` được làm trước khi có repo nên nằm chung trong commit đầu tiên. Tag git bắt đầu từ `v1.0.28-mobile.4`.

## [Chưa phát hành]

## [1.0.28-mobile.5] - 2026-12-01: Gợi ý sửa ảnh tự động

### Thêm
- **Gợi ý sửa ảnh** (`mobile/ai-suggest.js`): đo ảnh đang hiển thị rồi đưa ra các thẻ gợi ý, mỗi thẻ kèm lý do bằng số đo và mức chỉnh cụ thể. Các lỗi phát hiện được:
  - Thiếu sáng, cảnh đêm.
  - Vùng sáng bị cháy.
  - Bầu trời cháy / bệt trắng, bầu trời nhạt.
  - Ngược sáng, vùng tối bệt đen.
  - Sương mờ / ảnh đục.
  - Ám màu, màu nhạt, tương phản gắt.
  - Với RAW chưa chuẩn hóa: gợi ý chạy "Tự động" của bản gốc trước.
- **Cách áp gợi ý:**
  - Áp 1 chạm qua đúng các thanh trượt của bảng "Chỉnh" gốc (gồm Trộn màu theo dải). Mỗi lần áp là 1 bước Hoàn tác của bản gốc.
  - Mức áp: Nhẹ / Vừa / Mạnh.
  - "Áp tất cả" gộp thành 1 bước; mỗi thanh lấy mức mạnh nhất thay vì cộng dồn.
  - Bỏ từng gợi ý đã áp.
- **Nhận diện loại cảnh:** chân dung (dùng nhận diện mặt ML Kit có sẵn), phong cảnh, cảnh đêm, đời thường. Mỗi loại kèm gợi ý bộ preset hợp cảnh (Nắng Thơ, Kỷ Yếu, Cưới, Du Lịch, Cinema, Street…); chạm để mở đúng bộ trong thư viện.
- **Chỗ mở gợi ý:**
  - Nút "N gợi ý" trên ảnh, tự cập nhật khi đổi ảnh.
  - Nút "Gợi ý sửa" ở đầu mục Chuẩn hóa.

### Ghi chú
- Phần phát hiện là phép đo trên ảnh (phân bố sáng tối, kênh tối, vùng trời phía trên, so sánh giữa ảnh với viền, phân tích cảnh của `scene.mjs` gốc). Không thêm model AI mới, không dùng model hay mã của app khác.
- Ý tưởng chia nhóm lỗi tham khảo cách các app chỉnh ảnh điện thoại phổ biến trình bày tính năng "tối ưu thông minh".

## [1.0.28-mobile.4] - 2026-12-01: Xuất cho mạng xã hội

### Thêm
- **Cắt khung** (nút trên ảnh):
  - Chọn tỉ lệ: Tự do, Gốc, 1:1, 4:5, 3:4, 2:3, 9:16, 16:9, 3:2, 1.91:1.
  - Xoay 90°, lật ngang.
  - Cắt / xoay / lật chép nguyên điểm ảnh, không nội suy.
  - Khung được nhớ theo tên ảnh. Ngoài chế độ cắt, vùng bị cắt hiện tối trên ảnh.
- **Bảng Xuất:**
  - Chọn nền tảng và cỡ cho Facebook, Instagram, TikTok, Threads, X, khai báo trong `mobile/platforms.json`.
  - Với cỡ w×h: tự cắt giữa ảnh cho đúng tỉ lệ, hoặc dùng khung cắt tay, rồi thu về đúng cỡ. Không phóng to ảnh nhỏ.
- **Thu nhỏ khi xuất** theo trung bình diện tích trên ánh sáng tuyến tính. Có tùy chọn làm nét nhẹ sau khi thu nhỏ.
- **Giới hạn dung lượng JPEG** (300 KB đến 5 MB): tìm nhị phân chất lượng cao nhất trong khoảng 60 đến mức đang đặt mà vẫn vừa.
- **Watermark** chữ hoặc logo PNG: vị trí 9 ô, cỡ, độ rõ, cách mép, đổ bóng, xem trước trên ảnh. Áp cả khi xuất nhiều ảnh.
- **Mẫu tên file:** `tên_autocolor`, `tên_nền tảng`, giữ tên gốc, `ngày_tên`.
- **Xuất & chia sẻ:** mở bảng chia sẻ của Android sau khi xuất. Thông báo "Đã lưu" có thêm nút Chia sẻ.
- **Nhận ảnh từ app khác:** `SEND`, `SEND_MULTIPLE`, `VIEW`, `EDIT` với `image/*`. Ảnh được chép vào `cache/inbox` rồi nạp vào dải ảnh.
- **API mới:** `/api/share`, `/api/inbox`. `/api/save` trả thêm `uri`.

### Thay đổi
- `/js/exporter.mjs` nay được phục vụ bằng lớp bọc `mobile/exporter.mjs`; bản gốc ở `/js/exporter.orig.mjs`.
  - Mã hóa JPEG / PNG / TIFF, EXIF, sRGB vẫn do bộ xuất gốc làm.
  - Không bật mục nào thì kết quả y như trước.
- `MainActivity` dùng `launchMode="singleTask"`, để ảnh chia sẻ khi app đang mở đi vào đúng phiên đang làm.
- Đổi cách đánh `versionCode` (1002804). Lần mở đầu sau khi cập nhật, app giải nén lại thư viện preset.

## [1.0.28-mobile.3] - 2026-12-01: Giao diện điện thoại v1

### Thêm
- Thanh trên mới: menu ☰, tên ảnh và vị trí, nút So sánh, nút Xuất.
- Menu ☰ gom các lệnh ít dùng của thanh trên gốc.
- Thanh công cụ dưới với 8 mục của bảng gốc.
  - Có chấm báo mục đang có hiệu lực.
  - Bảng chỉnh dạng tấm trượt ba mức, kéo bằng thanh nắm.
- Mục Preset: preset đang áp và cường độ ghim trên cùng. Có chip nhảy nhanh tới BST1, Của tôi, 1000 Preset.
- Nút trên ảnh: hoàn tác / làm lại, giữ để xem gốc, toàn màn hình. Vuốt ngang để đổi ảnh.
- Giữ lâu trên dải ảnh để chọn nhiều, kèm thanh Sao chép / Dán / Đồng bộ / Bỏ khỏi danh sách.
- Màn trống có nút lớn "Mở ảnh", "Mở dự án đã lưu".
- Mẫu thiết kế: `design/mockup-ui-v1.html`.

### Sửa
- Giữ lâu không nhận trên Android: Chrome báo `pointercancel` trước khi hết giờ chờ. Nay bắt thêm `contextmenu`.
- Ký tự ▶ / ◀ bị Android vẽ thành emoji: thay bằng mũi tên vẽ bằng CSS.
- Giữ lâu trên ảnh làm bôi đen chữ.

## [1.0.28-mobile.2] - 2026-12-01: Tối ưu mở RAW

### Thay đổi
- Dựng RAW thẳng ở cỡ giới hạn của GPU (`maxSide`): thu nhỏ trên dữ liệu tuyến tính 16-bit rồi mới dựng tông. Thống kê phơi sáng vẫn tính trên ảnh gốc.
- Giữ ảnh LibRaw trong RAM (`dcraw_make_mem_image`) thay vì ghi rồi đọc lại PPM 200 MB.
- Không để LibRaw xoay ảnh dọc; app tự xoay, gộp vào bước thu nhỏ.
- Bật OpenMP cho LibRaw.

### Kết quả (ARW 33 MP trên SM-M205G)
- Mở trên giao diện từ 33,3 giây xuống 18,6 giây.
- Dữ liệu truyền vào WebView từ 263 MB xuống 85 MB.
- Chế độ dải sáng đầy đủ dùng được trên điện thoại.

## [1.0.28-mobile.1] - 2026-12-01: Bản chuyển đầu tiên

### Thêm
- Máy chủ HTTP cục bộ bằng Kotlin, thay `entry.cjs` (Node). Giữ nguyên đường dẫn `/api/*` và dạng JSON.
- Đọc RAW bằng LibRaw biên dịch NDK, cùng tham số `dcraw_emu -w -o 1 -q 2 -H 2 -4`.
- Dựng tông ACR3 và bản 10-bit log cho kết quả trùng `renderHdrPpm` gốc.
- Thư viện 1.347 preset; đọc XMP / `crs:Table` cho kết quả giống hệt bản gốc.
- Nhận diện mặt bằng ML Kit, thay Windows.Media.FaceAnalysis.
- Lưu ảnh vào Pictures/AutoColor qua MediaStore. Tìm lại ảnh gốc theo tên và dung lượng.
- WebView toàn màn hình. Lớp giao diện điện thoại đầu tiên: bố cục dọc, chụm 2 ngón để zoom.

## Đã biết

- WebView không bật được `crossOriginIsolated`, nên AI chạy WASM một luồng.
- Ảnh làm việc và ảnh xuất bị giới hạn theo `MAX_TEXTURE_SIZE` của GPU (4096 trên Mali-G71), giống bản gốc.
- Chưa thử trên máy thật:
  - Xóa vật thể (LaMa), nắn dáng, nhận diện mặt trên ảnh có người.
  - Watermark bằng logo PNG, lật ngang khi xuất, xuất TIFF có cắt khung.

[Chưa phát hành]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.5...HEAD
[1.0.28-mobile.5]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.4...v1.0.28-mobile.5
[1.0.28-mobile.4]: https://github.com/Dat05203/autocolor-android/releases/tag/v1.0.28-mobile.4
