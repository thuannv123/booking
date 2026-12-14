// Phiên đăng nhập của người dùng V-HUB.
// Token nằm trong cookie HttpOnly do máy chủ đặt (JavaScript không đọc được); trình duyệt tự gửi kèm.
// Trang chỉ giữ thông tin người dùng trong bộ nhớ, đọc lại từ /api/auth/me mỗi lần mở.
// LEGACY_KEY: token cũ từng lưu trong localStorage, còn dùng tới khi hết hạn rồi bị xoá.
const LEGACY_KEY = 'vhub_token';

let _user = null;
let _caps = [];

export function token() {
  try {
    return localStorage.getItem(LEGACY_KEY) || '';
  } catch (_) {
    return '';
  }
}

export function setSession(user, caps) {
  _user = user || null;
  _caps = Array.isArray(caps) ? caps : [];
}

export function clearSession() {
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch (_) {
    /* bỏ qua */
  }
  _user = null;
  _caps = [];
}

export function currentUser() {
  return _user;
}

export function isLoggedIn() {
  return !!_user;
}

export function hasCap(cap) {
  return _caps.includes(cap);
}

export function isStaff() {
  return !!_user && _user.role !== 'guest';
}

export function roleLabel(role) {
  return (
    {
      admin: 'Quản trị viên',
      director: 'Giám đốc vận hành',
      manager: 'Quản lý - giám sát',
      staff: 'Nhân viên',
      guest: 'Khách',
    }[role || (_user && _user.role)] || 'Khách'
  );
}

/** Đọc lại thông tin người dùng từ server (nguồn xác thực là cookie phiên đã ký). */
export async function loadMe() {
  try {
    const headers = token() ? { Authorization: 'Bearer ' + token() } : {};
    const res = await fetch('/api/auth/me', { headers, credentials: 'same-origin' });
    if (!res.ok) throw new Error('me failed');
    const data = await res.json();
    _user = data.user || null;
    _caps = data.caps || [];
    if (!data.user && token()) clearSession();
  } catch (_) {
    _user = null;
    _caps = [];
  }
  return _user;
}

export async function logout() {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch (_) {
    /* mất mạng: vẫn xoá phía trình duyệt */
  }
  clearSession();
  location.hash = '#/home';
}
