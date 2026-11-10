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
| База даних | PostgreSQL 18 (`postgres:18-alpine`) у Docker Compose |
| ORM | Prisma (з'явиться до 15.09.2026) |
| Тести | Jest (unit) + Supertest (e2e) |
| Контейнеризація | Docker Compose — поки лише сервіс `db`; Dockerfile для API — до 31.10.2026 |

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

Потрібні: Node 24 (`nvm`), запущений Docker Desktop.

1. Залежності:

   ```bash
   nvm use
   npm install
   ```

2. Конфіг: скопіюй приклад і впиши свій пароль бази в **обидва** місця —
   `POSTGRES_PASSWORD` і `DATABASE_URL`. Пароль генеруй, а не вигадуй: символи
   `@ : / # ?` зламають `DATABASE_URL`.

   ```bash
   cp .env.example .env
   openssl rand -hex 16
   ```

3. База (команда чекає, поки healthcheck скаже `healthy`):

   ```bash
   docker compose up -d --wait db
   ```

4. API:

   ```bash
   npm run start:dev
   ```

Перевірка:

```bash
curl http://localhost:3000/health
```

Відповідь: `{"status":"ok","uptimeSeconds":3,"timestamp":"2026-08-11T09:00:00.000Z"}`.

> Поки що застосунок до бази не підключається: Prisma з'являється в межах етапу 15.09.

## База даних (Docker Compose)

`compose.yaml` описує один сервіс `db`: образ `postgres:18-alpine`, порт `5432:5432`,
іменований volume `pgdata` і healthcheck `pg_isready`. Логін, пароль і назву бази
Compose бере з `.env` (`POSTGRES_*`); якщо змінної немає, старт зупиняється з її назвою.

| Команда | Що робить | Дані |
|---|---|---|
| `docker compose up -d --wait db` | створити й запустити базу, дочекатися `healthy` | лишаються |
| `docker compose ps` | стан контейнера: `Up … (healthy)` | — |
| `docker compose logs -f db` | лог бази наживо (`Ctrl+C` зупиняє лише показ) | — |
| `docker compose exec db psql -U taskflow -d taskflow` | консоль бази (вихід — `\q`) | — |
| `docker compose stop db` / `start db` | зупинити / запустити той самий контейнер | лишаються |
| `docker compose down` | видалити контейнер і мережу | лишаються |
| `docker compose down -v` | те саме + видалити volume | **зникають** |

`POSTGRES_*` застосовуються **лише при першому старті** з порожнім volume. Змінив
пароль у `.env` пізніше — база про це не дізнається; потрібен `docker compose down -v`
і запуск заново.

## Environment variables

| Змінна | Обов'язкова | За замовчуванням | Допустимі значення | Опис |
|---|---|---|---|---|
| `PORT` | ні | `3000` | ціле число 1–65535 | Порт HTTP-сервера |
| `NODE_ENV` | ні | `development` | `development` \| `test` \| `production` | Режим роботи |
| `POSTGRES_USER` | так (Compose) | — | рядок | Користувач бази; читає лише Docker Compose |
| `POSTGRES_PASSWORD` | так (Compose) | — | рядок, бажано hex | Пароль бази; читає лише Docker Compose. **Секрет** |
| `POSTGRES_DB` | так (Compose) | — | рядок | Назва бази; читає лише Docker Compose |
| `DATABASE_URL` | так | — | `postgresql://user:password@host:port/db` | Рядок підключення; мають збігатися з `POSTGRES_*`. Читатимуть Prisma CLI і Nest. **Секрет** |

Змінні, які читає застосунок, валідуються на старті (`src/config/env.validation.ts`):
за невалідного значення застосунок не запускається й пише, яка змінна та яке правило не пройшли.
Таку змінну треба додати одночасно в клас `EnvironmentVariables`, `.env.example` і цю таблицю.
`POSTGRES_*` застосунок не використовує, тому в класі їх немає — їх перевіряє сам Compose.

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
| `npm run test:e2e` | End-to-end тести. Піднімають увесь `AppModule` разом із підключенням до бази, тому спершу `docker compose up -d --wait db`. Прапорець `--experimental-vm-modules` потрібен Jest, щоб завантажити query compiler Prisma через `import()`; рядок `ExperimentalWarning` у виводі очікуваний |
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
| PostgreSQL 18 у Docker Compose, поки лише сервіс `db` | Версія й налаштування бази описані у файлі в git і відтворюються однією командою — на відміну від Homebrew чи Postgres.app. Мажор фіксуємо тегом `18-alpine`, як Node і Nest. API контейнеризуємо на етапі 31.10 — додавши сервіс у той самий файл |
| Volume монтується в `/var/lib/postgresql`, а не в `/var/lib/postgresql/data` | В образах 18+ змінилася структура даних (`PGDATA=/var/lib/postgresql/18/docker`); зі старим шляхом із туторіалів контейнер не стартує |
| Healthcheck `pg_isready -h localhost` | Під час ініціалізації образ піднімає тимчасовий сервер лише на unix-сокеті; перевірка по TCP стає `healthy` тільки для справжнього сервера — того, до якого ходять клієнти |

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

**`Cannot connect to the Docker daemon` / `failed to connect to the docker API`** —
Docker Desktop не запущено. Відкрий його й дочекайся «Engine running».

**`required variable POSTGRES_… is missing a value`** — змінної немає в `.env`
(або вона порожня). Порівняй `.env` з `.env.example`.

**`Bind for 0.0.0.0:5432 failed: port is already allocated`** — порт 5432 на Mac зайнятий
іншим Postgres (`lsof -nP -iTCP:5432 -sTCP:LISTEN`). Зупини його або зміни ліву частину
`ports` (напр. `"5433:5432"`) і порт у `DATABASE_URL`.

**`Error: in 18+, these Docker images are configured to store database data in a format…`** —
volume змонтовано за старим шляхом `/var/lib/postgresql/data`. Має бути `/var/lib/postgresql`.

**`password authentication failed for user`** після зміни пароля в `.env` — volume створено
зі старим паролем. `docker compose down -v` і `docker compose up -d --wait db` (дані бази зникнуть).

## Відомі обмеження

- База піднімається в Docker, але застосунок до неї ще не підключений (Prisma — у роботі).
- Немає авторизації та CRUD — заплановано на наступні етапи.
- Немає структурованого логування — етап до 20.10.2026.
- Немає Swagger — етап до 25.10.2026.

## Журнал етапів (Ціль 1)

- [x] **14.08** Репозиторій, NestJS у strict TS, README, `.env.example`, `GET /health`
- [x] **31.08** Модулі та конфігурація середовища; схема request flow — ✅ 06.10 (із запізненням)
  - [x] `ConfigModule.forRoot({ isGlobal: true })` читає `.env`
  - [x] валідація змінних середовища на старті
  - [x] схема request flow (Mermaid, розділ «Архітектура») зі шляхом помилки
  - [x] автор пояснює схему без підказок (тест після практики)
- [ ] **15.09** PostgreSQL + Prisma, моделі `User` і `Task`, migration і seed — 🔴 прострочено
  - [x] PostgreSQL 18 у Docker Compose: volume, healthcheck, змінні з `.env`
  - [ ] Prisma 7: встановлення й конфігурація
  - [ ] моделі `User` і `Task`, initial migration
  - [ ] ідемпотентний seed
  - [ ] `PrismaService` у Nest, `DATABASE_URL` у валідації env
- [ ] **30.09** register / login, хешування паролів, JWT, auth guard — 🔴 прострочено
- [ ] **15.10** CRUD `Task`, DTO-валідація, обробка помилок, перевірка ownership
- [ ] **20.10** Уніфіковане логування (request ID, method, path, status, duration)
- [ ] **25.10** Swagger/OpenAPI + мінімум 10 тестів, з них 3 e2e
- [ ] **31.10** Dockerfile і Docker Compose, clean start за README, демо
