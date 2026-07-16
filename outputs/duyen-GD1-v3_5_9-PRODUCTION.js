// ═══════════════════════════════════════════════════════════════════
// DUYÊN ECOSYSTEM — Google Apps Script v8 (Unified v3.5.9 + v3.5.3 baseline + Duyen Box Gemini diagnostics hotfix)
// ═══════════════════════════════════════════════════════════════════
//
// KIẾN TRÚC: 1 Script xử lý toàn bộ data flow
//   noiduyen.vn (POST) ──→ doPost() ──→ KhachHang_data / DoiTac_data
//   Duyên App  (POST JSON) → doPost() → xác thực PIN + session + đồng bộ Sheet
//   Telegram Bot (POST) ─→ doPost() ──→ cập nhật trạng thái
//
// 3 BẢNG:
//   KhachHang_data  — Thông tin khách hàng + trạng thái nối duyên
//   DoiTac_data     — Đối tác kinh doanh (Duyên Card)
//   Transaction_log — Lịch sử coin (earn/spend)
//
// MATCH_STATUS (cột trong sheet):
//   1 = Đã đăng ký (có gói, chưa tìm)
//   2 = Đang tìm kiếm (hệ thống đang lọc ứng viên)
//   3 = Tìm thấy match (đã ghép đôi, chờ xác nhận)
//   4 = Đã chốt lịch hẹn
//
// COIN MAPPING (khi mua gói từ noiduyen.vn):
//   Khám Phá (190K)   → +20 coin
//   Combo (490K)       → +50 coin
//   Premium (1.990K)   → +250 coin
//
// DEPLOY: Extensions > Apps Script > Deploy as Web App
//   Execute as: Me | Access: Anyone
// ═══════════════════════════════════════════════════════════════════


// ══════════════════════════════════════════════════════
// HEADERS & SHEET SETUP
// ══════════════════════════════════════════════════════

var KHACHHANG_HEADERS = [
  // --- Thông tin cá nhân (từ form noiduyen.vn + Duyên App) ---
  "phone",            // A - SĐT (key chính, chuẩn hóa)
  "name",             // B
  "gender",           // C
  "dob",              // D - Ngày sinh (YYYY-MM-DD)
  "birthTime",        // E - Giờ sinh (ty, suu, dan...)
  "email",            // F
  "city",             // G
  "district",         // H
  "ward",             // I
  "street",           // J
  "note",             // K - Ghi chú / mong muốn / khu vực hẹn
  // --- Tử Vi (tính từ noiduyen.vn analyzeTuVi) ---
  "canChi",           // L
  "menh",             // M
  "cungHoangDao",     // N
  "lifePathNumber",   // O
  "numType",          // P - Kiểu người (Số chủ đạo)
  "hopMenh",          // Q
  "numMatch",         // R - Tuổi hợp (Tam Hợp / Lục Hợp)
  "duyenScore",       // S
  "tuViSummary",      // T
  // --- Trạng thái dịch vụ ---
  "source",           // U - Nguồn (do-duyen-form, register-form, app, bot)
  "package",          // V - Gói đăng ký (Khám Phá, Combo, Premium)
  "status",           // W - Trạng thái thanh toán (Mới, Chờ TT, Đã TT)
  "coins",            // X - Số dư Duyên Coin
  "match_status",     // Y - 0/1/2/3/4/5 (Hành trình Nối Duyên: 0=chưa ĐK, 1=chờ TT, 2=đã TT, 3=sàng lọc, 4=match, 5=hẹn)
  // --- Ghép đôi ---
  "matchedWith",      // Z  - Tên người đã ghép
  "matchPhone",       // AA - SĐT người đã ghép
  "matchScore",       // AB - Điểm hợp duyên cặp đôi
  // --- Duyên App fields ---
  "type",             // AC - customer / partner
  "referralCode",     // AD
  "referredBy",       // Mã người giới thiệu đã nhập khi đăng ký
  "isPaidND",         // AE - true/false (đã mua gói Nối Duyên)
  "shopName",         // Tên shop khi khách hàng nâng cấp thành đối tác
  "shopCategory",
  "shopDesc",
  "pinSalt",          // Muối ngẫu nhiên — không lưu PIN thô
  "pinHash",          // SHA-256(phone + PIN + salt + secret)
  "pinUpdatedAt",
  // --- Lịch sử giao dịch ---
  "coinHist",         // AF - Link xem lịch sử Coin (từ Transaction_log)
  "orders",           // AG - Link xem danh sách đơn hàng (từ Orders_log)
  // --- Metadata ---
  "registeredAt",     // AH
  "updatedAt",        // AI
  "adminNote"         // AJ - Ghi chú admin / bot marker
];

var DOITAC_HEADERS = [
  "phone",            // SĐT đối tác
  "name",             // Tên cửa hàng / đối tác
  "ownerName",        // Tên người đại diện
  "gender", "dob", "birthTime", "email", "note",
  "shopType",         // Loại (service/product)
  "shopCategory",     // Danh mục
  "shopDesc",         // Mô tả
  "shopDiscount",     // % giảm giá cho Duyên Card
  "city", "district", "ward", "street",
  "shopHours",        // Giờ mở cửa
  "bookingMethod",    // Phương thức đặt
  "slotsPerDay",      // Số slot/ngày
  "deliveryMethod",   // Giao hàng
  "returnPolicy",     // Chính sách đổi trả
  "status",           // Chờ duyệt / Active
  "coins",            // Số dư Duyên Coin
  "referralCode",
  "pinSalt",
  "pinHash",
  "pinUpdatedAt",
  "registeredAt",
  "updatedAt"
];

var TRANSACTION_HEADERS = [
  "timestamp",
  "phone",            // SĐT user
  "type",             // earn / spend
  "amount",           // +20, -50, etc.
  "balanceAfter",     // Số dư sau giao dịch
  "note",             // Mô tả giao dịch
  "source"            // app / bot / system
];

var TOPUP_HEADERS = [
  "requestId", "phone", "coins", "bonus", "price", "label",
  "status", "createdAt", "approvedAt", "approvedBy", "note"
];

var NOTIFICATION_HEADERS = [
  "id", "phone", "title", "message", "type", "createdAt", "read"
];

var DAILY_BOX_HEADERS = [
  "id", "phone", "dateKey", "openIndex", "isFree", "coinCost",
  "balanceBefore", "balanceAfter", "dailyType", "title", "content",
  "suggestion", "source", "createdAt"
];

var PRODUCT_HEADERS = [
  "id", "shopPhone", "shopName", "shopCat", "name", "price", "qty",
  "cat", "desc", "images", "colors", "sizes", "variants", "status",
  "rating", "ratingCount", "sold", "createdAt", "updatedAt"
];

var PARTNER_ORDER_HEADERS = [
  "id", "sourceOrderId", "buyerPhone", "buyerName", "buyerShipPhone",
  "buyerAddr", "buyerCity", "buyerDistrict", "buyerWard", "shopPhone",
  "shopName", "items", "total", "status", "ship", "note",
  "createdAt", "updatedAt", "deliveredAt", "coinRewardedAt",
  "boxType", "boxMood", "shopCoin", "shopVnd", "payoutStatus", "payoutNote", "aiMessage"
];

// Lấy hoặc tạo sheet với headers
function getOrCreateSheet(sheetName, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  } else {
    // Tự bổ sung cột còn thiếu khi nâng phiên bản, không ghi đè dữ liệu cũ.
    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var currentHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var missing = [];
    for (var i = 0; i < headers.length; i++) {
      if (currentHeaders.indexOf(headers[i]) === -1) missing.push(headers[i]);
    }
    if (missing.length) {
      sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
      sheet.getRange(1, lastCol + 1, 1, missing.length).setFontWeight("bold");
    }
  }
  return sheet;
}

function getKhachHangSheet() { return getOrCreateSheet("KhachHang_data", KHACHHANG_HEADERS); }
function getDoiTacSheet()    { return getOrCreateSheet("DoiTac_data", DOITAC_HEADERS); }
function getTxSheet()        { return getOrCreateSheet("Transaction_log", TRANSACTION_HEADERS); }
function getTopupSheet()     { return getOrCreateSheet("TopupRequest_log", TOPUP_HEADERS); }
function getNotificationSheet() { return getOrCreateSheet("Notification_log", NOTIFICATION_HEADERS); }
function getDailyBoxSheet() { return getOrCreateSheet("DailyBox_log", DAILY_BOX_HEADERS); }
function getProductSheet()   { return getOrCreateSheet("DoiTac_Products", PRODUCT_HEADERS); }
function getPartnerOrderSheet() { return getOrCreateSheet("DoiTac_Orders", PARTNER_ORDER_HEADERS); }

function appendObjectRow(sheet, values) {
  var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
  var row = [];
  for (var i = 0; i < headers.length; i++) {
    var value = values[headers[i]];
    if (value && typeof value === "object") value = JSON.stringify(value);
    row.push(value === undefined || value === null ? "" : value);
  }
  sheet.appendRow(row);
  return sheet.getLastRow();
}

function rowToObject(headers, row) {
  var out = {};
  for (var i = 0; i < headers.length; i++) {
    if (!headers[i]) continue;
    out[headers[i]] = row[i] === undefined ? "" : row[i];
  }
  return out;
}

function saveTopupRequestRecord(phone, coins, bonus, price, label, note) {
  phone = normPhone(phone);
  coins = Number(coins) || 0;
  bonus = Number(bonus) || 0;
  price = Number(price) || 0;
  if (!phone || coins <= 0) return { status: "error", message: "Gói nạp không hợp lệ" };
  var requestId = "TR" + Date.now() + Math.floor(Math.random() * 1000);
  appendObjectRow(getTopupSheet(), {
    requestId: requestId,
    phone: phone,
    coins: coins,
    bonus: bonus,
    price: price,
    label: label || "",
    status: "Chờ duyệt",
    createdAt: now(),
    approvedAt: "",
    approvedBy: "",
    note: note || ""
  });
  SpreadsheetApp.flush();
  return { status: "ok", requestId: requestId };
}

// Chạy 1 lần để tạo tất cả sheets
function setupAllSheets() {
  getKhachHangSheet();
  getDoiTacSheet();
  getTxSheet();
  getTopupSheet();
  getNotificationSheet();
  getDailyBoxSheet();
  getProductSheet();
  getPartnerOrderSheet();
  getOrdersSheet();
  setupConfig();
  Logger.log("✅ Đã đồng bộ toàn bộ sheet Duyên v3.5.9");
}

// Chạy hàm này đúng 1 lần sau khi dán code production vào Apps Script.
// Hàm không xóa dữ liệu cũ; chỉ tạo sheet/cột còn thiếu và sinh khóa băm PIN.
function setupProduction() {
  setupAllSheets();
  setupOrdersSheet();
  securitySecret();
  var result = checkProductionReadiness();
  Logger.log(JSON.stringify(result));
  return result;
}

// Kiểm tra nhanh cấu hình production mà không trả ra bất kỳ khóa bí mật nào.
function checkProductionReadiness() {
  var props = PropertiesService.getScriptProperties();
  var checks = {
    securitySecret: !!props.getProperty("DUYEN_SECURITY_SECRET"),
    adminApiKey: !!props.getProperty("ADMIN_API_KEY"),
    formApiKey: !!props.getProperty("FORM_API_KEY"),
    sheets: {},
    appVersion: ""
  };
  var definitions = [
    ["KhachHang_data", KHACHHANG_HEADERS],
    ["DoiTac_data", DOITAC_HEADERS],
    ["Transaction_log", TRANSACTION_HEADERS],
    ["TopupRequest_log", TOPUP_HEADERS],
    ["Notification_log", NOTIFICATION_HEADERS],
    ["DailyBox_log", DAILY_BOX_HEADERS],
    ["DoiTac_Products", PRODUCT_HEADERS],
    ["DoiTac_Orders", PARTNER_ORDER_HEADERS],
    ["Orders_log", ORDERS_HEADERS]
  ];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var missing = [];
  for (var i = 0; i < definitions.length; i++) {
    var name = definitions[i][0];
    var required = definitions[i][1];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      checks.sheets[name] = { exists: false, missingHeaders: required.slice() };
      missing.push(name);
      continue;
    }
    var headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
    var missingHeaders = [];
    for (var j = 0; j < required.length; j++) {
      if (headers.indexOf(required[j]) === -1) missingHeaders.push(required[j]);
    }
    checks.sheets[name] = { exists: true, missingHeaders: missingHeaders };
    if (missingHeaders.length) missing.push(name + ": " + missingHeaders.join(", "));
  }
  var configResult = getAppConfig();
  checks.appVersion = configResult && configResult.config ? String(configResult.config.appVersion || "") : "";
  checks.webAppUrl = "";
  try { checks.webAppUrl = ScriptApp.getService().getUrl() || ""; } catch (err) {}
  checks.strictSecurity = isStrictSecurityMode();
  var coreReady = checks.securitySecret && !missing.length && checks.appVersion === "3.5.9";
  return {
    status: coreReady ? "ok" : "error",
    message: coreReady ? "Backend PIN đã sẵn sàng đồng bộ" : "Backend chưa sẵn sàng",
    checks: checks,
    missing: missing,
    warnings: [
      checks.adminApiKey ? "" : "Thiếu ADMIN_API_KEY (cần cho bot/admin)",
      checks.formApiKey ? "" : "Thiếu FORM_API_KEY (cần cho form ngoài)",
      checks.webAppUrl ? "" : "Chưa có URL Web App; hãy Deploy hoặc Manage deployments"
      , checks.strictSecurity ? "" : "Đang ở chế độ tương thích: form/bot/app cũ vẫn được phép hoạt động"
    ].filter(function (x) { return !!x; })
  };
}

// Debug: Kiểm tra tất cả sheets
function debugSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  Logger.log("📋 Tổng số sheets: " + sheets.length);
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    var rows = sheets[i].getLastRow();
    Logger.log((i + 1) + ". " + name + " — " + rows + " rows");
  }
}

// Test: Ghi 1 dòng test vào Transaction_log
function testLogTransaction() {
  Logger.log("🧪 Testing logTransaction...");
  logTransaction("0912345678", "earn", 100, 100, "Test transaction", "test");
  Logger.log("✅ Ghi test transaction xong — kiểm tra Transaction_log sheet");
}

// Test toàn bộ: Tạo user mới → kiểm tra 3 sheets
function testFullFlow() {
  Logger.log("🚀 ===== TEST FULL FLOW =====");

  var testUser = {
    phone: "0987654321",
    name: "Test User Full",
    gender: "Male",
    dob: "2000-01-01",
    email: "test@example.com",
    package: "Khám Phá",
    source: "test",
    status: "Mới",
    type: "customer"
  };

  Logger.log("📝 Tạo user mới: " + JSON.stringify(testUser));
  var result = upsertUser(testUser);
  Logger.log("✅ Result: " + JSON.stringify(result));

  Logger.log("\n📊 Kiểm tra sheets sau khi tạo user:");
  debugSheets();
}


// ══════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ══════════════════════════════════════════════════════

function normPhone(p) {
  var s = String(p || "").trim();
  s = s.replace(/['\s\-\.]/g, "");
  s = s.replace(/^\+84/, "0").replace(/^84(?=\d{9})/, "0");
  s = s.replace(/\D/g, "");
  if (!s) return "";
  if (s.length === 9 && s.charAt(0) !== "0") s = "0" + s;
  if (s.length > 11) s = s.slice(-10); // Nếu quá dài (có mã quốc gia), lấy 10 số cuối
  return s;
}

function now() { return new Date().toISOString(); }

function isNoiDuyenAdminConfirmed(user) {
  user = user || {};
  var ms = Number(user.match_status) || 0;
  var status = String(user.status || "").toLowerCase();
  return ms >= 2 || status.indexOf("admin") >= 0 || status === "đã thanh toán" || status === "da thanh toan";
}


// ══════════════════════════════════════════════════════
// APP AUTH — PIN 6 số băm phía server + phiên đăng nhập
// ══════════════════════════════════════════════════════

var DUYEN_SESSION_TTL_MS  = 7 * 24 * 60 * 60 * 1000;
var DUYEN_PIN_MAX_ATTEMPTS = 5;
var DUYEN_PIN_LOCK_SECONDS = 15 * 60;
var DUYEN_PIN_NEW_RE = /^\d{6}$/;
var DUYEN_PIN_LOGIN_RE = /^(\d{4}|\d{6})$/; // Cho phép PIN 4 số cũ đăng nhập để không khóa tài khoản legacy

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function securitySecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("DUYEN_SECURITY_SECRET");
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty("DUYEN_SECURITY_SECRET", secret);
  }
  return secret;
}

// Mặc định false để giữ nguyên mọi luồng form/bot/app cũ của hệ thống hiện tại.
// Chỉ đặt DUYEN_STRICT_SECURITY=true sau khi các nguồn cũ đã gửi API key/session đầy đủ.
function isStrictSecurityMode() {
  return String(PropertiesService.getScriptProperties().getProperty("DUYEN_STRICT_SECURITY") || "").toLowerCase() === "true";
}

function sha256Hex(value) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value));
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    var n = bytes[i];
    if (n < 0) n += 256;
    out += ("0" + n.toString(16)).slice(-2);
  }
  return out;
}

function pinHash(phone, pin, salt) {
  return sha256Hex(normPhone(phone) + ":" + String(pin) + ":" + String(salt) + ":" + securitySecret());
}

function safeEqual(a, b) {
  a = String(a || "");
  b = String(b || "");
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function createAppSession(phone, extra) {
  var token = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  var key = "DUYEN_SESSION_" + sha256Hex(token);
  var session = { phone: normPhone(phone), purpose: "user", expiresAt: Date.now() + DUYEN_SESSION_TTL_MS };
  extra = extra || {};
  for (var k in extra) session[k] = extra[k];
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(session));
  return token;
}

function getAppSession(token) {
  if (!token) return null;
  var props = PropertiesService.getScriptProperties();
  var key = "DUYEN_SESSION_" + sha256Hex(token);
  var raw = props.getProperty(key);
  if (!raw) return null;
  try {
    var session = JSON.parse(raw);
    if (Date.now() > Number(session.expiresAt || 0)) {
      props.deleteProperty(key);
      return null;
    }
    return session;
  } catch (err) {
    props.deleteProperty(key);
    return null;
  }
}

function validateAppSession(token, phone) {
  var session = getAppSession(token);
  return !!session && normPhone(session.phone) === normPhone(phone);
}

function promoteRegistrationSession(token) {
  var session = getAppSession(token);
  if (!session) return false;
  session.purpose = "user";
  delete session.pendingPinHash;
  delete session.pendingPinSalt;
  session.expiresAt = Date.now() + DUYEN_SESSION_TTL_MS;
  PropertiesService.getScriptProperties().setProperty("DUYEN_SESSION_" + sha256Hex(token), JSON.stringify(session));
  return true;
}

function userHasPin(user) {
  return !!(user && String(user.pinHash || "") && String(user.pinSalt || ""));
}

function publicAppUser(user) {
  var publicUser = {};
  user = user || {};
  for (var key in user) {
    if (key !== "pinHash" && key !== "pinSalt") publicUser[key] = user[key];
  }
  return publicUser;
}

function hasColumnValidation(sheet, col, targetRow) {
  try {
    var rowsToCheck = [];
    if (targetRow && Number(targetRow) > 1) rowsToCheck.push(Number(targetRow));
    rowsToCheck.push(2);
    for (var i = 0; i < rowsToCheck.length; i++) {
      if (sheet.getRange(rowsToCheck[i], col).getDataValidation()) return true;
    }
    return false;
  } catch (err) {
    return false;
  }
}

function ensureWritableHeaderColumn(sheet, headerName, targetRow) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  for (var i = headers.length - 1; i >= 0; i--) {
    if (String(headers[i] || "") === headerName && !hasColumnValidation(sheet, i + 1, targetRow)) return i + 1;
  }
  sheet.getRange(1, lastCol + 1).setValue(headerName).setFontWeight("bold");
  return lastCol + 1;
}

function setExistingUserPinFields(phone, salt, hashValue) {
  var found = findUserByPhone(phone);
  if (!found) return { status: "error", message: "Không tìm thấy user" };
  var sheet = found.sheet === "doitac" ? getDoiTacSheet() : getKhachHangSheet();
  var saltCol = ensureWritableHeaderColumn(sheet, "pinSalt", found.row);
  var hashCol = ensureWritableHeaderColumn(sheet, "pinHash", found.row);
  var updatedCol = ensureWritableHeaderColumn(sheet, "pinUpdatedAt", found.row);
  sheet.getRange(found.row, saltCol).setValue(salt);
  sheet.getRange(found.row, hashCol).setValue(hashValue);
  sheet.getRange(found.row, updatedCol).setValue(now());
  SpreadsheetApp.flush();
  return { status: "ok", message: "Cập nhật PIN OK" };
}

function beginPinRegistration(phone, pin) {
  phone = normPhone(phone);
  var existingPinText = String(pin || "");
  if (/^0\d{9}$/.test(phone) && DUYEN_PIN_NEW_RE.test(existingPinText)) {
    var existing = findUserByPhone(phone);
    if (existing && !userHasPin(existing.user)) {
      var existingSalt = Utilities.getUuid().replace(/-/g, "");
      var pinResult = setExistingUserPinFields(phone, existingSalt, pinHash(phone, existingPinText, existingSalt));
      if (!pinResult || pinResult.status !== "ok") {
        return pinResult || { status: "error", code: "pin_update_failed", message: "Khong the tao mat khau cho tai khoan cu" };
      }
      var loginToken = createAppSession(phone);
      var updatedExisting = findUserByPhone(phone);
      return {
        status: "ok",
        code: "legacy_pin_created",
        message: "Da tao mat khau cho tai khoan cu",
        sessionToken: loginToken,
        user: publicAppUser(updatedExisting ? updatedExisting.user : existing.user),
        existingAccount: true
      };
    }
  }
  if (!/^0\d{9}$/.test(phone)) return { status: "error", code: "invalid_phone", message: "SĐT không hợp lệ" };
  if (!DUYEN_PIN_NEW_RE.test(String(pin || ""))) return { status: "error", code: "invalid_pin", message: "Mật khẩu phải gồm đúng 6 số" };
  if (findUserByPhone(phone)) return { status: "error", code: "account_exists", message: "SĐT đã có tài khoản. Vui lòng đăng nhập." };
  var salt = Utilities.getUuid().replace(/-/g, "");
  var token = createAppSession(phone, {
    purpose: "registration",
    pendingPinSalt: salt,
    pendingPinHash: pinHash(phone, pin, salt),
    expiresAt: Date.now() + 30 * 60 * 1000
  });
  return { status: "ok", sessionToken: token };
}

function loginWithPin(phone, pin) {
  phone = normPhone(phone);
  if (!/^0\d{9}$/.test(phone) || !DUYEN_PIN_LOGIN_RE.test(String(pin || ""))) {
    return { status: "error", code: "invalid_credentials", message: "SĐT hoặc mật khẩu không hợp lệ" };
  }

  var found = findUserByPhone(phone);
  if (!found) return { status: "error", code: "not_found", message: "SĐT chưa có tài khoản" };
  if (!userHasPin(found.user)) {
    return { status: "error", code: "pin_not_set", message: "Tài khoản cũ chưa có mật khẩu 6 số. Vui lòng bấm Tạo tài khoản mới để tạo mật khẩu." };
  }

  var cache = CacheService.getScriptCache();
  var failKey = "pin_fail:" + phone;
  var failures = Number(cache.get(failKey)) || 0;
  if (failures >= DUYEN_PIN_MAX_ATTEMPTS) {
    return { status: "error", code: "pin_locked", message: "Tài khoản tạm khóa 15 phút vì nhập sai quá nhiều lần" };
  }

  var candidate = pinHash(phone, pin, found.user.pinSalt);
  if (!safeEqual(candidate, found.user.pinHash)) {
    failures += 1;
    cache.put(failKey, String(failures), DUYEN_PIN_LOCK_SECONDS);
    var remaining = Math.max(0, DUYEN_PIN_MAX_ATTEMPTS - failures);
    return { status: "error", code: failures >= DUYEN_PIN_MAX_ATTEMPTS ? "pin_locked" : "invalid_pin", message: failures >= DUYEN_PIN_MAX_ATTEMPTS ? "Tài khoản tạm khóa 15 phút" : "Mật khẩu không đúng. Còn " + remaining + " lần thử." };
  }

  cache.remove(failKey);
  var token = createAppSession(phone);
  var publicUser = {};
  for (var key in found.user) {
    if (key !== "pinHash" && key !== "pinSalt") publicUser[key] = found.user[key];
  }
  return { status: "ok", sessionToken: token, user: publicUser };
}

function adminSetUserPin(phone, pin) {
  phone = normPhone(phone);
  if (!DUYEN_PIN_NEW_RE.test(String(pin || ""))) throw new Error("PIN phải gồm đúng 6 số");
  if (!findUserByPhone(phone)) throw new Error("Không tìm thấy tài khoản " + phone);
  var salt = Utilities.getUuid().replace(/-/g, "");
  var result = setExistingUserPinFields(phone, salt, pinHash(phone, pin, salt));
  Logger.log("Đã đặt PIN mới cho " + phone);
  return result;
}

function revokeAppSession(token) {
  if (!token) return;
  PropertiesService.getScriptProperties().deleteProperty("DUYEN_SESSION_" + sha256Hex(token));
}

function appAuthError() {
  return { status: "error", code: "unauthorized", message: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn" };
}

// Tạo formula hyperlink đến Transaction_log
function makeCoinHistLink() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var txSheet = ss.getSheetByName("Transaction_log");
  if (!txSheet) return "Xem lịch sử";
  var gid = txSheet.getSheetId();
  return 'Xem lịch sử'; // Content; formula sẽ được set riêng
}

// Tạo formula hyperlink đến Orders_log
function makeOrdersLink() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ordersSheet = ss.getSheetByName("Orders_log");
  if (!ordersSheet) return "Xem đơn hàng";
  var gid = ordersSheet.getSheetId();
  return 'Xem đơn hàng'; // Content; formula sẽ được set riêng
}

// Map gói → số coin bonus
function packageToCoins(pkg) {
  var s = String(pkg || "").toLowerCase();
  if (s.indexOf("premium") !== -1 || s.indexOf("vip") !== -1 || s.indexOf("1990") !== -1 || s.indexOf("1.990") !== -1) return 250;
  if (s.indexOf("combo") !== -1 || s.indexOf("490") !== -1) return 50;
  if (s.indexOf("khám phá") !== -1 || s.indexOf("kham pha") !== -1 || s.indexOf("190") !== -1) return 20;
  return 0;
}

// Chuẩn hóa tên gói
function normalizePackage(pkg) {
  var s = String(pkg || "").toLowerCase();
  if (s.indexOf("premium") !== -1 || s.indexOf("vip") !== -1 || s.indexOf("1990") !== -1) return "Nối Duyên Premium";
  if (s.indexOf("combo") !== -1 || s.indexOf("490") !== -1) return "Nối Duyên Combo";
  if (s.indexOf("khám phá") !== -1 || s.indexOf("kham pha") !== -1 || s.indexOf("190") !== -1) return "Khám Phá";
  if (s.indexOf("đo duyên") !== -1 || s.indexOf("miễn phí") !== -1 || s.indexOf("free") !== -1) return "Đo Duyên Miễn Phí";
  return String(pkg || "").trim();
}


// ══════════════════════════════════════════════════════
// FIND / UPSERT USER (KhachHang_data)
// ══════════════════════════════════════════════════════

function findPartnerByPhone(phone) {
  var phoneNorm = normPhone(phone);
  var sheet = getDoiTacSheet();
  var data = sheet.getDataRange().getValues();
  var headers = data[0] || [];
  var phoneIdx = headers.indexOf("phone");
  if (phoneIdx < 0) return null;
  for (var i = data.length - 1; i >= 1; i--) {
    if (normPhone(String(data[i][phoneIdx])) !== phoneNorm) continue;
    var user = rowToObject(headers, data[i]);
    var storedShopName = String(user.name || user.shopName || "");
    user.phone = phoneNorm;
    user.type = "partner";
    user.shopName = storedShopName;
    user.name = user.ownerName || storedShopName;
    user.shopCategory = user.shopCategory || user.shopType || "";
    user.shopDesc = user.shopDesc || "";
    user.coins = Number(user.coins) || 0;
    user.match_status = Number(user.match_status) || 0;
    user.isPaidND = false;
    return { row: i + 1, sheet: "doitac", user: user };
  }
  return null;
}

function findUserByPhone(phone) {
  var phoneNorm = normPhone(phone);
  Logger.log("🔍 findUserByPhone: " + phoneNorm);
  if (phoneNorm.length < 8) return null;

  // ── Tìm trong KhachHang_data ──────────────────────────────────
  var khSheet  = getKhachHangSheet();
  var khData   = khSheet.getDataRange().getValues();
  var khHeaders = khData[0];
  var khPhoneIdx = khHeaders.indexOf("phone");
  for (var i = khData.length - 1; i >= 1; i--) {
    if (normPhone(String(khData[i][khPhoneIdx])) !== phoneNorm) continue;
    var user = {};
    for (var j = 0; j < khHeaders.length; j++) {
      if (khHeaders[j] && khData[i][j] !== "" && khData[i][j] !== undefined)
        user[khHeaders[j]] = khData[i][j];
    }
    user.phone        = phoneNorm;
    user.type         = user.type || "customer";
    user.coins        = Number(user.coins)        || 0;
    user.match_status = Number(user.match_status) || 0;
    user.duyenScore   = Number(user.duyenScore)   || 0;
    user.lifePathNumber = Number(user.lifePathNumber) || 0;
    user.isPaidND     = String(user.isPaidND) === "true" || !!user.package;
    if (user.type === "partner") {
      var partnerProfile = findPartnerByPhone(phoneNorm);
      if (partnerProfile) {
        var businessFields = { shopName: true, shopType: true, shopCategory: true, shopDesc: true, shopDiscount: true, shopHours: true, bookingMethod: true, slotsPerDay: true, deliveryMethod: true, returnPolicy: true };
        for (var partnerKey in partnerProfile.user) {
          if (businessFields[partnerKey] || user[partnerKey] === undefined || user[partnerKey] === "") {
            user[partnerKey] = partnerProfile.user[partnerKey];
          }
        }
        user.name = user.ownerName || user.name;
        user.phone = phoneNorm;
        user.type = "partner";
      }
    }
    Logger.log("✅ Found in KhachHang_data row " + (i+1) + " type=" + user.type);
    return { row: i + 1, sheet: "khachhang", user: user };
  }

  // ── Tìm trong DoiTac_data ─────────────────────────────────────
  var directPartner = findPartnerByPhone(phoneNorm);
  if (directPartner) return directPartner;

  Logger.log("❌ Không tìm thấy: " + phoneNorm);
  return null;
}

// Upsert: tìm theo SĐT → cập nhật nếu có, tạo mới nếu chưa
function upsertUser(userData) {
  var sheet = getKhachHangSheet();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn() || KHACHHANG_HEADERS.length).getValues()[0];
  var phone = normPhone(userData.phone);
  if (!phone || phone.length < 8) return { status: "error", message: "SĐT không hợp lệ" };

  var existing = findUserByPhone(phone);

  if (existing) {
    // ── CẬP NHẬT user hiện tại ──
    var oldCoins = Number(existing.user.coins) || 0;
    var bonusCoins = 0;

    // Nếu có gói mới → cộng thêm coin
    if (userData.package) {
      var newPkg = normalizePackage(userData.package);
      var oldPkg = normalizePackage(existing.user.package || "");
      // Chỉ cộng coin khi gói thay đổi hoặc upgrade
      if (newPkg !== oldPkg) {
        bonusCoins = packageToCoins(userData.package);
      }
    }

    // Merge fields: chỉ cập nhật field nếu userData có giá trị mới
    var fieldsToUpdate = {};
    var skipFields = { phone: true, registeredAt: true, referralCode: true }; // Không ghi đè

    for (var key in userData) {
      if (skipFields[key]) continue;
      if (userData[key] !== undefined && userData[key] !== "" && userData[key] !== null) {
        if (key === "coins") {
          // Coins = old + bonus (không ghi đè từ form)
          fieldsToUpdate["coins"] = oldCoins + bonusCoins;
        } else if (key === "package") {
          fieldsToUpdate["package"] = normalizePackage(userData.package);
        } else {
          fieldsToUpdate[key] = userData[key];
        }
      }
    }

    // referralCode: chỉ ghi nếu user hiện tại CHƯA có (ô trống)
    if (!existing.user.referralCode) {
      var newCode = userData.referralCode || ("DUYEN" + phone.slice(-4));
      fieldsToUpdate["referralCode"] = newCode;
    }

    // Nếu có bonus coin nhưng field coins chưa set
    if (bonusCoins > 0 && !fieldsToUpdate["coins"]) {
      fieldsToUpdate["coins"] = oldCoins + bonusCoins;
    }

    // Auto-set isPaidND nếu có gói trả phí
    var finalPkg = fieldsToUpdate["package"] || existing.user.package || "";
    if (finalPkg && finalPkg !== "Đo Duyên Miễn Phí" && finalPkg !== "Đo Duyên Miễn Phí (AI Chatbot)") {
      fieldsToUpdate["isPaidND"] = "true";
    }

    fieldsToUpdate["updatedAt"] = now();

    // Ghi vào sheet
    for (var k in fieldsToUpdate) {
      var colIdx = headers.indexOf(k);
      if (colIdx >= 0) {
        sheet.getRange(existing.row, colIdx + 1).setValue(fieldsToUpdate[k]);
      }
    }

    // Log transaction nếu có bonus
    if (bonusCoins > 0) {
      logTransaction(phone, "earn", bonusCoins, (oldCoins + bonusCoins), "Mua gói " + (fieldsToUpdate["package"] || ""), "system");
    }

    SpreadsheetApp.flush();

    // Đọc lại user mới nhất
    var updated = findUserByPhone(phone);
    return { status: "updated", message: "Cập nhật thành công", user: updated ? updated.user : existing.user, coinsAdded: bonusCoins };

  } else {
    // ── TẠO MỚI ──
    var coinBonus = packageToCoins(userData.package);
    var initialCoins = coinBonus > 0 ? coinBonus : 0;
    var pkg = normalizePackage(userData.package);
    var isPaid = (pkg && pkg !== "Đo Duyên Miễn Phí");

    // Tự sinh referralCode nếu chưa có (user từ web form hoặc chatbot)
    if (!userData.referralCode) {
      userData.referralCode = "DUYEN" + phone.slice(-4);
    }

    var row = [];
    var coinHistColIdx = -1;
    var ordersColIdx = -1;

    for (var j = 0; j < headers.length; j++) {
      var h = headers[j];
      if (h === "phone") row.push(phone);
      else if (h === "coins") row.push(initialCoins);
      else if (h === "package") row.push(pkg);
      else if (h === "isPaidND") row.push(isPaid ? "true" : "false");
      else if (h === "match_status") row.push(Number(userData.match_status) || 0);
      else if (h === "type") row.push(userData.type || "customer");
      else if (h === "coinHist") { row.push("Xem lịch sử"); coinHistColIdx = j; }
      else if (h === "orders") { row.push("Xem đơn hàng"); ordersColIdx = j; }
      else if (h === "registeredAt") row.push(now());
      else if (h === "updatedAt") row.push(now());
      else if (h === "status") row.push(userData.status || (isPaid ? "Chờ TT" : "Khảo sát"));
      else if (h === "source") row.push(userData.source || "web");
      else row.push(userData[h] || "");
    }
    sheet.appendRow(row);

    // Set formula hyperlink sau khi append
    var lastRow = sheet.getLastRow();
    var txSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Transaction_log");
    var ordersSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Orders_log");

    if (txSheet && coinHistColIdx >= 0) {
      var gidTx = txSheet.getSheetId();
      sheet.getRange(lastRow, coinHistColIdx + 1).setFormula('=HYPERLINK("#gid=' + gidTx + '","Xem lịch sử")');
    }

    if (ordersSheet && ordersColIdx >= 0) {
      var gidOrders = ordersSheet.getSheetId();
      sheet.getRange(lastRow, ordersColIdx + 1).setFormula('=HYPERLINK("#gid=' + gidOrders + '","Xem đơn hàng")');
    }

    // Log transaction
    if (initialCoins > 0) {
      logTransaction(phone, "earn", initialCoins, initialCoins, "Đăng ký gói " + pkg, "system");
    }

    var newUser = findUserByPhone(phone);
    return { status: "created", message: "Đăng ký thành công", user: newUser ? newUser.user : { phone: phone }, coinsAdded: initialCoins };
  }
}

// Cập nhật 1 hoặc nhiều field cho user
function updateUser(phone, updates) {
  var result = findUserByPhone(phone);
  if (!result) return { status: "error", message: "Không tìm thấy user" };

  var sheet = result.sheet === "doitac" ? getDoiTacSheet() : getKhachHangSheet();

  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var normalizedUpdates = {};
  for (var sourceKey in updates) normalizedUpdates[sourceKey] = updates[sourceKey];
  if (result.sheet === "doitac") {
    if (normalizedUpdates.name !== undefined) {
      normalizedUpdates.ownerName = normalizedUpdates.name;
      delete normalizedUpdates.name;
    }
    if (normalizedUpdates.shopName !== undefined) {
      normalizedUpdates.name = normalizedUpdates.shopName;
      delete normalizedUpdates.shopName;
    }
  }
  normalizedUpdates["updatedAt"] = now();

  for (var k in normalizedUpdates) {
    var colIdx = headers.indexOf(k);
    if (colIdx >= 0) {
      sheet.getRange(result.row, colIdx + 1).setValue(normalizedUpdates[k]);
    }
  }
  SpreadsheetApp.flush();
  return { status: "ok", message: "Cập nhật OK" };
}


// ══════════════════════════════════════════════════════
// TRANSACTION LOG
// ══════════════════════════════════════════════════════

function logTransaction(phone, type, amount, balanceAfter, note, source) {
  var sheet = getTxSheet();
  sheet.appendRow([
    now(),
    normPhone(phone),
    type,         // "earn" or "spend"
    amount,
    balanceAfter,
    note || "",
    source || "app"
  ]);
  SpreadsheetApp.flush();
  Logger.log("💰 logTransaction: " + type + " " + amount + " coin cho " + phone + " (" + note + ")");
}


// ══════════════════════════════════════════════════════
// PARTNER (DoiTac_data)
// ══════════════════════════════════════════════════════

function registerPartner(data) {
  var sheet = getDoiTacSheet();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn() || DOITAC_HEADERS.length).getValues()[0];
  var phone = normPhone(data.phone || "");
  if (!phone) return { status: "error", message: "SĐT đối tác không hợp lệ" };
  var values = {};
  for (var key in data) values[key] = data[key];
  values.phone = phone;
  values.name = data.shopName || data.name || "";
  values.ownerName = data.ownerName || data.name || "";
  values.updatedAt = now();
  var existing = findPartnerByPhone(phone);
  if (existing) {
    for (var ei = 0; ei < headers.length; ei++) {
      var existingHeader = headers[ei];
      if (existingHeader === "phone" || existingHeader === "registeredAt") continue;
      if (values[existingHeader] !== undefined && values[existingHeader] !== null && values[existingHeader] !== "") {
        sheet.getRange(existing.row, ei + 1).setValue(values[existingHeader]);
      }
    }
    SpreadsheetApp.flush();
    return { status: "ok", message: "Thông tin đối tác đã được cập nhật" };
  }
  var row = [];
  for (var j = 0; j < headers.length; j++) {
    var h = headers[j];
    if (h === "registeredAt") row.push(now());
    else if (h === "updatedAt") row.push(now());
    else if (h === "status") row.push(data.status || "Chờ duyệt");
    else row.push(values[h] === undefined || values[h] === null ? "" : values[h]);
  }
  sheet.appendRow(row);
  return { status: "ok", message: "Đối tác đã đăng ký" };
}


// ══════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
// API POST dành riêng cho Duyên App v3.5.9 (vẫn nhận v3.5.8/v3.5.7/v3.5.6/v3.5.5/v3.5.4/v3.5.3/v3.5.2/v3.5.1/v3.5.0/v3.4.9/v3.4.8/v3.4.7/v3.4.6/v3.4.5/v3.4.4/v3.4.3/v3.4.2/v3.4.1/v3.4/v3.3/v3.2 để chuyển tiếp)
// ══════════════════════════════════════════════════════════════

function runInternalGetAction(data) {
  var params = {};
  for (var key in data) {
    if (key === "client" || key === "sessionToken") continue;
    params[key] = typeof data[key] === "object" ? JSON.stringify(data[key]) : data[key];
  }
  var output = doGet({ parameter: params, _internalApp: true });
  return JSON.parse(output.getContent());
}

function getAppRequestPhone(data) {
  var nested = data && typeof data.data === "object" ? data.data : {};
  return normPhone(data.phone || data.userPhone || data.shopPhone || data.buyerPhone || nested.phone || nested.userPhone || nested.shopPhone || nested.buyerPhone || "");
}

function handleDuyenAppRequest(data) {
  if (!data || (data.client !== "duyen-app-v3.5.9" && data.client !== "duyen-app-v3.5.8" && data.client !== "duyen-app-v3.5.7" && data.client !== "duyen-app-v3.5.6" && data.client !== "duyen-app-v3.5.5" && data.client !== "duyen-app-v3.5.4" && data.client !== "duyen-app-v3.5.3" && data.client !== "duyen-app-v3.5.2" && data.client !== "duyen-app-v3.5.1" && data.client !== "duyen-app-v3.5.0" && data.client !== "duyen-app-v3.4.9" && data.client !== "duyen-app-v3.4.8" && data.client !== "duyen-app-v3.4.7" && data.client !== "duyen-app-v3.4.6" && data.client !== "duyen-app-v3.4.5" && data.client !== "duyen-app-v3.4.4" && data.client !== "duyen-app-v3.4.3" && data.client !== "duyen-app-v3.4.2" && data.client !== "duyen-app-v3.4.1" && data.client !== "duyen-app-v3.4" && data.client !== "duyen-app-v3.3" && data.client !== "duyen-app-v3.2")) return null;
  var action = String(data.action || "");

  if (action === "beginPinRegistration") return beginPinRegistration(data.phone, data.pin);
  if (action === "pinLogin") return loginWithPin(data.phone, data.pin);
  if (action === "requestOtp" || action === "verifyOtp") {
    return { status: "error", code: "otp_removed", message: "Phiên bản này sử dụng mật khẩu 6 số" };
  }
  if (action === "getConfig" || action === "getProducts" || action === "getShopProducts") {
    return runInternalGetAction(data);
  }

  var phone = getAppRequestPhone(data);
  if (!validateAppSession(data.sessionToken, phone)) return appAuthError();
  var appSession = getAppSession(data.sessionToken);

  if (action === "logout") {
    revokeAppSession(data.sessionToken);
    return { status: "ok" };
  }

  if (action !== "registerCustomer" && action !== "registerPartner" && (!appSession || appSession.purpose !== "user")) {
    return appAuthError();
  }

  if (action === "getUser" || action === "getNotifications" || action === "getMatchInfo") {
    return runInternalGetAction(data);
  }

  if (action === "registerCustomer") {
    var existingCustomerForPin = findUserByPhone(phone);
    if (existingCustomerForPin && appSession && appSession.purpose === "user" && userHasPin(existingCustomerForPin.user)) {
      return {
        status: "ok",
        message: "Da dang nhap tai khoan cu",
        user: publicAppUser(existingCustomerForPin.user),
        coins: Number(existingCustomerForPin.user.coins) || 0
      };
    }
    if (existingCustomerForPin && appSession && appSession.purpose === "registration" && appSession.pendingPinHash && appSession.pendingPinSalt && !userHasPin(existingCustomerForPin.user)) {
      var legacyCustomerPinResult = setExistingUserPinFields(phone, appSession.pendingPinSalt, appSession.pendingPinHash);
      if (!legacyCustomerPinResult || legacyCustomerPinResult.status !== "ok") return legacyCustomerPinResult;
      promoteRegistrationSession(data.sessionToken);
      var legacyCustomerUpdated = findUserByPhone(phone);
      return {
        status: "ok",
        message: "Da tao mat khau cho tai khoan cu",
        user: publicAppUser(legacyCustomerUpdated ? legacyCustomerUpdated.user : existingCustomerForPin.user),
        coins: Number((legacyCustomerUpdated ? legacyCustomerUpdated.user : existingCustomerForPin.user).coins) || 0
      };
    }
    if (!appSession || appSession.purpose !== "registration" || !appSession.pendingPinHash || !appSession.pendingPinSalt) {
      return { status: "error", code: "invalid_registration_session", message: "Phiên đăng ký không hợp lệ" };
    }
    if (findUserByPhone(phone)) return { status: "error", code: "account_exists", message: "SĐT đã có tài khoản" };
    var customer = data.data || {};
    customer.phone = phone;
    customer.type = "customer";
    customer.pinHash = appSession.pendingPinHash;
    customer.pinSalt = appSession.pendingPinSalt;
    customer.pinUpdatedAt = now();
    var customerResult = upsertUser(customer);
    if (customerResult && (customerResult.status === "ok" || customerResult.status === "created")) {
      promoteRegistrationSession(data.sessionToken);
      customerResult.status = "ok";
      if (customerResult.user) {
        delete customerResult.user.pinHash;
        delete customerResult.user.pinSalt;
      }
    }
    return customerResult;
  }

  if (action === "registerPartner") {
    var partner = data.data || {};
    partner.phone = phone;
    partner.type = "partner";
    partner.ownerName = partner.ownerName || partner.name || "";
    var existingPartnerUser = findUserByPhone(phone);
    if (existingPartnerUser && existingPartnerUser.sheet === "khachhang") {
      if (!appSession || appSession.purpose !== "user") return appAuthError();
      var upgradeResult = updateUser(phone, {
        type: "partner",
        shopName: partner.shopName || partner.name || "",
        shopCategory: partner.shopCategory || "",
        shopDesc: partner.shopDesc || ""
      });
      if (!upgradeResult || upgradeResult.status !== "ok") return upgradeResult;
      var partnerProfileResult = registerPartner(partner);
      return partnerProfileResult && partnerProfileResult.status === "ok"
        ? { status: "ok", message: "Đã thêm quyền đối tác và lưu hồ sơ shop" }
        : partnerProfileResult;
    }
    if (existingPartnerUser) return { status: "error", code: "account_exists", message: "Tài khoản đối tác đã tồn tại" };
    if (!appSession || appSession.purpose !== "registration" || !appSession.pendingPinHash || !appSession.pendingPinSalt) {
      return { status: "error", code: "invalid_registration_session", message: "Phiên đăng ký không hợp lệ" };
    }
    partner.pinHash = appSession.pendingPinHash;
    partner.pinSalt = appSession.pendingPinSalt;
    partner.pinUpdatedAt = now();
    var partnerResult = registerPartner(partner);
    if (partnerResult && partnerResult.status === "ok") promoteRegistrationSession(data.sessionToken);
    return partnerResult;
  }

  if (action === "update") {
    var requestedUpdates = data.updates || data.data || {};
    var allowedUpdateFields = {
      name: true, gender: true, dob: true, birthTime: true, email: true,
      city: true, district: true, ward: true, street: true, note: true,
      canChi: true, menh: true, cungHoangDao: true, lifePathNumber: true,
      numType: true, hopMenh: true, numMatch: true, duyenScore: true,
      tuViSummary: true, shopName: true, shopCategory: true, shopDesc: true,
      package: true, status: true, match_status: true
    };
    var safeUpdates = {};
    for (var updateKey in requestedUpdates) {
      if (allowedUpdateFields[updateKey]) safeUpdates[updateKey] = requestedUpdates[updateKey];
    }
    // Người dùng chỉ được tự báo đã chuyển khoản; trạng thái duyệt cuối vẫn do admin/onEdit xử lý.
    if (safeUpdates.status && safeUpdates.status !== "Đã Thanh Toán Khách Báo") {
      delete safeUpdates.status;
    }
    if (safeUpdates.match_status !== undefined && Number(safeUpdates.match_status) !== 1) {
      delete safeUpdates.match_status;
    }
    return updateUser(phone, safeUpdates);
  }

  if (action === "logTx") {
    if (String(data.type || "") !== "spend") {
      return { status: "error", code: "forbidden_transaction", message: "Ứng dụng chỉ được yêu cầu trừ coin" };
    }
    var spendAmount = Math.abs(Number(data.amount) || 0);
    if (!spendAmount) return { status: "error", message: "Số coin không hợp lệ" };
    var spendLock = LockService.getScriptLock();
    spendLock.waitLock(10000);
    try {
      var spendUser = findUserByPhone(phone);
      if (!spendUser) return { status: "error", message: "Không tìm thấy user" };
      var oldBalance = Number(spendUser.user.coins) || 0;
      if (oldBalance < spendAmount) return { status: "error", code: "insufficient_balance", message: "Không đủ coin", balanceAfter: oldBalance };
      var newBalance = oldBalance - spendAmount;
      updateUser(phone, { coins: newBalance });
      logTransaction(phone, "spend", -spendAmount, newBalance, data.note || "Chi tiêu trong ứng dụng", "app");
      pushNotification(phone, "🛒 Trừ " + spendAmount + " Duyên Coin", (data.note || "Giao dịch") + " — Số dư: " + newBalance + " coin.", "spend");
      return { status: "ok", balanceAfter: newBalance };
    } finally {
      spendLock.releaseLock();
    }
  }

  if (action === "save_checkin") {
    var tz = Session.getScriptTimeZone() || "Asia/Ho_Chi_Minh";
    var dateKey = Utilities.formatDate(new Date(), tz, "yyyyMMdd");
    var propKey = "CHECKIN_" + dateKey + "_" + phone;
    var checkinLock = LockService.getScriptLock();
    checkinLock.waitLock(10000);
    try {
      var checkinProps = PropertiesService.getScriptProperties();
      if (checkinProps.getProperty(propKey)) {
        var alreadyUser = findUserByPhone(phone);
        return { status: "already_checked_in", balanceAfter: alreadyUser ? Number(alreadyUser.user.coins) || 0 : 0 };
      }
      var checkinUser = findUserByPhone(phone);
      if (!checkinUser) return { status: "error", message: "Không tìm thấy user" };
      var checkinNewBalance = (Number(checkinUser.user.coins) || 0) + 1;
      updateUser(phone, { coins: checkinNewBalance });
      logTransaction(phone, "earn", 1, checkinNewBalance, "Điểm danh hàng ngày", "app");
      pushNotification(phone, "📅 Điểm danh thành công!", "Nhận +1 Duyên Coin. Số dư: " + checkinNewBalance + " coin.", "checkin");
      checkinProps.setProperty(propKey, now());
      return { status: "ok", balanceAfter: checkinNewBalance };
    } finally {
      checkinLock.releaseLock();
    }
  }

  if (action === "saveTopupRequest") {
    return saveTopupRequestRecord(phone, data.coins, data.bonus, data.price, data.label, data.note);
  }

  if (action === "getDailyBoxStatus") {
    return getDailyBoxStatus(phone);
  }

  if (action === "openDailyBox") {
    return openDailyBox(phone);
  }

  if (action === "getDuyenBoxCatalog") {
    return getDuyenBoxCatalog();
  }

  if (action === "getDuyenBoxCandidates") {
    return getDuyenBoxCandidates(data);
  }

  if (action === "openDuyenBox") {
    return openDuyenBox(phone, data);
  }

  if (action === "testGeminiConnection") {
    return testGeminiConnection();
  }

  if (action === "saveOrder") {
    var order = data.order || {};
    if (!order.id) return { status: "error", message: "Thiếu order.id" };
    return saveOrder(phone, order);
  }

  if (action === "confirmOrderAddr") {
    if (!data.orderId) return { status: "error", message: "Thiếu orderId" };
    return confirmOrderAddress(phone, data.orderId, data.ship || {});
  }

  if (action === "addProduct" || action === "updateProduct" || action === "deleteProduct") {
    var productData = data.data || {};
    productData.shopPhone = phone;
    if (action === "addProduct") return dt_addProduct(productData);
    if (action === "updateProduct") return dt_updateProduct(productData);
    return dt_deleteProduct(productData);
  }

  if (action === "placeOrder") {
    var partnerOrder = data.data || {};
    partnerOrder.buyerPhone = phone;
    return dt_placeOrder(partnerOrder);
  }
  if (action === "updateOrderStatus") {
    var orderStatusData = data.data || {};
    orderStatusData.shopPhone = phone;
    return dt_updateOrderStatus(orderStatusData);
  }
  if (action === "syncPartnerOrderStatuses") return syncAllDoiTacOrderStatuses(data.data || {});
  if (action === "getBuyerOrders") return dt_getBuyerOrders({ buyerPhone: phone });
  if (action === "getPartnerOrders") return dt_getPartnerOrders({ shopPhone: phone });
  if (action === "rateProduct") {
    var ratingData = data.data || {};
    ratingData.phone = phone;
    return dt_rateProduct(ratingData);
  }
  if (action === "getShopStats") return dt_getShopStats({ shopPhone: phone });
  if (action === "getPartnerProfile") return dt_getPartnerProfile({ shopPhone: phone });
  if (action === "updatePartnerProfile") {
    var partnerUpdate = data.data || {};
    partnerUpdate.phone = phone;
    return dt_updatePartnerProfile(partnerUpdate);
  }

  if (action === "markNotificationRead") {
    var notiSheet = getNotificationSheet();
    if (!notiSheet) return { status: "ok" };
    var notiData = notiSheet.getDataRange().getValues();
    var notiHeaders = notiData[0] || [];
    var notiIdCol = notiHeaders.indexOf("id");
    var notiPhoneCol = notiHeaders.indexOf("phone");
    var notiReadCol = notiHeaders.indexOf("read");
    for (var ni = 1; ni < notiData.length; ni++) {
      if (String(notiData[ni][notiIdCol]) === String(data.id || "") && normPhone(notiData[ni][notiPhoneCol]) === phone) {
        if (notiReadCol >= 0) notiSheet.getRange(ni + 1, notiReadCol + 1).setValue(true);
        return { status: "ok" };
      }
    }
    return { status: "error", message: "Không tìm thấy thông báo" };
  }

  if (action === "matchConfirm") return handleMatchConfirm(phone, String(data.matchCode || ""), String(data.decision || ""));
  if (action === "matchPayRequest") return handleMatchPayRequest(phone, String(data.matchCode || ""));

  if (action === "logError") {
    Logger.log("CLIENT ERROR: " + JSON.stringify({ phone: phone, message: data.message, source: data.source, userAgent: data.userAgent }));
    return { status: "ok" };
  }

  return { status: "error", code: "unknown_action", message: "Action không được hỗ trợ" };
}


// ══════════════════════════════════════════════════════════════
// doGet — giữ tương thích JSONP cũ; khi bật strict thì dữ liệu tài khoản chỉ qua POST
// ══════════════════════════════════════════════════════════════

function doGet(e) {
  var action   = e.parameter.action || "login";
  var callback = e.parameter.callback || "";
  var result;

  var publicGetActions = { getConfig: true, getProducts: true, getShopProducts: true, all: true };
  if (!e._internalApp && !publicGetActions[action] && isStrictSecurityMode()) {
    return jsonOutput({ status: "error", code: "post_required", message: "Action này yêu cầu POST và phiên đăng nhập hợp lệ" });
  }

  try {

    // ════════════════════════════════════════════════════
    // 1. AUTH — Đăng nhập / Lấy thông tin user
    // ════════════════════════════════════════════════════

    if (action === "login" || action === "get_user" || action === "getUserInfo") {
      var phone = e.parameter.phone;
      if (!phone) {
        result = { status: "error", message: "Thiếu SĐT" };
      } else {
        var found = findUserByPhone(phone);
        if (found) {
          var u = found.user;
          var msMap = { 0: null, 1: "pending", 2: "confirmed", 3: "waiting", 4: "matched", 5: "meeting" };
          result = {
            status: "found",
            user: {
              phone:          u.phone          || "",
              name:           u.name           || "",
              gender:         u.gender         || "",
              dob:            u.dob            || "",
              birthTime:      u.birthTime      || "",
              email:          u.email          || "",
              city:           u.city           || "",
              district:       u.district       || "",
              ward:           u.ward           || "",
              street:         u.street         || "",
              note:           u.note           || "",
              canChi:         u.canChi         || "",
              menh:           u.menh           || "",
              cungHoangDao:   u.cungHoangDao   || "",
              lifePathNumber: Number(u.lifePathNumber) || 0,
              numType:        u.numType        || "",
              hopMenh:        u.hopMenh        || "",
              numMatch:       u.numMatch       || "",
              duyenScore:     Number(u.duyenScore) || 0,
              tuViSummary:    u.tuViSummary    || "",
              source:         u.source         || "",
              package:        u.package        || "",
              status:         u.status         || "",
              coins:          Number(u.coins)  || 0,
              match_status:   Number(u.match_status) || 0,
              matchStatus:    msMap[Number(u.match_status)] || null,
              matchedWith:    u.matchedWith    || "",
              matchPhone:     u.matchPhone     || "",
              matchScore:     u.matchScore     || "",
              type:           u.type           || "customer",
              referralCode:   u.referralCode   || "",
              isPaidND:       isNoiDuyenAdminConfirmed(u),
              shopName:       u.shopName       || "",
              shopCategory:   u.shopCategory   || "",
              shopDesc:       u.shopDesc       || "",
            }
          };
        } else {
          result = { status: "not_found" };
        }
      }
    }

    // ════════════════════════════════════════════════════
    // 2. SYNC — Lấy đầy đủ data sau khi login (coins, orders, coinHist)
    // ════════════════════════════════════════════════════

    else if (action === "getUser") {
      var phone = e.parameter.phone;
      if (!phone) { result = { status: "error", message: "Thiếu SĐT" }; }
      else {
        var found = findUserByPhone(phone);
        if (!found) { result = { status: "not_found" }; }
        else {
          var u = found.user;
          var msMap2 = { 0: null, 1: "pending", 2: "confirmed", 3: "waiting", 4: "matched", 5: "meeting" };
          result = {
            status:       "ok",
            coins:        Number(u.coins) || 0,
            match_status: Number(u.match_status) || 0,
            matchStatus:  msMap2[Number(u.match_status)] || null,
            userStatus:   u.status       || "",
            isPaidND:     isNoiDuyenAdminConfirmed(u),
            package:      u.package      || "",
            matchedWith:  u.matchedWith  || "",
            matchPhone:   u.matchPhone   || "",
            matchScore:   u.matchScore   || "",
            orders:       String(u.type || "").toLowerCase() === "partner" ? [] : getOrdersByPhone(phone),
            coinHist:     getCoinHistByPhone(phone),
          };
        }
      }
    }

    // ════════════════════════════════════════════════════
    // 3. REGISTER — Đăng ký khách hàng / đối tác
    // ════════════════════════════════════════════════════

    else if (action === "register" || action === "registerCustomer") {
      var rData = {};
      try { rData = JSON.parse(e.parameter.data || "{}"); } catch(err) {}
      result = upsertUser(rData);
    }

    else if (action === "registerPartner") {
      var pData = {};
      try { pData = JSON.parse(e.parameter.data || "{}"); } catch(err) {}
      result = registerPartner(pData);
    }

    // ════════════════════════════════════════════════════
    // 4. USER — Cập nhật thông tin
    // ════════════════════════════════════════════════════

    else if (action === "update") {
      var upPhone = normPhone(e.parameter.phone || "");
      var upData  = {};
      try { upData = JSON.parse(e.parameter.data || "{}"); } catch(err) {}
      if (!upPhone) { result = { status: "error", message: "Thiếu phone" }; }
      else { updateUser(upPhone, upData); result = { status: "ok" }; }
    }

    // ════════════════════════════════════════════════════
    // 5. COIN — Giao dịch coin
    // ════════════════════════════════════════════════════

    else if (action === "logTx") {
      var txPhone  = normPhone(e.parameter.phone  || "");
      var txType   = e.parameter.type    || "earn";
      var txAmount = Number(e.parameter.amount) || 0;
      var txNew    = Number(e.parameter.balanceAfter) || 0;
      var txNote   = e.parameter.note   || "";
      var txSrc    = e.parameter.source || "app";
      if (!txPhone) { result = { status: "error", message: "Thiếu phone" }; }
      else {
        logTransaction(txPhone, txType, txAmount, txNew, txNote, txSrc);
        if (txType === "earn")  pushNotification(txPhone, "💰 Cộng " + txAmount + " Duyên Coin!", txNote + " — Số dư: " + txNew + " coin.", "earn");
        if (txType === "spend") pushNotification(txPhone, "🛒 Trừ "  + txAmount + " Duyên Coin",  txNote + " — Số dư: " + txNew + " coin.", "spend");
        result = { status: "ok" };
      }
    }

    else if (action === "save_checkin") {
      var ciPhone  = normPhone(e.parameter.phone || "");
      var ciAmount = Number(e.parameter.coin) || 1;
      var ciUser   = ciPhone ? findUserByPhone(ciPhone) : null;
      var ciOld    = ciUser ? (Number(ciUser.user.coins) || 0) : 0;
      var ciNew    = ciOld + ciAmount;
      if (ciUser) updateUser(ciPhone, { coins: ciNew });
      logTransaction(ciPhone, "earn", ciAmount, ciNew, "Điểm danh hàng ngày", "app");
      pushNotification(ciPhone, "📅 Điểm danh thành công!", "Nhận +" + ciAmount + " Duyên Coin. Tích lũy mỗi ngày để nhận quà! 🎁", "checkin");
      result = { status: "ok", balanceAfter: ciNew };
    }

    else if (action === "saveTopupRequest") {
      var trPhone  = normPhone(e.parameter.phone  || "");
      var trAmount = Number(e.parameter.amount)   || 0;
      var trBonus  = Number(e.parameter.bonus)    || 0;
      var trNote   = e.parameter.note || "";
      result = saveTopupRequestRecord(trPhone, trAmount, trBonus, Number(e.parameter.price) || 0, e.parameter.label || trNote, trNote);
    }

    else if (action === "approveTopup") {
      var atPhone  = normPhone(e.parameter.phone  || "");
      var atAmount = Number(e.parameter.amount)   || 0;
      var atBonus  = Number(e.parameter.bonus)    || 0;
      var atNote   = e.parameter.note || "Admin duyệt nạp coin";
      if (!atPhone || !atAmount) { result = { status: "error", message: "Thiếu phone/amount" }; }
      else {
        var atUser   = findUserByPhone(atPhone);
        var atOld    = atUser ? (Number(atUser.user.coins) || 0) : 0;
        var atTotal  = atAmount + atBonus;
        var atNew    = atOld + atTotal;
        updateUser(atPhone, { coins: atNew });
        logTransaction(atPhone, "earn", atTotal, atNew, atNote, "admin");
        pushNotification(atPhone, "💰 Nạp coin thành công!", "+" + atTotal + " Duyên Coin — Số dư: " + atNew + " coin.", "topup");
        result = { status: "ok", balanceAfter: atNew };
      }
    }

    // ════════════════════════════════════════════════════
    // 6. ORDERS — Đơn hàng Duyên Store / Duyên Box
    // ════════════════════════════════════════════════════

    else if (action === "saveOrder") {
      var soPhone = e.parameter.phone;
      var soOrder = {};
      try { soOrder = JSON.parse(e.parameter.order || "{}"); } catch(err) {}
      if (!soPhone || !soOrder.id) { result = { status: "error", message: "Thiếu phone hoặc order.id" }; }
      else { result = saveOrder(soPhone, soOrder); }
    }

    else if (action === "confirmOrderAddr") {
      var caPhone   = e.parameter.phone;
      var caOrderId = e.parameter.orderId;
      var caShip    = {};
      try { caShip = JSON.parse(e.parameter.ship || "{}"); } catch(err) {}
      if (!caPhone || !caOrderId) { result = { status: "error", message: "Thiếu phone hoặc orderId" }; }
      else { result = confirmOrderAddress(caPhone, caOrderId, caShip); }
    }

    // ════════════════════════════════════════════════════
    // 7. NOTIFICATIONS — Trợ Lý Duyên
    // ════════════════════════════════════════════════════

    else if (action === "getNotifications") {
      var nPhone = normPhone(e.parameter.phone || "");
      if (!nPhone) { result = { status: "error", message: "Thiếu phone" }; }
      else {
        var nSheet = getNotificationSheet();
        if (!nSheet) { result = { status: "ok", notifications: [] }; }
        else {
          var nData = nSheet.getDataRange().getValues();
          var nHeaders = nData[0] || [];
          var nIdCol = nHeaders.indexOf("id"), nPhoneCol = nHeaders.indexOf("phone");
          var nTitleCol = nHeaders.indexOf("title"), nMessageCol = nHeaders.indexOf("message");
          var nTypeCol = nHeaders.indexOf("type"), nCreatedCol = nHeaders.indexOf("createdAt"), nReadCol = nHeaders.indexOf("read");
          var notifs = [];
          for (var ni = 1; ni < nData.length; ni++) {
            if (normPhone(String(nData[ni][nPhoneCol])) === nPhone) {
              notifs.push({
                id: String(nData[ni][nIdCol] || ""),
                title: String(nData[ni][nTitleCol] || ""),
                message: String(nData[ni][nMessageCol] || ""),
                type: String(nData[ni][nTypeCol] || "info"),
                read: nData[ni][nReadCol] === true || nData[ni][nReadCol] === "true",
                createdAt: String(nData[ni][nCreatedCol] || "")
              });
            }
          }
          notifs.reverse();
          result = { status: "ok", notifications: notifs.slice(0, 30) };
        }
      }
    }

    else if (action === "markNotificationRead") {
      var mnId = e.parameter.id || "";
      if (!mnId) { result = { status: "ok" }; }
      else {
        var mnSheet = getNotificationSheet();
        if (mnSheet) {
          var mnData = mnSheet.getDataRange().getValues();
          var mnHeaders = mnData[0] || [];
          var mnIdCol = mnHeaders.indexOf("id"), mnReadCol = mnHeaders.indexOf("read");
          for (var mni = 1; mni < mnData.length; mni++) {
            if (String(mnData[mni][mnIdCol]) === mnId) { if (mnReadCol >= 0) mnSheet.getRange(mni + 1, mnReadCol + 1).setValue(true); break; }
          }
          SpreadsheetApp.flush();
        }
        result = { status: "ok" };
      }
    }

    else if (action === "saveNotification") {
      var snPhone = normPhone(e.parameter.phone || "");
      var snTitle = e.parameter.title || "";
      var snMsg   = e.parameter.message || "";
      var snType  = e.parameter.type || "info";
      if (snPhone && snTitle) { pushNotification(snPhone, snTitle, snMsg, snType); }
      result = { status: "ok" };
    }

    // ════════════════════════════════════════════════════
    // 8. CONFIG
    // ════════════════════════════════════════════════════

    else if (action === "getConfig") {
      result = getAppConfig();
    }

    else if (action === "verify_user") {
      var vPhone = normPhone(e.parameter.phone || "");
      result = { status: "ok", exists: !!findUserByPhone(vPhone) };
    }

    else if (action === "logError") {
      Logger.log("❌ CLIENT ERROR: " + JSON.stringify(e.parameter));
      result = { status: "ok" };
    }

    else if (action === "all") {
      result = { status: "ok", message: "Duyên API hoạt động bình thường", timestamp: now() };
    }

    // ════════════════════════════════════════════════════
    // 9. THANH TOÁN / GÓI DỊCH VỤ
    // ════════════════════════════════════════════════════

    else if (action === "confirmPayment") {
      var cpPhone = normPhone(e.parameter.phone || "");
      var cpPkg   = e.parameter.package || "";
      if (!cpPhone) { result = { status: "error", message: "Thiếu phone" }; }
      else {
        var cpUser   = findUserByPhone(cpPhone);
        var cpOld    = cpUser ? (Number(cpUser.user.coins) || 0) : 0;
        var cpBonus  = packageToCoins(cpPkg);
        var cpNew    = cpOld + cpBonus;
        updateUser(cpPhone, { status: "Đa thanh toán (Admin)", match_status: 2, isPaidND: true, package: cpPkg, coins: cpNew });
        if (cpBonus > 0) logTransaction(cpPhone, "earn", cpBonus, cpNew, "Đăng ký " + cpPkg, "admin");
        pushNotification(cpPhone, "✅ Thanh toán đã xác nhận!", "Gói " + cpPkg + " đã kích hoạt." + (cpBonus > 0 ? " Bạn nhận được +" + cpBonus + " Duyên Coin!" : ""), "payment");
        result = { status: "ok", coinsAdded: cpBonus, balanceAfter: cpNew };
      }
    }

    // ════════════════════════════════════════════════════
    // 10. MATCH FLOW — Từ GD2
    // ════════════════════════════════════════════════════

    else if (action === "getMatchInfo") {
      var gmiPhone = normPhone(e.parameter.phone || "");
      if (!gmiPhone) { result = { status: "error", message: "Thiếu phone" }; }
      else {
        var gmiSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("GhepDoi_Data");
        if (!gmiSheet) { result = { status: "not_found" }; }
        else {
          var gmiData = gmiSheet.getDataRange().getValues();
          var gmiFound = false;
          for (var gi = gmiData.length - 1; gi >= 1; gi--) {
            var gr = gmiData[gi];
            var pNam = normPhone(String(gr[2] || "")), pNu = normPhone(String(gr[7] || ""));
            if (pNam !== gmiPhone && pNu !== gmiPhone) continue;
            var isNam = (pNam === gmiPhone);
            result = {
              status: "found",
              matchCode:    String(gr[1]  || ""),
              score:        String(gr[12] || ""),
              trinhTrang:   String(gr[14] || ""),
              myConfirm:    isNam ? String(gr[15] || "Pending") : String(gr[16] || "Pending"),
              theirConfirm: isNam ? String(gr[16] || "Pending") : String(gr[15] || "Pending"),
              myPaid:       isNam ? String(gr[17] || "FALSE")   : String(gr[18] || "FALSE"),
              myReported:   isNam ? String(gr[17]) === "pending" : String(gr[18]) === "pending",
              bothPaid:     String(gr[17]) === "Nam Đã TT 50%" && String(gr[18]) === "Nữ Đã TT 50%",
              partner: {
                name:     isNam ? String(gr[8]  || "") : String(gr[3]  || ""),
                year:     isNam ? String(gr[9]  || "").split("|")[0].trim() : String(gr[4] || "").split("|")[0].trim(),
                menh:     isNam ? (String(gr[9]  || "").split("|")[1] || "").trim() : (String(gr[4] || "").split("|")[1] || "").trim(),
                district: isNam ? String(gr[10] || "") : String(gr[5] || ""),
              },
              cafe:     { name: String(gr[19] || ""), address: String(gr[20] || ""), vibe: String(gr[21] || "") },
              meetTime: String(gr[22] || ""),
            };
            gmiFound = true;
            break;
          }
          if (!gmiFound) result = { status: "not_found" };
        }
      }
    }

    else if (action === "matchConfirm") {
      var mcPhone    = normPhone(e.parameter.phone     || "");
      var mcCode     = String(e.parameter.matchCode    || "");
      var mcDecision = String(e.parameter.decision     || "");
      if (!mcPhone || !mcCode || !mcDecision) { result = { status: "error", message: "Thiếu phone/matchCode/decision" }; }
      else { result = handleMatchConfirm(mcPhone, mcCode, mcDecision); }
    }

    else if (action === "matchPayRequest") {
      var mpPhone = normPhone(e.parameter.phone     || "");
      var mpCode  = String(e.parameter.matchCode    || "");
      if (!mpPhone || !mpCode) { result = { status: "error", message: "Thiếu phone/matchCode" }; }
      else { result = handleMatchPayRequest(mpPhone, mpCode); }
    }

    // ════════════════════════════════════════════════════
    // 11. DOITAC-DUYEN — Sản phẩm & Đơn hàng đối tác
    // App gửi: { action: "addProduct", data: {...} }
    // → e.parameter.data là JSON string → parse trước
    // ════════════════════════════════════════════════════

    else if (action === "addProduct" || action === "updateProduct" || action === "deleteProduct" ||
             action === "placeOrder" || action === "updateOrderStatus") {
      var dtParams = e.parameter;
      // Nếu có e.parameter.data thì merge vào params
      if (e.parameter.data) {
        try {
          var parsedData = JSON.parse(e.parameter.data);
          dtParams = {};
          for (var k in e.parameter) dtParams[k] = e.parameter[k];
          for (var k in parsedData)   dtParams[k] = parsedData[k];
        } catch(parseErr) {
          Logger.log("⚠️ parse e.parameter.data thất bại: " + parseErr);
        }
      }
      if      (action === "addProduct")        result = dt_addProduct(dtParams);
      else if (action === "updateProduct")     result = dt_updateProduct(dtParams);
      else if (action === "deleteProduct")     result = dt_deleteProduct(dtParams);
      else if (action === "placeOrder")        result = dt_placeOrder(dtParams);
      else if (action === "updateOrderStatus") result = dt_updateOrderStatus(dtParams);
    }

    else if (action === "syncPartnerOrderStatuses") result = syncAllDoiTacOrderStatuses(e.parameter);
    else if (action === "getProducts")          result = dt_getProducts(e.parameter);
    else if (action === "getShopProducts")      result = dt_getShopProducts(e.parameter);
    else if (action === "getBuyerOrders")       result = dt_getBuyerOrders(e.parameter);
    else if (action === "getPartnerOrders")     result = dt_getPartnerOrders(e.parameter);
    else if (action === "rateProduct")          result = dt_rateProduct(e.parameter);
    else if (action === "getShopStats")         result = dt_getShopStats(e.parameter);
    else if (action === "getPartnerProfile")    result = dt_getPartnerProfile(e.parameter);
    else if (action === "updatePartnerProfile") result = dt_updatePartnerProfile(e.parameter);

    // ════════════════════════════════════════════════════
    // 12. FALLBACK
    // ════════════════════════════════════════════════════

    else {
      result = { status: "error", message: "Action không hợp lệ: " + action };
    }

  } catch (err) {
    Logger.log("❌ doGet error [" + action + "]: " + err.toString());
    result = { status: "error", message: err.toString() };
  }

  // Response: JSONP hoặc JSON thuần
  if (callback) {
    return ContentService
      .createTextOutput(callback + "(" + JSON.stringify(result) + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}


function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);

    var appResult = handleDuyenAppRequest(data);
    if (appResult !== null) return jsonOutput(appResult);

    var legacyAppActions = { saveTopupRequest: true, logTx: true, save_checkin: true, saveOrder: true, confirmOrderAddr: true, get_user_by_phone: true };
    if (legacyAppActions[data.action] && isStrictSecurityMode()) {
      return jsonOutput({ status: "error", code: "unauthorized", message: "Client cũ không còn được phép ghi hoặc đọc dữ liệu tài khoản" });
    }

    var adminActions = { approveTopup: true, update_status: true, update_match: true, save_chat_id: true, update_admin_note: true, link_user_session: true };
    if (adminActions[data.action] && isStrictSecurityMode()) {
      var expectedAdminKey = PropertiesService.getScriptProperties().getProperty("ADMIN_API_KEY") || "";
      if (!expectedAdminKey || String(data.adminKey || "") !== expectedAdminKey) {
        return jsonOutput({ status: "error", code: "forbidden", message: "Thiếu quyền quản trị" });
      }
    }

    if ((data.source === "do-duyen-form" || data.source === "register-form" || data.action === "submit_partner") && isStrictSecurityMode()) {
      var expectedFormKey = PropertiesService.getScriptProperties().getProperty("FORM_API_KEY") || "";
      if (!expectedFormKey || String(data.formKey || "") !== expectedFormKey) {
        return jsonOutput({ status: "error", code: "forbidden", message: "Form chưa được cấp quyền" });
      }
    }

    // ── TỪ NOIDUYEN.VN: Form đo duyên / đăng ký gói ──
    if (data.source === "do-duyen-form" || data.source === "register-form") {
      var userData = {
        phone:          data.phone || "",
        name:           data.name || "",
        gender:         data.gender || "",
        dob:            data.birthday || "",
        birthTime:      data.birthTime || "",
        email:          data.email || "",
        note:           data.note || "",
        canChi:         data.canChi || "",
        menh:           data.menh || "",
        cungHoangDao:   data.cungHoangDao || "",
        lifePathNumber: data.lifePathNumber || "",
        numType:        data.numType || "",
        hopMenh:        data.hopMenh || "",
        numMatch:       data.numMatch || "",
        duyenScore:     data.duyenScore || "",
        tuViSummary:    data.tuViSummary || "",
        source:         data.source,
        package:        data.package || "",
        status:         data.status || "Mới",
        type:           "customer",
        referralCode:   data.referralCode || ""
      };

      var result = upsertUser(userData);
      return ContentService
        .createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ BOT: Cập nhật trạng thái thanh toán ──
    if (data.action === "update_status") {
      var phone = data.phone;
      var updates = {};

      if (data.type === "payment") {
        updates.status = "Đã thanh toán";
        updates.isPaidND = "true";
        if (!data.match_status) updates.match_status = 2;
        if (data.package) updates.package = normalizePackage(data.package);
      } else if (data.type === "package") {
        updates.package = normalizePackage(data.package);
      }

      if (phone) {
        var upResult = updateUser(phone, updates);
        // Nếu thanh toán → cộng coin theo gói
        if (data.type === "payment") {
          var pkgName = data.package;
          // Nếu không truyền package, đọc từ Sheet
          if (!pkgName) {
            var existUser = findUserByPhone(phone);
            if (existUser) pkgName = existUser.user.package;
          }
          var bonus = packageToCoins(pkgName);
          if (bonus > 0) {
            var found = findUserByPhone(phone);
            if (found) {
              var newBal = (Number(found.user.coins) || 0) + bonus;
              updateUser(phone, { coins: newBal });
              logTransaction(phone, "earn", bonus, newBal, "Thanh toán gói " + normalizePackage(pkgName), "admin");
            }
          }
        }
        return ContentService.createTextOutput(JSON.stringify(upResult)).setMimeType(ContentService.MimeType.JSON);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Thiếu SĐT" })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ APP: Lưu yêu cầu nạp coin ──
    if (data.action === "saveTopupRequest") {
      return jsonOutput(saveTopupRequestRecord(data.phone, data.coins, data.bonus, data.price, data.label, data.note));
    }

    // ── TỪ ADMIN: Duyệt yêu cầu nạp coin (cộng 1 lần duy nhất) ──
    if (data.action === "approveTopup") {
      var ss2 = SpreadsheetApp.getActiveSpreadsheet();
      var trSheet2 = ss2.getSheetByName("TopupRequest_log");
      if (!trSheet2) return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Sheet không tồn tại" })).setMimeType(ContentService.MimeType.JSON);

      var trData = trSheet2.getDataRange().getValues();
      var trHeaders = trData[0];
      var idCol = trHeaders.indexOf("requestId");
      var legacyIdCol = trHeaders.indexOf("id");
      var statusCol = trHeaders.indexOf("status");
      var phoneCol = trHeaders.indexOf("phone");
      var legacyPhoneCol = trHeaders.indexOf("userPhone");
      var coinsCol = trHeaders.indexOf("coins");
      var legacyCoinsCol = trHeaders.indexOf("amount");
      var bonusCol = trHeaders.indexOf("bonus");
      var labelCol = trHeaders.indexOf("label");
      var legacyLabelCol = trHeaders.indexOf("note");
      var approvedAtCol = trHeaders.indexOf("approvedAt");
      var approvedByCol = trHeaders.indexOf("approvedBy");

      for (var r = 1; r < trData.length; r++) {
        var rowRequestId = idCol >= 0 ? String(trData[r][idCol] || "") : "";
        if (!rowRequestId && legacyIdCol >= 0) rowRequestId = String(trData[r][legacyIdCol] || "");
        if (rowRequestId === String(data.requestId)) {
          // Kiểm tra đã duyệt chưa — chỉ cộng 1 lần
          if (String(trData[r][statusCol]) === "Đã duyệt") {
            return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Đã duyệt trước đó" })).setMimeType(ContentService.MimeType.JSON);
          }
          // Cập nhật trạng thái
          trSheet2.getRange(r + 1, statusCol + 1).setValue("Đã duyệt");
          if (approvedAtCol >= 0) trSheet2.getRange(r + 1, approvedAtCol + 1).setValue(now());
          if (approvedByCol >= 0) trSheet2.getRange(r + 1, approvedByCol + 1).setValue(data.approvedBy || "admin");

          // Cộng coin cho user
          var trPhone = phoneCol >= 0 ? String(trData[r][phoneCol] || "") : "";
          if (!trPhone && legacyPhoneCol >= 0) trPhone = String(trData[r][legacyPhoneCol] || "");
          var trCoins = coinsCol >= 0 ? Number(trData[r][coinsCol]) || 0 : 0;
          if (!trCoins && legacyCoinsCol >= 0) trCoins = Number(trData[r][legacyCoinsCol]) || 0;
          if (bonusCol >= 0) trCoins += Number(trData[r][bonusCol]) || 0;
          var trLabel = labelCol >= 0 ? String(trData[r][labelCol] || "") : "";
          if (!trLabel && legacyLabelCol >= 0) trLabel = String(trData[r][legacyLabelCol] || "");
          var trUser = findUserByPhone(trPhone);
          if (trUser) {
            var trNewBal = (Number(trUser.user.coins) || 0) + trCoins;
            updateUser(trPhone, { coins: trNewBal });
            logTransaction(trPhone, "earn", trCoins, trNewBal, "Nạp coin: " + trLabel, "admin");
            pushNotification(trPhone, "💰 Nạp coin thành công!", "+" + trCoins + " Duyên Coin — Số dư: " + trNewBal + " coin.", "topup");
          }
          return ContentService.createTextOutput(JSON.stringify({ status: "ok", coinsAdded: trCoins })).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Không tìm thấy request" })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ BOT: Cập nhật match_status ──
    if (data.action === "update_match") {
      var matchUpdates = {
        match_status: data.match_status || 2
      };
      if (data.matchedWith) matchUpdates.matchedWith = data.matchedWith;
      if (data.matchPhone) matchUpdates.matchPhone = data.matchPhone;
      if (data.matchScore) matchUpdates.matchScore = data.matchScore;

      var mResult = data.phone ? updateUser(data.phone, matchUpdates) : { status: "error" };
      return ContentService.createTextOutput(JSON.stringify(mResult)).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ BOT: Lưu admin note / chat_id ──
    if (data.action === "save_chat_id" || data.action === "update_admin_note" || data.action === "link_user_session") {
      var found2 = data.phone ? findUserByPhone(data.phone) : null;
      if (found2) {
        var currentNote = String(found2.user.adminNote || "");
        var newNote = currentNote;
        if (data.chatId) {
          var tag = "[TG:" + data.chatId + "]";
          if (newNote.indexOf("[TG:") === -1) newNote = (newNote ? newNote + " " : "") + tag;
        }
        if (data.note) newNote = (newNote ? newNote + " | " : "") + data.note;
        updateUser(data.phone, { adminNote: newNote });
        return ContentService.createTextOutput(JSON.stringify({ status: "ok", note: newNote })).setMimeType(ContentService.MimeType.JSON);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "not_found" })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ DUYÊN APP: Lấy user by phone (POST fallback) ──
    if (data.action === "get_user_by_phone") {
      var foundUser = findUserByPhone(data.phone);
      if (foundUser) {
        return ContentService.createTextOutput(JSON.stringify({ status: "found", user: foundUser.user })).setMimeType(ContentService.MimeType.JSON);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "not_found" })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ DUYÊN APP: Log coin tx ──
    if (data.action === "logTx") {
      var txPhone = normPhone(data.userPhone || data.phone || "");
      var txType = data.type || "earn";
      var txAmount = Math.abs(Number(data.amount) || 0);
      var txNote = data.note || "";
      // Tính balanceAfter từ Sheet để đảm bảo đúng
      var txUser = txPhone ? findUserByPhone(txPhone) : null;
      var txOldBal = txUser ? (Number(txUser.user.coins) || 0) : 0;
      var txNewBal;
      if (txType === "earn") {
        txNewBal = txOldBal + txAmount;
        if (txUser) updateUser(txPhone, { coins: txNewBal });
        logTransaction(txPhone, "earn", txAmount, txNewBal, txNote, "app");
        pushNotification(txPhone, "💰 Cộng " + txAmount + " Duyên Coin!", txNote + " — Số dư hiện tại: " + txNewBal + " coin.", "earn");
      } else {
        txNewBal = txOldBal - txAmount;
        if (txUser) updateUser(txPhone, { coins: txNewBal });
        logTransaction(txPhone, "spend", -txAmount, txNewBal, txNote, "app");
        pushNotification(txPhone, "🛒 Trừ " + txAmount + " Duyên Coin", txNote + " — Số dư hiện tại: " + txNewBal + " coin.", "spend");
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "ok", balanceAfter: txNewBal })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ DUYÊN APP: Save checkin ──
    if (data.action === "save_checkin") {
      var ciPhone = normPhone(data.phone || "");
      var ciAmount = Number(data.coin) || 1;
      var ciUser = ciPhone ? findUserByPhone(ciPhone) : null;
      var ciOldBal = ciUser ? (Number(ciUser.user.coins) || 0) : 0;
      var ciNewBal = ciOldBal + ciAmount;
      // Cập nhật số dư trong KhachHang_data
      if (ciUser) updateUser(ciPhone, { coins: ciNewBal });
      logTransaction(ciPhone, "earn", ciAmount, ciNewBal, "Điểm danh hàng ngày", "app");
      pushNotification(ciPhone, "📅 Điểm danh thành công!", "Bạn đã điểm danh hôm nay và nhận được +" + ciAmount + " Duyên Coin. Tích lũy mỗi ngày để mở những phần quà đặc biệt! 🎁", "checkin");
      return ContentService.createTextOutput(JSON.stringify({ status: "ok", balanceAfter: ciNewBal })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ DUYÊN CARD: Claim deal ──
    if (data.action === "claim_deal") {
      logTransaction(data.userId || data.phone || "unknown", "spend", 0, 0, "Claim voucher: " + (data.partner || "") + " - " + (data.code || ""), "duyencard");
      return ContentService.createTextOutput(JSON.stringify({ status: "ok" })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ DUYÊN CARD: Verify user ──
    if (data.action === "verify_user") {
      var vFound = findUserByPhone(data.phone);
      if (vFound) {
        var isPaid = vFound.user.isPaidND === true || vFound.user.isPaidND === "true";
        if (isPaid) return ContentService.createTextOutput(JSON.stringify({ status: "success", name: vFound.user.name })).setMimeType(ContentService.MimeType.JSON);
        return ContentService.createTextOutput(JSON.stringify({ status: "not_paid" })).setMimeType(ContentService.MimeType.JSON);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: "not_found" })).setMimeType(ContentService.MimeType.JSON);
    }

    // ── TỪ PARTNER FORM (noiduyen.vn) ──
    if (data.action === "submit_partner") {
      var submitPartnerResult = registerPartner({
        phone: data.phone || "",
        shopName: data.partner || data.shopName || "",
        ownerName: data.ownerName || "",
        shopCategory: data.category || data.shopCategory || "",
        shopDesc: data.desc || data.shopDesc || "",
        shopDiscount: data.discount || data.shopDiscount || "",
        city: data.city || "", district: data.district || "", ward: data.ward || "", street: data.street || "",
        shopHours: data.shopHours || "", bookingMethod: data.bookingMethod || "", slotsPerDay: data.slotsPerDay || "",
        deliveryMethod: data.deliveryMethod || "", returnPolicy: data.returnPolicy || ""
      });
      return jsonOutput(submitPartnerResult.status === "ok" ? { status: "success", message: submitPartnerResult.message } : submitPartnerResult);
    }

    // ── TỪ DUYÊN APP: Lưu đơn hàng mới ──
    if (data.action === "saveOrder") {
      var soPhone = data.phone;
      var soOrder = data.order || {};
      if (!soPhone || !soOrder.id) {
        return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Thiếu phone hoặc order.id" })).setMimeType(ContentService.MimeType.JSON);
      } else {
        var saveOrderResult = saveOrder(soPhone, soOrder);
        // Push notification cập nhật hành trình đơn hàng
        if (saveOrderResult.status === "ok") {
          var orderTypeLabel = soOrder.type === "box" ? "Duyên Box" : soOrder.type === "redeem" ? "Đổi quà" : "Mua hàng";
          var orderStatus = soOrder.status || "Đang xử lý";
          pushNotification(soPhone,
            "📦 Cập nhật đơn #" + soOrder.id,
            orderTypeLabel + " — Trạng thái: " + orderStatus + ". Duyên sẽ thông báo khi có cập nhật mới.",
            "order"
          );
        }
        return ContentService.createTextOutput(JSON.stringify(saveOrderResult)).setMimeType(ContentService.MimeType.JSON);
      }
    }

    // ── TỪ DUYÊN APP: Xác nhận địa chỉ đơn hàng ──
    if (data.action === "confirmOrderAddr") {
      var caPhone = data.phone;
      var caOrderId = data.orderId;
      var caShip = data.ship || {};
      if (!caPhone || !caOrderId) {
        return ContentService.createTextOutput(JSON.stringify({ status: "error", message: "Thiếu phone hoặc orderId" })).setMimeType(ContentService.MimeType.JSON);
      } else {
        var confirmResult = confirmOrderAddress(caPhone, caOrderId, caShip);
        return ContentService.createTextOutput(JSON.stringify(confirmResult)).setMimeType(ContentService.MimeType.JSON);
      }
    }

    // ── FALLBACK: Data từ noiduyen.vn không có source rõ ràng ──
    // (Trường hợp form cũ gửi trực tiếp không có action/source)
    if (data.phone || data.name) {
      var fallbackResult = upsertUser({
        phone:          data.phone || "",
        name:           data.name || "",
        gender:         data.gender || "",
        dob:            data.birthday || data.dob || "",
        birthTime:      data.birthTime || "",
        email:          data.email || "",
        note:           data.note || "",
        canChi:         data.canChi || "",
        menh:           data.menh || "",
        cungHoangDao:   data.cungHoangDao || "",
        lifePathNumber: data.lifePathNumber || "",
        numType:        data.numType || "",
        hopMenh:        data.hopMenh || "",
        numMatch:       data.numMatch || "",
        duyenScore:     data.duyenScore || "",
        tuViSummary:    data.tuViSummary || "",
        source:         data.source || "web",
        package:        data.package || "",
        status:         data.status || "Mới",
        type:           "customer",
        referralCode:   data.referralCode || ""
      });
      return ContentService.createTextOutput(JSON.stringify(fallbackResult)).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ status: "ok", message: "No matching action" })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    Logger.log("doPost error: " + error.toString());
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: error.toString() })).setMimeType(ContentService.MimeType.JSON);
  }
}

// ═══════════════════════════════════════════════════════════════════
// DUYÊN GAS — PHẦN BỔ SUNG v5.1 (THÊM VÀO CUỐI FILE, KHÔNG SỬA GÌ CŨ)
// ═══════════════════════════════════════════════════════════════════
//
// Thêm 3 tính năng mới:
//   1. Orders_log  — Sheet mới lưu đơn hàng từ Duyên App
//   2. getUser     — Trả về {coins, orders, coinHist, matchStatus, isPaidND}
//   3. saveOrder   — Duyên App lưu đơn hàng mới lên Sheet
//   4. confirmOrderAddr — Xác nhận/cập nhật địa chỉ đơn quà tặng
//
// SAU KHI PASTE VÀO CUỐI FILE, cần thêm 2 dòng vào đầu try{} trong doGet():
//
//   var extResult = doGet_extensions(e, action, callback);
//   if (extResult !== null) return extResult;
//
// (Đặt ngay TRƯỚC dòng: if (action === "login" || action === "get_user") { )
// ═══════════════════════════════════════════════════════════════════


// ══════════════════════════════════════════════════════
// ORDERS LOG SHEET — Lưu đơn hàng từ Duyên App
// ══════════════════════════════════════════════════════

var ORDERS_HEADERS = [
  "orderId",          // ID đơn hàng (1000, 2000, 4000...)
  "userPhone",        // SĐT khách
  "date",             // Ngày tạo (dd/MM/yyyy)
  "type",             // purchase / redeem / box
  "items",            // JSON array [{name, qty, price}]
  "status",           // Đang xử lý / Đang chuẩn bị / Hoàn thành / Đã huỷ
  "shipName",         // Tên người nhận (chỉ purchase/redeem)
  "shipPhone",        // SĐT người nhận (chỉ purchase/redeem)
  "shipAddr",         // Địa chỉ đầy đủ (chỉ purchase/redeem)
  "shipCity",         // Tỉnh/TP (chỉ purchase/redeem)
  "shipDistrict",     // Quận/Huyện (chỉ purchase/redeem)
  "shipWard",         // Phường/Xã (chỉ purchase/redeem)
  "addressConfirmed", // true / false
  "coin",             // Coin đã tiêu (purchase/redeem)
  "coinReward",       // Coin thưởng khi giao thành công (purchase) — 0 cho redeem/box
  "total",            // Tổng tiền (VNĐ)
  "note",             // Ghi chú
  "createdAt",        // ISO timestamp
  "updatedAt"         // ISO timestamp
];

function getOrdersSheet() {
  return getOrCreateSheet("Orders_log", ORDERS_HEADERS);
}

// Thêm vào setupAllSheets nếu muốn tạo trước:
// Gọi thủ công: setupOrdersSheet()
function setupOrdersSheet() {
  getOrdersSheet();
  Logger.log("✅ Đã tạo Orders_log sheet");
}

// Test: Ghi 1 đơn hàng test vào Orders_log
function testSaveOrder() {
  Logger.log("🧪 Testing saveOrder...");
  try {
    var testOrder = {
      id: "TEST_" + new Date().getTime(),
      date: new Date().toLocaleDateString("vi-VN"),
      type: "purchase",
      items: [{name: "Test Item", qty: 1, price: 100000}],
      status: "Đang xử lý",
      ship: {
        name: "Test User",
        phone: "0912345678",
        addr: "123 Test St",
        city: "TP HCM",
        district: "Q1",
        ward: "P1"
      },
      coin: 10,
      total: 100000,
      note: "Test order"
    };
    Logger.log("📦 Test order object: " + JSON.stringify(testOrder));
    var result = saveOrder("0912345678", testOrder);
    Logger.log("✅ Result: " + JSON.stringify(result));
    Logger.log("✅ Ghi test order xong — kiểm tra Orders_log sheet");
  } catch (err) {
    Logger.log("❌ testSaveOrder ERROR: " + err.toString());
  }
}


// ══════════════════════════════════════════════════════
// LẤY ORDERS CỦA USER TỪ SHEET
// ══════════════════════════════════════════════════════

function getOrdersByPhone(phone) {
  var sheet = getOrdersSheet();
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];

  var headers   = data[0];
  var phoneNorm = normPhone(phone);
  var orders    = [];

  for (var i = 1; i < data.length; i++) {
    var row      = data[i];
    var phoneIdx = headers.indexOf("userPhone");
    if (normPhone(String(row[phoneIdx])) !== phoneNorm) continue;

    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      if (headers[j]) obj[headers[j]] = row[j];
    }

    // Parse items JSON string → array
    try {
      if (typeof obj.items === "string" && obj.items) {
        obj.items = JSON.parse(obj.items);
      }
    } catch (e) {
      obj.items = [];
    }

    // Build ship object (cấu trúc giống app)
    obj.ship = {
      name:     obj.shipName     || "",
      phone:    obj.shipPhone    || "",
      addr:     obj.shipAddr     || "",
      city:     obj.shipCity     || "",
      district: obj.shipDistrict || "",
      ward:     obj.shipWard     || ""
    };

    // Normalize types
    obj.id               = obj.orderId;
    obj.addressConfirmed = (obj.addressConfirmed === true || obj.addressConfirmed === "true");
    obj.coin             = Number(obj.coin)  || 0;
    obj.coinReward       = Number(obj.coinReward) || 0;
    obj.coinRewarded     = !!PropertiesService.getScriptProperties().getProperty("ORDER_REWARDED_" + obj.id);
    obj.total            = Number(obj.total) || 0;

    orders.push(obj);
  }

  // Sắp xếp mới nhất lên đầu
  orders.sort(function(a, b) {
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });

  return orders;
}


// ══════════════════════════════════════════════════════
// LẤY COIN HISTORY TỪ TRANSACTION_LOG
// ══════════════════════════════════════════════════════

function getCoinHistByPhone(phone) {
  var sheet = getTxSheet();
  var data  = sheet.getDataRange().getValues();
  if (data.length < 2) return [];

  var headers   = data[0];
  var phoneNorm = normPhone(phone);
  var hist      = [];

  var tsIdx     = headers.indexOf("timestamp");
  var phoneIdx  = headers.indexOf("phone");
  var typeIdx   = headers.indexOf("type");
  var amountIdx = headers.indexOf("amount");
  var noteIdx   = headers.indexOf("note");

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (normPhone(String(row[phoneIdx])) !== phoneNorm) continue;

    var ts      = row[tsIdx];
    var dateStr = ts ? new Date(ts).toLocaleDateString("vi-VN") : "";

    hist.push({
      date:   dateStr,
      desc:   row[noteIdx]   || "",
      amount: Number(row[amountIdx]) || 0,
      type:   row[typeIdx]   || "earn"
    });
  }

  // Mới nhất lên đầu (Transaction_log append từ trên xuống)
  hist.reverse();
  return hist;
}

function dailyBoxDateKey() {
  var tz = Session.getScriptTimeZone() || "Asia/Ho_Chi_Minh";
  return Utilities.formatDate(new Date(), tz, "yyyyMMdd");
}

function getDailyBoxRows(phone, dateKey) {
  var sheet = getDailyBoxSheet();
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0] || [];
  var phoneIdx = headers.indexOf("phone");
  var dateIdx = headers.indexOf("dateKey");
  var phoneNorm = normPhone(phone);
  var rows = [];
  for (var i = 1; i < data.length; i++) {
    if (normPhone(String(data[i][phoneIdx] || "")) !== phoneNorm) continue;
    if (String(data[i][dateIdx] || "") !== String(dateKey || "")) continue;
    rows.push(rowToObject(headers, data[i]));
  }
  return rows;
}

function buildDailyBoxContent(user, openIndex) {
  var aiResult = callGeminiDailyBox(user, openIndex);
  if (aiResult && aiResult.ok && aiResult.json && aiResult.json.title && aiResult.json.content) {
    return {
      dailyType: aiResult.json.dailyType || aiResult.json.type || "ai_daily",
      title: String(aiResult.json.title || ""),
      content: String(aiResult.json.content || ""),
      suggestion: String(aiResult.json.suggestion || aiResult.json.advice || ""),
      source: aiResult.source || "gemini_2_5_flash",
      aiStatus: sanitizeGeminiStatus(aiResult)
    };
  }

  user = user || {};
  var types = ["tuvi", "love", "gift", "advice"];
  var type = types[Math.floor(Math.random() * types.length)];
  var name = user.name || "bạn";
  var menh = user.menh || "bản mệnh của bạn";
  var canChi = user.canChi || "";
  var numMatch = user.numMatch || user.hopMenh || "người hợp duyên";
  var title = "";
  var content = "";
  var suggestion = "";

  if (type === "tuvi") {
    title = "🔮 Tử vi nhỏ hôm nay";
    content = name + " à, hôm nay " + menh + (canChi ? " · " + canChi : "") + " hợp với những điều nhẹ nhàng. Một lời hỏi han đúng lúc có thể mở ra cảm giác rất ấm.";
    suggestion = "Gửi một tin nhắn ngắn nhưng thật lòng cho người bạn đang nghĩ tới.";
  } else if (type === "love") {
    title = "💌 Lời yêu thương";
    content = "Có những ngày không cần nói quá nhiều. Chỉ cần một câu: “Tớ vẫn ở đây” cũng đủ làm " + numMatch + " thấy được chở che.";
    suggestion = "Nếu có người ấy, hãy gửi một câu quan tâm trước 21h hôm nay.";
  } else if (type === "gift") {
    title = "🎁 Gợi ý quà cảm xúc";
    content = "Một món nhỏ có giá trị tinh thần sẽ hợp với hôm nay hơn một món quá lớn. Hoa nhỏ, đồ ngọt hoặc một ly nước gần người ấy đều đủ tạo bất ngờ.";
    suggestion = "Nếu muốn nâng cấp khoảnh khắc, hãy thử Duyên Box Mini hoặc Cảm Xúc.";
  } else {
    title = "💡 Lời khuyên tình cảm";
    content = "Hôm nay nên tránh vội vàng kết luận. Nếu có chuyện cần nói, hãy bắt đầu bằng sự dịu dàng trước, rồi mới nói điều quan trọng.";
    suggestion = "Chọn một thời điểm yên tĩnh trong ngày để nói chuyện.";
  }

  if (openIndex > 1) {
    suggestion += " Đây là lần mở thêm trong ngày, Duyên đã làm mới góc nhìn cho bạn.";
  }

  return { dailyType: type, title: title, content: content, suggestion: suggestion, source: "fallback_template", aiStatus: sanitizeGeminiStatus(aiResult || { ok: false, code: "not_called" }) };
}

function getDailyBoxStatus(phone) {
  phone = normPhone(phone);
  if (!phone) return { status: "error", message: "Thiếu SĐT" };
  var dateKey = dailyBoxDateKey();
  var rows = getDailyBoxRows(phone, dateKey);
  var last = rows.length ? rows[rows.length - 1] : null;
  return {
    status: "ok",
    dateKey: dateKey,
    openedCount: rows.length,
    nextCost: rows.length > 0 ? 5 : 0,
    lastBox: last
  };
}

function openDailyBox(phone) {
  phone = normPhone(phone);
  if (!phone) return { status: "error", message: "Thiếu SĐT" };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var found = findUserByPhone(phone);
    if (!found) return { status: "error", code: "user_not_found", message: "Không tìm thấy tài khoản" };
    var dateKey = dailyBoxDateKey();
    var rows = getDailyBoxRows(phone, dateKey);
    var openIndex = rows.length + 1;
    var cost = openIndex === 1 ? 0 : 5;
    var balanceBefore = Number(found.user.coins) || 0;
    if (balanceBefore < cost) {
      return { status: "error", code: "insufficient_balance", message: "Không đủ coin để mở thêm Daily Box", balanceAfter: balanceBefore, nextCost: cost };
    }
    var balanceAfter = balanceBefore - cost;
    if (cost > 0) {
      var coinUpdate = updateUser(phone, { coins: balanceAfter });
      if (!coinUpdate || coinUpdate.status !== "ok") return coinUpdate;
      logTransaction(phone, "spend", -cost, balanceAfter, "Mở thêm Duyên Box Daily", "daily_box");
    }

    var content = buildDailyBoxContent(found.user, openIndex);
    var id = "DBD" + Date.now() + "_" + phone.slice(-4) + "_" + Math.floor(Math.random() * 9000 + 1000);
    appendObjectRow(getDailyBoxSheet(), {
      id: id,
      phone: phone,
      dateKey: dateKey,
      openIndex: openIndex,
      isFree: cost === 0 ? "true" : "false",
      coinCost: cost,
      balanceBefore: balanceBefore,
      balanceAfter: balanceAfter,
      dailyType: content.dailyType,
      title: content.title,
      content: content.content,
      suggestion: content.suggestion,
      source: content.source,
      createdAt: now()
    });
    SpreadsheetApp.flush();

    var box = {
      id: id,
      dateKey: dateKey,
      openIndex: openIndex,
      isFree: cost === 0,
      coinCost: cost,
      balanceBefore: balanceBefore,
      balanceAfter: balanceAfter,
      dailyType: content.dailyType,
      title: content.title,
      content: content.content,
      suggestion: content.suggestion,
      source: content.source,
      aiStatus: content.aiStatus || null
    };
    return { status: "ok", dailyBox: box, openedCount: openIndex, nextCost: 5, balanceAfter: balanceAfter };
  } catch (err) {
    return { status: "error", message: err.toString() };
  } finally {
    lock.releaseLock();
  }
}


// ══════════════════════════════════════════════════════
// LƯU ĐƠN HÀNG MỚI TỪ APP
// ══════════════════════════════════════════════════════

var DUYEN_BOX_COIN_TO_VND = 2000;

function getDuyenBoxDefinitions() {
  return [
    {
      id: "mini",
      name: "Duyên Box Mini",
      emoji: "📦",
      cost: 30,
      minVnd: 20000,
      maxVnd: 120000,
      categories: ["Quà tặng", "Làm đẹp", "Phụ kiện", "Sức khỏe"],
      tagline: "Gửi một tín hiệu nhỏ",
      story: "Một món nhỏ nhưng đủ làm người ấy thấy được nhớ tới.",
      moods: []
    },
    {
      id: "love",
      name: "Duyên Box Yêu Thương",
      emoji: "🎁",
      cost: 80,
      minVnd: 70000,
      maxVnd: 260000,
      categories: ["Quà tặng", "Làm đẹp", "Nước hoa", "Sức khỏe"],
      tagline: "Làm người ấy vui ngay hôm nay",
      story: "Một hộp quà có lời nhắn dịu dàng, dễ gửi tặng người thương.",
      moods: []
    },
    {
      id: "emotion",
      name: "Duyên Box Cảm Xúc",
      emoji: "💌",
      cost: 120,
      minVnd: 90000,
      maxVnd: 380000,
      categories: ["Quà tặng", "Làm đẹp", "Nước hoa", "Phụ kiện"],
      tagline: "Chọn tâm trạng, Duyên chọn món phù hợp",
      story: "Hộp quà được chọn theo tình huống cảm xúc của bạn.",
      moods: ["xin lỗi", "nhớ người ấy", "tạo bất ngờ", "rủ đi hẹn", "chăm sóc người ấy"]
    },
    {
      id: "premium",
      name: "Duyên Box Premium",
      emoji: "✨",
      cost: 250,
      minVnd: 220000,
      maxVnd: 900000,
      categories: ["Quà tặng", "Nước hoa", "Làm đẹp", "Phụ kiện", "Thời trang"],
      tagline: "Khoảnh khắc đặc biệt",
      story: "Một món quà cao cấp hơn, dành cho thời điểm thật sự cần dấu ấn.",
      moods: []
    }
  ];
}

function getDuyenBoxCatalog() {
  return {
    status: "ok",
    daily: {
      id: "daily",
      name: "Duyên Box Daily",
      emoji: "🌤️",
      cost: 0,
      nextCost: 5,
      tagline: "Mở miễn phí 1 lần/ngày",
      story: "AI/fallback tạo nội dung hằng ngày, không tạo đơn giao hàng."
    },
    boxes: getDuyenBoxDefinitions()
  };
}

function getDuyenBoxDefinition(boxId) {
  var id = String(boxId || "").toLowerCase().trim();
  var defs = getDuyenBoxDefinitions();
  for (var i = 0; i < defs.length; i++) {
    if (defs[i].id === id) return defs[i];
  }
  return null;
}

function coinToVnd(coins) {
  return Math.round((Number(coins) || 0) * DUYEN_BOX_COIN_TO_VND);
}

function normalizeTextKey(value) {
  var s = String(value || "").toLowerCase().trim();
  try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (err) {}
  return s.replace(/đ/g, "d").replace(/\s+/g, " ");
}

function productMatchesAnyCategory(product, categories) {
  var cat = normalizeTextKey(product.cat || product.shopCat || "");
  for (var i = 0; i < (categories || []).length; i++) {
    if (cat === normalizeTextKey(categories[i])) return true;
  }
  return false;
}

function getProductBoxPrice(product) {
  return Number(product.priceMin || product.price || product.priceMax) || 0;
}

function productHasBoxStock(product) {
  if (Number(product.qty) > 0) return true;
  var variants = normalizeProductVariants(product.variants);
  for (var i = 0; i < variants.length; i++) {
    if (Number(variants[i].qty) > 0) return true;
  }
  return false;
}

function productEmotionScore(product, boxDef, mood) {
  var key = normalizeTextKey([
    product.name, product.cat, product.desc, product.shopName, mood, boxDef.id
  ].join(" "));
  var score = 0;
  var positiveWords = ["hoa", "bong hoa", "bo hoa", "socola", "chocolate", "thiep", "nen", "nen thom", "banh", "tiramisu", "tra", "ca phe", "son", "son duong", "hand cream", "nuoc hoa", "moc khoa", "voucher"];
  for (var i = 0; i < positiveWords.length; i++) {
    if (key.indexOf(positiveWords[i]) >= 0) score += 3;
  }
  var moodKey = normalizeTextKey(mood);
  if (moodKey.indexOf("xin loi") >= 0 && (key.indexOf("hoa") >= 0 || key.indexOf("thiep") >= 0 || key.indexOf("socola") >= 0)) score += 14;
  if (moodKey.indexOf("nho") >= 0 && (key.indexOf("thiep") >= 0 || key.indexOf("nen") >= 0 || key.indexOf("nuoc hoa") >= 0)) score += 12;
  if (moodKey.indexOf("bat ngo") >= 0 && (key.indexOf("hoa") >= 0 || key.indexOf("banh") >= 0 || key.indexOf("voucher") >= 0)) score += 12;
  if (moodKey.indexOf("hen") >= 0 && (key.indexOf("ca phe") >= 0 || key.indexOf("tra") >= 0 || key.indexOf("voucher") >= 0)) score += 12;
  if (moodKey.indexOf("cham soc") >= 0 && (key.indexOf("suc khoe") >= 0 || key.indexOf("hand") >= 0 || key.indexOf("son duong") >= 0 || key.indexOf("tra") >= 0)) score += 12;
  return score;
}

function getPartnerLocationByPhone(shopPhone) {
  var found = findPartnerByPhone(shopPhone);
  return found ? found.user : {};
}

function scoreDuyenBoxProduct(product, boxDef, ship, mood) {
  var price = getProductBoxPrice(product);
  var target = coinToVnd(boxDef.cost);
  var score = 0;
  if (price >= boxDef.minVnd && price <= boxDef.maxVnd) score += 40;
  if (target > 0) score += Math.max(0, 28 - Math.round(Math.abs(price - target) / Math.max(10000, target / 8)));
  if (productMatchesAnyCategory(product, boxDef.categories)) score += 18;
  score += productEmotionScore(product, boxDef, mood);

  var shop = getPartnerLocationByPhone(product.shopPhone);
  var shipCity = normalizeTextKey(ship && ship.city);
  var shipDistrict = normalizeTextKey(ship && ship.district);
  var shopCity = normalizeTextKey(shop.city || shop.shopCity || "");
  var shopDistrict = normalizeTextKey(shop.district || shop.shopDistrict || "");
  if (shipDistrict && shopDistrict && shipDistrict === shopDistrict) score += 24;
  else if (shipCity && shopCity && shipCity === shopCity) score += 12;
  else score += 3;

  if (Number(product.sold) > 0) score += Math.min(10, Math.round(Number(product.sold) / 10));
  return score;
}

function filterDuyenBoxProducts(boxDef, ship, mood) {
  var all = dt_getProducts({}).products || [];
  var strict = [];
  var relaxed = [];
  for (var i = 0; i < all.length; i++) {
    var p = all[i];
    var status = String(p.status || "active").toLowerCase();
    if (status === "deleted" || status === "inactive") continue;
    if (!p.shopPhone || !productHasBoxStock(p)) continue;
    var price = getProductBoxPrice(p);
    if (!price) continue;
    var scored = {
      product: p,
      score: scoreDuyenBoxProduct(p, boxDef, ship, mood),
      price: price,
      matchMode: "relaxed"
    };
    relaxed.push(scored);
    if (price >= boxDef.minVnd && price <= boxDef.maxVnd && productMatchesAnyCategory(p, boxDef.categories)) {
      scored.matchMode = "strict";
      strict.push(scored);
    }
  }
  var list = strict.length ? strict : relaxed;
  list.sort(function(a, b) { return b.score - a.score; });
  return list.slice(0, 12);
}

function getDuyenBoxCandidates(params) {
  params = params || {};
  var boxDef = getDuyenBoxDefinition(params.boxId || params.id || "mini");
  if (!boxDef) return { status: "error", message: "Loại Duyên Box không hợp lệ" };
  var candidates = filterDuyenBoxProducts(boxDef, params.ship || {}, params.mood || "");
  return {
    status: "ok",
    box: boxDef,
    candidates: candidates.map(function(c) {
      return {
        id: c.product.id,
        name: c.product.name,
        cat: c.product.cat,
        shopPhone: c.product.shopPhone,
        shopName: c.product.shopName,
        price: c.price,
        score: c.score,
        matchMode: c.matchMode,
        images: c.product.images || []
      };
    })
  };
}

function selectBoxVariant(product) {
  var variants = normalizeProductVariants(product.variants);
  for (var i = 0; i < variants.length; i++) {
    if (Number(variants[i].qty) > 0 || !variants[i].qty) return variants[i];
  }
  return variants.length ? variants[0] : null;
}

function buildFallbackBoxMessage(user, boxDef, product, mood) {
  var name = user && user.name ? user.name : "bạn";
  var moodText = mood ? (" cho khoảnh khắc \"" + mood + "\"") : "";
  if (boxDef.id === "mini") return name + " gửi một tín hiệu nhỏ" + moodText + ": một món quà vừa đủ dịu dàng để người nhận thấy mình được nhớ tới.";
  if (boxDef.id === "love") return "Hôm nay có một hộp yêu thương dành cho người ấy: không cần quá lớn, chỉ cần đúng lúc và có một lời nhắn thật lòng.";
  if (boxDef.id === "emotion") return "Duyên chọn món này" + moodText + " vì nó giữ được cảm giác mềm, không phô trương, nhưng đủ để mở lời.";
  return "Một khoảnh khắc đặc biệt nên có một món quà được chuẩn bị cẩn thận. Duyên gửi kèm lời nhắn để món quà có cảm xúc hơn.";
}

function getGeminiApiKey() {
  try {
    var props = PropertiesService.getScriptProperties();
    return props.getProperty("GEMINI_API_KEY") ||
      props.getProperty("GOOGLE_AI_API_KEY") ||
      props.getProperty("GOOGLE_API_KEY") ||
      "";
  } catch (err) {
    return "";
  }
}

function parseGeminiJsonText(text) {
  text = String(text || "").replace(/```json|```/g, "").trim();
  if (!text) throw new Error("Gemini trả về nội dung rỗng");
  try { return JSON.parse(text); } catch (firstErr) {}
  var start = text.indexOf("{");
  var end = text.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
  throw new Error("Gemini không trả JSON hợp lệ");
}

function extractGeminiText(body) {
  var candidates = body && body.candidates;
  if (!candidates || !candidates.length) return "";
  var parts = candidates[0] && candidates[0].content && candidates[0].content.parts;
  if (!parts || !parts.length) return "";
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    if (parts[i] && parts[i].text) out.push(parts[i].text);
  }
  return out.join("\n").trim();
}

function sanitizeGeminiStatus(result) {
  result = result || {};
  return {
    ok: !!result.ok,
    source: result.source || "",
    code: result.code || "",
    statusCode: result.statusCode || "",
    message: result.message || ""
  };
}

function callGeminiJson(prompt, purpose) {
  try {
    if (typeof UrlFetchApp === "undefined") {
      return { ok: false, code: "urlfetch_unavailable", message: "UrlFetchApp không khả dụng", purpose: purpose || "" };
    }
    var key = getGeminiApiKey();
    if (!key) {
      return { ok: false, code: "missing_key", message: "Chưa có GEMINI_API_KEY trong Script Properties", purpose: purpose || "" };
    }
    var url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(key);
    var res = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      muteHttpExceptions: true,
      payload: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    });
    var statusCode = res.getResponseCode ? res.getResponseCode() : 200;
    var raw = res.getContentText ? res.getContentText() : "";
    var body = {};
    try { body = JSON.parse(raw || "{}"); } catch (jsonErr) {
      return { ok: false, code: "bad_http_json", statusCode: statusCode, message: jsonErr.toString(), purpose: purpose || "" };
    }
    if (statusCode < 200 || statusCode >= 300) {
      var apiMsg = body.error && body.error.message ? body.error.message : ("HTTP " + statusCode);
      return { ok: false, code: "api_error", statusCode: statusCode, message: apiMsg, purpose: purpose || "" };
    }
    var text = extractGeminiText(body);
    if (!text) {
      return { ok: false, code: "empty_response", statusCode: statusCode, message: "Gemini không trả nội dung", purpose: purpose || "" };
    }
    var parsed = parseGeminiJsonText(text);
    return { ok: true, source: "gemini_2_5_flash", statusCode: statusCode, json: parsed, purpose: purpose || "" };
  } catch (err) {
    Logger.log("Gemini " + (purpose || "") + " fallback: " + err);
    return { ok: false, code: "exception", message: err.toString(), purpose: purpose || "" };
  }
}

function callGeminiDailyBox(user, openIndex) {
  user = user || {};
  var prompt = [
    "Bạn là AI cá nhân hóa nội dung Duyên Box Daily.",
    "Hãy tạo 1 nội dung ngắn trong 4 loại: tuvi, love, gift, advice.",
    "Chỉ trả JSON: {\"dailyType\":\"tuvi|love|gift|advice\",\"title\":\"...\",\"content\":\"...\",\"suggestion\":\"...\"}.",
    "Giọng văn tiếng Việt, ấm, tinh tế, không mê tín cực đoan, không hứa chắc kết quả.",
    "Lần mở trong ngày: " + openIndex,
    "Hôm nay: " + dailyBoxDateKey(),
    "User: " + JSON.stringify({
      name: user.name || "",
      gender: user.gender || "",
      dob: user.dob || "",
      canChi: user.canChi || "",
      menh: user.menh || "",
      numMatch: user.numMatch || user.hopMenh || ""
    })
  ].join("\n");
  return callGeminiJson(prompt, "daily_box");
}

function callGeminiDuyenBox(user, boxDef, candidates, mood, ship) {
  user = user || {};
  var compactProducts = [];
  for (var i = 0; i < Math.min(8, candidates.length); i++) {
    compactProducts.push({
      id: candidates[i].product.id,
      name: candidates[i].product.name,
      cat: candidates[i].product.cat,
      price: candidates[i].price,
      shopDistrict: getPartnerLocationByPhone(candidates[i].product.shopPhone).district || ""
    });
  }
  var prompt = [
    "Bạn là AI chọn quà cho Duyên Box.",
    "Hãy chọn 1 sản phẩm phù hợp nhất và viết lời nhắn ngắn, ấm, tự nhiên.",
    "Chỉ trả JSON: {\"productId\":\"...\",\"message\":\"...\",\"reason\":\"...\"}.",
    "Box: " + boxDef.name + " / " + boxDef.tagline,
    "Tâm trạng: " + (mood || "không có"),
    "User: " + JSON.stringify({ gender: user.gender || "", menh: user.menh || "", canChi: user.canChi || "", dob: user.dob || "" }),
    "Địa chỉ nhận: " + JSON.stringify({ city: ship.city || "", district: ship.district || "", ward: ship.ward || "" }),
    "Sản phẩm: " + JSON.stringify(compactProducts)
  ].join("\n");
  return callGeminiJson(prompt, "duyen_box_product");
}

function testGeminiConnection() {
  var result = callGeminiJson(
    "Chỉ trả JSON: {\"ok\":true,\"message\":\"Gemini connected\"}. Không thêm giải thích.",
    "diagnostic"
  );
  return {
    status: result && result.ok ? "ok" : "error",
    hasKey: !!getGeminiApiKey(),
    gemini: sanitizeGeminiStatus(result),
    sample: result && result.ok ? result.json : null
  };
}

function chooseDuyenBoxProduct(user, boxDef, candidates, mood, ship) {
  if (!candidates.length) return null;
  var aiResult = callGeminiDuyenBox(user, boxDef, candidates, mood, ship);
  var ai = aiResult && aiResult.ok ? aiResult.json : null;
  var selected = candidates[0];
  var source = "fallback_rank";
  var reason = "Chọn sản phẩm phù hợp nhất theo giá trị box, tồn kho và vị trí shop.";
  if (ai && ai.productId) {
    for (var i = 0; i < candidates.length; i++) {
      if (String(candidates[i].product.id) === String(ai.productId)) {
        selected = candidates[i];
        source = "gemini_2_5_flash";
        reason = ai.reason || reason;
        break;
      }
    }
  }
  return {
    product: selected.product,
    score: selected.score,
    matchMode: selected.matchMode,
    message: ai && ai.message ? String(ai.message) : buildFallbackBoxMessage(user, boxDef, selected.product, mood),
    reason: reason,
    source: source,
    aiStatus: sanitizeGeminiStatus(aiResult || { ok: false, code: "not_called" })
  };
}

function createDuyenBoxPartnerOrder(buyerPhone, order, selected, boxDef, mood) {
  var product = selected.product;
  var ship = order.ship || {};
  var partnerOrderId = order.id + "_" + String(product.shopPhone || "").slice(-4);
  if (findPartnerOrder(partnerOrderId)) return partnerOrderId;
  var shopCoin = Number(order.coin) || 0;
  var shopVnd = coinToVnd(shopCoin);
  appendObjectRow(getPartnerOrderSheet(), {
    id: partnerOrderId,
    sourceOrderId: order.id,
    buyerPhone: normPhone(buyerPhone),
    buyerName: ship.name || "",
    buyerShipPhone: ship.phone || buyerPhone,
    buyerAddr: ship.addr || "",
    buyerCity: ship.city || "",
    buyerDistrict: ship.district || "",
    buyerWard: ship.ward || "",
    shopPhone: product.shopPhone,
    shopName: product.shopName || product.shop || "",
    items: order.items || [],
    total: order.total || 0,
    status: normalizePartnerOrderStatus(order.status || "Đang chuẩn bị"),
    ship: ship,
    note: order.note || "",
    createdAt: now(),
    updatedAt: now(),
    boxType: boxDef.id,
    boxMood: mood || "",
    shopCoin: shopCoin,
    shopVnd: shopVnd,
    payoutStatus: "Chờ giao hàng",
    payoutNote: "Shop nhận coin sau khi giao hàng thành công; admin đối soát quy đổi VND.",
    aiMessage: selected.message || ""
  });
  pushNotification(
    product.shopPhone,
    "🎁 Có đơn Duyên Box mới",
    "Đơn #" + order.id + " · " + boxDef.name + " · Shop sẽ nhận " + shopCoin + " coin sau khi giao thành công.",
    "order"
  );
  return partnerOrderId;
}

function grantDuyenBoxShopCoin(partnerOrder) {
  partnerOrder = normalizePartnerOrder(partnerOrder || {});
  if (!partnerOrder.id || !partnerOrder.shopPhone || !partnerOrder.boxType) return { granted: false, reason: "not_box_order" };
  var shopCoin = Number(partnerOrder.shopCoin) || 0;
  if (shopCoin <= 0) return { granted: false, reason: "no_shop_coin" };
  var props = PropertiesService.getScriptProperties();
  var key = "DUYEN_BOX_SHOP_COIN_" + partnerOrder.id;
  if (props.getProperty(key)) return { granted: false, reason: "already_granted" };
  var shop = findUserByPhone(partnerOrder.shopPhone);
  if (!shop) return { granted: false, reason: "shop_not_found" };
  var balance = (Number(shop.user.coins) || 0) + shopCoin;
  updateUser(partnerOrder.shopPhone, { coins: balance });
  logTransaction(partnerOrder.shopPhone, "earn", shopCoin, balance, "Shop nhận coin Duyên Box #" + partnerOrder.sourceOrderId, "duyen_box_shop");
  props.setProperty(key, now());
  pushNotification(
    partnerOrder.shopPhone,
    "🪙 Shop đã nhận " + shopCoin + " coin",
    "Đơn Duyên Box #" + (partnerOrder.sourceOrderId || partnerOrder.id) + " giao thành công. Quy đổi đối soát dự kiến: " + formatVnd(coinToVnd(shopCoin)) + ".",
    "payment"
  );
  return { granted: true, balanceAfter: balance, shopCoin: shopCoin, shopVnd: coinToVnd(shopCoin) };
}

function openDuyenBox(phone, data) {
  data = data || {};
  phone = normPhone(phone || data.phone || "");
  if (!phone) return { status: "error", message: "Thiếu SĐT" };
  var boxDef = getDuyenBoxDefinition(data.boxId || data.id || "mini");
  if (!boxDef) return { status: "error", code: "invalid_box", message: "Loại Duyên Box không hợp lệ" };
  var ship = data.ship || {};
  if (!ship.name || !/^0\d{9}$/.test(normPhone(ship.phone || "")) || !ship.addr || !ship.city || !ship.district || !ship.ward) {
    return { status: "error", code: "missing_ship", message: "Vui lòng nhập đủ thông tin người nhận để shop giao trong 2–4h" };
  }
  ship.phone = normPhone(ship.phone);
  var mood = String(data.mood || "").trim();
  if (boxDef.id === "emotion" && !mood) return { status: "error", code: "missing_mood", message: "Vui lòng chọn tâm trạng cho Duyên Box Cảm Xúc" };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var found = findUserByPhone(phone);
    if (!found) return { status: "error", code: "user_not_found", message: "Không tìm thấy tài khoản" };
    var balanceBefore = Number(found.user.coins) || 0;
    if (balanceBefore < boxDef.cost) return { status: "error", code: "insufficient_balance", message: "Không đủ coin để mở " + boxDef.name, balanceAfter: balanceBefore };

    var candidates = filterDuyenBoxProducts(boxDef, ship, mood);
    if (!candidates.length) return { status: "error", code: "no_product", message: "Chưa có sản phẩm phù hợp trong Duyên Store cho box này" };
    var selected = chooseDuyenBoxProduct(found.user, boxDef, candidates, mood, ship);
    if (!selected) return { status: "error", code: "no_product", message: "Chưa chọn được sản phẩm phù hợp" };

    var product = selected.product;
    var variant = selectBoxVariant(product);
    var itemPrice = Number(variant && variant.price) || getProductBoxPrice(product);
    var variantLabel = variant ? [variant.color, variant.size].filter(Boolean).join(" / ") : "";
    var orderId = "BOX" + Date.now() + "_" + phone.slice(-4);
    var item = {
      id: product.id,
      productId: product.id,
      shopPhone: product.shopPhone,
      shopName: product.shopName || product.shop || "",
      img: product.img || storeCategoryEmoji(product.cat || product.name),
      imageSrc: product.imageSrc || "",
      images: product.images || [],
      name: boxDef.name + ": " + product.name,
      variant: variant || null,
      variantLabel: variantLabel,
      qty: 1,
      price: itemPrice,
      boxType: boxDef.id,
      boxMood: mood,
      aiMessage: selected.message
    };
    var order = {
      id: orderId,
      date: new Date().toLocaleDateString("vi-VN"),
      type: "box",
      requiresShipping: true,
      items: [item],
      status: "Đang chuẩn bị",
      coin: boxDef.cost,
      coinReward: 0,
      total: itemPrice,
      ship: ship,
      note: boxDef.name + (mood ? " · " + mood : "") + " · " + selected.message
    };

    var balanceAfter = balanceBefore - boxDef.cost;
    updateUser(phone, { coins: balanceAfter });
    logTransaction(phone, "spend", -boxDef.cost, balanceAfter, "Mở " + boxDef.name, "duyen_box");

    var saveResult = saveOrder(phone, order);
    if (!saveResult || saveResult.status !== "ok") {
      updateUser(phone, { coins: balanceBefore });
      logTransaction(phone, "earn", boxDef.cost, balanceBefore, "Hoàn coin do lỗi tạo đơn " + boxDef.name, "duyen_box_refund");
      return saveResult || { status: "error", message: "Không tạo được đơn Duyên Box" };
    }

    var partnerOrderId = createDuyenBoxPartnerOrder(phone, order, selected, boxDef, mood);
    SpreadsheetApp.flush();
    pushNotification(phone, "🎁 Đã mở " + boxDef.name, "Duyên đã chọn quà và gửi đơn tới shop gần/phù hợp nhất. Shop sẽ chuẩn bị giao trong 2–4h.", "order");
    return {
      status: "ok",
      order: order,
      box: boxDef,
      selectedProduct: {
        id: product.id,
        name: product.name,
        shopName: product.shopName || product.shop || "",
        price: itemPrice,
        images: product.images || [],
        variantLabel: variantLabel
      },
      aiMessage: selected.message,
      aiSource: selected.source,
      aiStatus: selected.aiStatus || null,
      reason: selected.reason,
      balanceAfter: balanceAfter,
      partnerOrderId: partnerOrderId
    };
  } catch (err) {
    return { status: "error", message: err.toString() };
  } finally {
    lock.releaseLock();
  }
}

function isDuyenBoxShippingOrder(order) {
  return String(order && order.type || "") === "box" && !!(order.requiresShipping || order.boxType || order.boxId);
}

function _orderStatusKey(status) {
  var s = String(status || "").toLowerCase().trim();
  try {
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (err) {}
  return s.replace(/đ/g, "d").replace(/\s+/g, " ");
}

function isDeliveredOrderStatus(status) {
  var s = _orderStatusKey(status);
  return s === "hoan thanh" ||
    s === "da giao" ||
    s === "da giao hang" ||
    s.indexOf("giao hang thanh cong") >= 0 ||
    s.indexOf("delivered") >= 0;
}

function formatVnd(amount) {
  amount = Number(amount) || 0;
  try { return amount.toLocaleString("vi-VN") + "đ"; }
  catch (err) { return String(amount) + "đ"; }
}

function storeCategoryEmoji(cat) {
  var key = _orderStatusKey(cat);
  if (key.indexOf("my pham") >= 0 || key.indexOf("lam dep") >= 0) return "💄";
  if (key.indexOf("suc khoe") >= 0) return "🛡️";
  if (key.indexOf("thoi trang") >= 0) return "👕";
  if (key.indexOf("phu kien") >= 0) return "💎";
  if (key.indexOf("nuoc hoa") >= 0) return "🌸";
  if (key.indexOf("qua") >= 0 || key.indexOf("box") >= 0) return "🎁";
  return "🛍️";
}

function normalizeDriveImageUrl(url) {
  var raw = String(url || "").trim();
  if (!raw) return "";
  var m = raw.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (!m) m = raw.match(/[?&]id=([^&]+)/);
  if (raw.indexOf("drive.google.com") >= 0 && m && m[1]) {
    return "https://drive.google.com/uc?export=view&id=" + encodeURIComponent(m[1]);
  }
  return raw;
}

function getStoreImageFolder() {
  if (typeof DriveApp === "undefined") return null;
  var defaultFolderId = "1Lv_-ZCszDNErrsul98PM3XFUT_JC_ljK";
  var folderId = defaultFolderId;
  try {
    if (typeof PropertiesService !== "undefined") {
      folderId = PropertiesService.getScriptProperties().getProperty("DUYEN_STORE_IMAGE_FOLDER_ID") || defaultFolderId;
    }
  } catch (propErr) {}
  if (folderId && DriveApp.getFolderById) {
    try { return DriveApp.getFolderById(folderId); } catch (idErr) {}
  }
  var folderName = "DuyenStore_ProductImages";
  var folders = DriveApp.getFoldersByName(folderName);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
}

function uploadProductImageToDrive(dataUrl, productId, index) {
  var raw = String(dataUrl || "").trim();
  if (!raw || raw.indexOf("data:image/") !== 0) return normalizeDriveImageUrl(raw);
  if (typeof DriveApp === "undefined" || !Utilities.base64Decode || !Utilities.newBlob) return raw;

  var match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return "";
  var mime = match[1] || "image/jpeg";
  var ext = mime.indexOf("png") >= 0 ? "png" : mime.indexOf("webp") >= 0 ? "webp" : "jpg";
  var bytes = Utilities.base64Decode(match[2]);
  var safeProductId = String(productId || "product").replace(/[^\w-]/g, "_");
  var fileName = safeProductId + "_" + (index + 1) + "_" + Date.now() + "." + ext;
  var blob = Utilities.newBlob(bytes, mime, fileName);
  var folder = getStoreImageFolder();
  if (!folder) return raw;
  var file = folder.createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (shareErr) {}
  return "https://drive.google.com/uc?export=view&id=" + encodeURIComponent(file.getId());
}

function prepareProductImagesForStorage(images, productId) {
  var list = normalizeImageList(images).slice(0, 5);
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var url = uploadProductImageToDrive(list[i], productId, i);
    if (url) out.push(url);
  }
  return out;
}

function grantOrderCoinReward(phone, orderId, reward, note) {
  phone = normPhone(phone || "");
  reward = Number(reward) || 0;
  if (!phone || !orderId || reward <= 0) return { granted: false, reason: "invalid" };

  var props = PropertiesService.getScriptProperties();
  var rewardKey = "ORDER_REWARDED_" + orderId;
  if (props.getProperty(rewardKey)) return { granted: false, reason: "already_rewarded" };

  var rewardUser = findUserByPhone(phone);
  if (!rewardUser) return { granted: false, reason: "user_not_found" };

  var rewardBalance = (Number(rewardUser.user.coins) || 0) + reward;
  updateUser(phone, { coins: rewardBalance });
  logTransaction(phone, "earn", reward, rewardBalance, note || ("Thưởng đơn #" + orderId + " sau khi giao hàng thành công"), "system");
  props.setProperty(rewardKey, now());
  pushNotification(
    phone,
    "🎉 Đã cộng " + reward + " Duyên Coin",
    "Đơn #" + orderId + " đã được xác nhận giao hàng thành công. Số dư mới: " + rewardBalance + " coin.",
    "order"
  );
  return { granted: true, balanceAfter: rewardBalance };
}

function pushStoreOrderCreatedNotification(phone, order) {
  if (!phone || !order || !order.id) return;
  var props = PropertiesService.getScriptProperties();
  var key = "ORDER_CREATED_NOTIFIED_" + order.id;
  if (props.getProperty(key)) return;

  var reward = Number(order.coinReward || order.coin) || 0;
  var total = Number(order.total) || 0;
  var msg = "Duyên đã nhận đơn #" + order.id + (total ? " · Tổng " + formatVnd(total) : "") + ".";
  if (reward > 0) msg += " +" + reward + " coin sẽ được cộng sau khi admin xác nhận giao hàng thành công.";
  pushNotification(phone, "🛍️ Đặt hàng thành công!", msg, "order");
  props.setProperty(key, now());
}

function applyProductSaleStats(order) {
  if (!order) return;
  var orderType = String(order.type || "purchase");
  if (orderType !== "purchase" && !isDuyenBoxShippingOrder(order)) return;
  var items = order.items || [];
  if (!Array.isArray(items) || !items.length) return;

  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var productId = it.productId || it.id;
    if (!productId) continue;
    var record = findProductRecord(productId);
    if (!record) continue;

    var qty = Math.max(1, Number(it.qty) || 1);
    var qtyCol = record.headers.indexOf("qty");
    var soldCol = record.headers.indexOf("sold");
    var updatedCol = record.headers.indexOf("updatedAt");

    if (qtyCol >= 0) {
      var currentQty = Number(record.sheet.getRange(record.row, qtyCol + 1).getValue()) || 0;
      record.sheet.getRange(record.row, qtyCol + 1).setValue(Math.max(0, currentQty - qty));
    }
    if (soldCol >= 0) {
      var currentSold = Number(record.sheet.getRange(record.row, soldCol + 1).getValue()) || 0;
      record.sheet.getRange(record.row, soldCol + 1).setValue(currentSold + qty);
    }
    if (updatedCol >= 0) record.sheet.getRange(record.row, updatedCol + 1).setValue(now());
  }
}

function syncDuyenStorePartnerOrders(buyerPhone, order) {
  if (!order || String(order.type || "purchase") !== "purchase") return [];
  var items = Array.isArray(order.items) ? order.items : [];
  var groups = {};
  var ship = order.ship || {};

  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var shopPhone = normPhone(it.shopPhone || order.shopPhone || "");
    if (!shopPhone) continue;
    if (!groups[shopPhone]) {
      groups[shopPhone] = {
        shopPhone: shopPhone,
        shopName: it.shopName || order.shopName || "",
        items: [],
        total: 0
      };
    }
    groups[shopPhone].items.push(it);
    groups[shopPhone].total += (Number(it.price) || 0) * (Number(it.qty) || 1);
  }

  var createdIds = [];
  for (var phone in groups) {
    var g = groups[phone];
    var partnerOrderId = String(order.id) + "_" + phone.slice(-4);
    if (findPartnerOrder(partnerOrderId)) continue;

    appendObjectRow(getPartnerOrderSheet(), {
      id: partnerOrderId,
      sourceOrderId: order.id,
      buyerPhone: normPhone(buyerPhone),
      buyerName: ship.name || "",
      buyerShipPhone: ship.phone || buyerPhone,
      buyerAddr: ship.addr || "",
      buyerCity: ship.city || "",
      buyerDistrict: ship.district || "",
      buyerWard: ship.ward || "",
      shopPhone: phone,
      shopName: g.shopName,
      items: g.items,
      total: g.total,
      status: normalizePartnerOrderStatus(order.status || "Đang chuẩn bị"),
      ship: ship,
      note: order.note || ship.note || "",
      createdAt: now(),
      updatedAt: now()
    });

    pushNotification(
      phone,
      "🛒 Có đơn Duyên Store mới",
      "Đơn #" + order.id + " từ " + (ship.name || normPhone(buyerPhone)) + " · Tổng " + formatVnd(g.total) + ". Vui lòng chuẩn bị hàng.",
      "order"
    );
    createdIds.push(partnerOrderId);
  }
  return createdIds;
}

function findOrderLogRecord(orderId) {
  var sheet = getOrdersSheet();
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;
  var headers = data[0] || [];
  var idCol = headers.indexOf("orderId");
  if (idCol < 0) return null;
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][idCol]) === String(orderId || "")) {
      return { sheet: sheet, headers: headers, row: i + 1, value: rowToObject(headers, data[i]) };
    }
  }
  return null;
}

function addOrderIdCandidate(list, value) {
  value = String(value || "").trim();
  if (value && list.indexOf(value) === -1) list.push(value);
}

function deriveSourceOrderIdFromPartnerOrder(partnerOrderId) {
  var raw = String(partnerOrderId || "").trim();
  if (!raw) return "";
  var m = raw.match(/^(.*)_\d{3,10}$/);
  return m ? m[1] : raw;
}

function getOrderLogCandidatesForPartner(sourceOrderId, partnerOrderId) {
  var candidates = [];
  sourceOrderId = String(sourceOrderId || "").trim();
  partnerOrderId = String(partnerOrderId || "").trim();

  // Luôn ưu tiên mã đơn gốc trong Orders_log trước.
  // Ví dụ: DoiTac_Orders.id = ORD1783657912152_6007_7556
  //        Orders_log.orderId = ORD1783657912152_6007
  addOrderIdCandidate(candidates, sourceOrderId);

  if (partnerOrderId) {
    var cursor = partnerOrderId;
    var derived = deriveSourceOrderIdFromPartnerOrder(cursor);
    if (derived && derived !== cursor) {
      addOrderIdCandidate(candidates, derived);
      cursor = derived;
    }
    // Dự phòng cho dữ liệu cũ nếu từng bị nối thêm nhiều hậu tố số.
    while (cursor) {
      var m = cursor.match(/^(.*)_\d{3,10}$/);
      if (!m) break;
      cursor = m[1];
      addOrderIdCandidate(candidates, cursor);
    }
    // Chỉ dùng id đối tác đầy đủ ở cuối, để không cập nhật nhầm dòng dư trong Orders_log.
    addOrderIdCandidate(candidates, partnerOrderId);
  }
  return candidates;
}

function findOrderLogRecordForPartner(sourceOrderId, partnerOrderId, buyerPhone) {
  var candidates = getOrderLogCandidatesForPartner(sourceOrderId, partnerOrderId);
  var phoneNorm = normPhone(buyerPhone || "");
  var sheet = getOrdersSheet();
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;
  var headers = data[0] || [];
  var idCol = headers.indexOf("orderId");
  var phoneCol = headers.indexOf("userPhone");
  if (idCol < 0) return null;

  function findExact(requirePhone) {
    for (var c = 0; c < candidates.length; c++) {
      for (var i = data.length - 1; i >= 1; i--) {
        var rowOrderId = String(data[i][idCol] || "").trim();
        if (rowOrderId !== candidates[c]) continue;
        var rowPhone = phoneCol >= 0 ? normPhone(data[i][phoneCol] || "") : "";
        if (requirePhone && phoneNorm && rowPhone && rowPhone !== phoneNorm) continue;
        return { sheet: sheet, headers: headers, row: i + 1, value: rowToObject(headers, data[i]) };
      }
    }
    return null;
  }

  var exactWithPhone = findExact(true);
  if (exactWithPhone) return exactWithPhone;
  var exactAnyPhone = findExact(false);
  if (exactAnyPhone) return exactAnyPhone;

  for (var i = data.length - 1; i >= 1; i--) {
    var rowOrderId = String(data[i][idCol] || "").trim();
    var rowPhone = phoneCol >= 0 ? normPhone(data[i][phoneCol] || "") : "";
    if (phoneNorm && rowPhone && rowPhone !== phoneNorm) continue;
    if (partnerOrderId && rowOrderId && (partnerOrderId === rowOrderId || partnerOrderId.indexOf(rowOrderId + "_") === 0)) {
      return { sheet: sheet, headers: headers, row: i + 1, value: rowToObject(headers, data[i]) };
    }
  }
  return null;
}

function syncOrderLogStatusFromPartner(sourceOrderId, status, buyerPhone, partnerOrderId) {
  sourceOrderId = String(sourceOrderId || "").trim();
  partnerOrderId = String(partnerOrderId || "").trim();
  var record = findOrderLogRecordForPartner(sourceOrderId, partnerOrderId, buyerPhone);
  if (!record) return { synced: false, reason: "order_log_not_found" };

  var normalizedStatus = normalizePartnerOrderStatus(status);
  var statusCol = record.headers.indexOf("status");
  var updatedCol = record.headers.indexOf("updatedAt");
  if (statusCol >= 0) record.sheet.getRange(record.row, statusCol + 1).setValue(normalizedStatus);
  if (updatedCol >= 0) record.sheet.getRange(record.row, updatedCol + 1).setValue(now());

  var rewardResult = { granted: false };
  if (isDeliveredOrderStatus(normalizedStatus)) {
    var phone = normPhone(buyerPhone || record.value.userPhone || "");
    var reward = Number(record.value.coinReward) || 0;
    rewardResult = grantOrderCoinReward(phone, record.value.orderId, reward, "Thưởng đơn #" + record.value.orderId + " sau khi giao hàng thành công");
  }
  return { synced: statusCol >= 0, orderId: record.value.orderId, status: normalizedStatus, reward: rewardResult };
}

function syncAllDoiTacOrderStatuses(params) {
  params = params || {};
  var table = getSheetObjects(getPartnerOrderSheet());
  var sourceCol = table.headers.indexOf("sourceOrderId");
  var scanned = 0;
  var synced = 0;
  var sourceBackfilled = 0;
  var notFound = [];
  var duplicatePartnerRows = [];

  for (var i = 0; i < table.rows.length; i++) {
    var rowInfo = table.rows[i];
    var order = normalizePartnerOrder(rowInfo.value);
    if (!order.id) continue;
    scanned++;

    var sourceOrderId = order.sourceOrderId || deriveSourceOrderIdFromPartnerOrder(order.id);
    var orderLogRecord = findOrderLogRecordForPartner(sourceOrderId, order.id, order.buyerPhone);
    var correctOrderId = orderLogRecord && orderLogRecord.value ? String(orderLogRecord.value.orderId || "") : sourceOrderId;

    if (!order.sourceOrderId && correctOrderId && sourceCol >= 0) {
      rowInfo.sheet = getPartnerOrderSheet();
      rowInfo.sheet.getRange(rowInfo.row, sourceCol + 1).setValue(correctOrderId);
      sourceBackfilled++;
    }

    if (orderLogRecord) {
      var syncResult = syncOrderLogStatusFromPartner(correctOrderId, order.status, order.buyerPhone, order.id);
      if (syncResult.synced) synced++;
    } else {
      notFound.push({
        partnerOrderId: order.id,
        guessedSourceOrderId: sourceOrderId,
        buyerPhone: order.buyerPhone,
        status: order.status
      });
    }

    if (correctOrderId && order.id && correctOrderId !== order.id) {
      var duplicateWrongRow = findOrderLogRecord(order.id);
      if (duplicateWrongRow) {
        duplicatePartnerRows.push({
          partnerOrderId: order.id,
          correctOrderId: correctOrderId,
          wrongOrdersLogRow: duplicateWrongRow.row
        });
      }
    }
  }

  SpreadsheetApp.flush();
  return {
    status: "ok",
    scanned: scanned,
    synced: synced,
    sourceOrderIdBackfilled: sourceBackfilled,
    notFound: notFound,
    duplicatePartnerRowsInOrdersLog: duplicatePartnerRows,
    message: "Đã đồng bộ lại status từ DoiTac_Orders sang Orders_log. Nếu duplicatePartnerRowsInOrdersLog có dữ liệu, hãy xóa các dòng Orders_log dư đó."
  };
}

function repairDuyenStoreOrderSync() {
  return syncAllDoiTacOrderStatuses({});
}

function saveOrder(phone, order) {
  try {
    Logger.log("🔧 saveOrder START: phone=" + phone + ", order type=" + typeof order);

    // Defensive checks
    if (!phone) {
      Logger.log("❌ Lỗi: phone không hợp lệ");
      return { status: "error", message: "Phone không hợp lệ" };
    }
    if (!order) {
      Logger.log("❌ Lỗi: order undefined");
      return { status: "error", message: "Order undefined" };
    }
    if (!order.id) {
      Logger.log("❌ Lỗi: order.id undefined");
      return { status: "error", message: "Order.id undefined" };
    }
    if (String(order.type || "").toLowerCase() === "partner_order") {
      Logger.log("ℹ️ saveOrder ignored partner_order #" + order.id + " — chỉ cập nhật status, không tạo dòng Orders_log mới");
      return { status: "ignored", message: "partner_order không được ghi thành dòng mới trong Orders_log" };
    }

    Logger.log("🔧 saveOrder START: phone=" + phone + ", orderId=" + order.id);

    var sheet   = getOrdersSheet();
    Logger.log("📋 Sheet lấy được: " + sheet.getName());

    var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn() || ORDERS_HEADERS.length).getValues()[0];
    Logger.log("🔢 Headers count: " + headers.length);

    // ✅ KIỂM TRA DUPLICATE: nếu orderId đã tồn tại thì update, không thêm mới
    var data = sheet.getDataRange().getValues();
    var existingRowIdx = -1;
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] == order.id) {
        existingRowIdx = i + 1; // Row index (1-based)
        break;
      }
    }
    var isNewOrder = existingRowIdx <= 0;

    var ship    = order.ship || {};
    var itemsStr = "";
    var skipShippingForBox = String(order.type || "") === "box" && !isDuyenBoxShippingOrder(order);

    try { itemsStr = JSON.stringify(order.items || []); } catch (e) {}

    var row = [];
    for (var j = 0; j < headers.length; j++) {
      var h = headers[j];
      switch (h) {
        case "orderId":          row.push(order.id       || ""); break;
        case "userPhone":        row.push(normPhone(phone));     break;
        case "date":             row.push(order.date     || ""); break;
        case "type":             row.push(order.type     || "purchase"); break;
        case "items":            row.push(itemsStr);             break;
        case "status":           row.push(order.status   || "Đang xử lý"); break;
        // Daily không tạo Orders_log. Box giao hàng có requiresShipping=true thì vẫn lưu địa chỉ để shop giao.
        case "shipName":         row.push((skipShippingForBox ? "" : (ship.name || ""))); break;
        case "shipPhone":        row.push((skipShippingForBox ? "" : (ship.phone || ""))); break;
        case "shipAddr":         row.push((skipShippingForBox ? "" : (ship.addr || ""))); break;
        case "shipCity":         row.push((skipShippingForBox ? "" : (ship.city || ""))); break;
        case "shipDistrict":     row.push((skipShippingForBox ? "" : (ship.district || ""))); break;
        case "shipWard":         row.push((skipShippingForBox ? "" : (ship.ward || ""))); break;
        case "addressConfirmed": row.push(order.addressConfirmed ? "true" : "false"); break;
        case "coin":             row.push(order.coin     || 0);  break;
        case "coinReward":       row.push(order.coinReward || 0); break;
        case "total":            row.push(order.total    || 0);  break;
        case "note":             row.push(order.note     || ""); break;
        case "createdAt":        row.push(now());                break;
        case "updatedAt":        row.push(now());                break;
        default:                 row.push("");
      }
    }

    Logger.log("📝 Row values count: " + row.length);

    if (existingRowIdx > 0) {
      // ✅ UPDATE: đơn hàng đã tồn tại, cập nhật row hiện có
      // Box cũ không có requiresShipping thì preserve địa chỉ cũ (đã set bởi confirmOrderAddr).
      // Duyên Box giao hàng mới có requiresShipping=true nên dùng địa chỉ vừa gửi từ server/app.
      if (skipShippingForBox) {
        var existingRow = data[existingRowIdx - 1];
        var shipNameIdx = headers.indexOf("shipName");
        var shipPhoneIdx = headers.indexOf("shipPhone");
        var shipAddrIdx = headers.indexOf("shipAddr");
        var shipCityIdx = headers.indexOf("shipCity");
        var shipDistrictIdx = headers.indexOf("shipDistrict");
        var shipWardIdx = headers.indexOf("shipWard");

        if (shipNameIdx >= 0) row[shipNameIdx] = existingRow[shipNameIdx] || "";
        if (shipPhoneIdx >= 0) row[shipPhoneIdx] = existingRow[shipPhoneIdx] || "";
        if (shipAddrIdx >= 0) row[shipAddrIdx] = existingRow[shipAddrIdx] || "";
        if (shipCityIdx >= 0) row[shipCityIdx] = existingRow[shipCityIdx] || "";
        if (shipDistrictIdx >= 0) row[shipDistrictIdx] = existingRow[shipDistrictIdx] || "";
        if (shipWardIdx >= 0) row[shipWardIdx] = existingRow[shipWardIdx] || "";
      }
      sheet.getRange(existingRowIdx, 1, 1, row.length).setValues([row]);
      Logger.log("🔄 saveOrder UPDATE: Cập nhật đơn #" + order.id + " (row " + existingRowIdx + ")");
    } else {
      // ✅ INSERT: đơn hàng mới
      sheet.appendRow(row);
      Logger.log("➕ saveOrder INSERT: Thêm đơn mới #" + order.id);
    }

    var partnerOrderIds = [];
    if (isNewOrder) {
      pushStoreOrderCreatedNotification(normPhone(phone), order);
      partnerOrderIds = syncDuyenStorePartnerOrders(normPhone(phone), order);
      applyProductSaleStats(order);
    }

    SpreadsheetApp.flush();
    Logger.log("💾 saveOrder SUCCESS: Lưu đơn #" + order.id + " cho " + phone);
    return { status: "ok", message: "Đã lưu đơn #" + order.id, created: isNewOrder, partnerOrderIds: partnerOrderIds };

  } catch (err) {
    Logger.log("❌ saveOrder ERROR: " + err.toString());
    return { status: "error", message: err.toString() };
  }
}


// ══════════════════════════════════════════════════════
// XÁC NHẬN ĐỊA CHỈ ĐƠN QUÀ TẶNG
// ══════════════════════════════════════════════════════

function confirmOrderAddress(phone, orderId, ship) {
  var sheet     = getOrdersSheet();
  var data      = sheet.getDataRange().getValues();
  if (data.length < 2) return { status: "error", message: "Sheet trống" };

  var headers   = data[0];
  var phoneNorm = normPhone(phone);
  var orderIdStr = String(orderId);

  var phoneIdx = headers.indexOf("userPhone");
  var orderIdx = headers.indexOf("orderId");

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (normPhone(String(row[phoneIdx])) !== phoneNorm) continue;
    if (String(row[orderIdx])            !== orderIdStr) continue;

    // Tìm thấy — cập nhật ship fields
    var updates = {
      "shipName":         ship.name      || "",
      "shipPhone":        ship.phone     || "",
      "shipAddr":         ship.addr      || "",
      "shipCity":         ship.city      || "",
      "shipDistrict":     ship.district  || "",
      "shipWard":         ship.ward      || "",
      "addressConfirmed": "true",
      "updatedAt":        now()
    };

    for (var k in updates) {
      var ci = headers.indexOf(k);
      if (ci >= 0) sheet.getRange(i + 1, ci + 1).setValue(updates[k]);
    }

    SpreadsheetApp.flush();
    pushNotification(phone, "✅ Đã xác nhận địa chỉ đơn #" + orderId, "Duyên đã ghi nhận địa chỉ giao hàng của bạn. Đơn hàng sẽ được chuẩn bị sớm nhé!", "order");
    return { status: "ok", message: "Đã xác nhận địa chỉ đơn #" + orderId };
  }

  return { status: "not_found", message: "Không tìm thấy đơn #" + orderId + " của SĐT " + phone };
}

// ══════════════════════════════════════════════════════
// doGet_extensions — Hàm mở rộng cho doGet() gốc
//
// CÁCH TÍCH HỢP:
// Thêm 2 dòng này vào ĐẦU khối try{} trong doGet() gốc,
// ngay TRƯỚC dòng: if (action === "login" || action === "get_user") {
//
//   var extResult = doGet_extensions(e, action, callback);
//   if (extResult !== null) return extResult;
//
// ══════════════════════════════════════════════════════

function doGet_extensions(e, action, callback) {
  var result = null;

  // ─────────────────────────────────────────────────────
  // getUser — Sync toàn bộ dữ liệu về App sau khi login
  // App gọi: sheetCall({ action: "getUser", phone: "..." })
  // Trả về: { status, coins, matchStatus, isPaidND, package,
  //           matchedWith, matchPhone, matchScore,
  //           orders: [...], coinHist: [...] }
  // ─────────────────────────────────────────────────────
  if (action === "getUser") {
    var phone = e.parameter.phone;
    if (!phone) {
      result = { status: "error", message: "Thiếu SĐT" };
    } else {
      var found = findUserByPhone(phone);
      if (!found) {
        result = { status: "not_found" };
      } else {
        var u = found.user;

        // Map match_status số → string cho App
        var msMap = { 0: null, 1: "pending", 2: "confirmed", 3: "waiting", 4: "matched", 5: "meeting" };
        var matchStatusStr = msMap[Number(u.match_status)] || null;

        var orders   = String(u.type || "").toLowerCase() === "partner" ? [] : getOrdersByPhone(phone);
        var coinHist = getCoinHistByPhone(phone);

        result = {
          status:      "ok",
          coins:       Number(u.coins) || 0,
          match_status: Number(u.match_status) || 0,
          matchStatus: matchStatusStr,
          userStatus:  u.status || "",
          isPaidND:    isNoiDuyenAdminConfirmed(u),
          package:     u.package      || "",
          matchedWith: u.matchedWith  || "",
          matchPhone:  u.matchPhone   || "",
          matchScore:  u.matchScore   || "",
          orders:      orders,
          coinHist:    coinHist
        };
      }
    }
  }

  // ─────────────────────────────────────────────────────
  // saveOrder — Lưu đơn hàng mới từ App lên Sheet
  // App gọi: sheetCall({ action: "saveOrder", phone, order: {...} })
  // ─────────────────────────────────────────────────────
  else if (action === "saveOrder") {
    var soPhone = e.parameter.phone;
    var soOrder = {};
    var soParseErr = null;
    try { soOrder = JSON.parse(e.parameter.order || "{}"); } catch (err) {
      soParseErr = err.toString();
      Logger.log("❌ saveOrder doGet: JSON.parse thất bại — raw=" + String(e.parameter.order).slice(0, 300) + " err=" + soParseErr);
    }

    if (soParseErr) {
      result = { status: "error", message: "JSON parse thất bại: " + soParseErr };
    } else if (!soPhone || !soOrder.id) {
      result = { status: "error", message: "Thiếu phone hoặc order.id" };
    } else {
      result = saveOrder(soPhone, soOrder);
    }
  }

  // ─────────────────────────────────────────────────────
  // confirmOrderAddr — Xác nhận địa chỉ đơn quà tặng
  // App gọi: sheetCall({ action: "confirmOrderAddr", phone, orderId, ship: {...} })
  // ─────────────────────────────────────────────────────
  else if (action === "confirmOrderAddr") {
    var caPhone   = e.parameter.phone;
    var caOrderId = e.parameter.orderId;
    var caShip    = {};
    try { caShip = JSON.parse(e.parameter.ship || "{}"); } catch (err) {}

    if (!caPhone || !caOrderId) {
      result = { status: "error", message: "Thiếu phone hoặc orderId" };
    } else {
      result = confirmOrderAddress(caPhone, caOrderId, caShip);
    }
  }

  // ─────────────────────────────────────────────────────
  // save_checkin — Điểm danh hàng ngày từ App
  // App gọi: sheetCall({ action: "save_checkin", phone, coin: 1 })
  // ─────────────────────────────────────────────────────
  else if (action === "save_checkin") {
    var ciPhone = normPhone(e.parameter.phone || "");
    var ciAmount = Number(e.parameter.coin) || 1;
    var ciUser = ciPhone ? findUserByPhone(ciPhone) : null;
    var ciOldBal = ciUser ? (Number(ciUser.user.coins) || 0) : 0;
    var ciNewBal = ciOldBal + ciAmount;
    // Cập nhật số dư trong KhachHang_data
    if (ciUser) updateUser(ciPhone, { coins: ciNewBal });
    logTransaction(ciPhone, "earn", ciAmount, ciNewBal, "Điểm danh hàng ngày", "app");
    pushNotification(ciPhone, "📅 Điểm danh thành công!", "Bạn đã điểm danh hôm nay và nhận được +" + ciAmount + " Duyên Coin. Tích lũy mỗi ngày để mở những phần quà đặc biệt! 🎁", "checkin");
    result = { status: "ok", balanceAfter: ciNewBal };
  }

  // Trả null → doGet() gốc tiếp tục xử lý các action cũ
  if (result === null) return null;

  if (callback) {
    return ContentService
      .createTextOutput(callback + "(" + JSON.stringify(result) + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// ══════════════════════════════════════════════════════
// ĐỐI TÁC / SẢN PHẨM — tự chứa đầy đủ các hàm dt_* mà script v5 chỉ gọi tên
// ══════════════════════════════════════════════════════

function parseJsonValue(value, fallback) {
  if (value && typeof value === "object") return value;
  try { return JSON.parse(String(value || "")); } catch (err) { return fallback; }
}

var STORE_PRODUCT_CATEGORIES = ["Làm đẹp", "Thời trang", "Sức khỏe", "Quà tặng", "Phụ kiện", "Nước hoa"];
var PARTNER_ORDER_STATUSES = ["Đang chuẩn bị", "Đang giao hàng", "Giao hàng thành công"];

function normalizeStringList(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    var arr = [];
    for (var i = 0; i < value.length; i++) {
      var item = String(value[i] || "").trim();
      if (item && arr.indexOf(item) === -1) arr.push(item);
    }
    return arr;
  }
  var parsed = parseJsonValue(value, null);
  if (Array.isArray(parsed)) return normalizeStringList(parsed);
  return String(value || "")
    .split(/[\n,|]/)
    .map(function (v) { return String(v || "").trim(); })
    .filter(function (v, idx, arr) { return !!v && arr.indexOf(v) === idx; });
}

function normalizeProductVariants(value) {
  var list = parseJsonValue(value, value);
  if (!Array.isArray(list)) list = [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var raw = list[i] || {};
    var color = String(raw.color || raw.mau || raw.mauSac || "").trim();
    var size = String(raw.size || raw.kichCo || raw.kichco || "").trim();
    var price = Number(raw.price || raw.gia || raw.giaBan) || 0;
    var qty = Number(raw.qty || raw.quantity || raw.soLuong) || 0;
    if (!color && !size && price <= 0 && qty <= 0) continue;
    out.push({ color: color, size: size, price: price, qty: qty });
  }
  return out;
}

function summarizeProductVariants(variants, fallbackPrice, fallbackQty) {
  variants = normalizeProductVariants(variants);
  var prices = [], colors = [], sizes = [], qty = 0;
  for (var i = 0; i < variants.length; i++) {
    var v = variants[i] || {};
    if (Number(v.price) > 0) prices.push(Number(v.price));
    if (v.color && colors.indexOf(v.color) === -1) colors.push(v.color);
    if (v.size && sizes.indexOf(v.size) === -1) sizes.push(v.size);
    qty += Number(v.qty) || 0;
  }
  var basePrice = Number(fallbackPrice) || 0;
  var baseQty = Number(fallbackQty) || 0;
  return {
    variants: variants,
    colors: colors,
    sizes: sizes,
    priceMin: prices.length ? Math.min.apply(null, prices) : basePrice,
    priceMax: prices.length ? Math.max.apply(null, prices) : basePrice,
    qty: variants.length ? qty : baseQty
  };
}

function normalizePartnerOrderStatus(status) {
  var raw = String(status || "").trim();
  if (!raw) return "Đang chuẩn bị";
  var lower = raw.toLowerCase();
  if (lower.indexOf("giao hàng thành công") >= 0 || lower.indexOf("giao hang thanh cong") >= 0 || lower.indexOf("hoàn thành") >= 0 || lower.indexOf("hoan thanh") >= 0 || lower.indexOf("delivered") >= 0) return "Giao hàng thành công";
  if (lower.indexOf("đang giao") >= 0 || lower.indexOf("dang giao") >= 0 || lower.indexOf("shipping") >= 0) return "Đang giao hàng";
  if (lower.indexOf("chuẩn bị") >= 0 || lower.indexOf("chuan bi") >= 0 || lower.indexOf("xử lý") >= 0 || lower.indexOf("xu ly") >= 0 || lower.indexOf("processing") >= 0) return "Đang chuẩn bị";
  if (PARTNER_ORDER_STATUSES.indexOf(raw) >= 0) return raw;
  return raw;
}

function normalizeImageList(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map(function (v) { return String(v || "").trim(); }).filter(function (v) { return !!v; });
  }
  var raw = String(value || "").trim();
  if (!raw) return [];
  var parsed = parseJsonValue(raw, null);
  if (Array.isArray(parsed)) return normalizeImageList(parsed);
  if (parsed && typeof parsed === "object") {
    if (parsed.url) return normalizeImageList([parsed.url]);
    if (parsed.src) return normalizeImageList([parsed.src]);
  }
  if (raw.indexOf("\n") >= 0) return normalizeImageList(raw.split(/\r?\n/));
  if (raw.indexOf(",") >= 0 && raw.indexOf("data:image/") !== 0) return normalizeImageList(raw.split(","));
  return [raw];
}

function getSheetObjects(sheet) {
  var data = sheet.getDataRange().getValues();
  var headers = data[0] || [];
  var out = [];
  for (var i = 1; i < data.length; i++) out.push({ row: i + 1, value: rowToObject(headers, data[i]) });
  return { headers: headers, rows: out };
}

function normalizeProduct(product) {
  var p = {};
  for (var key in product) p[key] = product[key];
  p.id = String(p.id || p.productId || "");
  p.shopPhone = normPhone(p.shopPhone || "");
  p.price = Number(p.price) || 0;
  p.orig = Number(p.orig || p.originalPrice || p.price) || p.price;
  p.qty = Number(p.qty) || 0;
  p.rating = Number(p.rating) || 0;
  p.ratingCount = Number(p.ratingCount) || 0;
  p.sold = Number(p.sold) || 0;
  p.images = normalizeImageList(p.images);
  p.variants = normalizeProductVariants(p.variants);
  var variantSummary = summarizeProductVariants(p.variants, p.price, p.qty);
  p.colors = normalizeStringList(p.colors);
  p.sizes = normalizeStringList(p.sizes);
  if (!p.colors.length) p.colors = variantSummary.colors;
  if (!p.sizes.length) p.sizes = variantSummary.sizes;
  p.priceMin = Number(variantSummary.priceMin) || p.price;
  p.priceMax = Number(variantSummary.priceMax) || p.priceMin || p.price;
  if (!p.price && p.priceMin) p.price = p.priceMin;
  p.img = p.img || storeCategoryEmoji(p.cat || p.shopCat || p.name);
  p.tag = p.tag || (p.sold > 20 ? "Hot" : "Mới");
  p.shop = p.shop || p.shopName || "";
  p.coinBack = Number(p.coinBack) || Math.max(1, Math.round((p.price * 0.05) / 1000));
  return p;
}

function findProductRecord(productId) {
  var table = getSheetObjects(getProductSheet());
  for (var i = table.rows.length - 1; i >= 0; i--) {
    if (String(table.rows[i].value.id || "") === String(productId || "")) return { sheet: getProductSheet(), headers: table.headers, row: table.rows[i].row, product: normalizeProduct(table.rows[i].value) };
  }
  return null;
}

function dt_addProduct(params) {
  params = params || {};
  var phone = normPhone(params.shopPhone || params.phone || "");
  if (!phone || !String(params.name || "").trim()) return { status: "error", message: "Thiếu SĐT shop hoặc tên sản phẩm" };
  var productId = String(params.id || params.productId || ("PRD" + Date.now() + Math.floor(Math.random() * 1000)));
  if (findProductRecord(productId)) return dt_updateProduct(params);
  var variants = normalizeProductVariants(params.variants);
  var variantSummary = summarizeProductVariants(variants, params.price, params.qty);
  var paramColors = normalizeStringList(params.colors);
  var paramSizes = normalizeStringList(params.sizes);
  var category = params.cat || params.category || STORE_PRODUCT_CATEGORIES[0];
  var values = {
    id: productId, shopPhone: phone, shopName: params.shopName || "", shopCat: params.shopCat || "",
    name: String(params.name || "").trim(),
    price: Number(params.price) || Number(variantSummary.priceMin) || 0,
    qty: variants.length ? Number(variantSummary.qty) || 0 : Number(params.qty) || 0,
    cat: category, desc: params.desc || params.description || "",
    images: prepareProductImagesForStorage(params.images, productId),
    colors: paramColors.length ? paramColors : variantSummary.colors,
    sizes: paramSizes.length ? paramSizes : variantSummary.sizes,
    variants: variants,
    status: params.status || "active", rating: Number(params.rating) || 0,
    ratingCount: Number(params.ratingCount) || 0, sold: Number(params.sold) || 0,
    createdAt: now(), updatedAt: now()
  };
  appendObjectRow(getProductSheet(), values);
  SpreadsheetApp.flush();
  return { status: "ok", productId: productId, product: normalizeProduct(values) };
}

function dt_updateProduct(params) {
  params = params || {};
  var productId = params.id || params.productId;
  var record = findProductRecord(productId);
  if (!record) return { status: "error", message: "Không tìm thấy sản phẩm" };
  var requester = normPhone(params.shopPhone || params.phone || "");
  if (requester && requester !== record.product.shopPhone) return { status: "error", message: "Không có quyền sửa sản phẩm" };
  var allowed = { shopName: true, shopCat: true, name: true, price: true, qty: true, cat: true, category: true, desc: true, images: true, colors: true, sizes: true, variants: true, status: true };
  for (var key in params) {
    if (!allowed[key]) continue;
    var sheetKey = key === "category" ? "cat" : key;
    var col = record.headers.indexOf(sheetKey);
    if (col < 0) continue;
    var value = params[key];
    if (key === "images") value = JSON.stringify(prepareProductImagesForStorage(value, productId));
    else if (key === "variants") value = JSON.stringify(normalizeProductVariants(value));
    else if (key === "colors" || key === "sizes") value = JSON.stringify(normalizeStringList(value));
    else if (value && typeof value === "object") value = JSON.stringify(value);
    record.sheet.getRange(record.row, col + 1).setValue(value);
  }
  var updatedCol = record.headers.indexOf("updatedAt");
  if (updatedCol >= 0) record.sheet.getRange(record.row, updatedCol + 1).setValue(now());
  SpreadsheetApp.flush();
  return { status: "ok", productId: String(productId) };
}

function dt_deleteProduct(params) {
  params = params || {};
  params.status = "deleted";
  return dt_updateProduct(params);
}

function dt_getProducts(params) {
  params = params || {};
  var rows = getSheetObjects(getProductSheet()).rows;
  var products = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var p = normalizeProduct(rows[i].value);
    if (String(p.status || "active").toLowerCase() === "deleted") continue;
    products.push(p);
  }
  var limit = Math.max(0, Number(params.limit) || 0);
  if (limit) products = products.slice(0, limit);
  return { status: "ok", products: products };
}

function dt_getShopProducts(params) {
  params = params || {};
  var phone = normPhone(params.shopPhone || params.phone || "");
  var all = dt_getProducts(params).products;
  return { status: "ok", products: all.filter(function (p) { return !phone || p.shopPhone === phone; }) };
}

function normalizePartnerOrder(order) {
  var o = {};
  for (var key in order) o[key] = order[key];
  o.id = String(o.id || o.orderId || "");
  o.sourceOrderId = String(o.sourceOrderId || "");
  o.buyerPhone = normPhone(o.buyerPhone || o.phone || "");
  o.buyerName = o.buyerName || "";
  o.buyerShipPhone = normPhone(o.buyerShipPhone || "");
  o.ship = parseJsonValue(o.ship, {});
  o.buyerAddr = o.buyerAddr || o.ship.addr || "";
  o.buyerCity = o.buyerCity || o.ship.city || "";
  o.buyerDistrict = o.buyerDistrict || o.ship.district || "";
  o.buyerWard = o.buyerWard || o.ship.ward || "";
  if (!o.buyerName && o.ship.name) o.buyerName = o.ship.name;
  if (!o.buyerShipPhone && o.ship.phone) o.buyerShipPhone = normPhone(o.ship.phone);
  o.shopPhone = normPhone(o.shopPhone || "");
  o.shopName = o.shopName || "";
  o.total = Number(o.total) || 0;
  o.items = parseJsonValue(o.items, []);
  o.status = normalizePartnerOrderStatus(o.status || "Đang chuẩn bị");
  o.boxType = o.boxType || "";
  o.boxMood = o.boxMood || "";
  o.shopCoin = Number(o.shopCoin) || 0;
  o.shopVnd = Number(o.shopVnd) || 0;
  o.payoutStatus = o.payoutStatus || "";
  o.payoutNote = o.payoutNote || "";
  o.aiMessage = o.aiMessage || "";
  return o;
}

function dt_placeOrder(params) {
  params = params || {};
  var values = normalizePartnerOrder(params);
  values.id = values.id || ("DTP" + Date.now() + Math.floor(Math.random() * 1000));
  if (!values.buyerPhone || !values.shopPhone) return { status: "error", message: "Thiếu người mua hoặc shop" };
  values.status = normalizePartnerOrderStatus(values.status || "Đang chuẩn bị");
  values.createdAt = now(); values.updatedAt = now();
  appendObjectRow(getPartnerOrderSheet(), values);
  pushNotification(values.shopPhone, "🛒 Có đơn hàng mới", "Đơn #" + values.id + " từ " + values.buyerPhone, "order");
  return { status: "ok", orderId: values.id };
}

function findPartnerOrder(orderId) {
  var table = getSheetObjects(getPartnerOrderSheet());
  for (var i = table.rows.length - 1; i >= 0; i--) if (String(table.rows[i].value.id || "") === String(orderId || "")) return { sheet: getPartnerOrderSheet(), headers: table.headers, row: table.rows[i].row, order: normalizePartnerOrder(table.rows[i].value) };
  return null;
}

function dt_updateOrderStatus(params) {
  params = params || {};
  var record = findPartnerOrder(params.id || params.orderId);
  if (!record) return { status: "error", message: "Không tìm thấy đơn đối tác" };
  var requester = normPhone(params.shopPhone || "");
  if (requester && requester !== record.order.shopPhone) return { status: "error", message: "Không có quyền cập nhật đơn" };
  var nextStatus = normalizePartnerOrderStatus(params.status || record.order.status);
  var statusCol = record.headers.indexOf("status"), updatedCol = record.headers.indexOf("updatedAt");
  if (statusCol >= 0) record.sheet.getRange(record.row, statusCol + 1).setValue(nextStatus);
  if (updatedCol >= 0) record.sheet.getRange(record.row, updatedCol + 1).setValue(now());
  var deliveredCol = record.headers.indexOf("deliveredAt");
  if (isDeliveredOrderStatus(nextStatus) && deliveredCol >= 0) record.sheet.getRange(record.row, deliveredCol + 1).setValue(now());
  var partnerSourceOrderId = record.order.sourceOrderId || deriveSourceOrderIdFromPartnerOrder(record.order.id);
  var sourceCol = record.headers.indexOf("sourceOrderId");
  if (!record.order.sourceOrderId && partnerSourceOrderId && sourceCol >= 0) record.sheet.getRange(record.row, sourceCol + 1).setValue(partnerSourceOrderId);
  var syncResult = syncOrderLogStatusFromPartner(partnerSourceOrderId, nextStatus, record.order.buyerPhone, record.order.id);
  var rewardAtCol = record.headers.indexOf("coinRewardedAt");
  if (syncResult.reward && syncResult.reward.granted && rewardAtCol >= 0) record.sheet.getRange(record.row, rewardAtCol + 1).setValue(now());
  var shopReward = { granted: false };
  if (isDeliveredOrderStatus(nextStatus) && record.order.boxType) {
    record.order.status = nextStatus;
    record.order.sourceOrderId = partnerSourceOrderId;
    shopReward = grantDuyenBoxShopCoin(record.order);
    if (shopReward.granted && rewardAtCol >= 0) record.sheet.getRange(record.row, rewardAtCol + 1).setValue(now());
    var payoutStatusCol = record.headers.indexOf("payoutStatus");
    if (payoutStatusCol >= 0) record.sheet.getRange(record.row, payoutStatusCol + 1).setValue(shopReward.granted ? "Đã cộng coin shop" : "Chờ đối soát");
  }
  SpreadsheetApp.flush();
  pushNotification(record.order.buyerPhone, "📦 Cập nhật đơn #" + (syncResult.orderId || partnerSourceOrderId || record.order.id), "Trạng thái: " + nextStatus, "order");
  return { status: "ok", orderId: record.order.id, sourceOrderId: syncResult.orderId || partnerSourceOrderId, syncedOrderLog: syncResult, shopReward: shopReward };
}

function dt_getBuyerOrders(params) {
  var phone = normPhone((params || {}).buyerPhone || (params || {}).phone || "");
  var rows = getSheetObjects(getPartnerOrderSheet()).rows.map(function (r) { return normalizePartnerOrder(r.value); });
  return { status: "ok", orders: rows.filter(function (o) { return !phone || o.buyerPhone === phone; }).reverse() };
}

function dt_getPartnerOrders(params) {
  var phone = normPhone((params || {}).shopPhone || (params || {}).phone || "");
  var rows = getSheetObjects(getPartnerOrderSheet()).rows.map(function (r) { return normalizePartnerOrder(r.value); });
  return { status: "ok", orders: rows.filter(function (o) { return !phone || o.shopPhone === phone; }).reverse() };
}

function dt_rateProduct(params) {
  params = params || {};
  var rating = Math.max(1, Math.min(5, Number(params.rating) || 0));
  var record = findProductRecord(params.id || params.productId);
  if (!record || !rating) return { status: "error", message: "Sản phẩm hoặc đánh giá không hợp lệ" };
  var count = Number(record.product.ratingCount) || 0;
  var average = Number(record.product.rating) || 0;
  var nextCount = count + 1;
  var nextAverage = Math.round(((average * count + rating) / nextCount) * 100) / 100;
  var ratingCol = record.headers.indexOf("rating"), countCol = record.headers.indexOf("ratingCount");
  if (ratingCol >= 0) record.sheet.getRange(record.row, ratingCol + 1).setValue(nextAverage);
  if (countCol >= 0) record.sheet.getRange(record.row, countCol + 1).setValue(nextCount);
  return { status: "ok", rating: nextAverage, ratingCount: nextCount };
}

function dt_getShopStats(params) {
  var phone = normPhone((params || {}).shopPhone || (params || {}).phone || "");
  var products = dt_getShopProducts({ shopPhone: phone }).products;
  var orders = dt_getPartnerOrders({ shopPhone: phone }).orders;
  var revenue = 0;
  for (var i = 0; i < orders.length; i++) if (isDeliveredOrderStatus(orders[i].status)) revenue += Number(orders[i].total) || 0;
  return { status: "ok", stats: { products: products.length, orders: orders.length, revenue: revenue } };
}

function dt_getPartnerProfile(params) {
  var found = findPartnerByPhone((params || {}).shopPhone || (params || {}).phone || "");
  if (!found) return { status: "not_found" };
  var profile = {};
  for (var key in found.user) if (key !== "pinHash" && key !== "pinSalt") profile[key] = found.user[key];
  return { status: "ok", profile: profile };
}

function dt_updatePartnerProfile(params) {
  params = params || {};
  var phone = normPhone(params.shopPhone || params.phone || "");
  if (!phone) return { status: "error", message: "Thiếu SĐT đối tác" };
  params.phone = phone;
  return registerPartner(params);
}

// ══════════════════════════════════════════════════════
// MATCH ACTIONS — các hàm này bị gọi nhưng thiếu trong script v5 gốc
// ══════════════════════════════════════════════════════

function findMatchRow(matchCode, phone) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("GhepDoi_Data");
  if (!sheet) return null;
  var data = sheet.getDataRange().getValues();
  var phoneNorm = normPhone(phone);
  for (var i = data.length - 1; i >= 1; i--) {
    if (String(data[i][1] || "") !== String(matchCode || "")) continue;
    var malePhone = normPhone(String(data[i][2] || ""));
    var femalePhone = normPhone(String(data[i][7] || ""));
    if (phoneNorm !== malePhone && phoneNorm !== femalePhone) continue;
    return { sheet: sheet, row: i + 1, values: data[i], isMale: phoneNorm === malePhone, malePhone: malePhone, femalePhone: femalePhone };
  }
  return null;
}

function handleMatchConfirm(phone, matchCode, decision) {
  var found = findMatchRow(matchCode, phone);
  if (!found) return { status: "error", message: "Không tìm thấy hồ sơ ghép đôi" };
  var normalizedDecision = String(decision || "").toLowerCase();
  var confirmCol = found.isMale ? 16 : 17; // P/Q
  var otherConfirmCol = found.isMale ? 17 : 16;
  var displayValue = normalizedDecision === "ok" ? "Đồng ý" : "Từ chối";
  found.sheet.getRange(found.row, confirmCol).setValue(displayValue);

  if (normalizedDecision !== "ok") {
    found.sheet.getRange(found.row, 15).setValue("Có người từ chối — cần ghép lại");
    updateUser(phone, { match_status: 2, matchedWith: "", matchPhone: "", matchScore: "" });
    pushNotification(phone, "Đã ghi nhận phản hồi", "Duyên sẽ tiếp tục tìm người phù hợp khác cho bạn.", "match");
    SpreadsheetApp.flush();
    return { status: "ok", result: "rejected" };
  }

  var otherValue = String(found.sheet.getRange(found.row, otherConfirmCol).getValue() || "");
  if (otherValue.indexOf("Đồng ý") !== -1) {
    var row = found.sheet.getRange(found.row, 1, 1, Math.max(found.sheet.getLastColumn(), 23)).getValues()[0];
    var maleName = String(row[3] || ""), femaleName = String(row[8] || ""), score = String(row[12] || "");
    found.sheet.getRange(found.row, 15).setValue("Cả 2 đồng ý — chờ thanh toán 50%");
    updateUser(found.malePhone, { match_status: 4, matchedWith: femaleName, matchPhone: found.femalePhone, matchScore: score });
    updateUser(found.femalePhone, { match_status: 4, matchedWith: maleName, matchPhone: found.malePhone, matchScore: score });
    pushNotification(found.malePhone, "💕 Cả hai đã đồng ý!", "Vui lòng hoàn tất bước xác nhận thanh toán để chốt lịch hẹn.", "match");
    pushNotification(found.femalePhone, "💕 Cả hai đã đồng ý!", "Vui lòng hoàn tất bước xác nhận thanh toán để chốt lịch hẹn.", "match");
    SpreadsheetApp.flush();
    return { status: "ok", result: "both_agreed" };
  }

  found.sheet.getRange(found.row, 15).setValue("Một bên đã đồng ý — chờ phản hồi");
  SpreadsheetApp.flush();
  return { status: "ok", result: "waiting" };
}

function handleMatchPayRequest(phone, matchCode) {
  var found = findMatchRow(matchCode, phone);
  if (!found) return { status: "error", message: "Không tìm thấy hồ sơ ghép đôi" };
  var paymentCol = found.isMale ? 18 : 19; // R/S
  var current = String(found.sheet.getRange(found.row, paymentCol).getValue() || "");
  if (current.indexOf("Đã TT") !== -1) return { status: "ok", result: "already_confirmed" };
  found.sheet.getRange(found.row, paymentCol).setValue("pending");
  found.sheet.getRange(found.row, 15).setValue("Đã báo thanh toán — chờ admin xác nhận");
  SpreadsheetApp.flush();
  pushNotification(phone, "✅ Đã ghi nhận báo thanh toán", "Admin sẽ kiểm tra và xác nhận để chốt lịch hẹn.", "match");
  return { status: "ok", result: "pending" };
}

// ══════════════════════════════════════════════════════
// onEdit — Admin sửa Sheet → code tự xử lý
// KhachHang_data: đổi status → set match_status=2
// TopupRequest_log: đổi status → cộng coin
// ══════════════════════════════════════════════════════

function onEdit(e) {
  try {
    var sheet = e.range.getSheet();
    var name = sheet.getName();
    var row = e.range.getRow();
    var col = e.range.getColumn();
    var val = String(e.range.getValue()).trim();
    if (row <= 1) return;

    var h = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

    // ── KhachHang_data: status → "Đã thanh toán" → match_status=2 + cộng coin + thông báo ──
    if (name === "KhachHang_data" && col === h.indexOf("status") + 1) {
      if (val.indexOf("thanh toán") !== -1 || val.indexOf("Thanh Toán") !== -1 || val.indexOf("Thanh toán") !== -1) {
        var msC = h.indexOf("match_status") + 1;
        var phC = h.indexOf("phone") + 1;
        var pkC = h.indexOf("package") + 1;
        var coC = h.indexOf("coins") + 1;
        var paidC = h.indexOf("isPaidND") + 1;
        var phoneKH = String(sheet.getRange(row, phC).getValue()).trim();

        if (msC > 0 && Number(sheet.getRange(row, msC).getValue()) < 2) {
          sheet.getRange(row, msC).setValue(2);
          if (paidC > 0) sheet.getRange(row, paidC).setValue("true");

          // Cộng coin theo gói
          var pkgKH = String(sheet.getRange(row, pkC).getValue()).trim();
          var bonusKH = packageToCoins(pkgKH);
          if (bonusKH > 0 && phoneKH && coC > 0) {
            var oldC = Number(sheet.getRange(row, coC).getValue()) || 0;
            var newC = oldC + bonusKH;
            sheet.getRange(row, coC).setValue(newC);
            logTransaction(phoneKH, "earn", bonusKH, newC, "Thanh toán gói " + normalizePackage(pkgKH), "admin");
            pushNotification(phoneKH, "💳 Thanh toán thành công!", "Bạn đã đăng ký gói " + normalizePackage(pkgKH) + " thành công, được Duyên cộng +" + bonusKH + " coin vào ví. Vào Duyên Box xem quà tặng ngay nhé! 🎁", "payment");
          } else if (phoneKH) {
            pushNotification(phoneKH, "✅ Thanh toán đã được xác nhận", "Gói " + normalizePackage(pkgKH) + " đã kích hoạt. Chuyên viên sẽ bắt đầu tìm người hợp mệnh cho bạn.", "payment");
          }
        }
      }
    }

    // ── KhachHang_data: admin đổi match_status (3/4/5) → thông báo hành trình ──
    if (name === "KhachHang_data" && col === h.indexOf("match_status") + 1) {
      var newMS = Number(val) || 0;
      var phMS = String(sheet.getRange(row, h.indexOf("phone") + 1).getValue()).trim();
      if (phMS) {
        if (newMS === 3) pushNotification(phMS, "🔍 Đang sàng lọc hồ sơ", "Chuyên viên Tử Vi đang tìm người hợp mệnh nhất cho bạn. Sẽ thông báo ngay khi có kết quả!", "match");
        else if (newMS === 4) pushNotification(phMS, "💕 Duyên đã tìm thấy người phù hợp!", "Có 1 ứng viên độ hợp >85% đang chờ bạn. Xem thông tin chi tiết trong Hành Trình Nối Duyên ngay!", "match");
        else if (newMS === 5) pushNotification(phMS, "📅 Đã chốt lịch hẹn!", "Buổi hẹn hò đã được sắp xếp. Kiểm tra thời gian và địa điểm trong app nhé!", "match");
      }
    }

    // ── TopupRequest_log: status → "Đã duyệt" → cộng coin + thông báo ──
    if (name === "TopupRequest_log" && col === h.indexOf("status") + 1 && val === "Đã duyệt") {
      var pC = h.indexOf("phone");
      if (pC < 0) pC = h.indexOf("userPhone");
      var aC = h.indexOf("coins");
      if (aC < 0) aC = h.indexOf("amount");

      if (pC >= 0 && aC >= 0) {
        var aaC = h.indexOf("approvedAt");
        if (aaC >= 0 && String(sheet.getRange(row, aaC + 1).getValue() || "").trim()) return;
        var phone = String(sheet.getRange(row, pC + 1).getValue()).trim();
        var amount = Number(sheet.getRange(row, aC + 1).getValue()) || 0;
        if (!phone && h.indexOf("userPhone") >= 0) phone = String(sheet.getRange(row, h.indexOf("userPhone") + 1).getValue()).trim();
        if (!amount && h.indexOf("amount") >= 0) amount = Number(sheet.getRange(row, h.indexOf("amount") + 1).getValue()) || 0;
        var bC = h.indexOf("bonus");
        if (bC >= 0) amount += Number(sheet.getRange(row, bC + 1).getValue()) || 0;
        if (aaC >= 0) sheet.getRange(row, aaC + 1).setValue(now());

        if (phone && amount > 0) {
          var u = findUserByPhone(phone);
          if (u) {
            var nb = (Number(u.user.coins) || 0) + amount;
            updateUser(phone, { coins: nb });
            logTransaction(phone, "earn", amount, nb, "Nạp coin (admin duyệt)", "admin");
            pushNotification(phone, "💰 Nạp coin thành công!", "Bạn đã nạp +" + amount + " coin vào ví. Vào Duyên Box đang có nhiều phần quà hấp dẫn lắm nè! 🎁", "topup");
          }
        }
      }
    }

    // ── GhepDoi_Data: Admin tick "Nam Dat TT 50%" / "Nu Da TT 50%" → check ca 2 da TT → set ms=5 ──
    if (name === "GhepDoi_Data" && (col === 18 || col === 19)) {
      var okNam = "Nam \u0110\u00e3 TT 50%";
      var okNu  = "N\u1eef \u0110\u00e3 TT 50%";
      if (val === okNam || val === okNu) {
        var gdRow2 = sheet.getRange(row, 1, 1, 25).getValues()[0];
        var namPaid2 = String(gdRow2[17]); // R
        var nuPaid2  = String(gdRow2[18]); // S
        var namDone  = (namPaid2 === okNam);
        var nuDone   = (nuPaid2  === okNu);
        var gdCode   = String(gdRow2[1]);
        var gdPNam   = normPhone(String(gdRow2[2]));
        var gdPNu    = normPhone(String(gdRow2[7]));
        var gdTNam   = String(gdRow2[3]);
        var gdTNu    = String(gdRow2[8]);
        var gdCafe2  = String(gdRow2[19]);
        var gdAddr2  = String(gdRow2[20]);
        var gdMeet2  = String(gdRow2[22]);
        var gdScore2 = String(gdRow2[12]);

        if (namDone && nuDone) {
          // Ca 2 da TT → set match_status = 5
          updateUser(gdPNam, { match_status: 5, matchedWith: gdTNu,  matchPhone: gdPNu,  matchScore: gdScore2 });
          updateUser(gdPNu,  { match_status: 5, matchedWith: gdTNam, matchPhone: gdPNam, matchScore: gdScore2 });
          sheet.getRange(row, 15).setValue("Cả 2 đã TT — Hẹn đã xác nhận");
          sheet.getRange(row, 25).setValue(new Date().toLocaleString("vi-VN"));
          pushNotification(gdPNam, "🎊 Buổi hẹn đã được xác nhận!", "☕ " + gdCafe2 + " | 📍 " + gdAddr2 + " | ⏰ " + gdMeet2 + " | Đối phương: " + gdTNu, "match");
          pushNotification(gdPNu,  "🎊 Buổi hẹn đã được xác nhận!", "☕ " + gdCafe2 + " | 📍 " + gdAddr2 + " | ⏰ " + gdMeet2 + " | Đối phương: " + gdTNam, "match");
          SpreadsheetApp.flush();
          Logger.log("[" + gdCode + "] Ca 2 da TT → match_status=5");
        } else {
          // Chi 1 ben
          sheet.getRange(row, 15).setValue("⏳ 1 bên đã TT — chờ bên còn lại");
          var paidPN = (col === 18) ? gdPNam : gdPNu;
          pushNotification(paidPN, "✅ Đã xác nhận thanh toán", "Đang chờ đối phương hoàn tất để chốt lịch hẹn.", "match");
          SpreadsheetApp.flush();
        }
      }
    }

    // ── Orders_log: admin đổi status đơn hàng → thông báo hành trình đơn ──
    if (name === "Orders_log" && col === h.indexOf("status") + 1) {
      var orderPhone = h.indexOf("userPhone");
      var orderIdCol = h.indexOf("orderId");
      var orderTypeCol = h.indexOf("type");
      if (orderPhone >= 0 && orderIdCol >= 0) {
        var oPhone = String(sheet.getRange(row, orderPhone + 1).getValue()).trim();
        var oId = String(sheet.getRange(row, orderIdCol + 1).getValue()).trim();
        var oType = orderTypeCol >= 0 ? String(sheet.getRange(row, orderTypeCol + 1).getValue()).trim() : "purchase";
        var oTypeLabel = oType === "box" ? "Duyên Box" : oType === "redeem" ? "Đổi quà" : "Đơn hàng";
        if (oPhone) {
          // Coin thưởng chỉ cộng sau khi admin xác nhận giao hàng thành công, và chỉ cộng một lần.
          if (isDeliveredOrderStatus(val)) {
            var rewardCol = h.indexOf("coinReward");
            var reward = rewardCol >= 0 ? Number(sheet.getRange(row, rewardCol + 1).getValue()) || 0 : 0;
            grantOrderCoinReward(oPhone, oId, reward, "Thưởng đơn #" + oId + " sau khi giao hàng thành công");
          }
          var statusMsgMap = {
            "Đang xử lý":    { title: "📦 " + oTypeLabel + " #" + oId + " đang xử lý",  msg: "Đơn hàng của bạn đang được xử lý. Duyên sẽ thông báo ngay khi chuẩn bị xong!" },
            "Đang chuẩn bị": { title: "🎁 " + oTypeLabel + " #" + oId + " đang chuẩn bị", msg: "Chúng mình đang đóng gói quà cho bạn cẩn thận. Sắp giao hàng rồi nhé!" },
            "Đang giao":     { title: "🚚 " + oTypeLabel + " #" + oId + " đang giao",    msg: "Đơn hàng đang trên đường đến với bạn. Chuẩn bị đón nhận nhé! 🎉" },
            "Hoàn thành":    { title: "✅ " + oTypeLabel + " #" + oId + " hoàn thành",   msg: "Đơn hàng đã giao thành công! Cảm ơn bạn đã tin tưởng Duyên 💕" },
            "Đã huỷ":        { title: "❌ " + oTypeLabel + " #" + oId + " đã huỷ",       msg: "Đơn hàng đã bị huỷ. Nếu cần hỗ trợ, hãy liên hệ Duyên nhé!" }
          };
          var sMsg = statusMsgMap[val];
          if (sMsg) {
            pushNotification(oPhone, sMsg.title, sMsg.msg, "order");
          } else {
            pushNotification(oPhone, "📦 Cập nhật " + oTypeLabel + " #" + oId, "Trạng thái đơn hàng đã cập nhật: " + val, "order");
          }
        }
      }
    }

    // ── DoiTac_Orders: admin đổi trạng thái đơn đối tác → thông báo khách; nếu giao thành công thì cộng coin theo đơn gốc
    if (name === "DoiTac_Orders" && col === h.indexOf("status") + 1) {
      var dtBuyerCol = h.indexOf("buyerPhone");
      var dtOrderIdCol = h.indexOf("id");
      var dtSourceCol = h.indexOf("sourceOrderId");
      var dtDeliveredAtCol = h.indexOf("deliveredAt");
      var dtCoinRewardedAtCol = h.indexOf("coinRewardedAt");
      if (dtBuyerCol >= 0 && dtOrderIdCol >= 0) {
        var dtBuyerPhone = String(sheet.getRange(row, dtBuyerCol + 1).getValue()).trim();
        var dtOrderId = String(sheet.getRange(row, dtOrderIdCol + 1).getValue()).trim();
        var dtSourceOrderId = dtSourceCol >= 0 ? String(sheet.getRange(row, dtSourceCol + 1).getValue()).trim() : "";
        if (!dtSourceOrderId) {
          dtSourceOrderId = deriveSourceOrderIdFromPartnerOrder(dtOrderId);
          if (dtSourceCol >= 0 && dtSourceOrderId) sheet.getRange(row, dtSourceCol + 1).setValue(dtSourceOrderId);
        }
        var dtDisplayId = dtSourceOrderId || dtOrderId;

        if (dtBuyerPhone) {
          var dtNextStatus = normalizePartnerOrderStatus(val);
          if (dtNextStatus !== val) sheet.getRange(row, col).setValue(dtNextStatus);
          var dtSyncResult = syncOrderLogStatusFromPartner(dtSourceOrderId, dtNextStatus, dtBuyerPhone, dtOrderId);
          pushNotification(dtBuyerPhone, "📦 Cập nhật đơn #" + dtDisplayId, "Trạng thái đơn hàng đã cập nhật: " + dtNextStatus, "order");

          if (isDeliveredOrderStatus(dtNextStatus)) {
            if (dtDeliveredAtCol >= 0) sheet.getRange(row, dtDeliveredAtCol + 1).setValue(now());
            if (dtSyncResult.reward && dtSyncResult.reward.granted && dtCoinRewardedAtCol >= 0) sheet.getRange(row, dtCoinRewardedAtCol + 1).setValue(now());
            var dtOrderObj = normalizePartnerOrder(rowToObject(h, sheet.getRange(row, 1, 1, Math.max(sheet.getLastColumn(), h.length)).getValues()[0]));
            dtOrderObj.status = dtNextStatus;
            dtOrderObj.sourceOrderId = dtSourceOrderId;
            var dtShopReward = grantDuyenBoxShopCoin(dtOrderObj);
            if (dtShopReward.granted && dtCoinRewardedAtCol >= 0) sheet.getRange(row, dtCoinRewardedAtCol + 1).setValue(now());
            var dtPayoutStatusCol = h.indexOf("payoutStatus");
            if (dtPayoutStatusCol >= 0 && dtOrderObj.boxType) sheet.getRange(row, dtPayoutStatusCol + 1).setValue(dtShopReward.granted ? "Đã cộng coin shop" : "Chờ đối soát");
          }
        }
      }
    }

  } catch (err) {
    Logger.log("onEdit: " + err);
  }
}


// ══════════════════════════════════════════════════════
// getAppConfig — Trả config động cho app (đọc từ Config_data)
// ══════════════════════════════════════════════════════
function getAppConfig() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("Config_data");
    if (!sheet) { setupConfig(); sheet = ss.getSheetByName("Config_data"); }

    var data = sheet.getDataRange().getValues();
    var config = {};
    // Mỗi dòng: [key, value] — value là JSON hoặc text
    for (var i = 1; i < data.length; i++) {
      var key = String(data[i][0]).trim();
      var val = data[i][1];
      if (!key) continue;
      var sval = String(val).trim();
      // Thử parse JSON nếu bắt đầu bằng [ hoặc {
      if (sval.charAt(0) === "[" || sval.charAt(0) === "{") {
        try { config[key] = JSON.parse(sval); } catch (err) { config[key] = sval; }
      } else {
        config[key] = sval;
      }
    }
    return { status: "ok", config: config };
  } catch (err) {
    return { status: "error", message: err.toString(), config: {} };
  }
}

// ══════════════════════════════════════════════════════
// setupConfig — Bổ sung cấu hình mặc định, tuyệt đối không xóa cấu hình đang dùng
// ══════════════════════════════════════════════════════
function setupConfig() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Config_data");
  if (!sheet) {
    sheet = ss.insertSheet("Config_data");
    sheet.appendRow(["key", "value", "ghi_chu"]);
    sheet.setFrozenRows(1);
  }

  var rows = [
    ["appVersion", "3.5.9", "Phải trùng APP_VERSION trong HTML production"],
    ["bank", JSON.stringify({ name: "LE VIET HUNG", bank: "Vietcombank", number: "0261003491045" }), "Thông tin chuyển khoản"],
    ["coinPacks", JSON.stringify([
      { coins: 50, price: 100000, bonus: 0, label: "Gói Thử" },
      { coins: 130, price: 200000, bonus: 30, label: "Phổ biến", popular: true },
      { coins: 350, price: 500000, bonus: 100, label: "Tiết kiệm" },
      { coins: 800, price: 1000000, bonus: 300, label: "VIP", best: true }
    ]), "Các gói nạp coin"],
    ["banners", JSON.stringify([
      { title: "Mở Duyên Box", sub: "Hộp quà bất ngờ — Trúng quà xịn!", emoji: "🎁" },
      { title: "Nạp Coin — Bonus đến 37%", sub: "Càng nạp nhiều, bonus càng lớn", emoji: "🪙" },
      { title: "500+ Đối Tác Ưu Đãi", sub: "Dùng coin nhận giảm giá mọi nơi", emoji: "💳" }
    ]), "Banner quảng cáo trên trang chủ"],
    ["ndPackages", JSON.stringify([
      { name: "Gói Khám Phá", price: 95000, fullPrice: 190000, bonus: 20, code: "KP", desc: "Xem lá số Tử Vi + ghép đôi thực tế 1 lần (>80%)" },
      { name: "Gói Nối Duyên Combo", price: 245000, fullPrice: 490000, bonus: 50, code: "CB", desc: "Gồm Khám Phá + buổi hẹn trọn gói + Duyên Card" },
      { name: "Gói VIP Premium", price: 995000, fullPrice: 1990000, bonus: 250, code: "PR", desc: "Ghép ưu tiên 3 lần/tháng + chuyên gia 1-1 + VIP" }
    ]), "Gói Nối Duyên (thanh toán 50%)"],
    ["boxes", JSON.stringify([
      { id: "mini", name: "Duyên Box Mini", cost: 30, emoji: "📦", tagline: "Gửi một tín hiệu nhỏ" },
      { id: "love", name: "Duyên Box Yêu Thương", cost: 80, emoji: "🎁", popular: true, tagline: "Làm người ấy vui ngay hôm nay" },
      { id: "emotion", name: "Duyên Box Cảm Xúc", cost: 120, emoji: "💌", tagline: "Theo tình huống cảm xúc" },
      { id: "premium", name: "Duyên Box Premium", cost: 250, emoji: "✨", tagline: "Khoảnh khắc đặc biệt" }
    ]), "Danh sách Duyên Box"]
  ];
  var data = sheet.getDataRange().getValues();
  var keyRows = {};
  for (var i = 1; i < data.length; i++) {
    var existingKey = String(data[i][0] || "").trim();
    if (existingKey) keyRows[existingKey] = i + 1;
  }
  rows.forEach(function (r) {
    if (keyRows[r[0]]) {
      // Chỉ đồng bộ version; giữ nguyên ngân hàng, giá, banner và cấu hình người dùng đã sửa.
      if (r[0] === "appVersion") {
        sheet.getRange(keyRows[r[0]], 2, 1, 2).setValues([[r[1], r[2]]]);
      }
    } else {
      sheet.appendRow(r);
    }
  });
  sheet.setColumnWidth(2, 500);
  Logger.log("✅ Config_data đã sẵn sàng; dữ liệu cấu hình cũ được giữ nguyên");
}

// ══════════════════════════════════════════════════════
// pushNotification — Ghi thông báo cho user
// ══════════════════════════════════════════════════════
function pushNotification(phone, title, message, type) {
  try {
    if (!phone) return;
    appendObjectRow(getNotificationSheet(), {
      id: "NOTI" + Date.now() + Math.floor(Math.random() * 1000),
      phone: normPhone(phone),
      title: title || "",
      message: message || "",
      type: type || "info",
      createdAt: now(),
      read: "false"
    });
  } catch (err) {
    Logger.log("pushNotification: " + err);
  }
}
// ── Helper: Tính phí 50% còn lại theo gói
function _calcFee(pkg) {
  var p = (pkg || "").toLowerCase();
  if (p.indexOf("premium") >= 0 || p.indexOf("1990") >= 0) return 995000;
  if (p.indexOf("combo")   >= 0 || p.indexOf("490")  >= 0) return 245000;
  return 395000; // Goi Kham Pha: 95k con lai + 300k setup
}
