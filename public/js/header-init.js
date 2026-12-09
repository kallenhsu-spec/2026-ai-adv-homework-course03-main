document.addEventListener('DOMContentLoaded', function () {
  const authNav = document.getElementById('auth-nav');
  const authNavMobile = document.getElementById('auth-nav-mobile');
  const cartBadge = document.getElementById('cart-badge');
  const ordersLink = document.getElementById('orders-link');
  const ordersLinkMobile = document.getElementById('orders-link-mobile');
  const menuToggle = document.getElementById('menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');

  const loginBtn = 'rounded bg-fl-ink px-6 py-2.5 font-bold text-white transition-colors hover:bg-fl-leaf';

  function authHtml() {
    if (!Auth.isLoggedIn()) {
      return '<a href="/login" class="' + loginBtn + '">登入</a>';
    }
    const user = Auth.getUser();
    let html = '';
    if (Auth.isAdmin()) {
      html += '<a href="/admin/products" class="font-bold text-fl-peony hover:text-fl-peony-dark">後台管理</a>';
    }
    html += '<span class="text-fl-muted"></span>';
    html += '<button type="button" onclick="Auth.logout()" class="font-medium text-fl-ink underline-offset-4 hover:text-fl-peony hover:underline">登出</button>';
    return { html: html, name: user && user.name ? user.name : '' };
  }

  [authNav, authNavMobile].forEach(function (el) {
    if (!el) return;
    const out = authHtml();
    if (typeof out === 'string') {
      el.innerHTML = out;
    } else {
      el.innerHTML = out.html;
      const nameEl = el.querySelector('span');
      if (nameEl) nameEl.textContent = out.name;
    }
  });

  [ordersLink, ordersLinkMobile].forEach(function (el) {
    if (el) el.style.display = Auth.isLoggedIn() ? '' : 'none';
  });

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', function () {
      const open = mobileMenu.classList.toggle('hidden') === false;
      menuToggle.setAttribute('aria-expanded', String(open));
      menuToggle.setAttribute('aria-label', open ? '關閉選單' : '開啟選單');
      menuToggle.querySelector('[data-icon="open"]').classList.toggle('hidden', open);
      menuToggle.querySelector('[data-icon="close"]').classList.toggle('hidden', !open);
    });
  }

  if (cartBadge) {
    apiFetch('/api/cart').then(function (res) {
      if (res && res.data && res.data.items && res.data.items.length > 0) {
        cartBadge.textContent = res.data.items.length;
        cartBadge.style.display = 'flex';
      }
    }).catch(function () {});
  }
});
