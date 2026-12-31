# Kinetic — Android Build Guide

Kinetic is wrapped as a native Android app via [Capacitor](https://capacitorjs.com/). The web app (Vite + Alpine.js) runs inside a `WebView`, with native plugins for status bar, splash screen, haptics, and back-button handling.

## Prerequisites

1. **Node.js 24** (22.22.1 or later works too) and **pnpm ≥ 9**
2. **Java JDK 21** (required by Capacitor 8 / AGP 8)
   - Windows: `winget install EclipseAdoptium.Temurin.21.JDK`
3. **Android Studio** (latest stable)
   - Install Android SDK Platform 34+
   - Install Android SDK Build-Tools
   - Accept all SDK licenses
4. Set environment variables:
   - `ANDROID_HOME` = `C:\Users\<you>\AppData\Local\Android\Sdk`
   - `JAVA_HOME` = JDK 21 install path
   - Add `%ANDROID_HOME%\platform-tools` to `PATH`

## First-time setup

```bash
pnpm install
pnpm build
```

The Android project lives at `apps/web/android/`.

## Building a debug APK

```bash
pnpm android:build
```

The APK is generated at:

```
apps/web/android/app/build/outputs/apk/debug/app-debug.apk
```

Install it on a connected device (USB debugging on):

```bash
adb install apps/web/android/app/build/outputs/apk/debug/app-debug.apk
```

## Building a release APK (signed)

1. Generate a keystore (one-time):

   ```bash
   keytool -genkey -v -keystore kinetic-release.keystore \
     -alias kinetic -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Move `kinetic-release.keystore` into `apps/web/android/` and create
   `apps/web/android/keystore.properties` (both are git-ignored — never commit them,
   and keep a backup: a lost keystore means you can no longer update the app):

   ```properties
   storeFile=kinetic-release.keystore
   storePassword=YOUR_PASSWORD
   keyAlias=kinetic
   keyPassword=YOUR_PASSWORD
   ```

   `app/build.gradle` picks this file up automatically; without it the release
   build is left unsigned.

3. Build:

   ```bash
   pnpm android:build:release   # signed APK  → app/build/outputs/apk/release/
   pnpm android:bundle          # signed AAB  → app/build/outputs/bundle/release/ (Play Store)
   ```

The version shown in the store comes from `apps/web/package.json` (`version`):
`10.15.3` becomes `versionName 10.15.3` / `versionCode 101503`. Bump it before every
upload — Play refuses a `versionCode` it has already seen. Each new version also needs its
entry at the top of `RELEASE_NOTES` (`packages/core/src/domain/release-notes.domain.ts`):
the app shows it once after the update, and a test fails without it. The descriptions follow
too: version badge and « Nouveau dans la … » in `README.md` (each repository has its own), header
and section in `ROADMAP.md`. `tests/unit/repo-descriptions.test.ts` checks them, and nothing is
released while it fails. The GitHub release page takes its text from the same `RELEASE_NOTES` entry
(`scripts/release-body.mjs`), in both repositories.

### Signed APKs from GitHub Actions

The `Applications` workflow signs the APK with a fixed key when two repository
secrets exist (Settings → Secrets and variables → Actions):

| Secret                      | Value                                    |
| --------------------------- | ---------------------------------------- |
| `KINETIC_KEYSTORE_BASE64`   | `base64 -w0 kinetic-release.jks` output  |
| `KINETIC_KEYSTORE_PASSWORD` | store and key password (alias `kinetic`) |

Every APK is then signed with the same certificate, so a new version installs
over the previous one and keeps the data. Without the secrets the workflow falls
back to a debug APK signed with a throwaway key (warning in the run summary).
Keep a copy of the `.jks` file and its password outside the repository.

The showcase repository `LamaJoker/Kinetic` (a copy of this code) holds neither the key
nor the Supabase settings: its `Applications` workflow compiles nothing and republishes the
signed APK and the IPA of the same version from this repository's release (job `mirror`).

GitHub never shows a secret again once saved. The manual workflow **Clé de signature**
(`.github/workflows/key-transfer.yml`, Actions → Run workflow) can still use it:

- it copies the key (and optionally the Supabase settings) to the showcase repository
  `LamaJoker/Kinetic`, given a `KINETIC_MIRROR_TOKEN` secret: a fine-grained token limited
  to that repository with « Secrets: Read and write » permission (delete it afterwards);
- it produces an encrypted backup, `kinetic-cle-signature.7z` (7z AES-256, file names
  encrypted too), kept one day as a run artifact, given a `KEY_BACKUP_PASSPHRASE` secret of
  16 characters or more. Open it with 7-Zip and that passphrase.

## Open in Android Studio

```bash
pnpm android:open
```

From there: **Build → Build Bundle(s)/APK(s) → Build APK(s)** for an APK, or **Build → Generate Signed Bundle/APK** for a Play Store `.aab`.

## Run on connected device / emulator

```bash
pnpm android:run
```

## After modifying web code

```bash
pnpm build              # rebuilds Vite dist/
pnpm android:sync       # copies dist/ into the Android project
```

`android:build` does both automatically.

## Patched plugin (`patches/`)

`pnpm install` applies [`patches/@capacitor__browser@8.0.6.patch`](patches/@capacitor__browser@8.0.6.patch):
`Browser.open` ("Continuer avec Google") registers its listener before starting its own screen.
The published plugin (8.0.6, and still 9.0.3) does it after: on a busy phone that screen came
first, found nothing to open and stayed, empty and transparent, over the app. When upgrading
`@capacitor/browser`, redo the patch with `pnpm patch`, or drop it once the plugin is fixed:
`tests/unit/android-browser-plugin.test.ts` reads the code Gradle compiles and tells which.

## App identity

Defined in [`apps/web/capacitor.config.ts`](apps/web/capacitor.config.ts):

- **App ID** : `com.lamajoker.kinetic`
- **App Name** : `Kinetic`

To rename or change the package: edit `capacitor.config.ts`, then `npx cap sync android`. For an existing build you'll need to re-run `cap add android` or manually update `applicationId` in `app/build.gradle` and the package folders under `app/src/main/java/`.

## Links opened by the app

A shared session or profile (`https://kinetic-xi-ten.vercel.app/partage#…`) and a friend's
invitation (`/amis?invite=…`) tapped in a message open the installed app instead of the
browser (Android App Links). Three places must agree, and `tests/unit/app-links.test.ts`
checks that they do:

- `SHARE_PATH` (`packages/core/src/domain/share-address.domain.ts`): the address of every link sent;
- the `autoVerify` filter in `AndroidManifest.xml`: these exact paths only. The rest of the
  site, sign-in return included, stays in the browser;
- `apps/web/public/.well-known/assetlinks.json`, served by the site: the package name and the
  SHA-256 fingerprint of the release certificate (public: every APK carries it). The
  `Applications` workflow stops if the signed APK has another one.

Android reads the site's file when the app is installed or updated, so the site must be
online first. Until then, or if someone turned it off, the link opens the browser as before
(Android 11 and older ask which app to use), and the site offers « Ouvrir dans l'app
Kinetic ». On the phone: app info → **Open by default**. With a computer:

```bash
adb shell pm get-app-links com.lamajoker.kinetic                      # verified?
adb shell pm verify-app-links --re-verify com.lamajoker.kinetic       # ask again
```

A debug or test build has another signature: approve it by hand with
`adb shell pm set-app-links --package com.lamajoker.kinetic 2 all`, as
`tests/android/plugins.mjs` does. If the site moves to another address, change the manifest,
`VITE_PUBLIC_SITE_URL` and the places listed in the test.

Android gives a killed app the intent of its first launch again: `MainActivity` drops it, or
the link would be followed twice.

## Text size

The app follows the text size set on the phone (Settings › Display), as on iPhone. Left alone,
the WebView zooms every piece of text by itself, even where there is no room for it: tab bar,
big figures, segmented controls. `KineticTextSizePlugin.java` turns that zoom off
(`setTextZoom(100)`) and gives the page the phone's scale before it loads; `src/lib/text-size.ts`
then sets the page's base size, from which every measure follows
(`core/domain/text-size.domain.ts`). The bounds depend on the screen: up to 125 % at 320 px wide,
140 % at 360 px, 160 % at 411 px. A change made with the app open is followed without a reload.

`tests/android/drive.py` opens every page at the normal and at the largest text size and fails if
a text is cut, hidden or outside the screen (`src/lib/text-fit.ts`).

In the widget, Android itself enlarges the texts. The « 2 / 5 » counter keeps its size, and above
130 % it gives its place to the sentence it repeats (« Encore 3 tâches »). On a two-row widget,
« KINETIC » goes too, so the streak stays the largest text.

## Home-screen widget

The app ships a "streak + daily routine" widget
(`app/src/main/java/com/lamajoker/kinetic/KineticWidgetProvider.java`, layouts in
`res/layout/widget_kinetic*.xml`). The web app pushes its state through the
`KineticWidget` Capacitor plugin (`KineticWidgetPlugin.java` ↔ `src/lib/widget.ts`)
every time a routine task or the streak changes (a finished workout counts too); the
widget re-reads it every 30 minutes so the day rolls over even if the app stays closed.
Tapping it opens the routine (`com.lamajoker.kinetic://open/vitalite`). Its colours
(`res/values/widget.xml`) are those of the app in dark mode, and its logo comes from
`pnpm assets`; tests compare them.

Users add it from Profile → "Ajouter le widget", or by long-pressing the home screen.

## Reminders

`src/lib/reminders.ts` schedules two system notifications with
`@capacitor/local-notifications`: the daily routine reminder (time chosen in
Profile, skipped once the routine is done) and the Sunday 6 pm weekly recap.
They fire with the app closed. Android 13+ asks for the notification permission
the first time a reminder is enabled.

## Health Connect, barcode camera, backups

- **Health Connect** (`src/lib/health.ts`, plugin `@capgo/capacitor-health`):
  opt-in from Profile → Santé. Writes weigh-ins (weight, body fat) and reads
  today's steps and last night's sleep to tick the "8 000 pas" and "Dormir 7 h"
  routine tasks. Since v9.35 it also imports, at most every 2 h when the app opens
  (and with Profile → Santé → « Importer maintenant »), weigh-ins from other apps
  (Garmin Connect, a smart scale; Kinetic's own are skipped), workouts, resting heart
  rate, HRV, active calories, sleep stages and heart rate / energy over recent Kinetic
  sessions (`src/lib/health-connect-import.ts`, `core/domain/hc-import.domain.ts`).
  Testers enrolled before v9.35 get « Autoriser les nouvelles données » in Profile
  (asked on tap only). **Garmin watch**: Garmin Connect must share with Health
  Connect first (Garmin Connect › Plus › Paramètres › Applications connectées ›
  Health Connect, allow everything); Profile → Santé → « Relier ta montre Garmin »
  shows these steps in the app. Body Battery, stress and Garmin HRV never reach
  Health Connect: they come with the **Garmin Personal API** (Profile → Garmin Connect,
  key created by each user on connect.garmin.com, kept in this device's localStorage only,
  read through native `CapacitorHttp` because Garmin blocks the WebView by CORS;
  `src/lib/garmin/`, `core/domain/garmin-import.domain.ts`). Tester guide:
  `docs/android.md`. Daily totals
  are read in 24 h buckets starting at local midnight; a 23 h / 25 h day (DST
  change) is queried on its own. Requires Android 8+ (minSdk 26) and the Health Connect app
  (built in from Android 14). Health Connect shows the privacy policy from
  `health_connect_privacy_policy_url` in `res/values/strings.xml`.
- **Barcode camera** (`src/lib/barcode-camera.ts`, plugin
  `@capacitor-mlkit/barcode-scanning`): Google code scanner from Play services;
  the module downloads on first use.
- **Full backup**: the JSON export (version 2) now carries every app key
  (`src/lib/backup.ts`); importing it restores everything. Without a synced
  account, a reminder fires 30 days after the last backup.
- **Session reminder**: on the training days chosen in Profile (prefilled from
  the active program), skipped once a session is logged that day.

## Customizing the icon & splash

The launcher icon is vector (`res/drawable/ic_launcher_foreground.xml`, plus
`ic_launcher_monochrome.xml` for Android 13 themed icons). Legacy PNG icons and
splash screens are rendered from the same logo:

```bash
pnpm assets
```

Edit `scripts/logo.mjs` to change the logo: the site, Android, iPhone, AltStore and Play Store images
all come from it.

## Publishing

See [`docs/play-store.md`](docs/play-store.md) for the store listing text and the
release checklist.
