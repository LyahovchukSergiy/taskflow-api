# TaskFlow API

Навчальний backend-сервіс у межах PDP «Backend Development & Deployment 2026–2027».
Мета Цілі 1: CRUD-сервіс однієї сутності `Task` з реєстрацією, login і JWT-авторизацією
на TypeScript / NestJS / PostgreSQL, запуск через Docker Compose.

> Статус на 06.10.2026: **закрито 1 етап з 8** — каркас проєкту, strict TypeScript, `GET /health`.
> Етап 2 (конфігурація, request flow): валідація env і схема готові, лишилось пояснення автором.
> Етапи 2–4 прострочені. Дедлайн Цілі 1: 31.10.2026.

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

### Старт застосунку і валідація конфігурації

`ConfigModule.forRoot()` виконується ще під час імпорту `AppModule`, тобто до
`NestFactory.create()`. Тому помилка валідації env у стектрейсі показує кадри
завантаження модулів (`Module._compile`), а не `main.ts`.

```mermaid
sequenceDiagram
    autonumber
    participant M as main.ts
    participant CM as ConfigModule
    participant V as validateEnv()
    participant NF as NestFactory
    participant H as HTTP server

    M->>CM: import AppModule → forRoot({ isGlobal, validate })
    CM->>V: .env merged with process.env (all strings)
    V-->>CM: EnvironmentVariables (PORT: number) or Error
    M->>NF: create(AppModule)
    alt env is invalid
        NF-->>M: ExceptionHandler logs the error, process exits with code 1
    else env is valid
        NF-->>M: app (DI container built)
        M->>M: app.get(ConfigService).get('PORT')
        M->>H: app.listen(port)
    end
```

### Шлях запиту: зараз (`GET /health`)

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant E as Express
    participant R as Nest router
    participant Ctrl as HealthController
    participant S as HealthService

    C->>E: GET /health
    E->>R: parsed request
    R->>Ctrl: check()
    Ctrl->>S: check()
    S-->>Ctrl: { status, uptimeSeconds, timestamp }
    Ctrl-->>C: 200 OK, JSON serialized by Nest
```

### Шлях запиту: цільовий (етапи 15.09–20.10)

Приклад — `PATCH /tasks/42`. Шари перед контролером можуть зупинити запит; будь-який
виняток перетворює на HTTP-відповідь exception filter.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant MW as Middleware
    participant G as Guard
    participant I as Interceptor
    participant P as Pipe
    participant Ctrl as Controller
    participant S as Service
    participant ORM as Prisma Client
    participant DB as PostgreSQL
    participant F as Exception filter

    C->>MW: PATCH /tasks/42 + JWT
    Note over MW: request ID (20.10)
    MW->>G: request
    alt JWT missing or invalid (30.09)
        G-->>F: UnauthorizedException
        F-->>C: 401 Unauthorized
    end
    G->>I: request + user
    Note over I: start timer (20.10)
    I->>P: request
    alt body is invalid (15.10)
        P-->>F: BadRequestException
        F-->>C: 400 Bad Request
    end
    P->>Ctrl: UpdateTaskDto
    Ctrl->>S: update(id, dto, userId)
    S->>ORM: find task by id and ownerId
    ORM->>DB: SQL
    DB-->>ORM: row or nothing
    ORM-->>S: task or null
    alt task found
        S-->>Ctrl: updated task
        Ctrl-->>I: result
        Note over I: log method, path, status, duration
        I-->>C: 200 OK + JSON
    else task not found or owned by another user
        S-->>F: NotFoundException
        F-->>C: 404 Not Found
    end
```

| Шар | Відповідальність | Етап |
|---|---|---|
| Middleware | Сирий запит до роутингу: request ID | 20.10 |
| Guard | Пускати чи ні: перевірка JWT → 401 | 30.09 |
| Interceptor | Обгортка «до/після»: duration, лог запиту | 20.10 |
| Pipe | Валідація й перетворення вхідних даних (DTO) → 400 | 15.10 |
| Controller | Транспорт: дістає параметри, викликає сервіс; без бізнес-логіки | ✅ |
| Service | Бізнес-логіка й ownership; не знає про HTTP, кидає винятки | ✅ / 15.10 |
| Prisma Client → PostgreSQL | Доступ до даних | 15.09 |
| Exception filter | Виняток із будь-якого шару → HTTP-відповідь | 15.10 |

Порядок шарів — за [Nest request lifecycle](https://docs.nestjs.com/faq/request-lifecycle).

### Структура

```
src/
├── main.ts              # точка входу, bootstrap застосунку
├── app.module.ts        # кореневий модуль, підключає ConfigModule і HealthModule
├── config/
│   ├── env.validation.ts       # клас EnvironmentVariables + validateEnv()
│   └── env.validation.spec.ts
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

| Змінна | Обов'язкова | За замовчуванням | Допустимі значення | Опис |
|---|---|---|---|---|
| `PORT` | ні | `3000` | ціле число 1–65535 | Порт HTTP-сервера |
| `NODE_ENV` | ні | `development` | `development` \| `test` \| `production` | Режим роботи |

Змінні валідуються на старті (`src/config/env.validation.ts`): за невалідного значення
застосунок не запускається й пише, яка змінна та яке правило не пройшли.
Нову змінну треба додати одночасно в клас `EnvironmentVariables`, `.env.example` і цю таблицю.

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
| `npm run check` | `lint` + `build` + `test` — перевірка перед комітом |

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
| `ConfigModule.forRoot({ isGlobal: true, validate })` | Щоб `.env` читався й перевірявся на старті: помилка конфігурації видна одразу, а не під час першого запиту |
| Валідація env через `class-validator` + `class-transformer` | Ті самі бібліотеки знадобляться для DTO (`ValidationPipe`, етап 15.10) — одна система валідації замість двох |
| Окремий `health`-модуль замість дефолтного `AppController` | `GET /health` знадобиться для healthcheck при деплої (Ціль 2) |

## Troubleshooting

**`Cannot find module '@nestjs/config'`** — не виконано `npm install` після клонування.

**Порт зайнято (`EADDRINUSE`)** — змінити `PORT` у `.env` або звільнити порт:
`lsof -i :3000` і далі `kill <PID>`.

**`Validation failed for env: ... property PORT has failed the following constraints: isInt`** —
значення змінної в `.env` не пройшло валідацію. Назва змінної й правило (`isInt`, `min`, `isEnum`…)
є в тексті помилки; виправ значення в `.env` за таблицею вище.

**Змінна є в `.env`, але в коді `undefined`** (і в `ConfigService`, і в `process.env`) —
вона не оголошена в класі `EnvironmentVariables`. Валідація повертає лише оголошені
поля, і тільки вони потрапляють у `process.env`. Додай змінну в клас з `@Expose()`
і правилом валідації.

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
  - [x] валідація змінних середовища на старті
  - [x] схема request flow (Mermaid, розділ «Архітектура») зі шляхом помилки
  - [ ] автор пояснює схему без підказок (тест після практики)
- [ ] **15.09** PostgreSQL + Prisma, моделі `User` і `Task`, migration і seed — 🔴 прострочено
- [ ] **30.09** register / login, хешування паролів, JWT, auth guard — 🔴 прострочено
- [ ] **15.10** CRUD `Task`, DTO-валідація, обробка помилок, перевірка ownership
- [ ] **20.10** Уніфіковане логування (request ID, method, path, status, duration)
- [ ] **25.10** Swagger/OpenAPI + мінімум 10 тестів, з них 3 e2e
- [ ] **31.10** Dockerfile і Docker Compose, clean start за README, демо
