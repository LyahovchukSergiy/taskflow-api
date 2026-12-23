# Runbook TaskFlow API (production)

Що робити, коли на проді щось не так: де дивитись, як знайти причину і як повернути робочий стан.
Схема, ролі й секрети описані в `docs/deployment.md`, а сценарій демо — у `docs/demo.md`.

## Адреси

| Що | Де |
|---|---|
| API | <https://taskflow-api-agdp.onrender.com> |
| Liveness і версія | `GET /health` повертає `status` і `commit` (SHA, що зараз відповідає) |
| Swagger | <https://taskflow-api-agdp.onrender.com/docs> |
| CI і деплой | GitHub → Actions: «CI» (pull request), «Deploy» (push у `main`), «Migrate production database» |
| Хостинг | Render → сервіс `taskflow-api` (`srv-dclad7s0916s73ddfrq0`): таблиця деплоїв, Events, Logs, Settings |
| База | Neon → проєкт `taskflow` → гілка `production`: Monitoring, SQL Editor, Backup & Restore |
| Статус платформ | <https://status.render.com>, <https://neonstatus.com>, <https://www.githubstatus.com> |

## Здоровий стан

```bash
curl -sS https://taskflow-api-agdp.onrender.com/health
```

```bash
git fetch -q && git rev-parse origin/main
```

- `/health` відповідає `"status":"ok"`, а `commit` збігається з останнім комітом `main`.
- Останній запуск Actions → Deploy зелений, у Render верхній деплой — **Live** з тим самим комітом.
- Перший запит після 15 хв тиші чекає 40–60 с: Free-інстанс спав. Це норма, не збій.

## Де що видно

- **Статус CI**: у PR унизу (`checks`, `docker-build`) і в Actions. Клік **Details** відкриває лог упалого
  кроку.
- **Події деплою**: Render → **Events**. Там видно `build_started` / `build_ended`, `deploy_started` /
  `deploy_ended`, `server_restarted`, причину невдачі. Rollback і hook-деплої є і в таблиці деплоїв,
  restart — лише в Events.
- **Логи застосунку**: Render → **Logs**, 7 днів, пошук за текстом. Кожен HTTP-запит — один JSON-рядок:
  `requestId`, `method`, `path`, `statusCode`, `durationMs`. 4xx пишуться рівнем `warn`, 5xx — `error`
  разом зі стеком. У тому ж потоці є й лог збірки (рядки `#13 …`, `npm warn …` — не помилки).
- **База**: Neon → Monitoring (чи активний compute), SQL Editor (запити руками), Backup & Restore.

### Знайти запит за request ID

Кожна відповідь має заголовок `X-Request-Id`. Свій id можна передати в запиті: латиниця, цифри й `-`,
до 64 символів, інакше сервер згенерує UUID.

```bash
curl -sS -i -H 'X-Request-Id: check-1' https://taskflow-api-agdp.onrender.com/health
```

Далі Render → Logs → пошук `check-1`. Smoke test підписує кроки як `smoke-<run id>-<крок>`, і ця назва є
в повідомленні про помилку в Actions. Усі помилки сервера: пошук `"level":"error"`.

## Збій за симптомом

| Симптом | Де видно | Найімовірніша причина | Що робити |
|---|---|---|---|
| Merge заблоковано, `checks` червоний | PR → Details → упалий крок | lint, build, unit або e2e | Відтворити локально (`npm run check`, `npm run test:e2e`), виправити в тій самій гілці |
| `docker-build` червоний | лог job-а | `Dockerfile`, `npm ci` в образі, lockfile | `docker build --target runtime .` локально |
| Deploy: червоний `ci` | Actions → Deploy | Два PR окремо зелені, разом — ні | Прод не змінювався. Виправити новим PR |
| Deploy: червоний `migrate` | лог кроку, рядок `migrate status` | SQL міграції, Neon недоступний, нема секрету | Прод не змінювався: деплой не стартує. Перевірити neonstatus. Впала міграція в Prisma позначена `failed`, і наступний `migrate deploy` не піде, доки її не розібрати (`prisma migrate resolve`) — лише розуміючи, що вже застосовано |
| Deploy: `Render deploy hook failed with HTTP 4xx` | лог кроку `deploy` | Hook перегенеровано, секрет застарів | Процедура «Ротація секретів» → deploy hook, потім Re-run failed jobs |
| Deploy: `After 900s the live commit is …, not …` | Render → Events | Збірка впала, застосунок не пройшов health check за 15 хв, або Render ще будує | Render лишає живою стару версію, користувачі не постраждали. Лог збірки чи старту — в Events → деплой. Виправити PR-ом |
| Deploy: червоний `smoke` | `Expected HTTP …, got …. Search Render > Logs for smoke-…` | Нова версія вже live і зламана | Rollback у Render (≤1 хв), потім виправлення PR-ом |
| API віддає 500 | Logs: `"level":"error"` з `requestId` і стеком | Баг у коді або помилка Prisma | За `requestId` знайти стек. Масово — rollback |
| Деплой не стає Live, у логах помилка підключення до бази на старті | Events: deploy failed; Logs | Neon недоступний або неправильний `DATABASE_URL` | neonstatus; Neon → Monitoring; `DATABASE_URL` у Render — pooled (`-pooler`) з `sslmode=verify-full`. Стара версія працює далі. Старт чекає базу не довше 10 с |
| Відомі записи зникли або зіпсовані | API: 404 / дивні дані | Помилковий DELETE / UPDATE, погана міграція | Відновлення бази в Neon, поки не минуло 6 год |
| Після деплою всі токени дають 401 | — | Змінено `JWT_SECRET` | Очікувано після ротації: залогінитись знову |

## Процедури

### Redeploy `main` без зміни коду

Actions → **Deploy** → **Run workflow** → `main`. Повний шлях (CI, міграції, деплой, smoke) — 4–5 хв.
Те саме з терміналу:

```bash
gh workflow run deploy.yml --ref main --repo LyahovchukSergiy/taskflow-api
```

### Rollback коду

1. Render → `taskflow-api` → таблиця деплоїв → **Rollback** у рядку останнього робочого деплою.
   На Free доступні лише два попередні.
2. **Rollback to this deploy**. Render бере вже зібраний образ, тож без збірки: ~30 с.
3. Перевірити `/health`: `commit` = цільовий.
4. Далі — виправлення через PR. Його мердж пройде pipeline і поверне прод на `main`. Якщо проблема була
   не в коді, достатньо Redeploy `main`.

Rollback **не чіпає базу**: міграцію, яку принесла погана версія, він не скасує. Тому міграції мають бути
сумісні з попередньою версією коду (див. `docs/deployment.md`, «Міграції»). Rollback вимикає auto-deploy;
у нас він і так вимкнений (`autoDeployTrigger: 'off'`).

### Відновлення бази (Neon instant restore)

1. Визначити момент **до** аварії: час першого поганого запиту — з Render → Logs.
2. Neon → `taskflow` → гілка `production` → **Backup & Restore** → **Restore from history** →
   **Point in time**. Під полем показано часовий пояс (Europe/Kyiv).
3. **Preview data** і запит на вибраний момент, наприклад `SELECT id, title FROM tasks;` — переконатися,
   що потрібні дані там є. Поле за замовчуванням показує «зараз»: restore на нього нічого не лагодить.
4. **Restore** → підтвердити. Займає частки секунди. Стан до відновлення зберігається в гілці
   `production_old_<час>` — через неї restore можна скасувати.
5. API перепідключається сам: перший запит після restore ~1 с, без помилок. Рядки підключення не
   змінюються, Render і GitHub чіпати не треба.

Обмеження: на Free історія — 6 год. Відкочується **вся** база: усе, записане після вибраного моменту,
зникає. Тому момент — якомога ближче до аварії.

### Restart

Render → **Manual Deploy** → **Restart service**. Той самий коміт і змінні, новий контейнер, без простою.
Для процесу, що завис або росте в пам'яті. Нові змінні середовища restart не підхоплює — для них деплой.

### Міграції вручну

Actions → **Migrate production database** → **Run workflow** → `main`. Job спершу показує
`prisma migrate status`, потім виконує `prisma migrate deploy`. Деплой коду він не запускає.

### Ротація секретів

Значення не друкуються в терміналі й не потрапляють у чат: копіювати через буфер (`pbcopy`), вводити в UI
або в `gh secret set`, який сам питає значення.

| Секрет | Як | Наслідок |
|---|---|---|
| `JWT_SECRET` | `openssl rand -base64 32 \| pbcopy` → Render → Environment → `JWT_SECRET` → вставити → **Save and deploy** | Усі видані токени недійсні (401), треба залогінитись знову |
| Пароль бази (`neondb_owner`) | Neon → Roles → Reset password. Новий pooled-рядок з `sslmode=verify-full` → Render `DATABASE_URL` → **Save and deploy**. Новий direct-рядок → `gh secret set MIGRATION_DATABASE_URL --env production --repo LyahovchukSergiy/taskflow-api` | Доки Render не отримав новий рядок, API не підключиться до бази. Робити одразу обидва кроки |
| Deploy hook | Render → Settings → Deploy Hook → **Regenerate hook** → `gh secret set RENDER_DEPLOY_HOOK_URL --env production --repo LyahovchukSergiy/taskflow-api` | Старий URL більше не деплоїть |
| Пароль smoke-користувача | `openssl rand -hex 24 \| gh secret set SMOKE_USER_PASSWORD --env production --repo LyahovchukSergiy/taskflow-api` і так само новий `SMOKE_USER_EMAIL` (`smoke-<hex>@example.com`) | Новий користувач зареєструється на першому smoke test |
| API-ключ Render асистента | Render → Account Settings → API Keys → видалити ключ, файл `~/.config/taskflow/render-api-key` | Асистент більше не бачить деплоїв і логів |

## Журнал вправ

| Дата | Вправа | Результат |
|---|---|---|
| 23.12.2026 | Restart | Подія `server_restarted`, новий контейнер; задача, створена до restart, на місці |
| 23.12.2026 | Зламаний тест у PR (#15) | `checks` упав на `npm test` (`Expected "broken-on-purpose"`, `Received "ok"`), `docker-build` зелений, merge заблоковано ruleset-ом; PR закрито без мерджу |
| 23.12.2026 | Rollback `38f791e` → `e52a050` у Render | Live за 26–29 с без збірки; `/health` показав `e52a050`; база не змінилась |
| 23.12.2026 | Повернення на `main` (Run workflow) | Повний pipeline 4,5 хв, smoke 7 / 7, `/health` знову `38f791e` |
| 23.12.2026 | Відновлення бази в Neon | Задачу видалено о 18:19:17 (Київ). Перша спроба — restore на 18:27 (час за замовчуванням), задачі не повернуло. Друга — на 18:18:00: restore 0,4 с, задача на місці, перший запит API після restore 1 с, помилок 5xx немає |

## Відомий шум

- `/health` у логах: ~840 рядків на годину, поки сервіс не спить (проба Render кожні 5 с і `HEALTHCHECK`
  з `Dockerfile` кожні 30 с). На пошук за `requestId` не впливає.
- `npm warn deprecated …` і `npm warn install-scripts …` у лозі збірки — попередження npm, не помилки.
