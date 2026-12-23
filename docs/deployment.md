# Деплой TaskFlow API

Схема production-середовища Цілі 2: хто що робить, де живуть секрети, як ідуть міграції і скільки
це коштує. Що робити, коли щось зламалось, описує `docs/runbook.md`; сценарій демо — `docs/demo.md`.

> Стан на 23.12.2026: API працює на <https://taskflow-api-agdp.onrender.com>, кожен push у `main` іде через
> `deploy.yml` (CI → міграції → деплой → smoke test). Вправи rollback і відновлення бази проведено 23.12.

## Схема

```mermaid
flowchart LR
  dev([Автор]) -->|feature-гілка, PR| gh[GitHub]

  subgraph actions[GitHub Actions]
    ci[CI: checks + docker-build]
    mig[migrate: prisma migrate deploy]
    hook[deploy: deploy hook ?ref=SHA]
    wait[чекати commit у /health]
    smoke[smoke test]
    ci --> mig --> hook --> wait --> smoke
  end

  gh -->|pull_request| ci
  gh -->|ruleset: merge лише з зеленим CI| main[(main)]
  main -->|push| ci

  mig -->|direct URL| neon[(Neon PostgreSQL<br/>Frankfurt)]
  hook --> render[Render<br/>Free Web Service<br/>Frankfurt]
  render -->|git clone + docker build| render
  render -->|pooled URL| neon

  user([Клієнт: curl / Swagger]) -->|HTTPS| tls["*.onrender.com<br/>TLS від Render"]
  tls --> render
  wait -->|GET /health| tls
  smoke -->|login, /tasks| tls
```

На pull request працює лише CI (зліва). Після merge у `main` той самий CI запускається ще раз на
merge-коміті, і лише після нього йдуть міграції, деплой і smoke test. Червоний крок зупиняє все,
що праворуч від нього.

## Чотири ролі

| Роль | Хто | Що робить | Чого не робить |
|---|---|---|---|
| **Hosting** | Render, Free Web Service | Клонує репозиторій, збирає `Dockerfile`, запускає контейнер, перевіряє `/health`, перемикає трафік на нову версію, зберігає логи 7 днів | Не запускає міграції (pre-deploy — лише на платних тарифах), не зберігає дані: диск контейнера зникає при кожному деплої |
| **Database** | Neon PostgreSQL 18, Free | Зберігає дані окремо від контейнера, тож вони переживають restart і redeploy. Pooled-рядок — для API, direct — для міграцій | Не знає про деплої: rollback коду схему не відкочує |
| **DNS / HTTPS** | Render | Дає адресу `taskflow-api-….onrender.com` і TLS-сертифікат до неї, приймає HTTPS і передає контейнеру звичайний HTTP на `PORT` | Власного домену немає, і він не потрібен |
| **CI/CD** | GitHub Actions + ruleset на `main` | Перевіряє кожен PR (lint, тести, build, Docker build) і блокує merge з червоним CI; після merge застосовує міграції, просить Render деплоїти і перевіряє результат | Не збирає образ для Render: Render збирає його сам з того самого коміту |

Схожі пари, які легко сплутати:

- **Docker `HEALTHCHECK`** — інструмент Compose: «познач контейнер `healthy`, коли `/health` відповідає».
  **`healthCheckPath` Render** — інструмент платформи: «не пускай трафік на нову версію, поки `/health` не відповість 2xx».
- **pooled-рядок Neon** (`-pooler` у хості) — для застосунку: «тримай тисячі коротких з'єднань через PgBouncer».
  **direct-рядок** — для міграцій: «одне довге з'єднання з advisory lock, якого PgBouncer не втримає».
- **CI на pull request** — сторож merge: «чи можна вливати цей код у `main`?».
  **CI у `deploy.yml`** — сторож деплою: «чи можна везти на прод саме цей merge-коміт?».

## Середовища

| | Локально (`docker compose`) | CI (GitHub Actions) | Production |
|---|---|---|---|
| API | контейнер `api`, порт 3000 | — (e2e піднімають застосунок у процесі Jest) | Render, порт 10000, HTTPS |
| База | контейнер `db` (Postgres 18) | service container `postgres:18-alpine`, живе лише під час job | Neon Free, Postgres 18, `aws-eu-central-1` |
| Міграції | сервіс `migrate` перед `api` | `globalSetup` e2e | job `migrate` у GitHub Actions перед деплоєм |
| Seed | так, alice і bob | ні (e2e створюють дані через API) | **ні**: спільний демо-пароль на публічній адресі — ризик |
| Секрети | `.env` на Mac | генеруються в job і маскуються (`JWT_SECRET`) | Render env + GitHub environment `production` |
| Логи | `docker compose logs` | лог job-а | Render → Logs, пошук за текстом і regex |

## Секрети: де живуть і хто їх бачить

Жодного значення з таблиці немає в git, у чаті чи в лозі. GitHub маскує секрети в логах Actions.

| Змінна | Де живе | Хто вводить | Хто читає |
|---|---|---|---|
| `DATABASE_URL` (pooled, `?sslmode=verify-full`) | Render → Environment | автор, один раз при створенні Blueprint (`sync: false`) | API (`PrismaService`) |
| `JWT_SECRET` | Render → Environment | Render генерує сам (`generateValue: true`), людина значення не бачить | API (`JwtModule`) |
| `MIGRATION_DATABASE_URL` (direct, як дає Neon) | GitHub → environment `production` | автор, `gh secret set` | job `migrate` |
| `RENDER_DEPLOY_HOOK_URL` | GitHub → environment `production` | автор, `gh secret set` | job `deploy` |
| `SMOKE_USER_EMAIL`, `SMOKE_USER_PASSWORD` | GitHub → environment `production` | асистент згенерував одразу в секрет, значення не друкувалось | job `smoke` |
| Render API key | `~/.config/taskflow/render-api-key` на Mac автора, `chmod 600` | автор | асистент локально: статуси деплоїв, логи, rollback. Права без доступу до environment variables |

Environment `production` дозволено лише гілці `main`: workflow з feature-гілки чи PR цих секретів
не отримує.

Перевірка, що секрети не потрапили в git (17.12.2026): `gitleaks` 8.30.1 по всій історії — 0 знахідок;
справжні пароль бази й `JWT_SECRET` з локального `.env` в історії не зустрічаються.
Повторити перевірку:

```bash
docker run --rm -v "$PWD:/repo:ro" -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0='*' zricethezav/gitleaks:latest git /repo --redact --no-banner
```

## Міграції

- Production-міграції запускає **job `migrate` у GitHub Actions** (`.github/workflows/migrate.yml`):
  `npx prisma migrate deploy` з `DATABASE_URL` = direct-рядок Neon. Вручну — Actions →
  «Migrate production database» → Run workflow; автоматично — з `deploy.yml` перед кожним деплоєм.
- Чому не pre-deploy Render: він є лише на платних інстансах (Starter, $7/міс), а бюджет PDP — 0–5 USD.
  Порядок той самий: впала міграція → деплою немає.
- Міграція застосовується **до** нової версії коду, тож кілька хвилин стара версія працює на новій схемі.
  Правило: міграція має бути сумісною з кодом, що зараз на проді. Додати колонку з default — можна;
  перейменувати чи видалити колонку — у два деплої (спершу код перестає її читати, потім міграція).
- Rollback у Render повертає код, але **не схему**. Тому відкат міграції — окрема нова міграція вперед.
- `sslmode`: для API — `verify-full` (pg 8 і так трактує `require` як `verify-full`, але пише
  SECURITY WARNING у лог); для міграцій — рядок Neon як є (`require`): Prisma CLI `verify-full` не знає
  і мовчки працює без TLS, що перевірено локально.

## Production image

- Той самий `Dockerfile`, що й локально: `build` → `prune` → `runtime`, `USER node`, без Prisma CLI.
- Render збирає його під `linux/amd64`. Перевірено 16.12.2026 на Mac (Apple Silicon):
  `docker buildx build --platform linux/amd64 --target runtime .` збирається без змін, контейнер
  стартує під емуляцією (`uname -m` = `x86_64`), `GET /health` 200 на `PORT=10000`, register 201,
  login 200 (`argon2` бере готову musl-збірку для x64). CI збирає той самий `runtime` на amd64 у кожному PR.
- `HEALTHCHECK` читає `${PORT:-3000}`, тож працює і в Compose (3000), і на Render (10000).
- `GET /health` повертає `commit` (`RENDER_GIT_COMMIT`), щоб було видно, яка версія відповідає.

## Бюджет

| Сервіс | План | Ціна | Ліміти, що стосуються нас |
|---|---|---|---|
| GitHub | Free, public-репозиторій | $0 | Actions на стандартних runner-ах у public-репозиторіях безкоштовні |
| Render | Hobby workspace + Free instance | $0 | 750 год/міс, 500 хв збірки/міс, засинає після 15 хв, ~1 хв холодного старту, 0,1 CPU / 512 MB |
| Neon | Free | $0 | 1 GB на проєкт, 100 CU-год/міс, засинає після 5 хв (прокидається за сотні мс), історія для restore — 6 год |
| **Разом** | | **$0 / міс** | бюджет PDP 0–5 USD |

## Перевірені факти про платформи

Перевірено 16–17.12.2026 за офіційною документацією. ✅ — документація каже прямо;
🧪 — перевірено на нашому сервісі (22–23.12.2026); ❓ — припущення, перевіряємо на практиці.

**Render** (сторінки без дати; індекс документації згенеровано 15.12.2026)

- ✅ Free web service засинає після 15 хв без вхідного трафіку, прокидається ~1 хв; 750 год/міс на workspace; 0,1 CPU / 512 MB — [render.com/docs/free](https://render.com/docs/free)
- ✅ Hobby: 500 хв збірки на місяць; без способу оплати після вичерпання збірки зупиняються до кінця місяця — [render.com/pricing](https://render.com/pricing), [render.com/docs/build-pipeline](https://render.com/docs/build-pipeline)
- ✅ Pre-deploy command — лише платні web services, private services і background workers — [render.com/docs/deploys](https://render.com/docs/deploys)
- ✅ Health check: HTTP-проба `healthCheckPath` кожні кілька секунд; деплой, що не став здоровим за 15 хв, скасовується, а стара версія працює далі — [render.com/docs/health-checks](https://render.com/docs/health-checks), [render.com/docs/deploys](https://render.com/docs/deploys)
- 🧪 Dockerfile `HEALTHCHECK` Render, схоже, теж виконує, хоча документація про нього мовчить: крім проби
  `healthCheckPath` кожні 5 с, у логах є ще один `GET /health` кожні 30 с — це `--interval=30s`. Разом
  ~840 рядків `/health` на годину, поки сервіс не спить
- 🧪 Збирач Render приймає `HEALTHCHECK --start-interval`: перша збірка пройшла за 2 хв 36 с
- 🧪 Повторна збірка з кешем шарів у Render — ~1 хв (від виклику hook до live — 66 с)
- 🧪 Якщо ім'я сервісу на `onrender.com` зайняте, Render додає суфікс: наш — `taskflow-api-agdp.onrender.com`
- 🧪 Перший запит після доби сну — 37 с до відповіді; застосунок стартує за секунди, решта — платформа
- 🧪 Restart (Manual Deploy → Restart service) — у Events як `server_restarted`, у списку деплоїв його
  немає; той самий коміт і змінні, новий контейнер — [render.com/docs/deploys](https://render.com/docs/deploys)
- 🧪 Render звітує про свої деплої в GitHub: у репозиторії з'явилось environment `main - taskflow-api`
- ✅ `PORT` за замовчуванням 10000, слухати треба `0.0.0.0` — [render.com/docs/web-services](https://render.com/docs/web-services)
- ✅ Blueprint: `plan: free`, `region` не змінюється після створення, `autoDeployTrigger: 'off' | commit | checksPass`, `generateValue` — випадкові 256 біт у base64, `sync: false` питає значення лише при створенні — [render.com/docs/blueprint-spec](https://render.com/docs/blueprint-spec)
- ✅ Deploy hook: GET/POST без заголовків, `?ref=<sha>` деплоїть конкретний коміт (і вимикає auto-deploy), відповідь 200 містить id деплою; URL — секрет — [render.com/docs/deploy-hooks](https://render.com/docs/deploy-hooks)
- ✅ Rollback на Free — лише до двох попередніх деплоїв; повертає артефакт збірки й змінні, базу не чіпає; rollback з дашборду вимикає auto-deploy — [render.com/docs/free](https://render.com/docs/free), [render.com/docs/rollbacks](https://render.com/docs/rollbacks); 🧪 rollback без збірки — Live за 26–29 с
- ✅ Логи Hobby — 7 днів, пошук за текстом, `*` і regex, фільтри за рівнем і часом — [render.com/docs/logging](https://render.com/docs/logging)
- ✅ API-ключі з 18.11.2026 прив'язані до одного workspace з окремими правами; endpoints для деплоїв, restart, rollback і логів — [render.com/docs/api](https://render.com/docs/api), [changelog](https://render.com/changelog)
- ✅ `RENDER_GIT_COMMIT` доступна під час виконання — [render.com/docs/environment-variables](https://render.com/docs/environment-variables); 🧪 повний SHA у `/health` і після деплою з Blueprint, і після деплою hook-ом з `?ref=<sha>` — саме той коміт
- 🧪 API-ключ із правом Monitoring шукає логи сервісу за текстом (`GET /v1/logs?text=…`): запит знайдено за власним `X-Request-Id`
- ✅ Frankfurt доступний для Free — [render.com/docs/regions](https://render.com/docs/regions), [status.render.com](https://status.render.com)

**Neon** (сторінки оновлено 11–16.12.2026)

- ✅ Free: 1 GB на проєкт, 100 CU-год/міс, 10 гілок, 5 GB egress, без картки — [neon.com/pricing](https://neon.com/pricing), [neon.com/docs/introduction/plans](https://neon.com/docs/introduction/plans)
- ✅ Scale to zero після 5 хв, на Free не вимикається; пробудження — сотні мілісекунд — [neon.com/docs/introduction/scale-to-zero](https://neon.com/docs/introduction/scale-to-zero), [neon.com/docs/connect/connection-latency](https://neon.com/docs/connect/connection-latency)
- ✅ Pooled (`-pooler`, PgBouncer у transaction mode) — для застосунку; direct — для міграцій — [neon.com/docs/connect/connection-pooling](https://neon.com/docs/connect/connection-pooling), [neon.com/docs/guides/prisma](https://neon.com/docs/guides/prisma)
- ✅ Рядок за замовчуванням має `sslmode=require&channel_binding=require`; Neon радить `verify-full` — [neon.com/docs/connect/connect-securely](https://neon.com/docs/connect/connect-securely)
- ✅ Історія для restore на Free — 6 год (до 1 GB змін) — [neon.com/docs/postgres/backup-restore/history-window](https://neon.com/docs/postgres/backup-restore/history-window); 🧪 instant restore на Free працює: Backup & Restore → Restore from history, 0,4 с; стан до restore — у гілці `production_old_<час>`; рядки підключення не змінюються, API перепідключився сам (перший запит ~1 с, без 5xx) — [neon.com/docs/introduction/branch-restore](https://neon.com/docs/introduction/branch-restore)
- ✅ `aws-eu-central-1` (Frankfurt) доступний; Postgres 18 — версія за замовчуванням — [neon.com/docs/introduction/regions](https://neon.com/docs/introduction/regions); 🧪 наш проєкт — 18.7
- 🧪 З pooled-рядком і `sslmode=verify-full` API стартує без попередження `pg` про `sslmode`

**Prisma 7 і node-postgres**

- ✅ CLI бере URL лише з `datasource.url` у конфігу; `directUrl` прибрано у v7 — [prisma.io/docs/orm/v7/reference/prisma-config-reference](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference)
- ✅ `migrate deploy` бере advisory lock і через PgBouncer не працює — [prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production)
- ✅ `pg` 8.23 / `pg-connection-string` 2.14: `sslmode=require` = `verify-full` з попередженням; `channel_binding` з URL ігнорується (перевірено в коді `node_modules`)
- ✅ Prisma CLI з `sslmode=verify-full` підключається без TLS (перевірено локально: на сервері без TLS дійшло до автентифікації), тож для міграцій лишаємо `require`
- ✅ Neon-URL проходить валідацію `DATABASE_URL` (`@IsUrl`), є тест

**GitHub** (сторінки без дати)

- ✅ Protected branches і rulesets на Free — лише в public-репозиторіях — [docs.github.com: about rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)
- ✅ Environments і environment secrets на Free — лише в public-репозиторіях — [docs.github.com: deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
- 🧪 Кеш Actions, створений у PR-гілці, недоступний у `main`: перший `docker-build` на `main` — 0% кешу, 3 хв
- ✅ Стандартні runner-и в public-репозиторіях безкоштовні — [docs.github.com: Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- ✅ Для персонального репозиторію bypass-список ruleset недоступний: правило діє і на власника — [docs.github.com: about protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

## Рішення (17.12.2026)

| Рішення | Причина |
|---|---|
| Репозиторій public, нові коміти з noreply-email GitHub | На Free лише так працюють ruleset «CI обов'язковий» і environment-секрети. Перед відкриттям історію перевірено gitleaks |
| Ruleset на `main`: лише через PR, обов'язкові `checks` і `docker-build`, без force-push і видалення | Вимога PDP «помилка перевірки блокує merge». Bypass для персонального репозиторію недоступний, тож правило діє і на власника |
| Міграції — job у GitHub Actions з direct-рядком, не pre-deploy Render | Pre-deploy платний; PDP вимагає контрольований запуск міграцій і бюджет 0–5 USD, а не конкретне місце |
| Деплой — deploy hook з `?ref=<SHA>` з GitHub Actions після CI і міграцій; auto-deploy у Render вимкнено | Увесь шлях — один граф в Actions; деплоїться саме той коміт, що пройшов CI |
| Seed на проді не запускається; smoke test ходить окремим користувачем із секретів | alice і bob зі спільним паролем на публічній адресі — ризик |
| `/health` лишається liveness, без перевірки бази | Базу перевіряє старт (`SELECT 1`) і smoke test. Перевірка бази в `/health` змушувала б Render перезапускати сервіс і будила б Neon кожні кілька секунд |
| `/docs` на проді відкритий | API client для фінального демо; задачі однаково захищені JWT, реєстрація відкрита, реальних даних немає |
| Render і Neon у Frankfurt | Мінімальна затримка між API і базою; найближче до автора |
