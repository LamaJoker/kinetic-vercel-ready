"""Vérifie dans l'émulateur ce qu'Android copie vraiment de Kinetic (règles de
res/xml/data_extraction_rules.xml et backup_rules.xml), avec le transport de test
d'Android (LocalTransport) : aucune donnée ne sort de l'émulateur.

Pour chaque type de copie : deux fichiers témoins sont déposés dans l'app (une sauvegarde
automatique, un fichier dans le stockage de la WebView), la copie est lancée, l'app est
désinstallée puis réinstallée, et on regarde ce qui est revenu. Après la copie chiffrée,
l'app est ouverte : elle doit proposer la sauvegarde (tests/android/sauvegarde.json) et la
reprendre au toucher.

Usage : python3 tests/android/backup.py <APK d'essai> <dossier de sortie>
Ajoute ses constats à problems.json ; code de sortie 1 s'il y en a.
"""
import json
import os
import re
import subprocess
import sys
import time

APK, OUT = sys.argv[1], sys.argv[2]
PKG = "com.lamajoker.kinetic"
HOME = f"/data/data/{PKG}"
BACKUP = f"{HOME}/files/kinetic-sauvegarde-2026-12-01.json"
PRIVATE = f"{HOME}/app_webview/temoin-prive.txt"
TRANSPORT = "com.android.localtransport/.LocalTransport"
FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sauvegarde.json")
problems = []


def sh(*args, timeout=180):
    p = subprocess.run(["adb", "shell", *args], capture_output=True, timeout=timeout,
                       encoding="utf-8", errors="replace")
    return (p.stdout + p.stderr).strip()


def install():
    subprocess.run(["adb", "uninstall", PKG], capture_output=True, timeout=120)
    p = subprocess.run(["adb", "install", "-g", APK], capture_output=True, timeout=300,
                       encoding="utf-8", errors="replace")
    if p.returncode:
        raise RuntimeError(f"installation : {p.stderr[:200]}")


def launch():
    """Ouvre l'app. Juste après une réinstallation, Android range la fenêtre de l'ancienne avec une
    seconde de retard et peut fermer la nouvelle avec elle (journal : « remove task ») :
    « am start -W » attend alors sans fin une app déjà fermée."""
    for attempt in range(3):
        try:
            sh("am", "start", "-W", "-n", f"{PKG}/.MainActivity", timeout=60)
            return
        except subprocess.TimeoutExpired:
            print(f"lancement {attempt + 1} sans réponse : nouvel essai", flush=True)
    raise RuntimeError("l'app ne s'ouvre pas (3 essais)")


def exists(path):
    return sh(f"run-as {PKG} sh -c '[ -f {path} ] && echo oui || echo non'").endswith("oui")


def round_trip(label, params, expected):
    """`expected` : (sauvegarde revenue ?, fichier privé revenu ?)."""
    sh("settings", "put", "secure", "backup_local_transport_parameters", params)
    sh("bmgr", "wipe", TRANSPORT, PKG)
    install()
    # Une app jamais ouverte n'est pas copiée par Android.
    launch()
    time.sleep(6)
    subprocess.run(["adb", "push", FIXTURE, "/data/local/tmp/sauvegarde.json"],
                   capture_output=True, timeout=60)
    sh("chmod", "644", "/data/local/tmp/sauvegarde.json")
    for path in (BACKUP, PRIVATE):
        sh(f"run-as {PKG} sh -c 'mkdir -p {os.path.dirname(path)} && "
           f"cp /data/local/tmp/sauvegarde.json {path}'")
    if not (exists(BACKUP) and exists(PRIVATE)):
        raise RuntimeError(f"{label} : témoins non déposés")
    sh("input", "keyevent", "KEYCODE_HOME")
    time.sleep(2)
    said = sh("bmgr", "backupnow", PKG)
    install()  # Android rend la copie pendant l'installation
    if "device_transfer" in params:
        # À l'installation, Android applique toujours les règles « cloud » ; l'assistant de
        # changement de téléphone, lui, demande la restauration (jeu 1 de LocalTransport).
        print(sh("bmgr", "restore", "1", PKG), flush=True)
    time.sleep(3)
    got = (exists(BACKUP), exists(PRIVATE))
    print(f"{label} : sauvegarde {got[0]}, stockage privé {got[1]} | "
          + " / ".join(said.splitlines()[-3:]), flush=True)
    if got != expected:
        problems.append(f"copie Android « {label} » : (sauvegarde, privé) = {got}, "
                        f"attendu {expected}")


def webview_recent():
    """L'app démarre-t-elle ici ? (WebView 92 au moins, voir apps/web/public/compat.js)"""
    m = re.search(r"Current WebView package.*?, (\d+)\.", sh("dumpsys", "webviewupdate"))
    return bool(m) and int(m.group(1)) >= 92


def screen():
    sh("uiautomator", "dump", "/data/local/tmp/ecran.xml")
    return sh("cat", "/data/local/tmp/ecran.xml")


def wait_text(text, limit=60):
    """Attend un texte à l'écran ; renvoie le centre de l'élément, ou None."""
    end = time.time() + limit
    while time.time() < end:
        m = re.search(rf'(?:text|content-desc)="{re.escape(text)}"[^>]*'
                      r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', screen())
        if m:
            x1, y1, x2, y2 = map(int, m.groups())
            return (x1 + x2) // 2, (y1 + y2) // 2
        time.sleep(2)
    return None


def shot(name):
    p = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60)
    with open(f"{OUT}/{name}.png", "wb") as fh:
        fh.write(p.stdout)


def resume_backup():
    """L'app réinstallée propose la sauvegarde rendue par Android, puis la reprend."""
    launch()
    where = wait_text("Reprendre mes données")
    shot("reprise-1-proposee")
    if screen().count("Reprendre mes données") > 1:
        problems.append("réinstallation : la sauvegarde est proposée en double")
    if not where:
        problems.append("réinstallation : la sauvegarde rendue par Android n'est pas proposée")
        return
    sh("input", "tap", str(where[0]), str(where[1]))
    done = wait_text("Séances")  # barre d'onglets : l'accueil a remplacé la bienvenue
    time.sleep(8)  # accueil chargé (rendu logiciel lent)
    shot("reprise-2-faite")
    if not done or "Reprendre mes données" in screen():
        problems.append("réinstallation : la sauvegarde proposée n'a pas été reprise")


try:
    sh("bmgr", "enable", "true")
    print(sh("bmgr", "transport", TRANSPORT), flush=True)
    round_trip("cloud chiffré", "is_encrypted=true,fake_encryption_flag=true", (True, False))
    if webview_recent():
        resume_backup()
    round_trip("cloud non chiffré", "is_encrypted=false,fake_encryption_flag=false", (False, False))
    # Android 9 à 11 : le transport de test ne sait pas simuler un changement de téléphone.
    if int(sh("getprop", "ro.build.version.sdk")) >= 31:
        round_trip("téléphone à téléphone", "is_device_transfer=true", (True, True))
except Exception as err:  # pilote planté : c'est aussi un problème
    problems.append(f"copie Android non vérifiée : {str(err)[:300]}")

path = f"{OUT}/problems.json"
known = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else [
    "problems.json absent après le parcours"]
with open(path, "w", encoding="utf-8") as fh:
    json.dump(known + problems, fh, ensure_ascii=False, indent=2)
print("COPIE ANDROID:", json.dumps(problems, ensure_ascii=False), flush=True)
sys.exit(1 if problems else 0)
