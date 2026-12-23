# Сценарій фінального демо (Ціль 2)

~20 хвилин: схема, шлях зміни від PR до проду, API вживу, збій і діагностика, rollback і відновлення бази.
Довідка під час демо — `docs/runbook.md`, схема — `docs/deployment.md`.

## Підготовка (за 10 хв до початку)

1. Розбудити сервіс: Free-інстанс після 15 хв тиші спить, перший запит чекає до хвилини.

   ```bash
   curl -sS https://taskflow-api-agdp.onrender.com/health
   ```

2. Відкрити вкладки:
   - GitHub → Actions (останній запуск «Deploy») і закритий PR #15;
   - Render → сервіс `taskflow-api` (таблиця деплоїв) і його **Logs**;
   - Neon → проєкт `taskflow` → **Backup & Restore** і **Branches**;
   - <https://taskflow-api-agdp.onrender.com/docs>.
3. Підготувати маленьку зміну для частини 2, наприклад рядок у README, у гілці `demo/<тема>`: PR ще не
   відкривати.

## 1. Схема (3 хв)

Показати діаграму з `docs/deployment.md` і пояснити три ролі на прикладі локального compose:

| Локально | На проді | Роль |
|---|---|---|
| `db` | Neon (Postgres 18, Frankfurt) | Дані. Живуть окремо від контейнера, тож переживають restart і деплой |
| `migrate` | job `migrate` у GitHub Actions | Нові SQL-міграції перед кожним деплоєм; впала — деплою немає |
| `api` | Render (Free Web Service) | Той самий образ з того ж `Dockerfile`; Render дає HTTPS, health check, логи |

Секрети: лише в Render і в GitHub environment `production`, яке доступне тільки гілці `main`.

## 2. Від PR до проду (7 хв)

1. Відкрити PR з підготовленої гілки. Показати дві обов'язкові перевірки: `checks` (lint, build, unit,
   e2e на тимчасовому Postgres) і `docker-build`.
2. Поки CI йде (~2–3 хв) — показати ruleset: без зелених перевірок кнопка Merge заблокована навіть
   для власника.
3. Merge → Actions → **Deploy**: `ci` → `migrate` → `deploy` → `smoke`. Пояснити кожен крок:
   - `deploy` викликає deploy hook Render з SHA коміту і чекає, поки `/health` поверне цей коміт;
   - `smoke` ходить на живий API як клієнт: `/health`, 401 без токена, login, задача створити /
     прочитати / видалити.
4. Наприкінці — `/health`: `commit` = SHA мерджу. У Render — новий рядок з тригером Deploy Hook.

Якщо час підтискає, замість живого запуску показати останній зелений запуск «Deploy».

## 3. API вживу (4 хв)

Через Swagger (`/docs`) або `curl`. Пароль вводиться без показу на екрані, токен не друкується.

```bash
API=https://taskflow-api-agdp.onrender.com
EMAIL="demo-$(date +%s)@example.com"
read -s "PASSWORD?Пароль (8+ символів): "
```

```bash
BODY=$(jq -cn --arg e "$EMAIL" --arg p "$PASSWORD" '{email:$e,password:$p}')
curl -sS -X POST "$API/auth/register" -H 'Content-Type: application/json' -d "$BODY"
TOKEN=$(curl -sS -X POST "$API/auth/login" -H 'Content-Type: application/json' -d "$BODY" | jq -r .accessToken)
```

```bash
curl -sS -X POST "$API/tasks" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -H 'X-Request-Id: demo-create-1' -d '{"title":"Demo task"}'
curl -sS "$API/tasks" -H "Authorization: Bearer $TOKEN"
curl -sS -o /dev/null -w '%{http_code}\n' "$API/tasks"
```

Останній запит — без токена, очікувано `401`. Потім Render → **Logs** → пошук `demo-create-1`: один
рядок з `method`, `path`, `statusCode`, `durationMs`. Пароля й токена в лозі немає за побудовою: middleware
пише лише allowlist полів.

## 4. Збій і діагностика (3 хв)

PR #15 (закритий): навмисно зламаний unit-тест.

- `checks` червоний, `docker-build` зелений: образ збирається без тестів, але ruleset вимагає обидві
  перевірки.
- Details → крок `npm test` → `Expected: "broken-on-purpose"`, `Received: "ok"`.
- На прод нічого не пішло: `deploy.yml` реагує лише на push у `main`.

Як читати збій деплою за кроком — таблиця «Збій за симптомом» у runbook.

## 5. Rollback і відновлення бази (3 хв)

- Render → таблиця деплоїв: рядок із тригером **Rollback** (23.12, `38f791e` → `e52a050`, ~30 с без
  збірки) і повернення на `main` через **Run workflow**.
- Neon → Branches: гілки `production_old_…` — стан бази перед restore. Розповісти вправу: видалення
  задачі, restore на хвилину раніше, перша спроба на неправильний час і чому тепер спершу Preview data.
- Головна думка: rollback повертає код, restore — дані. Це дві незалежні дії для двох різних аварій.

## Можливі запитання

- Чому міграції в Actions, а не в Render? Pre-deploy у Render лише на платних тарифах.
- Що буде, якщо впаде міграція? Деплой не стартує, прод на старій версії.
- Що буде, якщо нова версія не стартує? Render не перемикає трафік, `deploy` у Actions падає за таймаутом.
- Як знайти запит користувача? За `X-Request-Id` з відповіді — Render → Logs.
- Чому перший запит повільний? Free-інстанс спить після 15 хв.
