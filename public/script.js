/* سیستم مدیریت فروشگاه — افغانستان */

let appConfig = {
  country: 'افغانستان',
  locale: 'fa-AF',
  currency: { name: 'افغانی', symbol: '؋', code: 'AFN' }
};

let categories = [];
let products = [];
let cart = [];
let editingProductId = null;
let currentUser = null;
let userPermissions = {};

const viewTitles = {
  dashboard: 'داشبورد',
  pos: 'صندوق فروش',
  products: 'مدیریت کالاها',
  stock: 'ورود موجودی',
  sales: 'فاکتورهای فروش',
  categories: 'دسته‌بندی‌ها',
  expenses: 'مدیریت مصارف',
  employees: 'مدیریت کارمندان',
  accounts: 'حساب‌ها و صرافی‌ها',
  financial_records: 'بدهی و طلبکاری',
  users: 'کاربران سیستم'
};

document.addEventListener('DOMContentLoaded', initApp);

async function initApp() {
  applyStoredTheme();
  bindEvents();
  setTodayOnSalesDate();
  await checkAuth();
  await loadConfig();
  await checkServer();
  navigate('dashboard');
}

async function checkAuth() {
  try {
    const response = await fetch('/api/auth/me');
    if (response.ok) {
      const data = await response.json();
      currentUser = data.user;
      userPermissions = data.permissions;
      updateUserInfo();
      applyPermissions();
    } else {
      window.location.href = '/login.html';
    }
  } catch (error) {
    console.error('Auth check failed:', error);
    window.location.href = '/login.html';
  }
}

async function logout() {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login.html';
  } catch (error) {
    console.error('Logout failed:', error);
    window.location.href = '/login.html';
  }
}

function updateUserInfo() {
  const userInfoEl = document.getElementById('userInfo');
  if (currentUser) {
    userInfoEl.textContent = `${currentUser.full_name} (${currentUser.role === 'admin' ? 'مدیر' : 'کاربر'})`;
  }
}

function applyPermissions() {
  // Hide navigation buttons based on permissions
  const navButtons = {
    'dashboard': 'view_dashboard',
    'pos': 'view_pos',
    'products': 'view_products',
    'stock': 'view_stock',
    'sales': 'view_sales',
    'categories': 'view_categories',
    'expenses': 'view_expenses',
    'employees': 'view_employees',
    'accounts': 'view_accounts',
    'persons': 'view_persons',
    'users': 'manage_users'
  };

  for (const [view, perm] of Object.entries(navButtons)) {
    const btn = document.querySelector(`.nav-btn[data-view="${view}"]`);
    if (btn) {
      const hasPermission = currentUser?.role === 'admin' || hasPermissionFor(perm);
      btn.style.display = hasPermission ? '' : 'none';
    }
  }
}

function hasPermissionFor(permissionName) {
  if (!userPermissions) return false;
  // Check if permission exists in any section
  for (const section of Object.values(userPermissions)) {
    if (section[permissionName]) return true;
  }
  return false;
}

function toggleCartonFields() {
  const isCarton = document.getElementById('pIsCarton').checked;
  const label = document.getElementById('pUnitsPerCartonLabel');
  label.style.display = isCarton ? '' : 'none';
  document.getElementById('pUnitsPerCarton').required = isCarton;
}

function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });

  document.getElementById('logoutBtn').addEventListener('click', logout);

  document.getElementById('posSearch').addEventListener('input', debounce(loadPosProducts, 300));
  document.getElementById('productSearch').addEventListener('input', debounce(loadProducts, 300));
  document.getElementById('filterCategory').addEventListener('change', loadProducts);
  document.getElementById('filterLowStock').addEventListener('change', loadProducts);
  document.getElementById('salesDate').addEventListener('change', loadSales);

  document.getElementById('btnCompleteSale').addEventListener('click', completeSale);
  document.getElementById('btnClearCart').addEventListener('click', clearCart);
  document.getElementById('btnNewProduct').addEventListener('click', () => openProductForm());
  document.getElementById('btnCloseProductForm').addEventListener('click', closeProductForm);
  document.getElementById('productForm').addEventListener('submit', (e) => { e.preventDefault(); saveProduct(); });
  document.getElementById('pIsCarton').addEventListener('change', toggleCartonFields);
  document.getElementById('stockForm').addEventListener('submit', (e) => { e.preventDefault(); stockIn(); });

  // User management
  document.getElementById('btnNewUser').addEventListener('click', () => openUserForm());
  document.getElementById('btnCloseUserForm').addEventListener('click', closeUserForm);
  document.getElementById('userForm').addEventListener('submit', (e) => { e.preventDefault(); saveUser(); });
  document.getElementById('categoryForm').addEventListener('submit', (e) => { e.preventDefault(); addCategory(); });
  document.getElementById('btnLoadSales').addEventListener('click', loadSales);
  document.getElementById('btnAllSales').addEventListener('click', clearSalesFilter);
  document.getElementById('btnCloseSaleDetail').addEventListener('click', closeSaleDetail);
  document.getElementById('btnPrintInvoice').addEventListener('click', () => window.print());

  document.getElementById('expenseForm').addEventListener('submit', (e) => { e.preventDefault(); saveExpense(); });
  document.getElementById('employeeForm').addEventListener('submit', (e) => { e.preventDefault(); saveEmployee(); });
  document.getElementById('accountForm').addEventListener('submit', (e) => { e.preventDefault(); saveAccount(); });
  document.getElementById('personForm').addEventListener('submit', (e) => { e.preventDefault(); savePerson(); });
  document.getElementById('personTxForm').addEventListener('submit', (e) => { e.preventDefault(); submitPersonTx(); });

  document.getElementById('posProductList').addEventListener('click', (e) => {
    const item = e.target.closest('.pos-item[data-id]');
    if (item) addToCart(Number(item.dataset.id));
  });

  document.getElementById('cartItems').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.action === 'minus') changeCartQty(id, -1);
    if (btn.dataset.action === 'plus') changeCartQty(id, 1);
    if (btn.dataset.action === 'remove') removeFromCart(id);
  });

  document.getElementById('productsTable').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.action === 'edit') openProductForm(id);
    if (btn.dataset.action === 'deactivate') deactivateProduct(id);
    if (btn.dataset.action === 'activate') activateProduct(id);
  });

  document.getElementById('categoriesList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-delete-cat]');
    if (btn) deleteCategory(Number(btn.dataset.deleteCat));
  });

  document.getElementById('btnCloseSettle').addEventListener('click', closeSettleModal);
  document.getElementById('settleForm').addEventListener('submit', (e) => { e.preventDefault(); submitSettle(); });

  document.getElementById('salesTable').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const id = Number(btn.dataset.saleId);
    if (btn.dataset.action === 'detail') showSaleDetail(id);
    else if (btn.dataset.action === 'settle') openSettleModal(id, btn.dataset.invoice);
    else if (btn.dataset.action === 'cancel') cancelSale(id);
  });

  document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('dark-theme');
    const isDark = document.body.classList.contains('dark-theme');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
    document.getElementById('iconMoon').classList.toggle('hidden', isDark);
    document.getElementById('iconSun').classList.toggle('hidden', !isDark);
  });

  document.getElementById('menuToggle').addEventListener('click', () => {
    document.querySelector('.sidebar').classList.toggle('open');
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelector('.sidebar').classList.remove('open');
    });
  });

  document.getElementById('stockProductSearch').addEventListener('input', debounce(searchStockProducts, 1000));
  document.getElementById('stockProductDropdown').addEventListener('click', (e) => {
    const item = e.target.closest('.searchable-select-item[data-id]');
    if (!item) return;
    selectStockProduct(
      Number(item.dataset.id),
      item.dataset.name,
      Number(item.dataset.isCarton),
      Number(item.dataset.unitsPerCarton)
    );
  });
  document.addEventListener('click', (e) => {
    const container = document.getElementById('stockProductContainer');
    if (container && !container.contains(e.target)) {
      document.getElementById('stockProductDropdown').classList.add('hidden');
    }
  });
}

function localDateString(date = new Date()) {
  const off = date.getTimezoneOffset();
  return new Date(date.getTime() - off * 60000).toISOString().slice(0, 10);
}

function setTodayOnSalesDate() {
  document.getElementById('salesDate').value = localDateString();
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function api(url, options = {}) {
  let res;
  try {
    res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  } catch {
    throw new Error('سرور در دسترس نیست. ابتدا npm start را اجرا کنید.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'خطا در ارتباط با سرور');
  return data;
}

let toastTimer;
function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast' + (isError ? ' toast-error' : ' toast-ok');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3500);
}

function showError(msg) {
  showToast(msg, true);
}

async function loadConfig() {
  try {
    appConfig = await api('/api/config');
    document.documentElement.lang = appConfig.locale || 'fa-AF';
    const brand = document.getElementById('brandLocale');
    if (brand) {
      brand.textContent = appConfig.country + ' · ' + appConfig.currency.name + ' (' + appConfig.currency.symbol + ')';
    }
  } catch { /* پیش‌فرض افغانستان */ }
}

async function checkServer() {
  const el = document.getElementById('serverStatus');
  try {
    await api('/api/config');
    el.textContent = 'سرور متصل';
    el.className = 'status-badge ok';
  } catch {
    el.textContent = 'سرور قطع — npm start';
    el.className = 'status-badge err';
  }
}

function navigate(viewId) {
  document.getElementById('pageTitle').textContent = viewTitles[viewId] || 'فروشگاه';
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === viewId));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + viewId));

  if (viewId === 'dashboard') loadDashboard();
  else if (viewId === 'pos') { loadAccountsSelect(); loadPos(); }
  else if (viewId === 'users') loadUsers();
  else if (viewId === 'products') { loadCategoriesSelect(); loadProducts(); }
  else if (viewId === 'stock') loadStockView();
  else if (viewId === 'sales') loadSales();
  else if (viewId === 'categories') loadCategories();
  else if (viewId === 'expenses') { loadAccountsSelect(); loadEmployeesSelect(); loadExpenses(); }
  else if (viewId === 'employees') loadEmployees();
  else if (viewId === 'accounts') loadAccounts();
  else if (viewId === 'persons') { loadAccountsSelect(); loadPersons(); }
}

function formatNumber(n) {
  const locale = appConfig.locale || 'fa-AF';
  try {
    return Number(n).toLocaleString(locale);
  } catch {
    return Number(n).toLocaleString('en-US');
  }
}

function money(n) {
  return formatNumber(n) + ' ' + (appConfig.currency?.name || 'افغانی');
}

function escapeHtml(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function loadDashboard() {
  try {
    const data = await api('/api/dashboard');
    const s = data.stats;
    document.getElementById('statsGrid').innerHTML = `
      <div class="stat-card ok"><div class="label">فروش امروز</div><div class="value">${money(s.today_sales_total)}</div></div>
      <div class="stat-card"><div class="label">فاکتور امروز</div><div class="value">${formatNumber(s.today_sales_count)}</div></div>
      <div class="stat-card"><div class="label">کالای فعال</div><div class="value">${formatNumber(s.active_products)}</div></div>
      <div class="stat-card warn"><div class="label">کمبود موجودی</div><div class="value">${formatNumber(s.low_stock_count)}</div></div>
      <div class="stat-card"><div class="label">ارزش انبار</div><div class="value">${money(s.inventory_value)}</div></div>`;

    document.getElementById('lowStockList').innerHTML = data.lowStock.length
      ? '<ul class="list-mini">' + data.lowStock.map((p) =>
          `<li><span>${escapeHtml(p.name)}</span><span class="badge badge-warn">${p.stock}/${p.min_stock}</span></li>`
        ).join('') + '</ul>'
      : '<p class="empty-message">کالایی در کمبود نیست.</p>';

    document.getElementById('recentSalesList').innerHTML = data.recentSales.length
      ? '<ul class="list-mini">' + data.recentSales.map((s) =>
          `<li><span>${escapeHtml(s.invoice_no)}</span><span>${money(s.total)}</span></li>`
        ).join('') + '</ul>'
      : '<p class="empty-message">هنوز فروشی ثبت نشده.</p>';
  } catch (e) { showError(e.message); }
}

async function loadCategories() {
  try {
    const data = await api('/api/categories');
    categories = data.categories;
    document.getElementById('categoriesList').innerHTML = categories.length
      ? `<table class="data-table"><thead><tr><th>نام</th><th>کالا</th><th></th></tr></thead><tbody>
        ${categories.map((c) => `<tr>
          <td>${escapeHtml(c.name)}</td><td>${c.product_count}</td>
          <td>${c.product_count === 0
            ? `<button type="button" class="btn btn-danger btn-sm" data-delete-cat="${c.id}">حذف</button>`
            : '<span class="badge badge-muted">دارای کالا</span>'}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty-message">دسته‌ای ثبت نشده.</p>';
    fillCategorySelects();
  } catch (e) { showError(e.message); }
}

async function loadCategoriesSelect() {
  try {
    categories = (await api('/api/categories')).categories;
    fillCategorySelects();
  } catch { /* ignore */ }
}

function fillCategorySelects() {
  const opts = '<option value="">بدون دسته</option>' +
    categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

  const filter = document.getElementById('filterCategory');
  const cur = filter.value;
  filter.innerHTML = '<option value="">همه دسته‌ها</option>' +
    categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  if (cur) filter.value = cur;

  const pCat = document.getElementById('pCategory');
  if (pCat) pCat.innerHTML = opts;
}

async function addCategory() {
  const name = document.getElementById('categoryName').value.trim();
  if (!name) return;
  try {
    await api('/api/categories', { method: 'POST', body: JSON.stringify({ name }) });
    document.getElementById('categoryName').value = '';
    showToast('دسته اضافه شد.');
    loadCategories();
  } catch (e) { showError(e.message); }
}

async function deleteCategory(id) {
  if (!confirm('این دسته حذف شود؟')) return;
  try {
    await api('/api/categories/' + id, { method: 'DELETE' });
    showToast('دسته حذف شد.');
    loadCategories();
  } catch (e) { showError(e.message); }
}

async function loadProducts() {
  const search = document.getElementById('productSearch').value.trim();
  const categoryId = document.getElementById('filterCategory').value;
  const lowStock = document.getElementById('filterLowStock').checked;
  let url = '/api/products?active=0';
  if (search) url += '&search=' + encodeURIComponent(search);
  if (categoryId) url += '&category_id=' + categoryId;
  if (lowStock) url += '&low_stock=1';
  try {
    products = (await api(url)).products;
    renderProductsTable();
  } catch (e) { showError(e.message); }
}

function renderProductsTable() {
  const box = document.getElementById('productsTable');
  if (!products.length) {
    box.innerHTML = '<p class="empty-message">کالایی یافت نشد.</p>';
    return;
  }
  
  function formatStock(p) {
    if (p.is_carton === 1 && p.units_per_carton > 1) {
      const cartons = Math.floor(p.stock / p.units_per_carton);
      const units = p.stock % p.units_per_carton;
      return `${cartons} کارتن و ${units} ${escapeHtml(p.unit)}`;
    }
    return `${p.stock} ${escapeHtml(p.unit)}`;
  }
  
  box.innerHTML = `<table class="data-table"><thead><tr>
    <th>SKU</th><th>نام</th><th>دسته</th><th>خرید</th><th>فروش</th><th>موجودی</th><th>وضعیت</th><th></th>
  </tr></thead><tbody>${products.map((p) => `<tr>
    <td>${escapeHtml(p.sku)}</td><td>${escapeHtml(p.name)}</td>
    <td>${escapeHtml(p.category_name || '—')}</td>
    <td>${money(p.buy_price)}</td><td>${money(p.sell_price)}</td>
    <td>${formatStock(p)} ${p.is_low_stock ? '<span class="badge badge-warn">کم</span>' : ''}</td>
    <td>${p.is_active ? '<span class="badge badge-ok">فعال</span>' : '<span class="badge badge-muted">غیرفعال</span>'}</td>
    <td>
      <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${p.id}">ویرایش</button>
      ${p.is_active
        ? `<button type="button" class="btn btn-danger btn-sm" data-action="deactivate" data-id="${p.id}">غیرفعال</button>`
        : `<button type="button" class="btn btn-primary btn-sm" data-action="activate" data-id="${p.id}">فعال‌سازی</button>`}
    </td></tr>`).join('')}</tbody></table>`;
}

async function openProductForm(id) {
  await loadCategoriesSelect();
  document.getElementById('productFormPanel').classList.remove('hidden');
  editingProductId = id || null;
  document.getElementById('productFormTitle').textContent = id ? 'ویرایش کالا' : 'ثبت کالای جدید';
  document.getElementById('pStock').disabled = !!id;

  if (id) {
    let p = products.find((x) => x.id === id);
    if (!p) p = (await api('/api/products/' + id)).product;
    document.getElementById('pSku').value = p.sku;
    document.getElementById('pBarcode').value = p.barcode || '';
    document.getElementById('pName').value = p.name;
    document.getElementById('pCategory').value = p.category_id || '';
    document.getElementById('pBuy').value = p.buy_price;
    document.getElementById('pSell').value = p.sell_price;
    document.getElementById('pStock').value = p.stock;
    document.getElementById('pMinStock').value = p.min_stock;
    document.getElementById('pUnit').value = p.unit;
    document.getElementById('pIsCarton').checked = p.is_carton === 1;
    document.getElementById('pUnitsPerCarton').value = p.units_per_carton || 1;
    toggleCartonFields();
  } else {
    document.getElementById('productForm').reset();
    document.getElementById('pMinStock').value = 5;
    document.getElementById('pUnit').value = 'عدد';
    document.getElementById('pStock').disabled = false;
    toggleCartonFields();
  }
}

function closeProductForm() {
  document.getElementById('productFormPanel').classList.add('hidden');
  document.getElementById('pStock').disabled = false;
  editingProductId = null;
}

async function saveProduct() {
  const body = {
    sku: document.getElementById('pSku').value.trim(),
    barcode: document.getElementById('pBarcode').value.trim(),
    name: document.getElementById('pName').value.trim(),
    category_id: document.getElementById('pCategory').value || null,
    buy_price: Number(document.getElementById('pBuy').value),
    sell_price: Number(document.getElementById('pSell').value),
    stock: Number(document.getElementById('pStock').value),
    min_stock: Number(document.getElementById('pMinStock').value),
    unit: document.getElementById('pUnit').value.trim() || 'عدد',
    is_carton: document.getElementById('pIsCarton').checked ? 1 : 0,
    units_per_carton: Number(document.getElementById('pUnitsPerCarton').value)
  };
  try {
    if (editingProductId) {
      await api('/api/products/' + editingProductId, { method: 'PUT', body: JSON.stringify(body) });
      showToast('کالا به‌روز شد.');
    } else {
      await api('/api/products', { method: 'POST', body: JSON.stringify(body) });
      showToast('کالا ثبت شد.');
    }
    closeProductForm();
    loadProducts();
  } catch (e) { showError(e.message); }
}

async function deactivateProduct(id) {
  if (!confirm('این کالا غیرفعال شود؟')) return;
  try {
    await api('/api/products/' + id, { method: 'DELETE' });
    showToast('کالا غیرفعال شد.');
    loadProducts();
  } catch (e) { showError(e.message); }
}

async function activateProduct(id) {
  try {
    await api('/api/products/' + id + '/activate', { method: 'PATCH' });
    showToast('کالا فعال شد.');
    loadProducts();
  } catch (e) { showError(e.message); }
}

async function loadPos() {
  await loadPosProducts();
  renderCart();
}

async function loadPosProducts() {
  const search = document.getElementById('posSearch').value.trim();
  let url = '/api/products?active=1';
  if (search) url += '&search=' + encodeURIComponent(search);
  try {
    products = (await api(url)).products;
    const list = document.getElementById('posProductList');
    if (!products.length) {
      list.innerHTML = '<p class="empty-message">کالایی یافت نشد.</p>';
      return;
    }
    list.innerHTML = products.map((p) => {
      const out = p.stock <= 0;
      const attrs = out ? '' : ` data-id="${p.id}"`;
      return `<div class="pos-item${out ? ' out' : ''}"${attrs}>
        <div><strong>${escapeHtml(p.name)}</strong>
        <div class="meta">${escapeHtml(p.sku)} · موجودی: ${p.stock}</div></div>
        <span>${money(p.sell_price)}</span></div>`;
    }).join('');
    syncCartStock();
  } catch (e) { showError(e.message); }
}

function syncCartStock() {
  for (const item of cart) {
    const fresh = products.find((x) => x.id === item.product_id);
    if (fresh) {
      item.stock = fresh.stock;
      item.unit_price = fresh.sell_price;
      if (item.quantity > item.stock) item.quantity = item.stock;
    }
  }
  cart = cart.filter((c) => c.quantity > 0);
  renderCart();
}

function addToCart(productId) {
  const p = products.find((x) => x.id === productId);
  if (!p || p.stock <= 0) {
    showError('موجودی این کالا کافی نیست.');
    return;
  }
  const existing = cart.find((c) => c.product_id === productId);
  if (existing) {
    if (existing.quantity >= p.stock) { showError('بیشتر از موجودی انبار نیست.'); return; }
    existing.quantity++;
    existing.stock = p.stock;
  } else {
    cart.push({ product_id: p.id, name: p.name, unit_price: p.sell_price, stock: p.stock, quantity: 1 });
  }
  renderCart();
}

function changeCartQty(productId, delta) {
  const item = cart.find((c) => c.product_id === productId);
  if (!item) return;
  item.quantity += delta;
  if (item.quantity <= 0) cart = cart.filter((c) => c.product_id !== productId);
  else if (item.quantity > item.stock) { item.quantity = item.stock; showError('به حد موجودی رسیدید.'); }
  renderCart();
}

function removeFromCart(productId) {
  cart = cart.filter((c) => c.product_id !== productId);
  renderCart();
}

function clearCart() {
  cart = [];
  renderCart();
}

function renderCart() {
  const box = document.getElementById('cartItems');
  if (!cart.length) {
    box.innerHTML = '<p class="empty-message">سبد خالی — روی کالا کلیک کنید.</p>';
    document.getElementById('cartTotal').textContent = money(0);
    return;
  }
  let total = 0;
  box.innerHTML = cart.map((c) => {
    const sub = c.unit_price * c.quantity;
    total += sub;
    return `<div class="cart-line"><div class="info">
      <div class="name">${escapeHtml(c.name)}</div>
      <div class="sub">${money(c.unit_price)} × ${c.quantity} = ${money(sub)}</div></div>
      <div class="qty-controls">
        <button type="button" data-action="minus" data-id="${c.product_id}">−</button>
        <span>${c.quantity}</span>
        <button type="button" data-action="plus" data-id="${c.product_id}">+</button>
      </div>
      <button type="button" class="btn btn-danger btn-sm" data-action="remove" data-id="${c.product_id}">×</button></div>`;
  }).join('');
  document.getElementById('cartTotal').textContent = money(total);
}

async function completeSale() {
  if (!cart.length) { showError('سبد فروش خالی است.'); return; }
  const btn = document.getElementById('btnCompleteSale');
  btn.disabled = true;
  try {
    const data = await api('/api/sales', {
      method: 'POST',
      body: JSON.stringify({
        items: cart.map((c) => ({ product_id: c.product_id, quantity: c.quantity })),
        cashier_name: document.getElementById('cashierName').value.trim(),
        note: document.getElementById('saleNote').value.trim()
      })
    });
    showToast('فاکتور اولیه ثبت شد — ' + data.sale.invoice_no);
    clearCart();
    document.getElementById('saleNote').value = '';
    await loadPosProducts();
    await loadSales(); // Load/update sales in background
    await showSaleDetail(data.sale.id, true);
  } catch (e) {
    showError(e.message);
    await loadPosProducts();
  } finally {
    btn.disabled = false;
  }
}

let stockProductsList = [];

async function loadStockView() {
  try {
    const data = await api('/api/products?active=1');
    stockProductsList = data.products;
    
    // Load suppliers
    const personsData = await api('/api/persons');
    const supplierSelect = document.getElementById('stockSupplier');
    supplierSelect.innerHTML = '<option value="">انتخاب نشده</option>';
    personsData.persons.forEach(p => {
      supplierSelect.innerHTML += `<option value="${p.id}">${escapeHtml(p.name)}</option>`;
    });
    
    document.getElementById('stockProductSearch').value = '';
    document.getElementById('stockProduct').value = '';
    document.getElementById('stockProductDropdown').innerHTML = '';
    document.getElementById('stockProductDropdown').classList.add('hidden');

    const mov = await api('/api/stock/movements?limit=30');
    document.getElementById('stockMovements').innerHTML = mov.movements.length
      ? `<table class="data-table"><thead><tr><th>کالا</th><th>نوع</th><th>تعداد</th><th>توضیح</th><th>زمان</th></tr></thead>
        <tbody>${mov.movements.map((m) => `<tr>
          <td>${escapeHtml(m.product_name)}</td>
          <td>${stockTypeLabel(m.type)}</td>
          <td>${m.quantity > 0 ? '+' : ''}${m.quantity}</td>
          <td>${escapeHtml(m.note || '—')}</td>
          <td>${escapeHtml(m.created_at)}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty-message">گردشی ثبت نشده.</p>';
  } catch (e) { showError(e.message); }
}

function searchStockProducts() {
  const query = document.getElementById('stockProductSearch').value.trim().toLowerCase();
  const dropdown = document.getElementById('stockProductDropdown');
  const hiddenInput = document.getElementById('stockProduct');
  
  if (!query) {
    dropdown.innerHTML = '';
    dropdown.classList.add('hidden');
    hiddenInput.value = '';
    return;
  }
  
  const matches = stockProductsList
    .filter(p => 
      p.name.toLowerCase().includes(query) || 
      p.sku.toLowerCase().includes(query) || 
      (p.barcode && p.barcode.toLowerCase().includes(query))
    )
    .slice(0, 5);
    
  if (matches.length === 0) {
    dropdown.innerHTML = '<div class="searchable-select-item" style="color: #64748b; cursor: default; text-align: right;">کالایی یافت نشد</div>';
    dropdown.classList.remove('hidden');
    hiddenInput.value = '';
    return;
  }
  
  dropdown.innerHTML = matches.map(p => `
    <div class="searchable-select-item" data-id="${p.id}" data-name="${escapeHtml(p.name)}" data-is-carton="${p.is_carton}" data-units-per-carton="${p.units_per_carton}">
      <strong>${escapeHtml(p.name)}</strong>
      <div class="item-meta">SKU: ${escapeHtml(p.sku)} · موجودی: ${p.stock}</div>
    </div>
  `).join('');
  dropdown.classList.remove('hidden');
}

function selectStockProduct(id, name, isCarton, unitsPerCarton) {
  document.getElementById('stockProduct').value = id;
  document.getElementById('stockProductSearch').value = name;
  document.getElementById('stockProductDropdown').innerHTML = '';
  document.getElementById('stockProductDropdown').classList.add('hidden');
  
  // Show/hide carton quantity field based on product
  const cartonQtyLabel = document.getElementById('stockCartonQtyLabel');
  const qtyLabel = document.getElementById('stockQtyLabel');
  
  if (isCarton === 1) {
    cartonQtyLabel.style.display = '';
    qtyLabel.style.display = 'none';
    document.getElementById('stockCartonQty').required = true;
    document.getElementById('stockQty').required = false;
  } else {
    cartonQtyLabel.style.display = 'none';
    qtyLabel.style.display = '';
    document.getElementById('stockCartonQty').required = false;
    document.getElementById('stockQty').required = true;
  }
}

function stockTypeLabel(type) {
  return { in: 'ورود', out: 'خروج', sale: 'فروش', adjust: 'تعدیل' }[type] || type;
}

async function stockIn() {
  const product_id = Number(document.getElementById('stockProduct').value);
  const quantity = Number(document.getElementById('stockQty').value);
  const cartonQuantity = document.getElementById('stockCartonQty').value ? Number(document.getElementById('stockCartonQty').value) : null;
  const supplierId = document.getElementById('stockSupplier').value || null;
  const purchasePrice = document.getElementById('stockPurchasePrice').value ? Number(document.getElementById('stockPurchasePrice').value) : null;
  
  if (!product_id) { showError('کالایی انتخاب نشده.'); return; }
  
  const body = {
    product_id,
    note: document.getElementById('stockNote').value.trim()
  };
  
  // Use carton quantity if provided, otherwise use regular quantity
  if (cartonQuantity !== null) {
    body.carton_quantity = cartonQuantity;
  } else {
    body.quantity = quantity;
  }
  
  if (supplierId) body.supplier_id = supplierId;
  if (purchasePrice !== null) body.purchase_price = purchasePrice;
  
  try {
    await api('/api/stock/in', {
      method: 'POST',
      body: JSON.stringify(body)
    });
    showToast('ورود موجودی ثبت شد.');
    document.getElementById('stockQty').value = '';
    document.getElementById('stockCartonQty').value = '';
    document.getElementById('stockSupplier').value = '';
    document.getElementById('stockPurchasePrice').value = '';
    document.getElementById('stockNote').value = '';
    loadStockView();
  } catch (e) { showError(e.message); }
}

async function loadSales() {
  const date = document.getElementById('salesDate').value;
  let url = '/api/sales';
  if (date) url += '?date=' + encodeURIComponent(date);
  try {
    const data = await api(url);
    const box = document.getElementById('salesTable');
    if (!data.sales.length) {
      box.innerHTML = '<p class="empty-message">فاکتوری یافت نشد.</p>';
      return;
    }
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>فاکتور</th><th>مبلغ</th><th>اقلام</th><th>صندوقدار</th><th>زمان</th><th>وضعیت</th><th>عملیات</th>
    </tr></thead><tbody>${data.sales.map((s) => {
      const isPending = s.status === 'pending';
      const badge = isPending ? '<span class="badge badge-warn">پرداخت نشده</span>' : '<span class="badge badge-ok">تصفیه شده</span>';
      let actions = `<button type="button" class="btn btn-ghost btn-sm" data-action="detail" data-sale-id="${s.id}">چاپ/جزئیات</button>`;
      if (isPending) {
         actions += ` <button type="button" class="btn btn-primary btn-sm" data-action="settle" data-sale-id="${s.id}" data-invoice="${escapeHtml(s.invoice_no)}">تصفیه</button>`;
         actions += ` <button type="button" class="btn btn-danger btn-sm" data-action="cancel" data-sale-id="${s.id}">لغو</button>`;
      }
      return `<tr>
        <td>${escapeHtml(s.invoice_no)}</td><td>${money(s.total)}</td><td>${s.item_count}</td>
        <td>${escapeHtml(s.cashier_name || '—')}</td><td>${escapeHtml(s.created_at)}</td>
        <td>${badge}</td><td>${actions}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

function clearSalesFilter() {
  document.getElementById('salesDate').value = '';
  loadSales();
}

function closeSaleDetail() {
  document.getElementById('saleDetailPanel').classList.add('hidden');
}

async function showSaleDetail(id, autoPrint = false) {
  try {
    const data = await api('/api/sales/' + id);
    document.getElementById('saleDetailPanel').classList.remove('hidden');
    document.getElementById('saleDetail').innerHTML = `
      <div style="text-align:center; border-bottom: 1px dashed #ccc; padding-bottom: 0.5rem; margin-bottom: 0.5rem;">
        <h3 style="margin:0;">فروشگاه من</h3>
        <small>${appConfig.country}</small>
      </div>
      <p><strong>فاکتور:</strong> ${escapeHtml(data.sale.invoice_no)}</p>
      <p><strong>تاریخ:</strong> <span dir="ltr">${data.sale.created_at}</span></p>
      <p><strong>صندوقدار:</strong> ${escapeHtml(data.sale.cashier_name || '—')}</p>
      <table style="width:100%; border-collapse: collapse; font-size: 0.8rem; margin-top: 0.5rem;">
        <tr style="border-bottom:1px solid #ddd;">
          <th style="text-align:right;">کالا</th>
          <th>تعداد</th>
          <th style="text-align:left;">مبلغ</th>
        </tr>
        ${data.items.map((i) => `<tr>
          <td style="text-align:right;">${escapeHtml(i.product_name)}</td>
          <td style="text-align:center;">${i.quantity}</td>
          <td style="text-align:left;">${formatNumber(i.subtotal)}</td>
        </tr>`).join('')}
      </table>
      <div style="border-top: 1px dashed #ccc; margin-top: 0.5rem; padding-top: 0.5rem; text-align: left;">
        <strong>جمع کل: ${money(data.sale.total)}</strong>
      </div>
      ${data.sale.status === 'pending' ? '<div style="margin-top:1rem; border:1px solid #000; padding:10px; text-align:center;">محل مهر حسابداری<br><small>خروج کالا فقط با مهر معتبر است</small></div>' : ''}
    `;
    if (autoPrint) {
       setTimeout(() => window.print(), 100);
    }
  } catch (e) { showError(e.message); }
}

let accountsList = [];
let employeesList = [];

async function loadAccountsSelect() {
  try {
    const data = await api('/api/accounts');
    accountsList = data.accounts;
    const opts = accountsList.map(a => `<option value="${a.id}">${escapeHtml(a.name)} (${a.currency})</option>`).join('');
    
    const expAcc = document.getElementById('expAccount');
    if (expAcc) expAcc.innerHTML = '<option value="">بدون حساب</option>' + opts;
    
    const finAcc = document.getElementById('finAccount');
    if (finAcc) finAcc.innerHTML = opts;

    const settleAcc = document.getElementById('settleAccount');
    if (settleAcc) settleAcc.innerHTML = '<option value="">انتخاب حساب / نقدی</option>' + opts;

    const txStoreAcc = document.getElementById('txStoreAccount');
    if (txStoreAcc) txStoreAcc.innerHTML = '<option value="">انتخاب حساب / نقدی</option>' + opts;
  } catch { /* ignore */ }
}

async function loadEmployeesSelect() {
  try {
    const data = await api('/api/employees');
    employeesList = data.employees;
    const opts = '<option value="">انتخاب نشده</option>' + employeesList.map(e => `<option value="${e.id}">${escapeHtml(e.name)}</option>`).join('');
    const expEmp = document.getElementById('expEmployee');
    if (expEmp) expEmp.innerHTML = opts;
  } catch { /* ignore */ }
}

async function loadEmployees() {
  try {
    const data = await api('/api/employees');
    const box = document.getElementById('employeesTable');
    if (!data.employees.length) {
      box.innerHTML = '<p class="empty-message">کارمندی یافت نشد.</p>';
      return;
    }
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>ID کارمند</th><th>نام</th><th>وظیفه</th><th>شماره تماس</th><th>معاش و دوره</th>
    </tr></thead><tbody>${data.employees.map(e => `<tr>
      <td><strong style="color:#2d6a9f;">${escapeHtml(e.employee_code || '—')}</strong></td>
      <td>${escapeHtml(e.name)}</td><td>${escapeHtml(e.role)}</td>
      <td>${escapeHtml(e.phone || '—')}</td>
      <td>${e.schedule_amount ? formatNumber(e.schedule_amount) + ' ' + e.schedule_currency + ' (' + e.schedule_cycle + ')' : formatNumber(e.salary)}</td>
    </tr>`).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

async function saveEmployee() {
  try {
    await api('/api/employees', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('empName').value,
        role: document.getElementById('empRole').value,
        salary: document.getElementById('empSalary').value,
        currency: document.getElementById('empCurrency').value,
        cycle: document.getElementById('empCycle').value,
        pay_start_date: document.getElementById('empStartDate').value,
        phone: document.getElementById('empPhone').value
      })
    });
    showToast('کارمند ثبت شد.');
    document.getElementById('employeeForm').reset();
    loadEmployees();
  } catch (e) { showError(e.message); }
}

async function loadAccounts() {
  try {
    const data = await api('/api/accounts');
    const box = document.getElementById('accountsTable');
    if (!data.accounts.length) {
      box.innerHTML = '<p class="empty-message">حسابی یافت نشد.</p>';
      return;
    }
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>نام حساب</th><th>نوع</th><th>ارز</th><th>موجودی</th>
    </tr></thead><tbody>${data.accounts.map(a => `<tr>
      <td>${escapeHtml(a.name)}</td><td>${escapeHtml(a.type)}</td>
      <td>${escapeHtml(a.currency)}</td><td dir="ltr">${formatNumber(a.balance)}</td>
    </tr>`).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

async function saveAccount() {
  try {
    await api('/api/accounts', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('accName').value,
        type: document.getElementById('accType').value,
        currency: document.getElementById('accCurrency').value,
        balance: document.getElementById('accBalance').value
      })
    });
    showToast('حساب ثبت شد.');
    document.getElementById('accountForm').reset();
    loadAccounts();
  } catch (e) { showError(e.message); }
}

async function loadExpenses() {
  try {
    const data = await api('/api/expenses');
    const box = document.getElementById('expensesTable');
    if (!data.expenses.length) {
      box.innerHTML = '<p class="empty-message">مصرفی یافت نشد.</p>';
      return;
    }
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>دسته‌بندی</th><th>مبلغ</th><th>حساب</th><th>کارمند</th><th>توضیحات</th><th>تاریخ</th>
    </tr></thead><tbody>${data.expenses.map(e => `<tr>
      <td>${escapeHtml(e.category)}</td><td dir="ltr">${formatNumber(e.amount)} ${e.currency}</td>
      <td>${escapeHtml(e.account_name || '—')}</td><td>${escapeHtml(e.employee_name || '—')}</td>
      <td>${escapeHtml(e.note || '—')}</td><td>${escapeHtml(e.created_at)}</td>
    </tr>`).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

async function saveExpense() {
  try {
    await api('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        category: document.getElementById('expCategory').value,
        amount: document.getElementById('expAmount').value,
        currency: document.getElementById('expCurrency').value,
        account_id: document.getElementById('expAccount').value || null,
        employee_id: document.getElementById('expEmployee').value || null,
        note: document.getElementById('expNote').value
      })
    });
    showToast('مصرف ثبت شد.');
    document.getElementById('expenseForm').reset();
    loadExpenses();
  } catch (e) { showError(e.message); }
}

// --- Persons & Ledger UI ---
async function loadPersons() {
  try {
    const data = await api('/api/persons');
    const box = document.getElementById('personsTable');
    if (!data.persons.length) {
      box.innerHTML = '<p class="empty-message">شخصی یافت نشد.</p>';
      return;
    }
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>نام شخص/شرکت</th><th>نوع</th><th>شماره تماس</th><th>موجودی حساب</th><th>عملیات</th>
    </tr></thead><tbody>${data.persons.map(p => {
      let balancesHtml = p.balances && p.balances.length > 0 
        ? p.balances.map(b => {
            let color = b.balance > 0 ? 'var(--success-color)' : (b.balance < 0 ? 'var(--danger-color)' : 'var(--text-secondary)');
            let prefix = b.balance > 0 ? '+' : '';
            return `<div style="color: ${color}; font-weight: bold;" dir="ltr">${prefix}${formatNumber(b.balance)} ${b.currency}</div>`;
          }).join('')
        : '<div style="color: var(--text-secondary);">0 AFN</div>';
        
      return `<tr>
      <td><strong>${escapeHtml(p.name)}</strong>${p.employee_code ? `<br><small style="color:var(--text-secondary)">${p.employee_code}</small>` : ''}</td>
      <td>${p.type === 'employee' ? '<span class="badge badge-info">کارمند</span>' : '<span class="badge badge-warn">خارجی</span>'}</td>
      <td>${escapeHtml(p.phone || '—')}</td>
      <td>${balancesHtml}</td>
      <td><button class="btn btn-ghost btn-sm" onclick="openPersonDetail(${p.id}, '${escapeHtml(p.name)}')">دفترکل</button></td>
    </tr>`}).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

async function savePerson() {
  try {
    await api('/api/persons', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('personName').value,
        phone: document.getElementById('personPhone').value,
        note: document.getElementById('personNote').value
      })
    });
    showToast('شخص جدید ثبت شد.');
    document.getElementById('personForm').reset();
    loadPersons();
  } catch (e) { showError(e.message); }
}

let currentPersonId = null;

async function openPersonDetail(id, name) {
  currentPersonId = id;
  document.getElementById('personsMainPanel').classList.add('hidden');
  document.getElementById('personDetailPanel').classList.remove('hidden');
  document.getElementById('personDetailName').textContent = 'دفترکل — ' + name;
  await loadPersonLedger(id);
}

function closePersonDetail() {
  currentPersonId = null;
  document.getElementById('personDetailPanel').classList.add('hidden');
  document.getElementById('personsMainPanel').classList.remove('hidden');
}

async function loadPersonLedger(id) {
  try {
    const data = await api(`/api/persons/${id}/ledger`);
    const box = document.getElementById('personLedgerTable');
    if (!data.transactions.length) {
      box.innerHTML = '<p class="empty-message">هیچ تراکنشی یافت نشد.</p>';
      return;
    }
    
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>زمان</th><th>نوع تراکنش</th><th>مبلغ</th><th>توضیحات</th><th>حساب فروشگاه</th>
    </tr></thead><tbody>${data.transactions.map(t => {
      let color = t.amount > 0 ? 'var(--success-color)' : (t.amount < 0 ? 'var(--danger-color)' : 'inherit');
      let prefix = t.amount > 0 ? '+' : '';
      let typeLabel = {
        'salary_accrual': 'شارژ معاش', 'payment': 'پرداخت', 'deposit': 'واریز/شارژ', 
        'withdrawal': 'برداشت', 'penalty': 'جریمه', 'payable': 'بدهکاری', 'receivable': 'طلبکاری'
      }[t.type] || t.type;
      
      return `<tr>
        <td>${escapeHtml(t.created_at)}</td>
        <td>${typeLabel}</td>
        <td style="color:${color}; font-weight:bold;" dir="ltr">${prefix}${formatNumber(t.amount)} ${t.currency}</td>
        <td>${escapeHtml(t.description)}</td>
        <td>${escapeHtml(t.store_account_name || '—')}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

function openPersonTxModal(type) {
  document.getElementById('txPersonId').value = currentPersonId;
  document.getElementById('txType').value = type;
  
  const titleMap = {
    'deposit': 'افزایش طلب (واریز شخص / شارژ حساب)',
    'payment': 'پرداخت از طرف فروشگاه (بدهی / معاش)',
    'penalty': 'کسر از حساب شخص / جریمه'
  };
  document.getElementById('personTxTitle').textContent = titleMap[type] || 'ثبت تراکنش';
  
  if (type === 'penalty') {
    document.getElementById('txStoreAccount').parentElement.style.display = 'none';
  } else {
    document.getElementById('txStoreAccount').parentElement.style.display = 'flex';
  }
  
  document.getElementById('personTxModal').classList.remove('hidden');
}

function closePersonTxModal() {
  document.getElementById('personTxModal').classList.add('hidden');
  document.getElementById('personTxForm').reset();
}

async function submitPersonTx() {
  const id = document.getElementById('txPersonId').value;
  try {
    await api(`/api/persons/${id}/transaction`, {
      method: 'POST',
      body: JSON.stringify({
        type: document.getElementById('txType').value,
        amount: document.getElementById('txAmount').value,
        currency: document.getElementById('txCurrency').value,
        store_account_id: document.getElementById('txStoreAccount').value || null,
        description: document.getElementById('txDescription').value
      })
    });
    showToast('تراکنش با موفقیت ثبت شد.');
    closePersonTxModal();
    loadPersonLedger(id);
    loadPersons(); // refresh balances behind the modal
  } catch (e) { showError(e.message); }
}

// Physical Barcode Scanner Logic
let barcodeBuffer = '';
let barcodeTimeout = null;
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
    if (e.target.id !== 'posSearch' && e.target.id !== 'productSearch') return;
  }
  
  if (e.key === 'Enter') {
    if (barcodeBuffer.length > 3) handleBarcodeScanned(barcodeBuffer);
    barcodeBuffer = '';
    return;
  }
  
  if (e.key.length === 1) {
    barcodeBuffer += e.key;
    clearTimeout(barcodeTimeout);
    barcodeTimeout = setTimeout(() => { barcodeBuffer = ''; }, 100);
  }
});

function handleBarcodeScanned(barcode) {
  const activeViewObj = document.querySelector('.view.active');
  if (!activeViewObj) return;
  const activeView = activeViewObj.id;
  
  if (activeView === 'view-pos') {
    const input = document.getElementById('posSearch');
    input.value = barcode;
    loadPosProducts().then(() => {
        if (products.length === 1) {
            addToCart(products[0].id);
            input.value = '';
            loadPosProducts();
        }
    });
  } else if (activeView === 'view-products') {
    const input = document.getElementById('productSearch');
    input.value = barcode;
    loadProducts();
  }
}

function openSettleModal(id, invoiceNo) {
  document.getElementById('settleSaleId').value = id;
  document.getElementById('settleInvoiceNo').textContent = invoiceNo;
  document.getElementById('settleModal').classList.remove('hidden');
}

function closeSettleModal() {
  document.getElementById('settleModal').classList.add('hidden');
  document.getElementById('settleForm').reset();
}

async function submitSettle() {
  const id = document.getElementById('settleSaleId').value;
  try {
    await api('/api/sales/' + id + '/settle', {
      method: 'POST',
      body: JSON.stringify({
        payment_method: document.getElementById('settlePaymentMethod').value,
        account_id: document.getElementById('settleAccount').value || null,
        tax_amount: document.getElementById('settleTax').value || 0
      })
    });
    showToast('فاکتور با موفقیت تصفیه شد.');
    closeSettleModal();
    loadSales();
  } catch(e) { showError(e.message); }
}

async function cancelSale(id) {
  if (!confirm('آیا از لغو این فاکتور و بازگرداندن کالاها به انبار مطمئن هستید؟')) return;
  try {
    await api('/api/sales/' + id + '/cancel', { method: 'POST' });
    showToast('فاکتور لغو شد.');
    loadSales();
  } catch(e) { showError(e.message); }
}

function quickOpenProductForm() {
  navigate('products');
  setTimeout(() => openProductForm(), 50);
}

// --- User Management UI ---
async function loadUsers() {
  try {
    const data = await api('/api/users');
    const box = document.getElementById('usersTable');
    if (!data.users.length) {
      box.innerHTML = '<p class="empty-message">کاربری یافت نشد.</p>';
      return;
    }
    box.innerHTML = `<table class="data-table"><thead><tr>
      <th>نام کاربری</th><th>نام کامل</th><th>نقش</th><th>وضعیت</th><th>عملیات</th>
    </tr></thead><tbody>${data.users.map(u => `
      <tr>
      <td>${escapeHtml(u.username)}</td>
      <td>${escapeHtml(u.full_name)}</td>
      <td>${u.role === 'admin' ? '<span class="badge badge-info">مدیر</span>' : '<span class="badge badge-warn">کاربر</span>'}</td>
      <td>${u.is_active ? '<span class="badge badge-success">فعال</span>' : '<span class="badge badge-danger">غیرفعال</span>'}</td>
      <td><button class="btn btn-ghost btn-sm" onclick="openUserForm(${u.id})">ویرایش</button></td>
    </tr>`).join('')}</tbody></table>`;
  } catch (e) { showError(e.message); }
}

async function loadPermissions() {
  try {
    const data = await api('/api/permissions');
    const grid = document.getElementById('permissionsGrid');
    grid.innerHTML = data.permissions.map(p => `
      <label class="checkbox-label">
        <input type="checkbox" name="permissions" value="${p.name}"> ${escapeHtml(p.description)}
      </label>
    `).join('');
  } catch (e) { showError(e.message); }
}

function openUserForm(userId = null) {
  const panel = document.getElementById('userFormPanel');
  const title = document.getElementById('userFormTitle');
  const form = document.getElementById('userForm');
  
  panel.classList.remove('hidden');
  loadPermissions();
  
  if (userId) {
    title.textContent = 'ویرایش کاربر';
    // Load user data and populate form
    api('/api/users').then(data => {
      const user = data.users.find(u => u.id === userId);
      if (user) {
        document.getElementById('userId').value = user.id;
        document.getElementById('uUsername').value = user.username;
        document.getElementById('uPassword').value = '';
        document.getElementById('uPassword').required = false;
        document.getElementById('uPassword').placeholder = 'خالی بگذارید برای تغییر نکردن';
        document.getElementById('uFullName').value = user.full_name;
        document.getElementById('uRole').value = user.role;
        document.getElementById('uIsActive').value = user.is_active;
      }
    });
  } else {
    title.textContent = 'ثبت کاربر جدید';
    form.reset();
    document.getElementById('userId').value = '';
    document.getElementById('uPassword').required = true;
    document.getElementById('uPassword').placeholder = '';
  }
}

function closeUserForm() {
  document.getElementById('userFormPanel').classList.add('hidden');
  document.getElementById('userForm').reset();
}

async function saveUser() {
  const userId = document.getElementById('userId').value;
  const password = document.getElementById('uPassword').value;
  
  const selectedPermissions = Array.from(document.querySelectorAll('input[name="permissions"]:checked'))
    .map(cb => cb.value);
  
  const body = {
    username: document.getElementById('uUsername').value,
    full_name: document.getElementById('uFullName').value,
    role: document.getElementById('uRole').value,
    is_active: document.getElementById('uIsActive').value,
    permissions: selectedPermissions
  };
  
  if (password) {
    body.password = password;
  }
  
  try {
    if (userId) {
      await api('/api/users/' + userId, {
        method: 'PUT',
        body: JSON.stringify(body)
      });
      showToast('کاربر ویرایش شد.');
    } else {
      await api('/api/users', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      showToast('کاربر جدید ثبت شد.');
    }
    closeUserForm();
    loadUsers();
  } catch (e) { showError(e.message); }
}

function applyStoredTheme() {
  const currentTheme = localStorage.getItem('theme') || 'light';
  if (currentTheme === 'dark') {
    document.body.classList.add('dark-theme');
    const moon = document.getElementById('iconMoon');
    const sun = document.getElementById('iconSun');
    if (moon) moon.classList.add('hidden');
    if (sun) sun.classList.remove('hidden');
  }
}
