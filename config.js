// Настройки сайта Ürker. Меняйте только значения.
window.URKER_CONFIG = {
  price: 24900,                 // цена за 1 шт., ₸ [уточнить]
  whatsapp: '77085501378',      // номер WhatsApp, только цифры
  instagram: 'urker_store_kz',  // Instagram без @
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbyvSjjLhNt4o9Hy-divKttwz14SLUUxZvZaxMAvrAn6hl7NeMqAK5z4oq1mOyPQPVx-/exec', // Google Apps Script «Ürker — заказы и голоса» (см. README)

  maxQty: 9,                    // больше — через блок «Для компаний»
  maxEngraving: 20,             // символов гравировки

  // Фото вместо рисованных макетов. Ключа нет в photos — остаётся рисунок (art.js).
  // Сейчас: фото с фабрики (первый экран, зарядка, галерея). Знак Ürker (LED), гравировка, цвета
  // и конструктор — рисунки: только они показывают 7 звёзд, гравировку и перекрашиваются.
  // Свои фото: положите файлы в images/ с этими именами (или добавьте openLed/engraving/colors).
  useRealPhotos: true,
  photos: {
    hero: 'images/hero.webp',
    charging: 'images/charging.webp',
  },
  // Модели на выбор: id совпадает с models.items в content.js; фото — 4:3. Первая — по умолчанию в конструкторе.
  // Голоса «нравится» (модель и цвета) уходят в Таблицу, лист «Голоса» — нужен appsScriptUrl.
  models: [
    { id: 'classic', photo: 'images/model-classic.webp' },
    { id: 'envelope', photo: 'images/model-envelope.webp' },
    { id: 'organizer', photo: 'images/model-organizer.webp' },
    { id: 'lamp', photo: 'images/model-lamp.webp' },
  ],
};
