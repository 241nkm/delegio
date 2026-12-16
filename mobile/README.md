# Delegio для iPhone и Android

Нативное приложение на Expo (React Native). Логика общая с веб-версией: хранилище, разбор фраз, кольца,
планы и ассистент берутся из `../src` (store, core, ai, lib). Здесь только экраны и мост к телефону.

- `src/polyfills.ts` — localStorage на SQLite, ссылки в WhatsApp/Telegram, «Скопировать» и «Поделиться».
- `src/ui/*` — экраны в дизайне «монохром с лаймом»: «Сегодня» с кольцами, новое дело (голос/текст),
  лист дела, дорожная карта, люди, «К отправке», «Я» (ключ ИИ, напоминания).
- `src/reminders.ts` — локальные уведомления по срокам (работают при закрытом приложении).
- `src/voice.ts` — системное распознавание речи (ru-RU).
- `metro.config.js` — подключает `../src`, библиотеки берёт только из `mobile/node_modules`.
  WebLLM заменён заглушкой (`src/shims/web-llm.ts`): на телефоне ассистент работает через облачный ключ.

## Проверка

```bash
npm ci
npm run typecheck
npx expo export --platform ios --output-dir /tmp/exp   # сборка JS для iPhone
npx expo export --platform web --output-dir /tmp/web   # тот же интерфейс в браузере для скриншотов
```

## TestFlight: ссылка, по которой приложение ставится на iPhone

1. Аккаунт Apple Developer (99 $/год) на Apple ID владельца.
2. В App Store Connect → Приложения → «+» → новое приложение: iOS, имя, язык, Bundle ID `com.delegio.app`, SKU любой.
   Его номер (Apple ID приложения) вписать в `eas.json` → `submit.production.ios.ascAppId`.
3. App Store Connect → Пользователи и доступ → Интеграции → ключ API App Store Connect с ролью Admin.
   Скачать `.p8` (даётся один раз), записать Key ID и Issuer ID.
4. Аккаунт на expo.dev (бесплатный) → Access tokens → создать токен.
5. Секреты репозитория GitHub (Settings → Secrets and variables → Actions):
   `EXPO_TOKEN`, `ASC_API_KEY_P8` (содержимое файла .p8), `ASC_KEY_ID`, `ASC_ISSUER_ID`, `APPLE_TEAM_ID`.
6. Actions → «iPhone: сборка в TestFlight» → Run workflow. Сборка идёт в облаке Expo ~20 минут и сама уходит в TestFlight.
7. App Store Connect → TestFlight → внешняя группа → добавить сборку → публичная ссылка.
   Первую сборку для внешних тестеров Apple проверяет (обычно до суток), следующие — быстрее.
   Ссылку `https://testflight.apple.com/join/…` можно отправить в Telegram: человек ставит TestFlight
   и по ссылке устанавливает приложение. Сборка живёт 90 дней, до 10 000 тестеров.
