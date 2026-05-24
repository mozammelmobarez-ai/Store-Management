const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'shop.db');
const LEGACY_DB_PATH = path.join(__dirname, 'products.db');

function warnAboutLegacyDatabase() {
  if (!fs.existsSync(LEGACY_DB_PATH)) return;
  console.warn('');
  console.warn('⚠️  فایل products.db پیدا شد — این برنامه از آن استفاده نمی‌کند!');
  console.warn('   دیتابیس فعال: shop.db');
  console.warn('   اگر کالا یا فروشی در برنامه نیست، داده‌ها احتمالاً در products.db مانده‌اند.');
  console.warn('   راه‌حل: فقط با npm start کار کنید و shop.db را نگه دارید؛ products.db را rename کنید.');
  console.warn('');
}

function createDb() {
  const db = new DatabaseSync(DB_PATH);

  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      barcode TEXT,
      name TEXT NOT NULL,
      category_id INTEGER,
      buy_price REAL NOT NULL DEFAULT 0 CHECK (buy_price >= 0),
      sell_price REAL NOT NULL DEFAULT 0 CHECK (sell_price >= 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      min_stock INTEGER NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
      unit TEXT NOT NULL DEFAULT 'عدد',
      is_carton INTEGER NOT NULL DEFAULT 0,
      units_per_carton INTEGER NOT NULL DEFAULT 1 CHECK (units_per_carton >= 1),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      total REAL NOT NULL CHECK (total >= 0),
      item_count INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT,
      cashier_name TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price REAL NOT NULL CHECK (unit_price >= 0),
      subtotal REAL NOT NULL CHECK (subtotal >= 0),
      FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('in', 'out', 'sale', 'adjust')),
      quantity INTEGER NOT NULL,
      note TEXT,
      reference_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS persons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL DEFAULT 'external',
      employee_id INTEGER,
      name TEXT NOT NULL,
      phone TEXT,
      note TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS person_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'AFN',
      balance REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
      UNIQUE(person_id, currency)
    );

    CREATE TABLE IF NOT EXISTS person_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'AFN',
      store_account_id INTEGER,
      description TEXT NOT NULL,
      reference_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE,
      FOREIGN KEY (store_account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS salary_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL,
      person_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'AFN',
      cycle TEXT NOT NULL DEFAULT 'monthly',
      next_due_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
      FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id INTEGER,
      name TEXT NOT NULL,
      employee_code TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'کارمند',
      salary REAL NOT NULL DEFAULT 0,
      phone TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'cash',
      currency TEXT NOT NULL DEFAULT 'AFN',
      balance REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      currency TEXT NOT NULL DEFAULT 'AFN',
      note TEXT,
      employee_id INTEGER,
      account_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS financial_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('payable', 'receivable', 'transfer')),
      amount REAL NOT NULL CHECK (amount >= 0),
      currency TEXT NOT NULL DEFAULT 'AFN',
      account_id INTEGER,
      entity_name TEXT NOT NULL,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      section TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      granted INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE,
      UNIQUE(user_id, permission_id)
    );

    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
    CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(created_at);
    CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_stock_product ON stock_movements(product_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(created_at);
    CREATE INDEX IF NOT EXISTS idx_person_tx_date ON person_transactions(created_at);
  `);

  migrateDb(db);
  seedIfEmpty(db);
  warnAboutLegacyDatabase();
  return db;
}

function migrateDb(db) {
  // Safe migrations for existing tables
  try {
    db.exec("ALTER TABLE sales ADD COLUMN status TEXT NOT NULL DEFAULT 'pending';");
    db.exec("UPDATE sales SET status = 'settled';"); // existing sales are considered settled
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE sales ADD COLUMN tax_amount REAL NOT NULL DEFAULT 0;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE sales ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec("ALTER TABLE employees ADD COLUMN employee_code TEXT NOT NULL DEFAULT '';");
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE employees ADD COLUMN person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE products ADD COLUMN is_carton INTEGER NOT NULL DEFAULT 0;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE products ADD COLUMN units_per_carton INTEGER NOT NULL DEFAULT 1;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE stock_movements ADD COLUMN purchase_price REAL;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE stock_movements ADD COLUMN supplier_id INTEGER REFERENCES persons(id) ON DELETE SET NULL;');
  } catch (e) { /* Column already exists */ }

  try {
    db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT;');
    const users = db.prepare('SELECT id, password FROM users').all();
    for (const user of users) {
      if (user.password && !user.password_hash) {
        db.prepare('UPDATE users SET password_hash = password WHERE id = ?').run(user.id);
      }
    }
  } catch (e) { /* Column already exists or error */ }
}

function seedIfEmpty(db) {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM products').get();
  if (count > 0) {
    // Seed permissions if they don't exist
    const permCount = db.prepare('SELECT COUNT(*) AS count FROM permissions').get().count;
    if (permCount === 0) {
      seedPermissions(db);
    }
    // Seed default admin user if no users exist
    const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    if (userCount === 0) {
      seedDefaultAdmin(db);
    }
    return;
  }

  const categories = ['خوراکی', 'نوشیدنی', 'بهداشتی', 'متفرقه'];
  const insertCat = db.prepare('INSERT INTO categories (name) VALUES (?)');
  for (const name of categories) {
    insertCat.run(name);
  }

  const catRows = db.prepare('SELECT id, name FROM categories').all();
  const catMap = Object.fromEntries(catRows.map((c) => [c.name, c.id]));

  const insertProduct = db.prepare(`
    INSERT INTO products (sku, barcode, name, category_id, buy_price, sell_price, stock, min_stock, unit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // قیمت‌ها به افغانی (AFN) — نمونه برای فروشگاه در افغانستان
  const samples = [
    ['SKU-001', '1001', 'برنج ۱۰ کیلویی', 'خوراکی', 1200, 1450, 25, 5, 'عدد'],
    ['SKU-002', '1002', 'روغن ۱.۸ لیتر', 'خوراکی', 175, 210, 40, 10, 'عدد'],
    ['SKU-003', '1003', 'شیر ۱ لیتر', 'خوراکی', 42, 55, 60, 15, 'عدد'],
    ['SKU-004', '1004', 'آب معدنی', 'نوشیدنی', 12, 18, 100, 20, 'عدد'],
    ['SKU-005', '1005', 'نوشابه', 'نوشیدنی', 28, 38, 48, 12, 'عدد'],
    ['SKU-006', '1006', 'مایع ظرفشویی', 'بهداشتی', 75, 95, 30, 8, 'عدد'],
    ['SKU-007', '1007', 'دستمال کاغذی', 'بهداشتی', 38, 50, 35, 10, 'عدد'],
    ['SKU-008', '1008', 'باتری قلمی', 'متفرقه', 55, 75, 20, 5, 'عدد']
  ];

  for (const row of samples) {
    insertProduct.run(
      row[0], row[1], row[2], catMap[row[3]], row[4], row[5], row[6], row[7], row[8]
    );
  }

  // Seed default account
  const { accountCount } = db.prepare('SELECT COUNT(*) AS accountCount FROM accounts').get();
  if (accountCount === 0) {
    db.prepare("INSERT INTO accounts (name, type, currency, balance) VALUES ('صندوق اصلی فروشگاه', 'cash', 'AFN', 0)").run();
  }

  // Seed permissions
  seedPermissions(db);
  // Seed default admin user
  seedDefaultAdmin(db);
}

function seedPermissions(db) {
  const permissions = [
    { name: 'view_dashboard', description: 'مشاهده داشبورد', section: 'dashboard' },
    { name: 'view_pos', description: 'دسترسی به صندوق فروش', section: 'pos' },
    { name: 'view_products', description: 'مشاهده کالاها', section: 'products' },
    { name: 'manage_products', description: 'مدیریت کالاها (افزودن/ویرایش/حذف)', section: 'products' },
    { name: 'view_stock', description: 'مشاهده ورود موجودی', section: 'stock' },
    { name: 'manage_stock', description: 'مدیریت ورود موجودی', section: 'stock' },
    { name: 'view_sales', description: 'مشاهده فاکتورها', section: 'sales' },
    { name: 'manage_sales', description: 'مدیریت فاکتورها', section: 'sales' },
    { name: 'view_categories', description: 'مشاهده دسته‌بندی‌ها', section: 'categories' },
    { name: 'manage_categories', description: 'مدیریت دسته‌بندی‌ها', section: 'categories' },
    { name: 'view_expenses', description: 'مشاهده مصارف', section: 'expenses' },
    { name: 'manage_expenses', description: 'مدیریت مصارف', section: 'expenses' },
    { name: 'view_employees', description: 'مشاهده کارمندان', section: 'employees' },
    { name: 'manage_employees', description: 'مدیریت کارمندان', section: 'employees' },
    { name: 'view_accounts', description: 'مشاهده حساب‌ها', section: 'accounts' },
    { name: 'manage_accounts', description: 'مدیریت حساب‌ها', section: 'accounts' },
    { name: 'view_persons', description: 'مشاهده حساب اشخاص', section: 'persons' },
    { name: 'manage_persons', description: 'مدیریت حساب اشخاص', section: 'persons' },
    { name: 'manage_users', description: 'مدیریت کاربران سیستم', section: 'users' }
  ];

  const insertPerm = db.prepare('INSERT INTO permissions (name, description, section) VALUES (?, ?, ?)');
  for (const perm of permissions) {
    try {
      insertPerm.run(perm.name, perm.description, perm.section);
    } catch (e) { /* Permission already exists */ }
  }
}

function seedDefaultAdmin(db) {
  const bcrypt = require('bcrypt');
  const passwordHash = bcrypt.hashSync('admin123', 10);
  try {
    const result = db.prepare('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
      .run('admin', passwordHash, 'مدیر سیستم', 'admin');
    
    // Grant all permissions to admin
    const permissions = db.prepare('SELECT id FROM permissions').all();
    const insertUserPerm = db.prepare('INSERT INTO user_permissions (user_id, permission_id, granted) VALUES (?, ?, 1)');
    for (const perm of permissions) {
      try {
        insertUserPerm.run(result.lastInsertRowid, perm.id);
      } catch (e) { /* Already granted */ }
    }
  } catch (e) { /* Admin already exists */ }
}

module.exports = { createDb, DB_PATH };
