# EASY API — Yandex Serverless Containers

Стартовый каркас backend API. Сейчас доступны только liveness/readiness endpoints и runner SQL-миграций. Бизнес-маршруты и новая авторизация будут добавляться поэтапно; production-приложение пока не переключено с Firebase.

## Локальный запуск

Требования: Node.js 22+, доступная PostgreSQL.

\`\`\`bash
cp .env.example .env
# Заполните DATABASE_URL и APP_ORIGINS
npm install
npm run db:migrate
npm start
\`\`\`

Проверки:
- GET /health/live — процесс отвечает.
- GET /health/ready — API может выполнить SELECT 1 в PostgreSQL.

## Переменные окружения

- DATABASE_URL — строка подключения. Не коммитить.
- DATABASE_SSL=true — включить TLS с проверкой сертификата.
- DATABASE_SSL_CA_B64 — необязательный CA-сертификат в Base64, если нужен отдельный корневой сертификат.
- APP_ORIGINS — список разрешённых origin через запятую.
- DB_POOL_MAX — лимит соединений к БД на экземпляр контейнера.
- PORT — порт, который передаёт Serverless Containers.

В production значения передаются через Lockbox / защищённые настройки контейнера. Не отключайте проверку TLS сертификата.

## Развёртывание

1. Создать приватную VPC и подсеть.
2. Создать Managed PostgreSQL в той же сети, включить защиту от удаления и автоматические резервные копии.
3. Подключить API-контейнер к VPC и разрешить соединение к PostgreSQL только из группы безопасности backend.
4. Собрать Docker-образ и загрузить его в Yandex Container Registry.
5. Создать Serverless Container, задать переменные окружения / Lockbox и разрешить только нужный публичный HTTP-вход.
6. Проверить /health/live и /health/ready.

Не открывайте PostgreSQL всему интернету. Изображения не отправляются через API — браузер будет загружать их напрямую в Object Storage по подписанному URL.

## SQL migrations

Файлы миграций располагаются в migrations/. Runner применяет их по алфавиту и записывает версию в schema_migrations. Каждая миграция выполняется транзакционно.

Перед production-применением миграция проверяется на пустой тестовой БД и на копии свежего импорта.


## Безопасный импорт Firebase export в staging

Importer по умолчанию делает dry-run: выводит только названия корней и количество верхнеуровневых записей, не выводит значения данных.

```bash
npm run import:firebase -- /secure/path/firebase-export.json
```

Для записи staging-снимка используйте явный флаг:

```bash
npm run import:firebase -- /secure/path/firebase-export.json --write
```

Отсутствие обязательных корней блокирует запись. Разрешать неполный экспорт можно только после проверки:

```bash
npm run import:firebase -- /secure/path/firebase-export.json --write --allow-missing-roots
```

Перед staging importer удаляет users_data.password и устанавливает passwordResetRequired=true. Открытые пароли в PostgreSQL не записываются. Внутри каждого Firebase root верхнеуровневые записи сохраняются отдельными staging-строками с исходным source_key; вложенные структуры остаются в JSONB соответствующей записи. Преобразование staging в рабочие таблицы — следующий этап.

Свежий экспорт храните вне публичного Git-репозитория. Для реальной миграции не используйте старый экспорт, который был закоммичен в репозитории.
