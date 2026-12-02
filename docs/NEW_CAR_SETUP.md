# Setting up a new car (2003 and newer)

This is the quick way to set up `params.json` and `cookieString.txt`. You
copy two or three requests out of your browser, then a script fills both
files in for you.

For pre-2003 vehicles, follow the main README instead. Their manuals use a
different system.

## What changes from car to car

Everything specific to a car comes from PTS:

| What | Where it ends up | Changes per car? |
|---|---|---|
| Vehicle ID, year, book codes, book titles, book type | `params.json` → `workshop` | **Yes** |
| Content environment (e.g. `prod_1_3_1212026`) | `params.json` → `wiring.environment` | Sometimes; Ford rotates it every so often |
| Wiring book type (`svg` / `basic`) | `params.json` → `wiring.bookType` | Sometimes (older cars) |
| `CONTENT_AUTH` cookie | `cookieString.txt` | **Yes**: it only grants access to one book (e.g. `~WSAG`) |
| Login cookies | `cookieString.txt` | Expire after a day or so |

**Re-capture everything for each new car.** Don't reuse the old car's cookie
file: the `CONTENT_AUTH` cookie is tied to that car's book, and you'll get
`403` errors.

## Steps

### 1. Open the car in PTS

1. Open PTS from your [subscriptions page](https://www.motorcraftservice.com/MySubscriptions).
2. Choose **By Year & Model**, pick the car, and press **GO**.
3. Open DevTools (`F12`) and go to the **Network** tab.

### 2. Copy the requests

You'll save each request as a text file in `templates/curl/`. Create that
folder if it doesn't exist. Git ignores it, so the cookies inside won't be
committed.

To copy a request: **right-click it in the Network list → Copy → Copy as
cURL**. Either the `(bash)` or `(cmd)` version works. Paste it into the
file and save.

Use the filter box at the top of the Network tab to find each one.

**a. `templates/curl/workshop.txt`** (required)

- Click the **Workshop** tab in PTS.
- Filter for `TreeAndCover`.
- Copy the **POST** to
  `fordservicecontent.com/.../publication/prod_.../TreeAndCover/workshop/...`

**b. `templates/curl/cookies.txt`** (required)

- Click the **Wiring** tab in PTS. If it asks, select the wiring manual.
- Filter for `TableOfContents` (**plural**, with an **s**).
- Copy the request to `www.fordtechservice.dealerconnection.com/wiring/TableOfContents?...`

**c. `templates/curl/wiring.txt`** (optional, recommended)

- Still on the Wiring tab, filter for `TableofContent` (**singular**, no s).
- Copy the request to `www.fordservicecontent.com/.../wiring/TableofContent?...`
- If you skip this, the script assumes `bookType: svg`. That's right for
  most cars from about 2005 on.

### 3. Run the setup script

```
yarn setup-car
```

It writes `templates/params.json` and `templates/cookieString.txt`. The
previous versions are kept as `.bak` files. Then it prints a summary like:

```
  Vehicle:        2010 Town Car (vehicleId 107)
  Workshop book:  SAG (gsi)
  Wiring book:    EAG "2010 Town Car"
  Environment:    prod_1_3_1212026
  Content access: ~WSAG, expires 2026-12-02 15:17
```

Check that the vehicle is the one you expect. Note the **expires** time: the
download must finish before then, or you'll need fresh cookies.

### 4. Download

Use a new, **empty** output folder for each car:

```
yarn start -c templates/params.json -s templates/cookieString.txt -o ~/projects/<car-name>
```

The workshop manual comes first, then the wiring diagrams. A full car takes
anywhere from 15 minutes to over an hour.

Useful flags:

- `--noWorkshop`: wiring only. Use it to resume if the wiring step failed.
- `--noWiring`: workshop only.
- `--ignoreSaveErrors`: skip pages that fail instead of stopping.
- `--saveHTML`: also keep the raw `.html` of each workshop page.

### 5. Clean up

Delete the files in `templates/curl/` when you're done. They contain your
login session.

## Keeping several cars set up

`yarn setup-car` takes `--dir` (where the cURL files are) and `--out` (where
to write the config), so you can keep one folder per car:

```
yarn setup-car --dir templates/curl --out templates/cars/f150
yarn start -c templates/cars/f150/params.json -s templates/cars/f150/cookieString.txt -o ~/projects/2012_f150
```

The `--out` folder is created if needed. Cookies still expire, so re-run
setup with fresh cURL files whenever you come back to a car.

## Troubleshooting

**`403` on "Downloading and processing table of contents"**
The cookies are expired or belong to a different car. Re-copy
`workshop.txt` and `cookies.txt` and run `yarn setup-car` again. The script
warns you if `CONTENT_AUTH` doesn't match the car's book.

**`Attempting to log into PTS...` fails**
The login cookies in `cookies.txt` have expired. Log into PTS again and
re-copy them.

**Script warns that some fields are still at template defaults**
The browser didn't send those values in the request you copied. Most often
this is `WiringBookTitle` or `WiringBookCode`. Open
`templates/params.json` and fill them in by hand. The **Wiring** tab
requests in DevTools show `book` (→ `WiringBookCode`) and `booktitle`
(→ `WiringBookTitle`) in their URLs.

**`404` during the wiring download**
Ford may have changed the wiring page format again; see
`src/wiring/savePage.ts`. To retry just the wiring, run with
`--noWorkshop` into the same output folder.

**Errors mentioning `prod_1_3_...`**
Ford rotated the content environment. Re-run setup with fresh cURL files,
and the new environment is picked up automatically.

## What the script does

For reference, `src/setupCar.ts` does what the README's manual steps do:

- `workshop` values: copied from the TreeAndCover form data and its
  `bookTitle` / `WiringBookTitle` query parameters. Fields the browser
  doesn't send, like `Vid` and `byvin`, keep the template defaults.
- `wiring.environment`: taken from the TreeAndCover URL
  (`/publication/<environment>/TreeAndCover/...`), or from `wiring.txt` if
  you provided it.
- `cookieString.txt`: the `fordtechservice` cookies from `cookies.txt`, plus
  `CONTENT_AUTH` and `CONTENT_PERMISSIONS` from the TreeAndCover request.
  The downloader needs both sets: the first for logging in, the second for
  fetching the manual content.
