const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');

const DB_PATH = path.join(__dirname, 'shop.db');

console.log('⚠️  در حال حذف دیتابیس فعلی...');
if (fs.existsSync(DB_PATH)) {
  fs.unlinkSync(DB_PATH);
  console.log('✓ دیتابیس حذف شد.');
} else {
  console.log('✓ دیتابیس وجود نداشت.');
}

console.log('✓ دیتابیس جدید در راه‌اندازی اولیه ایجاد خواهد شد.');
console.log('✓ برای راه‌اندازی سیستم، دستور زیر را اجرا کنید:');
console.log('  npm start');
console.log('');
console.log('اطلاعات ورود پیش‌فرض:');
console.log('  نام کاربری: admin');
console.log('  رمز عبور: admin123');
