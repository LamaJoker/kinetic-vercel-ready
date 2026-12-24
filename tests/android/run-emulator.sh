#!/usr/bin/env bash
# Lancé par .github/workflows/android-test.yml dans l'émulateur déjà démarré
# (reactivecircus/android-emulator-runner exécute son « script » ligne par ligne :
# tout est donc ici, dans un seul shell).
#
# Usage : bash tests/android/run-emulator.sh <APK d'essai> <dossier de sortie>
set -u
apk=$1
out=$2
mkdir -p "$out"

adb wait-for-device
# Démarrage complet (gestionnaire de paquets prêt) : l'action l'attend déjà, mais pas
# un émulateur lancé à la main. 5 minutes au plus.
for _ in $(seq 150); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  sleep 2
done
# Écran allumé et déverrouillé pendant tout le test, thème sombre comme sur l'iPhone.
adb shell svc power stayon true || true
adb shell input keyevent KEYCODE_WAKEUP || true
adb shell wm dismiss-keyguard || true
adb shell cmd uimode night yes || true
# Écran 720×1600 à 320 dpi (360 dp de large, comme un téléphone courant) : l'émulateur est
# lancé avec -skin 720x1600 ; « wm size » le garantit si l'option n'a pas pris.
adb shell wm size 720x1600 || true
adb shell wm density 320 || true
adb shell wm size || true
adb shell wm density || true
adb shell getprop ro.build.version.release
# Version de la WebView réellement utilisée (le paquet diffère selon l'image système).
adb shell dumpsys webviewupdate 2>/dev/null | grep -m1 -i "current webview package" || true

# Journal complet en continu (le pilote vide le tampon à chaque parcours).
adb logcat -v time > "$out/logcat-complet.txt" 2>&1 &
logcat=$!

status=0
KINETIC_REPEAT="${KINETIC_REPEAT:-3}" python3 tests/android/drive.py "" "$out" "$apk" || status=$?
# Ce qu'Android copie de l'app (cloud, changement de téléphone) : rien de privé dans le cloud.
python3 tests/android/backup.py "$apk" "$out" || status=$?
# Fonctions du téléphone : rien ne manque dans l'app allégée (relit aussi le journal complet).
node tests/android/plugins.mjs "$apk" "$out" || status=$?

kill "$logcat" 2>/dev/null || true
# Journal filtré : console de la WebView, plantages Java, Capacitor.
grep -E "Capacitor/Console|chromium|Console|AndroidRuntime|FATAL EXCEPTION|ANR in|Capacitor" \
  "$out/logcat-complet.txt" > "$out/logcat.txt" || true
grep -E " E/|FATAL|ANR in" "$out/logcat.txt" | tail -80 > "$out/errors.log" || true
ls -la "$out"
echo "--- erreurs"
cat "$out/errors.log"
exit "$status"
