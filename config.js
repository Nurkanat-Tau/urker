// Настройки сайта Ürker. Меняйте только значения.
window.URKER_CONFIG = {
  price: 24900,                 // цена за 1 шт., ₸ [уточнить]
  whatsapp: '77085501378',      // номер WhatsApp, только цифры
  instagram: 'urker_store_kz',  // Instagram без @
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbyvSjjLhNt4o9Hy-divKttwz14SLUUxZvZaxMAvrAn6hl7NeMqAK5z4oq1mOyPQPVx-/exec', // Google Apps Script «Ürker — заказы и голоса» (см. README)

  maxQty: 9,                    // больше — через блок «Для компаний»
  maxEngraving: 20,             // символов гравировки
  readyWeeks: [3, 4],           // срок готовности в неделях — по нему сайт показывает ориентировочные даты (как delivery в content.js)

  // Фото вместо рисованных макетов. Ключа нет в photos — остаётся рисунок (art.js).
  // Сейчас: фото с фабрики (первый экран, зарядка, галерея). Знак Ürker (LED), гравировка, цвета
  // и конструктор — рисунки: только они показывают 7 звёзд, гравировку и перекрашиваются.
  // Свои фото: положите файлы в images/ с этими именами (или добавьте openLed/engraving/colors).
  useRealPhotos: false,
  photos: {
    // hero: 'images/hero.webp',
    // charging: 'images/charging.webp',
  },
  // Модели на выбор: id совпадает с models.items в content.js и рисунками в art.js. Первая — по умолчанию в конструкторе.
  // Голоса «нравится» (модель и цвета) уходят в Таблицу, лист «Голоса» — нужен appsScriptUrl.
  models: [
    { id: 'classic' },
    { id: 'envelope' },
    { id: 'organizer' },
    { id: 'lamp' },
  ],

  // Онлайн-оплата. Пусто — оплата через Kaspi после подтверждения в WhatsApp (как сейчас).
  // Чтобы включить: договор с CloudPayments (Казахстан), затем provider: 'cloudpayments' и publicId из личного кабинета.
  // API Secret сюда НЕ писать — только в Apps Script → Настройки проекта → Свойства скрипта: CP_PUBLIC_ID, CP_API_SECRET.
  payment: {
    provider: '',     // '' | 'cloudpayments'
    publicId: '',     // Public ID терминала (не секретный)
  },
};
