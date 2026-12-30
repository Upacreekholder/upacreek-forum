# Upacreek forum on Cloudflare

The forum is hosted on GitHub Pages. Email/password accounts, forum records, roles, and admin access are handled by the Cloudflare Worker and D1 database.

## Cloudflare resources

- Worker: `upacreek-db` at `https://upacreek-db.eclipserprbx.workers.dev`
- D1 database: `upacreek-db`
- D1 binding: `DB`
- Allowed browser origin: `https://forum.upacreek.space`

The initial admin address is `gmeilkom2@gmail.com`. Register that address first; then grant admin access to its account from the Cloudflare D1 database after confirming the registration. The Worker does not grant privileges based on an unverified email address. Email verification and password recovery mail are not configured yet, so use a unique password.

## Deploy

From the forum repository root, with Wrangler authenticated to the Cloudflare account:

```powershell
npx wrangler d1 execute upacreek-db --remote --file cloudflare/schema.sql --config cloudflare/wrangler.toml
npx wrangler deploy --config cloudflare/wrangler.toml
```

The frontend uses the Worker API directly. The legacy Firebase configuration and rules have been removed from the forum.

