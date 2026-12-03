# EASY — API загрузки фотографий в Yandex Object Storage

Cloud Function выдаёт краткоживущие подписанные URL для загрузки. Фотографии передаются из браузера прямо в Object Storage; S3-ключи никогда не попадают в клиентский код.

## Сборка

Требуются Node.js 22+, npm и zip:

```bash
bash build.sh
```

## Создание Cloud Function

Из каталога проекта:

```bash
yc serverless function create --name easy-yandex-storage-api
```

Создайте сервисный аккаунт, например `easy-yandex-storage`, и назначьте ему роль `storage.editor` в каталоге с бакетом. Создайте для этого сервисного аккаунта статический ключ доступа Object Storage и сохраните Access Key ID и Secret Access Key.

Соберите ZIP и создайте версию:

```bash
yc serverless function version create \
  --function-name easy-yandex-storage-api \
  --runtime nodejs22 \
  --entrypoint index.handler \
  --memory 256m \
  --execution-timeout 10s \
  --source-path ./function.zip
```

В настройках версии задайте переменные окружения:

- `APP_ORIGIN=https://titan1997kostik.github.io`
- `FIREBASE_DATABASE_URL=https://easy-f555c-default-rtdb.europe-west1.firebasedatabase.app`
- `YC_BUCKET=easy-stock-product-photos`
- `YC_ACCESS_KEY_ID=<Access Key ID сервисного аккаунта>`
- `YC_SECRET_ACCESS_KEY=<Secret Access Key сервисного аккаунта>`

Секретный ключ вводится только в защищённые настройки Cloud Function. Не добавляйте его в GitHub, HTML, JavaScript или чаты.

Разрешите публичный HTTPS-вызов функции:

```bash
yc serverless function allow-unauthenticated-invoke --name easy-yandex-storage-api
```

URL функции отображается в консоли и имеет вид:

`https://functions.yandexcloud.net/<FUNCTION_ID>`

Вставьте этот URL в корневой файл `yandex-storage-config.js` в переменную `window.EASY_YANDEX_STORAGE_API_URL`.

## Примечания

- Runtime: Node.js 22. Код AWS SDK собирается esbuild в один компактный файл перед упаковкой, чтобы уменьшить ZIP-архив.
- Поддерживаемые типы: JPEG, PNG, WebP.
- Максимальный размер: 8 МБ; URL действует 10 минут.
- Для карточек используется публичное чтение объектов, но листинг бакета остаётся закрытым.
- API проверяет роль и организацию по существующей базе учётных записей Firebase, чтобы не менять текущую модель входа EASY в рамках миграции хранилища.
