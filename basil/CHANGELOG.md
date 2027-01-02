# Changelog

## Unreleased

- **Dashboards' heading names the dashboard and switches it** ([#90](https://github.com/sabourinj/Basil/issues/90)), as Shop's does lists. On the left, the heading is the dashboard you're looking at; with more than one it has a small arrow, and tapping it opens your dashboards to switch to. The separate dashboard picker is gone. The period (7 days to Year) moves to the right of the same row, or below it on a phone.

## 0.8.4

- **Shop's heading switches lists** ([#88](https://github.com/sabourinj/Basil/issues/88)). The heading is still the list's own name; with more than one list it now has a small arrow, and tapping it opens your lists to switch to. The separate list picker on the right is gone. With one list, the heading is plain text.
- **Importing a recipe says you can leave while Gemini reads it** ([#84](https://github.com/sabourinj/Basil/issues/84)), as meal ideas do: "This takes a while. You can look around Basil meanwhile; Recipes sparkles when it's ready." If you went elsewhere, Recipes (and More, when Recipes is on it) sparkles, the toast has Open, and the recipe opens when you come to Recipes. When it finishes it no longer closes whatever sheet you had open then (an Edit product in progress lost its changes); it closes only its own.
- **One pantry staples list for the household** ([#85](https://github.com/sabourinj/Basil/issues/85)). With Basil Server, meal ideas and recipe import use the same list, kept on the server for every app, and both show it: "Pantry staples" under Add recipe's import and in the meal ideas sheet, as chips to tick from common pantry items, plus your own. It's what Gemini assumes is at hand, and what an imported recipe leaves out. Changing it needs Edit on Recipes. The list this browser kept for meal ideas is copied to the server once, if nobody has set the household's yet. On grocy nothing changes.

## 0.8.3

- **Share with Open Food Facts starts from the product's picture** ([#86](https://github.com/sabourinj/Basil/issues/86)). When the product already has a picture in Basil, big enough for Open Food Facts (at least 640×160 pixels), it fills the Front photo, with a note to retake it if you didn't take it yourself. Tap it to take a new one.

## 0.8.2

- **Activity's To review leaves out produce, and each row can be deleted** ([#81](https://github.com/sabourinj/Basil/issues/81)). Produce from the produce picker, picked by name or by the PLU code on its sticker, already has a clean name and its PLU as a barcode, so it no longer waits to be looked over (Basil Server leaves it out). A row's new Delete button deletes the product, after Edit product's warning; if some is in stock, the warning starts with it, as in "Milk has 2 gallons in stock."
- **New products go somewhere sensible** ([#80](https://github.com/sabourinj/Basil/issues/80)). A product made with no location chosen (produce, a barcode a catalog knows, Gemini's generic products, the Create product sheet's starting location) went to whichever location sorts first by name. It now goes to your Default location for new products, new in Settings under Locations and kept on the server for every Basil app. Left on Automatic, it's a location named Default, else the first one you added; produce goes to a fridge.
- **"Sub-products count toward the low alert" works** ([#79](https://github.com/sabourinj/Basil/issues/79)). The switch in Edit product › More settings saved a field Basil Server and grocy don't have, so it never showed or changed the real setting. It now does, and a generic product with it on is low when its brands' stock together is below its minimum.

## 0.8.1

- **A recipe imported from a PDF gets the dish's photo too** ([#76](https://github.com/sabourinj/Basil/issues/76)). When Gemini sees a photo of the finished dish in the PDF, Basil Server takes the largest photo embedded in it (a recipe card's dish photo is its biggest) as the recipe's picture. If it has none, the recipe just has no picture.

## 0.8.0

- **Importing a recipe from a photo or file makes no products** ([#76](https://github.com/sabourinj/Basil/issues/76)). With Basil Server, an ingredient none of your products matches is kept as text, and the toast names them ("Not linked to stock: …") instead of listing new products.
- **An imported recipe's ingredients link to generic products.** Gemini sees which products are generic ("Eggs (generic)") and picks one over a brand whenever it fits, so every brand's stock counts. It also sees the produce list's plain names, so "Roma tomatoes" link to your Tomatoes.
- **An imported recipe gets the dish's photo.** When a picture you imported shows the finished dish, that part of your picture becomes the recipe's. Only a photo of the dish counts: never a drawing or a page of text, and nothing from a PDF or text file.
- **Text-only ingredients on the recipe, in cooking mode and in the editor.** They're listed after the others, marked "Not linked to stock", with no stock status. In the editor each can be removed, or linked to a product: it then checks that one of the product's unit is in stock and reads as written ("6 tortillas").
- **A count reads with the word you pick.** An ingredient that only checks some is in stock and reads "6 chicken nuggets" offers chips in its editor: "chicken", "nuggets" and "chicken nuggets". Tapping one makes it read "6 nuggets". The stock check stays the same.

## 0.7.3

- **A recipe's Request it is now just Request**, as on Android and iOS.
- **The recipe share window has no Send… button.** Copy link is there, and the link is copied when the window opens.

## 0.7.2

- **The header's buttons are in Android's order.** The offline pill comes first, right after the title, so the buttons don't shift when it appears. Then each screen's own buttons, with the ones two screens share nearest Refresh and Settings: on Scan, Move, New product, then Add leftovers; on Plan, Recipes, then Save leftovers.
- **Tap to Scan has a solid border**, as on Android, instead of a dashed one.

## 0.7.1

- **Typing in a search box isn't interrupted by a refresh** ([#67](https://github.com/sabourinj/Basil/issues/67)). When the screen redrew in the background (another device changing stock, coming back to the tab), Stock's search box lost focus mid-word and the keys went nowhere. A redraw now keeps the box you're typing in focused, with what you typed and the caret where it was, on Stock, Recipes and every other screen.
- **Search finds a product by its brand** ([#65](https://github.com/sabourinj/Basil/issues/65)). Stock's search, Shop's Add item and the meal plan's Add product match a product's brand (Basil Server's) as well as its name, and ignore apostrophes and accents, so "annie chuns" finds Annie Chun's products. Shop's and the planner's suggestions show the brand. On grocy, which has no brands, nothing changes.

## 0.7.0

- **Edit fields is a pencil by a custom list's name** ([#44](https://github.com/sabourinj/Basil/issues/44)), instead of the Fields chip at the start of the filters. It opens the same editor, and shows for whoever can manage the list, as before.
- **No empty bar on stock cards without a due date** ([#50](https://github.com/sabourinj/Basil/issues/50)). Stock's Grid cards and Tiles draw the time-remaining bar only for a product that has a due date. One that never expires (no date, or grocy's 2999-12-31) leaves the bar and its space out; next to a card with a bar it still matches that card's height.
- **Scans GS1 QR and Data Matrix codes** ([#46](https://github.com/sabourinj/Basil/issues/46)). Packages are gaining GS1 Digital Link QR codes and GS1 Data Matrix codes beside their UPCs. Basil reads the product's GTIN inside one (on the brand's own web address too) and looks it up like the UPC, so it works on grocy and offline as well. When the code carries an expiry, best before or sell by date, the purchase is booked with that date without asking, and the result shows it ("Due Dec 31, 2027"): tap it to change a date read wrong. Set Expiration is asked only when the code has no date and the product's group needs one, as before. A code saved as a product's barcode is saved as its GTIN. Other web addresses, such as a marketing QR code, are still refused, never opened. The reader is `gs1.js`, tested against the hub's shared cases.
- **A recipe's card: Edit is a pencil by its name, and Request it and Share sit side by side.** The pencil right after the recipe's name opens the editor, as a custom list's Edit fields became a pencil by its name; "Add steps" stays where it was for a recipe without steps. Request it and Share now share a row (after Missing to list and Plan it, or ahead of Missing to list where there's no meal plan) ([sabourinj/Basil#36](https://github.com/sabourinj/Basil/issues/36)).

## 0.6.0

- **Movies lookup** ([#38](https://github.com/sabourinj/Basil/issues/38)). A custom field can look a movie up by its disc's barcode or a typed title, through Basil Server. When TMDB filled a field, its logo and notice show under it, as TMDB's terms ask.
- **Parent product is now Generic product** ([#52](https://github.com/sabourinj/Basil/issues/52)), and Edit product shows it right under Product group instead of inside More settings: both say what kind of thing a product is.
- **A change shows at once after opening Basil** ([#47](https://github.com/sabourinj/Basil/issues/47)). For half a minute after Basil opened, reading something again right after changing it could give the answer from before the change (a recipe just planned wasn't on the plan yet). A change now outdates what was read before it.
- **Dashboards shows what was shared with Open Food Facts** ([#54](https://github.com/sabourinj/Basil/issues/54)). Stock's figures gain "Shared with Open Food Facts" when Basil Server has an account; it comes from the server, so this is only the demo's copy.
- **Share with Open Food Facts from To review** ([#31](https://github.com/sabourinj/Basil/issues/31)). When Basil Server has an Open Food Facts account, each product on Activity's To review has a Share button: it shows what Open Food Facts already has for the barcode, asks only for what it lacks (name, brand, quantity, and photos, the front one required), and adds that without changing anything Open Food Facts has. Not this one hides it. Needs a Basil Server with the off_contribute feature.
- **Attributions credit the sources your server uses.** Settings › About › Attributions now lists, after Basil's own credits, the outside sources whose data Basil keeps: Open Food Facts and the other barcode catalogs that are on, the databases your custom lists look codes up in, Gemini, and school menu services. Only the ones in use are listed. Needs Basil Server with the `attributions` feature.

## 0.5.136

- **A purchase ticks its shopping list item** ([#40](https://github.com/sabourinj/Basil/issues/40)). Basil Server 0.8.52 lowers or ticks the list item a purchase covers, and undoing the purchase puts it back; the shopping list is read again after a purchase or an undo. On a grocy server the list stays as it was.
- **Recipes can be shared as a link** ([#36](https://github.com/sabourinj/Basil/issues/36)). Share on a recipe makes a link anyone can open without signing in, showing the recipe card and cooking mode, and copies it; Stop sharing turns the link off. Needs Basil Server 0.8.52.
- **Identify with Gemini** ([#29](https://github.com/sabourinj/Basil/issues/29)). Creating a product for an unknown barcode, or a new product without a name, first asks: Identify with Gemini or Enter manually. Gemini reads a picture, which also becomes the product's photo, and fills in the fields. It replaces Fill in with Gemini.
- **"On plan" on recipes** ([#35](https://github.com/sabourinj/Basil/issues/35)). A recipe planned for today or later shows an On plan chip, and the open recipe says when.
- **One "What to eat" card on the planner** ([#30](https://github.com/sabourinj/Basil/issues/30)). Leftovers to eat, Gemini's suggestions and the recipes stock covers share one row, in that order, instead of two blocks. Leftovers are still saved from the takeout button in the top bar.
- **Chores show By due date, By person or Mine** ([#34](https://github.com/sabourinj/Basil/issues/34)). One toggle replaces the two; Mine is the chores that are your turn. A "My turn" chosen before becomes Mine.
- **On a phone, Stock and custom lists pick their view in Settings** ([#37](https://github.com/sabourinj/Basil/issues/37)), so the filter chips get the whole row. Settings opened from a custom list now has its View too. Wider screens keep the switch.
- **Saving a stock edit keeps your place** ([#41](https://github.com/sabourinj/Basil/issues/41)) instead of jumping back to the top, and brings the product's card into view if the edit moved it.
- **Activity review suggests brands** as you type, as adding a product does ([#32](https://github.com/sabourinj/Basil/issues/32)), and Activity's Who leaves out service accounts such as Capture's and Bulk's ([#33](https://github.com/sabourinj/Basil/issues/33)).

## 0.5.135

- **A server update shows on the first visit after it.** Basil opens with what it saved last time, the server's list of features included, then asks the server again; the new answer now sets what Basil offers too. Before, the first visit after an update (Activity's Who, Device and When, say) looked like the server didn't have them until the page was reloaded.

## 0.5.134

- **Activity's filters work like a custom list's.** A search box finds words in what happened, who and the device. Chips for Module, Who, Device and When each open a dialog to tick any of their choices (Who and Device have None, for entries with no one or no device, like the school menu sync's), and When has Today, Last 7 days, Last 30 days, This year and a span of days. A chip says what it's set to, and Clear turns them all off. Needs Basil Server 0.8.51.

## 0.5.133

- **Activity can be filtered by who did something and by the device it came from.** Two pickers under the source chips, Anyone and Any device, list the household's people and every device entries came from; both are kept in this browser, and work with the sources and Show older. A filtered page can stop short with older entries still to look through: Show older carries on. Meals the school menu sync added come from "School menus", so they can be picked out. Needs Basil Server 0.8.49. Same in the Android and iOS apps.

## 0.5.132

- **Dashboards show Gemini's insights.** With Gemini turned on in Settings, and on a Basil Server that holds a Gemini key you're allowed to use, the dashboard shown starts with a few short sentences on its figures for the period: what got better, what got worse, where the money went. Each has a green, red or grey dot, as the KPI arrows do; the refresh button asks Gemini again. Only that section's figures are sent to Google. Needs Basil Server 0.8.48. Same in the Android app.
- **A Basil Server error behind a 502 or 504 is shown as itself.** When something behind the server fails (Gemini, a barcode catalog), Basil says what went wrong instead of “Can’t reach the server”, and doesn't go offline.

## 0.5.131

- **A filtered list no longer shows a stray line above its first row.** In a custom list's List view, a search or filter that hid the items before the first one shown left that item's divider on top of it.

## 0.5.130

- **Adding stock of a new product no longer makes it due today.** The Stock tab's **+** booked a product with no default due days (a new product) as due today; it's now never due, as with Basil Server 0.8.47 everywhere else.

## 0.5.129

- **New product has a Print label switch.** Where label printing is set up, it's on to start and the button says **Add & print label** (or **Create & print label** without Add to stock); turn it off to make the product, and its stock, with no label. Same in the Android app.

## 0.5.128

- **Basil works offline.** Every page opens with what the server said last (Stock, Shop, Plan, Chores, Recipes, your lists, Activity, Dashboards), then updates. Over https the app itself is kept too, so it opens with no connection. Offline, **Scan** buys, uses, opens and discards products it has seen, **Stock** − and + change amounts, **Shop** adds, ticks, removes and clears items, **Plan** marks meals done, edits notes, moves and deletes them, and **Chores** are done or skipped. Each change shows at once and waits in the browser; the header says **Offline · 3 waiting**, and they're sent in order once the server answers. Same in the Android and iOS apps.
- **Changes from another device meanwhile are kept.** Stock goes as amounts added or used, so it adds up with other devices'. A shopping or meal change made offline is skipped if that field changed elsewhere since, a chore done elsewhere meanwhile isn't done twice, and Basil says which changes weren't sent and why.
- What's kept offline belongs to the server and user it came from, and is forgotten on sign-out, disconnect or acting as someone else (with a warning if changes are still waiting).

## 0.5.127

- **The dashboard picker is readable on dark theme.** Its open list took a fixed dark ink, nearly invisible on dark theme's dark list; it now takes the theme's colours, as do the other chip pickers.
- **A product typed into New product doesn't wait in To review.** A person wrote it, so there's nothing to catch: it starts looked over (Basil Server).

## 0.5.126

- **A product's History, with Undo.** The product sheet has **History** beside Edit product: what was added, used, thrown out, opened, moved or corrected, newest first, each with how much, where, who and when, and an Undo while it stands. A use taken from two entries is one line and comes back whole. **Activity** has the same Undo on its stock entries; on Basil Server 0.8.45 that includes a leftover eaten and deleted since, which comes back, and a leftover's use undone un-marks the meal it marked eaten. Works on grocy too, from its stock journal. ([sabourinj/Basil#20](https://github.com/sabourinj/Basil/issues/20))

## 0.5.125

- **Stock cards say what's on the list.** A product with an item still to buy on any shopping list shows a green **On list** chip with the cart: right after the name in Grid and List, and on the picture's corner, across from the amount, in Tiles. It goes when the item is ticked off and comes when one is added. Same in the Android app.

## 0.5.124

- **− and + show what's on its way.** A product's − and + now put a small **+2 pending** (or **−1 pending**) chip under the place's name the moment you tap, counting each further tap, until the server has booked them and the new amount shows. A booking that fails takes its tap off the chip and says why, as before; each one still has its Undo. − stops at what's there, counting the taps still pending. ([sabourinj/Basil#22](https://github.com/sabourinj/Basil/issues/22))

## 0.5.123

- **Stock has List, Grid and Tiles**, as each custom list does, switched beside the filter chips or under Settings › Stock › View. Every card in a view is the same size whatever the product has:
  - **Grid** (the default): one line each for the name, the brand and place, and the amount with one status, then the lifespan track, drawn empty when there are no dates.
  - **Tiles:** the picture first, with the amount and the most urgent status on it; the brand above a two-line name.
  - **List:** compact rows, with the amount and what to know ("6 days overdue · opened") in a column on the right.
- **One status per card, most urgent first:** Do not buy, Out of stock, expired or due, due soon, Low stock, Opened, Leftover. The rest show as +1 (or in words on Tiles and List). The product group is no longer on the card, since the group tiles above the list show it.
- On Basil Server 0.8.43 the view follows you to every device, like Stock's sort; elsewhere this browser keeps it.

## 0.5.122

- **Stock cards show the brand**, in small grey text under the product name, for products that have one (Basil Server; grocy has no brands).

## 0.5.121

- **A leftover keeps the meal's name on Basil Server.** Where products may share a name (`duplicate_names`, Basil Server 0.8.38), a leftover called *Pizza* stays *Pizza* even when another product has that name, rather than becoming *Pizza (Dec 27)*. On grocy, whose names are unique, a taken name still gets the date.

## 0.5.120

- **Meal plan fields as columns on Basil Server.** With Basil Server 0.8.42 (`meal_fields`), a meal idea's instructions, AI mark and picture go in the meal plan entry's own `instructions`, `ai_generated` and `picture_file_name`, in one request, and Plan reads them from there; Basil no longer makes the Instructions, AI Generated and Picture custom fields on such a server. On grocy, and older Basil Servers, it keeps using those custom fields as before.

## 0.5.119

- **New product's name sits beside its picture**, where the *New product* (or *Create product*) title was, so it's the first thing to fill in.
- **Brand suggests the brands your products already have** as you type, the most used first, in New product and Edit product.
- **A leftover on Plan says so**, with a *Leftover* chip beside its other one, as *Done* has.
- **A custom list's choice filters have None**, for items with nothing picked, set apart from the choices (or people) by a line. It works with them too: *None* and *Sam* shows items for Sam and items for no one.

## 0.5.118

- **A picked product group on Stock is success green**, like a picked location, as on Android. It used to get only a white outline.

## 0.5.117

- **Stock's + makes a new product**, opening the same *New product* sheet as Scan, instead of going to Scan. The + at the top of Stock is gone.
- **The + sits in the same place on every page**, on a touch-screen laptop too. The page kept room for its scroll bar only with a mouse or trackpad, so on a touch screen the + moved right on pages too short to scroll, like Shop and Chores.

## 0.5.116

- **New product no longer books its stock due today when *Due after* is left blank.** It follows the product group's due-date strategy, as a purchase scan does: *User entry* asks for the date before anything is made (Cancel makes nothing); *AI estimate* has Gemini estimate the shelf life and saves it on the product (a freezer's frozen shelf life, in a freezer), and asks when Gemini isn't set up or can't tell; *Not required* books it with no due date. The field says which it will be: *Ask when saving*, *Gemini estimates* or *No due date*. Days you type still win, and in a freezer they're saved as its frozen shelf life too.

## 0.5.115

- **Say how much of a weighed item you used.** When a weighed stock entry's own label uses all of it in Consume (or Discard), the result card has its amount (*19.2 oz*): tap it, type what you really used, and it's booked from that same entry instead, so Undo still takes back all of it. More than the entry had changes nothing, and says so. Products counted in pieces, and the product's own code, keep the card as before.

## 0.5.114

- **Weighed products.** In New product, when the stock unit is a weight (ounce, pound, gram or kilogram), *Amount* reads *Weight (oz)* and takes decimals, and the household's other weight units can be typed beside it: 1.2 lb fills in 19.2 oz. It converts with the server's unit conversions, and with the standard factors only where the server has none.
- **Scanning a weighed item's own label uses all of it.** In Consume (and Discard), the label printed for a stock entry uses up what's left of that entry, not 1 oz of it. Products counted in pieces, and scanning the product's own barcode, count 1 as before.

## 0.5.113

- **New product, without a barcode.** For a roast for the freezer or meat from the butcher: a **+** on Scan's header (beside Leftovers) and on Stock's, and *New product* on Stock's "No matching items", which starts with what you searched for as the name. It's the Create product sheet without a barcode, plus *Add to stock* (on) and an amount: the stock goes to the location chosen, due "due after" days from today. Where labels are set up the button reads *Add & print label*, and the new stock's label prints (its code is what you scan later); with *Add to stock* off, the product's label prints instead. Needs Stock's Edit access.

## 0.5.112

- **Shopping list: Low stock and Expiring soon coloured as on Android.** Low stock's icon and count are green (grey when nothing is low), and Expiring soon's are red, with a red count.
- **Stock: no sort chip in the filter row.** Stock keeps its sort order; change it in Settings, under Sort order.
- **Stock: Due soon and Low stock count what's shown.** Their counts follow the search, the location and the group picked, as the group cards and location chips already did.
- **Plan: no AI sparkle without AI.** When Gemini isn't available, What can I make? shows the recipes you can make without the sparkle.
- **Activity: Needs a look is now To review**, and there's no New products chip: new products are looked at in To review. Their entries still show under All.

## 0.5.111

- **Delete product says what goes with it.** Besides its stock, deleting a product takes it out of the recipes that use it, takes its purchases out of your history, and takes it off the meal plan and the shopping list. The warning now names those, e.g. *It also comes out of 3 recipes (Chicken Florentine, Taco Night and 1 more) and takes its 12 purchases out of your history.*
- **No Active switch in Edit product.** No list shows an inactive product, so once it was off there was no way back to turn it on. To get rid of a product, delete it.

## 0.5.110

- **Mine, a level between View and Edit** (Basil Server 0.8.39). On Chores, someone with Mine sees every chore but only checks off the ones assigned to them, and undoes only their own; Skip and setup stay hidden. On a list, they change only the items a people field names them on, and can't change who those name; Add and Delete stay hidden. Other servers, and grocy, are as before.

## 0.5.109

- **An unknown barcode's alert stays thin.** Create product moved to the right of the alert, beside its close button, instead of on a line of its own; on grocy, *Create it in Grocy* follows the barcode. On a phone the button says only Create.

## 0.5.108

- **Plan: a note can be edited.** Its ⋯ menu has Edit note, to change what it says. A school meal's can't: it comes from the school's menu.

## 0.5.107

- **The Clear and Scan buttons on an empty Stock line their icons up with their words again.** The empty state's big icon rule also reached the buttons' icons and lifted them 8px.

## 0.5.106

- **Create product takes a name another product has, on Basil Server 0.8.38 or later**, where two products may share a name. The sheet says so under the name and suggests a brand to tell them apart. On grocy, whose names must differ, it still refuses the name, and now says so as you type.

## 0.5.105

- **Create product, for a barcode nothing knows.** When a scanned barcode isn't in Basil and the barcode lookup finds nothing, the result card now has **Create product**, on Basil Server and on grocy (where *Create it in Grocy* stays beside it). The sheet takes the barcode as scanned and asks for a name, product group, default location, stock unit, shelf life and, if you like, a picture. The group and unit follow the name until you pick them, and with Gemini set up, *Fill in with Gemini* suggests the group, location and shelf life. Saved, the scan carries on: in Purchase the stock is added, as for a looked-up product.

## 0.5.104

- **Scanning out the last of a leftover deletes it again on Basil Server.** The scanner looked for the Leftover flag where grocy keeps it, not where Basil Server does, so an eaten leftover stayed in Stock as out of stock.
- **An eaten leftover leaves Stock straight away**, instead of showing as out of stock until the next refresh.

## 0.5.103

- **A planned leftover keeps its picture once it's eaten**, on Basil Server 0.8.37 or later, which copies the leftover's picture to the meals it was planned for before the leftover is removed. Without one, the meal shows the takeout box instead of the note icon, as Android and iOS do.

## 0.5.102

- **Plan: a leftover leading today keeps its small picture** beside its name, as on Android, instead of a large one across the top of the card. That picture is most often the takeout box.

## 0.5.101

- **A planned leftover is linked to its leftover**, as on Android and iOS. Planning one from Leftovers to eat, or adding Leftovers to a meal, saves the meal with the leftover's product as well as its name.
  - **It shows the leftover's picture** in place of the note icon: the takeout box, or the meal's picture when the leftover was saved from one. A leftover planned before this, by name only, gets it too.
  - **It's marked done once the leftover is eaten**, on Basil Server 0.8.34 or later: scanning the leftover out marks the first meal it's planned for, today or earlier, as done. Throwing it out doesn't.
  - The meal keeps its name once the leftover is all eaten and removed.

## 0.5.100

- **Plan: no Save leftovers under a meal that's a leftover already**, as on Android and iOS. A leftover planned from Leftovers to eat (or added from the leftovers in stock) is one, and so is a leftover product put on the plan.

## 0.5.99

- **Produce without a barcode: a product already there by that name gets its emoji as a picture only if it has none**, as on Android and iOS. Before, it got no picture at all.

## 0.5.98

- **Activity**, in place of Recently added, on Basil Server 0.8.32 or later: what's happened across the household, newest first, as a timeline by day. Stock added, used, thrown out, opened and moved; new products; what went on the shopping lists; recipes added, cooked and asked for; meals planned; chores done and skipped; your custom lists' items and logs; and for admins, people added, API keys, devices paired and sign-ins. Each says who did it and how they were connected ("Sam · Basil Capture · Kitchen"); an undone change is struck through. Someone sees the modules they manage, and an admin everything. Filters at the top pick the sources, kept in this browser; Show older goes back further.
- **Activity: Needs a look** is the new products no one has looked over, for anyone with Manage on Stock: the table from Recently added, with Dismiss and Save changes as before, and a new product in the timeline that still needs a look says so. The cards view is gone; on a phone, each row's cells stack instead of the table scrolling sideways. The menu's count is still how many need a look.
- Recently added's old address opens Activity.

## 0.5.97

- **Custom entities: History has the history icon**, a clock with an arrow going back, as on Android. It was a calendar.

## 0.5.96

- **Recently added: a table view.** A switch beside New products shows the list as cards, as before, or as a table: a row per product with its name, brand, product group, default location, when it was added, and who added it and how. Name, brand, group and location are edited right in their cells, and the picture by tapping it, to go through many at once. A row with a change gets Save; Enter saves that row and Esc puts it back. Save changes saves every row changed, and Dismiss saves any changes in the rows it takes first. Either way, as with a fix, they come off the list for everyone. On a phone the table scrolls sideways, the name staying in view. The choice is kept in this browser.
- **Recently added: Dismiss.** All look fine is now Dismiss, at the end of its row. With some ticked it dismisses those; with none ticked it dismisses them all, after asking, as before. Each product's own Looks fine button is gone: tick it and Dismiss.
- **Recently added: tap a product to fix it.** The card opens its fix, so the pencil is gone, and the fix is titled with the product's name.
- **Recently added leaves out parent products**, on Basil Server 0.8.31: a parent is a heading over its children, with nothing to look over. The list and the menu's count both leave them out.

## 0.5.95

- **Recently added**, on Basil Server 0.8.30 or later, for admins and anyone with Manage on Stock. A new page in the menu lists the products made since someone last looked them over, newest first, with when each was made, who made it and how ("Today, 9:20 AM · Sam · Basil Capture · Kitchen"), and its brand, group and location, so a wrong group, a brand stuck in a name, or what the rest of the household added gets noticed. Fix opens its name, brand, product group, default location and picture in place; Save keeps the fix and takes it off the list. Tick some and choose Looks fine, or All look fine. Either way they come off the list for everyone, in every app. The menu shows how many are waiting.
- More shows a page's count on its card, as the side menu does: Chores' due count, and Recently added's.

## 0.5.94

- **Edit product: Notes fold away**, like Due dates. Notes is closed for a product without any, and tapping it opens the box; a product that has notes opens with them showing.
- **Edit product: Use first shows a location**, not "Its default location". With none set, it shows the product's own location, selected, and follows Default location if that changes; picking that same location keeps none set. Grocy uses a product with none set from wherever it's opened or due soonest, so picking any location, the product's own once another was set, sets it. Move when opened needs a location set to move to, so saving a product that moves when opened, with none set, sets the product's own.

## 0.5.93

- **Chores: Reschedule**, as Grocy's. A chore's sheet has Reschedule, which moves the next time to another day, makes it someone else's turn, or both. It's for the next time only: once it's done or skipped, the chore is back to its usual schedule and turns. While it lasts, the sheet says so under Schedule ("Moved to Fri, Dec 26 · Sam's turn"), and Reschedule offers Back to usual. It changes the chore, so it needs Manage on Chores, as Pause and Edit do.

## 0.5.92

- **Dashboards: the dashboard picker is on the right**, after the period, as Shop's list picker sits. On a phone it wraps under the period, still on the right.

## 0.5.91

- **Transfer mode is now Move**, as the rest of Scan already says it ("Moving scanned items to", Moved): Move to, Moving to…, Moved!, and Move failed. The server's endpoint is still /transfer.

## 0.5.90

- **Dashboards: the dashboard picker and the period sit level.** The picker sat a few pixels lower than the period selector (7 days to Year) beside it.

## 0.5.89

- **Scan's Consume: Open or Discard, for the next scan only.** The chips above the modes now read "Next scan only:" Open and Discard. Neither is on until tapped, and a second tap turns it off. Open marks one as opened; Discard uses it up as spoiled (Grocy's spoiled flag), and the result says Discarded. After the scan it's plain Consume again.

## 0.5.88

- **Open from Scan.** Choosing Consume shows two chips above the modes, Consume and Open. Open marks one as opened instead of using it up, for that one scan; then it's back to Consume. Undo undoes it.

## 0.5.87

- **A recipe's ingredient search lists parent products first.** As you type, parent products (any of their kinds will do) come first, then a Specific products divider and the individual products.
- **Produce in the ingredient search.** With Produce without barcodes on, fruit and vegetables that aren't products yet are listed under Produce; picking one makes it a product, as the produce picker does.

## 0.5.86

- **Dashboards, one at a time.** With more than one (Stock and each custom entity shown on Dashboards), a dropdown beside the period picks which to show; the choice is kept.
- **A note on the shopping list can have a product group and a store.** Adding a note offers both: it's listed under that group, and the store filter finds it. Needs Basil Server 0.8.28.
- **Shop's header, as in the Android app.** The shopping list always shows (no Collapse), and with more than one list, which one is shown sits on the right of the header. The store filter stays with the other chips.

## 0.5.85

- **Plan puts requested recipes first.** What can I make? starts with the recipes people asked for, most wanted first, even ones missing something, each saying who asked; then what's all in stock. Adding a recipe to the plan lists the requested ones first too. Marking one done on the plan clears its requests, so it drops back.

## 0.5.84

- **Request a recipe.** Anyone who can see the recipes can tap **Request it** on one to ask for it to be made, once each; tap again (**Requested**) to take it back. A card shows how many asked, and the recipe says who. The new **Requested** filter lists the requested recipes, most wanted first. Requests stay until the recipe is marked done on the meal plan. Needs Basil Server 0.8.25.

## 0.5.83

- **Add recipe opens on importing one**, under the AI sparkle: **Take a picture** or **Choose a file**. **Manual entry** switches to naming a new recipe and writing it yourself, which is where it opens when Gemini or Basil Server isn't there to import.
- **A chef juggles a tomato, a cucumber slice and a leaf** while Gemini reads an imported recipe, drawn like the salad toss of meal ideas.
- **Swipe a sheet down to close it** on a phone, as on Android: pull from its top, or from anywhere once it's scrolled to the top. Let go short of the way and it springs back; a quick flick closes it too. With a mouse, drag it by the grab bar.
- **The + sits in the same place on every screen** with a mouse or trackpad. Before, a screen short enough not to scroll (often Plan) had no scroll bar, so its + and page sat a bar's width further right than on Stock. Every page now keeps the bar's room, with nothing drawn where nothing scrolls.

## 0.5.82

- **Import a recipe from a photo or a file.** Recipes' **+** now offers **Take a picture** (of a cookbook page or a handwritten card) and **Choose a file** (a picture, PDF, text, Markdown or a saved web page; several pages at once read as one recipe). Gemini reads the title, servings, ingredients and steps, matching each ingredient to a product you have where it can; Basil Server saves the recipe, makes a product for anything missing, and leaves out water and staples you don't keep as products, like salt. The new recipe opens, and a note says what was made new and what was left out. Needs Basil Server and Gemini AI.
- **Use up from is now Use first** in Edit product, and picks like Default location: one row saying where, which shows the locations as chips when tapped.
- **Due dates fold away** in Edit product, like Barcodes. The folded row says what's set ("Best before, 7 days"); open it for the type, Never due, the days after opening, freezing and thawing, and Don't freeze.
- **Cooking mode's picture is half again as tall on a phone**: the slice behind the header now reaches further down, so the recipe's photo shows.

## 0.5.81

- **A recipe leads with Cook step by step**, where Use ingredients was. Use ingredients took a recipe's whole ingredient list out of stock in one tap, often more than was really used, so the card no longer has it. Cooking mode's last page still offers **Take the ingredients out of stock**, once you've stepped through the recipe. A recipe with no steps yet shows **Add steps** there instead, to someone who can edit it.
- **Edit product folds Location and Product group** to one row each saying what's chosen, like a custom entity's pick fields. Tap a row to show its chips; picking one folds it again.

## 0.5.80

- **The Act as bar fits its Stop button.** The bar is a little taller (52px), so Stop sits inside it instead of hanging over the page. It's the same yellow in light and dark themes, as in the Android app.

## 0.5.79

- **Settings shows only what you can change.** On Basil Server, Locations, Product groups, Quantity units, Unit conversions and Stores show to people with Manage on Stock. Shopping lists show to people with Manage on the shopping list, and the meals of a day to people with Manage on the meal plan. Custom entities lists only the ones you manage, and Add custom entity shows only to admins. A module you can't see has no settings at all. Before, these rows were there for everyone, and adding or changing one was refused by the server.
- **Other setup and day-to-day buttons follow your access too.** A product's unit conversions need Manage on Stock. Do not buy and Add photo on a scan result, a recipe's amount checks, saving a meal idea as a recipe, and cooking mode's Take the ingredients out of stock each need Edit on their module. Each is hidden from someone who can't use it.
- **Refresh reads your access again.** The Refresh button re-reads what you may do in each module, so a change an admin makes on Basil Server shows without signing in again, and reads the household's people again (sabourinj/Basil#12).
- **People fields and chore assignees fill in for everyone** with Basil Server 0.8.24, which lists the household's people to users who aren't admins. A refused list is no longer kept as "nobody" until the page reloads (sabourinj/Basil#13).
- **A list's Report is now History**, with a clock in the top bar, the same name and place as in the Android app.
- **Produce without barcodes works without Manage on Stock.** When there's no Fresh Produce group to put a new produce product in, it goes in no group instead of asking the server to make one.

## 0.5.78

- **Settings' Server admin page row says Accounts**, as the admin page now calls its Users card (Basil Server 0.8.21).

## 0.5.77

- **Check amounts on recipes.** An ingredient whose amount looks like the wrong unit has a note under it with a fix. "2 Packs" of eggs asks **Did you mean 2 Pieces?** and offers **Use Pieces**. "6 Bags" of nuggets asks whether that's right and offers **Just check it's in stock**. **Keep** leaves either as it is and stops asking. Servings multiplied these, so 2 eggs for 1 became 8 packs for 4. A recipe with one shows **Check amounts** on its card. Recipes made from meal ideas get counts in the right unit now, so this is mostly for older ones. Needs Basil Server 0.8.20.

## 0.5.76

- **Use up from, and Move when opened, sit with the product's location.** A product's sheet has **Use up from** (its default location, or another one) right under Default location, with **Move when opened** beside it, when the household has two or more locations (sabourinj/Basil#1).
- **"Can't reach the server right now."** When Basil Server or the proxy in front of it can't be reached (a dropped connection, or a 502–504 or Cloudflare 520–530), sign-in, scanning, AI meal ideas through the server and the rest say that, rather than a raw error page or "Gemini HTTP 530" (sabourinj/Basil#3).
- **A list without fields says who can add them.** Someone without Manage on a custom list sees "Someone who manages it can give it fields" instead of an Add field button that would be refused (sabourinj/Basil#2).
- **Leftovers already planned stop showing as leftovers to eat**, counting only plans from today on, so a leftover eaten last week shows again when there's more (sabourinj/Basil#4).
- **A done school meal's kids can't be changed.** Once it's struck through, the kid chips are locked (sabourinj/Basil#7).
- **Later today stands out a little on Plan**: a light tint and slightly larger pictures and names than the days after it, still well below the meal under way.

## 0.5.75

- **Pause a chore for a stretch of days**, such as packing school snacks over a holiday break. A chore's sheet has **Pause**: pick from and until, and it isn't due while it's paused, then picks up on its usual schedule afterwards. Its card says **Paused until** the last day; **Change pause** moves the days or takes the pause off. Needs Manage on Chores and Basil Server 0.8.18.

## 0.5.74

- **Dashboards follow the person's access.** An admin can set Dashboards to None for someone on the server's admin page, as with any other module, and the page leaves their menu. Needs Basil Server 0.8.17; on an older server it shows as before.

## 0.5.73

- **Cooking mode on a phone shows a slice of the recipe's picture behind its header**, up to the top edge and fading into the page, in place of the small round one by its name. On a wide screen it's still the left third, beside the steps.

## 0.5.72

- **Dashboards.** A Dashboards page in the menu: pick 7 days, 30 days, 90 days or a year, and see what was Spent, Thrown out, Money thrown out, Used in time, Bought and Used, each with an arrow against the period before, green when it's better and red when it's worse, and charts of them over time. Needs Basil Server 0.8.16.
- **A custom list can show on Dashboards**, with **Show on Dashboards** in its settings: how many were added, its Log fields' totals by person and over time, and counts by its pick-from-a-list fields. Handy for a books-read list.

## 0.5.71

- **Plan's Days to show follows you.** On Basil Server 0.8.15 or later it's kept on the server, like Stock's sort and Chores' view, so the same choice shows on every phone and browser you use. The first time, the server takes this browser's choice if it has none of its own.

## 0.5.70

- **People fields.** A custom list's field can be **People**: pick one or more of the household's people, like an Owner. Cards show their names, search finds them, and the list filters by person. Service accounts aren't offered. Changing an existing field, say an Owner typed as text, into People matches the names already there to people by first name or username; the field's dialog says beforehand which names match no one, and those are cleared. Needs Basil Server 0.8.14.
- **Tap a recipe in What can I make?** on Plan to open it, as a meal on the plan does. Hold and drag it onto a meal, or use Plan, as before.
- **Meal periods can stop being suggested.** In Settings, each meal has **Suggest meals**: off, Plan doesn't offer an add chip for it when it's open, and doesn't pick it for Leftovers to eat and What can I make?. For snacks, desserts or the kids' meals, planned now and then; + still adds to them. Needs Basil Server 0.8.14.
- **A custom list can turn label printing off**: its settings' **Print labels** switch. Off, its items don't offer Print label or Add & print label; codes, stickers and scanning still work. Needs Basil Server 0.8.14.

## 0.5.69

- **Tap a meal on Plan to open it**: a recipe opens its card, a product its sheet, and a note with instructions shows them. The ⋯ button still has Mark done, Change day or meal and Delete, and a meal with nothing to open (a plain note, a school meal) opens that menu.
- **Cooking mode shows the recipe's picture**: the left third of the screen, beside the steps, on a wide screen; a small round one by the recipe's name on a phone.
- A recipe's buttons say what they do: **Cook step by step** opens cooking mode, and **Use ingredients** (was Cook it) takes the ingredients out of stock.
- On a **Log field**, the button says what a tap logs, like **Log 20 minutes**, using the field's unit, and changes as you change the amount.

## 0.5.68

- **Pick-from-a-list fields fold up.** On a custom list item, a single or multiple pick field is one row saying what's chosen, like "Fiction" or "Signed, Favorite", or None. Tap it for its options; picking one of a single pick folds it again.
- **Tap a picture to change it.** On a custom list item, Edit product and Edit recipe, tapping the picture at the top offers Take photo, Choose picture and, on a list item that has one, Remove picture. The row of Take photo and Choose picture buttons under it is gone.

## 0.5.67

- A custom list item's **first Picture field is its picture** at the top of its sheet, where Edit product has its photo: tap it, or Take photo or Choose picture under it, to change it. It's no longer shown again among the fields.

## 0.5.66

- On a **Log field**, only someone who **manages** the list picks who an entry is for (Basil Server 0.8.11). Anyone else logs as themselves, shown as "Logging as Sam", and History offers Delete only on their own entries.

## 0.5.65

- **Cooking mode.** A recipe with instructions has a **Cooking mode** button: the recipe fills the screen, one step at a time in large type, with Step 3 of 7 and a green progress bar. Swipe left and right, or use the arrow buttons, the arrow keys or the space bar. **Ingredients** (or the I key) slides up the ingredients with their amounts, to tick off as you go. The screen stays awake while it's open. The last page says enjoy, with a button to take the ingredients out of stock. Close it with ✕ or Esc.
- **Instructions are steps.** A recipe's instructions show as numbered steps, and Edit has a box for each step, to add, move up or down, or remove. Paste a whole method into a step and it's split into steps. With Basil Server 0.8.9 the steps are kept as steps; on Grocy they're kept in the recipe's description as a numbered list, and older recipes are split into steps by paragraph or line.
- **A meal idea becomes a real recipe.** Gemini now gives each idea's ingredients with amounts and units and which stock item each one is. **Add to plan** saves the idea in Recipes, with its picture, steps and each ingredient on your product, so Recipes shows what's in stock and what's missing, and plans that recipe. **Save recipe** saves it without planning. An ingredient to buy that isn't one of your products becomes a new product, so it can go on the shopping list; pantry staples you have no product for are left out. Needs Basil Server 0.8.9; on Grocy an idea is still planned as a note.

## 0.5.64

- **Scroll bars** are bolder: plum on the light theme and Basil's green on the dark, instead of a faint pale bar. With a mouse or trackpad the thumb is wider (10px), to see and grab; on a touch screen it stays slim (6px).

## 0.5.63

- The plum **scroll bars** show in Chrome too, not just Safari: Chrome was drawing its own plain thin bar instead. They're a little wider and a little darker, so they're easier to see and grab.

## 0.5.62

- On Plan, **Leftovers to eat** goes with **What can I make?**, just above it, under whichever column is shorter when today and Coming up sit side by side. On a wide screen such as a wall tablet the page is shorter, with less to scroll.
- On a custom list, a **whole number** field has **− and +** at its end, to count up or down without the keyboard.
- **Log fields** (Basil Server 0.8.9): a field kind for things that add up, like minutes read or a tool used. On an item, pick who it was, change how much if you like, and tap **Log**; the field shows the total. **History** lists every entry with who and when, and one logged by mistake can be deleted. The list's **Report** button adds each log up by person and by item, for this week, month or year, or all time. Who you last picked is remembered on that device, so a shared wall tablet keeps logging for the same kid.
- A search box has **one X** to clear it, Basil's own at the end, instead of the browser's as well. Search on a custom list and in Settings get Basil's X too.

## 0.5.61

- A school meal shows just the school icon, without "School menu" under it, and no Done tag: Basil Server 0.8.8 marks it done once it's eaten, and its name is struck through like any meal that's done.
- A school meal shows a chip for each kid who eats at that school (Basil Server 0.8.8, where the admin ticks who eats where). Tap a kid's chip to untag them for the day, say when they bring lunch; their chip is then outlined and struck through. Tap it again to tag them back.
- **Scroll bars** are thin and rounded, in plum (light on the dark theme), on a clear track, instead of the browser's grey.
- Adding to the meal plan has a **Leftovers** choice beside Recipe, Product and Note: the leftovers in stock that are still good on that day, to plan one straight into a meal, as the leftovers card does.

## 0.5.60

- On Plan, **What can I make?** goes under whichever column is shorter when today and Coming up sit side by side, and under today's meals when they're stacked.
- Its recipe tiles come in a **new order each time you open Plan**, ones using things due soon still first; a refresh keeps the order.
- A recipe with **no ingredients yet** no longer says it's all in stock or ready to cook: it has no stock tag on Plan or Recipes, isn't offered under What can I make?, and isn't counted in Ready to cook.

## 0.5.59

- A school meal's menu is just **Hide** for its day: no Mark done, since it's eaten at school. School meals never wait among yesterday's meals not marked done.
- **Settings in two columns** on a wide screen, each section kept whole; one column on phones and narrower windows. Search still goes through every section.
- An admin on Basil Server has **Server admin page** under Server, which opens the server's admin page in a new tab (at its public address when one is set).
- Settings no longer has **Sync now**: each page's own refresh button reloads it from the server.
- Installed, Basil Web is called **Basil**, with the plain leaf for its icon, without the purple background.

## 0.5.58

- **School meals** from Basil Server's school menu show with a school icon and "School menu" under them. They stay on the school's day: they can't be dragged, and their menu has **Hide for tomorrow** (or that day) in place of Change day or meal and Delete. Hiding has an Undo, and a hidden one leaves a **Show lunch** chip on its day to bring it back.
- A recipe whose missing ingredients are already on the shopping list says so plainly: "Missing 2, on your list" rather than "Missing ones on the list".
- A school meal at the top of Plan has no Save leftovers, and Save leftovers doesn't offer school meals as what the leftovers are from.

## 0.5.57

- What can I make? is quieter: no meal it's for and no count of recipes, just the Suggest tile and the recipes you can cook from stock.
- **Plan** on a recipe asks which day and meal, as Plan on a leftover does.
- Drag a recipe onto a meal still to come, or onto its add chip, to plan it there, as you drag a meal to move it.

## 0.5.56

- Meals at the same time lead Plan together. Before noon, Lunch and Kids' lunch both show large at the top ("Lunch & Kids Lunch · next"), each labeled, rather than one at the top and the other under Later today. The two latest meal times both stay live, so at 12:30 the breakfasts aren't faded yet.
- **Save leftovers** on the meal at the top lines up with the meal's name, not its picture.
- A day with nothing planned keeps its add chips together on a row of their own, rather than one beside "Nothing planned" and the rest below.
- What can I make? is one row: a **Suggest** tile for Gemini's ideas, then the recipes you can cook from stock as picture tiles, those using things due soon first. **Plan** on a recipe puts it straight into the meal the card is for.
- Meal ideas ask **How many servings?** and list every ingredient with its amount for that many (6 eggs, 100 g spinach), marking what's expiring, what to buy and what's from the pantry. The steps carry the amounts too, and so does the note an idea leaves in your plan.
- **Pantry staples** in the ideas sheet: salt, oil, flour and the like, which you can edit. Gemini assumes you have them, doesn't plan meals around them, and doesn't list them as missing.
- Each idea's **Add to plan** asks which day and meal, starting from the last one picked, so four ideas no longer all go to the first one's meal.

## 0.5.55

- Plan leads with tonight. Today's meal under way (or, nearer its time, the next one) is a large card at the top, with its picture, a green dot when it's under way, and **Save leftovers**. With nothing planned, it says so with an **Add** button.
- Below it: **Earlier today**, the meals before it; **Leftovers to eat**, as picture cards you scroll sideways, each with **Plan**; then What can I make?, and **Coming up**, the rest of today and the days ahead as compact cards, each meal a line with its name and time.
- A day with nothing planned is one dashed line with a chip for each meal still to come. While you drag a meal, nothing moves: drop it on a meal or on a chip. Pages before or after today show just the days, side by side on a wide screen.
- Two meals at the same time, like Lunch and Kids' lunch, are no longer split by the meal under way: the later one in your meal plan's order is the one under way, and the meal before both is over.

## 0.5.54

- Plan reads as a timeline. Each day is a line with its meals on it, each meal's name and time to the left ("Dinner · 6:00 PM", in your own time format), and a green line marks now among today's meals.
- A meal still to come with nothing planned shows a quiet **Add dinner** line in its place, and becomes a drop box while you drag a meal. A day with nothing planned folds to one line, with a chip for each meal still to come.
- Meal pictures are larger, and a meal without one shows a small gray icon. Leftovers to eat and What can I make? are quieter, and on a wide screen they sit in a column beside the days, each saying which meal it's for.
- Plan has the **Leftovers** button at the top too, to save the meal you just ate.

## 0.5.53

- Custom lists have icons. A list's settings have an **Icon** choice: pick one of about forty, like a book, a shield for warranties, a paw for pets or a palette for paint, or None for the plain list icon. The icon shows in the side menu, the tab bar, More, Custom entities, and beside the list's name at the top of its page on a wide screen.
- It's saved as a Font Awesome class in grocy's own icon setting, so grocy's sidebar shows it too, on Basil Server and on grocy. An icon a list already has in grocy shows as the nearest Basil icon, and stays as grocy set it unless you choose another.

## 0.5.52

- Shop: a **Store** chip filters the shopping list by each product's default store (Stores in Settings). Pick one store or several; **No store** covers products without one and notes. The count reads "3 of 5" while it hides some, and Clear brings everything back. It works offline, and this browser remembers it for every shopping list. The chip shows once something on the list has a store.

## 0.5.51

- Custom lists: the scan buttons on scan fields and on Use a sticker show the same scan icon as the Scan tab.

## 0.5.50

- Custom lists suggest as you type. A text field whose values repeat, like Author or Series, shows the values the list already uses under it, most used first; tap one to fill it in. Fields whose values are nearly all different, like Title, suggest nothing.
- Leaving such a field, a value that only differs from one the list has by capitals or spaces takes the list's spelling, so "magic tree house " becomes "Magic Tree House". One a letter or two away from an existing value asks "Did you mean…?", with that value to tap.
- A list's fields read "One from a list" for a choice field, without spelling out every choice, so a long list doesn't bury the others.

## 0.5.49

- Custom lists: each field has a **Show on cards** switch. Turned off, its value, picture or tick leaves the list, grid and tile views; the item's own page still shows it and search still finds it. It's grocy's "Show as column in tables", so it works on a grocy server too.
- Custom lists: **filter chips** for every field that's a choice from a list, yes or no, or a date. Pick choices, Yes or No, or a span (Past, Last 30 days, Next 30 days, This year, or between two dates); filters on different fields apply together, with the search. They work offline, and this browser remembers them for each list.
- Custom lists on Basil Server 0.8.2: **Show codes on cards**, next to the code prefix, takes item codes off the cards. The item's page and label still show the code, and scanning or searching it still finds the item.

## 0.5.48

- A user who can only open custom lists (no Scan, Stock, Plan or Shop) now gets a menu with their lists, and Basil opens on the first one. Before, it showed an empty More page, as if the device were in Scan only.

## 0.5.47

- Custom lists: a list's code prefix can't be changed once labels with it are out, since they would stop matching. The field says why.
- Chores show people by first name, adding a last initial when two share a first name.

## 0.5.46

- Custom lists: item labels, on Basil Server 0.7.0 (hidden on grocy). Each item can have a code of its own, so two copies of the same book can be told apart.
  - A list's settings have a code prefix and the next number: with prefix BK, new items are numbered BK-0001, BK-0002… An empty prefix turns numbering off.
  - A field can be ticked "Print on label" (not pictures or files). The first ticked field with a value is the label's name; the rest print under it.
  - An item shows its code in its sheet and in the list, grid and tiles. Its sheet can print its label (when the label printer is on; an item without a code gets the next number first), take a pre-printed sticker's code (scanned or typed; a code already in use says where), give it the next number, or remove its code.
  - Adding an item offers Add & print label when the label printer is on.
  - Scanning an item's code on the Scan screen, or entering it in Stock's or a list's search, opens that item in its list. Products are looked up first, so product scans are no slower.

## 0.5.45

- Stock: leftovers have their own Leftovers group, first among the group cards with the takeout box icon, instead of falling under their product group or Ungrouped. Being a leftover wins over any product group, on Basil Server and on grocy. A leftover's card says Leftovers where it named the group, and the Shop list puts any leftover under a Leftovers heading at the top.

## 0.5.44

- Custom lists: adding or changing an item puts the fields a barcode is scanned into at the top of the form, so you can scan straight away. The rest follow in the list's own order.
- Custom fields: Save with no name, a name another field has, or a refusal from the server keeps the field dialog open with everything typed, and says what's wrong there (on the name box for the name) instead of closing it.

## 0.5.43

- Custom fields: the Look up settings show only while "Scan a barcode into this field" is ticked, and unticking it drops the lookup. A field saved with a lookup but no scan opens with scan ticked. Typing a code still runs the lookup.

## 0.5.42

- No more Batteries link under In Grocy. Basil drops grocy's batteries and equipment: on Basil Server 0.6.8 they become the custom lists Batteries and Equipment, and charge reminders become chores.

## 0.5.41

- Plan: on a wide screen, a meal's ⋯ menu sits in its card's bottom-right corner again, not on a line of its own.
- Leftovers: a leftover picked from a planned meal takes that meal's picture. One without a picture (or typed under Custom) gets the takeout box.

## 0.5.40

- **Your list views follow you.** On Basil Server 0.6.7 or later, Stock's sort order, how Chores shows (By when or By person), Chores' **My turn** filter and each custom list's view (list, grid or tiles) are kept with your user, so every browser and device you sign in on shows them your way. The first time, a browser hands over what it had saved itself, so nothing resets. On Grocy they stay in this browser as before.
- **Chores' two toggles sit side by side:** [By when | By person] and [Everyone's | My turn], on one row even on a phone. My turn now works in By person too, showing just your own card.

## 0.5.39

- **Add a product or a note to the meal plan**, as Grocy could, as well as a recipe. Plan has a round **+** button, and each empty meal still to come has a **+ Breakfast** (or Lunch, Dinner…) chip that adds straight to it. Pick **Recipe**, **Product** or **Note**: recipes and products have a quick search with their pictures, products in stock first, and you set the servings or the amount.
- **A planned product stays linked to it.** It shows the product's picture (tap it to see it bigger) and its amount, and whether it's still in stock: **In stock**, **Only 1 bottle**, or **Out of stock**.

## 0.5.38

- **Add is a floating + button.** Chores, Recipes, Shop, each custom entity (like Paint colors or Warranties) and the Custom entities page add with a round + in the bottom-right corner, like Stock's, instead of an Add chip among the filters. It's hidden when you can't add there.
- The shopping list's header wraps on a narrow phone instead of pushing the page wider than the screen.

## 0.5.37

- **Scan barcodes into custom fields, and fill the rest from them** (Basil Server 0.6.6). A Text or Number field can have **Scan a barcode into this field**, which puts a scan button beside it. Its **Look up** setting picks a public database (Books by ISBN, Music by barcode, Vehicles by VIN, Products by UPC or EAN, Papers by DOI) and which of the entity's fields each thing it finds goes into; fields named like them are picked for you.
- When you add or change an item, a scanned code is looked up at once, and a typed one as soon as it's complete (a right ISBN check digit, a 17-character VIN) or when you leave the field or press Enter, so a USB scanner just works. The empty fields fill in, and a cover is downloaded into a Picture field. Anything you filled in yourself stays unless you choose to replace it. The line under the field says where it was found, or what went wrong.
- Hidden on Grocy, which has neither setting.

## 0.5.36

- **Plan keeps the meal under way.** Today's meal whose time has just passed, and the one before it, no longer turn grey: they stay at full strength and still take a dragged meal or a leftovers card. Older meals still fade.
- **Leftovers suggests two meals.** The Leftovers sheet offers what was planned for the last two meals (reaching back to yesterday's last), plus a **Custom** chip that opens the text field. With nothing to suggest, the field shows straight away.

## 0.5.35

- The add-on's **Grocy URL** and **Grocy API key** settings are now called **Server URL** and **Server API key**, since they point at Basil Server or Grocy. Your saved values carry over; the docs now start with setting it up on Basil Server.
- In dialogs, only the floating Save and Cancel buttons cover what scrolls behind them: the bar between them is see-through.

## 0.5.34

- **No false low stock without Stock access.** A user with Stock set to None no longer sees every product with a
  minimum amount listed under Shop's Low stock, as if they were all empty.

## 0.5.33

- **A user without Stock access sees the rest of Basil.** On Basil Server, a user with Stock set to None got only
  "You don't have access to see Stock" on every page, because Basil Web asked for what's in stock while starting
  up. It now skips that for them, and one part that fails to load no longer keeps the others from showing.

## 0.5.32

- **Choose where Basil opens.** Tap and hold a menu item to arrange the menu: each row now has a small home
  button. Tap one to make Basil open on that page; tap it again to go back to Stock. On Basil Server the choice
  follows you to every device; on grocy, this browser keeps it. A link to a page still opens that page, Scan only
  always opens on Scan, and a page you can no longer open (a deleted list, or no access) falls back to Stock.

## 0.5.31

- **A new list's fields can be added right away.** On Basil Server, the Fields button of a list you'd just made
  stayed locked until the page was reloaded. A list with no fields yet also shows its own Add field button.
- **Deleting a list asks for its name.** Type it exactly, capitals included, before Delete works: a list's items
  and fields go with it.

## 0.5.30

- **Add a list in the sidebar too,** at the end of the menu, in quiet grey so it doesn't read as another page (on
  Basil Server, admins only).

## 0.5.29

- **Add a list from More,** as in the Android app: it starts a new custom entity (on Basil Server, admins only).
  Changing your lists and their fields is in Settings, under Custom entities.
- **More has no Settings card,** since the gear at the top opens Settings from every page.

## 0.5.28

- **One way to delete.** Every dialog that edits one thing (a barcode, field, ingredient, location, product group,
  meal, unit, conversion, shopping list or store) has the same small trash icon in its top right, like Edit
  product, in place of a "Delete …" button. What deleting it does is said on the confirmation. Shopping list notes
  clear the same way.
- **Save and Cancel float.** In every pop-up dialog and sheet they stay at the bottom while the rest scrolls behind
  them, so there's no scrolling down to save.

## 0.5.27

- **Every custom entity is in the menu.** Adding or changing one no longer asks "In the side menu": a new list joins
  the menu, and tap and hold arranges where it sits (above the divider, or below it and on More).

## 0.5.26

- **Basil stops saying Grocy where it means your server.** Toasts, dialogs, empty states and errors ("Added to
  Grocy shopping list", "No recipes in Grocy yet", "Remove from Grocy?", "Basil can't reach Grocy" and the
  like) name no server now, and connecting to Basil Server says "Found Basil Server" with its version. Links into
  grocy's own pages, shown only on a grocy server, still say Grocy.

## 0.5.25

- **Shared chores stand apart in By person.** Chores nobody in particular is assigned to come last, below a
  "Shared · anyone can do these" divider, in a tinted card with a dashed border and a group icon instead of an
  initial, so they read as a pool anyone can take rather than as one more person.

## 0.5.24

- **Edit a product's barcodes.** Edit product has a Barcodes section under More settings, one row per barcode.
  Tap a row to change the barcode, how much one scan counts as, its unit and note (and Auto print label on Basil
  Server), or to delete it; Add barcode adds another. A barcode that's already on a product is caught before it's
  saved.

## 0.5.23

- **Arrange the menu.** Tap and hold a menu item (in the sidebar, the tab bar or on More) and drag the list into
  the order you want. The first four sit above the sidebar's divider and in a phone's tab bar; the rest go below
  the divider and on More. With Basil Server 0.6.0 the order is yours and follows you to every device; on grocy
  it's kept in this browser.

## 0.5.22

- **Basil is in every Home Assistant user's sidebar,** not only admins'. So kiosk apps such as Kiosk Satellite,
  signed in as a non-admin user, list Basil among their ingress pages. Everyone signed in to Home Assistant can
  open it, as with Music Assistant.

## 0.5.21

- **Attributions start with where Basil came from:** Basil v1, a 2010 hobby project, and grocy, which revitalized
  it as this advanced version.

## 0.5.20

- **Connect a phone says when it worked.** Once the phone signs in with the code, the code goes away and
  "Device connected" shows the phone's name.

## 0.5.19

- **Your API keys, in Settings.** See the keys you've made (phones you connected, for one) by name and last four
  characters, when each was last used, and which one this browser uses. Revoke any of them. Needs Basil Server
  0.5.2.

## 0.5.18

- **Connect a phone asks for your password** before it shows the code, since the code signs a phone in as you.
- **Its QR code fits.** It was cut off on the right and bottom; it now scales to its box, centered, on any
  screen size. Product QR codes too.
- **Basil Server 0.5.0's fields.** With it, Parent product, Bulk, a product group's due date rule and a barcode's
  auto print label are read and written as Basil Server's own fields, and Basil no longer makes custom fields for
  them. A product's **Bulk** switch is under More settings. On grocy, nothing changes.

## 0.5.17

- Deleting a custom entity field: the warning that each item's value goes too is on the confirmation only, not
  under the Delete button.

## 0.5.16

- **Scan only set by an admin.** On Basil Server 0.4.1, a user set to Scan only on the Users card sees only Scan,
  and Settings shows the switch locked: "Set for your account by an admin".
- **Gemini off for a user means off.** When an admin hasn't allowed a user Gemini, Settings says so and no key
  works for them, a key saved in this browser included.
- Deleting a custom entity field now says what it means: "Each item's value for this field is deleted too."

## 0.5.15

- **Follows each user's access on Basil Server 0.4.0.** A module set to None is hidden: its tab or More entry, and
  Scan when Stock isn't Edit. A module set to View shows everything but hides the buttons that change it, and the
  setup ones (editing a chore, a custom entity's fields, deleting a recipe or product) need Manage. On grocy, and
  on older Basil Servers, nothing changes.

## 0.5.14

- **Stock's search has no dropdown.** The products below narrow as you type, so the list of matching locations,
  groups and products under the field only repeated them. Locations and groups are still picked from their chips
  and cards, and Enter on a barcode still opens its product.

## 0.5.13

- **The sign-in page is plainer:** the line explaining that you sign in with your Basil Server username and
  password is gone.

## 0.5.12

- **Connect a phone.** On Basil Server, More and Settings have **Connect a phone**: it shows a QR code that the
  Basil app scans to sign in as you, with a key of its own. No trip to the server's admin page. To sign a phone
  out, delete its key under API keys on the admin page.
- **Act as.** On a Basil Server that offers it (the release after 0.2.2), an admin can pick another user under
  More or Settings and use Basil as them, with their access, until they stop. A bar across the top says who
  you're acting as, with a Stop button.
- **Custom entity fields drag to reorder** by their handle (or the arrow keys on a focused handle), and "Must be
  filled in" is now **Required**.
- **Settings › About:** the version on its own row, an **Attributions** list (scan sounds, barcode reading, PLU
  codes) under it, and the credit line at the bottom, as in the Android app.

## 0.5.11

- **Installing Basil Web as an app** (Chrome's Install button, or Add to Home Screen) names it Basil Web, with
  "Basil" under its icon, and describes it as working with Basil Server or Grocy. The add-on's description in
  Home Assistant says the same.

## 0.5.10

- **Brand.** On Basil Server 0.1.13 or later, products have a brand: shown under the product's name, edited
  with it, and filled in from the barcode lookup. Grocy has no brand, so it's hidden there.
- **Leftover and Do Not Buy are part of the product** on Basil Server 0.1.13 or later, not custom fields. On
  Grocy they're still custom fields.

## 0.5.9

- **Unknown barcodes are looked up by the server.** On Basil Server 0.1.12 or later, Basil Server asks Open Food
  Facts, Open Products Facts and UPCitemdb, and an admin turns that on or off on its admin page; on Grocy,
  Grocy's own lookup is used. **Look up unknown barcodes** is gone from Settings, and the add-on no longer
  passes lookups on to UPCitemdb.
- Settings, the connect screen and scan messages say **Server** instead of Grocy: *Server* in Settings,
  *Server URL* when connecting, "Product not found." and the like on Scan.

## 0.5.8

- **The add-on is called Basil Web** in Home Assistant, next to Basil Server, and its icon is the plain basil
  sprig that Basil Server uses. So is the browser tab's icon.

## 0.5.7

- **Gemini through Basil Server.** When Basil Server 0.1.11 or later holds a Gemini key that you may use, turning
  on **Gemini AI** in Settings needs no key of your own: Basil uses the server's. A key saved in this browser still
  comes first, and the add-on's own Gemini key still works with Grocy.

## 0.5.6

- **Settings has a search box** that filters as you type. It looks through every section, not just the page's
  own, and matches headings too: "chores" shows the Chores section, "store" the stores. It stays at the top while
  you scroll, and keeps its search while you add or change things.
- Stores in Settings have an icon.

## 0.5.5

Grocy's remaining master data can be changed in Basil:

- **Settings → Stock** lists **quantity units** (name, plural and description: add, change or delete) and
  **unit conversions** for every product, like 1 pack = 6 cans.
- **Settings → Shop** lists the **shopping lists** (add, rename or delete) and the **stores** a product can
  name as its usual store.
- **Edit product** has **More settings**: the units it's kept, bought, used and priced in, its own unit
  conversions, where it's used from first, its usual store, parent product, quick use and open amounts, calories,
  weighing in its container, and Grocy's switches (move when opened, opened counts as used up, sub-products count
  toward the low alert, don't check stock for recipes, can't be opened, no stock of its own, hide on Stock,
  active) and label printing.
- With **Basil Server**, which has Grocy's API but not its web pages, Basil no longer shows links into Grocy
  (the **In Grocy** menu, Open Grocy and the open-in-Grocy buttons), and Settings names Basil Server.

## 0.5.4

- The gear on **Chores** opens on a new **Chores** section: **Due soon** (how far ahead Chores shows what's
  coming up, shared with Grocy) and **Show chores** By when or By person. The gear on **Recipes** opens on the
  meal planner's meals, which **Plan it** offers. **Show all settings** still shows everything.

## 0.5.3

- A custom entity page that has to load every item no longer stays blank until the last one arrives: the first
  items show straight away and more are added as they come in, with how far it has got above them. Search works
  on what has arrived so far. Once all are in, they're sorted by name as usual.
- Chores has a **By person** view next to **By when**: a card for each person who takes turns at chores, and
  **Anyone** for the unassigned ones. Each shows what's late, what's due today (marked once its time has
  passed) and what's coming up, or **All done!** when nothing is due today. When a chore's description lists
  items as `• Name (detail)` lines, the first item and how many more show under its name.
- Chores appears with Basil Server once it has chores (its 0.1.5).

## 0.5.2

- **Custom entity pages load much faster.** Basil keeps a copy of the items on this device, so a page you've
  opened before shows at once and refreshes in the background when its copy is over two minutes old. The first
  load fetches eight items at a time and says how far it has got; when the server sends every item's values with
  the list, it's a single request. Pictures load only as they scroll near the screen, and saving or deleting one
  item fetches just that item instead of the whole list again.
- A **search box** on every custom entity page filters the items as you type, on the device, across the name
  and every field shown, with a count of how many match.
- **List, Grid and Tiles** views: a compact list, the cards as before, or covers with the picture (or the first
  letter) for collections like a library. Each entity remembers its own view.
- Whole numbers show as typed (1964, not 1,964).

## 0.5.1

- Settings has a **Custom entities** section: change an entity's name and fields, or **Add custom entity**. It's
  where a custom entity page's gear opens, and it works on wide screens, where the side menu didn't lead to
  adding one (only More did, on phones).
- The gear on Recipes and Chores shows all settings, instead of only Scan's, which had nothing to do with them.

## 0.5.0

Three of Grocy's features get Basil's own pages instead of links into Grocy. Phones keep their five tabs and open
them from **More**; wider screens list them in the side menu.

- **Recipes:** every Grocy recipe with whether you can cook it from what's in stock. Search by name or
  ingredient, or show only those **Ready to cook**. A recipe shows its ingredients, each marked in stock, missing
  or already on the shopping list, and its instructions. Change the servings and the amounts follow. **Cook it**
  takes the ingredients out of stock; **Missing to list** puts what's missing on the shopping list; **Plan it**
  puts it on the meal plan. **Add recipe** and **Edit** change the name, servings, picture, instructions and
  ingredients (a product, an amount in any unit it converts to, a group and a note). A recipe planned on Plan
  opens from its menu, and Plan's header links to Recipes.
- **Chores:** Grocy's chores by when they're due: overdue, today, due soon, later and whenever. Tick one off
  (with **Undo**), mark it done on another day, or skip it this time. A chore shows its schedule, when it was
  last done and by whom, and its recent history. **Add chore** and **Edit** set the schedule (every so many
  days, weeks on chosen days, months on a day of the month, years or hours, or learned from how often it's
  done), whether it can be overdue, whose turn it is, and a product it uses up each time. **My turn** shows only
  yours, and the side menu counts what's due now.
- **Custom entities:** each of Grocy's custom entities (lists of your own, like warranties) gets a page of its
  items, to add, change, search and delete, with every kind of field Grocy has: text, numbers, money, dates,
  yes or no, choices, links, pictures and files. **Custom entities** under More adds new ones and changes their
  fields. Those Grocy shows in its sidebar are in Basil's side menu too.

## 0.4.18

- The direct port signs in with **Basil Server**'s users, as its admin page does, when Basil's Grocy URL points
  at Basil Server. Before, it only knew grocy's own sign-in page, which Basil Server doesn't have, so signing in
  failed with "HTTP 404". Pictures there load with that session too. Basil in front of grocy still uses grocy's
  sign-in.

## 0.4.17

- Signing in on the direct port now says what went wrong instead of always "Wrong username or password": Grocy
  refusing the username or password (use a Grocy user, not a Home Assistant one), Grocy accepting it but not the
  session that follows, or Grocy being unreachable.
- The add-on's Log tab records each direct-port sign-in (Grocy's answer, never the password) and any request
  Grocy refuses there, with whether the browser sent Grocy's session cookies.

## 0.4.16

- The direct port now signs people in with their Grocy username and password, using Grocy's own users, instead
  of asking each browser for an API key. **Stay signed in** keeps a device signed in, and **Sign out** is in
  settings and the side menu. Everyone acts in Grocy as themselves.
- The version shown in Settings › About is current again (0.4.15 still showed 0.4.14).

## 0.4.15

- An optional direct port: set one under **Network** to open Basil at its own address, without Home Assistant's
  login. Browsers there enter their own Grocy API key, as with the Docker container; the add-on's Grocy and
  Gemini keys are only used through the sidebar. It's off until you set a port.

## 0.4.14

- Settings' product groups show the same icons as Stock's group chips, instead of one generic icon for all.

## 0.4.13

- Scan's **Tap to scan** shows just its title, without the line of help under it.
- The produce button's pepper is drawn in the text colour (white in the dark theme) instead of green.
- **Theme** in Settings now offers **System**, **Light** and **Dark**. System, the default, follows the device's
  light or dark setting and switches with it. A theme you picked before stays until you choose System.

## 0.4.12

- Stock's product cards fit the screen again. One product with a long location line used to widen every column,
  pushing the right-hand column (or a phone's only column) off the edge.

## 0.4.11

- Shop's settings no longer show Stock's. Shop has its own section, as on Android: **Due soon** sets how many days
  ahead Shop, Stock and meal ideas count as due soon. It's Grocy's own setting, so Grocy follows it too.

## 0.4.10

- Sideways rows (Stock's groups and filter chips, batches, and the like) now scroll with a mouse: drag them, or
  click the arrow that shows at an edge when there is more off screen. Phones swipe as before.
- Scan drops the **Open** mode, to match Android. Purchase and Consume remain, and a purchase result still offers
  **Open**.

## 0.4.9

- The side menu (wider screens) no longer has **More**, which only repeated what the menu already lists. Phones
  keep it in the tab bar. In the plain Docker container, **Disconnect** moves to the bottom of the side menu.

## 0.4.8

- Scan is laid out as on Android: the barcode field at the top, the camera filling the screen below it with the
  result coming up under it, and the modes (or Transfer's banner) at the bottom, by your thumb. Earlier scans
  are a scroll away below.

## 0.4.7

- Meal pictures on a wide Plan show the middle of the picture, not just its top.

## 0.4.6

- The salad that tosses while Gemini thinks up meal ideas is drawn in the theme's colours, so it no longer vanishes
  into the white sheet in the light theme.

## 0.4.5

- Plan: drag a meal to another day or meal, as on Android. Hold it with a finger (or drag it with the mouse), and
  the empty meals still to come open up as places to drop it; the card under your finger says where it will land,
  and the page scrolls when you hold near the top or bottom.

## 0.4.4

- Stock's product groups and locations swap places, as on Android: the groups are the big cards at the top,
  and the locations are chips after the filters, each with its count ("Fridge (11)").

## 0.4.3

- Stock's product groups are cards like the locations, with how many products each has and how many are low,
  and an icon picked from the group's name as on Android (a loaf for Bread & Bakery, a snowflake for Frozen Foods).
- Plan shows 3 days at a time by default, side by side on a wider screen. Settings › Meal planner ›
  **Days to show** picks 1, 3, 5 or 7.

## 0.4.2

- Icons now match Basil for Android: Google's Material Icons, filled, with the open tab's icon filled and the
  others outlined, plus Android's own Stock icon (cereal box and can) and its pepper for Produce.

## 0.4.1

- Fixed an empty bar under the stock search (the hidden suggestions box still showed), and the
  shopping list's add-item clear button showing when there was nothing to clear.

## 0.4.0

Basil Web now does what Basil for Android does.

- **Scan**
  - Unknown barcodes: looked up in Grocy, or in Open Food Facts, Open Products Facts and UPCitemdb, then created
    with their picture. Basil asks for a photo of a product that has none.
  - Purchases use multipack barcodes, the product group's due-date rule (asking for a date when it's *User
    Entry*), this device's location, Do Not Buy, and auto-printed labels.
  - The result card counts down and has **Undo**, **×N**, **Print**, **Open** and **Link** (multipacks), or
    **Shop** and **Block** after a consume.
  - **Transfer mode**, **Leftovers**, and **Produce** by name or PLU code.
  - Sounds and vibration, and a **Scan only** mode for a dedicated device.
- **Stock**
  - Search suggestions, four sorts, a lifespan bar, and Do Not Buy and opened tags.
  - The product sheet adds **Print**, choosing which one to **Open**, batches you can redate or move, − / + per
    location, and the price paid last.
  - **Edit product** covers location, group, low-stock alert, due dates, freezing, notes and photo, and can delete.
  - **Stock audit**: swipe through the shelves, then remove what's gone.
- **Plan**: a rolling seven days, meal times, instructions and pictures, moving and deleting meals, leftovers to
  eat, and yesterday's unfinished meals.
- **Shop**: notes, adding produce or a note, and Do Not Buy marks.
- **Gemini (optional)**: fills in new products, estimates due dates and prices, and suggests meals with pictures.
  Add a key in Basil's settings, or set **Gemini API key** in the add-on's configuration to keep it out of
  browsers.
- **Settings**: scanning, stock, meal sections, locations, product groups, Gemini and Grocy, by the gear in each
  tab's header.
- Connect by scanning the API key's QR code.
- Not portable to a browser: PDA scanner broadcasts, the volume-key trigger, notifications and kiosk features.

## 0.3.0

- Camera scanning in every current browser, not just Chrome on Android: where the browser can't
  read barcodes itself, Basil uses its own reader (zxing-wasm, about 1 MB, loaded the first time
  the camera opens).
- A UPC barcode is found whether Grocy has it as 12 digits or as 13 with a leading 0.

## 0.2.1

- Updates now reach browsers straight away, even behind Cloudflare, which keeps `.js` and `.css`
  files for hours whatever Basil asks: the app's files get a new address whenever they change.

## 0.2.0

- Camera scanning: tap the box on the Scan tab to read barcodes with the camera, one after another,
  as the Android app does. The stock search has a camera button that opens the product scanned.
  Needs Home Assistant opened over https and a browser that can read barcodes (Chrome on Android).
- Links to Grocy's pages are gone by default: Home Assistant has no address for a page inside
  another add-on's panel, so they opened the dashboard. Set the new optional **Link to Grocy** to
  Grocy's own address (such as `http://homeassistant.local:9192`) to have them, in a new tab.

## 0.1.2

- Sidebar icon is now a sprout, a little closer to Basil's sprig than a single leaf.

## 0.1.1

- Fixed the add-on not starting on Home Assistant ("can't create /etc/nginx/conf.d/basil.conf"): the image now always builds on nginx, and Basil writes its own nginx config.

## 0.1.0

- First version: Scan, Stock, Plan and Shop, served through Home Assistant ingress.
