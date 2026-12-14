import { token, clearSession } from './session.js';

export async function api(path, options = {}) {
  const opts = { method: options.method || 'GET', headers: {}, credentials: 'same-origin' };
  const authToken = token();
  if (authToken) opts.headers.Authorization = 'Bearer ' + authToken;
  if (options.body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(options.body);
  }
  let res;
  try {
    res = await fetch('/api' + path, opts);
  } catch (_) {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = null;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && data && data.needAuth && authToken) clearSession();
    const error = new Error((data && data.error) || 'Yêu cầu thất bại (' + res.status + ')');
    error.status = res.status;
    error.needAuth = !!(data && data.needAuth);
    error.data = data;
    throw error;
  }
  return data || {};
}
