# Nhật ký thay đổi

Mọi thay đổi đáng chú ý của dự án được ghi ở đây.

- Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/).
- Số phiên bản theo dạng `<bản AutoColor gốc>-mobile.<n>`. Ví dụ `1.0.28-mobile.4` là bản mobile thứ 4 dựa trên AutoColor 1.0.28.
- `versionCode` của Android bằng `10028 × 100 + n`.

> Các bản `mobile.1` đến `mobile.3` được làm trước khi có repo nên nằm chung trong commit đầu tiên. Tag git bắt đầu từ `v1.0.28-mobile.4`.

## [Chưa phát hành]

## [1.0.28-mobile.9] - 2026-12-24: Giao diện máy tính bảng

### Thêm
- **Giao diện máy tính bảng** (từ 700 × 600 px, vd. Redmi Pad SE):
  - Nằm ngang: menu mở từ trái; bảng Xuất, Watermark, Công thức, Gợi ý mở ở cột phải nên ảnh vẫn thấy trọn.
  - Nằm dọc: bảng rộng tối đa 620 px ở giữa, thư viện preset 5 cột.
  - Nhãn thanh mục, ảnh nhỏ trong dải và biểu đồ to hơn.

### Thay đổi
- Chế độ RAM thấp dựa vào RAM thật do Android báo (dưới 4600 MB). Trước đây máy 6 GB cũng bị tính là máy 4 GB vì WebView làm tròn xuống.

### Sửa
- Xoay ngang: cột chỉnh không còn nở rộng ở mục Chuẩn hóa.

## [1.0.28-mobile.8] - 2026-12-22: Chọn nơi lưu phiên

### Thêm
- **Nơi lưu phiên** (menu ☰ → Dự án, `mobile/session.js`, `ProjectStore.kt`):
  - Chọn thư mục trên máy để lưu dự án và phiên làm việc. File còn nguyên khi gỡ app.
  - Dự án có sẵn trong app được chép sang, không đè file trùng tên. Phiên cũ nằm sẵn trong thư mục được giữ thành dự án "Phien cu …".
  - Không ghi được ra thư mục thì lưu tạm trong app và báo lại.
- **Bật / tắt tự lưu.** Khi tắt, phiên chỉ lưu lúc bấm Lưu dự án, và thoát app khi còn ảnh đã chỉnh phải bấm Back 2 lần.

### Thay đổi
- Menu ☰: "Nơi lưu" đổi tên thành "Nơi lưu ảnh xuất".

## [1.0.28-mobile.7] - 2026-12-22: Chỉnh theo vùng và xóa phông

### Thêm
- **Chỉnh theo vùng** (mục "Vùng", `mobile/mask.js` + `mobile/gl-mask.mjs`), tối đa 8 vùng mỗi ảnh:
  - Loại vùng: Cọ, Dải thẳng, Dải tròn, Người, Nền (AI). Vùng nào cũng tô thêm / tô bớt, đảo, nhân bản, đổi tên, bật / tắt được.
  - Chỉnh riêng: Phơi sáng, Tương phản, Vùng sáng, Vùng tối, Điểm trắng, Điểm đen, Nhiệt độ, Tint, Bão hòa, Cường độ vùng.
  - Với RAW, vùng được tính trên ánh sáng cảnh nên kéo sáng xuống vẫn lấy lại chi tiết.
  - Hoàn tác, tự lưu, dự án, Sao chép / Dán và Công thức đi theo sẵn. Dán sang ảnh khác thì bỏ nét cọ, giữ dải và vùng AI.
- **Xóa phông:** AI tách người, làm mờ hậu cảnh kiểu đĩa tròn, chỉnh được độ mờ và tô sửa vùng mờ.
- **Cân bằng trắng có sẵn** ở mục Chuẩn hóa: Như chụp, Tự động, Nắng, Nhiều mây, Bóng râm, Đèn vàng, Huỳnh quang, Đèn flash.
- **★ Preset yêu thích** và nhóm Gần đây ở đầu thư viện.

### Thay đổi
- Chọn vật, Xóa vật, phân vùng mặt chạy bằng ONNX Runtime gốc của Android; có kiểm tra RAM trước khi chạy.
- Máy RAM từ 4 GB trở xuống: không giải mã trước ảnh bên cạnh, giữ 2 ảnh đã giải mã, nhả model AI sau 45 giây không dùng.
- `/js/gl.mjs` được phục vụ bằng lớp bọc `mobile/gl-mask.mjs` (bản gốc ở `/js/gl.orig.mjs`). Không có vùng nào thì điểm ảnh trùng 100% bản gốc.

### Sửa
- AI tách da / tách người (MediaPipe) hỏng trên WebView vì chạy bằng GPU: nay ép chạy CPU (`mobile/mp-vision.mjs`).

### Đo trên SM-M205G (RAW 2732×4096)
- Vẽ lại khi kéo thanh trượt: 85 ms khi không có vùng, 99 ms khi có vùng.
- Tách người lần đầu khoảng 8,5 giây (gồm nạp model).
- Dựng ảnh xuất: 1,4 giây thường, 6,4 giây khi có vùng Người và xóa phông.

## [1.0.28-mobile.6] - 2026-12-02: Công thức

### Thêm
- **Công thức** (`mobile/recipes.js`): lưu toàn bộ chỉnh của ảnh đang xem thành mẫu có tên, kèm ảnh nhỏ, tóm tắt và loại cảnh.
  - Lưu: Chuẩn hóa, Match màu và ảnh mẫu, Preset và cường độ, bảng Chỉnh, Màu da, Xóa khuyết điểm (tự động), Nắn dáng (thanh chung).
  - Không lưu phần chỉ đúng với ảnh nguồn: nét tô tay, điểm chấm da, vật đã xóa, nắn tay từng người, khung cắt.
  - Áp 1 chạm cho ảnh đang xem / ảnh đã chọn / cả dải ảnh. Mặc định giữ Chuẩn hóa riêng của từng ảnh.
  - Đổi tên, xóa (chạm 2 lần để xác nhận).
  - Công thức hợp loại cảnh của ảnh đang xem được xếp lên đầu.
- **Chỗ mở Công thức:**
  - Menu ☰ → "Công thức của tôi", "Lưu ảnh này thành công thức".
  - Nút "Áp công thức" trên thanh chọn nhiều ảnh.
  - Mục "Công thức của bạn hợp cảnh này" trong bảng Gợi ý sửa ảnh.
- **API:** `GET /api/recipes`, `GET|POST /api/recipe` (lưu `files/Cong thuc/<id>.json`, ghi vào file tạm rồi mới thay).

### Thay đổi
- Máy chủ nối `mobile/app-bridge.js` vào cuối `/js/app.mjs` khi phục vụ; file gốc trong APK không đổi. Đoạn này đưa ra `window.__acBridge`, gồm các hàm sẵn có của bản gốc:
  - `snapshotSettings`, `presetRef` / `presetFromRef`, `refPng` / `refFromSaved`, `applyToAssets`.
  - Nhờ vậy Công thức lưu và áp đúng như "Lưu dự án" / "Dán thông số" của bản gốc. Preset được nhớ theo tên và nhóm, không theo số thứ tự.
- Thanh chọn nhiều ảnh có 5 nút.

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

[Chưa phát hành]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.9...HEAD
[1.0.28-mobile.9]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.8...v1.0.28-mobile.9
[1.0.28-mobile.8]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.7...v1.0.28-mobile.8
[1.0.28-mobile.7]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.6...v1.0.28-mobile.7
[1.0.28-mobile.6]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.5...v1.0.28-mobile.6
[1.0.28-mobile.5]: https://github.com/Dat05203/autocolor-android/compare/v1.0.28-mobile.4...v1.0.28-mobile.5
[1.0.28-mobile.4]: https://github.com/Dat05203/autocolor-android/releases/tag/v1.0.28-mobile.4
