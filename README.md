# TaskFlow API

Навчальний backend-сервіс у межах PDP «Backend Development & Deployment 2026–2027».
Мета Цілі 1: CRUD-сервіс однієї сутності `Task` з реєстрацією, login і JWT-авторизацією
на TypeScript / NestJS / PostgreSQL, запуск через Docker Compose.

> Статус на 04.10.2026: **закрито 1 етап з 8** — каркас проєкту, strict TypeScript, `GET /health`.
> Етап 2 (модулі та конфігурація) виконано частково; етапи 2–4 прострочені. Дедлайн Цілі 1: 31.10.2026.

---

## Стек

| Шар | Технологія |
|---|---|
| Runtime | Node.js 24 LTS (зафіксовано в `.nvmrc` та `engines`) |
| Мова | TypeScript 5.x, `strict: true` |
| Фреймворк | NestJS 11 |
| База даних | PostgreSQL (з'явиться до 15.09.2026) |
| ORM | Prisma (з'явиться до 15.09.2026) |
| Тести | Jest (unit) + Supertest (e2e) |
| Контейнеризація | Docker + Docker Compose (до 31.10.2026) |

## Архітектура

Поки що є один модуль. Цільовий шлях запиту, який має бути реалізований до 31.08:

```
HTTP request
   → Controller   (маршрут, парсинг, DTO-валідація)
   → Service      (бізнес-логіка)
   → Prisma Client
   → PostgreSQL
   → response
```

Поточна структура:

```
src/
├── main.ts              # точка входу, bootstrap застосунку
├── app.module.ts        # кореневий модуль, підключає ConfigModule і HealthModule
└── health/
    ├── health.module.ts
    ├── health.controller.ts   # GET /health
    ├── health.service.ts
    └── health.controller.spec.ts
test/
└── app.e2e-spec.ts      # e2e-перевірка GET /health
```

## Запуск локально

```bash
nvm use              # Node 24 з .nvmrc
npm install
cp .env.example .env
npm run start:dev
```

Перевірка:

```bash
curl http://localhost:3000/health
# {"status":"ok","uptimeSeconds":3,"timestamp":"2026-08-11T09:00:00.000Z"}
```

## Environment variables

| Змінна | Обов'язкова | За замовчуванням | Опис |
|---|---|---|---|
| `PORT` | ні | `3000` | Порт HTTP-сервера |
| `NODE_ENV` | ні | `development` | Режим роботи |

Повний перелік — у `.env.example`. Файл `.env` **не потрапляє в git**.
Секрети (паролі БД, `JWT_SECRET`) зберігаються лише локально в `.env`,
а на етапі деплою — у налаштуваннях платформи.

## Скрипти

| Команда | Що робить |
|---|---|
| `npm run start:dev` | Запуск у watch-режимі |
| `npm run build` | Компіляція в `dist/` |
| `npm run lint` | ESLint з автовиправленням |
| `npm run format` | Prettier |
| `npm test` | Unit-тести |
| `npm run test:e2e` | End-to-end тести |
| `npm run test:cov` | Покриття тестами |

## Приклади запитів

### GET /health

```http
GET http://localhost:3000/health
```

Відповідь `200 OK`:

```json
{
  "status": "ok",
  "uptimeSeconds": 42,
  "timestamp": "2026-08-11T09:00:00.000Z"
}
```

*Решта ендпоінтів (`/auth/register`, `/auth/login`, `/tasks`) з'являться до 15.10.2026.*

## Прийняті технічні рішення

| Рішення | Причина |
|---|---|
| `strict: true` у `tsconfig.json` | Вимога PDP; Nest за замовчуванням вимикає `strict`, `noImplicitAny` і `strictBindCallApply` |
| Node зафіксовано на 24 LTS | Node 26 стає Active LTS у жовтні 2026 — оновлення має бути контрольованим, а не випадковим |
| Залишаємось на NestJS 11 | Nest 12 очікується в Q3 2026; міграція посеред Цілі 1 — зайвий ризик |
| `ConfigModule.forRoot({ isGlobal: true })` | Щоб `.env` узагалі читався. Валідація env-змінних — окремий крок до 31.08 |
| Окремий `health`-модуль замість дефолтного `AppController` | `GET /health` знадобиться для healthcheck при деплої (Ціль 2) |

## Troubleshooting

**`Cannot find module '@nestjs/config'`** — не виконано `npm install` після клонування.

**Порт зайнято (`EADDRINUSE`)** — змінити `PORT` у `.env` або звільнити порт:
`lsof -i :3000` і далі `kill <PID>`.

**Невірна версія Node** — перевірити `node -v`, має бути `v24.x`. Якщо ні: `nvm use`.

**ESLint лається на типи** — правила `recommendedTypeChecked` вимагають, щоб файл був
у `tsconfig`. Перевір, що файл лежить у `src/` або `test/`.

## Відомі обмеження

- Немає бази даних, авторизації та CRUD — заплановано на наступні етапи.
- Немає структурованого логування — етап до 20.10.2026.
- Немає Swagger — етап до 25.10.2026.

## Журнал етапів (Ціль 1)

- [x] **14.08** Репозиторій, NestJS у strict TS, README, `.env.example`, `GET /health`
- [ ] **31.08** Модулі та конфігурація середовища; схема request flow — 🟡 частково, 🔴 прострочено
  - [x] `ConfigModule.forRoot({ isGlobal: true })` читає `.env`
  - [ ] валідація змінних середовища на старті
  - [ ] схема request flow намальована й пояснена
- [ ] **15.09** PostgreSQL + Prisma, моделі `User` і `Task`, migration і seed — 🔴 прострочено
- [ ] **30.09** register / login, хешування паролів, JWT, auth guard — 🔴 прострочено
- [ ] **15.10** CRUD `Task`, DTO-валідація, обробка помилок, перевірка ownership
- [ ] **20.10** Уніфіковане логування (request ID, method, path, status, duration)
- [ ] **25.10** Swagger/OpenAPI + мінімум 10 тестів, з них 3 e2e
- [ ] **31.10** Dockerfile і Docker Compose, clean start за README, демо
