# AutoColor cho điện thoại (Redmi 10)

Bản chuyển AutoColor 1.0.28 sang Android, dùng riêng trên máy của bạn.

- **Phiên bản hiện tại:** `1.0.28-mobile.9`. Xem [CHANGELOG.md](CHANGELOG.md).
- **Quyền sở hữu, giấy phép:** xem [NOTICE.md](NOTICE.md). Repo không chứa tài nguyên của AutoColor gốc.
- **Yêu cầu:**
  - Android 10 trở lên, máy arm64.
  - Để build: Android SDK 33, NDK 25.1.8937393, CMake 3.22.1, JDK 17 (jbr của Android Studio).

## Cấu trúc thư mục

```
app/src/main/
  java/vn/autocolor/mobile/   Máy chủ cục bộ + API (thay entry.cjs), RAW, preset, ML Kit, MediaStore, Activity
  cpp/                        Cầu nối JNI tới LibRaw (rawbridge.cpp, CMakeLists.txt)
  assets/mobile/              Lớp giao diện điện thoại: mobile.js/.css, export-ui.js, exporter.mjs, platforms.json
design/                       Mẫu giao diện, ảnh chụp trên máy thật
tools/                        fetch-libraw.ps1, dev-preview.mjs (xem trước trên máy tính), cdp-eval.mjs (gỡ lỗi WebView)
third_party/LibRaw/           Mã nguồn LibRaw (tải bằng script, không có trong repo)
```

Build nhanh bằng dòng lệnh, ở thư mục dự án:

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; .\gradlew.bat assembleDebug
```

## Quy ước phát triển

- **Commit** theo [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `perf:`, `docs:`, `chore:`…
- **Mỗi lần phát hành:**
  1. Ghi vào `CHANGELOG.md`.
  2. Tăng `versionName` / `versionCode` trong `app/build.gradle.kts`.
  3. Gắn tag `v<versionName>`.
- **Mã gốc AutoColor** (`public/js/*.mjs`) không sửa. Mọi thay đổi cho điện thoại nằm trong `assets/mobile/` và mã Kotlin.

## Giữ nguyên và thay đổi

Giữ nguyên từ bản Windows:
- Toàn bộ giao diện và code xử lý màu (`public/js/*.mjs`).
- Model AI.
- 1.347 preset (Preset BST1 và Thu vien preset).

Thay đổi:
- **Phần chỉ chạy được trên Windows được thay bằng bản tương đương trên Android:**

  | Bản Windows (`entry.cjs`, Node) | Bản Android |
  |---|---|
  | Server `node:http` cổng 5178 | `HttpServer.kt` + `Api.kt`, cùng đường dẫn `/api/*`, cùng định dạng JSON |
  | Cửa sổ Edge/Chrome `--app` | WebView toàn màn hình (`MainActivity.kt`) |
  | `dcraw_emu.exe` / `simple_dcraw.exe` | LibRaw biên dịch bằng NDK (`cpp/rawbridge.cpp`), cùng tham số `-w -o 1 -q 2 -H 2 -4` |
  | Dựng tông RAW (ACR3, bản 10-bit log) | `RawService.kt`, cùng công thức; đọc PPM bằng ánh xạ bộ nhớ và gửi theo dải để tiết kiệm RAM |
  | Codec WIC của Windows | `ImageDecoder` của Android |
  | `face-detect.ps1` (Windows.Media.FaceAnalysis) | ML Kit Face Detection (offline, model nằm trong APK) |
  | Thư mục "Xuat anh" / chọn thư mục | Pictures/AutoColor (hiện trong thư viện ảnh) |
  | Quét ổ đĩa tìm ảnh gốc | Tìm trong MediaStore theo tên và dung lượng |

- **Giao diện cho điện thoại** (mẫu v1 đã duyệt: `design/mockup-ui-v1.html`). Nằm trong `assets/mobile/`, được chèn vào `index.html` khi phục vụ trang; file gốc không bị sửa. Chỉ di chuyển các khối có sẵn của bản gốc, nút mới chỉ bấm hộ nút gốc.
  - **Thanh trên:** ☰ menu, tên ảnh và vị trí (3/12, RAW), nút **So sánh**, nút **Xuất**.
  - **Menu ☰:** Mở ảnh, Thêm ảnh, Đặt lại ảnh đang xem, Mở / Lưu dự án, Xuất hàng loạt, Lưu look .cube, Chất lượng xuất, Nơi lưu.
  - **Thanh công cụ dưới:** 8 mục của bảng gốc là Chuẩn hóa · Match · Preset · Chỉnh (bảng chỉnh chi tiết) · Màu da · Tì vết (Xóa khuyết điểm) · Nắn dáng · Xóa vật.
    - Mỗi lần chỉ mở một mục.
    - Chấm cam cho biết mục đang có hiệu lực.
    - Bấm lại mục đang mở để thu bảng xuống.
  - **Bảng chỉnh dạng tấm trượt:** kéo thanh nắm để chuyển giữa thu gọn, vừa và cao. Histogram nhỏ nằm ở góc bảng.
    - Mục Preset tự mở cao.
    - Preset đang áp và cường độ ghim trên cùng, thư viện cuộn bên dưới.
    - Có chip nhảy nhanh tới Preset BST1, Của tôi và 1000 Preset.
  - **Trên ảnh:**
    - ⤢ toàn màn hình.
    - ↶ ↷ hoàn tác / làm lại.
    - ◐ giữ để xem ảnh gốc (phím `\`).
    - Chụm 2 ngón để zoom, tương đương Alt + lăn chuột. Bấm đúp để về vừa khung.
    - Vuốt ngang để sang ảnh trước hoặc sau (← →). Thao tác này chỉ chạy khi chưa zoom, không bật so sánh và không dùng cọ.
  - **Dải ảnh:**
    - Chạm để đổi ảnh. Nút + để thêm ảnh.
    - **Giữ lâu để chọn nhiều ảnh**, thay cho Ctrl hoặc Shift + bấm. Khi đó hiện 4 nút: Sao chép thông số, Dán, Đồng bộ, Bỏ khỏi danh sách.
  - **Kích thước:** vùng chạm từ 44 đến 48 px. Thanh trượt cao 32 px, nút kéo 22 px.
  - **Xoay ngang:** ảnh bên trái, bảng chỉnh luôn mở bên phải.
  - **Nút Back** lần lượt: thoát cắt khung / đóng bảng Xuất → đóng menu → đóng hộp thoại → thoát chọn nhiều → thoát toàn màn hình → hạ bảng từ cao về vừa → thoát app.

- **Xuất cho mạng xã hội, cắt khung, watermark, chia sẻ** (thêm cho điện thoại)
  - **Cách làm, không sửa mã gốc:**
    - `mobile/exporter.mjs` được phục vụ thay cho `/js/exporter.mjs`. Nó bọc bộ xuất gốc, còn bản gốc được phục vụ ở `/js/exporter.orig.mjs`.
    - Lớp bọc chỉ đổi điểm ảnh trước khi mã hóa. Việc mã hóa JPEG 4:4:4 / PNG / TIFF, EXIF, sRGB và 300 dpi vẫn do bộ xuất gốc làm.
    - Khi không bật mục nào, ảnh xuất ra y như bản gốc.
  - **Cắt khung** (nút trên ảnh):
    - Chọn tỉ lệ: Tự do, Gốc, 1:1, 4:5, 3:4, 2:3, 9:16, 16:9, 3:2, 1.91:1.
    - Xoay 90°, lật ngang.
    - Cắt / xoay / lật chép nguyên điểm ảnh, không nội suy.
    - Khung được nhớ theo tên ảnh. Ngoài chế độ cắt, vùng bị cắt hiện tối trên ảnh.
  - **Bảng Xuất** (nút Xuất):
    - **Chọn nền tảng và cỡ.** Danh sách nằm trong `mobile/platforms.json`; sửa file đó rồi build lại khi nền tảng đổi quy định.
      - Nguồn thông số: các cỡ có sẵn của bản gốc (Facebook 2048, Instagram 1350) và danh sách mẫu xuất của Image Toolbox.
      - Cỡ w×h: tự cắt giữa ảnh đúng tỉ lệ, hoặc dùng khung cắt tay, rồi thu về đúng cỡ.
      - Không phóng to ảnh nhỏ.
    - **Cách giữ ảnh không vỡ:**
      - Xuất đúng cỡ nền tảng dùng, để nền tảng không phải thu nhỏ lại thêm lần nữa.
      - Thu nhỏ bằng trung bình diện tích trên ánh sáng tuyến tính, giống bước dựng RAW.
      - Làm nét nhẹ sau khi thu nhỏ.
      - JPEG 4:4:4 kèm hồ sơ màu sRGB.
    - **Dung lượng tối đa** (JPEG): tự tìm chất lượng cao nhất trong khoảng 60 đến mức đang đặt mà vẫn vừa giới hạn. Nếu không đạt thì thông báo rõ.
    - **Watermark** chữ hoặc logo PNG: vị trí 9 ô, cỡ, độ rõ, cách mép, đổ bóng. Xem trước ngay trên ảnh. Áp cả khi xuất nhiều ảnh, không áp cho TIFF.
    - **Tên file:** `tên_autocolor` / `tên_nền tảng` / giữ tên gốc / `ngày_tên`.
    - **Xuất & chia sẻ** mở bảng chia sẻ của Android ngay sau khi xuất. Thông báo "Đã lưu" cũng có nút Chia sẻ, kể cả khi xuất nhiều ảnh.
  - **Nhận ảnh từ app khác:** chọn "Chia sẻ → AutoColor" hoặc "Mở bằng AutoColor" từ Thư viện, Zalo…, một hoặc nhiều ảnh.
    - Ảnh được chép vào bộ nhớ đệm của app (`cache/inbox`, tự xóa sau 6 giờ), rồi nạp vào dải ảnh như khi bấm "Mở ảnh".
    - Ảnh trùng tên và dung lượng với ảnh đã có thì bỏ qua.
    - Nếu đang hiện hộp "Khôi phục phiên", app đợi bạn trả lời xong mới nạp.

- **Vùng** (chỉnh theo vùng, xóa phông): Cọ, Dải thẳng, Dải tròn, Người, Nền; mỗi vùng chỉnh sáng và màu riêng
  - Các vùng được cộng sẵn thành 3 bảng thông số nên GPU tốn như nhau dù có 1 hay 8 vùng.
  - Phần thêm vào shader được chèn theo mốc chữ. Nếu bản gốc đổi shader, app tự dùng shader gốc và tắt mục này.
- **Công thức** (menu ☰ → Công thức; nút "Áp công thức" khi chọn nhiều ảnh)
  - Lưu toàn bộ chỉnh của ảnh đang xem thành mẫu có tên: Chuẩn hóa, Match và ảnh mẫu, Preset, bảng Chỉnh, Màu da, Xóa khuyết điểm, Nắn dáng.
  - Áp 1 chạm cho ảnh đang xem / ảnh đã chọn / cả dải ảnh, giống "Dán thông số" của bản gốc.
  - Lưu trong `files/Cong thuc` của app. Mục Gợi ý sửa ảnh đề xuất công thức hợp cảnh.
  - Cách làm: máy chủ nối `mobile/app-bridge.js` vào cuối `/js/app.mjs` khi phục vụ, để dùng lại các hàm lưu / áp thông số của bản gốc. File gốc không đổi.

- **Gợi ý sửa ảnh** (nút "N gợi ý" trên ảnh, hoặc "Gợi ý sửa" ở mục Chuẩn hóa)
  - Đo ảnh đang hiển thị và phát hiện: thiếu sáng, cảnh đêm, cháy sáng, trời cháy hoặc nhạt, ngược sáng, vùng tối bệt, sương mờ, ám màu, màu nhạt, tương phản gắt.
  - Mỗi thẻ ghi lý do bằng số đo và mức chỉnh cụ thể. Áp 1 chạm qua đúng các thanh trượt gốc, nên Hoàn tác vẫn dùng được.
  - Có mức Nhẹ / Vừa / Mạnh, và "Áp tất cả" gộp thành 1 bước.
  - Nhận loại cảnh (chân dung dùng nhận diện mặt ML Kit) để gợi ý bộ preset hợp cảnh.

## Build lần đầu

1. **Cài SDK.** Mở Android Studio (bản 2022.2 trên máy là đủ), vào More Actions → SDK Manager:
   - Thẻ SDK Platforms: tích **Android 13.0 (API 33)**.
   - Thẻ SDK Tools: tích **Android SDK Build-Tools**, **NDK (Side by side)** và **CMake 3.22.1**.

   Bấm OK, rồi tự đọc và chấp nhận các điều khoản cài đặt.
2. **Lấy mã nguồn LibRaw** để đọc RAW giống bản Windows. Cần có git.
   ```powershell
   powershell -ExecutionPolicy Bypass -File "C:\Tool AFF\autocolor-android\tools\fetch-libraw.ps1"
   ```
   Nếu bỏ qua bước này, app vẫn build được, nhưng ảnh RAW sẽ chỉ mở được qua codec của Android hoặc ảnh xem trước nhúng trong file.
3. **Build APK.** Mở thư mục `C:\Tool AFF\autocolor-android` trong Android Studio, đợi Gradle Sync xong, rồi chọn Build → Build Bundle(s) / APK(s) → Build APK(s).
   File ra nằm ở `app\build\outputs\apk\debug\app-debug.apk`, nặng khoảng 400 MB vì chứa toàn bộ model và preset.
   Bước build tự chép tài nguyên từ `C:\Tool AFF\autocolor`. Đường dẫn này nằm trong `gradle.properties` → `autocolor.root`.
4. **Cài lên Redmi 10:**
   - Trên điện thoại: Cài đặt → Thông tin điện thoại → bấm "Phiên bản MIUI" 7 lần. Sau đó vào Cài đặt bổ sung → Tùy chọn nhà phát triển, bật **Gỡ lỗi USB** và **Cài đặt qua USB**.
   - Cắm cáp, rồi chạy:
   ```powershell
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "C:\Tool AFF\autocolor-android\app\build\outputs\apk\debug\app-debug.apk"
   ```

Lần mở đầu tiên, app giải nén thư viện preset (khoảng 56 MB) vào bộ nhớ app, mất vài giây.

## Xem trước giao diện trên máy tính

```powershell
node "C:\Tool AFF\autocolor-android\tools\dev-preview.mjs"
```
Sau đó mở http://localhost:5179 và chọn chế độ điện thoại trong DevTools. Ở chế độ này API chỉ là giả lập (thư viện preset rỗng, không đọc RAW).

## Đã kiểm tra trên máy thật (Samsung SM-M205G, Android 10, Mali-G71, 3 GB RAM – 2026-12-01)

- Cài và chạy được. LibRaw đã nạp. Giải nén đủ 1.347 preset.
- Đọc preset (profile có `crs:Table`, preset thường, BST1, `.cube`) cho kết quả giống hệt `entry.cjs` gốc.
- Nạp ảnh, chuẩn hóa tự động, áp preset (khoảng 0,9 giây) và xuất JPEG vào Pictures/AutoColor đều chạy được.
- API nhận diện mặt (ML Kit) chạy, nhưng mới chỉ thử với ảnh không có người.
- WebView: `crossOriginIsolated = false`, nên AI chạy một luồng.
- WebGL `MAX_TEXTURE_SIZE = 4096`: giống bản gốc, ảnh được giới hạn theo GPU, nên ảnh trên 4096 px sẽ được xuất ở 4096 px.
- **RAW** (Sony ARW 33 MP, 4688×7028):
  - LibRaw giải mã và app dựng tông mất khoảng 23 giây; mở trên giao diện mất khoảng 33 giây.
  - Ảnh xem trước nhúng lấy ra trong 1,7 giây.
  - Kết quả 8-bit trùng **từng byte** (cùng SHA-256) với `renderHdrPpm` của `entry.cjs` chạy trên cùng file PPM.
  - Gain và H khớp. Bản 10-bit lệch tối đa ±1 mã, do nhiễu dither phụ thuộc cách chia luồng, giống bản gốc.
  - Xuất JPEG 2732×4096 (giới hạn GPU) mất khoảng 3,4 giây, giữ EXIF và ICC sRGB, 300 dpi.

### Tối ưu mở RAW cho điện thoại (đo trên cùng file ARW 33 MP)

| | Ban đầu | Sau tối ưu |
|---|---|---|
| Phía server (LibRaw + dựng tông) | 23,4 giây | **khoảng 10 giây** |
| Mở trên giao diện | 33,3 giây | **18,6 giây** |
| Dữ liệu truyền vào WebView | 263 MB | **85 MB** |
| Bộ nhớ JS | 304 MB | **167 MB** |
| Chế độ RAW | "8-bit (card đồ họa thiếu bộ nhớ)" | **dải sáng đầy đủ** |

1. **Dựng thẳng ở giới hạn GPU.** `mobile.js` gửi `maxSide` (bằng `MAX_TEXTURE_SIZE`) kèm `/api/raw`. Server thu nhỏ theo trung bình diện tích trên dữ liệu tuyến tính 16-bit, sau đó mới dựng tông.
   - Thống kê phơi sáng vẫn tính trên ảnh gốc, nên gain và H giữ đúng như bản Windows.
   - Bản 10-bit nay cùng kích thước với ảnh hiển thị, nên `gl.mjs` dùng được chế độ dải sáng đầy đủ. Trước đó lỗi không phải do thiếu bộ nhớ: `setImage` đòi `hdr.w === w`.
2. **Giữ ảnh LibRaw trong RAM** (`dcraw_make_mem_image`) thay vì ghi rồi đọc lại PPM 200 MB. Bước ghi file trên điện thoại mất 7 giây. Dữ liệu giống hệt PPM: đã kiểm bằng SHA-256.
3. **Không để LibRaw xoay ảnh dọc.** Xoay sau, gộp vào bước thu nhỏ, giảm từ 5,1 giây xuống 0,7 giây cho phần chép ảnh.
   - Lấy mẫu thống kê vẫn theo đúng thứ tự điểm của ảnh đã xoay.
   - So với LibRaw tự xoay: chỉ 89 trên 33,5 triệu giá trị màu lệch 1 mức (làm tròn số thực).
   - Cờ kiểm tra: `/api/raw?…&libflip=1` để LibRaw tự xoay như cũ.
4. **Bật OpenMP cho LibRaw** (`-fopenmp -static-openmp`): kết quả giống hệt, nhanh hơn khoảng 1 giây.
5. **Nhật ký thời gian từng bước:** `adb logcat -s AutoColorRaw AutoColor`.

Ở máy tính hoặc GPU không giới hạn (không có `maxSide`), app chạy đúng đường cũ: ảnh đủ kích thước, LibRaw tự xoay.
- **Chưa thử:** xóa vật thể (LaMa), nắn dáng, nhận diện mặt trên ảnh có người.

### Giao diện điện thoại v1 (thử trên SM-M205G, 2026-12-01)

Đã chạy đúng bằng chạm thật qua `adb input`:
- 8 mục trên thanh dưới.
- Kéo tấm trượt lên (cao) và xuống (thu gọn).
- Áp preset thật (BST1_NangTho / Light & Soft) và chấm cam báo mục đang bật.
- So sánh Trước/Sau.
- Menu ☰.
- Giữ lâu để chọn nhiều ảnh. Ở chế độ này chạm để thêm hoặc bớt ảnh, Back để thoát.
- Vuốt ngang để đổi ảnh. Ở ảnh cuối thì không đổi.

Chưa thử chụm 2 ngón bằng tay thật: `adb` không giả lập được. Phần code này giữ nguyên như bản trước.

Ảnh chụp màn hình trên máy: `design/ui-v1-tren-may.png`.

### Xuất cho mạng xã hội (thử 2026-12-01)

Đã chạy đúng trên SM-M205G bằng chạm thật:
- **Cắt khung:** tỉ lệ 4:5, kéo khung, kéo góc mà vẫn giữ tỉ lệ.
- **Xuất Instagram 4:5 kèm watermark:** ra 1080×1350, đúng vùng cắt, watermark ở góc dưới phải.
- **Xuất & chia sẻ:** mở bảng chia sẻ của Android, có ảnh xem trước.
- **"Chia sẻ → AutoColor":** ảnh được nạp vào dải ảnh.

Đã chạy đúng trên bản xem trước ở máy tính:
- **Xoay 90° + cắt 4:5:** chiều xoay đúng.
- **Facebook HD:** cạnh dài 2048.
- **Giới hạn 1 MB:** ra file 1.043.711 byte ở JPEG 75.
- **Đặt tên** `tên_fb-hd`.

Chưa thử: lật ngang khi xuất trên máy thật, logo PNG, xuất TIFF có cắt khung.

## Gỡ lỗi trên máy

- Nhật ký nằm ở `/data/data/vn.autocolor.mobile/files/autocolor.log`. Đọc bằng:
  ```powershell
  & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" exec-out run-as vn.autocolor.mobile cat files/autocolor.log
  ```
- Chạy JS trong trang của app từ máy tính: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>` rồi `node tools/cdp-eval.mjs "document.title"`.
- Cắm cáp rồi mở `chrome://inspect` trên Chrome máy tính để xem console của WebView.
- Nếu máy thiếu RAM khi mở ảnh rất lớn, có thể giới hạn cạnh ảnh làm việc bằng `maxTextureCap` trong `assets/mobile/mobile.js`. Lưu ý: ảnh xuất cũng bị giới hạn theo, nên mặc định tắt.
