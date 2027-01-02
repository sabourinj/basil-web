<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/header-dark.svg">
    <img src="docs/header.svg" alt="Basil Web" height="64">
  </picture>
</h1>

### *Basil in the browser: scan, check stock, plan meals and shop.*

Part of [Basil](https://github.com/sabourinj/Basil): [Android](https://github.com/sabourinj/basil-android) · **Web** · [Server](https://github.com/sabourinj/basil-server) · [Capture](https://github.com/sabourinj/basil-capture) · [Bulk](https://github.com/sabourinj/basil-bulk)

Basil Web is the browser sibling of [Basil for Android](https://github.com/sabourinj/basil-android). It runs on
[Basil Server](https://github.com/sabourinj/basil-server) or an unmodified [Grocy](https://grocy.info/) server, and
gives the everyday screens Basil's card-first, touch-friendly design. On Grocy, anything it doesn't cover yet links
straight into Grocy.

It is plain HTML, CSS and JavaScript with no build step. It talks Grocy's REST API, plus Basil Server's own API for
the features only Basil Server has (such as its shared Gemini key), and installs as a Home Assistant add-on.

> **Status:** prototype.

## What's in it

* **Scan:** purchase or consume by barcode or Grocycode. Read codes with the camera (in any current
  browser, over https), or with a USB or Bluetooth scanner in keyboard mode, with no setup.
  * Unknown barcodes are looked up by the server: Basil Server asks Open Food Facts, Open Products Facts and
    UPCitemdb (an admin can turn that off), and Grocy uses its own lookup. The product is created with its
    picture.
  * Purchases honour multipack barcodes, a product group's due-date rule (ask, estimate or none), this
    device's location, Do Not Buy, and auto-printed labels.
  * The result card counts down and offers **Undo**, **×N** quantity, **Print**, **Open** and **Link** (a
    multipack to its single item); consumes offer **Shop** and **Block** (Do Not Buy).
  * **Move** moves everything scanned to one location. **Leftovers** makes a short-lived product
    with a label, and deletes it once it's eaten. **Produce** picks fruit and vegetables by name or PLU code.
  * Sounds, vibration, and a **Scan only** mode for a dedicated scanning device.
* **Stock:** search with suggestions (locations, groups, products), product group cards, filters (in stock / all,
  due soon, low stock, location), four sorts, and cards with tags and a lifespan bar. Tap a product for
  its sheet: **Print**, **Open** (choosing which), **Shop**, **Code**, **Spoiled**, batches you can redate or
  move, − / + per location, and **Edit product** (name, location, group, low-stock alert, due dates, freezing,
  notes, photo, delete).
* **Stock audit:** swipe through what Grocy thinks is on the shelves, *still here* or *gone*, then remove what's
  gone in one go.
* **Plan:** a few days at a time (3 by default; 1, 5 or 7 in Settings) of Grocy's meal plan with sections and times, **Done** marks, instructions,
  pictures, drag and drop to another day or meal, and a menu to move or delete a meal. Leftovers to eat and yesterday's unfinished meals show up
  on top. **What can I make?** lists Grocy recipes you can cook from stock; with Gemini it suggests meals from
  what's expiring, with pictures, and plans them.
* **Recipes:** Grocy's recipes with what's in stock for each, servings, **Cook step by step** (cooking mode,
  whose last step can take the ingredients out of stock), **Missing to list**, **Plan it**, adding or
  editing recipes, their ingredients and their steps, and, with Gemini and Basil Server, importing a recipe from
  a photo of the page or a file.
* **Chores:** what's overdue, due today and due soon, ticked off with undo, skipped or done another day, and
  added or edited with their schedule, whose turn it is, and a product each one uses up.
* **Custom entities:** a page for each of Grocy's custom entities (your own lists), with their items and fields. On
  Basil Server, a field can take a scanned barcode and look it up (books, music, vehicles, products, papers) to fill
  the other fields.
* **Shop:** the shopping list grouped by product group: tick off, remove (with undo), **Add item** (a product,
  produce or a note), **Notes**, **Add low stock**, **Clear done**, plus **Low stock** and **Expiring soon**.
* **Gemini (optional):** fills in new products (location, group, shelf life, price, a parent product), estimates
  due dates, and suggests meals. Use your own key in the browser, or set it in the add-on.
* **Settings:** scanning, stock, meal sections, locations and product groups, Gemini, and Grocy.
* Dark plum and light themes. A bottom tab bar on phones (Recipes, Chores and custom entities open from More), a
  sidebar on wider screens.

## Offline

* Every page opens showing what the server said last (Stock, Shop, Plan, Chores, Recipes, your lists, Activity,
  Dashboards and the menu), then updates from it. What's kept belongs to the server and user it came from, stays in
  this browser (IndexedDB), and is forgotten when you sign out, disconnect or act as someone else.
* Over https (Home Assistant's own address, a tunnel or `localhost`) the app itself is kept too, so Basil opens with
  no connection at all. On plain http the browser won't allow that, but an open Basil still keeps working offline.
* With no connection, Basil keeps working: **Scan** buys and uses up products it has seen before (Open and Discard
  too, with Undo), **Stock** changes amounts with − and +, **Shop** adds products and notes, ticks, removes and
  clears done items, **Plan** marks meals done, edits notes, moves and deletes them, and **Chores** marks chores done
  or skipped. Each change shows at once and waits in this browser, even if the tab is closed.
* The header shows **Offline · 3 waiting** (tap it for the list and **Try now**). Once the server answers again,
  the changes are sent in the order they were made, then **Sending 3** until they're in.
* **Another device changed it meanwhile:** stock changes are sent as amounts added or used, so they add up with
  other devices' instead of overwriting them. A shopping list or meal change is only sent if the server still has
  what it had when you made it offline; otherwise the other device's change stays, and Basil says so. A chore done
  offline isn't counted twice if someone else did it meanwhile. If the server won't take a change (not enough left
  in stock, or the item was deleted elsewhere), Basil says which one, once. A server that's down or busy (408, 429,
  502–504, 520–530) keeps the changes waiting.
* Things that need the server say **Offline · … needs a connection**: new products and barcodes Basil hasn't seen,
  editing products, recipes and list items, photos, labels and Gemini.

## Installing

### Home Assistant add-on (recommended)

Basil gets its own entry in Home Assistant's sidebar and uses Home Assistant's login. It talks to the Grocy
community add-on over Home Assistant's internal network, so you keep the unmodified Grocy add-on and its updates.

1. Open **Settings › Add-ons › Add-on store**, then **⋮ › Repositories**, and add
   `https://github.com/sabourinj/basil-web`.
2. Install **Basil**. Home Assistant builds it on your device (a minute or two on a Raspberry Pi).
3. Follow the add-on's **Documentation** tab ([basil/DOCS.md](basil/DOCS.md)): give Grocy a port, create a Grocy
   user and API key for Basil, and paste the key into Basil's configuration.

Newer Home Assistant versions call add-ons *Apps*; the steps are the same.

To open Basil outside Home Assistant too, set a port under the add-on's **Network** settings. People sign in there
with their Grocy username and password.

### Docker container

The same image runs anywhere Docker does:

```sh
docker build -t basil-web basil/
docker run -d --name basil -p 8080:80 -e GROCY_URL=http://grocy-host:9192 basil-web
```

Open `http://<docker-host>:8080` and enter a Grocy API key. With `GROCY_URL` set, the container passes `/api`
through to Grocy, so the browser only talks to one address. Each browser still uses its own API key: a plain
container has no login in front of it, so it never holds a key itself.

| Variable | Default | |
|---|---|---|
| `GROCY_URL` | *(none)* | Grocy's address as the container sees it. Without it, browsers ask for a Grocy URL and call Grocy directly. |
| `GROCY_PUBLIC_URL` | `GROCY_URL` | Where "Open Grocy" links go, as browsers see it |
| `PORT` | `80` | Port inside the container |

### Plain files

`basil/www/` is a static site. Host it anywhere and open `index.html`: it asks for a Grocy URL and API key and
calls Grocy directly. Grocy sends `Access-Control-Allow-Origin: *` on its API, so this works across hosts. Serve
both over http or both over https: a page on https can't call a Grocy on plain http.

### Demo (no server)

```sh
cd basil/www
python -m http.server 8766
```

Then open <http://localhost:8766/demo.html>. `mock.js` stands in for Grocy with in-memory sample data.

### Inside a Grocy fork

`extras/grocy-fork/` has what it takes to serve Basil Web from Grocy itself at `/basil`, using Grocy's login
session instead of an API key. See its README.

## A Grocy user and API key for Basil

However you install it, Basil needs a Grocy API key:

1. In Grocy, open the wrench menu › **Manage users** › **Add**, and create a *Basil* user with permissions for
   stock, the shopping list and the meal plan (and recipes and chores, to use those). Grocy's journals then show "Basil" for what's done here, and
   Basil uses this user's Grocy settings, such as *due soon days*.
2. API keys belong to whoever creates them, so log out and log back in as *Basil*. Then open the wrench
   menu › **Manage API keys** › **Add**.

On the connect screen you can paste the text behind the key's QR code (`http://…/api|key`), the same code Basil
for Android scans, instead of typing the URL and key.

## Files

| Path | What it is |
|---|---|
| `repository.yaml` | Makes this repository a Home Assistant add-on repository |
| `basil/` | The add-on and Docker image: `config.yaml`, `Dockerfile`, `DOCS.md`, `rootfs/` |
| `basil/rootfs/usr/local/bin/basil-start` | Start script: picks add-on or container mode, writes nginx's site and `config.js` |
| `basil/www/` | The web app: `index.html`, `basil.css`, `config.js`, `assets/`, `manifest.webmanifest`, and one script per part: `app.js` (core), `camera.js`, `lookup.js`, `stock.js`, `audit.js`, `shop.js`, `scan.js`, `produce.js`, `plan.js`, `ai.js`, `ideas.js`, `recipes.js`, `chores.js`, `entities.js`, `dashboard.js`, `activity.js`, `settings.js`; `gs1.js` (reads GS1 QR and Data Matrix codes), `offline-rules.js` and `offline.js` (offline copy and waiting changes) and `sw.js` (service worker that keeps the app itself) |
| `basil/www/demo.html`, `mock.js` | Demo with fake data |
| `extras/grocy-fork/` | Optional: serve it from a Grocy fork |

## Compared with Basil for Android

Basil Web does what Basil for Android does, with these differences:

| Basil for Android | Basil Web |
|---|---|
| PDA scanners (OS broadcast) and the volume-key trigger | Not possible in a browser. USB and Bluetooth scanners in keyboard mode work. |
| Low-stock and expiry notifications | Not possible without a server pushing them. Low stock shows on Shop and Stock. |
| Kiosk features (keep the screen on, lock to the app) | Left to the browser or device. **Scan only** gives the single-screen layout. |
| Drag a meal to another day | The meal's menu has **Change day or meal**. |
| The Gemini key in the app | Kept in the browser, or in the add-on's configuration so no browser holds it. |
| | Extras: **Undo** on bookings, **Spoiled**, a **Due soon** filter, more than one shopping list, a light theme and a desktop layout. |

## Tests

The offline rules (how waiting changes merge, what they show, and what's done with the server's answer) have tests
that run with macOS's built-in JavaScriptCore, no Node needed:

```bash
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
$JSC basil/www/offline-rules.js tests/offline-rules-test.js
```

Everything else has no automated tests. Try changes in the demo (see *Demo (no server)* above):

```bash
cd basil/www && uv run --no-project python -m http.server 8766
```

Then open `http://localhost:8766/demo.html`. Open `demo.html?offline` to start with the fake server unreachable, and set
`BasilMockApi.offline = false` in the console (then fire `window.dispatchEvent(new Event('online'))`) to bring it back;
`BasilMockApi.failWith = (method, url) => 503` makes it answer with an error instead.

## License

MIT. Interface icons are Google's [Material Icons](https://github.com/google/material-design-icons) (Apache 2.0).
Plus Jakarta Sans and JetBrains Mono are under the SIL Open Font License 1.1
(`basil/www/assets/fonts/PlusJakartaSans-OFL.txt`). The Basil logo and the Stock icon are from Basil for Android.
The camera's barcode reader and the QR code writer are [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.9 (MIT,
`basil/www/assets/zxing-3.1.9/LICENSE.txt`), built on [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) (Apache 2.0).
The scan sounds are from Kenney's *Interface Sounds* (CC0). PLU codes are from the IFPS list, as in Basil for Android.
