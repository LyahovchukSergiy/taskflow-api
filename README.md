# TaskFlow API

Навчальний backend-сервіс у межах PDP «Backend Development & Deployment 2026–2027».
Мета Цілі 1: CRUD-сервіс однієї сутності `Task` з реєстрацією, login і JWT-авторизацією
на TypeScript / NestJS / PostgreSQL, запуск через Docker Compose. Мета Цілі 2: деплой на Render + Neon
і CI/CD у GitHub Actions (див. «Деплой і CI/CD»).

> Статус на 23.12.2026: **Ціль 1 закрито 16.12.2026** (CRUD з JWT, логування з request ID, Swagger,
> 50 unit + 17 e2e, Docker Compose). **Ціль 2 у роботі:** CI на кожен pull request і ruleset на `main`
> працюють; API задеплоєно на Render + Neon — <https://taskflow-api-agdp.onrender.com> (Swagger — `/docs`).
> Схема — `docs/deployment.md`.

## Швидкий старт (Docker)

Потрібні лише Git і запущений Docker Desktop (перевірено на Docker 29.9 і Compose v5.6).
Node на машині не потрібен, вільними мають бути порти 3000 і 5432.

```bash
git clone <repo-url> taskflow-api && cd taskflow-api
cp .env.example .env
```

У `.env` заміни `change-me` (у `POSTGRES_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL`) на один
згенерований пароль і впиши `JWT_SECRET`. Генеруй, а не вигадуй: символи `@ : / # ?` зламають URL бази.
Перша команда дає пароль бази (однаковий у трьох місцях), друга — `JWT_SECRET`:

```bash
openssl rand -hex 16
openssl rand -hex 32
```

Одна команда збирає образи, піднімає базу, застосовує міграції, заповнює демо-дані й запускає API:

```bash
docker compose up -d --build --wait
```

Перший запуск займає ~3 хв (завантаження `node:24-alpine` і `npm ci` в образі), повторні — секунди.
Таблиці руками створювати не треба: це робить сервіс `migrate`. Перевірка:

```bash
docker compose ps -a
curl -s localhost:3000/health
open http://localhost:3000/docs
```

Очікувано: `api` і `db` — `healthy`, `migrate` — `Exited (0)`; `/health` повертає `{"status":"ok",…}`;
`/docs` відкриває Swagger UI.

Демо-користувачі `alice@example.com` і `bob@example.com`, пароль — `SEED_USER_PASSWORD` з `.env`.
Приклади запитів — у розділі «Приклади запитів», команди Compose — у «Docker Compose: команди».
Змінив код — запускай з `--build`, інакше Compose візьме старий образ.

## Деплой і CI/CD

Схема, ролі hosting / database / HTTPS / CI, секрети, міграції, бюджет і перевірені факти про тарифи —
у [`docs/deployment.md`](docs/deployment.md).

- **CI** (`.github/workflows/ci.yml`) на кожен pull request у `main`: `npm ci`, `lint:check` (без `--fix`),
  `build`, unit-тести, e2e на PostgreSQL 18 як service container, Docker build стадії `runtime` під amd64
  з кешем шарів. Дві перевірки: `checks` і `docker-build`.
- **Ruleset на `main`**: зміни лише через PR, обидві перевірки мають бути зеленими, без force-push.
  Діє і на власника репозиторію.
- **Production-міграції** (`.github/workflows/migrate.yml`): `prisma migrate deploy` на direct-рядку
  Neon. Вручну — Actions → «Migrate production database» → Run workflow.
- **Render Blueprint** (`render.yaml`): Free Web Service у Frankfurt, збірка з `Dockerfile`, health check
  `/health`, auto-deploy вимкнено — деплой запускає GitHub Actions після CI і міграцій.
- **Деплой** (`.github/workflows/deploy.yml`) на кожен push у `main`: ті самі перевірки CI на merge-коміті →
  `migrate` → deploy hook Render із SHA коміту → чекання, поки `/health` поверне цей `commit`
  (`scripts/wait-for-commit.sh`) → smoke test (`scripts/smoke-test.sh`). Впав крок — наступні не стартують.
  Вручну — Actions → «Deploy» → Run workflow.
- **Smoke test**: `/health` → 200, `/tasks` без токена → 401, login (або register при першому запуску)
  окремим smoke-користувачем, `/auth/me`, створення, читання й видалення задачі. Кожен запит має
  `X-Request-Id: smoke-<run id>-<крок>`, тож упалий крок шукають у Render → Logs за цим id.
- **Production**: <https://taskflow-api-agdp.onrender.com> — `/health`, Swagger `/docs`. Free-інстанс засинає
  після 15 хв без запитів; перший запит після сну чекає 40 с – 1 хв.
- **Коли щось зламалось** — [`docs/runbook.md`](docs/runbook.md): де дивитись, збій за симптомом, rollback,
  відновлення бази в Neon, ротація секретів. Сценарій фінального демо — [`docs/demo.md`](docs/demo.md).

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
| Документація API | `@nestjs/swagger` 12.1.2 (точна версія, лінійка під Nest 12) + CLI-плагін; Swagger UI на `/docs`, OpenAPI JSON на `/docs-json` |
| Тести | Jest (unit) + Supertest (e2e) |
| Контейнеризація | Docker (multi-stage `Dockerfile` на `node:24-alpine`) + Docker Compose: сервіси `db`, `migrate`, `api` |

## Архітектура

### Контейнери: `db`, `migrate`, `api`

```mermaid
flowchart LR
    subgraph mac["Mac"]
        client["curl, браузер /docs"]
        dev["npm run start:dev,<br/>prisma CLI, DBeaver"]
    end
    subgraph net["мережа compose: taskflow-api_default"]
        api["api<br/>target runtime<br/>node dist/main.js"]
        migrate["migrate (одноразовий)<br/>target build<br/>migrate deploy → db seed"]
        db[("db<br/>postgres:18-alpine<br/>volume pgdata")]
    end
    client -- "localhost:3000" --> api
    dev -- "localhost:5432" --> db
    api -- "db:5432" --> db
    migrate -- "db:5432" --> db
```

Усередині мережі Compose сервіси звертаються один до одного за іменем: для контейнера `localhost` —
це він сам, тому `api` і `migrate` отримують `DATABASE_URL` з хостом `db`, а `.env` на Mac лишається
з `localhost`. З Mac до контейнерів ідуть лише через опубліковані порти `3000` і `5432`.

**Порядок старту** задають умови `depends_on`, без `sleep`:

| Сервіс | Чекає | Потім |
|---|---|---|
| `db` | — | `healthy`, коли `pg_isready` відповідає (кожні 5 с) |
| `migrate` | `db: service_healthy` | `prisma migrate deploy` → `prisma db seed` → `Exited (0)` |
| `api` | `db: service_healthy` + `migrate: service_completed_successfully` | `SELECT 1` на старті → `healthy`, коли `wget /health` відповідає |

Якщо міграція чи seed упали (`Exited (1)`), `api` не стартує взагалі: краще не працювати, ніж працювати
зі старою схемою.

**Образ.** Один `Dockerfile`, три стадії:

| Стадія | Що робить | Хто використовує |
|---|---|---|
| `build` | `npm ci` з усіма залежностями (`postinstall` генерує клієнт Prisma) → `nest build` | сервіс `migrate`: йому потрібні CLI Prisma і `tsx` |
| `prune` | `npm prune --omit=dev --omit=optional` | лише як джерело для `runtime` |
| `runtime` | чистий `node:24-alpine` + `package.json`, prod-`node_modules`, `dist/`; `USER node`, `HEALTHCHECK` | сервіс `api` (448 MB) |

Секретів в образі немає: `.env` не потрапляє навіть у контекст збірки (`.dockerignore`), а значення
Compose підставляє в `environment:` під час запуску.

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

### Шлях запиту: `PATCH /tasks/42`

Шари перед контролером можуть зупинити запит; будь-який виняток перетворює на HTTP-відповідь
exception filter. Middleware стоїть першим і пише рядок логу, коли відповідь уже відправлено, —
хто б її не сформував, тож лог отримують і 401 від guard, і 404/500 від filter.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant MW as RequestLoggingMiddleware
    participant G as AuthGuard
    participant P as Pipes
    participant Ctrl as TasksController
    participant S as TasksService
    participant DB as Prisma + PostgreSQL
    participant F as Exception filters

    C->>MW: PATCH /tasks/42 + JWT + body
    Note over MW: request ID, X-Request-Id header,<br/>start timer, subscribe to 'finish'
    MW->>G: next()
    alt JWT missing or invalid
        G-->>F: UnauthorizedException
        F-->>C: 401 Unauthorized
    end
    G->>P: request.user = { id, email }
    alt id is not a number or body breaks UpdateTaskDto
        P-->>F: BadRequestException
        F-->>C: 400 Bad Request
    end
    P->>Ctrl: id = 42, UpdateTaskDto
    Ctrl->>S: update(user.id, 42, dto)
    S->>DB: UPDATE tasks SET ... WHERE id = 42 AND ownerId = user.id
    alt one row updated
        DB-->>S: task
        S-->>Ctrl: task
        Ctrl-->>C: 200 OK + JSON
    else 0 rows, task missing or owned by another user
        DB-->>F: PrismaClientKnownRequestError P2025
        F-->>C: 404 Not Found via PrismaExceptionFilter
    end
    Note over MW: res 'finish' (any branch above):<br/>one log line with requestId, method,<br/>path, statusCode, durationMs
```

| Шар | Відповідальність | Етап |
|---|---|---|
| Middleware | Найперший шар: request ID, таймер, рядок логу на подію `finish` (`RequestLoggingMiddleware`) | ✅ |
| Guard | Пускати чи ні: перевірка JWT → 401 (`AuthGuard`, глобальний) | ✅ |
| Pipe | Валідація й перетворення вхідних даних → 400: `ParseIntPipe` для `:id`, `ValidationPipe` (глобальний) для DTO | ✅ |
| Controller | Транспорт: шлях, метод, статус; бере `id`, тіло і `@CurrentUser()`; без бізнес-логіки | ✅ |
| Service | Бізнес-логіка й ownership: власник у `where` кожного запиту; не знає про HTTP | ✅ |
| Prisma Client → PostgreSQL | Доступ до даних (`PrismaService`) | ✅ |
| Exception filter | Виняток → HTTP-відповідь: `PrismaExceptionFilter` (`P2025` → 404, `P2002` → 409) + вбудований (`HttpException`, решта → 500) | ✅ |

**Ownership без окремого `if`.** Власник потрапляє прямо в SQL: `WHERE id = $1 AND "ownerId" = $2`.
Чужа задача для бази не відрізняється від неіснуючої, тож клієнт в обох випадках отримує однаковий
404, а не 403, і перебором id нічого не дізнається. `GET /tasks/:id` іде через `findFirst`, і 404
кидає сам сервіс (`Task not found`). `PATCH` і `DELETE` — один `UPDATE` / `DELETE`: 0 рядків →
Prisma `P2025` → фільтр → 404 (`Resource not found`). `ownerId` береться лише з токена: у DTO його
немає, а `forbidNonWhitelisted` відхиляє його в тілі з 400.

Порядок шарів — за [Nest request lifecycle](https://docs.nestjs.com/faq/request-lifecycle).
Наслідок: guard стоїть перед pipe, тож запит без токена з невалідним тілом отримає **401**,
а не 400 — до валідації він не дійде.

### Структура

```
compose.yaml             # сервіси db (PostgreSQL 18), migrate (міграції + seed), api
Dockerfile               # multi-stage: build → prune → runtime (node:24-alpine, USER node, HEALTHCHECK)
.dockerignore            # що не потрапляє в контекст збірки: node_modules, dist, .env, .git, docs
prisma7.config.ts        # конфіг Prisma CLI: .env, схема, міграції, команда seed
nest-cli.json            # Nest CLI: плагін @nestjs/swagger дописує OpenAPI-метадані в *.dto.ts під час збірки
prisma/
├── schema.prisma        # моделі User і Task, enum TaskStatus — джерело правди
├── migrations/          # SQL-міграції (у git, рев'юються як код)
└── seed.ts              # ідемпотентні демо-дані: 2 користувачі × 3 задачі
src/
├── main.ts              # точка входу, bootstrap, ConsoleLogger (формат за NODE_ENV, рівні за LOG_LEVEL), Swagger (/docs), shutdown hooks
├── app.module.ts        # кореневий модуль: ConfigModule, HealthModule, AuthModule, TasksModule, APP_PIPE, APP_FILTER, middleware
├── common/
│   ├── filters/
│   │   └── prisma-exception.filter.ts  # P2025 → 404, P2002 → 409, решта → 500 зі стеком
│   └── logging/
│       ├── log-levels.ts               # LOG_LEVEL_ORDER, logLevelsFrom(): поріг → список рівнів
│       ├── log-levels.spec.ts
│       ├── request-logging.middleware.ts  # request ID + рядок логу на кожен запит
│       └── request-logging.middleware.spec.ts
├── tasks/
│   ├── tasks.module.ts         # imports PrismaModule
│   ├── tasks.controller.ts     # GET/POST /tasks, GET/PATCH/DELETE /tasks/:id
│   ├── tasks.service.ts        # ownership: ownerId у where кожного запиту
│   ├── tasks.service.spec.ts
│   └── dto/                    # CreateTaskDto, UpdateTaskDto = PartialType(CreateTaskDto), @Trim(), @IfPresent()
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
├── jest-e2e.json        # конфіг e2e: globalSetup, setupFiles
├── global-setup.ts      # один раз перед усіма e2e: запобіжник + prisma migrate deploy у taskflow_test
├── setup-env.ts         # перед кожним файлом: DATABASE_URL ← TEST_DATABASE_URL
├── utils/
│   ├── test-db-url.ts   # запобіжник: змінна є, назва бази закінчується на _test
│   ├── db.ts            # resetDb(): TRUNCATE усіх таблиць
│   ├── app.ts           # createTestApp(): AppModule без main.ts
│   └── auth.ts          # registerAndLogin(): реєстрація через API → заголовок Authorization
├── app.e2e-spec.ts      # GET /health
├── auth.e2e-spec.ts     # register, login, /auth/me, 409, однаковий 401, регістр email
├── tasks.e2e-spec.ts    # CRUD, лише власні задачі, чуже → 404, 400 на невалідне тіло й null
└── logging.e2e-spec.ts  # X-Request-Id у відповіді, пароль не потрапляє в лог
```

## Локальна розробка (API на Mac)

Для щоденної роботи: у Docker лише база, а API запускається на Mac у watch-режимі. Потрібні:
Node 24 (`nvm`), запущений Docker Desktop. Якщо перед цим працював повний стек, звільни порт 3000:
`docker compose stop api`.

1. Залежності (`postinstall` одразу генерує Prisma Client у `src/generated/prisma`):

   ```bash
   nvm use
   npm ci
   ```

2. Конфіг: скопіюй приклад і впиши свій пароль бази в **обидва** місця —
   `POSTGRES_PASSWORD` і `DATABASE_URL`. Пароль генеруй, а не вигадуй: символи
   `@ : / # ?` зламають `DATABASE_URL`. Окремо згенеруй `JWT_SECRET`: у прикладі він
   порожній навмисно, і без нього API не стартує. Перший `openssl` дає пароль для
   `POSTGRES_PASSWORD` і `DATABASE_URL`, другий — `JWT_SECRET`:

   ```bash
   cp .env.example .env
   openssl rand -hex 16
   openssl rand -hex 32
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

## Docker Compose: команди

`compose.yaml` описує три сервіси (див. «Архітектура → Контейнери»). Значення `${…}` Compose бере
з `.env`; якщо обов'язкової змінної немає, жодна команда не виконується, а в помилці є її назва.

| Команда | Що робить | Дані |
|---|---|---|
| `docker compose up -d --build --wait` | зібрати образи, підняти весь стек, дочекатися `healthy` | лишаються |
| `docker compose up -d --wait db` | лише база (для локальної розробки) | лишаються |
| `docker compose ps -a` | стан сервісів; `-a` показує й завершений `migrate` | — |
| `docker compose logs migrate` | вивід міграцій і seed | — |
| `docker compose logs -f api` | лог API наживо, JSON (`Ctrl+C` зупиняє лише показ) | — |
| `docker compose logs --no-log-prefix api \| grep <request-id>` | знайти запит за `X-Request-Id` | — |
| `docker compose exec db psql -U taskflow -d taskflow` | консоль бази (вихід — `\q`) | — |
| `docker compose stop api` | звільнити порт 3000 для `npm run start:dev` | лишаються |
| `docker compose down` | видалити контейнери й мережу | лишаються |
| `docker compose down -v` | те саме + видалити volume | **зникають** |

`docker compose config --quiet` перевіряє файл без запуску. Без `--quiet` команда друкує файл
з уже підставленими паролями: не копіюй цей вивід у чат, issue чи README.

`POSTGRES_*` застосовуються **лише при першому старті** з порожнім volume. Змінив
пароль у `.env` пізніше — база про це не дізнається; потрібен `docker compose down -v`
і запуск заново.

Seed запускається при кожному `up` і перезаписує задачі `alice@` і `bob@`: після перезапуску
стеку їхні дані знову демонстраційні. Задачі інших користувачів лишаються.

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
| `LOG_LEVEL` | ні | `log` | `fatal` \| `error` \| `warn` \| `log` \| `debug` \| `verbose` (малими літерами) | Найдокладніший рівень, який ще друкується: `warn` залишає `fatal`, `error`, `warn`. Читає Nest (`main.ts`) |
| `SEED_USER_PASSWORD` | так (seed) | — | рядок | Пароль демо-користувачів `alice@` і `bob@`; читає лише `prisma/seed.ts`, API її не бачить. Не секрет, але й не в коді |
| `RENDER_GIT_COMMIT` | ні | — | hex SHA, 7–40 символів | Коміт поточного деплою. **Задає Render**, локально її немає. `GET /health` повертає її в полі `commit` (`null`, коли змінної немає); за нею workflow деплою чекає, поки новий коміт стане live. Читає Nest (`HealthService`) |
| `TEST_DATABASE_URL` | так (e2e) | — | URL, назва бази **має закінчуватись на `_test`** | База для `npm run test:e2e`: той самий сервер і пароль, що в `DATABASE_URL`, інша назва бази. Читають лише `test/setup-env.ts` і `test/global-setup.ts`; застосунок її не бачить. e2e очищають у ній усі таблиці. **Секрет** |

Змінні, які читає застосунок, валідуються на старті (`src/config/env.validation.ts`):
за невалідного значення застосунок не запускається й пише, яка змінна та яке правило не пройшли.
Таку змінну треба додати одночасно в клас `EnvironmentVariables`, `.env.example` і цю таблицю.
`POSTGRES_*` застосунок не використовує, тому в класі їх немає — їх перевіряє сам Compose.

### Хто що бачить у Docker

`.env` читає Compose на Mac, а не контейнер: у контейнер потрапляє лише те, що явно перелічено
в `environment:` сервісу (не `env_file`). Тому кожен сервіс бачить мінімум.

| Змінна | `db` | `migrate` | `api` | Звідки значення в контейнері |
|---|---|---|---|---|
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | так | — | — | з `.env` |
| `DATABASE_URL` | — | так | так | **збирає Compose** з `POSTGRES_*` і хоста `db`; рядок з `.env` (`localhost`) не використовується |
| `JWT_SECRET` | — | — | так | з `.env`, обов'язкова (`:?`) |
| `JWT_EXPIRES_IN_SECONDS` | — | — | так | з `.env`, інакше `3600` |
| `LOG_LEVEL` | — | — | так | з `.env`, інакше `log` |
| `NODE_ENV` / `PORT` | — | — | так | задано в `compose.yaml`: `production` (JSON-логи) і `3000`; значення з `.env` не використовуються |
| `SEED_USER_PASSWORD` | — | так | — | з `.env`, обов'язкова |
| `TEST_DATABASE_URL` | — | — | — | лише для `npm run test:e2e` на Mac |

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
| `npm run test:e2e` | End-to-end тести на окремій базі `taskflow_test` (див. «Тести»): спершу `migrate deploy` у неї, потім файли по черзі (`--runInBand`). Потрібні запущена `db` і `TEST_DATABASE_URL` у `.env` |
| `npm run test:cov` | Покриття тестами |
| `npm run check` | `lint` + `build` + `test` — перевірка перед комітом |
| `postinstall` | Запускається сам після `npm install` / `npm ci`: `prisma generate` |

## Тести

| | Unit (`npm test`) | e2e (`npm run test:e2e`) |
|---|---|---|
| Що піднімає | один клас, залежності — моки | увесь `AppModule`: guard, pipe, filter, middleware, Prisma |
| База | не потрібна | `taskflow_test` у тому ж контейнері, що й dev-база |
| Як іде | файли паралельно | файли по черзі (`--runInBand`) |
| Скільки | 45 | 17 |
| Що ловить лише цей рівень | гілки логіки, які важко відтворити через HTTP | `@Public()`, `ValidationPipe`, `P2002` → 409, ownership на справжньому SQL, `null` → 400, пароль у лозі |

Підготовка — один раз: у `.env` додай `TEST_DATABASE_URL` (твій `DATABASE_URL`, лише назва бази
в кінці `taskflow_test`, див. `.env.example`). Саму базу створювати не обов'язково: `prisma migrate deploy`
у `globalSetup` створює її, якщо її немає. Тож і після `docker compose down -v` досить:

```bash
docker compose up -d --wait db
npm run test:e2e
```

Як e2e не чіпають dev-дані:

1. `test/global-setup.ts` — один раз перед усіма файлами: запобіжник (змінна є, назва бази закінчується
   на `_test`) і `prisma migrate deploy` у тестову базу. Схема тестів завжди та сама, що в закомічених міграціях.
2. `test/setup-env.ts` — перед кожним файлом підміняє `DATABASE_URL` на `TEST_DATABASE_URL`. Змінна
   середовища перемагає `.env` у `ConfigModule`, тож код застосунку про тести не знає.
3. `resetDb()` у `beforeEach` — `TRUNCATE … RESTART IDENTITY CASCADE`: кожен тест стартує з порожньої бази,
   а після впалого тесту дані лишаються для розбору: `docker compose exec db psql -U taskflow -d taskflow_test`.
4. `--runInBand` — файли по черзі: усі ділять одну базу, і паралельний `TRUNCATE` стирав би дані посеред
   чужого тесту.

Користувачів тести реєструють через API (`registerAndLogin`), а не вставкою в базу, тож кожен сценарій
мимохідь перевіряє й реєстрацію.

Фільтри: `npm run test:e2e -- auth` — лише файли, у шляху яких є `auth`; `npm run test:e2e -- -t "404"` —
лише тести з «404» у назві.

## Приклади запитів

### Swagger UI: `/docs`

Усі запити нижче можна виконати і без curl: http://localhost:3000/docs (потрібен запущений
`npm run start:dev`). Сирий OpenAPI-документ — http://localhost:3000/docs-json; саме з нього генерують
клієнти (наприклад, Dart через `openapi-generator`).

Сценарій в UI: `POST /auth/register` → Try it out → Execute (тіло вже заповнене прикладом) →
`POST /auth/login` з тими самими даними → скопіювати `accessToken` без лапок → кнопка **Authorize**
угорі → вставити токен **без** слова `Bearer` (UI додає його сам) → маршрути з 🔒 працюють.
Authorize → Logout знімає токен: `GET /tasks` знову дає 401.

Запити з UI до API проходять через guard, pipe і логування, як будь-які інші. Сама сторінка `/docs` — ні
(див. «Відомі обмеження»).

### GET /health

```http
GET http://localhost:3000/health
```

Відповідь `200 OK`:

```json
{
  "status": "ok",
  "commit": null,
  "uptimeSeconds": 42,
  "timestamp": "2026-08-11T09:00:00.000Z"
}
```

`commit` — SHA коміту, з якого зібрано версію, що відповідає (`RENDER_GIT_COMMIT`). На Render це рядок,
локально — `null`.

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

### Задачі: `/tasks` (усі маршрути захищені)

Кожен запит бачить і змінює лише задачі власника токена. Нижче — сесія від імені alice
(`$TOKEN` з прикладу login вище).

| Метод і шлях | Тіло | Успіх |
|---|---|---|
| `GET /tasks` | — | `200`, масив власних задач за зростанням `id` |
| `GET /tasks/:id` | — | `200`, задача |
| `POST /tasks` | `CreateTaskDto` | `201`, створена задача |
| `PATCH /tasks/:id` | `UpdateTaskDto`, усі поля необов'язкові | `200`, оновлена задача |
| `DELETE /tasks/:id` | — | `204`, без тіла |

| Поле | Правила |
|---|---|
| `title` | рядок, обрізається `trim`, не порожній, ≤ 200 символів; обов'язковий у POST; `null` → 400 |
| `description` | рядок, обрізається `trim`, не порожній, ≤ 2000 символів; необов'язковий; `null` дозволено (у PATCH очищає опис; `""` → 400) |
| `status` | `TODO` \| `IN_PROGRESS` \| `DONE`; необов'язковий, у POST за замовчуванням `TODO`; `null` → 400 і в POST, і в PATCH |
| `ownerId` | **не приймається**: власник береться з токена, поле в тілі → 400 |

```bash
AUTH="Authorization: Bearer $TOKEN"; JSON='Content-Type: application/json'

curl -s -X POST localhost:3000/tasks -H "$AUTH" -H "$JSON" \
  -d '{"title":"  Write stage 5 doc  ","description":"draft"}'
# 201 {"id":36,"title":"Write stage 5 doc","description":"draft","status":"TODO","ownerId":1,
#      "createdAt":"2026-11-15T17:07:10.557Z","updatedAt":"2026-11-15T17:07:10.557Z"}

curl -s localhost:3000/tasks -H "$AUTH"
# 200 [{"id":25,"title":"Read Prisma docs",…,"ownerId":1,…}, …]   — лише задачі alice

curl -s localhost:3000/tasks/36 -H "$AUTH"
# 200 {"id":36,"title":"Write stage 5 doc",…}

curl -s -X PATCH localhost:3000/tasks/36 -H "$AUTH" -H "$JSON" \
  -d '{"status":"IN_PROGRESS","description":null}'
# 200 {"id":36,…,"description":null,"status":"IN_PROGRESS",…,"updatedAt":"2026-11-15T17:07:10.624Z"}

curl -s -o /dev/null -w '%{http_code}\n' -X DELETE localhost:3000/tasks/36 -H "$AUTH"
# 204
```

Помилки на тих самих маршрутах:

```bash
curl -s localhost:3000/tasks/36 -H "$AUTH"
# 404 (уже видалена) {"message":"Task not found","error":"Not Found","statusCode":404}

curl -s -X PATCH localhost:3000/tasks/28 -H "$AUTH" -H "$JSON" -d '{"title":"hacked"}'
# 404 (задача bob) {"message":"Resource not found","error":"Not Found","statusCode":404}

curl -s -X POST localhost:3000/tasks -H "$AUTH" -H "$JSON" -d '{"title":"x","ownerId":2}'
# 400 {"message":["property ownerId should not exist"],"error":"Bad Request","statusCode":400}

curl -s localhost:3000/tasks/abc -H "$AUTH"
# 400 {"message":"Validation failed (numeric string is expected)","error":"Bad Request","statusCode":400}
```

### Коди помилок

| Код | Коли | Хто відповідає | Тіло (приклад) |
|---|---|---|---|
| 400 | тіло не відповідає DTO або має зайве поле | `ValidationPipe` | `{"message":["email must be an email"],"error":"Bad Request","statusCode":400}` — `message` є масивом усіх порушень |
| 400 | `:id` не число | `ParseIntPipe` | `{"message":"Validation failed (numeric string is expected)",…}` — тут `message` рядок, не масив |
| 401 | немає / зламаний / прострочений / чужий токен | `AuthGuard` | `{"message":"Unauthorized","statusCode":401}` |
| 401 | невідомий email **або** неправильний пароль | `AuthService.login` | `{"message":"Invalid email or password","error":"Unauthorized","statusCode":401}` — однакове для обох випадків |
| 404 | `GET /tasks/:id`: задачі немає **або** вона чужа | `TasksService.findOne` | `{"message":"Task not found","error":"Not Found","statusCode":404}` |
| 404 | `PATCH` / `DELETE /tasks/:id`: задачі немає **або** вона чужа | `PrismaExceptionFilter` (Prisma `P2025`) | `{"message":"Resource not found","error":"Not Found","statusCode":404}` |
| 409 | email уже зареєстрований | `AuthService.register` (Prisma `P2002`) | `{"message":"Email is already registered","error":"Conflict","statusCode":409}` |
| 500 | непередбачене: впала база, невідомий код Prisma тощо | вбудований exception filter | `{"statusCode":500,"message":"Internal server error"}` — деталі лише в лозі сервера |

Кожна відповідь, включно з помилками, має заголовок `X-Request-Id` — з ним запит знаходиться в лозі
(див. «Логування»).

## Логування

Один рядок логу на кожен HTTP-запит, з контекстом `HTTP` і текстом `request completed`.
Пише його `RequestLoggingMiddleware`, коли відповідь уже відправлено (подія `finish`), тож рядок
отримують усі шляхи: успіх, 401 від guard, 400 від pipe, 404/500 від filter, невідомий маршрут.

**Поля — рівно п'ять (allowlist):**

| Поле | Звідки | Приклад |
|---|---|---|
| `requestId` | вхідний `X-Request-Id`, якщо відповідає `^[A-Za-z0-9-]{1,64}$`, інакше `randomUUID()` | `demo-001`, `3f1c9a2e-…` |
| `method` | `req.method` | `GET` |
| `path` | `req.originalUrl` **без query string** | `/tasks/7` |
| `statusCode` | `res.statusCode` на момент `finish` | `404` |
| `durationMs` | `process.hrtime.bigint()` (монотонний годинник), до 0,1 мс | `6.2` |

Той самий `requestId` повертається клієнту в заголовку `X-Request-Id`.

**Рівень — за статусом:** 5xx → `error` (наш збій), 4xx → `warn` (помилка клієнта, сервер відповів
правильно), решта → `log`. Фільтр «лише error» показує тільки справжні проблеми.

**Формат — за `NODE_ENV`:**

```text
# development, test — текст в один рядок
[Nest] 4120  - 11/16/2026, 1:16:16 PM    WARN [HTTP] request completed { requestId: 'd7713cb9-…', method: 'GET', path: '/tasks/999', statusCode: 404, durationMs: 10.5 }

# production — один JSON-об'єкт на рядок, поля запиту в корені (flattenParams)
{"level":"warn","pid":1,"timestamp":1794827788215,"message":"request completed","context":"HTTP","requestId":"find-me-42","method":"GET","path":"/tasks/1","statusCode":401,"durationMs":0.3}
```

**Рівні — за `LOG_LEVEL`** (`fatal` | `error` | `warn` | `log` | `debug` | `verbose`): друкується
вказаний рівень і все серйозніше. `LOG_LEVEL=warn` залишає `fatal`, `error`, `warn` — зникають і рядки
старту, і успішні запити. Тимчасово без зміни `.env`: `LOG_LEVEL=debug npm run start:dev`.

**Що не логується ніколи:** тіло запиту (паролі), заголовки (`Authorization: Bearer …`), query string
(`?token=…`). Middleware їх не читає, тож потрапити в лог вони не можуть. Другий рубіж — `redact` логера:
ключі `password`, `accessToken`, `authorization` у будь-якому залогованому об'єкті замінюються на
`[REDACTED]`. Перевірка: `grep -c 'eyJ' <лог>` (так починається будь-який JWT) має дати `0`.

`warn` і `error` ідуть у stderr, решта — у stdout. Щоб зберегти весь лог у файл: `… 2>&1 | tee /tmp/taskflow.log`.

**У Docker** `HEALTHCHECK` раз на 30 с робить `GET /health`, і кожна проба — звичайний залогований запит
(~120 рядків на годину). Це не чужий клієнт. Рахуючи чи шукаючи запити, відкидай їх:

```bash
docker compose logs --no-log-prefix api | grep '"context":"HTTP"' | grep -v '"path":"/health"'
```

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
| PostgreSQL 18 у Docker Compose | Версія й налаштування бази описані у файлі в git і відтворюються однією командою — на відміну від Homebrew чи Postgres.app. Мажор фіксуємо тегом `18-alpine`, як Node і Nest. На етапі 8 у той самий файл додано сервіси `migrate` і `api` |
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
| DTO в контролерах — звичайний `import`, не `import type` | `ValidationPipe` бере клас із метаданих `design:paramtypes`. З type-only імпортом там заглушка `Function` (TS 6.0): пайп перевіряє тіло проти «класу» без декораторів, і з `forbidNonWhitelisted` навіть правильний запит отримує 400 `property … should not exist`. Build і lint цього не помічають |
| Email нормалізується в DTO (`trim` + `toLowerCase`) | `Alice@Example.com` і `alice@example.com` — один користувач; база й сервіс завжди бачать нижній регістр |
| Однакова відповідь 401 для невідомого email і неправильного пароля | Інакше перебором можна зібрати список зареєстрованих email (user enumeration). Закриває лише шлях через login: register на зайнятий email відповідає 409 (див. «Відомі обмеження») |
| Дублікат email ловимо через Prisma `P2002`, а не `findByEmail` перед `create` | Між перевіркою і вставкою може «проскочити» паралельний запит; унікальний індекс — єдина надійна перевірка. Перевіряємо і клас помилки, і `code`: `ECONNREFUSED` — той самий клас, але має дати 500, а не 409 |
| Відповідь register — явний набір `{ id, email, createdAt }` | `passwordHash` і будь-яка нова колонка не «просочаться» у відповідь випадково |
| `UsersModule` окремо від `AuthModule` | `AuthService` не знає про Prisma: правила — в auth, зберігання — в users. У unit-тестах `UsersService` замінюється простим об'єктом |
| `@nestjs/jwt` і `argon2` — точні версії | Звичка з Prisma: `latest` у екосистемі `@nestjs/*` не раз виявлявся несумісним мажором |
| Власник — у `where` кожного запиту (`{ id, ownerId }`), без окремого `if` | Один SQL замість «прочитати → перевірити → змінити»; правило вбудоване в запит, тож його не можна забути в новому методі. `update`/`delete` приймають `{ id, ownerId }`, бо `WhereUniqueInput` дозволяє додати до унікального `id` звичайні фільтри |
| Чужа задача → 404, а не 403 | 403 підтверджував би, що задача з таким id існує; з однаковим 404 перебір id нічого не дає (IDOR) |
| `ownerId` лише з токена: `@CurrentUser()` → `{ ...dto, ownerId }` | Тіло й URL контролює клієнт, підписаний токен — ні. Два рубежі: `forbidNonWhitelisted` (поле в тілі → 400) і порядок спреду (значення з токена перекриває) |
| `PrismaExceptionFilter` як `APP_FILTER`, на базі `BaseExceptionFilter` | Помилки Prisma перекладаються на HTTP в одному місці, без `try/catch` у сервісах: `P2025` → 404, `P2002` → 409. Інші коди лишаються 500 зі стеком — це баги, які треба бачити. `useClass`, а не `new`: Nest впорскує HTTP-адаптер, без якого `BaseExceptionFilter` не запише відповідь. `APP_FILTER`, а не `main.ts` — з тієї ж причини, що й `APP_PIPE` |
| `ParseIntPipe` на `:id` | `"abc"` → 400. Без нього `transform` дав би `NaN`, і запит упав би 500 у Prisma |
| `@nestjs/swagger` 12.1.2, точна версія (19.11.2026) | Лінійка пакета = мажор Nest: для Nest 12 це `latest` (12.x); тег `legacy` (11.4.8) має peer `@nestjs/core ^11` і дає `ERESOLVE`. Точна версія, бо з виходом Nest 13 `latest` знову вкаже на несумісну лінійку. У `dependencies`, не dev: документ будується на старті застосунку, зокрема в Docker |
| CLI-плагін `@nestjs/swagger` у `nest-cli.json` (`classValidatorShim`, `introspectComments`), а не ручні `@ApiProperty()` | TS-типи стираються при компіляції; плагін під час `nest build` дописує в `*.dto.ts` метадані з типів, `?`, JSDoc і декораторів class-validator. DTO лишається єдиним джерелом правди: `@MaxLength(200)` сам стає `maxLength: 200`. Працює лише через Nest CLI; ts-jest його не запускає, але тести схему й не перевіряють |
| Swagger у `main.ts`, а не в `AppModule` | Критерій той самий, що для `APP_PIPE`: чи потрібна річ e2e. Тести будують застосунок з `AppModule` без `main.ts`, і документація їм не потрібна; pipe, guard, filter і middleware потрібні, тому вони в модулях |
| `@ApiTags` / `@ApiBearerAuth` лише описують | Доступ вирішує глобальний `AuthGuard`: без `@ApiBearerAuth()` маршрут не стає публічним, лише UI перестає надсилати токен (401 у «Try it out»). Замок стоїть рівно там, де немає `@Public()` |
| JSDoc `/** */` над полями DTO і методами контролерів — для користувача API; нотатки для розробника — `//` **під** JSDoc | `introspectComments` робить JSDoc описом поля (і `@example` прикладом) або summary ендпоінта. Дві пастки плагіна: `//` над `/** */` ховає опис (парсер TSDoc очікує, що текст вузла починається з `/**`), а `@example` з пробілами без лапок мовчки відкидається |
| `UpdateTaskDto = PartialType(CreateTaskDto, { skipNullProperties: false })` з `@nestjs/swagger` (19.11.2026; до етапу Swagger — руками) | Поля задачі описані один раз; `PartialType` копіює валідатори і Swagger-метадані (з `@nestjs/mapped-types` метадані не переносяться). Простий `PartialType` вішає `@IsOptional()`, який пропускає `null`: `{"title":null}` давав би 500. `skipNullProperties: false` лишає `null` під валідацією |
| `@IfPresent()` (`ValidateIf(v => v !== undefined)`) для `status` у `CreateTaskDto`; `description` — `@IsOptional()` і тип `string \| null` | `@IsOptional()` пропускає і `null`, а `status` — `NOT NULL`: `POST` з `"status":null` давав 500 (`PrismaClientValidationError` фільтр не мапить) — баг етапу 5, знайдений на етапі Swagger і виправлений 19.11. Для `description` `null` законний (колонка nullable, у PATCH це «очистити опис»), і чесний тип дає `nullable: true` у схемі |
| `@Trim()` + `@IsNotEmpty()` для `title` і `description`; «опису немає» — лише `null` | `"   "` не стає задачею без назви. Одне значення для порожнього опису замість двох (`""` і `null`) |
| Логер — вбудований `ConsoleLogger` + власний `RequestLoggingMiddleware`, не Pino (16.11.2026) | 0 нових залежностей і ~50 рядків, які видно цілком. Nest 12 сам дає JSON, `flattenParams` і `redact`. Pino за замовчуванням логує заголовки (разом з `Authorization`) і URL з query — його довелося б налаштовувати. Ціна рішення — request ID лише в HTTP-рядку (див. «Відомі обмеження») |
| Allowlist полів у middleware, `redact` лише другим рубежем | `redact` — це denylist: нове чутливе поле, про яке забули, витече. Allowlist безпечний за побудовою: middleware не читає body, headers (крім `X-Request-Id`) і query |
| Лог у `res.on('finish')`, а не одразу в `use` | Middleware виконується до guard, pipe і контролера — статус і тривалість відомі лише після відправки відповіді. Один обробник покриває всі шляхи, включно з 401 і 500 |
| Middleware в `AppModule.configure()`, а не `app.use()` у `main.ts` | Як `APP_PIPE` / `APP_FILTER`: e2e будують застосунок з `AppModule` без `main.ts`. Токена `APP_MIDDLEWARE` немає — `configure` і є реєстрацією на рівні модуля |
| Вхідний `X-Request-Id` приймається лише за `^[A-Za-z0-9-]{1,64}$` | Заголовок від клієнта — недовірені дані: мегабайтний рядок роздує логи, `\n` дозволить підробити «чужий» рядок у текстовому лозі (log injection) |
| Формат за `NODE_ENV` (production → JSON), без окремої `LOG_FORMAT` | У Docker і на Render буде `NODE_ENV=production`; зайва змінна — ще одне місце, де можна помилитися |
| `bufferLogs: true` + `useLogger()` після `NestFactory.create` | `LOG_LEVEL` читається з провалідованого `ConfigService`, який з'являється лише після створення застосунку. Буфер не дає першим рядкам старту вийти в іншому форматі |
| `LOG_LEVEL_ORDER` — власна константа з `as const satisfies readonly LogLevel[]` | Nest тримає такий список внутрішньо, але не експортує й упорядковує навпаки. Одна константа для валідації env, `logLevelsFrom()` і тестів |
| e2e на окремій базі `taskflow_test` у тому ж контейнері (20.11.2026) | e2e чистять усі таблиці перед кожним тестом, на dev-базі це стирало б seed. Той самий PostgreSQL 18 і ті самі міграції, що в dev, без ще одного сервісу в Compose |
| `TEST_DATABASE_URL` з обов'язковим суфіксом `_test`; `setup-env.ts` підміняє нею `DATABASE_URL` | Помилка конфігурації дає червоний прогін ще в `globalSetup`, а не стерту dev-базу. Застосунок знає лише `DATABASE_URL`, тож його код про тести не знає; у `EnvironmentVariables` змінну не оголошено |
| `globalSetup` з `prisma migrate deploy`, не `migrate dev` і не `db push` | `deploy` лише застосовує закомічені SQL-файли: без запитань, без shadow-бази, без нових міграцій. `db push` оминає файли міграцій, і тести перевіряли б не ту схему, що поїде на прод |
| `TRUNCATE` у `beforeEach` (не `afterEach`), `--runInBand`, користувачі через API | Тест не залежить від того, як закінчився попередній, навіть упавший, а дані впалого тесту лишаються для розбору. Спільна база вимагає файлів по черзі. Реєстрація через API перевіряє її мимохідь |
| Multi-stage `Dockerfile`: `build` → `prune` → `runtime` (етап 8) | У фінальний образ потрапляють лише `package.json`, prod-`node_modules` і `dist/`: 448 MB замість ~1,5 GB збирального. `npm ci` стоїть до `COPY . .`, тож шар із залежностями лишається в кеші, поки змінюється лише код |
| `npm prune --omit=dev --omit=optional` у проміжній стадії, а не `npm ci --omit=dev` у runtime | `prisma` і `typescript` — optional peer `@prisma/client` (`devOptional` у lockfile): `--omit=dev` їх однаково ставить (образ 807 MB), а `npm ci --omit=dev --omit=optional` падає на `postinstall` (`prisma: not found`). `prune` install-скриптів не запускає, тож прибирає обидва без падіння |
| `moduleFormat = "cjs"` у генераторі Prisma | Без нього генератор вгадує формат з оточення: на Mac поруч `tsconfig.json` → CommonJS, а в збирачі на момент `npm ci` його ще немає → ESM з `import.meta`, і контейнер падає з `exports is not defined in ES module scope`. Альтернатива (копіювати `tsconfig.json` перед `npm ci`) прив'язує формат до порядку `COPY` і скидає кеш `npm ci` при кожній зміні `tsconfig` |
| Окремий одноразовий сервіс `migrate` (target `build`), а не міграції в `CMD` API | Runtime-образ без CLI Prisma і схеми; впала міграція — API не стартує (`service_completed_successfully`); окремий лог. На проді ту саму роль виконує job `migrate` у GitHub Actions: pre-deploy Render — лише на платних тарифах |
| `environment:` з явним списком, а не `env_file: .env` | Контейнер бачить лише потрібне: API не отримує `SEED_USER_PASSWORD`, `TEST_DATABASE_URL` і `DATABASE_URL` з `localhost`. `DATABASE_URL` для контейнерів збирається з тих самих `POSTGRES_*`, тож пароль не може розійтися з базою |
| `.dockerignore`: `node_modules`, `dist`, `src/generated`, `.env*`, `.git`, `docs` | Секрет у шарі образу лишається назавжди, навіть після `rm`, тому `.env` не потрапляє навіть у контекст. macOS-пакети не перезаписують Linux-пакети при `COPY . .`. Контекст — сотні КБ |
| `USER node`, `CMD ["node", "dist/main.js"]` (exec-форма) | Процес не root: зламаний застосунок не дає root у контейнері. Exec-форма робить `node` процесом PID 1, тож `docker stop` доставляє йому SIGTERM, і `enableShutdownHooks` закриває пул бази |
| `HEALTHCHECK` на `/health`: `--start-interval=2s`, далі `--interval=30s` | Кожна проба — рядок у лозі. Часто перевіряємо лише під час старту (`--wait` не чекає зайвого), а потім раз на 30 с: ~120 рядків на годину замість 360 при 10 с. `/health` не прибираємо з логування: DoD вимагає рядок на кожен запит |
| Swagger `/docs` лишається в production-образі і на Render (рішення 17.12.2026) | API client для фінального демо, а guard не обходиться: «Try it out» без токена отримує 401. Реєстрація однаково відкрита, реальних даних немає |

## Troubleshooting

**`Cannot find module '@nestjs/config'`** — не виконано `npm install` після клонування.

**`zsh: command not found: #`, `quote>` або зайві аргументи (`rand: Extra option`) після вставки команд** —
у zsh на macOS коментарі в терміналі за замовчуванням вимкнені (опція `interactivecomments`). Рядок
`# 200 …` стає командою `#`, коментар після команди — її аргументами, а апостроф у коментарі
(`запам'ятай`) відкриває лапки, і zsh чекає закривальної (`quote>`; вийти — Ctrl+C, команди з
блоку не виконано). У README коментарів після команд немає, рядки `# …` з відповідями можна не
копіювати. Увімкнути коментарі: `setopt interactivecomments`, назавжди — тим самим рядком у `~/.zshrc`.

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

**e2e падають ще до першого тесту** — див. розділ «Тести» нижче.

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

**Register з паролем `"1"` повертає 201** — валідація не працює: `ValidationPipe` не зареєстровано
(`APP_PIPE` в `AppModule`).

**`property email should not exist` на правильне тіло** — DTO в контролері імпортовано як
`import type`: у метаданих параметра немає класу, і для пайпа кожне поле зайве. Потрібен
звичайний `import`. Build і lint цієї помилки не бачать.

**`Nest can't resolve dependencies of the AuthGuard (?, Reflector)`** — `APP_GUARD` зареєстровано
в модулі без `JwtModule` (наприклад, в `AppModule`). Він має бути в `AuthModule`.

### Задачі

**`Nest can't resolve dependencies of the TasksService (?). Please make sure that the argument PrismaService at index [0]…`** —
`TasksModule` не імпортує `PrismaModule` (він не `@Global()`). «Index [0]» — перший параметр конструктора.

**Маршрутів `/tasks` немає в лозі старту** (немає рядків `Mapped {/tasks, …}`) — `TasksModule`
не додано в `imports` `AppModule`.

**`PATCH` / `DELETE` чужої або неіснуючої задачі дає 500, у лозі `PrismaClientKnownRequestError` з `code: 'P2025'`** —
`PrismaExceptionFilter` не зареєстровано: перевір `{ provide: APP_FILTER, useClass: PrismaExceptionFilter }`
у `providers` `AppModule`. Сама задача при цьому не змінюється — зламана лише відповідь.

**`property title should not exist` на правильне тіло `POST /tasks`** — `CreateTaskDto` імпортовано
в контролері як `import type` (див. «Авторизація» вище). Якщо ж `should not exist` приходить на поле,
якого справді немає в DTO (`ownerId`), — це очікувана поведінка `forbidNonWhitelisted`.

**`GET /tasks/2147483648` дає 500, у лозі `code: 'P2020'`, `originalCode: '22003'`** — id більший за
межу колонки `integer`. Відоме обмеження, див. нижче.

**curl-сесія раптом віддає 401 замість очікуваного 404** — змінна з токеном порожня (новий термінал)
або токен прострочився: повтори login. Перевірити: `echo "${TOKEN:0:16}"`.

**Створеної задачі не видно в DBeaver** — DBeaver показує знімок на момент відкриття: F5 / Refresh.
Що INSERT справді був, видно з лічильника: `SELECT last_value FROM tasks_id_seq;`. Дірки в id
після видалень — норма: `autoincrement` гарантує унікальність, а не суцільність.

**У стеку `dist/tasks/tasks.service.js:37`, а не `src/…ts`** — застосунок запущено як `node dist/main`
(так працює `start:prod`): без `--enable-source-maps` Node показує рядки скомпільованого JS.
`npm run start:dev` (`nest start`) додає цей прапорець сам. Шукай місце за назвою методу.

### Логування

**Як знайти запит за ID.** Клієнт показує `X-Request-Id` з відповіді (`curl -i` або заголовки у Flutter).
Локально: `grep '<id>' /tmp/taskflow.log` (лог, записаний через `2>&1 | tee`); після етапу Docker —
`docker compose logs api | grep '<id>'`. Рядок дає method, path, status і тривалість.

**Знайшов рядок зі `statusCode: 500` — де причина?** Рядком **вище** за часом —
`ERROR [ExceptionsHandler]` зі стектрейсом: filter обробляє помилку до відправки відповіді, а HTTP-рядок
пишеться після. Request ID у стектрейсі немає (див. «Відомі обмеження»), тож зіставляй за часом і шляхом.
У стектрейсі шукай `code`: `ECONNREFUSED` — база недоступна (див. «База й Prisma»), `P2xxx` — код Prisma.

**Запиту немає в лозі** — клієнт обірвав з'єднання до кінця відповіді: подія `finish` не настала
(лише `close`), і рядок не пишеться. Інша причина — рівень: при `LOG_LEVEL=error` зникають і 2xx, і 4xx.

**Рядків `[HTTP]` немає взагалі** — middleware не підключено: `AppModule` має `implements NestModule`,
а метод називатися саме `configure` (Nest шукає його за назвою).

**В e2e-виводі немає рядків `[HTTP]`** — так і має бути: `@nestjs/testing` підміняє логер на
`TestingLogger`, який глушить `log` і `warn` і друкує лише `error`. Middleware при цьому працює
(заголовок `X-Request-Id` у відповіді є).

**Об'єкт у лозі «драбиною» на кілька рядків** — у `ConsoleLogger` немає `compact: true` (`main.ts`).

**Перші рядки старту в іншому форматі, ніж решта** — немає `bufferLogs: true` у `NestFactory.create`.

**`Validation failed for env: … property LOG_LEVEL has failed the following constraints: isIn`** —
значення не з шести дозволених або не малими літерами (`WARN` не пройде, потрібно `warn`).

### Swagger

**`ERESOLVE unable to resolve dependency tree` з `peer @nestjs/core@"^11.0.1"` при встановленні `@nestjs/swagger`** —
поставлено лінійку під Nest 11 (`11.4.8`, тег `legacy`). Не додавай `--force` чи `--legacy-peer-deps`:
несумісність вистрілить у рантаймі. Потрібна лінійка під наш мажор: `npm install --save-exact @nestjs/swagger@12.1.2`.

**`npm warn install-scripts @scarf/scarf@…`** — залежність `swagger-ui-dist`; її postinstall-скрипт надсилає
статистику встановлень, і npm не запускає його без дозволу. `approve` не потрібен: Swagger UI працює і без нього.

**Схеми DTO в `/docs` порожні (`{}`), «Try it out» не підказує полів** — CLI-плагін не підхопився:
`plugins` має лежати всередині `compilerOptions` у `nest-cli.json`, а `start:dev` треба перезапустити
(watch-режим не перечитує `nest-cli.json`). Перевірка: `grep -c _OPENAPI_METADATA_FACTORY dist/tasks/dto/create-task.dto.js` → `1`.

**Біля ендпоінта зник підпис, у поля зник опис чи приклад** — над `/** */` стоїть `//`-коментар: парсер плагіна
очікує, що текст починається з `/**`. Нотатки для розробника — під JSDoc. Приклад з пробілами без лапок
(`@example Buy milk`) плагін відкидає: потрібно `@example "Buy milk"`.

**401 у «Try it out» після Authorize** — токен вставлено разом зі словом `Bearer` або з лапками (заголовок стає
`Bearer Bearer eyJ…`), або на контролері немає `@ApiBearerAuth()`, і UI просто не надсилає заголовок. Розгорни «Curl»
під відповіддю: там точний запит.

**404 на `/docs`** — застосунок перезапустився зі старим кодом або `SwaggerModule.setup` стоїть після `listen`.

### Тести

Помилки e2e-каркаса виходять одним рядком `Got error running globalSetup - …/test/global-setup.ts, reason: …`:
`globalSetup` — **де** впало, текст після `reason:` — **чому**. Жоден тест у цьому разі не запускається.

**`reason: TEST_DATABASE_URL is not set`** — змінної немає в `.env`. Додай її за зразком розділу «Тести»
в `.env.example`. Порожнє значення в командному рядку (`TEST_DATABASE_URL= npm run test:e2e`) дає те саме:
`dotenv` не перезаписує змінну, яка вже існує, навіть порожню.

**`reason: Refusing to run e2e tests against database "taskflow": its name must end with _test`** — у
`TEST_DATABASE_URL` вказано dev-базу. Спрацював запобіжник: базу не чіпали. Зміни назву бази в кінці URL.

**`P1001: Can't reach database server`**, а нижче **`reason: Command failed: npx prisma migrate deploy`** —
база не запущена: `docker compose up -d --wait db`. До `PrismaService` справа не доходить.

**`P2021: The table … does not exist`** у тестах — міграції не застосовано до тестової бази: перевір, що
`globalSetup` є в `test/jest-e2e.json`, і читай вивід `migrate deploy` угорі прогону.

**Тест падає лише разом з іншими файлами, а окремо (`npm run test:e2e -- tasks`) зелений** — файли йдуть
паралельно й чистять спільну базу один одному: перевір `--runInBand` у скрипті `test:e2e`.

**`expected 404 "Not Found", got 200 "OK"` у `returns 404 for another user's task…`** — це не помилка тесту,
а дірка в ownership: в одному з `where` у `TasksService` немає `ownerId`. Номер рядка в стеку показує метод.

### Docker (повний стек)

Спершу визнач, **чий лог читати**: помилка до старту контейнерів — це Compose (сам вивід команди),
`Exited (1)` у `migrate` — `docker compose logs migrate`, `api` не `healthy` — `docker compose logs api`.

**`error while interpolating services.api.environment.JWT_SECRET: required variable JWT_SECRET is missing a value`** —
змінної немає в `.env` або вона порожня. Жоден контейнер не чіпали: Compose перевіряє `:?`-змінні до старту.

**`Bind for 0.0.0.0:3000 failed: port is already allocated`** — порт 3000 зайнятий, найчастіше `npm run start:dev`
у сусідньому терміналі (`lsof -nP -iTCP:3000 -sTCP:LISTEN`). Зупини його або повний стек, працювати разом вони не можуть.

**`service "migrate" didn't complete successfully: exit 1`** — міграція або seed упали, і `api` навмисно не стартував.
Причина в `docker compose logs migrate`. Найчастіше `P1000: Authentication failed`: пароль у `.env` змінили після
першого старту, а volume пам'ятає старий (див. `POSTGRES_*` вище). Поверни пароль або `docker compose down -v`.

**`api` довго `starting`, потім `unhealthy`** — застосунок не відповідає на `/health`, найчастіше впав на старті.
`docker compose ps -a api` покаже `Exited (1)`, а `docker compose logs api` — причину: невалідний env (`Validation failed for env`)
або недоступна база (`P2010 … Can't reach database server at db` з `onModuleInit` у стеку). Ці рядки текстові, не JSON:
вони виникають до `useLogger`.

**`ReferenceError: exports is not defined in ES module scope`** у `dist/generated/prisma/client.js` — клієнт Prisma
згенеровано як ESM. Перевір, що в `generator client` у `prisma/schema.prisma` є `moduleFormat = "cjs"`, і перезбери
з `--build`. Перевірка: `docker compose run --rm --no-deps api grep -c import.meta dist/generated/prisma/client.js` → `0`.

**Змінив код, а контейнер поводиться по-старому** — `up` без `--build` бере вже зібраний образ. Завжди `up -d --build --wait`.

**`/health` каже `ok`, а запити дають 500** — база впала під час роботи. `/health` перевіряє лише, що процес живий
(див. «Відомі обмеження»); причина в `docker compose logs api`: `Can't reach database server at db`.

**`npm warn install-scripts … not yet covered by allowScripts`** у виводі збірки — npm 11 не запускає install-скрипти
залежностей без дозволу. Очікувано: `argon2` бере готову musl-збірку, а клієнт Prisma генерує наш `postinstall`.

**Рамка `Update available 7.10.1 -> 8.0.0-rc…`** у лозі `migrate` — CLI Prisma повідомляє про новий мажор. Не оновлюй:
версії зафіксовано свідомо (див. «Прийняті технічні рішення»).

**`exec format error`** — образ зібрано під іншу архітектуру процесора (Mac на Apple Silicon збирає `linux/arm64`).
Локально не виникає; для деплою на `amd64` (Ціль 2) образ збиратиме CI.

## Відомі обмеження

- `id` у шляху більший за 2 147 483 647 (межа `integer`) → 500 (Prisma `P2020`, PostgreSQL `22003`).
  `ParseIntPipe` пропускає будь-яке ціле. Закривається маленьким пайпом з перевіркою діапазону → 400.
- `GET /tasks` без пагінації, фільтрів і сортування: повертає всі власні задачі за зростанням `id`.
- Текст 404 відрізняється: `GET /tasks/:id` → `Task not found` (сервіс), `PATCH` / `DELETE` →
  `Resource not found` (фільтр Prisma). Статус однаковий, і жоден текст не розкриває, чи існує чужа задача.
- `message` у 400 буває двох форм: рядок від `ParseIntPipe` і масив від `ValidationPipe`.
- `GET /health` не перевіряє базу: її стан перевіряється лише на старті. Якщо база впаде
  під час роботи, `/health` і далі віддає 200, а login — 500. Важливо для healthcheck при деплої.
- e2e потребують запущеної бази. Файли йдуть по черзі (`--runInBand`), бо ділять одну тестову базу;
  зараз це ~3 с, але час росте лінійно з кількістю файлів.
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
- Request ID є лише в HTTP-рядку, а не в усіх логах запиту: стектрейс 500 від `ExceptionsHandler`
  пов'язаний із запитом тільки часом. Шлях розширення — `AsyncLocalStorage` (`node:async_hooks`) або
  перехід на Pino (`nestjs-pino`), який робить це з коробки.
- Помилка валідації env на старті друкується текстом навіть при `NODE_ENV=production`: вона виникає
  всередині `NestFactory.create`, ще до `useLogger`, і буфер скидає стандартний логер Nest. Застосунок
  однаково не стартує, а рядок видно в логах платформи — лише без фільтрів за полями.
- Запит, який клієнт обірвав до кінця відповіді, не потрапляє в лог (немає події `finish`).
- `/docs`, `/docs-json` і статика Swagger UI не проходять через middleware логування і guard: немає рядка
  `[HTTP]` і заголовка `X-Request-Id`. `SwaggerModule.setup` реєструє маршрути напряму в Express ще до
  `app.init()`, а middleware Nest додає під час init, тож Express відповідає раніше. Запити з UI до API
  логуються як звичайні.
- У `/docs` немає схем відповідей: контролери повертають Prisma-типи (`Task` — `type`, не клас), і плагін
  їх не бачить. Потрібні окремі response-класи (`TaskResponseDto` + `@ApiOkResponse`) — поза DoD.
- `@IsNotEmpty()` не дає `minLength: 1` у схемі: плагін це правило не переносить; валідація працює.
- У Docker `HEALTHCHECK` пише рядок `"path":"/health"` у лог раз на 30 с. Рахуючи запити, їх відкидають
  `grep -v`. На Render до нього додається проба платформи кожні 5 с: ~840 рядків на годину, поки сервіс
  не спить. Рішення 23.12.2026: лишаємо, бо пошуку за request ID це не заважає.
- `/docs` відкритий і на проді: повна карта API полегшує розвідку. Свідоме рішення для демо (17.12.2026).
- Локально образ збирається під архітектуру машини (на Mac з Apple Silicon — `linux/arm64`). Render і CI
  збирають `linux/amd64`; що той самий `Dockerfile` там працює, перевірено через
  `docker buildx build --platform linux/amd64`.
- На Render Free сервіс засинає після 15 хв без запитів, і перший запит після цього чекає ~1 хв.
  Перед демо варто відкрити `/health` заздалегідь.
- `migrate` використовує збиральну стадію образу (~1,5 GB з усіма devDependencies): лише локально,
  у production-образ API вона не потрапляє.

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
- [x] **15.10** CRUD `Task`, DTO-валідація, обробка помилок, перевірка ownership — ✅ 15.11 (із запізненням)
  - [x] `TasksModule`: `GET` / `POST /tasks`, `GET` / `PATCH` / `DELETE /tasks/:id` (204)
  - [x] ownership у `where` кожного запиту: чужа задача → 404 на `GET`, `PATCH`, `DELETE`; `ownerId` лише з токена
  - [x] `CreateTaskDto` / `UpdateTaskDto`: `trim`, межі довжини, enum статусу, `null` у PATCH; `ParseIntPipe` на `:id`
  - [x] `PrismaExceptionFilter` (`APP_FILTER`): `P2025` → 404, `P2002` → 409, решта → 500 зі стеком
  - [x] 5 unit-тестів сервісу (27 → 32); тест ловить прибраний з `where` `ownerId`
  - [x] curl-перевірки (CRUD, чуже, вісім 400, 401) і навмисні збої (без фільтра, id поза `integer`, `import type` для DTO)
  - [x] тест після практики — 7 / 10 (15.11)
- [x] **20.10** Уніфіковане логування: рівні, request ID, method / path / status / duration — ✅ 16.11 (із запізненням)
  - [x] рішення: вбудований `ConsoleLogger` + власний middleware, не Pino
  - [x] `LOG_LEVEL` у валідації env; `logLevelsFrom()`; текст у development, JSON у production (`flattenParams`, `redact`)
  - [x] `RequestLoggingMiddleware`: `X-Request-Id` (вхідний — лише валідний), рядок на `finish`, 5xx error / 4xx warn
  - [x] 13 unit-тестів (32 → 45): `LOG_LEVEL`, `logLevelsFrom`, middleware з фейковими `req` / `res`
  - [x] ручні перевірки: свій і невалідний ID, 200 / 400 / 401 / 404 / невідомий маршрут, пошук за ID у JSON
  - [x] навмисні збої: база впала → 500 + стектрейс, `LOG_LEVEL=banana`; пароль, JWT, `Authorization` у лозі — 0
  - [x] тест після практики — 7 / 10 (17.11)
- [x] **25.10** Swagger/OpenAPI + мінімум 10 тестів, з них 3 e2e — ✅ 20.11 (із запізненням)
  - [x] `@nestjs/swagger` 12.1.2 (точна версія, лінійка під Nest 12), Swagger UI `/docs`, OpenAPI JSON `/docs-json`, кнопка Authorize
  - [x] CLI-плагін у `nest-cli.json`: схеми DTO з типів і class-validator; описи й приклади з JSDoc
  - [x] `@ApiTags` (auth / health / tasks), `@ApiBearerAuth` на `/tasks` і `/auth/me`
  - [x] `UpdateTaskDto = PartialType(CreateTaskDto, { skipNullProperties: false })`, `@IfPresent()` в окремому файлі
  - [x] знайдено й виправлено баг етапу 5: `POST /tasks` з `"status":null` давав 500, тепер 400
  - [x] ручна перевірка в UI: register → login → Authorize → CRUD → `null` у PATCH / POST → Logout → 401
  - [x] окрема тестова база `taskflow_test`, `TEST_DATABASE_URL` із запобіжником `_test`, `migrate deploy` у `globalSetup`
  - [x] e2e: auth (6), tasks (8), logging (2), health (1) — разом 17; unit — 45
  - [x] навмисні збої: немає змінної, не та база, база впала, прибраний `ownerId` у `findOne` (ловлять і e2e, і unit)
  - [x] тест після практики, частина 1 (Swagger) — 9 / 10 (20.11)
  - [x] тест після практики, частина 2 (тести) — 8 / 10 (21.11)
- [x] **31.10** Dockerfile і Docker Compose, clean start за README, демо — ✅ 16.12 (із запізненням)
  - [x] `moduleFormat = "cjs"` у генераторі Prisma: однаковий CommonJS-клієнт на Mac і в Docker
  - [x] `.dockerignore`: контекст збірки ~650 КБ, без `.env`, `node_modules`, `.git`, `docs`
  - [x] multi-stage `Dockerfile` (`build` → `prune` → `runtime`): 448 MB, `USER node`, без CLI Prisma і TypeScript, `HEALTHCHECK`
  - [x] `compose.yaml`: одноразовий `migrate` (міграції + seed) і `api`; порядок через `service_healthy` / `service_completed_successfully`
  - [x] clean start на порожньому volume однією командою: міграцію застосовано, seed виконано, `api` `healthy` (холодна збірка ~3 хв)
  - [x] сценарій у контейнері: login, CRUD, чуже → 404, без токена → 401, пошук у лозі за `X-Request-Id`, токена в лозі немає
  - [x] README: швидкий старт, контейнери й порядок старту, env у Docker, troubleshooting, рішення
  - [x] тест після практики — 9 / 10 (16.12)
  - [ ] автор: огляд образу, навмисні збої (база впала, немає `JWT_SECRET`, впала міграція, старий образ) — не відмічено
  - [ ] автор: clean start зі свіжого клону за README, час старту — не відмічено
  - [ ] демо ментору — веде автор окремо

**Ціль 1 закрито 16.12.2026** рішенням автора (дедлайн 31.10.2026). Три пункти етапу 31.10 без галочки
залишено відкритими свідомо: етап закрито без них.

## Журнал етапів (Ціль 2)

Нові цілі замість дедлайнів PDP, що минули до старту (див. `CLAUDE.md`, розділ 4).

- [x] **17.12** (PDP 15.11) Схема деплою, акаунти, production image — виконано 22.12 (із запізненням)
  - [x] схема, ролі hosting / database / DNS-HTTPS / CI-CD, бюджет, секрети, міграції — `docs/deployment.md`
  - [x] факти про free-тарифи Render, Neon, GitHub з посиланнями; що лишилось припущенням — позначено
  - [x] образ `runtime` збирається й працює під `linux/amd64` (`PORT=10000`, register / login)
  - [x] акаунти Render і Neon — автор, 22.12
- [x] **18.12** (PDP 30.11) Neon, connection string і секрети через env, production migrations — виконано
  22.12 (із запізненням)
  - [x] історія git перевірена gitleaks — 0 знахідок; репозиторій відкрито (public)
  - [x] job `migrate` (`prisma migrate deploy` на direct-рядку), environment `production` лише для `main`
  - [x] `RENDER_GIT_COMMIT` у валідації env, `.env.example` і README; таймаут з'єднання з базою 10 с
  - [x] проєкт Neon (Frankfurt, Postgres 18.7); `DATABASE_URL` у Render, `MIGRATION_DATABASE_URL`
    і `RENDER_DEPLOY_HOOK_URL` в environment `production` — автор
  - [x] перша production-міграція (`20261106155213_init`) — workflow «Migrate production database», 22.12;
    seed на проді свідомо не запускається
- [x] **19.12** (PDP 15.12) Деплой на Render за HTTPS, `/health`, логи за request ID, дані після redeploy —
  виконано 23.12 (із запізненням)
  - [x] Blueprint `render.yaml`; `HEALTHCHECK` за `$PORT`; `/health` повертає `commit`
  - [x] сервіс створено з Blueprint (22.12), HTTPS, register / login / створення задачі через `curl`
  - [x] запит із власним `X-Request-Id` знайдено в логах Render (23.12)
  - [x] задача на місці після restart (23.12)
  - [x] задача на місці після redeploy — перший деплой через `deploy.yml` (23.12)
- [x] **21.12** (PDP 31.12) GitHub Actions на pull request, зламаний тест блокує merge — виконано 23.12
  (із запізненням)
  - [x] `ci.yml`: clean install, `lint:check`, build, unit, e2e на service container, Docker build з кешем
  - [x] ruleset на `main`: PR, обов'язкові `checks` і `docker-build`, без force-push
  - [x] PR #15 з навмисно зламаним тестом: `checks` упав на `npm test`, merge заблоковано, PR закрито (23.12)
- [x] **23.12** (PDP 15.01) Деплой з `main` лише після CI, міграції, smoke test — виконано 23.12
  - [x] `deploy.yml`: CI → `migrate` → deploy hook із SHA → чекання `commit` у `/health` → smoke test
  - [x] перший деплой через pipeline зелений: `e52a050`, ~6 хв від мерджу (CI 3 хв, міграції ~1 хв, збірка
    й перемикання в Render ~1 хв, smoke test 9 запитів)
- [ ] **30.12** (PDP 31.01) 3 деплої, вправа rollback / recovery, runbook; фінальне демо — до 31.01
  - [x] ≥3 успішні деплої: `386b288` (Blueprint), `e52a050`, `38f791e`, повторний `38f791e` і `3cce819` (pipeline)
  - [x] вправа rollback коду: Render Rollback `38f791e` → `e52a050` за ~30 с, повернення через Run workflow (23.12)
  - [x] вправа відновлення бази: задачу видалено, Neon instant restore на хвилину раніше повернув її (23.12)
  - [x] `docs/runbook.md` і сценарій демо `docs/demo.md`
  - [ ] фінальне демо — автор, до 31.01
