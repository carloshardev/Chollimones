# ChollosBot (Telegram + Amazon Afiliados)

Bot de Telegram gratuito para recibir alertas de chollos de Amazon filtrados por categorías (**Tecnología** y **Ropa**, fácilmente ampliable), con enlaces de afiliado y deduplicación en **Firebase Firestore**.

## Arquitectura (0 €/mes)
- **Webhook del bot** (`/start`, `/categorias`, botones): Vercel Serverless Function (`api/webhook.ts`).
- **Buscador de chollos**: Cloudflare Worker cada minuto (`workers/deals-cron`), con GitHub Actions de respaldo (`scripts/fetch-deals.ts`).
- **Base de datos**: Firebase Firestore (plan gratuito Spark).

## Puesta en marcha rápida

### 1. Crear bot y canal en Telegram
1. Habla con `@BotFather` → `/newbot` → guarda el `TELEGRAM_BOT_TOKEN`.
2. *(Recomendado para Amazon Afiliados)* Crea un **canal público** (ej. `@TuCanalDeChollos`), añade tu bot como administrador con permiso para publicar mensajes y pon en la bio del canal el aviso legal de Afiliados de Amazon.

### 2. Crear proyecto en Firebase (plan Spark gratis)
1. Crea un proyecto nuevo en [Firebase Console](https://console.firebase.google.com).
2. Activa **Cloud Firestore** (modo producción).
3. Ve a **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada** y descarga el JSON.
4. Minifica ese JSON en una sola línea para usarlo en `FIREBASE_SERVICE_ACCOUNT_JSON`.

### 3. Variables de entorno
Copia `.env.example` a `.env` y rellena tus valores:
```bash
cp .env.example .env
```

### 4. Desplegar webhook en Vercel
1. Sube este repo a GitHub e impórtalo en Vercel.
2. Añade las mismas variables de `.env` en **Vercel → Settings → Environment Variables**.
3. Registra el webhook con Telegram:
```bash
npm run set-webhook -- https://tu-proyecto.vercel.app/api/webhook
```

### 5. Activar el cron en GitHub Actions
En tu repositorio de GitHub → **Settings → Secrets and variables → Actions**, añade:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_PUBLIC_CHANNEL_ID` *(opcional)*
- `AMAZON_AFFILIATE_TAG`
- `FIREBASE_SERVICE_ACCOUNT_JSON`

El workflow `.github/workflows/fetch-deals.yml` está programado cada 5 minutos, pero GitHub puede retrasarlo varias horas (y puedes lanzarlo manualmente desde la pestaña **Actions**).

### 6. *(Opcional, 0 €)* Alertas cada 1 minuto con Cloudflare Workers (sin gastar Vercel)
Para recibir chollos de fuentes rápidas (**Blogdechollos, Ofertitas, Compradicción, CheapShark y GamerPower**) cada **1 minuto** (salvo uno de cada 5, en el que revisa un feed de Amazon por turno) sin consumir cuota de Vercel ni saturar Firestore (usa 1 sola lectura de `bot_state/deals_cache` por pasada):

1. Inicia sesión en Cloudflare y despliega el worker:
```bash
npx wrangler login
npm run cf:deploy
```
2. Sube los mismos secretos que ya usas en GitHub/Vercel:
```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN --config workers/deals-cron/wrangler.toml
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON --config workers/deals-cron/wrangler.toml
npx wrangler secret put AMAZON_AFFILIATE_TAG --config workers/deals-cron/wrangler.toml
# Opcionales:
npx wrangler secret put TELEGRAM_PUBLIC_CHANNEL_ID --config workers/deals-cron/wrangler.toml
npx wrangler secret put CRON_SECRET --config workers/deals-cron/wrangler.toml
```
3. *(Opcional)* En GitHub → **Settings → Secrets and variables → Actions → Variables**, puedes crear `SOURCE_GROUP` = `amazon` para que GitHub Actions solo revise CamelCamelCamel mientras Cloudflare revisa las fuentes rápidas cada minuto (aunque si no lo haces, ambos comparten `bot_state/deals_cache` y no habrá duplicados).

## Comandos locales
```bash
npm install
npm test
npm run build
npm run fetch-deals
```
