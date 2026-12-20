# Basil

Basil adds a **Basil** entry to Home Assistant's sidebar for your pantry, uses Home Assistant's login,
and talks to your **Basil Server** add-on, or to an existing **Grocy** add-on (nothing in Grocy changes).
The add-on calls whichever it uses *the server*.

## How it works

Basil runs a small web server. Home Assistant shows it in the sidebar (ingress), so only people
signed in to Home Assistant can open it. That's every Home Assistant user, not only admins, so a
kiosk signed in as a non-admin user (Kiosk Satellite, for one) finds it too. When Basil needs
data, the add-on asks the server over Home Assistant's internal network and adds the server's API key on
the way. The key stays in the add-on's configuration and never reaches the browser.

Everyone using Basil from the sidebar acts as the user who owns that API key (with Grocy, that's the same
as the Grocy add-on's `grocy_ingress_user` option).

## Setup with Basil Server

Home Assistant calls add-ons *Apps* in newer versions; the steps are the same.

1. On Basil Server's admin page, under **Users**, pick the user Basil acts as (or add one, such as *Basil*),
   open its **API keys** and create a key.
2. In **Settings › Add-ons › Basil › Configuration**, set **Server URL** to the address under *From another
   app* on Basil Server's **Status** card (`http://<hostname>:9283`), and **Server API key** to that key.
3. Save, start the add-on, and turn on **Show in sidebar**. Open **Basil** from the sidebar.

## Setup with Grocy

### 1. Give the Grocy add-on a port

The Grocy add-on only starts the web server Basil talks to when it has a port. Open
**Settings › Add-ons › Grocy › Configuration**, set a port under **Network** (for example
`9192`), save, and restart Grocy.

If Grocy's `ssl` option is on, note that: Basil then needs `https://` in step 4.

### 2. Create a Basil user in Grocy (recommended)

Open Grocy, then the wrench menu › **Manage users** › **Add**. Name it *Basil* and give it
permissions for stock, the shopping list, the meal plan, recipes and chores. Grocy's journals then show "Basil"
for what's done here, and Basil uses this user's Grocy settings (such as *due soon days*).

### 3. Create an API key for that user

API keys belong to whoever creates them. Log out of Grocy, log back in as *Basil*, then open
the wrench menu › **Manage API keys** › **Add**, and copy the key.

### 4. Configure and start Basil

In **Settings › Add-ons › Basil › Configuration**:

| Option | Set it to |
|---|---|
| Server URL | `http://a0d7b954-grocy` (`https://a0d7b954-grocy:80` if Grocy's `ssl` is on) |
| Server API key | The key from step 3 |
| Link to Grocy | Optional, under *Show unused optional configuration options*: see below |
| Gemini API key | Optional, likewise: see [Gemini](#gemini-optional) |

Save, start the add-on, and turn on **Show in sidebar**. Open **Basil** from the sidebar.

`a0d7b954-grocy` is the Grocy community add-on's name on Home Assistant's internal network. If
you installed Grocy from a different repository, its name is shown on the add-on's page as
*Hostname*.

### Links to Grocy (optional)

Home Assistant has no address for a page inside another add-on's panel, so by default Basil
shows no links to Grocy's own pages (tasks, batteries, master data and so on): open those from
Grocy in the sidebar. To have the links anyway, set **Link to Grocy** to Grocy's own address,
for example `http://homeassistant.local:9192` (the port from step 1). They open in a new tab,
where Grocy asks you to sign in, and only work where that address does, usually at home.

## Opening Basil without Home Assistant (optional)

Basil normally opens only from Home Assistant's sidebar. To open it at its own address as well, for
example on a kitchen tablet that isn't signed in to Home Assistant, set a port (such as `8098`) under
**Network** in the add-on's **Configuration** tab, save, and restart Basil. Then open
`http://homeassistant.local:8098`.

Home Assistant's login isn't in front of that address, so it never uses the add-on's keys. Instead, people
sign in with their own username and password on the server Basil's **Server URL** points at, and act there as
themselves:

* With **Basil Server**, that's a user from its admin page. Basil signs in the way that page does.
* With grocy, it's a grocy user (grocy's wrench menu › **Manage users**). grocy's sign-in is per address, not
  per port: a browser signed in to grocy's own page on the same host (such as `http://homeassistant.local:9192`)
  is signed in to Basil's port as the same user, and signing out of one signs out of both.
* **Stay signed in** keeps a device signed in after the browser closes. **Sign out** is in Basil's settings.
* Basil passes the sign-in and its requests on through the add-on's **Server URL**, so the server needs no port
  of its own for this.
* Gemini works only with a key added in that browser's settings, not the add-on's **Gemini API key**.
* It's plain `http`, so the camera can't scan there (see below); a scanner or typing works. Passwords
  cross your network unencrypted too: use it at home, or put it behind your own https proxy.

Sidebar and direct-port browsers keep separate settings. Leave the port empty to turn this off.

## Camera scanning

The Scan tab and the stock search can read barcodes with the camera, in any current browser on a
phone or computer. It needs Home Assistant opened over **https** (for example through Home
Assistant Cloud or your own certificate): browsers only allow the camera on secure pages, so over
plain `http://homeassistant.local:8123` the camera option doesn't appear. A USB or Bluetooth
scanner, or typing the code, works everywhere.

Chrome on Android reads barcodes itself. Other browsers use a reader that comes with Basil
([zxing-wasm](https://github.com/Sec-ant/zxing-wasm)), about 1 MB, downloaded from Basil the first
time the camera opens.

## Settings

The gear in each tab's header opens Basil's settings for that tab, and **Show all settings** shows the rest.
Settings about this device (its location, sounds, the scan result's time, *Scan only*) are kept in the browser.
Locations, product groups and meal sections are Grocy's own and change in Grocy.

Basil adds a few userfields to Grocy the first time it starts, as Basil for Android does: *Do Not Buy*,
*Parent product* and *Leftover* on products, *Expiration strategy* on product groups, *Auto print label* on
barcodes, and *Instructions*, *AI generated* and *Picture* on the meal plan.

## Looking up barcodes

A barcode the server doesn't know is looked up by the server, not the browser:

* **Basil Server** asks Open Food Facts, Open Products Facts and UPCitemdb, and Basil adds the product with
  its picture. An admin turns this on or off on Basil Server's admin page (**Unknown barcodes**); turned
  off, unknown barcodes are added by hand. Only the barcode is sent.
* **Grocy** uses its own barcode lookup plugin, which adds the product itself.

## Gemini (optional)

With a Gemini API key, Basil fills in new products (where they go, their group and shelf life), estimates
due dates and prices after a purchase, and suggests meals from what's expiring, with pictures. Get a free key at
[aistudio.google.com](https://aistudio.google.com), then either:

* set **Gemini API key** in the add-on's configuration and restart it: the key stays in Home Assistant, and
  Basil's requests to Gemini go through the add-on; or
* add it in Basil's settings under **Intelligence**: it's kept in that browser only.

Then turn on **Gemini AI** in Basil's settings. Gemini is sent product names and what the barcode lookup found and, for meal
ideas, what's in stock.

## Troubleshooting

* **"Basil can't reach its server"**: check the Server URL option, and that the server's add-on is running (for
  Grocy, with a port set: step 1). The add-on's **Log** tab shows the address it's using.
* **"The server refused the API key"**: create a new key (step 3) and paste it again.
* **Signing in on the direct port fails**: Basil says whether the server refused the username and password or
  something after it. The users are the server's own (Basil Server's admin page, or grocy's), not Home
  Assistant's; both start with `admin` / `admin`. With grocy, the add-on's **Log** tab shows grocy's answer to
  each sign-in.
* **Pictures or data look out of date**: use the refresh button in Basil's header.
