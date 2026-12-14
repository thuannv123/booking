import { api } from '../api.js';
import { esc } from '../lib/format.js';
import { openModal, closeModal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { setSession, loadMe, currentUser } from '../session.js';
import { pendingRef, pendingRefName, clearRef } from '../lib/ref.js';
import { maybeAffiliateInvite } from '../components/affiliate-invite.js';

function landingFor(user) {
  return user && user.role !== 'guest' ? '#/dashboard' : '#/my-bookings';
}

async function finishAuth(data) {
  setSession(data.user, []);
  await loadMe();
  return currentUser();
}

/* ---------------- các trường của form (dùng chung trang + modal) ---------------- */

function loginFields() {
  return (
    '<div class="field"><label for="au-email">Email</label>' +
      '<input type="email" id="au-email" name="email" autocomplete="email" required placeholder="ban@congty.vn"></div>' +
    '<div class="field"><label for="au-password">Mật khẩu</label>' +
      '<input type="password" id="au-password" name="password" autocomplete="current-password" required placeholder="••••••"></div>'
  );
}

function registerFields() {
  return (
    '<div class="field"><label for="au-name">Họ và tên</label>' +
      '<input type="text" id="au-name" name="name" maxlength="120" required placeholder="Nguyễn Văn A"></div>' +
    '<div class="form-row">' +
      '<div class="field"><label for="au-email">Email</label>' +
        '<input type="email" id="au-email" name="email" autocomplete="email" required placeholder="ban@congty.vn"></div>' +
      '<div class="field"><label for="au-phone">Số điện thoại</label>' +
        '<input type="tel" id="au-phone" name="phone" maxlength="40" placeholder="09xx xxx xxx"></div>' +
    '</div>' +
    '<div class="field"><label for="au-company">Công ty / đoàn phim</label>' +
      '<input type="text" id="au-company" name="company" maxlength="160" placeholder="Không bắt buộc"></div>' +
    '<div class="form-row">' +
      '<div class="field"><label for="au-password">Mật khẩu</label>' +
        '<input type="password" id="au-password" name="password" autocomplete="new-password" required placeholder="Ít nhất 6 ký tự"></div>' +
      '<div class="field"><label for="au-confirm">Nhập lại mật khẩu</label>' +
        '<input type="password" id="au-confirm" name="confirm" autocomplete="new-password" required></div>' +
    '</div>' +
    '<p class="auth-note"><i class="fa-solid fa-envelope"></i> Email này dùng để nhận xác nhận khi booking được duyệt.</p>'
  );
}

async function submitAuth(mode, fd) {
  const email = String(fd.get('email') || '').trim();
  const password = String(fd.get('password') || '');
  if (!email || !password) throw new Error('Vui lòng nhập email và mật khẩu');
  const ref = pendingRef();
  let data;
  if (mode === 'register') {
    if (fd.get('password') !== fd.get('confirm')) throw new Error('Mật khẩu nhập lại không khớp');
    data = await api('/auth/register', {
      method: 'POST',
      body: {
        name: String(fd.get('name') || '').trim(),
        email,
        phone: String(fd.get('phone') || '').trim(),
        company: String(fd.get('company') || '').trim(),
        password,
        ref,
      },
    });
  } else {
    data = await api('/auth/login', { method: 'POST', body: { email, password, ref } });
  }
  clearRef(); // server đã ghi nhận xong (nếu đủ điều kiện)
  return finishAuth(data);
}

/* ---------------- trang đăng nhập / đăng ký ---------------- */

function nextFromHash() {
  const query = (location.hash || '').split('?')[1] || '';
  const next = new URLSearchParams(query).get('next') || '';
  return next.startsWith('#/') ? next : '';
}

function wirePageAuth(el, mode, next) {
  const form = el.querySelector('#auth-form');
  const errorBox = el.querySelector('#au-error');
  const submit = el.querySelector('#au-submit');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.classList.remove('show');
    submit.disabled = true;
    const original = submit.innerHTML;
    submit.innerHTML = '<i class="fa-solid fa-spinner spin"></i> Đang xử lý...';
    try {
      const user = await submitAuth(mode, new FormData(form));
      toast('Xin chào ' + (user ? user.name : 'bạn') + '!');
      location.hash = next && next.startsWith('#/') ? next : landingFor(user);
      // Ngay sau khi đăng nhập / đăng ký: mời khách trở thành CTV giới thiệu.
      if (user && user.role === 'guest' && !user.affiliate_active) {
        setTimeout(() => maybeAffiliateInvite({ force: true }), 650);
      }
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.classList.add('show');
      submit.disabled = false;
      submit.innerHTML = original;
    }
  });
}

export function renderLogin(el) {
  const next = nextFromHash();
  el.innerHTML =
    '<div class="auth-wrap">' +
      '<section class="card auth-card">' +
        '<div class="card-head"><h3>Đăng nhập V-HUB</h3><span class="muted">Nhiều vai trò</span></div>' +
        '<div class="card-body">' +
          '<form id="auth-form" novalidate>' +
            loginFields() +
            '<div class="modal-error" id="au-error" role="alert"></div>' +
            '<button class="btn btn-primary" type="submit" id="au-submit" style="width:100%;justify-content:center">' +
              '<i class="fa-solid fa-right-to-bracket"></i> Đăng nhập</button>' +
            '<p class="auth-switch">Chưa có tài khoản? <a href="#/register">Đăng ký ngay</a></p>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  wirePageAuth(el, 'login', next);
}

export function renderRegister(el) {
  const next = nextFromHash();
  const refName = pendingRefName();
  const refNote = pendingRef()
    ? '<p class="auth-note ref-note"><i class="fa-solid fa-handshake-angle"></i> Bạn đến từ link giới thiệu' +
      (refName ? ` của <b>${esc(refName)}</b>` : '') +
      ' — tài khoản này sẽ được ghi nhận cho CTV đó.</p>'
    : '';
  el.innerHTML =
    '<div class="auth-wrap">' +
      '<section class="card auth-card">' +
        '<div class="card-head"><h3>Tạo tài khoản khách hàng</h3><span class="muted">Miễn phí</span></div>' +
        '<div class="card-body">' +
          '<form id="auth-form" novalidate>' +
            refNote +
            registerFields() +
            '<div class="modal-error" id="au-error" role="alert"></div>' +
            '<button class="btn btn-primary" type="submit" id="au-submit" style="width:100%;justify-content:center">' +
              '<i class="fa-solid fa-user-plus"></i> Tạo tài khoản</button>' +
            '<p class="auth-switch">Đã có tài khoản? <a href="#/login">Đăng nhập</a></p>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  wirePageAuth(el, 'register', next);
}

/* ---------------- modal dùng trong luồng đặt lịch ---------------- */

export function openAuthModal({ mode = 'login', message = '', onDone = null } = {}) {
  closeModal();
  const isRegister = mode === 'register';
  const modal = openModal({
    title: isRegister ? 'Đăng ký để hoàn tất booking' : 'Đăng nhập để tiếp tục',
    subtitle: message,
    body:
      (isRegister ? registerFields() : loginFields()) +
      '<p class="auth-switch">' +
        (isRegister ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? ') +
        `<a href="#" id="auth-toggle">${isRegister ? 'Đăng nhập' : 'Đăng ký ngay'}</a></p>`,
    submitLabel: isRegister ? 'Tạo tài khoản' : 'Đăng nhập',
    onSubmit: async (fd) => {
      const user = await submitAuth(mode, fd);
      toast('Xin chào ' + (user ? user.name : 'bạn') + '!');
      if (onDone) await onDone(user);
    },
  });

  const toggle = modal.el.querySelector('#auth-toggle');
  if (toggle) {
    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      closeModal();
      openAuthModal({ mode: isRegister ? 'login' : 'register', message, onDone });
    });
  }
  return modal;
}

/* ---------------- đổi mật khẩu ---------------- */

export function openPasswordModal() {
  const user = currentUser();
  if (!user) return;
  openModal({
    title: 'Đổi mật khẩu',
    subtitle: user.email,
    body:
      '<div class="field"><label for="pw-current">Mật khẩu hiện tại</label>' +
        '<input type="password" id="pw-current" name="current_password" autocomplete="current-password" required></div>' +
      '<div class="field"><label for="pw-new">Mật khẩu mới</label>' +
        '<input type="password" id="pw-new" name="new_password" autocomplete="new-password" required placeholder="Ít nhất 6 ký tự"></div>' +
      '<div class="field"><label for="pw-confirm">Nhập lại mật khẩu mới</label>' +
        '<input type="password" id="pw-confirm" name="confirm" autocomplete="new-password" required></div>',
    submitLabel: 'Cập nhật mật khẩu',
    onSubmit: async (fd) => {
      if (fd.get('new_password') !== fd.get('confirm')) throw new Error('Mật khẩu nhập lại không khớp');
      await api('/auth/password', {
        method: 'PUT',
        body: {
          current_password: String(fd.get('current_password') || ''),
          new_password: String(fd.get('new_password') || ''),
        },
      });
      toast('Đã đổi mật khẩu');
    },
  });
}
