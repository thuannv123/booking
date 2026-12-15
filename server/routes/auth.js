import { json, bad, notFound, readBody, str } from '../lib/http.js';
import { ensureWorkspace } from '../lib/db.js';
import { attachReferral } from '../lib/affiliate.js';
import {
  ROLES, CAPS, can, guard, issueSession, currentUser, hashPassword, verifyPassword,
  sessionCookie, clearSessionCookie, withCookie,
} from '../lib/auth.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function publicUser(row) {
  const rate = Number(row.commission_rate);
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    company: row.company,
    role: row.role,
    roleLabel: (ROLES[row.role] || ROLES.guest).label,
    created_at: row.created_at,
    affiliate_code: row.affiliate_code || '',
    affiliate_active: Number(row.affiliate_active) ? 1 : 0,
    commission_rate: Number.isFinite(rate) && rate > 0 ? rate : 10,
    referred: !!str(row.referred_by, 64),
  };
}

async function rateLimit(request, key, limit, windowSeconds) {
  try {
    const res = await fetch('https://' + request.headers.get('host') + '/__nexrall/ratelimit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, limit, windowSeconds }),
      // Gọi lại chính tên miền này có lúc treo ~20 giây, làm đăng nhập/đăng ký quá chậm.
      // Quá 2 giây thì bỏ qua (như khi hạ tầng lỗi) để khách không phải chờ.
      signal: AbortSignal.timeout(2000),
    });
    const data = await res.json();
    return data.allowed !== false;
  } catch (_) {
    return true; // lỗi hạ tầng thì không chặn người dùng thật
  }
}

export async function register(request, env) {
  await ensureWorkspace(env);
  const body = await readBody(request);
  const email = str(body.email, 160).toLowerCase();
  const password = String(body.password || '');
  const name = str(body.name, 120);
  const phone = str(body.phone, 40);
  const company = str(body.company, 160);

  if (!EMAIL_RE.test(email)) return bad('Email không hợp lệ');
  if (password.length < 6) return bad('Mật khẩu cần ít nhất 6 ký tự');
  if (!name) return bad('Vui lòng nhập họ tên');

  if (!(await rateLimit(request, 'register:' + email, 8, 300))) {
    return bad('Bạn thử quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.', 429);
  }

  const existing = await env.DB.prepare('SELECT id FROM app_users WHERE email=?').bind(email).first();
  if (existing) return bad('Email này đã được đăng ký. Hãy đăng nhập.');

  const { hashB64, saltB64 } = await hashPassword(password);
  const id = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO app_users (id,email,password_hash,salt,name,phone,company,role,created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`
  )
    .bind(id, email, hashB64, saltB64, name, phone, company, 'guest', now)
    .run();

  // Ghi nhận CTV giới thiệu ngay khi đăng ký qua link affiliate (giữ lâu dài).
  await attachReferral(env, id, str(body.ref, 32)).catch(() => null);

  const created = await env.DB.prepare('SELECT * FROM app_users WHERE id=?').bind(id).first();
  // Token chỉ nằm trong cookie HttpOnly, không trả trong JSON để JavaScript của trang không cầm được.
  const token = await issueSession(id, env);
  const user = publicUser(created || { id, email, name, phone, company, role: 'guest', created_at: now });
  return withCookie(json({ user }, 201), sessionCookie(request, env, token));
}

export async function login(request, env) {
  await ensureWorkspace(env);
  const body = await readBody(request);
  const email = str(body.email, 160).toLowerCase();
  const password = String(body.password || '');
  if (!email || !password) return bad('Vui lòng nhập email và mật khẩu');

  if (!(await rateLimit(request, 'login:' + email, 10, 300))) {
    return bad('Sai mật khẩu quá nhiều lần. Vui lòng đợi vài phút.', 429);
  }

  const row = await env.DB.prepare('SELECT * FROM app_users WHERE email=?').bind(email).first();
  if (!row) return bad('Email hoặc mật khẩu không đúng', 401);
  const ok = await verifyPassword(password, row.salt, row.password_hash);
  if (!ok) return bad('Email hoặc mật khẩu không đúng', 401);

  // Khách đăng nhập lần đầu qua link giới thiệu -> ghi nhận CTV (chỉ một lần, giữ lâu dài).
  const ref = str(body.ref, 32);
  const attached = ref ? await attachReferral(env, row.id, ref).catch(() => null) : null;
  const fresh = attached ? await env.DB.prepare('SELECT * FROM app_users WHERE id=?').bind(row.id).first() : row;

  const token = await issueSession(row.id, env);
  return withCookie(json({ user: publicUser(fresh || row) }), sessionCookie(request, env, token));
}

/** Xoá cookie phiên trên trình duyệt này (token tự chứa nên không có gì để xoá ở máy chủ). */
export async function logout(request, env) {
  return withCookie(json({ ok: true }), clearSessionCookie(request, env));
}

export async function me(request, env) {
  const user = await currentUser(env, request);
  if (!user) return json({ user: null, caps: [] }, 200);
  return json({ user: publicUser(user), caps: Object.keys(capList(user)) });
}

function capList(user) {
  const out = {};
  for (const cap of Object.keys(CAPS)) {
    if (can(user, cap)) out[cap] = true;
  }
  return out;
}

export async function changePassword(request, env) {
  const user = await currentUser(env, request);
  if (!user) return json({ error: 'Vui lòng đăng nhập để tiếp tục', needAuth: true }, 401);
  const body = await readBody(request);
  const current = String(body.current_password || '');
  const next = String(body.new_password || '');
  if (next.length < 6) return bad('Mật khẩu mới cần ít nhất 6 ký tự');

  const row = await env.DB.prepare('SELECT password_hash, salt FROM app_users WHERE id=?').bind(user.id).first();
  if (!row || !(await verifyPassword(current, row.salt, row.password_hash))) {
    return bad('Mật khẩu hiện tại không đúng', 401);
  }
  const { hashB64, saltB64 } = await hashPassword(next);
  await env.DB.prepare('UPDATE app_users SET password_hash=?, salt=? WHERE id=?').bind(hashB64, saltB64, user.id).run();
  return json({ ok: true });
}

/* ---------- quản trị người dùng (chỉ admin) ---------- */

export async function listUsers(request, env) {
  const g = await guard(env, request, 'users.manage');
  if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.phone, u.company, u.role, u.created_at,
            (SELECT COUNT(*) FROM bookings b WHERE b.booker_id = u.id) AS bookings
       FROM app_users u ORDER BY u.created_at ASC LIMIT 300`
  ).all();
  return json({
    users: (results || []).map((u) => ({ ...publicUser(u), bookings: Number(u.bookings) || 0 })),
    roles: Object.keys(ROLES).map((key) => ({ key, label: ROLES[key].label })),
  });
}

export async function updateUser(request, env, id) {
  const g = await guard(env, request, 'users.manage');
  if (g.res) return g.res;
  const body = await readBody(request);
  const row = await env.DB.prepare('SELECT * FROM app_users WHERE id=?').bind(id).first();
  if (!row) return notFound('Không tìm thấy người dùng');

  const role = str(body.role, 20) || row.role;
  if (!ROLES[role]) return bad('Vai trò không hợp lệ');
  if (id === g.user.id && role !== row.role) return bad('Bạn không thể tự đổi vai trò của mình');

  const name = str(body.name, 120) || row.name;
  const phone = body.phone !== undefined ? str(body.phone, 40) : row.phone;

  await env.DB.prepare('UPDATE app_users SET name=?, role=?, phone=? WHERE id=?').bind(name, role, phone, id).run();
  return json({ ok: true });
}

export async function removeUser(request, env, id) {
  const g = await guard(env, request, 'users.manage');
  if (g.res) return g.res;
  if (id === g.user.id) return bad('Bạn không thể xoá chính mình');
  const res = await env.DB.prepare('DELETE FROM app_users WHERE id=?').bind(id).run();
  if (!res.meta || !res.meta.changes) return notFound('Không tìm thấy người dùng');
  return json({ ok: true });
}
