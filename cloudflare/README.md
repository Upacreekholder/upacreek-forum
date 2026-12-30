# Upacreek Cloudflare database

The forum still uses Firebase Authentication for email and password accounts. Forum data is served by the `upacreek-db` Worker and stored in the `upacreek-db` D1 database.

## Deploy

From this folder's parent project directory, with Wrangler authenticated to the Cloudflare account that owns the D1 database:

```powershell
npx wrangler d1 execute upacreek-db --remote --file cloudflare/schema.sql --config cloudflare/wrangler.toml
npx wrangler deploy --config cloudflare/wrangler.toml
```

The frontend points to `https://upacreek-db.eclipserprbx.workers.dev/db`. Keep `ALLOWED_ORIGIN` set to `https://forum.upacreek.space`. Firebase email/password authentication must be restored by Google before registration and authenticated database writes can work.

