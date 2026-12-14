import { migrate } from './server/lib/db.js';
import { json, notFound, bad } from './server/lib/http.js';
import { guard, csrfBlocked } from './server/lib/auth.js';
import * as studios from './server/routes/studios.js';
import * as customers from './server/routes/customers.js';
import * as bookings from './server/routes/bookings.js';
import * as auth from './server/routes/auth.js';
import * as packages from './server/routes/packages.js';
import * as publicSite from './server/routes/public.js';
import * as affiliate from './server/routes/affiliate.js';
import { getStats } from './server/routes/stats.js';
import { seedDemo } from './server/routes/demo.js';

const ID = '([A-Za-z0-9_-]{1,64})';

export async function handle(request, env) {
  await migrate(env);

  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (!path.startsWith('/api/')) return json({ error: 'Not found' }, 404);

  try {
    if (path === '/api/health') return json({ ok: true });
    if (csrfBlocked(request, env)) return bad('Yêu cầu không đến từ trang được phép', 403);
    if (path === '/api/__cron' || path === '/api/__job' || path === '/api/__alarm') return json({ ok: true });

    /* ---------------- công khai (khách chưa đăng nhập) ---------------- */
    if (path === '/api/public/studios' && method === 'GET') return publicSite.listStudios(request, env);
    let m = path.match(new RegExp('^/api/public/studios/' + ID + '$'));
    if (m && method === 'GET') return publicSite.studioDetail(request, env, m[1]);
    m = path.match(new RegExp('^/api/public/ref/' + ID + '$'));
    if (m && method === 'GET') return affiliate.publicRef(request, env, m[1]);

    /* ---------------- xác thực ---------------- */
    if (path === '/api/auth/register' && method === 'POST') return auth.register(request, env);
    if (path === '/api/auth/login' && method === 'POST') return auth.login(request, env);
    if (path === '/api/auth/logout' && method === 'POST') return auth.logout(request, env);
    if (path === '/api/auth/me' && method === 'GET') return auth.me(request, env);
    if (path === '/api/auth/password' && method === 'PUT') return auth.changePassword(request, env);
    if (path === '/api/auth/users' && method === 'GET') return auth.listUsers(request, env);
    m = path.match(new RegExp('^/api/auth/users/' + ID + '$'));
    if (m && method === 'PUT') return auth.updateUser(request, env, m[1]);
    if (m && method === 'DELETE') return auth.removeUser(request, env, m[1]);

    /* ---------------- khách đã đăng nhập ---------------- */
    if (path === '/api/my-bookings' && method === 'GET') {
      const g = await guard(env, request);
      if (g.res) return g.res;
      return bookings.myBookings(request, env, g.user);
    }
    if (path === '/api/public/bookings' && method === 'POST') {
      const g = await guard(env, request);
      if (g.res) return g.res;
      return bookings.createGuest(request, env, g.user);
    }

    /* ---------------- cộng tác viên giới thiệu (affiliate) ---------------- */
    if (path === '/api/affiliate/me' && method === 'GET') return affiliate.me(request, env);
    if (path === '/api/affiliate/join' && method === 'POST') return affiliate.join(request, env);
    if (path === '/api/affiliates' && method === 'GET') return affiliate.listAll(request, env);
    if (path === '/api/affiliates' && method === 'PUT') return affiliate.updateDefaultRate(request, env);
    m = path.match(new RegExp('^/api/affiliates/' + ID + '$'));
    if (m && method === 'PUT') return affiliate.updateOne(request, env, m[1]);

    /* ---------------- nội bộ: dữ liệu dùng cho form ---------------- */
    if (path === '/api/bootstrap' && method === 'GET') {
      const g = await guard(env, request, 'bookings.view');
      if (g.res) return g.res;
      const [sRes, cRes, pRes] = await Promise.all([
        studios.list(request, env),
        customers.list(request, env, url),
        packages.list(request, env),
      ]);
      if (sRes.status !== 200) return sRes;
      if (cRes.status !== 200) return cRes;
      const s = await sRes.json();
      const c = await cRes.json();
      const p = pRes.status === 200 ? await pRes.json() : { packages: [] };
      return json({ studios: s.studios || [], customers: c.customers || [], packages: p.packages || [] });
    }

    if (path === '/api/stats' && method === 'GET') {
      const g = await guard(env, request, 'stats.view');
      if (g.res) return g.res;
      return getStats(request, env);
    }

    if (path === '/api/demo-data' && method === 'POST') {
      const g = await guard(env, request, 'studios.manage');
      if (g.res) return g.res;
      return seedDemo(request, env);
    }

    /* ---------------- phim trường ---------------- */
    if (path === '/api/studios' && method === 'GET') {
      const g = await guard(env, request, 'studios.view');
      if (g.res) return g.res;
      return studios.list(request, env);
    }
    if (path === '/api/studios' && method === 'POST') {
      const g = await guard(env, request, 'studios.manage');
      if (g.res) return g.res;
      return studios.create(request, env);
    }
    m = path.match(new RegExp('^/api/studios/' + ID + '$'));
    if (m && method === 'PUT') {
      const g = await guard(env, request, 'studios.manage');
      if (g.res) return g.res;
      return studios.update(request, env, m[1]);
    }
    if (m && method === 'DELETE') {
      const g = await guard(env, request, 'studios.manage');
      if (g.res) return g.res;
      return studios.remove(request, env, m[1]);
    }

    /* ---------------- gói dịch vụ booking ---------------- */
    if (path === '/api/packages' && method === 'GET') return packages.list(request, env);
    if (path === '/api/packages' && method === 'POST') return packages.create(request, env);
    m = path.match(new RegExp('^/api/packages/' + ID + '$'));
    if (m && method === 'PUT') return packages.update(request, env, m[1]);
    if (m && method === 'DELETE') return packages.remove(request, env, m[1]);

    /* ---------------- khách hàng ---------------- */
    if (path === '/api/customers' && method === 'GET') {
      const g = await guard(env, request, 'customers.view');
      if (g.res) return g.res;
      return customers.list(request, env, url);
    }
    if (path === '/api/customers' && method === 'POST') {
      const g = await guard(env, request, 'bookings.edit');
      if (g.res) return g.res;
      return customers.create(request, env);
    }
    m = path.match(new RegExp('^/api/customers/' + ID + '$'));
    if (m && method === 'PUT') {
      const g = await guard(env, request, 'bookings.edit');
      if (g.res) return g.res;
      return customers.update(request, env, m[1]);
    }
    if (m && method === 'DELETE') {
      const g = await guard(env, request, 'studios.manage');
      if (g.res) return g.res;
      return customers.remove(request, env, m[1]);
    }

    /* ---------------- booking ---------------- */
    if (path === '/api/bookings' && method === 'GET') {
      const g = await guard(env, request, 'bookings.view');
      if (g.res) return g.res;
      return bookings.list(request, env, url);
    }
    if (path === '/api/bookings' && method === 'POST') {
      const g = await guard(env, request, 'bookings.edit');
      if (g.res) return g.res;
      return bookings.create(request, env, g.user);
    }
    if (path === '/api/calendar' && method === 'GET') {
      const g = await guard(env, request, 'bookings.view');
      if (g.res) return g.res;
      return bookings.calendar(request, env, url);
    }

    m = path.match(new RegExp('^/api/bookings/' + ID + '$'));
    if (m && method === 'GET') {
      const g = await guard(env, request, 'bookings.view');
      if (g.res) return g.res;
      return bookings.getOne(request, env, m[1]);
    }
    if (m && method === 'PUT') {
      const g = await guard(env, request, 'bookings.edit');
      if (g.res) return g.res;
      return bookings.update(request, env, m[1], g.user);
    }
    if (m && method === 'DELETE') {
      const g = await guard(env, request, 'studios.manage');
      if (g.res) return g.res;
      return bookings.remove(request, env, m[1]);
    }

    m = path.match(new RegExp('^/api/bookings/' + ID + '/status$'));
    if (m && method === 'PATCH') {
      const g = await guard(env, request, 'bookings.approve');
      if (g.res) return g.res;
      return bookings.setStatus(request, env, m[1], g.user);
    }

    m = path.match(new RegExp('^/api/bookings/' + ID + '/payments$'));
    if (m && method === 'POST') {
      const g = await guard(env, request, 'bookings.edit');
      if (g.res) return g.res;
      return bookings.addPayment(request, env, m[1]);
    }

    m = path.match(new RegExp('^/api/payments/' + ID + '$'));
    if (m && method === 'DELETE') {
      const g = await guard(env, request, 'bookings.edit');
      if (g.res) return g.res;
      return bookings.removePayment(request, env, m[1]);
    }

    return notFound('Đường dẫn API không tồn tại');
  } catch (e) {
    console.error('API error', path, method, (e && e.stack) || e);
    return bad('Đã có lỗi xảy ra, vui lòng thử lại', 500);
  }
}
