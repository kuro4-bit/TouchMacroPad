# Touch Macro Pad

Dùng trình duyệt Android làm bảng điều khiển cho PC Windows qua Wi-Fi. Xoay ngang điện thoại để xếp mỗi hàng 4 nút.

| Nhãn mẫu | Tên thao tác | Thao tác mặc định |
| --- | --- | --- |
| **Mở Zed** | `open_zed` | Khởi chạy Zed đã cài trên PC. |
| **Thư mục dự án** | `open_project` | Mở đường dẫn `projectFolder` trong `pad.config.json`. |
| **Chụp vùng chọn** | `capture_region` | Gửi `Win + Shift + S`. Dùng chuột trên PC để kéo vùng muốn chụp. |
| **Tắt/bật mic** | `mute_mic` | Đổi trạng thái tắt tiếng của thiết bị đầu vào mặc định và báo lại trên điện thoại. |
| **Giảm âm lượng** | `volume_down` | Gửi phím giảm âm lượng để Windows hiện thanh âm lượng trên màn hình PC. Nút trên điện thoại cập nhật phần trăm. |
| **Tăng âm lượng** | `volume_up` | Gửi phím tăng âm lượng để Windows hiện thanh âm lượng trên màn hình PC. Nút trên điện thoại cập nhật phần trăm. |
| **Tắt/bật loa** | `mute_speakers` | Đổi trạng thái tắt tiếng của thiết bị đầu ra mặc định. |
| **Phát/tạm dừng** | `play_pause` | Gửi phím media cho trình phát đang hoạt động trên Windows. |
| **Remote Desktop** | `open_remote_desktop` | Mở hộp thoại Remote Desktop Connection để bạn chọn máy cần kết nối. |
| **Hiện desktop** | `show_desktop` | Gửi `Win + D` để hiện desktop hoặc khôi phục cửa sổ. |
| **File Explorer** | `open_explorer` | Mở File Explorer. |
| **Khóa máy** | `lock_pc` | Giữ nút 0,7 giây để khóa phiên Windows đang đăng nhập. |

Nút đang gửi lệnh hiện **Đang gửi…**, sau đó đổi màu theo kết quả. Trạng thái mic, loa và phần trăm âm lượng cập nhật khi kết nối, sau khi bấm và định kỳ khi bảng điều khiển đang mở.

## Chạy trên Windows

1. Cần Windows 10 hoặc 11, [Node.js 22 trở lên](https://nodejs.org/en/download) và [Zed](https://zed.dev/download) cho nút mở trình soạn thảo.
2. Mở thư mục dự án trong File Explorer và bấm đúp **Start Touch Macro Pad.bat**. File sẽ cài thư viện nếu thiếu. Nếu muốn chạy bằng PowerShell, dùng các lệnh sau.

   ```powershell
   npm.cmd ci
   npm.cmd start
   ```

3. Giữ cửa sổ **Touch Macro Pad** đang mở. Nếu Windows hỏi quyền truy cập mạng cho Node.js, cho phép trên **Private networks** đối với Wi-Fi nhà bạn.
4. Kết nối Android và PC vào cùng mạng Wi-Fi. Dùng camera hoặc Google Lens quét mã QR trong cửa sổ **Touch Macro Pad** rồi mở liên kết. Ở lần ghép nối đầu tiên, nhập mã 6 chữ số bên dưới mã QR.
5. Bấm các nút để thử. Dùng menu trình duyệt để thêm trang vào màn hình chính và lần sau mở từ biểu tượng đó. Trình duyệt nhớ ghép nối tối đa 30 ngày với cùng địa chỉ và cổng. Đóng cửa sổ **Touch Macro Pad** để dừng máy chủ.

## Chỉnh nút trên PC

Mở [Chỉnh nút](http://127.0.0.1:8765/edit) trên PC đang chạy Touch Macro Pad. Nếu dùng cổng khác, mở đường dẫn **Chỉnh nút trên PC** in trong cửa sổ chạy ứng dụng.

1. Bấm **Thêm nút**, tìm và chọn một ứng dụng Windows đã cài, rồi đặt tên nút. Bạn cũng có thể chọn thao tác có sẵn, mở thư mục hoặc gửi phím tắt.
2. Chọn nút trong danh sách để sửa hoặc xóa. Kéo tay nắm bên trái để đổi thứ tự, hoặc dùng hai nút mũi tên trong phần chi tiết.
3. Bấm **Lưu thay đổi**. Ứng dụng ghi vào `pad.config.json` và bảng trên Realme tự cập nhật.

## Đổi thư mục dự án

Mở [pad.config.json](pad.config.json) trên PC và đổi `projectFolder`. Giá trị mặc định `.` mở thư mục Touch Macro Pad. Có thể dùng đường dẫn tuyệt đối, ví dụ `"D:/Projects/My Project"`, hoặc đường dẫn tương đối tính từ thư mục Touch Macro Pad. Thay đổi có hiệu lực ở lần bấm tiếp theo.

## Tự chỉnh bảng nút

Danh sách `buttons` trong [pad.config.json](pad.config.json) là toàn bộ bảng. Thêm hoặc xóa mục để thay số nút, sửa `label` để đổi tên và đổi thứ tự các mục để di chuyển nút. Bảng trên điện thoại tự cập nhật sau khi bạn lưu file. Nếu JSON có lỗi, bảng hiện lỗi và tiếp tục dùng bản lưu hợp lệ gần nhất.

Dùng `action` để gọi một thao tác có sẵn trong bảng trên hoặc một thao tác bạn định nghĩa trong `actions`. Bạn cũng có thể khai báo `type` và các tùy chọn trực tiếp trên nút. `icon` là ký hiệu tùy chọn hiển thị trên nút.

```json
{
  "actions": {
    "word": { "type": "open_app", "path": "WINWORD.EXE" },
    "chrome": { "type": "open_app", "path": "chrome.exe" }
  },
  "buttons": [
    { "label": "Word", "icon": "W", "action": "word" },
    { "label": "Chrome", "action": "chrome" },
    { "label": "Firefox", "type": "open_app", "path": "firefox.exe" },
    { "label": "Trang công việc", "type": "open_url", "url": "https://example.com" },
    { "label": "Mic Discord", "type": "hotkey", "keys": "Ctrl+Shift+M" },
    { "label": "Khóa PC", "action": "lock_pc" }
  ]
}
```

| Loại | Tùy chọn |
| --- | --- |
| `open_app` | Dùng `path` tới file `.exe` hoặc tên `.exe` có trong PATH hay đã được Windows đăng ký. Có thể thêm `"args": ["D:/Projects/My Project"]` để mở sẵn một file hoặc truyền đối số cho ứng dụng. |
| `open_folder` | Dùng `path` tới thư mục. |
| `open_rdp` | Dùng `path` tới file kết nối `.rdp` đã lưu. |
| `open_url` | Dùng `url` bắt đầu bằng `http://` hoặc `https://`. |
| `hotkey` | Dùng `keys`, ví dụ `F5`, `Ctrl+Shift+M` hoặc `Win+D`. Phím thường được gửi tới cửa sổ hiện hành trên PC. |

Đường dẫn tương đối tính từ thư mục Touch Macro Pad. Nút dùng `lock_pc` cần giữ 0,7 giây. Bạn có thể dùng `"buttons": []` để bắt đầu với bảng trống. Cấu hình cũ dùng `buttons` dạng đối tượng và `extraButtons` vẫn đọc được.

## Đánh thức PC từ Sleep

Lối tắt **Mở máy** chạy trên Android và gửi gói Wake-on-LAN qua Wi-Fi ngay cả khi trang điều khiển trên PC đang mất kết nối. Adapter Wi-Fi và driver Windows cần nhận được gói đánh thức trong trạng thái Sleep. [Tùy chọn đánh thức của Windows](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options)

1. Trên PC, nhấp phải **Setup Wake from Sleep.bat** rồi chọn **Run as administrator**. File chuẩn bị lối tắt trong `android/generated/` cho kết nối **Wi-Fi 4** và cấp quyền đánh thức cho adapter TP-Link. Chỉ thử Sleep sau khi cửa sổ báo Windows đã cấp quyền.
2. Chép `android/generated/Mo-may-Touch-Macro-Pad.mjs` vào thư mục **Download** trên Android. Cài [Termux](https://github.com/termux/termux-app#installation) và [Termux:Widget](https://github.com/termux/termux-widget#installation) từ cùng một nguồn. Trong Termux, chạy các lệnh sau và cho phép truy cập thư mục Download khi Android hỏi.

   ```sh
   pkg install nodejs
   termux-setup-storage
   mkdir -p ~/.shortcuts
   cp ~/storage/downloads/Mo-may-Touch-Macro-Pad.mjs ~/.shortcuts/
   chmod +x ~/.shortcuts/Mo-may-Touch-Macro-Pad.mjs
   ```

3. Thêm widget **Termux:Widget** vào màn hình chính. Để PC ở chế độ **Sleep**, giữ điện thoại cùng Wi-Fi, rồi bấm **Mo-may-Touch-Macro-Pad**. Sau khi PC thức, mở lại bảng điều khiển đã ghép nối.
4. Nếu PC vẫn ngủ, dùng nút nguồn hoặc bàn phím để đánh thức và kiểm tra `powercfg /lastwake`. Dòng **Đã gửi lệnh** xác nhận Android đã gửi gói, cần nhìn PC để biết máy đã thức.

Lối tắt này dùng để đánh thức PC từ Sleep. Nếu PC đổi adapter hoặc đổi mạng, chạy lại file thiết lập và thay file trên Android.

## Cấu trúc dự án

| Vị trí | Nội dung |
| --- | --- |
| Thư mục chính | Hai file `.bat`, hướng dẫn, cấu hình thư mục dự án và lệnh khởi động cho Node.js. |
| `src/` | Máy chủ HTTP/WebSocket, mã QR và phần gọi lệnh Windows trong `src/windows/`. |
| `public/` | Giao diện bảng điều khiển trên điện thoại. |
| `android/` | Công cụ tạo lối tắt đánh thức. File dành riêng cho PC này nằm trong `android/generated/`. |

## Nếu gặp trục trặc

- **Android không mở được trang**. Trên PC, thử [http://127.0.0.1:8765](http://127.0.0.1:8765). Nếu trang mở trên PC, kiểm tra địa chỉ Wi-Fi đang dùng, quyền mạng riêng của Node.js trong Windows Firewall và tránh mạng khách có cô lập thiết bị.
- **Không thấy hoặc không quét được mã QR**. Chạy trong cửa sổ Windows Terminal hoặc PowerShell, hoặc mở địa chỉ ở dòng **Địa chỉ Android** trên điện thoại. Nếu địa chỉ PC đã đổi, khởi động lại máy chủ rồi quét mã mới.
- **Zed cài ở chỗ khác**. Đặt đường dẫn tới `Zed.exe` trước khi chạy.

  ```powershell
  $env:ZED_EXE = 'D:\Apps\Zed\Zed.exe'
  npm.cmd start
  ```

- **Cổng 8765 đã được dùng**. Đặt `$env:PORT = '8766'` trong PowerShell rồi chạy lại và mở địa chỉ mới trên Android.
- **Nút mic không ảnh hưởng ứng dụng đang gọi**. Kiểm tra ứng dụng đó đang dùng cùng thiết bị đầu vào mặc định trong Windows. Nút mic điều khiển thiết bị, còn nút mute bên trong ứng dụng có trạng thái riêng.
- **Cần hủy ghép nối mọi thiết bị**. Dừng máy chủ, xóa tệp `.pad-session` trong thư mục dự án rồi khởi động lại. Tệp này chứa khóa phiên, hãy giữ riêng trên PC.

Ứng dụng dùng HTTP và WebSocket trong mạng nội bộ. Hãy chạy trên mạng Wi-Fi tin cậy và giữ cổng trong mạng nội bộ.
