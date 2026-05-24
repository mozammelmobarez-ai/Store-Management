const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcrypt');
const { createDb, DB_PATH } = require('./db');
const appConfig = require('./config');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const db = createDb();

app.use(express.json({ limit: '1mb' }));
app.use(session({
  secret: 'shop-management-secret-key-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 } // 24 hours
}));

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function nextInvoiceNo() {
  const prefix = 'INV-' + db.prepare("SELECT strftime('%Y%m%d', 'now', 'localtime') AS d").get().d + '-';
  const last = db
    .prepare("SELECT invoice_no FROM sales WHERE invoice_no LIKE ? ORDER BY id DESC LIMIT 1")
    .get(prefix + '%');
  let seq = 1;
  if (last) {
    const part = last.invoice_no.split('-').pop();
    seq = (parseInt(part, 10) || 0) + 1;
  }
  return prefix + String(seq).padStart(4, '0');
}

function productSelect(extraWhere = '') {
  return `
    SELECT p.*, c.name AS category_name,
      CASE WHEN p.stock <= p.min_stock THEN 1 ELSE 0 END AS is_low_stock
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    ${extraWhere}
  `;
}

function getProduct(id) {
  return db.prepare(productSelect('WHERE p.id = ?')).get(id);
}

function recordStockMovement(productId, type, quantity, note, referenceId = null, purchasePrice = null, supplierId = null) {
  db.prepare(`
    INSERT INTO stock_movements (product_id, type, quantity, note, reference_id, purchase_price, supplier_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(productId, type, quantity, note || null, referenceId, purchasePrice, supplierId);
}

// Authentication middleware
function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'لطفاً وارد سیستم شوید.' });
  }
  next();
}

// Permission checking middleware
function requirePermission(permissionName) {
  return (req, res, next) => {
    if (!req.session.userId) {
      return res.status(401).json({ error: 'لطفاً وارد سیستم شوید.' });
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.userId);
    if (!user) {
      return res.status(401).json({ error: 'کاربر پیدا نشد.' });
    }
    if (user.role === 'admin') {
      req.user = user;
      return next();
    }
    const perm = db.prepare(`
      SELECT up.granted FROM user_permissions up
      JOIN permissions p ON p.id = up.permission_id
      WHERE up.user_id = ? AND p.name = ?
    `).get(req.session.userId, permissionName);
    if (!perm || !perm.granted) {
      return res.status(403).json({ error: 'شما دسترسی به این بخش را ندارید.' });
    }
    req.user = user;
    next();
  };
}

function getUserPermissions(userId) {
  const perms = db.prepare(`
    SELECT p.name, p.section, up.granted
    FROM permissions p
    LEFT JOIN user_permissions up ON up.permission_id = p.id AND up.user_id = ?
    WHERE p.section IS NOT NULL
  `).all(userId);
  const result = {};
  for (const perm of perms) {
    if (!result[perm.section]) result[perm.section] = {};
    result[perm.section][perm.name] = perm.granted === 1;
  }
  return result;
}

function mergeSaleItems(items) {
  const merged = new Map();
  for (const item of items) {
    const productId = parseId(item.product_id);
    const quantity = Number(item.quantity);
    if (!productId || !Number.isInteger(quantity) || quantity <= 0) {
      return { error: 'آیتم سبد فروش نامعتبر است.' };
    }
    merged.set(productId, (merged.get(productId) || 0) + quantity);
  }
  if (merged.size === 0) return { error: 'سبد فروش خالی است.' };
  return { merged };
}

// ——— API (قبل از فایل‌های استاتیک) ———
app.get('/api/config', (req, res) => res.json(appConfig));

// Auth endpoints
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'نام کاربری و رمز عبور الزامی است.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1').get(username);
  if (!user) {
    return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
  }
  if (!user.password_hash) {
    return res.status(500).json({ error: 'خطا در سیستم احراز هویت. لطفاً با ادمین تماس بگیرید.' });
  }
  bcrypt.compare(password, user.password_hash, (err, result) => {
    if (err) {
      return res.status(500).json({ error: 'خطا در بررسی رمز عبور.' });
    }
    if (!result) {
      return res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
    }
    req.session.userId = user.id;
    req.session.userRole = user.role;
    const permissions = getUserPermissions(user.id);
    res.json({
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role
      },
      permissions
    });
  });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'خطا در خروج از سیستم.' });
    }
    res.json({ ok: true });
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, username, full_name, role FROM users WHERE id = ?').get(req.session.userId);
  if (!user) {
    return res.status(404).json({ error: 'کاربر پیدا نشد.' });
  }
  const permissions = getUserPermissions(user.id);
  res.json({ user, permissions });
});

// User management endpoints (admin only)
app.get('/api/users', requirePermission('manage_users'), (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.role, u.is_active, u.created_at
    FROM users u
    ORDER BY u.created_at DESC
  `).all();
  res.json({ users });
});

app.post('/api/users', requirePermission('manage_users'), (req, res) => {
  const { username, password, full_name, role, permissions } = req.body;
  if (!username || !password || !full_name) {
    return res.status(400).json({ error: 'نام کاربری، رمز عبور و نام کامل الزامی است.' });
  }
  try {
    const passwordHash = bcrypt.hashSync(password, 10);
    const result = db.prepare(`
      INSERT INTO users (username, password_hash, full_name, role)
      VALUES (?, ?, ?, ?)
    `).run(username, passwordHash, full_name, role || 'user');
    
    const userId = result.lastInsertRowid;
    
    // Grant permissions
    if (Array.isArray(permissions)) {
      const insertPerm = db.prepare('INSERT INTO user_permissions (user_id, permission_id, granted) VALUES (?, ?, 1)');
      for (const permName of permissions) {
        const perm = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permName);
        if (perm) {
          try {
            insertPerm.run(userId, perm.id);
          } catch (e) { /* Already exists */ }
        }
      }
    }
    
    res.status(201).json({ user: db.prepare('SELECT id, username, full_name, role FROM users WHERE id = ?').get(userId) });
  } catch (err) {
    if (String(err).includes('UNIQUE')) {
      return res.status(400).json({ error: 'این نام کاربری قبلاً استفاده شده است.' });
    }
    res.status(500).json({ error: 'خطا در ایجاد کاربر.' });
  }
});

app.put('/api/users/:id', requirePermission('manage_users'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  
  const { password, full_name, role, is_active, permissions } = req.body;
  
  try {
    db.exec('BEGIN IMMEDIATE');
    
    if (password) {
      const passwordHash = bcrypt.hashSync(password, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
    }
    
    if (full_name !== undefined) {
      db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(full_name, id);
    }
    
    if (role !== undefined) {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    }
    
    if (is_active !== undefined) {
      db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(is_active ? 1 : 0, id);
    }
    
    // Update permissions
    if (Array.isArray(permissions)) {
      db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(id);
      const insertPerm = db.prepare('INSERT INTO user_permissions (user_id, permission_id, granted) VALUES (?, ?, 1)');
      for (const permName of permissions) {
        const perm = db.prepare('SELECT id FROM permissions WHERE name = ?').get(permName);
        if (perm) {
          try {
            insertPerm.run(id, perm.id);
          } catch (e) { /* Ignore */ }
        }
      }
    }
    
    db.exec('COMMIT');
    res.json({ user: db.prepare('SELECT id, username, full_name, role, is_active FROM users WHERE id = ?').get(id) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    res.status(500).json({ error: 'خطا در ویرایش کاربر.' });
  }
});

app.get('/api/permissions', requireAuth, (req, res) => {
  const permissions = db.prepare('SELECT * FROM permissions ORDER BY section, name').all();
  res.json({ permissions });
});

app.get('/api/dashboard', requireAuth, (req, res) => {
  const stats = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM products WHERE is_active = 1) AS active_products,
      (SELECT COUNT(*) FROM products WHERE stock <= min_stock AND is_active = 1) AS low_stock_count,
      (SELECT COALESCE(SUM(stock * buy_price), 0) FROM products WHERE is_active = 1) AS inventory_value,
      (SELECT COUNT(*) FROM sales WHERE date(created_at) = date('now', 'localtime')) AS today_sales_count,
      (SELECT COALESCE(SUM(total), 0) FROM sales WHERE date(created_at) = date('now', 'localtime')) AS today_sales_total
  `).get();

  const lowStock = db.prepare(productSelect(
    'WHERE p.is_active = 1 AND p.stock <= p.min_stock ORDER BY p.stock ASC LIMIT 8'
  )).all();

  const recentSales = db.prepare(`
    SELECT id, invoice_no, total, item_count, payment_method, cashier_name, created_at
    FROM sales ORDER BY id DESC LIMIT 6
  `).all();

  res.json({ stats, lowStock, recentSales });
});

app.get('/api/categories', requireAuth, (req, res) => {
  res.json({
    categories: db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
      FROM categories c ORDER BY c.name
    `).all()
  });
});

app.post('/api/categories', requirePermission('manage_categories'), (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'نام دسته الزامی است.' });
  try {
    const result = db.prepare('INSERT INTO categories (name) VALUES (?)').run(name);
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(result.lastInsertRowid));
    res.status(201).json({ category });
  } catch {
    res.status(400).json({ error: 'این دسته قبلاً ثبت شده است.' });
  }
});

app.delete('/api/categories/:id', requirePermission('manage_categories'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  if (db.prepare('SELECT COUNT(*) AS c FROM products WHERE category_id = ?').get(id).c > 0) {
    return res.status(400).json({ error: 'این دسته دارای محصول است و قابل حذف نیست.' });
  }
  if (db.prepare('DELETE FROM categories WHERE id = ?').run(id).changes === 0) {
    return res.status(404).json({ error: 'دسته پیدا نشد.' });
  }
  res.json({ ok: true });
});

app.get('/api/products', requireAuth, (req, res) => {
  const search = (req.query.search || '').trim();
  const categoryId = req.query.category_id ? parseId(req.query.category_id) : null;
  const lowStock = req.query.low_stock === '1';
  const activeOnly = req.query.active !== '0';

  let sql = productSelect('WHERE 1=1');
  const params = [];
  if (activeOnly) sql += ' AND p.is_active = 1';
  if (categoryId) { sql += ' AND p.category_id = ?'; params.push(categoryId); }
  if (lowStock) sql += ' AND p.stock <= p.min_stock';
  if (search) {
    sql += ' AND (p.name LIKE ? OR p.sku LIKE ? OR IFNULL(p.barcode,\'\') LIKE ?)';
    const q = '%' + search + '%';
    params.push(q, q, q);
  }
  sql += ' ORDER BY p.name ASC';
  res.json({ products: db.prepare(sql).all(...params) });
});

app.get('/api/products/:id', requireAuth, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  const product = getProduct(id);
  if (!product) return res.status(404).json({ error: 'محصول پیدا نشد.' });
  res.json({ product });
});

function validateProduct(body, isUpdate = false) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const sku = typeof body.sku === 'string' ? body.sku.trim() : '';
  const barcode = typeof body.barcode === 'string' ? body.barcode.trim() || null : null;
  const buyPrice = Number(body.buy_price);
  const sellPrice = Number(body.sell_price);
  const stock = body.stock !== undefined ? Number(body.stock) : 0;
  const minStock = body.min_stock !== undefined ? Number(body.min_stock) : 5;
  const unit = typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim() : 'عدد';
  const categoryId = body.category_id ? parseId(body.category_id) : null;
  const isActive = body.is_active === 0 || body.is_active === false ? 0 : 1;
  const isCarton = body.is_carton === 1 || body.is_carton === true ? 1 : 0;
  const unitsPerCarton = body.units_per_carton ? Number(body.units_per_carton) : 1;

  if (!name) return { error: 'نام محصول الزامی است.' };

  if (isNaN(buyPrice) || buyPrice < 0) return { error: 'قیمت خرید معتبر نیست.' };
  if (isNaN(sellPrice) || sellPrice < 0) return { error: 'قیمت فروش معتبر نیست.' };
  if (!Number.isInteger(stock) || stock < 0) return { error: 'موجودی باید عدد صحیح باشد.' };
  if (!Number.isInteger(minStock) || minStock < 0) return { error: 'حداقل موجودی معتبر نیست.' };
  if (isCarton && (!Number.isInteger(unitsPerCarton) || unitsPerCarton < 1)) {
    return { error: 'تعداد در هر کارتن باید عدد صحیح و بزرگتر از 0 باشد.' };
  }

  return { name, sku, barcode, buyPrice, sellPrice, stock, minStock, unit, categoryId, isActive, isCarton, unitsPerCarton };
}

app.post('/api/products', requirePermission('manage_products'), (req, res) => {
  const v = validateProduct(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  try {
    let sku = v.sku;
    if (!sku) {
      const { next } = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next FROM products').get();
      sku = 'PRD-' + String(next).padStart(5, '0');
    }
    const result = db.prepare(`
      INSERT INTO products (sku, barcode, name, category_id, buy_price, sell_price, stock, min_stock, unit, is_carton, units_per_carton, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(sku, v.barcode, v.name, v.categoryId, v.buyPrice, v.sellPrice, v.stock, v.minStock, v.unit, v.isCarton, v.unitsPerCarton, v.isActive);
    const productId = Number(result.lastInsertRowid);
    if (v.stock > 0) recordStockMovement(productId, 'in', v.stock, 'موجودی اولیه');
    res.status(201).json({ product: getProduct(productId) });
  } catch {
    res.status(400).json({ error: 'کد کالا (SKU) تکراری است.' });
  }
});

app.put('/api/products/:id', requirePermission('manage_products'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  const existing = getProduct(id);
  if (!existing) return res.status(404).json({ error: 'محصول پیدا نشد.' });

  const v = validateProduct(req.body, true);
  if (v.error) return res.status(400).json({ error: v.error });

  const sku = v.sku || existing.sku;
  const stockDelta = v.stock - existing.stock;

  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare(`
      UPDATE products SET sku=?, barcode=?, name=?, category_id=?,
        buy_price=?, sell_price=?, stock=?, min_stock=?, unit=?, is_carton=?, units_per_carton=?, is_active=?
      WHERE id=?
    `).run(sku, v.barcode ?? existing.barcode, v.name, v.categoryId,
      v.buyPrice, v.sellPrice, v.stock, v.minStock, v.unit, v.isCarton, v.unitsPerCarton, v.isActive, id);

    if (stockDelta !== 0) {
      recordStockMovement(id, stockDelta > 0 ? 'in' : 'adjust', stockDelta, 'تعدیل موجودی (ویرایش کالا)');
    }
    db.exec('COMMIT');
    res.json({ product: getProduct(id) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    if (String(err).includes('UNIQUE')) {
      return res.status(400).json({ error: 'کد کالا (SKU) تکراری است.' });
    }
    console.error(err);
    res.status(500).json({ error: 'خطا در ذخیره کالا.' });
  }
});

app.patch('/api/products/:id/activate', requirePermission('manage_products'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  db.prepare('UPDATE products SET is_active = 1 WHERE id = ?').run(id);
  const product = getProduct(id);
  if (!product) return res.status(404).json({ error: 'محصول پیدا نشد.' });
  res.json({ product });
});

app.delete('/api/products/:id', requirePermission('manage_products'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(id);
  res.json({ ok: true });
});

app.post('/api/stock/in', requirePermission('manage_stock'), (req, res) => {
  const productId = parseId(req.body.product_id);
  const quantity = Number(req.body.quantity);
  const cartonQuantity = req.body.carton_quantity ? Number(req.body.carton_quantity) : null;
  const note = typeof req.body.note === 'string' ? req.body.note.trim() : 'ورود کالا به انبار';
  const supplierId = req.body.supplier_id ? parseId(req.body.supplier_id) : null;
  const purchasePrice = req.body.purchase_price ? Number(req.body.purchase_price) : null;

  if (!productId) return res.status(400).json({ error: 'محصول انتخاب نشده است.' });
  
  const product = getProduct(productId);
  if (!product) return res.status(404).json({ error: 'محصول پیدا نشد.' });

  let finalQuantity = quantity;
  
  // Handle carton input
  if (product.is_carton && cartonQuantity !== null) {
    if (!Number.isInteger(cartonQuantity) || cartonQuantity <= 0) {
      return res.status(400).json({ error: 'تعداد کارتن معتبر نیست.' });
    }
    finalQuantity = cartonQuantity * product.units_per_carton;
  } else if (!Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({ error: 'تعداد ورودی معتبر نیست.' });
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(finalQuantity, productId);
    
    // Record stock movement with purchase price and supplier
    recordStockMovement(productId, 'in', finalQuantity, note || 'ورود کالا', null, purchasePrice, supplierId);
    
    // If supplier and purchase price provided, create debt in person ledger
    if (supplierId && purchasePrice && purchasePrice > 0) {
      const totalCost = finalQuantity * purchasePrice;
      const person = db.prepare('SELECT * FROM persons WHERE id = ?').get(supplierId);
      if (person) {
        // Create payable transaction (debt to supplier)
        db.prepare(`
          INSERT INTO person_transactions (person_id, type, amount, currency, description)
          VALUES (?, 'payable', ?, ?, ?)
        `).run(supplierId, totalCost, 'AFN', `خرید کالا: ${product.name} (${finalQuantity} عدد)`);
        
        // Update person balance
        const currentBalance = db.prepare('SELECT balance FROM person_balances WHERE person_id = ? AND currency = ?').get(supplierId, 'AFN');
        if (currentBalance) {
          db.prepare('UPDATE person_balances SET balance = balance + ? WHERE person_id = ? AND currency = ?').run(totalCost, supplierId, 'AFN');
        } else {
          db.prepare('INSERT INTO person_balances (person_id, currency, balance) VALUES (?, ?, ?)').run(supplierId, 'AFN', totalCost);
        }
      }
    }
    
    db.exec('COMMIT');
    res.json({ product: getProduct(productId) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    console.error(err);
    res.status(500).json({ error: 'خطا در ثبت ورود موجودی.' });
  }
});

app.get('/api/stock/movements', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json({
    movements: db.prepare(`
      SELECT m.*, p.name AS product_name, p.sku
      FROM stock_movements m JOIN products p ON p.id = m.product_id
      ORDER BY m.id DESC LIMIT ?
    `).all(limit)
  });
});

app.get('/api/sales', requireAuth, (req, res) => {
  const date = req.query.date;
  let sql = 'SELECT * FROM sales WHERE 1=1';
  const params = [];
  if (date) { sql += ' AND date(created_at) = date(?)'; params.push(date); }
  sql += ' ORDER BY id DESC LIMIT 100';
  res.json({ sales: db.prepare(sql).all(...params) });
});

app.get('/api/sales/:id', requireAuth, (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
  if (!sale) return res.status(404).json({ error: 'فاکتور پیدا نشد.' });
  res.json({ sale, items: db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(id) });
});

app.post('/api/sales', requirePermission('manage_sales'), (req, res) => {
  try {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const cashierName = typeof req.body.cashier_name === 'string' ? req.body.cashier_name.trim() : '';
    const note = typeof req.body.note === 'string' ? req.body.note.trim() : '';

    const mergeResult = mergeSaleItems(items);
    if (mergeResult.error) return res.status(400).json({ error: mergeResult.error });

    const normalized = [];
    for (const [productId, quantity] of mergeResult.merged) {
      const product = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(productId);
      if (!product) return res.status(400).json({ error: 'محصول با شناسه ' + productId + ' یافت نشد.' });
      if (product.stock < quantity) {
        return res.status(400).json({
          error: 'موجودی «' + product.name + '» کافی نیست. موجودی: ' + product.stock
        });
      }
      normalized.push({ product, quantity });
    }

    const invoiceNo = nextInvoiceNo();
    let total = 0;
    let itemCount = 0;
    for (const { product, quantity } of normalized) {
      total += product.sell_price * quantity;
      itemCount += quantity;
    }

    let saleId;
    db.exec('BEGIN IMMEDIATE');
    try {
      const saleResult = db.prepare(`
        INSERT INTO sales (invoice_no, total, item_count, cashier_name, note, status)
        VALUES (?, ?, ?, ?, ?, 'pending')
      `).run(invoiceNo, total, itemCount, cashierName || null, note || null);

      saleId = Number(saleResult.lastInsertRowid);
      const insertItem = db.prepare(`
        INSERT INTO sale_items (sale_id, product_id, product_name, quantity, unit_price, subtotal)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      for (const { product, quantity } of normalized) {
        const subtotal = product.sell_price * quantity;
        insertItem.run(saleId, product.id, product.name, quantity, product.sell_price, subtotal);
        db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(quantity, product.id);
        recordStockMovement(product.id, 'sale', -quantity, 'فروش (رزرو) — ' + invoiceNo, saleId);
      }
      db.exec('COMMIT');
    } catch (inner) {
      try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
      throw inner;
    }

    res.status(201).json({
      sale: db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId),
      items: db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId)
    });
  } catch (err) {
    console.error('Sale error:', err);
    res.status(500).json({ error: 'خطا در ثبت فاکتور اولیه.' });
  }
});

app.post('/api/sales/:id/settle', requirePermission('manage_sales'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });

  const { payment_method, account_id, tax_amount } = req.body;
  const numTax = Number(tax_amount) || 0;
  const accId = parseId(account_id);

  db.exec('BEGIN IMMEDIATE');
  try {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
    if (!sale) throw new Error('فاکتور یافت نشد.');
    if (sale.status === 'settled') throw new Error('این فاکتور قبلاً تصفیه شده است.');

    const newTotal = sale.total + numTax;

    db.prepare(`
      UPDATE sales 
      SET status = 'settled', payment_method = ?, account_id = ?, tax_amount = ?, total = ?
      WHERE id = ?
    `).run((payment_method || 'نقدی').trim(), accId, numTax, newTotal, id);

    if (accId) {
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ?').run(newTotal, accId);
    }

    db.exec('COMMIT');
    res.json({ ok: true, sale: db.prepare('SELECT * FROM sales WHERE id = ?').get(id) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    res.status(400).json({ error: err.message || 'خطا در تصفیه حساب.' });
  }
});

app.post('/api/sales/:id/cancel', requirePermission('manage_sales'), (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });

  db.exec('BEGIN IMMEDIATE');
  try {
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
    if (!sale) throw new Error('فاکتور یافت نشد.');
    if (sale.status === 'settled') throw new Error('فاکتور تصفیه شده قابل لغو نیست.');

    const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(id);
    for (const item of items) {
      db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id);
      recordStockMovement(item.product_id, 'adjust', item.quantity, 'لغو فاکتور — ' + sale.invoice_no, id);
    }

    db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(id);
    db.prepare('DELETE FROM sales WHERE id = ?').run(id);

    db.exec('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    res.status(400).json({ error: err.message || 'خطا در لغو فاکتور.' });
  }
});

// --- Persons & Ledger API ---
app.get('/api/persons', requireAuth, (req, res) => {
  const persons = db.prepare(`
    SELECT p.*, e.employee_code 
    FROM persons p
    LEFT JOIN employees e ON e.id = p.employee_id
    WHERE p.is_active = 1
    ORDER BY p.name
  `).all();
  
  const balances = db.prepare('SELECT * FROM person_balances').all();
  const result = persons.map(p => {
    p.balances = balances.filter(b => b.person_id === p.id);
    return p;
  });
  
  res.json({ persons: result });
});

app.post('/api/persons', requirePermission('manage_persons'), (req, res) => {
  const { name, phone, note, type } = req.body;
  if (!name) return res.status(400).json({ error: 'نام شخص الزامی است.' });
  
  const result = db.prepare('INSERT INTO persons (name, phone, note, type) VALUES (?, ?, ?, ?)')
    .run(name.trim(), (phone || '').trim(), (note || '').trim(), type || 'external');
    
  res.status(201).json({ person: db.prepare('SELECT * FROM persons WHERE id = ?').get(result.lastInsertRowid) });
});

app.get('/api/persons/:id/ledger', (req, res) => {
  const id = parseId(req.params.id);
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const transactions = db.prepare(`
    SELECT t.*, a.name AS store_account_name
    FROM person_transactions t
    LEFT JOIN accounts a ON a.id = t.store_account_id
    WHERE t.person_id = ?
    ORDER BY t.id DESC LIMIT ?
  `).all(id, limit);
  res.json({ transactions });
});

app.post('/api/persons/:id/transaction', (req, res) => {
  const person_id = parseId(req.params.id);
  const { type, amount, currency, store_account_id, description } = req.body;
  const numAmount = Math.abs(Number(amount));
  
  if (!type || isNaN(numAmount) || !description) return res.status(400).json({ error: 'اطلاعات تراکنش نامعتبر است.' });
  
  let personChange = 0;
  let storeChange = 0;
  
  if (['salary_accrual', 'deposit', 'payable'].includes(type)) {
    personChange = numAmount;
    if (type === 'deposit') storeChange = numAmount;
  } else if (['payment', 'withdrawal', 'penalty', 'receivable'].includes(type)) {
    personChange = -numAmount;
    if (['payment', 'withdrawal'].includes(type)) storeChange = -numAmount;
  } else {
    personChange = numAmount;
  }
  
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = db.prepare(`
      INSERT INTO person_transactions (person_id, type, amount, currency, store_account_id, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(person_id, type, personChange, currency || 'AFN', parseId(store_account_id), description.trim());
    
    const currentBalance = db.prepare('SELECT balance FROM person_balances WHERE person_id = ? AND currency = ?').get(person_id, currency || 'AFN');
    if (currentBalance) {
      db.prepare('UPDATE person_balances SET balance = balance + ? WHERE person_id = ? AND currency = ?').run(personChange, person_id, currency || 'AFN');
    } else {
      db.prepare('INSERT INTO person_balances (person_id, currency, balance) VALUES (?, ?, ?)').run(person_id, currency || 'AFN', personChange);
    }
    
    if (store_account_id && storeChange !== 0) {
      db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ?').run(storeChange, parseId(store_account_id));
    }
    
    db.exec('COMMIT');
    res.status(201).json({ ok: true });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    res.status(500).json({ error: 'خطا در ثبت تراکنش.' });
  }
});

// --- Employees API ---
app.get('/api/employees', (req, res) => {
  const employees = db.prepare(`
    SELECT e.*, s.amount as schedule_amount, s.currency as schedule_currency, s.cycle as schedule_cycle, s.next_due_date
    FROM employees e
    LEFT JOIN salary_schedules s ON s.employee_id = e.id AND s.is_active = 1
    WHERE e.is_active = 1 ORDER BY e.name
  `).all();
  res.json({ employees });
});

app.post('/api/employees', (req, res) => {
  const { name, role, salary, phone, currency, cycle, pay_start_date } = req.body;
  if (!name) return res.status(400).json({ error: 'نام کارمند الزامی است.' });
  
  db.exec('BEGIN IMMEDIATE');
  try {
    const { next } = db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next FROM employees').get();
    const employeeCode = 'EMP-' + String(next).padStart(5, '0');
    
    const personResult = db.prepare('INSERT INTO persons (name, phone, type) VALUES (?, ?, ?)')
      .run(name.trim(), (phone || '').trim(), 'employee');
    const personId = personResult.lastInsertRowid;
    
    const empResult = db.prepare('INSERT INTO employees (person_id, name, employee_code, role, salary, phone) VALUES (?, ?, ?, ?, ?, ?)')
      .run(personId, name.trim(), employeeCode, (role || 'کارمند').trim(), Number(salary) || 0, (phone || '').trim());
    const empId = empResult.lastInsertRowid;
    
    db.prepare('UPDATE persons SET employee_id = ? WHERE id = ?').run(empId, personId);
    
    if (Number(salary) > 0) {
      db.prepare(`
        INSERT INTO salary_schedules (employee_id, person_id, amount, currency, cycle, next_due_date)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(empId, personId, Number(salary), currency || 'AFN', cycle || 'monthly', pay_start_date || new Date().toISOString().split('T')[0]);
    }
    
    db.exec('COMMIT');
    res.status(201).json({ employee: db.prepare('SELECT * FROM employees WHERE id = ?').get(empId) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    res.status(500).json({ error: 'خطا در ثبت کارمند.' });
  }
});

app.put('/api/employees/:id', (req, res) => {
  // Simplified update for now
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  const { name, role, salary, phone } = req.body;
  db.prepare('UPDATE employees SET name=?, role=?, salary=?, phone=? WHERE id=?')
    .run(name.trim(), (role || 'کارمند').trim(), Number(salary) || 0, (phone || '').trim(), id);
  res.json({ employee: db.prepare('SELECT * FROM employees WHERE id = ?').get(id) });
});

app.delete('/api/employees/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'شناسه نامعتبر است.' });
  db.prepare('UPDATE employees SET is_active = 0 WHERE id = ?').run(id);
  // Also deactivate person
  const emp = db.prepare('SELECT person_id FROM employees WHERE id = ?').get(id);
  if (emp && emp.person_id) {
    db.prepare('UPDATE persons SET is_active = 0 WHERE id = ?').run(emp.person_id);
  }
  res.json({ ok: true });
});

// --- Accounts API ---
app.get('/api/accounts', (req, res) => {
  res.json({ accounts: db.prepare('SELECT * FROM accounts WHERE is_active = 1 ORDER BY name').all() });
});

app.post('/api/accounts', (req, res) => {
  const { name, type, currency, balance } = req.body;
  if (!name) return res.status(400).json({ error: 'نام حساب الزامی است.' });
  const result = db.prepare('INSERT INTO accounts (name, type, currency, balance) VALUES (?, ?, ?, ?)')
    .run(name.trim(), (type || 'cash').trim(), (currency || 'AFN').trim(), Number(balance) || 0);
  res.status(201).json({ account: db.prepare('SELECT * FROM accounts WHERE id = ?').get(result.lastInsertRowid) });
});

// --- Expenses API ---
app.get('/api/expenses', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json({
    expenses: db.prepare(`
      SELECT e.*, emp.name AS employee_name, acc.name AS account_name
      FROM expenses e
      LEFT JOIN employees emp ON emp.id = e.employee_id
      LEFT JOIN accounts acc ON acc.id = e.account_id
      ORDER BY e.id DESC LIMIT ?
    `).all(limit)
  });
});

app.post('/api/expenses', (req, res) => {
  const { category, amount, currency, note, employee_id, account_id } = req.body;
  const numAmount = Number(amount);
  if (!category || isNaN(numAmount) || numAmount < 0) return res.status(400).json({ error: 'دسته و مبلغ معتبر الزامی است.' });
  
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = db.prepare(`
      INSERT INTO expenses (category, amount, currency, note, employee_id, account_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(category.trim(), numAmount, (currency || 'AFN').trim(), (note || '').trim(), parseId(employee_id), parseId(account_id));
    
    if (account_id) {
      db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?').run(numAmount, parseId(account_id));
    }
    db.exec('COMMIT');
    res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(result.lastInsertRowid) });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    res.status(500).json({ error: 'خطا در ثبت مصرف.' });
  }
});

// ——— فقط پوشه public ———
const BLOCKED_FILES = new Set([
  '/shop.db', '/products.db', '/server.js', '/db.js', '/config.js', '/package.json'
]);

app.use((req, res, next) => {
  if (BLOCKED_FILES.has(req.path.toLowerCase()) || req.path.startsWith('/node_modules')) {
    return res.status(404).end();
  }
  next();
});

// Serve login page for unauthenticated users accessing main app
app.use((req, res, next) => {
  if (req.path === '/' || req.path === '/index.html') {
    if (!req.session.userId && !req.path.startsWith('/api')) {
      return res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
    }
  }
  next();
});

app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  if (path.extname(req.path)) return res.status(404).end();
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'خطای داخلی سرور.' });
});

app.listen(PORT, HOST, () => {
  console.log('سیستم مدیریت فروشگاه — ' + appConfig.country);
  console.log('  واحد پول: ' + appConfig.currency.name);
  console.log('  آدرس: http://localhost:' + PORT);
  console.log('  دیتابیس: ' + DB_PATH);
});

// Auto-cleanup pending invoices older than 24h
setInterval(() => {
  try {
    const oldSales = db.prepare(`
      SELECT id, invoice_no FROM sales 
      WHERE status = 'pending' AND created_at < datetime('now', '-1 day', 'localtime')
    `).all();
    
    if (oldSales.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      for (const sale of oldSales) {
        const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(sale.id);
        for (const item of items) {
          db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(item.quantity, item.product_id);
          recordStockMovement(item.product_id, 'adjust', item.quantity, 'لغو خودکار (تایم‌اوت) — ' + sale.invoice_no, sale.id);
        }
        db.prepare('DELETE FROM sale_items WHERE sale_id = ?').run(sale.id);
        db.prepare('DELETE FROM sales WHERE id = ?').run(sale.id);
      }
      db.exec('COMMIT');
      console.log(`[Auto-Cleanup] ${oldSales.length} pending sales canceled.`);
    }
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    console.error('Auto-cleanup error:', err);
  }
}, 3600000); // Run every 1 hour

// Salary Auto-Accrual Job
setInterval(() => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const dueSchedules = db.prepare(`
      SELECT * FROM salary_schedules 
      WHERE is_active = 1 AND next_due_date <= ?
    `).all(today);
    
    if (dueSchedules.length > 0) {
      db.exec('BEGIN IMMEDIATE');
      for (const schedule of dueSchedules) {
        db.prepare(`
          INSERT INTO person_transactions (person_id, type, amount, currency, description)
          VALUES (?, 'salary_accrual', ?, ?, ?)
        `).run(schedule.person_id, schedule.amount, schedule.currency, 'شارژ خودکار معاش');
        
        const currentBalance = db.prepare('SELECT balance FROM person_balances WHERE person_id = ? AND currency = ?').get(schedule.person_id, schedule.currency);
        if (currentBalance) {
          db.prepare('UPDATE person_balances SET balance = balance + ? WHERE person_id = ? AND currency = ?').run(schedule.amount, schedule.person_id, schedule.currency);
        } else {
          db.prepare('INSERT INTO person_balances (person_id, currency, balance) VALUES (?, ?, ?)').run(schedule.person_id, schedule.currency, schedule.amount);
        }
        
        const d = new Date(schedule.next_due_date);
        if (schedule.cycle === 'monthly') d.setMonth(d.getMonth() + 1);
        else if (schedule.cycle === 'weekly') d.setDate(d.getDate() + 7);
        else if (schedule.cycle === 'biweekly') d.setDate(d.getDate() + 14);
        else d.setMonth(d.getMonth() + 1);
        
        const nextDate = d.toISOString().split('T')[0];
        db.prepare('UPDATE salary_schedules SET next_due_date = ? WHERE id = ?').run(nextDate, schedule.id);
      }
      db.exec('COMMIT');
      console.log(`[Salary-Accrual] ${dueSchedules.length} salaries accrued.`);
    }
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    console.error('Salary accrual error:', err);
  }
}, 3600000 * 12); // Check every 12 hours
