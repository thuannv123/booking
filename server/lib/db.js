// Schema migrations, workspace scoping and date helpers.
//
// V-HUB là một workspace DÙNG CHUNG: mọi nhân sự và khách đều nhìn cùng một danh mục
// phim trường và cùng một lịch quay. Vì vậy mọi truy vấn vẫn đi qua `uid(env)` (giữ
// nguyên tên hàm để không phải sửa toàn bộ route), nhưng hàm này trả về WORKSPACE.

import { hashPassword } from './auth.js';

let _migrated = false;

export const WORKSPACE = 'vhub';

const MIGRATIONS = [
  // v1 — studios / bối cảnh
  `CREATE TABLE IF NOT EXISTS studios (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'Bối cảnh',
    description TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    price_per_hour REAL NOT NULL DEFAULT 0,
    capacity INTEGER NOT NULL DEFAULT 0,
    area_sqm REAL NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#f5b544',
    image_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_studios_user ON studios(user_id, sort_order)`,
  // v3 — customers
  `CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    company TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customers_user ON customers(user_id, name)`,
  // v5 — bookings
  `CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    studio_id TEXT NOT NULL,
    customer_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    booking_date TEXT NOT NULL,
    start_min INTEGER NOT NULL,
    end_min INTEGER NOT NULL,
    people INTEGER NOT NULL DEFAULT 0,
    rate REAL NOT NULL DEFAULT 0,
    discount REAL NOT NULL DEFAULT 0,
    total_price REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_user_date ON bookings(user_id, booking_date)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_studio_date ON bookings(user_id, studio_id, booking_date)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(user_id, customer_id)`,
  // v9 — payments
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    amount REAL NOT NULL,
    method TEXT NOT NULL DEFAULT 'cash',
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(user_id, booking_id)`,

  // v10 — tài khoản của app với 5 vai trò (admin / director / manager / staff / guest)
  `CREATE TABLE IF NOT EXISTS app_users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL DEFAULT '',
    salt TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    company TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'guest',
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_email ON app_users(email)`,

  // v11 — gói dịch vụ booking (sản phẩm bán ra của V-HUB)
  `CREATE TABLE IF NOT EXISTS packages (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'tv',
    name TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'V-HUB',
    price_day REAL NOT NULL DEFAULT 0,
    price_session REAL NOT NULL DEFAULT 0,
    night_from_min INTEGER NOT NULL DEFAULT 1320,
    night_fee_per_hour REAL NOT NULL DEFAULT 0,
    session_hours REAL NOT NULL DEFAULT 4,
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_packages_sort ON packages(sort_order)`,

  // v12 — booking của khách: ai đặt, liên hệ, gói nào, phụ thu đêm
  `ALTER TABLE bookings ADD COLUMN booker_id TEXT`,
  `ALTER TABLE bookings ADD COLUMN contact_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN contact_email TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN contact_phone TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN package_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN package_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN provider TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN price_basis TEXT NOT NULL DEFAULT 'day'`,
  `ALTER TABLE bookings ADD COLUMN night_hours REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE bookings ADD COLUMN night_fee REAL NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_booker ON bookings(booker_id)`,

  // v13 — gộp dữ liệu cũ về một workspace chung (app một tenant)
  `UPDATE studios SET user_id='vhub' WHERE user_id<>'vhub'`,
  `UPDATE customers SET user_id='vhub' WHERE user_id<>'vhub'`,
  `UPDATE bookings SET user_id='vhub' WHERE user_id<>'vhub'`,
  `UPDATE payments SET user_id='vhub' WHERE user_id<>'vhub'`,

  // v14 — phim trường bán theo NGÀY hoặc theo BUỔI (không còn tính theo giờ)
  //   price_mode = 'day'      -> chỉ cho chọn theo ngày
  //   price_mode = 'flexible' -> khách chọn được theo ngày hoặc theo buổi
  `ALTER TABLE studios ADD COLUMN price_day REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE studios ADD COLUMN price_session REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE studios ADD COLUMN session_hours REAL NOT NULL DEFAULT 4`,
  `ALTER TABLE studios ADD COLUMN price_mode TEXT NOT NULL DEFAULT 'flexible'`,
  // v15 — quy đổi giá theo giờ cũ sang giá ngày/buổi (chạy một lần, không ghi đè giá đã có)
  `UPDATE studios SET
     price_day = CASE
       WHEN price_day > 0 THEN price_day
       WHEN id = 'st-megalive' THEN 8000000
       WHEN id = 'st-gameshow' THEN 15000000
       WHEN id = 'st-daily-live' THEN 12000000
       WHEN id = 'st-saigon' THEN 6000000
       WHEN id = 'st-garden' THEN 4500000
       WHEN id = 'st-tv' THEN 5000000
       ELSE price_per_hour * 8 END,
     price_session = CASE
       WHEN price_session > 0 THEN price_session
       WHEN id = 'st-megalive' THEN 3500000
       WHEN id = 'st-gameshow' THEN 6000000
       WHEN id = 'st-daily-live' THEN 4500000
       WHEN id IN ('st-saigon','st-garden','st-tv') THEN 0
       ELSE price_per_hour * 4 END,
     price_mode = CASE
       WHEN id IN ('st-saigon','st-garden','st-tv') THEN 'day'
       WHEN id IN ('st-megalive','st-gameshow','st-daily-live') THEN 'flexible'
       ELSE price_mode END`,

  // v16 — cấu hình chung của app (tỷ lệ hoa hồng CTV mặc định = 10%)
  `CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `INSERT OR IGNORE INTO settings (id, value) VALUES ('affiliate_rate','10')`,

  // v18 — affiliate: mã giới thiệu của CTV + người giới thiệu của từng khách (ghi nhận lâu dài)
  `ALTER TABLE app_users ADD COLUMN affiliate_code TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE app_users ADD COLUMN affiliate_active INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE app_users ADD COLUMN commission_rate REAL NOT NULL DEFAULT 10`,
  `ALTER TABLE app_users ADD COLUMN referred_by TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE app_users ADD COLUMN referred_at INTEGER NOT NULL DEFAULT 0`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_aff_code ON app_users(affiliate_code) WHERE affiliate_code <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_app_users_referred ON app_users(referred_by)`,

  // v25 — hoa hồng chốt trên từng booking (giữ nguyên tỷ lệ tại thời điểm đặt)
  `ALTER TABLE bookings ADD COLUMN affiliate_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN affiliate_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bookings ADD COLUMN affiliate_rate REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE bookings ADD COLUMN commission REAL NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_affiliate ON bookings(affiliate_id, status)`,
];

export async function migrate(env) {
  if (_migrated) return;
  _migrated = true;
  await env.DB.exec(
    'CREATE TABLE IF NOT EXISTS _nx_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)'
  );
  const { results } = await env.DB.prepare('SELECT version FROM _nx_migrations').all();
  const done = new Set((results || []).map((r) => Number(r.version)));
  for (let v = 1; v <= MIGRATIONS.length; v++) {
    if (done.has(v)) continue;
    try {
      await env.DB.exec(MIGRATIONS[v - 1]);
    } catch (e) {
      if (!/already exists|duplicate column name|UNIQUE constraint failed/i.test(String(e && e.message))) throw e;
    }
    await env.DB.prepare(
      'INSERT INTO _nx_migrations (version, applied_at) VALUES (?,?) ON CONFLICT (version) DO NOTHING'
    )
      .bind(v, Math.floor(Date.now() / 1000))
      .run();
  }
}

/* ---------- workspace identity ---------- */

export function uid(_env) {
  return WORKSPACE;
}

export function isOwner(env) {
  return !!(env.USER_ID && env.OWNER_ID && env.USER_ID === env.OWNER_ID);
}

/* ---------- date helpers (Vietnam, UTC+7) ---------- */

const pad = (n) => String(n).padStart(2, '0');

export function vnNow() {
  return new Date(Date.now() + 7 * 3600 * 1000);
}

export function vnToday() {
  const d = vnNow();
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDaysISO(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function monthBounds(offset = 0) {
  const now = vnNow();
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0));
  return {
    start: `${base.getUTCFullYear()}-${pad(base.getUTCMonth() + 1)}-01`,
    end: `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`,
    days: last.getUTCDate(),
    label: `Tháng ${base.getUTCMonth() + 1}/${base.getUTCFullYear()}`,
  };
}

export function epochFromISO(iso) {
  return Math.floor(new Date(iso + 'T00:00:00+07:00').getTime() / 1000) || 0;
}

/* ---------- danh mục khởi tạo ---------- */

const IMG = (id) => 'https://pub-84c3902526ad4c82b488275b43b39e3a.r2.dev/agent-assets/116202097826890752/' + id + '.jpeg';

// id cố định + INSERT OR IGNORE => seed chạy bao nhiêu lần cũng không nhân bản dữ liệu.
const SEED_STUDIOS = [
  { id: 'st-megalive', name: 'Phim trường Megalive', kind: 'Studio', description: 'Sân khấu lớn 3 tầng, hệ thống đèn moving head, phù hợp gameshow và live show.', address: 'Khu A — V-HUB, TP.HCM', day: 8000000, session: 3500000, mode: 'flexible', capacity: 180, area: 900, color: '#f2632c', img: IMG('b74f9af4-02a6-47f3-9696-64544e0f90e3') },
  { id: 'st-gameshow', name: 'Phim trường Gameshow', kind: 'Gameshow', description: 'Sàn đấu trường tròn, khán đài 200 chỗ, đạo cụ gameshow vận động.', address: 'Khu B — V-HUB, TP.HCM', day: 15000000, session: 6000000, mode: 'flexible', capacity: 200, area: 1200, color: '#4c8dff', img: IMG('4956f508-eaec-4cce-a8e2-b234987da92f') },
  { id: 'st-daily-live', name: 'Studio Daily Live', kind: 'Livestream', description: 'Studio livestream bán hàng: 4 góc máy, phông nền đổi màu, âm thanh chuẩn.', address: 'Khu C — V-HUB, TP.HCM', day: 12000000, session: 4500000, mode: 'flexible', capacity: 25, area: 120, color: '#2fbf71', img: IMG('95b427de-3882-4712-9a6a-cf3eef21a379') },
  { id: 'st-saigon', name: 'Bối cảnh Sài Gòn Xưa', kind: 'Phố cổ', description: 'Hẻm phố cổ, bảng hiệu neon, nhà ống cũ — hợp phim niên đại 1960–1995.', address: 'Quận 3, TP.HCM', day: 6000000, session: 0, mode: 'day', capacity: 25, area: 180, color: '#e08a5a', img: IMG('b67418fd-d2f4-484e-9681-38ff9c0e88eb') },
  { id: 'st-garden', name: 'Ngoại cảnh Sân Vườn', kind: 'Ngoại cảnh', description: 'Nhà vườn nhiều cây xanh, nắng xuyên lá — cảnh gia đình, quảng cáo.', address: 'Nhà Bè, TP.HCM', day: 4500000, session: 0, mode: 'day', capacity: 60, area: 600, color: '#5ecf8f', img: IMG('bd547f85-d935-4fae-8f89-960f344b61ba') },
  { id: 'st-tv', name: 'Phim trường Truyền hình', kind: 'Truyền hình', description: 'Trường quay 3 camera, phông xanh, phòng điều khiển riêng cho phát sóng.', address: 'Khu D — V-HUB, TP.HCM', day: 5000000, session: 0, mode: 'day', capacity: 90, area: 500, color: '#a57bff', img: IMG('339f5361-0655-4d2a-b408-f2ba84fc116b') },
];

// Giá tham khảo — quản trị viên chỉnh lại trong màn "Gói dịch vụ".
const SEED_PACKAGES = [
  { id: 'pkg-tv-vhub', kind: 'tv', name: 'Quay phim truyền hình — theo ngày', provider: 'V-HUB', price_day: 5000000, price_session: 0, night_fee: 500000, desc: 'Booking trọn ngày cho đoàn quay phim truyền hình. Sau 22h00 phụ thu 500.000đ/giờ.' },
  { id: 'pkg-tv-hbf', kind: 'tv', name: 'Quay phim truyền hình — Hòa Bình Film', provider: 'Hòa Bình Film', price_day: 3000000, price_session: 0, night_fee: 500000, desc: 'Phương án phối hợp Hòa Bình Film: 3.000.000đ/ngày. Sau 22h00 phụ thu 500.000đ/giờ.' },
  { id: 'pkg-cinema-vhub', kind: 'cinema', name: 'Quay phim điện ảnh — theo ngày', provider: 'V-HUB', price_day: 10000000, price_session: 0, night_fee: 1000000, desc: 'Booking trọn ngày cho đoàn phim điện ảnh. Sau 22h00 phụ thu 1.000.000đ/giờ.' },
  { id: 'pkg-cinema-hbf', kind: 'cinema', name: 'Quay phim điện ảnh — Hòa Bình Film', provider: 'Hòa Bình Film', price_day: 3000000, price_session: 0, night_fee: 1000000, desc: 'Phương án phối hợp Hòa Bình Film: 3.000.000đ/ngày. Sau 22h00 phụ thu 1.000.000đ/giờ.' },
  { id: 'pkg-st-megalive', kind: 'studio', name: 'Studio Megalive', provider: 'V-HUB', price_day: 8000000, price_session: 3500000, night_fee: 700000, desc: 'Sân khấu lớn cho live show / sự kiện. Bán theo buổi (4 giờ) hoặc theo ngày.' },
  { id: 'pkg-st-daily', kind: 'studio', name: 'Studio Daily Live', provider: 'V-HUB', price_day: 12000000, price_session: 4500000, night_fee: 700000, desc: 'Livestream bán hàng nhiều phiên. Bán theo buổi (4 giờ) hoặc theo ngày.' },
  { id: 'pkg-st-gameshow', kind: 'studio', name: 'Phim trường Gameshow', provider: 'V-HUB', price_day: 15000000, price_session: 6000000, night_fee: 900000, desc: 'Sàn đấu + khán đài cho gameshow. Bán theo buổi (4 giờ) hoặc theo ngày.' },
];

// Mật khẩu dùng chung của bộ tài khoản mẫu cũ. Không còn tạo tài khoản bằng mật khẩu này;
// chỉ dùng để nhận ra tài khoản mẫu chưa đổi mật khẩu (xem lockDemoAccounts).
export const DEMO_PASSWORD = 'Vhub@2024';
export const DEMO_EMAILS = ['admin@vhub.vn', 'giamdoc@vhub.vn', 'quanly@vhub.vn', 'nhanvien@vhub.vn', 'khach@vhub.vn'];

/**
 * Danh mục khởi tạo chạy MỘT lần cho mỗi workspace.
 * Mọi INSERT đều dùng id cố định + INSERT OR IGNORE nên chạy lại bao nhiêu lần
 * (KV cache trễ, nhiều isolate cùng lúc) cũng KHÔNG nhân bản dữ liệu.
 */
export async function ensureWorkspace(env) {
  const key = 'seed_v4:' + uid(env);
  try {
    if (await env.KV.get(key)) return;
  } catch (_) {
    /* KV optional — vẫn chạy seed idempotent bên dưới */
  }

  const now = Math.floor(Date.now() / 1000);

  await env.DB.batch(
    SEED_STUDIOS.map((s) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO studios (id,user_id,name,kind,description,address,price_per_hour,capacity,area_sqm,color,image_url,status,sort_order,created_at,
           price_day,price_session,session_hours,price_mode)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        s.id, uid(env), s.name, s.kind, s.description, s.address, Math.round(s.day / 8), s.capacity, s.area, s.color, s.img, 'active', SEED_STUDIOS.indexOf(s), now,
        s.day, s.session, s.session > 0 ? 4 : 0, s.mode
      )
    )
  );

  await env.DB.batch(
    SEED_PACKAGES.map((p, i) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO packages (id,kind,name,provider,price_day,price_session,night_from_min,night_fee_per_hour,session_hours,description,active,sort_order,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(p.id, p.kind, p.name, p.provider, p.price_day, p.price_session, 1320, p.night_fee, 4, p.desc, 1, i, now)
    )
  );

  // Cơ sở dữ liệu trống: chỉ tạo quản trị viên đầu tiên khi có APP_ADMIN_EMAIL và APP_ADMIN_PASSWORD
  // (đặt trong biến môi trường Nexrall, xoá sau khi đăng nhập và đổi mật khẩu).
  const userRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM app_users').first();
  const adminEmail = String(env.APP_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = String(env.APP_ADMIN_PASSWORD || '');
  if (Number(userRow && userRow.n ? userRow.n : 0) === 0 && adminEmail && adminPassword.length >= 10) {
    const { hashB64, saltB64 } = await hashPassword(adminPassword);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO app_users (id,email,password_hash,salt,name,phone,company,role,created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`
    ).bind(crypto.randomUUID(), adminEmail, hashB64, saltB64, 'Quản trị V-HUB', '', 'V-HUB', 'admin', now).run();
  }

  try {
    await env.KV.put(key, '1', { expirationTtl: 86400 });
  } catch (_) {
    /* ignore cache failures */
  }
}
