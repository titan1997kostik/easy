# Yandex Object Storage для фотографий EASY

## Бакет
- Имя: `easy-stock-product-photos-titan1997`
- Класс: Standard
- Ограничение: 10 GB
- Публично доступны только GET отдельного объекта; листинг бакета и настройки закрыты.
- Endpoint: `https://storage.yandexcloud.net`
- Префикс объектов: `stock-products/<org>/<product>/<uuid>.<ext>`

## Cloud Function
Исходный код обработчика находится в `yandex-function/index.js`.
Создайте Cloud Function со следующими параметрами:
- Имя: `easy-photo-api`
- Среда: Node.js 22
- Точка входа: `index.main`
- Память: 256 MB
- Таймаут: 30 секунд
- Сервисный аккаунт: `easy-photo-uploader` с ролью `storage.uploader` в каталоге
- Сделать функцию публичной (роль `functions.functionInvoker` для `system:allUsers`).

Код функции принимает JSON с base64-изображением (максимум 2 MB после сжатия), проверяет пользователя через Firebase Realtime Database и загружает объект в Yandex Object Storage с IAM-токеном сервисного аккаунта.

## Подключение к приложению
После создания функции скопируйте её HTTPS URL (формат `https://functions.yandexcloud.net/<function-id>`) в `r2-config.js`:
```js
window.EASY_PHOTO_API_URL = "https://functions.yandexcloud.net/<function-id>";
```
Функция должна разрешать CORS для `https://titan1997kostik.github.io`.

## Проверка
1. Откройте `<function-url>` в браузере. Ответ должен содержать `ok: true`.
2. Создайте тестовую карточку с JPEG/PNG/WebP фотографией.
3. Убедитесь, что объект появляется в Object Storage, а URL фотографии открывается на другом устройстве.
4. Проверьте замену фото продавцом.

Фотографии перед отправкой автоматически сжимаются приложением. При ошибке загрузки карточку можно сохранить без фотографии и добавить её позже.
