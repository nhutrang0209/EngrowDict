# Đăng EngrowDict lên Chrome Web Store

## 1. Đóng gói

```
python extension/pack.py
```

→ `extension/dist/engrowdict-extension-<version>.zip`. Mỗi lần đăng bản mới, tăng `version` trong `extension/manifest.json` trước (1.0.0 → 1.0.1).

## 2. Thử trên máy trước

1. Mở `chrome://extensions`, bật **Developer mode** (góc phải).
2. **Load unpacked**, chọn thư mục `extension/`.
3. Sau khi sửa code: bấm ↻ ở thẻ EngrowDict, rồi tải lại các trang đang mở.

## 3. Đăng

1. https://chrome.google.com/webstore/devconsole → **New item**, rồi upload file zip.
2. Điền các tab theo những phần bên dưới. Ảnh chụp có sẵn trong `extension/store/` (1280×800).

### Store listing

**Tên:** EngrowDict – Tra từ & dịch Anh Việt  
**Category:** Education  
**Language:** Vietnamese

**Mô tả ngắn** (có sẵn trong manifest):
Bôi đen để tra từ: hiện IPA và nghĩa tiếng Việt từ sổ EngrowDict, chữ chưa có trong sổ thì dịch bằng Google Dịch.

**Mô tả chi tiết:**

```
Tra từ và dịch Anh ⇄ Việt ngay trên trang đang đọc.

• Bôi đen một từ, bấm nút E nhỏ hiện bên cạnh: hiện phiên âm IPA, loại từ và nghĩa tiếng Việt lấy từ sổ từ vựng EngrowDict (hơn 12.000 từ, cụm động từ và thành ngữ). Bấm 🔊 để nghe đọc.
• Chữ chưa có trong sổ, hoặc cả câu, cả đoạn: dịch bằng Google Dịch. Các từ trong đoạn đó có trong sổ thì được liệt kê kèm nghĩa ở bên dưới.
• Chữ tiếng Việt thì dịch sang tiếng Anh.
• Bấm vào biểu tượng trên thanh công cụ để gõ hoặc dán chữ cần dịch.
• Chuột phải → “Dịch … với EngrowDict”, hoặc phím tắt Alt+Shift+E.
• Chọn kiểu hiện: nút E để bấm dịch, dịch ngay khi bôi đen, hoặc tắt.

Không cần tài khoản, không quảng cáo, không lưu lịch sử. Sổ từ được tải về máy nên tra rất nhanh.
```

### Privacy practices

**Single purpose:**
Tra nghĩa và dịch chữ người dùng bôi đen giữa tiếng Anh và tiếng Việt.

**Permission justification:**

| Quyền | Lý do (dán vào ô tương ứng) |
|---|---|
| Host permission / content script trên mọi trang | To show a translate button next to text the user selects on any web page, and the translation card when it is pressed. Page content is not read or sent anywhere except the text the user asks to translate. |
| storage | Keeps a local copy of the word list for fast lookups, and the user's display setting. |
| contextMenus | Adds "Translate with EngrowDict" to the right-click menu for selected text. |
| activeTab, scripting | When the toolbar popup is opened, reads the current selection on the active tab so it can be translated in the popup. |
| translate.googleapis.com, api.mymemory.translated.net | Translation of text that is not in the word list. |
| nhutrang0209.github.io | Downloads the EngrowDict word list. |

**Remote code:** No, I am not using remote code.

**Data usage:** tick **Website content** (chữ người dùng chọn để dịch được gửi đi dịch). Tick cả ba ô cam kết ở dưới (not sold, not used for unrelated purposes, not for creditworthiness).

**Privacy policy URL:** https://nhutrang0209.github.io/EngrowDict/privacy.html

### Distribution

Public, tất cả các nước. Free.

## Ghi chú

- Extension chỉ hiện từ, IPA và nghĩa tiếng Việt. Không hiện định nghĩa tiếng Anh trong sổ, để tránh vấn đề bản quyền.
- Sổ được tải lại mỗi ngày từ `docs/data.json`, nên từ mới thêm vào sheet sẽ tự có trong extension sau khi sheet đồng bộ, không cần đăng lại bản mới.
- Google Dịch được gọi qua địa chỉ không chính thức (`translate_a/single`, cùng địa chỉ trang web đang dùng). Khi địa chỉ đó lỗi thì dùng MyMemory thay.
