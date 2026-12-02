# Setting up a car

This is the quick way to set up `params.json` and `cookieString.txt`, for
any model year. You copy a few requests out of your browser, then
`yarn setup-car` fills both files in for you.

The only difference between eras is the workshop manual step:

| | 2003 and newer | Before 2003 |
|---|---|---|
| Workshop | `workshop.txt`: the TreeAndCover request | `index.txt`: the Alphabetical Index link |
| Cookies | `cookies.txt` | `cookies.txt` |
| Wiring | `wiring.txt` (optional) | `wiring.txt` (**required**) |

The script tells the eras apart by which workshop file is present.

## What changes from car to car

| What | Where it ends up | Changes? |
|---|---|---|
| Vehicle ID, year, book codes and titles | `params.json` → `workshop` | Per car |
| Alphabetical Index link (before 2003) | `params.json` → `pre_2003` | Per car |
| Wiring book type (`svg` / `basic`) | `params.json` → `wiring.bookType` | Per car (older cars are `basic`) |
| Content environment (e.g. `prod_1_3_1212026`) | `params.json` → `wiring.environment` | Every so often; Ford rotates it |
| Cookies | `cookieString.txt` | Expire after about a day |

Copy fresh requests each time you set up a car. Besides picking up the new
car's details, that gives you cookies that won't expire partway through the
download.

## Steps

### 1. Open the car in PTS

1. Open PTS from your [subscriptions page](https://www.motorcraftservice.com/MySubscriptions).
2. Choose **By Year & Model**, pick the car, and press **GO**.
   - If *By Year & Model* isn't available in your country, use *By VIN*.
3. Open DevTools (`F12`) and go to the **Network** tab.

### 2. Copy the requests

Save each request as a text file in `templates/curl/`. Create the folder if
it doesn't exist. Git ignores it, so the cookies inside won't be committed.
If the folder still has files from another car, delete them first.

To copy a request: **right-click it in the Network list → Copy → Copy as
cURL**. Either the `(bash)` or `(cmd)` version works. Paste it into the
file and save. Use the filter box at the top of the Network tab to find
each request.

**a. Workshop: pick the one for your car's year**

*2003 and newer: `templates/curl/workshop.txt`*

- Click the **Workshop** tab in PTS.
- Filter for `TreeAndCover`.
- Copy as cURL the **POST** to
  `fordservicecontent.com/.../publication/prod_.../TreeAndCover/workshop/...`

*Before 2003: `templates/curl/index.txt`*

- Click the **Workshop** tab in PTS, then click the manual. If several are
  offered (e.g. Workshop and Body/Collision), see
  [Older cars with several manuals](#older-cars-with-several-manuals).
- In the sidebar, right-click **Alphabetical Index** → **Copy link address**.
- Paste just the link. It looks like
  `https://www.fordservicecontent.com/pubs/content/~WSSJ/~MUS~LEN/67/SSJALPHAINDEX.HTM`

**b. `templates/curl/cookies.txt`** (always required)

- Click the **Wiring** tab in PTS. If it asks, select the wiring manual.
- Filter for `TableOfContents` (**plural**, with an **s**).
- Copy as cURL the request to
  `www.fordtechservice.dealerconnection.com/wiring/TableOfContents?...`

**c. `templates/curl/wiring.txt`** (required before 2003; optional but
recommended otherwise)

- Still on the Wiring tab, filter for `TableofContent` (**singular**, no s).
- Copy as cURL the request to
  `www.fordservicecontent.com/.../wiring/TableofContent?...`
- For newer cars, if you skip this, the script assumes `bookType: svg`.

Do the Workshop step before the Wiring steps: opening the workshop manual
is what gives your browser the content cookies the downloader needs.

### 3. Run the setup script

```
yarn setup-car
```

It writes `templates/params.json` and `templates/cookieString.txt`. The
previous versions are kept as `.bak` files. Then it prints a summary like:

```
  Era:            before 2003 (alphabetical index)
  Vehicle:        1995 Bronco (1995, vehicleId 467)
  Workshop book:  SSJ
  Index:          https://www.fordservicecontent.com/pubs/content/~WSSJ/...
  Wiring book:    ESJ "1995 Bronco"
  Environment:    prod_1_3_1212026
  Wiring:         bookType=basic, languageCode=ENUSA
  Cookies:        18 total, content access expires 2026-12-02 15:17
```

Check that the vehicle is the one you expect. Note the **expires** time:
the download must finish before then, or you'll need fresh cookies.

### 4. Download

Use a new, **empty** output folder for each car:

```
yarn start -c templates/params.json -s templates/cookieString.txt -o ~/projects/<car-name>
```

The workshop manual comes first, then the wiring diagrams. A full car takes
anywhere from 15 minutes to over an hour.

What you get:

- **2003 and newer:** workshop PDFs in folders matching the manual's table
  of contents. Wiring diagrams, connector views and location charts are in
  `Wiring/`.
- **Before 2003:** one PDF per workshop document, plus
  `AAA_Table_Of_Contents.html`, an index whose links open the downloaded
  PDFs. Wiring is in `Wiring/`, one PDF per section; older wiring manuals
  have no separate connector views.

Useful flags:

- `--noWorkshop`: wiring only. Use it to resume if the wiring step failed.
- `--noWiring`: workshop only.
- `--ignoreSaveErrors`: skip pages that fail instead of stopping.
- `--saveHTML`: also keep the raw `.html` of each workshop page.

For cars before 2003, re-running into the same folder skips workshop
documents that were already saved, so an interrupted download can be
resumed.

### 5. Clean up

Delete the files in `templates/curl/` when you're done. They contain your
login session.

## Older cars with several manuals

Some older cars offer more than one manual on the Workshop tab, such as a
Workshop Manual and a Body/Collision Repair Manual. Each has its own
Alphabetical Index. Download them one at a time:

1. Set up and download the first manual as above.
2. Replace `templates/curl/index.txt` with the second manual's Alphabetical
   Index link, run `yarn setup-car` again, and download into a **different**
   folder with `--noWiring`, since the wiring is the same.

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

**`403` on "Downloading and processing table of contents" or the
alphabetical index**
The cookies have expired, or the content cookies are missing. Re-copy the
requests, doing the Workshop step first, and run `yarn setup-car` again.

**`Attempting to log into PTS...` fails**
The login cookies in `cookies.txt` have expired. Log into PTS again and
re-copy them.

**Script warns that some fields are still at template defaults**
The browser didn't send those values in the requests you copied. Most often
this is `WiringBookTitle` or `WiringBookCode`. Open
`templates/params.json` and fill them in by hand. The **Wiring** tab
requests in DevTools show `book` (→ `WiringBookCode`), `booktitle`
(→ `WiringBookTitle`) and `vehicleId` in their URLs.

**`404` during the wiring download**
Ford may have changed the wiring format again; see
`src/wiring/savePage.ts`. To retry just the wiring, run with
`--noWorkshop` into the same output folder.

**Errors mentioning `prod_1_3_...`**
Ford rotated the content environment. Re-run setup with fresh cURL files,
and the new environment is picked up automatically.

## What the script does

For reference, `src/setupCar.ts` does what the README's manual steps do:

- **2003 and newer:** `workshop` values are copied from the TreeAndCover form
  data and its `bookTitle` / `WiringBookTitle` query parameters.
  `wiring.environment` comes from the TreeAndCover URL
  (`/publication/<environment>/TreeAndCover/...`).
- **Before 2003:** `pre_2003.alphabeticalIndexURL` is the index link, and
  the workshop book code comes from it (`~WSSJ` → `SSJ`). The model year,
  vehicle ID and wiring book come from the `cookies.txt` URL
  (`booktitle=1995 Bronco&book=ESJ&vehicleId=467`).
- **Both:** `wiring.txt` supplies `environment`, `bookType` and
  `languageCode`. Fields no request contains, like `Vid` and `byvin`, keep
  the template defaults.
- `cookieString.txt` combines the `fordtechservice` cookies from
  `cookies.txt` with `CONTENT_AUTH` and `CONTENT_PERMISSIONS` from the
  `fordservicecontent.com` requests. The downloader needs both sets: the
  first for logging in, the second for fetching manual content.
