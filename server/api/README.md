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
