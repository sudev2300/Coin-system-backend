const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const nodemailer = require('nodemailer');

const app = express();
const port = process.env.PORT || 3000;

// 1. الاتصال بقاعدة البيانات MongoDB (الرابط الصحيح)
mongoose.connect('mongodb+srv://coin-system-backend:A8xs4gkHlKQfdlLO@cluster0.a6lwijj.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0')
  .then(() => console.log('Connected to MongoDB!'))
  .catch(err => console.error('Could not connect to MongoDB:', err));

// 2. تعريف مخططات قاعدة البيانات
const UserSchema = new mongoose.Schema({
  username: String,
  coins: { type: Number, default: 0 },
  isSuspended: { type: Boolean, default: false },
  failedAttempts: { type: Number, default: 0 },
  lastAttempt: { type: Date, default: Date.now }
});

const TransactionSchema = new mongoose.Schema({
  userId: mongoose.Schema.Types.ObjectId,
  amount: Number,
  type: String, 
  description: String,
  timestamp: { type: Date, default: Date.now },
  status: { type: String, enum: ['قيد المراجعة', 'مكتملة', 'مرفوضة'], default: 'قيد المراجعة' },
  receiptImage: String,
});

const HackerAttemptSchema = new mongoose.Schema({
  userId: mongoose.Schema.Types.ObjectId,
  attemptType: String,
  timestamp: { type: Date, default: Date.now },
  ipAddress: String
});

const User = mongoose.model('User', UserSchema);
const Transaction = mongoose.model('Transaction', TransactionSchema);
const HackerAttempt = mongoose.model('HackerAttempt', HackerAttemptSchema);

// 3. إعداد Multer لرفع الإيصالات
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/receipts/');
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});
const upload = multer({ storage: storage });

app.use(express.json());
app.use('/uploads/receipts', express.static(path.join(__dirname, 'uploads/receipts')));

// إعداد Nodemailer Transporter
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'hjk873160@gmail.com',
        pass: 'ywkwcwflhawetcag'
    }
});

// 4. بناء نقاط النهاية (Endpoints)

// A. نقطة نهاية الشحن
app.post('/api/recharge', upload.single('receiptImage'), async (req, res) => {
  try {
    const { userId, paymentMethod, amount } = req.body;
    const receiptImage = req.file ? `/uploads/receipts/${req.file.filename}` : null;
    
    // 1. التحقق الأمني من المستخدم
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).send('المستخدم غير موجود.');
    }
    
    if (user.isSuspended) {
      return res.status(403).send('تم تعليق حسابك بسبب محاولات مشبوهة. يرجى التواصل مع الدعم الفني.');
    }

    // 2. التحقق من صحة الطلب
    if (!userId || !amount) {
      return res.status(400).send('بيانات غير مكتملة.');
    }
    
    // 3. التحقق من وجود صورة إيصال (نقطة الضعف المحتملة)
    if (!receiptImage) {
      // تسجيل محاولة اختراق
      await HackerAttempt.create({
        userId,
        attemptType: 'recharge-without-receipt',
        ipAddress: req.ip || 'unknown'
      });

      // زيادة عدد المحاولات الفاشلة للمستخدم
      user.failedAttempts += 1;
      user.lastAttempt = Date.now();

      // تحديد عدد المحاولات المسموح بها قبل التعليق
      const ATTEMPT_THRESHOLD = 5;
      if (user.failedAttempts >= ATTEMPT_THRESHOLD) {
        user.isSuspended = true;
        await user.save();
        return res.status(403).send('تم تعليق حسابك بسبب كثرة المحاولات الفاشلة.');
      } else {
        await user.save();
        return res.status(400).send('لا يمكن إتمام الطلب، يجب إرفاق صورة إيصال. هذه المحاولة قد تؤدي إلى تعليق حسابك.');
      }
    }

    // 4. إذا كان الطلب صالحًا، إعادة تعيين عدد المحاولات الفاشلة
    if (user.failedAttempts > 0) {
      user.failedAttempts = 0;
      await user.save();
    }

    // 5. إنشاء المعاملة وإرسال الإيميل (المنطق الأصلي)
    const newTransaction = new Transaction({
      userId,
      amount,
      type: 'شحن',
      description: `طلب شحن بمبلغ ${amount} كوينزة عبر ${paymentMethod}`,
      receiptImage,
      status: 'قيد المراجعة',
    });

    await newTransaction.save();

    const mailOptions = {
        from: 'hjk873160@gmail.com',
        to: 'hjk873160@gmail.com',
        subject: 'طلب شحن جديد',
        html: `
            <h3>تفاصيل طلب شحن جديد</h3>
            <p><strong>معرف المستخدم:</strong> ${userId}</p>
            <p><strong>المبلغ:</strong> ${amount} كوينزة</p>
            <p><strong>طريقة الدفع:</strong> ${paymentMethod}</p>
            <p><strong>تاريخ الطلب:</strong> ${new Date().toLocaleString()}</p>
            ${receiptImage ? `<p><strong>صورة الإيصال:</strong> <a href="${process.env.REPL_URL}${receiptImage}">اضغط هنا لعرض الإيصال</a></p>` : ''}
        `
    };

    transporter.sendMail(mailOptions, (error, info) => {
        if (error) {
            console.error('Error sending email:', error);
        } else {
            console.log('Email sent:', info.response);
        }
    });

    res.status(200).json({ message: 'تم إرسال طلب الشحن بنجاح. يرجى الانتظار للمراجعة.' });
  } catch (error) {
    res.status(500).send('حدث خطأ أثناء معالجة طلب الشحن.');
  }
});

// B. نقطة نهاية نتائج الألعاب
app.post('/api/game/result', async (req, res) => {
  try {
    const { userId, gameName, coinsChange } = req.body;
    
    const user = await User.findById(userId);
    if (!user) {
        return res.status(404).send('المستخدم غير موجود.');
    }
    
    // التحقق من حالة التعليق قبل أي عملية
    if (user.isSuspended) {
        return res.status(403).send('تم تعليق حسابك بسبب محاولات مشبوهة.');
    }

    if (!userId || !gameName || coinsChange === undefined) {
      return res.status(400).send('بيانات غير مكتملة.');
    }

    await User.findByIdAndUpdate(userId, { $inc: { coins: coinsChange } });

    const newTransaction = new Transaction({
      userId,
      amount: coinsChange,
      type: 'لعبة',
      description: `كسبت في لعبة ${gameName}`,
      status: 'مكتملة',
    });
    await newTransaction.save();

    res.status(200).json({ message: 'تم تحديث رصيد الكوينزات بنجاح.' });
  } catch (error) {
    res.status(500).send('حدث خطأ أثناء معالجة نتيجة اللعبة.');
  }
});

// C. نقطة نهاية جلب رصيد الكوينزات
app.get('/api/user/balance/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).send('المستخدم غير موجود.');
    }
    
    if (user.isSuspended) {
        return res.status(403).json({ message: 'تم تعليق الحساب.' });
    }

    res.status(200).json({ totalCoins: user.coins });
  } catch (error) {
    res.status(500).send('حدث خطأ أثناء جلب رصيد الكوينزات.');
  }
});

// D. نقطة نهاية جلب سجل الكوينزات
app.get('/api/user/history/:userId', async (req, res) => {
  try {
    const history = await Transaction.find({ userId: req.params.userId }).sort({ timestamp: -1 });
    res.status(200).json({ history });
  } catch (error) {
    res.status(500).send('حدث خطأ أثناء جلب سجل العمليات.');
  }
});

app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});