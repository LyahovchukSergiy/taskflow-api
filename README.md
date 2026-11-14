# TaskFlow API

Навчальний backend-сервіс у межах PDP «Backend Development & Deployment 2026–2027».
Мета Цілі 1: CRUD-сервіс однієї сутності `Task` з реєстрацією, login і JWT-авторизацією
на TypeScript / NestJS / PostgreSQL, запуск через Docker Compose.

> Статус на 14.11.2026: **закрито 4 етапи з 8** (каркас і `GET /health`; конфігурація й request flow;
> PostgreSQL + Prisma; авторизація: register, login, JWT, guard). Етапи 5–8 прострочені:
> дедлайн Цілі 1 (31.10.2026) минув.

---

## Стек

| Шар | Технологія |
|---|---|
| Runtime | Node.js 24 LTS (зафіксовано в `.nvmrc` та `engines`) |
| Мова | TypeScript 6.0 (`~6.0`), `strict: true` |
| Фреймворк | NestJS 12 (застосунок — CommonJS) |
| База даних | PostgreSQL 18 (`postgres:18-alpine`) у Docker Compose |
| ORM | Prisma 7.10.1 (`prisma`, `@prisma/client`, `@prisma/adapter-pg`; версії зафіксовані точно) |
| Авторизація | `@nestjs/jwt` 12.0.5 (JWT, HS256) + `argon2` 0.45.2 (хеш паролів, argon2id); версії зафіксовані точно |
| Тести | Jest (unit) + Supertest (e2e) |
| Контейнеризація | Docker Compose — поки лише сервіс `db`; Dockerfile для API — до 31.10.2026 |

## Архітектура

### Старт застосунку і валідація конфігурації

`ConfigModule.forRoot()` викликається ще під час імпорту `AppModule`, тобто до
`NestFactory.create()`, і одразу запускає `validateEnv`. Тому помилка валідації env у
стектрейсі показує кадри завантаження модулів (`Module._compile`), а не `main.ts`.
У `@nestjs/config` 12 `forRoot` асинхронний: помилку він загортає в проміс, і в лозі вона
з'являється вже після `Starting Nest application...`, але до першого `InstanceLoader`.

Друга точка відмови — база. `PrismaService.onModuleInit()` виконує `SELECT 1` ще до
`app.listen()`: якщо база недоступна, порт не відкривається, а процес завершується з кодом 1.

```mermaid
sequenceDiagram
    autonumber
    participant M as main.ts
    participant CM as ConfigModule
    participant V as validateEnv()
    participant NF as NestFactory
    participant PS as PrismaService
    participant DB as PostgreSQL
    participant H as HTTP server

    M->>CM: import AppModule → forRoot({ isGlobal, validate })
    CM->>V: .env merged with process.env (all strings)
    V-->>CM: EnvironmentVariables (PORT, DATABASE_URL, JWT_*) or Error
    alt env is invalid
        CM-->>M: ExceptionHandler logs the error, process exits with code 1
    end
    M->>NF: create(AppModule)
    NF->>PS: new PrismaService(ConfigService) → PrismaPg adapter
    NF-->>M: app (DI container built)
    M->>M: app.enableShutdownHooks()
    M->>PS: app.listen() → init → onModuleInit()
    PS->>DB: $connect() + SELECT 1
    alt database unreachable or wrong password
        DB-->>M: ECONNREFUSED / 28P01, process exits with code 1
    else database answers
        M->>H: listen(port)
    end
    Note over M,PS: Ctrl+C / SIGTERM → onModuleDestroy() → $disconnect()
```

### Модель даних

```mermaid
erDiagram
    users ||--o{ tasks : "owns (ON DELETE CASCADE)"
    users {
        int id PK "autoincrement"
        text email UK
        text passwordHash
        timestamp createdAt "DEFAULT now()"
        timestamp updatedAt "set by Prisma Client"
    }
    tasks {
        int id PK "autoincrement"
        text title
        text description "nullable"
        TaskStatus status "TODO, IN_PROGRESS or DONE; DEFAULT TODO"
        int ownerId FK "indexed"
        timestamp createdAt "DEFAULT now()"
        timestamp updatedAt "set by Prisma Client"
    }
```

Джерело правди — `prisma/schema.prisma`; SQL — у `prisma/migrations/`. Колонки названі
в camelCase, тому в `psql` їх пишуть у лапках: `where "ownerId" = 1`.

### Авторизація: три запити

Register один раз створює користувача, login обмінює пароль на токен, далі кожен
захищений запит несе токен у заголовку `Authorization: Bearer …`. Пароль після login
мережею більше не їде, а захищений запит до бази не йде зовсім: guard перевіряє лише
підпис і термін дії токена (stateless).

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant P as ValidationPipe
    participant A as AuthController
    participant S as AuthService
    participant U as UsersService
    participant DB as PostgreSQL

    Note over C,DB: ① POST /auth/register {email, password}
    C->>G: request
    G->>P: @Public() → pass
    P->>A: RegisterDto (email lower-cased)
    A->>S: register(dto)
    S->>S: argon2 hash(password)
    S->>U: create({ email, passwordHash })
    U->>DB: INSERT users
    alt email taken (P2002)
        S-->>C: 409 Conflict
    else created
        S-->>C: 201 { id, email, createdAt }, no hash
    end

    Note over C,DB: ② POST /auth/login {email, password}
    C->>G: request
    G->>P: @Public() → pass
    P->>A: LoginDto
    A->>S: login(dto)
    S->>U: findByEmail(email)
    U->>DB: SELECT … WHERE email = $1
    alt user missing or argon2 verify fails
        S-->>C: 401 "Invalid email or password" (same body for both)
    else password matches
        S->>S: sign({ sub: id, email }, JWT_SECRET)
        S-->>C: 200 { accessToken }
    end

    Note over C,DB: ③ GET /auth/me, header Authorization: Bearer eyJ…
    C->>G: request
    alt no token, bad signature or expired
        G-->>C: 401 Unauthorized
    else token valid
        G->>A: request.user = { id, email }
        A-->>C: 200 { id, email } via @CurrentUser()
    end
```

`AuthGuard` зареєстровано глобально (`APP_GUARD`): **усе закрито за замовчуванням**,
відкрите позначено `@Public()` — це `GET /health`, `POST /auth/register` і `POST /auth/login`.
Новий контролер без `@Public()` одразу захищений, навіть якщо про guard забули.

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
    alt JWT missing or invalid (✅)
        G-->>F: UnauthorizedException
        F-->>C: 401 Unauthorized
    end
    G->>I: request + user
    Note over I: start timer (20.10)
    I->>P: request
    alt body is invalid (✅ ValidationPipe)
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
| Guard | Пускати чи ні: перевірка JWT → 401 (`AuthGuard`, глобальний) | ✅ |
| Interceptor | Обгортка «до/після»: duration, лог запиту | 20.10 |
| Pipe | Валідація й перетворення вхідних даних (DTO) → 400 (`ValidationPipe`, глобальний) | ✅ / DTO задач — 15.10 |
| Controller | Транспорт: дістає параметри, викликає сервіс; без бізнес-логіки | ✅ |
| Service | Бізнес-логіка й ownership; не знає про HTTP, кидає винятки | ✅ / 15.10 |
| Prisma Client → PostgreSQL | Доступ до даних (`PrismaService`) | ✅ |
| Exception filter | Виняток із будь-якого шару → HTTP-відповідь | 15.10 |

Порядок шарів — за [Nest request lifecycle](https://docs.nestjs.com/faq/request-lifecycle).
Наслідок: guard стоїть перед pipe, тож запит без токена з невалідним тілом отримає **401**,
а не 400 — до валідації він не дійде.

### Структура

```
compose.yaml             # сервіс db: PostgreSQL 18
prisma7.config.ts        # конфіг Prisma CLI: .env, схема, міграції, команда seed
prisma/
├── schema.prisma        # моделі User і Task, enum TaskStatus — джерело правди
├── migrations/          # SQL-міграції (у git, рев'юються як код)
└── seed.ts              # ідемпотентні демо-дані: 2 користувачі × 3 задачі
src/
├── main.ts              # точка входу, bootstrap застосунку, shutdown hooks
├── app.module.ts        # кореневий модуль: ConfigModule, HealthModule, AuthModule, APP_PIPE
├── auth/
│   ├── auth.module.ts          # JwtModule.registerAsync, APP_GUARD
│   ├── auth.controller.ts      # POST /auth/register, POST /auth/login, GET /auth/me
│   ├── auth.service.ts         # argon2 hash / verify, P2002 → 409, однаковий 401, підпис JWT
│   ├── auth.service.spec.ts
│   ├── auth.guard.ts           # Bearer → verifyAsync → request.user; @Public() пропускає
│   ├── auth.types.ts           # JwtPayload, AuthUser, AuthenticatedRequest, PublicUser
│   ├── public.decorator.ts     # @Public()
│   ├── current-user.decorator.ts  # @CurrentUser()
│   └── dto/                    # RegisterDto, LoginDto, @NormalizeEmail()
├── users/
│   ├── users.module.ts         # imports PrismaModule, exports UsersService
│   └── users.service.ts        # findByEmail, create — єдине місце, що ходить у таблицю users
├── config/
│   ├── env.validation.ts       # клас EnvironmentVariables + validateEnv()
│   └── env.validation.spec.ts
├── generated/prisma/    # згенерований Prisma Client (не в git, створює postinstall)
├── health/
│   ├── health.module.ts
│   ├── health.controller.ts   # GET /health
│   ├── health.service.ts
│   └── health.controller.spec.ts
└── prisma/
    ├── prisma.module.ts       # provider + export, без @Global()
    └── prisma.service.ts      # PrismaClient у DI: адаптер, SELECT 1 на старті, disconnect
test/
└── app.e2e-spec.ts      # e2e-перевірка GET /health (потребує запущеної бази)
```

## Запуск локально

Потрібні: Node 24 (`nvm`), запущений Docker Desktop.

1. Залежності (`postinstall` одразу генерує Prisma Client у `src/generated/prisma`):

   ```bash
   nvm use
   npm ci
   ```

2. Конфіг: скопіюй приклад і впиши свій пароль бази в **обидва** місця —
   `POSTGRES_PASSWORD` і `DATABASE_URL`. Пароль генеруй, а не вигадуй: символи
   `@ : / # ?` зламають `DATABASE_URL`. Окремо згенеруй `JWT_SECRET`: у прикладі він
   порожній навмисно, і без нього API не стартує.

   ```bash
   cp .env.example .env
   openssl rand -hex 16   # → POSTGRES_PASSWORD і пароль у DATABASE_URL
   openssl rand -hex 32   # → JWT_SECRET
   ```

3. База (команда чекає, поки healthcheck скаже `healthy`):

   ```bash
   docker compose up -d --wait db
   ```

4. Таблиці й демо-дані. `migrate deploy` лише застосовує SQL-файли з `prisma/migrations/`;
   seed можна запускати скільки завгодно разів, результат той самий:

   ```bash
   npx prisma migrate deploy
   npx prisma db seed
   ```

5. API (на старті перевіряє з'єднання з базою):

   ```bash
   npm run start:dev
   ```

Перевірка:

```bash
curl http://localhost:3000/health
```

Відповідь: `{"status":"ok","uptimeSeconds":3,"timestamp":"2026-08-11T09:00:00.000Z"}`.

Seed створює `alice@example.com` і `bob@example.com` по 3 задачі в кожного. Пароль обох —
`SEED_USER_PASSWORD` з `.env`; seed зберігає його argon2-хеш і оновлює хеш при кожному запуску.
Одразу після seed ними можна залогінитись (див. «Приклади запитів»).

## Prisma: команди

| Команда | Коли запускати | Потрібна база |
|---|---|---|
| `npx prisma format` / `validate` | після правки `schema.prisma` | ні |
| `npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` | подивитися SQL до створення міграції | ні |
| `npx prisma migrate dev --name <name>` | змінив схему → створити й застосувати нову міграцію (лише локально) | так |
| `npx prisma generate` | після кожної зміни схеми: у Prisma 7 `migrate dev` його **не** запускає | ні |
| `npx prisma migrate deploy` | застосувати наявні міграції (clean start, Docker, продакшн) | так |
| `npx prisma migrate status` | які міграції застосовано | так |
| `npx prisma db seed` | заповнити демо-даними; у Prisma 7 лише явно | так |
| `npx prisma migrate reset` | стерти базу й прогнати міграції заново (лише локально; seed після нього — окремо) | так |
| `npx prisma studio` | переглянути дані в браузері | так |

Структуру бази змінюємо **лише** через `schema.prisma` і міграції. Правки таблиць напряму
(`psql`, DBeaver) Prisma помітить як drift і запропонує скинути базу.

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
| `DATABASE_URL` | так | — | `postgresql://` або `postgres://` URL; хост без TLD (`localhost`, `db`) дозволено | Рядок підключення; логін, пароль і база мають збігатися з `POSTGRES_*`. Читають Prisma CLI і seed (через `prisma7.config.ts`) та Nest (`PrismaService`). **Секрет** |
| `JWT_SECRET` | так | — | рядок ≥ 32 символів; генерувати `openssl rand -hex 32` | Ключ HMAC (HS256) для підпису й перевірки access-токенів; читає Nest (`JwtModule`). Зміна ключа робить усі видані токени невалідними. **Секрет** |
| `JWT_EXPIRES_IN_SECONDS` | ні | `3600` | ціле число ≥ 60 | Час життя access-токена в секундах; читає Nest (`JwtModule`) |
| `SEED_USER_PASSWORD` | так (seed) | — | рядок | Пароль демо-користувачів `alice@` і `bob@`; читає лише `prisma/seed.ts`, API її не бачить. Не секрет, але й не в коді |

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
| `npm test` | Unit-тести. Як і всі jest-скрипти, запускає Jest з `--experimental-vm-modules` (див. «Прийняті технічні рішення»); рядок `ExperimentalWarning` у виводі очікуваний |
| `npm run test:e2e` | End-to-end тести. Піднімають увесь `AppModule` разом із підключенням до бази, тому спершу `docker compose up -d --wait db` |
| `npm run test:cov` | Покриття тестами |
| `npm run check` | `lint` + `build` + `test` — перевірка перед комітом |
| `postinstall` | Запускається сам після `npm install` / `npm ci`: `prisma generate` |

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

### POST /auth/register

```bash
curl -s -X POST localhost:3000/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"Carol@Example.com","password":"carol-password-1"}'
```

Відповідь `201 Created` — email нормалізовано, хешу у відповіді немає:

```json
{ "id": 3, "email": "carol@example.com", "createdAt": "2026-11-14T17:00:20.529Z" }
```

### POST /auth/login

```bash
curl -s -X POST localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","password":"demo-password-123"}'
```

Відповідь `200 OK`: `{ "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.…" }`.
Токен зручно одразу покласти в змінну терміналу:

```bash
TOKEN=$(curl -s -X POST localhost:3000/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","password":"demo-password-123"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).accessToken')
```

### GET /auth/me (захищений)

```bash
curl -s localhost:3000/auth/me -H "Authorization: Bearer $TOKEN"
```

Відповідь `200 OK`: `{ "id": 1, "email": "alice@example.com" }` — дані з токена, без запиту до бази.

Payload токена лише закодований, а не зашифрований — прочитати його можна без секрету:

```bash
node -e 'console.log(JSON.parse(Buffer.from(process.argv[1].split(".")[1], "base64url")))' "$TOKEN"
# { sub: 1, email: 'alice@example.com', iat: …, exp: … }   (exp − iat = JWT_EXPIRES_IN_SECONDS)
```

### Коди помилок

| Код | Коли | Хто відповідає | Тіло (приклад) |
|---|---|---|---|
| 400 | тіло не відповідає DTO або має зайве поле | `ValidationPipe` | `{"message":["email must be an email"],"error":"Bad Request","statusCode":400}` — `message` є масивом усіх порушень |
| 401 | немає / зламаний / прострочений / чужий токен | `AuthGuard` | `{"message":"Unauthorized","statusCode":401}` |
| 401 | невідомий email **або** неправильний пароль | `AuthService.login` | `{"message":"Invalid email or password","error":"Unauthorized","statusCode":401}` — однакове для обох випадків |
| 409 | email уже зареєстрований | `AuthService.register` (Prisma `P2002`) | `{"message":"Email is already registered","error":"Conflict","statusCode":409}` |
| 500 | непередбачене: впала база тощо | вбудований exception filter | `{"statusCode":500,"message":"Internal server error"}` — деталі лише в лозі сервера |

*Ендпоінти `/tasks` з'являться на наступному етапі.*

## Прийняті технічні рішення

| Рішення | Причина |
|---|---|
| `strict: true` у `tsconfig.json` | Вимога PDP; Nest за замовчуванням вимикає `strict`, `noImplicitAny` і `strictBindCallApply` |
| Node зафіксовано на 24 LTS | Node 26 стає Active LTS у жовтні 2026 — оновлення має бути контрольованим, а не випадковим |
| NestJS 12, застосунок лишається CommonJS | Оновлено 13.11.2026 перед етапом авторизації. Пакети Nest 12 — лише ESM; Node 24 завантажує їх із CommonJS через `require(esm)`, тож `"type": "module"` і `.js` в імпортах не потрібні |
| TypeScript `~6.0`, а не `latest` | `@nestjs/schematics` 12 вимагає TS ≥ 6, `typescript-eslint` — `<6.1`, а `typescript@latest` уже 7.x |
| `rootDir` явно: `./` у `tsconfig.json`, `./src` у `tsconfig.build.json` | TS 6 більше не вгадує корінь вихідних файлів (`TS5011`). Для збірки корінь — `src/`, інакше `dist/src/main.js` замість `dist/main.js` |
| `"types": ["node", "jest"]` у `tsconfig.json` | У TS 6 `types` за замовчуванням `[]`: без списку `describe`/`expect` і типи Node «зникають», і ESLint сипле `no-unsafe-call` |
| `baseUrl` прибрано | Застарілий у TS 6 (`TS5101`), а path-аліасів у проєкті немає |
| `ConfigModule.forRoot({ isGlobal: true, validate })` | Щоб `.env` читався й перевірявся на старті: помилка конфігурації видна одразу, а не під час першого запиту |
| Валідація env через `class-validator` + `class-transformer` | Ті самі бібліотеки працюють і для DTO (`ValidationPipe`) — одна система валідації замість двох |
| Окремий `health`-модуль замість дефолтного `AppController` | `GET /health` знадобиться для healthcheck при деплої (Ціль 2) |
| PostgreSQL 18 у Docker Compose, поки лише сервіс `db` | Версія й налаштування бази описані у файлі в git і відтворюються однією командою — на відміну від Homebrew чи Postgres.app. Мажор фіксуємо тегом `18-alpine`, як Node і Nest. API контейнеризуємо на етапі 31.10 — додавши сервіс у той самий файл |
| Volume монтується в `/var/lib/postgresql`, а не в `/var/lib/postgresql/data` | В образах 18+ змінилася структура даних (`PGDATA=/var/lib/postgresql/18/docker`); зі старим шляхом із туторіалів контейнер не стартує |
| Healthcheck `pg_isready -h localhost` | Під час ініціалізації образ піднімає тимчасовий сервер лише на unix-сокеті; перевірка по TCP стає `healthy` тільки для справжнього сервера — того, до якого ходять клієнти |
| Prisma 7.10.1, точні версії без `^` | На npm `prisma@latest` — це `8.0.0-rc`, а `@prisma/client@latest` — 7.10.1: встановлення без версії дало б несумісну пару CLI і клієнта |
| `dotenv@17.4.1` і `tsx` у devDependencies | `dotenv` читає `.env` для Prisma CLI — та сама версія, що вже йде з `@nestjs/config`. `tsx` запускає `seed.ts` (`ts-node` з ним не впорався) |
| Клієнт генерується в `src/generated/prisma`, не в git | Код однозначно відтворюється зі схеми; `postinstall` генерує його після кожного `npm ci` |
| `importFileExtension = ""` у генераторі | Інакше Jest не знаходить імпорти `./x.js` у згенерованому коді |
| `prisma` і `prisma7.config.ts` виключені з `tsconfig.build.json` | Файли поза `src/` змінюють корінь збірки: `dist/src/main.js` замість `dist/main.js`, і `start:prod` падає |
| `id` — `Int` з автоінкрементом, `status` — enum, `@@map` для таблиць | Короткі id у логах і URL; від чужих задач захищає перевірка ownership, а не «невгадуваний» id. Enum не пропустить невідомий статус. `user` — зарезервоване слово в PostgreSQL |
| `@@index([ownerId])`, `onDelete: Cascade` | PostgreSQL не індексує FK сам, а кожен запит до задач фільтрує за власником. Задача без власника не має сенсу |
| Seed: `upsert` за email + `deleteMany`/`createMany` задач у транзакції | Ідемпотентність: повторний запуск не падає на `@unique` і не дублює задачі |
| `SELECT 1` в `onModuleInit` після `$connect()` | З адаптером `PrismaPg` сам `$connect()` з'єднання не відкриває (пул лінивий) — без запиту API стартував би без бази (fail fast) |
| `PrismaModule` без `@Global()` | Модулі, що ходять у базу, імпортують його явно — залежності видно |
| `app.enableShutdownHooks()` | Без нього Nest ігнорує SIGINT/SIGTERM і не викликає `onModuleDestroy` → `$disconnect()` |
| Усі jest-скрипти з `--experimental-vm-modules` | Jest завантажує ESM-пакети Nest 12 (`require(esm)`) і query compiler Prisma (`import()`) лише з цим прапорцем |
| Хеш паролів — `argon2` (argon2id), не bcrypt і не `node:crypto` | Перший вибір OWASP; memory-hard (64 MiB на хеш), тож перебір на GPU дорогий. Сіль і параметри живуть у самому рядку хешу — окрема колонка не потрібна. bcrypt не memory-hard і мовчки обрізає пароль до 72 байтів; `scrypt` з `node:crypto` вимагав би самому зберігати сіль і формат |
| Власний `AuthGuard` на `JwtService`, без Passport | ~40 рядків, які видно цілком: заголовок → `verifyAsync` → `request.user`. Одна залежність замість трьох; переваги Passport (OAuth-стратегії) поза scope |
| Guard глобальний (`APP_GUARD`) + `@Public()` | «Закрито за замовчуванням»: забутий декоратор робить ендпоінт захищеним, а не відкритим. Пошук `@Public()` дає повний список відкритих маршрутів |
| `APP_GUARD` в `AuthModule`, а не в `AppModule` | Guard потребує `JwtService`, а `JwtModule` зареєстровано саме тут; `APP_GUARD` однаково діє на весь застосунок |
| `JwtModule.registerAsync` з `ConfigService` | Секрет береться з уже провалідованого конфігу; синхронний `register({ secret: process.env… })` читав би сирий рядок ще до валідації |
| `JWT_EXPIRES_IN_SECONDS` (число), а не `JWT_EXPIRES_IN=1h` | Тип `expiresIn` у `jsonwebtoken` — `StringValue \| number`; рядок із `ConfigService` під `strict` не проходить, а число валідується `@IsInt() @Min(60)` |
| `ValidationPipe` як `APP_PIPE` в `AppModule`, а не `useGlobalPipes()` у `main.ts` | e2e-тести будують застосунок з `AppModule` без `main.ts` — і мають валідувати так само. Прапорці: `whitelist` + `forbidNonWhitelisted` (зайве поле → 400), `transform` (екземпляр DTO і `@Transform`) |
| DTO в контролерах — звичайний `import`, не `import type` | `ValidationPipe` бере клас із метаданих `design:paramtypes`; з type-only імпортом там `Object`, і валідація мовчки вимикається |
| Email нормалізується в DTO (`trim` + `toLowerCase`) | `Alice@Example.com` і `alice@example.com` — один користувач; база й сервіс завжди бачать нижній регістр |
| Однакова відповідь 401 для невідомого email і неправильного пароля | Інакше перебором можна зібрати список зареєстрованих email (user enumeration). Закриває лише шлях через login: register на зайнятий email відповідає 409 (див. «Відомі обмеження») |
| Дублікат email ловимо через Prisma `P2002`, а не `findByEmail` перед `create` | Між перевіркою і вставкою може «проскочити» паралельний запит; унікальний індекс — єдина надійна перевірка. Перевіряємо і клас помилки, і `code`: `ECONNREFUSED` — той самий клас, але має дати 500, а не 409 |
| Відповідь register — явний набір `{ id, email, createdAt }` | `passwordHash` і будь-яка нова колонка не «просочаться» у відповідь випадково |
| `UsersModule` окремо від `AuthModule` | `AuthService` не знає про Prisma: правила — в auth, зберігання — в users. У unit-тестах `UsersService` замінюється простим об'єктом |
| `@nestjs/jwt` і `argon2` — точні версії | Звичка з Prisma: `latest` у екосистемі `@nestjs/*` не раз виявлявся несумісним мажором |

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
зі старим паролем. `docker compose down -v` і `docker compose up -d --wait db` (дані бази зникнуть),
потім `npx prisma migrate deploy` і `npx prisma db seed`.

### База й Prisma

**Старт API падає з `Invalid prisma.$queryRaw() invocation`** — Nest не дістався до бази.
Перший рядок однаковий для всіх причин, причина — нижче, у полях `code` / `cause`:

| У помилці | Причина | Що робити |
|---|---|---|
| `code: 'ECONNREFUSED'` | за адресою ніхто не слухає | `docker compose ps`; якщо `Exited` — `docker compose start db`; перевір порт у `DATABASE_URL` |
| `originalCode: '28P01'`, `kind: 'AuthenticationFailed'` | PostgreSQL відповів, але пароль не той | пароль у `DATABASE_URL` має збігатися з тим, з яким створено volume (див. вище) |

**`P1001: Can't reach database server`** (Prisma CLI: `migrate`, `db seed`) — те саме, що
`ECONNREFUSED`. **`P1000: Authentication failed`** — те саме, що `28P01`.

**`Validation failed for env: ... property DATABASE_URL has failed the following constraints: isUrl`** —
змінної немає в `.env` або вона не починається з `postgresql://`. Падає ще до Prisma.

**`Property 'task' does not exist on type 'PrismaService'`** або моделі «не бачить» TypeScript —
клієнт не перегенеровано після зміни схеми: `npx prisma generate`.

**`Cannot find module '…/src/generated/prisma/client'`** — клієнта немає (свіжий clone без
`npm ci`, або видалено `src/generated`): `npm ci` або `npx prisma generate`.

**`Error: Cannot find module '…/dist/main'`** після `npm run build` — у збірку потрапили файли
поза `src/` і з'явився `dist/src/main.js`. Перевір `exclude` у `tsconfig.build.json`.

**`Drift detected: Your database schema is not in sync with your migration history`** — базу
змінювали в обхід міграцій. Локально: погодитися на reset, потім `npx prisma db seed`.

**`Must use import to load ES Module: …/node_modules/@nestjs/…`** або
**`A dynamic import callback was invoked without --experimental-vm-modules`** — Jest запущено
без прапорця. Запускай через `npm test` / `npm run test:e2e`, а не `npx jest`.

**`ERESOLVE` з `typescript@7…`** — TypeScript встановлено без версії. Потрібен
`npm install -D typescript@~6.0`.

**e2e падає з `ECONNREFUSED`** — e2e піднімає `AppModule` разом із базою: спершу
`docker compose up -d --wait db`.

### Авторизація

**`Validation failed for env: ... property JWT_SECRET has failed the following constraints: minLength, isString`** —
секрету немає в `.env` (або рядок закоментовано). Лише `minLength` — секрет коротший за 32 символи.
Згенеруй: `openssl rand -hex 32`. Значення секрету в помилку не потрапляє, лише назва.

**Змінив `.env`, а поведінка та сама** — `npm run start:dev` стежить лише за `.ts`-файлами
й `.env` не перечитує. Після кожної зміни `.env`: Ctrl+C і запусти знову.

**Змінив `JWT_EXPIRES_IN=…`, а токен однаково живе годину** — назва змінної
`JWT_EXPIRES_IN_SECONDS`. Невідому змінну валідація мовчки відкидає й бере значення
за замовчуванням (3600), тож друкарська помилка в назві помилки не дає.

**401 на всіх запитах, навіть з токеном** — перевір заголовок: рівно `Authorization: Bearer <token>`
(слово `Bearer`, один пробіл). Токен міг прострочитись (`exp` — див. розкодування payload
у «Прикладах запитів») або бути виданим із іншим `JWT_SECRET` (секрет змінили → усі старі токени невалідні).

**`/health` або новий ендпоінт раптом віддає 401** — на контролері чи методі немає `@Public()`:
guard глобальний і закриває все, що не позначено явно.

**Login seed-користувача дає 500, у лозі `pchstr must contain a $ as first char`** — у базі
заглушка замість argon2-хешу (база створена до етапу авторизації). `npx prisma db seed` оновить хеші.

**Login дає 500, у лозі `PrismaClientKnownRequestError` з `code: 'ECONNREFUSED'`** — база
зупинилася під час роботи API. `docker compose start db`; перезапуск API не потрібен, пул
перепідключиться сам. Захищені маршрути на кшталт `/auth/me` при цьому працюють: guard у базу не ходить.

**Register з паролем `"1"` повертає 201** — валідація не працює: DTO в контролері імпортовано
як `import type`, або `ValidationPipe` не зареєстровано (`APP_PIPE` в `AppModule`).

**`Nest can't resolve dependencies of the AuthGuard (?, Reflector)`** — `APP_GUARD` зареєстровано
в модулі без `JwtModule` (наприклад, в `AppModule`). Він має бути в `AuthModule`.

## Відомі обмеження

- Немає CRUD задач — заплановано на наступний етап.
- `GET /health` не перевіряє базу: її стан перевіряється лише на старті. Якщо база впаде
  під час роботи, `/health` і далі віддає 200, а login — 500. Важливо для healthcheck при деплої.
- e2e потребують запущеної бази; окремої тестової бази поки немає (e2e і seed ділять одну).
- Немає logout і refresh token (поза scope): виданий токен діє до `exp`, навіть якщо
  користувача видалено. Відкликати токени можна лише зміною `JWT_SECRET` — для всіх одразу.
- Для неіснуючого email login відповідає швидше (argon2 `verify` не викликається), тож за часом
  відповіді теоретично можна відрізнити два випадки. Тіла відповідей однакові.
- `POST /auth/register` відповідає 409 на зайнятий email, тож перевірити, чи зареєстрована
  адреса, можна через реєстрацію: однаковий 401 у login закриває лише один шлях. Повний захист
  потребує підтвердження email (register завжди відповідає «перевір пошту») — поза scope.
- Немає rate limiting на `/auth/login` і `/auth/register` — перебір паролів і email обмежує лише
  повільність argon2.
- `email` в базі унікальний з урахуванням регістру; однаковий регістр забезпечує нормалізація в DTO.
- Немає структурованого логування — етап до 20.10.2026.
- Немає Swagger — етап до 25.10.2026.

## Журнал етапів (Ціль 1)

- [x] **14.08** Репозиторій, NestJS у strict TS, README, `.env.example`, `GET /health`
- [x] **31.08** Модулі та конфігурація середовища; схема request flow — ✅ 06.10 (із запізненням)
  - [x] `ConfigModule.forRoot({ isGlobal: true })` читає `.env`
  - [x] валідація змінних середовища на старті
  - [x] схема request flow (Mermaid, розділ «Архітектура») зі шляхом помилки
  - [x] автор пояснює схему без підказок (тест після практики)
- [x] **15.09** PostgreSQL + Prisma, моделі `User` і `Task`, migration і seed — ✅ 11.11 (із запізненням)
  - [x] PostgreSQL 18 у Docker Compose: volume, healthcheck, змінні з `.env`
  - [x] Prisma 7: встановлення й конфігурація
  - [x] моделі `User` і `Task`, initial migration
  - [x] ідемпотентний seed
  - [x] `PrismaService` у Nest, `DATABASE_URL` у валідації env
  - [x] clean start: `down -v` → `npm ci` → `migrate deploy` → `db seed` → API
  - [ ] тест після практики — відкладено, проходить автор окремо
- [x] **30.09** register / login, хешування паролів, JWT, auth guard — ✅ 14.11 (із запізненням)
  - [x] `POST /auth/register`: argon2id-хеш, 409 на дублікат, відповідь без хешу
  - [x] `POST /auth/login`: JWT (HS256), однаковий 401 для невідомого email і неправильного пароля
  - [x] глобальний `AuthGuard` + `@Public()`, `@CurrentUser()`, захищений `GET /auth/me`
  - [x] DTO + глобальний `ValidationPipe` (400 на невалідне тіло й зайві поля)
  - [x] `JWT_SECRET`, `JWT_EXPIRES_IN_SECONDS` у валідації env; seed зі справжніми хешами
  - [x] перевірки 400 / 401 / 409 і навмисні збої (немає секрету, прострочений токен, база впала)
  - [x] тест після практики — 9 / 10 (14.11)
- [ ] **15.10** CRUD `Task`, DTO-валідація, обробка помилок, перевірка ownership — 🔴 прострочено
- [ ] **20.10** Уніфіковане логування (request ID, method, path, status, duration) — 🔴 прострочено
- [ ] **25.10** Swagger/OpenAPI + мінімум 10 тестів, з них 3 e2e — 🔴 прострочено
- [ ] **31.10** Dockerfile і Docker Compose, clean start за README, демо — 🔴 прострочено
