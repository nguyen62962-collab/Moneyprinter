# Bản đồ dẫn đường cho Amazfit T-Rex 2 (Zepp OS)

Ứng dụng này dẫn đường từng ngã rẽ trên đồng hồ, theo tuyến đường bạn tạo trong Google Maps.
Bạn tạo tuyến trên điện thoại, sao chép link rồi dán vào ứng dụng Zepp. Đồng hồ sẽ hiện banner
rẽ màu xanh, bản đồ quay theo hướng đi, đường xanh dương và thời gian đến nơi.

![Xem trước](docs/preview.png)

*(Ảnh giả lập màn hình 454×454: dẫn đường · toàn tuyến · danh sách bước)*

## Tính năng
- Banner trên cùng: mũi tên rẽ, khoảng cách tới chỗ rẽ và câu chỉ dẫn tiếng Việt.
- Bản đồ quay theo hướng đi (theo hướng GPS khi di chuyển, theo la bàn khi đứng yên).
- Đường đã đi màu xám, đường sắp đi màu xanh dương, có ghim điểm đến màu đỏ.
- Các con đường xung quanh lấy từ OpenStreetMap, vẽ dạng vector.
- Phía dưới hiện thời gian còn lại, quãng đường còn lại và giờ đến dự kiến.
- Chạm vào bản đồ hoặc nút 🔍 để đổi mức thu phóng: 150 m, 300 m, 700 m, 1,5 km, toàn tuyến.
- Nút ☰ mở danh sách các bước tiếp theo. Nút ⟳ đồng bộ lại với điện thoại.
- Đồng hồ rung khi sắp tới chỗ rẽ, ví dụ ở 400 m và 60 m khi đi xe.
- Khi bạn đi lệch tuyến, ứng dụng tự tính lại đường (điện thoại cần đang kết nối).
- Tuyến đường được lưu trên đồng hồ. Sau khi đồng bộ, ứng dụng vẫn dẫn đường khi mất kết nối điện thoại vì GPS nằm trên đồng hồ.

## Những link được hỗ trợ
- Link chia sẻ `https://maps.app.goo.gl/...` (Chỉ đường → Chia sẻ → Sao chép đường liên kết)
- `https://www.google.com/maps/dir/...` kể cả khi điểm đi là "Vị trí của bạn" và có nhiều điểm dừng
- `https://www.google.com/maps/dir/?api=1&destination=...`
- Link địa điểm `.../maps/place/...`. Khi đó tuyến được tính từ vị trí đồng hồ tới địa điểm.
- Toạ độ: `21.0285,105.8542` hoặc nhiều điểm cách nhau bằng `;`

## Giới hạn
- **Không có ảnh bản đồ của Google.** Zepp OS 1.0 trên T-Rex 2 không hiển thị được ảnh bản đồ tải về.
  Điều khoản của Google cũng không cho lấy ảnh bản đồ như vậy. Vì thế nền bản đồ được vẽ lại bằng
  dữ liệu đường của OpenStreetMap, theo phong cách giống Google Maps ban đêm.
- **Không có API key:** ứng dụng lấy điểm đi, điểm dừng và điểm đến từ link, rồi tính lại tuyến bằng
  OpenStreetMap (OSRM). Tuyến này có thể hơi khác tuyến Google chọn.
- **Có Google Maps API key** (bật *Routes API* trong Google Cloud): ứng dụng dùng chính tuyến của Google,
  có chế độ xe máy (TWO_WHEELER) và tính theo tình trạng giao thông. Google có hạn mức miễn phí hằng tháng.
- Màn hình được giữ sáng khi đang dẫn đường, nên tốn pin hơn bình thường.
- Mã được viết theo tài liệu Zepp OS 1.0 và đã chạy thử trên màn hình giả lập. **Chưa chạy trên đồng hồ thật.**
  Nếu gặp lỗi, xem log bằng `zeus dev` hoặc gửi ảnh chụp màn hình.

## Cài lên đồng hồ

Cần: máy tính có Node.js 18 trở lên, điện thoại đã cài Zepp và kết nối với T-Rex 2.

1. **Cài Zeus CLI** (công cụ chính thức của Zepp):
   ```bash
   npm i -g @zeppos/zeus-cli
   ```
2. **Lấy mã nguồn:**
   ```bash
   git clone -b claude/pensive-volta-nmv60w https://github.com/nguyen62962-collab/Moneyprinter.git
   cd Moneyprinter/amazfit-gmaps-nav
   ```
3. **Đăng nhập Zepp:** tạo tài khoản nhà phát triển miễn phí tại https://console.zepp.com
   bằng chính tài khoản bạn dùng trong ứng dụng Zepp, rồi chạy:
   ```bash
   zeus login
   ```
4. **Bật chế độ nhà phát triển trong Zepp trên điện thoại:**
   Hồ sơ → Cài đặt → Giới thiệu → chạm vào logo Zepp khoảng 7 lần cho tới khi có thông báo.
5. **Tạo mã QR và cài:**
   ```bash
   zeus preview
   ```
   Chọn thiết bị `t-rex2`. Một mã QR sẽ hiện ra. Trên điện thoại vào **Hồ sơ → Chế độ nhà phát triển → Quét**
   và quét mã đó. Ứng dụng "Bản đồ" sẽ được cài lên đồng hồ.

   Nếu Zeus báo lỗi `appId`, tạo một Mini Program trên console.zepp.com rồi chép `appId` của nó vào `app.json`.

## Cách dùng
1. Trong Google Maps: chọn điểm đến → **Chỉ đường** → chọn phương tiện → **Chia sẻ** → **Sao chép đường liên kết**.
2. Mở Zepp → Hồ sơ → Amazfit T-Rex 2 → **Ứng dụng** → **Bản đồ** → **Cài đặt** và dán link vào ô.
   Mục "Trạng thái" sẽ hiện ví dụ `✓ 3,4 km · 12 phút → Lăng Bác`.
3. Mở ứng dụng **Bản đồ** trên đồng hồ. Chờ có GPS (ra ngoài trời), tuyến sẽ tự được tải xuống.
4. Khi muốn đổi tuyến, dán link mới. Nếu ứng dụng đang mở trên đồng hồ, tuyến sẽ tự cập nhật.
   Nếu không, mở lại ứng dụng hoặc bấm ⟳.

Hãy để ứng dụng Zepp chạy nền trên điện thoại để tính lại tuyến khi đi lệch đường.

## Cấu trúc mã
| Thư mục | Chạy ở đâu | Việc |
|---|---|---|
| `page/index.js` | Đồng hồ | Màn hình dẫn đường, GPS, la bàn, rung, vẽ bản đồ |
| `app-side/index.js` | Điện thoại (trong Zepp) | Mở link, tìm địa điểm, gọi Google Routes hoặc OSRM, tải đường từ Overpass |
| `setting/index.js` | Điện thoại (trang cài đặt) | Ô dán link, phương tiện, API key, trạng thái |
| `lib/gmaps.js` | Chung | Phân tích các loại link Google Maps |
| `lib/route.js` | Điện thoại | Chuyển kết quả tính tuyến thành dữ liệu gọn và tạo chỉ dẫn tiếng Việt |
| `lib/nav.js`, `lib/view.js` | Đồng hồ | Vị trí trên tuyến, bước tiếp theo, chiếu toạ độ lên màn hình |
| `shared/` | Chung | Thư viện nhắn tin Bluetooth trong template chính thức Zepp OS 1.0 |

Chạy test: `npm test`. Vẽ lại icon: `npm run icons` (cần Python và Pillow).

Dịch vụ bên ngoài mà điện thoại gọi: `router.project-osrm.org` và `routing.openstreetmap.de` để tính tuyến,
`nominatim.openstreetmap.org` để tìm địa điểm theo tên, `overpass-api.de` để lấy đường xung quanh,
và `routes.googleapis.com` nếu bạn nhập API key.
