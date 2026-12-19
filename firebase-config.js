// تنظیمات فایربیس خودت رو از فایل قبلی اینجا جایگزین کن
const firebaseConfig = {
      apiKey: "AIzaSyDcC_JgHxo7jZyGe-RhOe73iHkHvqpI21M",
      authDomain: "connect-four-game-3f4a6.firebaseapp.com",
      databaseURL: "https://connect-four-game-3f4a6-default-rtdb.firebaseio.com",
      projectId: "connect-four-game-3f4a6",
      storageBucket: "connect-four-game-3f4a6.firebasestorage.app",
      messagingSenderId: "873654921103",
      appId: "1:873654921103:web:1ecdf15ba4b7d87265cdfa"
    };

// لینک مینی‌اپ تلگرام برای دعوت مستقیم دوستان
const TELEGRAM_APP_LINK = "https://t.me/DozAnjoman_bot/hDozAnjoman";

// راه‌اندازی فایربیس
firebase.initializeApp(firebaseConfig);
const db = firebase.database();
