# Recipe import helper

Importing a recipe **from a website** needs a tiny helper, because a web app can't read other websites itself
(browsers block it). The helper is one small file you run in **your own free Cloudflare account**. Pasting a recipe's
text works without it, offline.

What it does: the app sends it a recipe page's address; it fetches that page and sends back **only the page's recipe
data** (the schema.org JSON-LD most recipe sites publish). It only fetches (GET), gives up on pages over 3 MB or slower
than 10 seconds, and keeps nothing. The code is [`helper/recipe-helper.js`](../helper/recipe-helper.js).

## Set it up (about 10 minutes, once)

1. Sign up at <https://dash.cloudflare.com/sign-up> (free plan; no card needed for Workers).
2. Go to **Workers & Pages → Create → Create Worker**. Name it, e.g. `recipe-helper`, and press **Deploy**.
3. Press **Edit code**. Delete everything in the editor.
4. In the app: **Settings → Recipe import → Copy the helper's code**. Paste it into the editor and press **Deploy**.
5. Copy the Worker's address (like `https://recipe-helper.yourname.workers.dev`) into **Settings → Helper address**.
6. Try it: **Recipes → Import → From a website**.

### Optional: only let your app use it

In the Worker's **Settings → Variables and Secrets**, add a variable `ALLOWED_ORIGIN` set to your app's address
(for the demo: `https://kccarrol.github.io`). Requests from other websites are then refused.

## Limits and good manners

- The free plan allows 100,000 requests a day; one import is one request.
- Some sites block automated fetches or don't publish recipe data. The app then says so; paste the text instead.
- Imported recipes are for your own household's use.
- To turn it off, clear the helper address in Settings (and delete the Worker in Cloudflare if you like).
