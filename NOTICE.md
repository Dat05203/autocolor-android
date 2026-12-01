# Ghi chú về quyền sở hữu và giấy phép

Repo này chỉ chứa phần mã viết cho Android: máy chủ cục bộ, cầu nối LibRaw, lớp giao diện điện thoại, công cụ build. Dự án làm để dùng riêng trên máy của chủ repo; không phát hành APK.

## Không có trong repo

Giao diện, mã xử lý màu, model AI và thư viện preset của **AutoColor 1.0.28** thuộc về chủ sở hữu của AutoColor.

- Các thành phần này không nằm trong repo.
- Lúc build, chúng được chép từ bản đã mua trên máy, theo đường dẫn `autocolor.root` trong `gradle.properties`.
- Vì vậy APK build ra cũng chứa các thành phần đó. **Không đăng APK công khai.**
- Muốn build cần có bản AutoColor hợp lệ của riêng bạn.

## Thư viện bên thứ ba

| Thành phần | Dùng cho | Giấy phép |
|---|---|---|
| [LibRaw](https://www.libraw.org/) 0.21.2 | Đọc RAW. Tải bằng `tools/fetch-libraw.ps1`, không có trong repo | LGPL-2.1 hoặc CDDL-1.0 |
| [ML Kit Face Detection](https://developers.google.com/ml-kit) | Nhận diện mặt | Điều khoản ML Kit của Google |
| zlib (NDK) | LibRaw | zlib |

## Tham khảo thiết kế

- [Image Toolbox](https://github.com/T8RIN/ImageToolbox) (Apache-2.0): danh sách cỡ ảnh theo nền tảng, ý tưởng nhận ảnh chia sẻ, watermark. Repo này chỉ lấy ý tưởng và số liệu, không chép mã.
- [PhotoEditor](https://github.com/burhanrashid52/PhotoEditor) (MIT): ý tưởng chèn chữ / logo.
- [open-design](https://github.com/nexu-io/open-design): nguyên tắc token màu, độ tương phản, chuyển động cho giao diện v1.
