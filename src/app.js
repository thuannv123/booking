import { api } from './api.js';
import { esc, initials } from './lib/format.js';
import { toast } from './components/toast.js';
import { openBookingForm } from './components/booking-form.js';
import { loadMe, currentUser, hasCap, isLoggedIn, logout, roleLabel } from './session.js';
import { renderHome } from './views/home.js';
import { renderStudioDetail } from './views/studio-detail.js';
import { renderLogin, renderRegister, openPasswordModal } from './views/auth.js';
import { renderMyBookings } from './views/my-bookings.js';
import { renderDashboard } from './views/dashboard.js';
import { renderBookings } from './views/bookings.js';
import { renderCalendar } from './views/calendar.js';
import { renderStudios } from './views/studios.js';
import { renderPackages } from './views/packages.js';
import { renderCustomers } from './views/customers.js';
import { renderUsers } from './views/users.js';
import { renderAffiliate, renderAffiliates } from './views/affiliate.js';
import { captureRef } from './lib/ref.js';

const ROUTES = {
  home: {
    title: 'Phim trường V-HUB',
    sub: 'Chọn phim trường và khung giờ còn trống',
    render: (el) => renderHome(el),
  },
  studio: {
    title: 'Chi tiết phim trường',
    sub: 'Thông tin, lịch trống và đặt lịch',
    render: (el, segs) => renderStudioDetail(el, segs[1] || ''),
  },
  login: { title: 'Đăng nhập', sub: 'Tài khoản V-HUB', render: (el) => renderLogin(el) },
  register: { title: 'Đăng ký', sub: 'Tạo tài khoản khách hàng', render: (el) => renderRegister(el) },
  'my-bookings': {
    title: 'Đơn của tôi',
    sub: 'Theo dõi trạng thái booking đã gửi',
    needAuth: true,
    render: (el) => renderMyBookings(el),
  },
  dashboard: { title: 'Tổng quan', sub: 'Tình hình kinh doanh phim trường', cap: 'stats.view', render: renderDashboard },
  bookings: { title: 'Booking', sub: 'Danh sách buổi quay, tiền cọc và trạng thái', cap: 'bookings.view', render: renderBookings },
  calendar: { title: 'Lịch quay', sub: 'Lịch theo tháng của tất cả phim trường', cap: 'bookings.view', render: renderCalendar },
  studios: { title: 'Phim trường', sub: 'Danh mục bối cảnh, giá thuê và tình trạng', cap: 'studios.view', render: renderStudios },
  packages: {
    title: 'Gói dịch vụ',
    sub: 'Sản phẩm booking: giá theo ngày, theo buổi và phụ thu sau 22h',
    cap: 'studios.manage',
    render: renderPackages,
  },
  customers: { title: 'Khách hàng', sub: 'Hồ sơ khách, lịch sử đặt và giá trị mang lại', cap: 'customers.view', render: renderCustomers },
  users: { title: 'Người dùng', sub: 'Phân quyền 5 vai trò trong hệ thống', cap: 'users.manage', render: renderUsers },
  affiliate: {
    title: 'CTV giới thiệu',
    sub: 'Nhận hoa hồng cho mỗi khách đặt lịch qua link của bạn',
    needAuth: true,
    render: (el) => renderAffiliate(el),
  },
  affiliates: {
    title: 'Quản lý CTV',
    sub: 'Danh sách cộng tác viên, tỷ lệ và hoa hồng',
    cap: 'stats.view',
    render: renderAffiliates,
  },
};

const NAV = [
  { route: 'home', icon: 'fa-house', label: 'Trang chủ' },
  { route: 'my-bookings', icon: 'fa-receipt', label: 'Đơn của tôi', auth: true },
  { route: 'affiliate', icon: 'fa-handshake-angle', label: 'CTV giới thiệu', auth: true },
  { route: 'dashboard', icon: 'fa-chart-pie', label: 'Tổng quan', cap: 'stats.view' },
  { route: 'bookings', icon: 'fa-calendar-check', label: 'Booking', cap: 'bookings.view' },
  { route: 'calendar', icon: 'fa-calendar-days', label: 'Lịch quay', cap: 'bookings.view' },
  { route: 'studios', icon: 'fa-clapperboard', label: 'Phim trường', cap: 'studios.view' },
  { route: 'packages', icon: 'fa-box', label: 'Gói dịch vụ', cap: 'studios.manage' },
  { route: 'customers', icon: 'fa-users', label: 'Khách hàng', cap: 'customers.view' },
  { route: 'affiliates', icon: 'fa-sitemap', label: 'Quản lý CTV', cap: 'stats.view' },
  { route: 'users', icon: 'fa-user-shield', label: 'Người dùng', cap: 'users.manage' },
];

function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const segs = pathPart.split('/').filter(Boolean);
  return { name: segs[0] || 'home', segs, params: new URLSearchParams(queryPart || '') };
}

function renderNav(active) {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.innerHTML = NAV.filter((item) => {
    if (item.auth && !isLoggedIn()) return false;
    if (item.cap && !hasCap(item.cap)) return false;
    return true;
  })
    .map(
      (item) =>
        `<a href="#/${item.route}" data-route="${item.route}" class="nav-item${active === item.route ? ' active' : ''}">` +
        `<i class="fa-solid ${item.icon}"></i><span>${esc(item.label)}</span></a>`
    )
    .join('');
}

function renderTopbar() {
  const box = document.getElementById('topbar-actions');
  if (!box) return;
  const user = currentUser();

  const newBookingBtn = hasCap('bookings.edit')
    ? '<button class="btn btn-primary" id="btn-new-booking" type="button"><i class="fa-solid fa-plus"></i><span class="label">Tạo booking</span></button>'
    : '';
  const demoBtn = hasCap('studios.manage')
    ? '<button class="btn btn-ghost" id="btn-demo" type="button"><i class="fa-solid fa-wand-magic-sparkles"></i><span class="label">Dữ liệu mẫu</span></button>'
    : '';

  const userBox = user
    ? '<div class="user-box">' +
        `<button class="user-chip" id="user-menu" type="button" aria-haspopup="true" aria-expanded="false">` +
          `<span class="avatar avatar-sm">${esc(initials(user.name || user.email))}</span>` +
          `<span class="user-meta"><b>${esc(user.name || user.email)}</b><span>${esc(roleLabel(user.role))}</span></span>` +
          '<i class="fa-solid fa-chevron-down"></i>' +
        '</button>' +
        '<div class="user-menu" id="user-menu-list" hidden>' +
          `<div class="user-menu-head">${esc(user.email)}</div>` +
          '<button type="button" id="menu-password"><i class="fa-solid fa-key"></i> Đổi mật khẩu</button>' +
          '<a href="#/my-bookings"><i class="fa-solid fa-receipt"></i> Đơn của tôi</a>' +
          '<button type="button" id="menu-logout"><i class="fa-solid fa-right-from-bracket"></i> Đăng xuất</button>' +
        '</div>' +
      '</div>'
    : '<a class="btn btn-ghost" href="#/login"><i class="fa-solid fa-right-to-bracket"></i><span class="label">Đăng nhập</span></a>' +
      '<a class="btn btn-primary" href="#/register"><i class="fa-solid fa-user-plus"></i><span class="label">Đăng ký</span></a>';

  box.innerHTML = demoBtn + newBookingBtn + userBox;

  const newBtn = box.querySelector('#btn-new-booking');
  if (newBtn) newBtn.addEventListener('click', () => openBookingForm({ onSaved: () => render() }));

  const demo = box.querySelector('#btn-demo');
  if (demo)
    demo.addEventListener('click', async () => {
      demo.disabled = true;
      try {
        await api('/demo-data', { method: 'POST' });
        toast('Đã tạo dữ liệu mẫu');
        await render();
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        demo.disabled = false;
      }
    });

  const menuBtn = box.querySelector('#user-menu');
  const menuList = box.querySelector('#user-menu-list');
  if (menuBtn && menuList) {
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      menuList.hidden = !menuList.hidden;
      menuBtn.setAttribute('aria-expanded', String(!menuList.hidden));
    });
  }
  const pw = box.querySelector('#menu-password');
  if (pw) pw.addEventListener('click', openPasswordModal);
  const lo = box.querySelector('#menu-logout');
  if (lo)
    lo.addEventListener('click', () => {
      logout().then(() => render());
    });
}

function guardScreen(el, route) {
  if (route.needAuth && !isLoggedIn()) {
    el.innerHTML =
      '<div class="hero-empty"><div class="big"><i class="fa-solid fa-lock"></i></div>' +
      '<h2>Cần đăng nhập</h2><p>Vui lòng đăng nhập để xem nội dung này.</p>' +
      `<div class="actions"><a class="btn btn-primary" href="#/login?next=${encodeURIComponent(location.hash)}">Đăng nhập</a>` +
      '<a class="btn" href="#/home">Về trang chủ</a></div></div>';
    return true;
  }
  if (route.cap && !hasCap(route.cap)) {
    el.innerHTML =
      '<div class="hero-empty"><div class="big"><i class="fa-solid fa-shield-halved"></i></div>' +
      `<h2>Không đủ quyền truy cập</h2><p>Khu vực này dành cho vai trò khác (${esc(route.title)}). ` +
      'Bạn đang đăng nhập với vai trò <b>' + esc(roleLabel()) + '</b>.</p>' +
      '<div class="actions"><a class="btn btn-primary" href="#/home">Về trang chủ</a>' +
      '<a class="btn" href="#/my-bookings">Đơn của tôi</a></div></div>';
    return true;
  }
  return false;
}

function closeUserMenu() {
  const list = document.getElementById('user-menu-list');
  const btn = document.getElementById('user-menu');
  if (list) list.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', closeUserMenu);

function render() {
  const { name, segs, params } = parseHash();
  const route = ROUTES[name] || ROUTES.home;
  const view = document.getElementById('view');

  renderNav(name);
  renderTopbar();

  const title = document.getElementById('page-title');
  const sub = document.getElementById('page-sub');
  if (title) title.textContent = route.title;
  if (sub) sub.textContent = route.sub || '';
  document.title = (route.title || 'V-HUB') + ' · V-HUB';

  if (guardScreen(view, route)) {
    return;
  }

  view.innerHTML =
    '<div class="skeleton" style="height:180px;border-radius:16px;margin-bottom:16px"></div>' +
    '<div class="skeleton" style="height:260px;border-radius:16px"></div>';

  Promise.resolve()
    .then(() => route.render(view, segs, params))
    .catch((err) => {
      view.innerHTML =
        `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><h3>Đã có lỗi xảy ra</h3><p>${
          err && err.message ? esc(err.message) : 'Vui lòng thử lại'
        }</p><button class="btn" onclick="location.reload()" type="button">Tải lại trang</button></div>`;
    })
    .catch(() => {});
}
window.addEventListener('hashchange', render);
window.addEventListener('error', (e) => {
  if (e && e.message) toast('Lỗi: ' + e.message, 'err');
});

(async function boot() {
  await loadMe();
  captureRef();
  if (!location.hash) location.hash = '#/home';
  render();
})();
