"""Parcourt Kinetic dans l'émulateur Android et capture chaque écran.

Usage : python3 tests/android/drive.py <numéro de série adb ou ""> <dossier de sortie> [APK]

Pendant Android du test iPhone (tests/ios/drive.py), même principe : aucun
toucher ni lien. Le script dépose un plan (kinetic-autotest.json) dans le
stockage interne de l'application (Directory.Data de Capacitor, c'est-à-dire
context.getFilesDir() = /data/data/<paquet>/files), par « adb shell run-as »,
possible seulement sur l'APK d'essai. L'application charge la démonstration
et affiche chaque écran (voir apps/web/src/lib/autotest.ts), écrit l'étape en
cours dans kinetic-autotest-step.json et attend l'accusé de la capture.

Avec un APK et KINETIC_REPEAT=n : n installations neuves (désinstallation puis
installation, donc données effacées) parcourues l'une après l'autre ; la dernière
avec le texte du téléphone au plus grand (Réglages › Affichage). À chaque écran, l'app
dit si elle suit cette taille, et quels textes on ne lit pas en entier.

Sortie : captures PNG, vidéo du début du 1er parcours (screenrecord, 35 s),
journaux des plantages, problems.json ; la dernière ligne est « PROBLÈMES: [...] ».
Code de sortie 1 s'il y a au moins un problème (le job échoue).
"""
import base64
import json
import os
import re
import struct
import subprocess
import sys
import time
import traceback
from collections import Counter

SERIAL, OUT = sys.argv[1], sys.argv[2]
APK = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
PKG = "com.lamajoker.kinetic"
ACTIVITY = f"{PKG}/.MainActivity"
FILES = f"/data/data/{PKG}/files"
ROUTES = [
    "/", "/seances", "/vitalite", "/nutrition", "/profile", "/progression", "/records",
    "/bodyweight", "/mensurations", "/achievements", "/programs", "/plates", "/program",
    "/bilan",
    "/nutrition-historique",
    "/mobilite",
    # Fiche d'un mouvement, montré en 3D (jugé sur la capture).
    "/mobilite?exo=st-couch",
]
# Pages, puis la photo de profil et la fiche d'un exercice (lib/autotest.ts).
STEPS = len(ROUTES) + 2
BUFFERS = ["-b", "main", "-b", "system", "-b", "crash"]
# Texte du téléphone au plus grand : Android 14 et suivants, puis les versions d'avant.
LARGE_TEXT = 2.0
OLD_LARGE_TEXT = 1.3
# Largeur de l'écran, en dp (run-emulator.sh).
WIDTH = 360
problems = []
slow_reads = []


_retrying = [False]
# Émulateur de GitHub perdu pour de bon : ce n'est pas l'app, et inutile d'attendre encore.
_lost = [False]


def wait_for_device(limit=120):
    """Attend que l'émulateur réponde de nouveau (adb wait-for-device + démarrage terminé)."""
    if _lost[0]:
        return False
    print("émulateur injoignable : attente de son retour…", flush=True)
    base = ["adb"] + (["-s", SERIAL] if SERIAL else [])
    try:
        subprocess.run(base + ["wait-for-device"], capture_output=True, timeout=limit)
        for _ in range(limit // 2):
            out = subprocess.run(base + ["shell", "getprop", "sys.boot_completed"],
                                 capture_output=True, timeout=10, encoding="utf-8", errors="replace")
            if out.stdout.strip() == "1":
                print("émulateur de nouveau joignable", flush=True)
                return True
            time.sleep(2)
    except subprocess.TimeoutExpired:
        pass
    print("émulateur perdu (ne répond plus)", flush=True)
    _lost[0] = True
    return False


def adb(*args, check=False, quiet=False, binary=False, timeout=60):
    """Commande adb ; un échec est noté dans les problèmes, sauf `quiet` (lecture attendue)."""
    cmd = ["adb"] + (["-s", SERIAL] if SERIAL else []) + list(args)
    try:
        # UTF-8 explicite : le diagnostic contient des accents (« clés, séances »), et la
        # locale du runner peut être POSIX (décodage ASCII : le pilote planterait).
        enc = {} if binary else {"encoding": "utf-8", "errors": "replace"}
        proc = subprocess.run(cmd, capture_output=True, timeout=timeout, **enc)
    except subprocess.TimeoutExpired:
        msg = f"{' '.join(cmd[:6])} : délai dépassé ({timeout} s)"
        if check:
            raise RuntimeError(msg)
        if not quiet:
            problems.append(msg)
        return b"" if binary else ""
    if proc.returncode != 0:
        err = proc.stderr if isinstance(proc.stderr, str) else proc.stderr.decode(errors="replace")
        # Émulateur momentanément perdu (« device not found » / « offline ») : on attend
        # qu'il revienne (au plus 120 s) et on refait la commande UNE fois avant de conclure.
        if ("not found" in err or "offline" in err) and not _retrying[0] and wait_for_device():
            _retrying[0] = True
            try:
                return adb(*args, check=check, quiet=quiet, binary=binary, timeout=timeout)
            finally:
                _retrying[0] = False
        msg = f"{' '.join(cmd[:6])} : {err.strip()[:200]}"
        if check:
            raise RuntimeError(msg)
        if not quiet:
            problems.append(msg)
    return proc.stdout


def write_app_file(name, data):
    """Écrit un fichier dans le stockage interne de l'app (base64 : aucun souci de guillemets)."""
    payload = base64.b64encode(json.dumps(data).encode()).decode()
    adb("shell", f"run-as {PKG} sh -c 'mkdir -p {FILES} && echo {payload} | base64 -d > {FILES}/{name}'",
        check=True)


def read_app_file(name):
    """Contenu d'un fichier de l'app, ou None s'il n'existe pas (encore)."""
    out = adb("shell", f"run-as {PKG} cat {FILES}/{name} 2>/dev/null", quiet=True)
    return out if out.strip() else None


def screen_items():
    """Éléments affichés (uiautomator) : [(texte, identifiant, (gauche, haut, droite, bas)), …]."""
    path = "/data/local/tmp/ecran.xml"
    adb("shell", "uiautomator", "dump", path, quiet=True)
    items = []
    for node in re.findall(r"<node [^>]*>", adb("shell", "cat", path, quiet=True)):
        read = dict(re.findall(r'([\w-]+)="([^"]*)"', node))
        box = re.fullmatch(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", read.get("bounds", ""))
        if box:
            items.append((read.get("text") or read.get("content-desc", ""),
                          read.get("resource-id", ""), tuple(map(int, box.groups()))))
    return items


def close_frozen_window():
    """« … ne répond pas » (Kinetic, barre du haut, lanceur) cache l'écran sur la capture : on touche
    « Attendre ». Pour Kinetic, le journal dit à la fin si elle était bloquée (plugins.mjs, freezes)."""
    windows = adb("shell", "dumpsys", "window", "windows", quiet=True)
    frozen = re.search(r"Application Not Responding: ([\w.]+)", windows)
    if not frozen:
        return
    for _, ident, (left, top, right, bottom) in screen_items():
        if ident == "android:id/aerr_wait":
            adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))
            print(f"  fenêtre « {frozen.group(1)} ne répond pas » écartée", flush=True)
            time.sleep(1)
            return


def shot(name):
    close_frozen_window()
    path = f"{OUT}/{name}.png"
    data = adb("exec-out", "screencap", "-p", binary=True)
    if data:
        with open(path, "wb") as fh:
            fh.write(data)
        print("capture", path, flush=True)


def install_fresh():
    adb("shell", "am", "force-stop", PKG, quiet=True)
    adb("uninstall", PKG, quiet=True)  # absente au premier passage : normal
    # -g : autorisations accordées d'avance (pas de fenêtre système, ex. notifications).
    adb("install", "-r", "-g", APK, check=True, timeout=300)


def set_text_scale(scale):
    adb("shell", "settings", "put", "system", "font_scale", str(scale))
    print("texte du téléphone ×", adb("shell", "settings", "get", "system", "font_scale").strip(),
          flush=True)


def app_running():
    """L'app a-t-elle un processus ? Revérifié après 1 s : un « pidof » vide peut venir
    d'un raté ponctuel d'adb (délai dépassé) et non d'un vrai arrêt."""
    for attempt in range(2):
        if adb("shell", "pidof", PKG, quiet=True).strip():
            return True
        if not attempt:
            time.sleep(1)
    return False


def check_crashes(it):
    """Plantage Java de l'app dans logcat pendant ce parcours, ou émulateur saturé (à rejouer).
    « ANR in <paquet> » est écrit par ActivityManager dans le tampon system."""
    log = adb("logcat", "-d", *BUFFERS, "-v", "time", quiet=True, timeout=120)
    with open(f"{OUT}/logcat-parcours-{it + 1}.txt", "w", encoding="utf-8") as fh:
        fh.write(log)
    lines = log.splitlines()
    for i, line in enumerate(lines):
        if "FATAL EXCEPTION" in line and any(PKG in nxt for nxt in lines[i : i + 4]):
            problems.append(f"FATAL EXCEPTION dans logcat (parcours {it + 1}) : "
                            + " / ".join(lines[i : i + 6])[:400])
        elif re.search(rf"ANR in {re.escape(PKG)}", line):
            load = overload_anr(lines[i : i + 12])
            if load is not None:
                # Émulateur saturé (démarrage à froid sur 3 cœurs) : ce n'est pas l'app.
                print(f"  ANR sur émulateur saturé (charge {load}) : parcours à rejouer",
                      flush=True)
                return "overload"
            # Image lente à dessiner sans carte graphique, ou app vraiment bloquée : plugins.mjs
            # le lit dans le journal complet (freezes), et fait échouer l'essai si c'est l'app.
            print(f"  ANR au parcours {it + 1}, à juger d'après le journal complet : {line[:200]}",
                  flush=True)
    return None


# ANR « fenêtre pas encore prête » pendant que l'émulateur de GitHub est saturé : charge
# moyenne sur 1 min d'au moins 12 pour 3 cœurs (vu : 23,6 au démarrage à froid, l'app à
# 7 % de CPU utilisateur). Même limite dans plugins.mjs (freezes), qui juge les autres.
OVERLOAD_LOAD = 12.0


def overload_anr(block):
    text = "\n".join(block)
    m = re.search(r"Load: ([\d.]+) /", text)
    if m and float(m.group(1)) >= OVERLOAD_LOAD and "FocusEvent" in text:
        return float(m.group(1))
    return None


# Sur l'émulateur, les services Google Play redémarrent parfois juste après une
# installation ; Android tue alors les apps qui utilisent un de leurs fournisseurs
# (polices) : « Killing <pid>:com.lamajoker.kinetic/... depends on provider ... in dying
# proc ». Ce n'est pas un plantage de l'app : le parcours est rejoué (une fois).
SYSTEM_KILL = re.compile(r"Killing \d+:" + re.escape(PKG) + r"/\S+ \(adj [^)]*\): (.*dying proc.*)")


def system_kill_cause():
    log = adb("logcat", "-d", *BUFFERS, "-v", "brief", quiet=True, timeout=60)
    m = SYSTEM_KILL.search(log or "")
    return m.group(1)[:200] if m else None


def run_once(it, scale=1.0):
    prefix = f"{it}-" if it else ""
    first_problem = len(problems)
    for name in ("kinetic-autotest-step.json", "kinetic-autotest-ack.json",
                 "kinetic-autotest-demo.json"):
        adb("shell", f"run-as {PKG} rm -f {FILES}/{name}", quiet=True)
    write_app_file("kinetic-autotest.json", {"demo": True, "routes": ROUTES, "stepMs": 1500})
    adb("logcat", *BUFFERS, "-c", quiet=True)

    # Vidéo du 1er parcours seulement : l'encodage (rendu logiciel) charge beaucoup
    # l'émulateur de GitHub, qui devenait injoignable quand elle tournait à chaque parcours.
    # Limitée aux 35 premières secondes (démarrage et premières pages) et à 1 Mbit/s :
    # l'émulateur a encore été perdu 4 fois vers 40 s (passage /mensurations → /achievements),
    # pendant que l'enregistrement tournait toujours.
    video = f"/sdcard/kinetic-parcours-{it + 1}.mp4"
    rec = None
    if it == 0:
        rec = subprocess.Popen(
            ["adb"] + (["-s", SERIAL] if SERIAL else [])
            + ["shell", "screenrecord", "--time-limit", "35", "--bit-rate", "1000000", video],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )

    t0 = time.time()
    started = adb("shell", "am", "start", "-W", "-n", ACTIVITY, check=True)
    if "Error" in started:
        problems.append(f"lancement de l'activité : {started.strip()[:300]}")
    time.sleep(3)
    shot(f"{prefix}00-demarrage-3s")

    seen = 0
    deadline = time.time() + 420
    while time.time() < deadline:
        raw = read_app_file("kinetic-autotest-step.json")
        try:
            step = json.loads(raw) if raw else None
        except ValueError:
            step = None  # fichier en cours d'écriture
        if not isinstance(step, dict) or not isinstance(step.get("step"), int):
            step = None  # contenu inattendu : relu au tour suivant
        if step and step["step"] != seen:
            seen = step["step"]
            step["route"] = str(step.get("route", ""))
            if seen == 1:
                print(f"premier écran de démo affiché après {time.time() - t0:.1f} s", flush=True)
                demo = read_app_file("kinetic-autotest-demo.json")
                print("chargement de la démo :", demo.strip() if demo else "pas de compte rendu",
                      flush=True)
                storage0 = str((step.get("diag") or {}).get("storage", ""))
                if re.match(r"^\d+ clés, 0 séances", storage0):
                    problems.append(f"démo non chargée au parcours {it + 1} ({storage0[:100]})")
            print(f"étape {seen} {step['route']} : {json.dumps(step.get('diag'), ensure_ascii=False)}",
                  flush=True)
            diag = step.get("diag") or {}
            storage = str(diag.get("storage", ""))
            if storage and not re.match(r"^\d+ clés, \d+ séances", storage):
                problems.append(f"stockage bloqué à l'étape {seen} ({step['route']}) : {storage[:300]}")
            slow = re.search(r"séances, (\d+) ms \| lente", storage)
            if slow:
                slow_reads.append(f"étape {seen} ({step['route']}) {slow.group(1)} ms")
                print(f"  stockage lent : {slow_reads[-1]}", flush=True)
            # Reprise du stockage bloqué (sync.md § 4.11) : message affiché, rechargements subis.
            if diag.get("secours"):
                problems.append(f"message « stockage ne répond pas » affiché à l'étape {seen}")
            if diag.get("reloads"):
                print(f"  rechargements pendant le parcours : {diag['reloads']} "
                      f"(auto il y a {diag.get('rechargementAuto')} ms)", flush=True)
            for text in diag.get("illisible") or []:
                problems.append(f"{step['route']}, texte ×{scale:g} : {text}")
            # Un seizième de l'écran au plus (packages/core, text-size.domain.ts).
            expected = min(16 * scale, max(20, WIDTH / 16))
            if abs(float(diag.get("base") or 0) - expected) > 0.2:
                problems.append(f"{step['route']} : texte de {diag.get('base')} px au lieu de "
                                f"{expected:g} px (téléphone ×{scale:g})")
            if step["route"] == "fin":
                # Photo de profil et fiche d'exercice en 3D : préparées par la WebView de cet Android.
                print(f"photo de profil : {diag.get('photo')}", flush=True)
                print(f"mannequin 3D : {diag.get('mannequin')}", flush=True)
                # Une page écartée par l'app (parsePlan) décale la dernière étape.
                if seen != STEPS + 1:
                    problems.append(f"{STEPS + 1 - seen} page(s) du parcours jamais ouverte(s)")
                if not str(diag.get("photo")).startswith("gardée"):
                    problems.append(f"photo de profil au parcours {it + 1} : {diag.get('photo')}")
                if not str(diag.get("mannequin")).startswith("dessiné"):
                    problems.append(f"mannequin 3D non dessiné au parcours {it + 1} : "
                                    f"{diag.get('mannequin')}")
                break
            if step["route"].startswith("abandon"):
                problems.append(f"parcours abandonné à l'étape {seen} : {step['route']}")
                break
            time.sleep(0.8)
            name = re.sub(r"[^\w-]+", "-", step["route"]).strip("-") or "accueil"
            shot(f"{prefix}{seen:02d}-{name}")
            write_app_file("kinetic-autotest-ack.json", {"step": seen})
        if _lost[0] or not app_running():
            if _lost[0]:
                problems.append(f"émulateur de GitHub perdu au parcours {it + 1} (après l'étape "
                                f"{seen}/{STEPS}) : infrastructure, pas un arrêt de l'app")
                break
            cause = system_kill_cause()
            if cause:
                # Arrêt décidé par Android (pas un plantage de l'app) : le parcours est rejoué.
                print(f"  app arrêtée par le système : {cause}", flush=True)
                return "system-kill"
            problems.append(f"l'application s'est arrêtée pendant le parcours {it + 1} "
                            f"(dernière étape {seen}/{STEPS})")
            break
        time.sleep(0.3)
    else:
        problems.append(f"parcours incomplet : dernière étape {seen}/{STEPS}")

    if not _lost[0] and not app_running() and not any(
        "s'est arrêtée" in p for p in problems
    ):
        problems.append("l'application ne tourne plus à la fin du parcours (plantage ?)")

    # Vidéo : arrêt propre (SIGINT) pour que le fichier MP4 soit lisible, puis récupération.
    if rec is not None:
        adb("shell", "pkill", "-INT", "screenrecord", quiet=True)
        try:
            rec.wait(timeout=15)
        except subprocess.TimeoutExpired:
            rec.kill()
        time.sleep(1)
        adb("pull", video, f"{OUT}/parcours-{it + 1}.mp4", quiet=True, timeout=120)
        adb("shell", "rm", "-f", video, quiet=True)

    overload = check_crashes(it)
    print(f"parcours {it + 1} terminé en {time.time() - t0:.0f} s", flush=True)
    if overload:
        # Les constats de ce parcours viennent de la saturation : il est rejoué.
        del problems[first_problem:]
        return "system-kill"


def old_webview():
    """Version de la WebView si elle est trop ancienne pour l'app (moins de 92), sinon None."""
    m = re.search(r"Current WebView package.*?, (\d+)\.", adb("shell", "dumpsys", "webviewupdate"))
    return int(m.group(1)) if m and int(m.group(1)) < 92 else None


def brightness(pixel):
    """Luminance relative d'une couleur (WCAG 2.1)."""
    part = [c / 255 / 12.92 if c / 255 <= 0.03928 else ((c / 255 + 0.055) / 1.055) ** 2.4
            for c in pixel]
    return 0.2126 * part[0] + 0.7152 * part[1] + 0.0722 * part[2]


def contrast(raw, box):
    """Contraste d'un texte sur son fond, dans une capture brute (screencap sans -p) : couleur la plus
    courante du cadre contre la plus éloignée d'elle."""
    width, height = struct.unpack("<II", raw[:8])
    start = len(raw) - width * height * 4  # en-tête de 12 ou 16 octets selon la version d'Android
    seen = Counter()
    left, top, right, bottom = max(box[0], 0), max(box[1], 0), min(box[2], width), min(box[3], height)
    for y in range(top, bottom, 2):
        line = raw[start + (y * width + left) * 4 : start + (y * width + right) * 4]
        seen.update(line[i : i + 3] for i in range(0, len(line), 4))
    if not seen:
        return 1.0
    ground = brightness(seen.most_common(1)[0][0])
    return max((max(b, ground) + 0.05) / (min(b, ground) + 0.05) for b in map(brightness, seen))


def check_old_system(version):
    """WebView trop ancienne (apps/web/public/compat.js) : l'app dit quoi mettre à jour, et cela se
    lit (contraste d'au moins 4,5), en entier à l'écran, au texte normal et au plus grand."""
    print(f"WebView {version}, trop ancienne : le message d'aide est attendu", flush=True)
    for scale in (1.0, OLD_LARGE_TEXT):
        set_text_scale(scale)
        install_fresh()
        adb("shell", "am", "start", "-W", "-n", ACTIVITY, check=True)
        end, box = time.time() + 60, None
        while time.time() < end and not box:
            time.sleep(3)
            box = next((b for text, _, b in screen_items() if "Android System WebView" in text), None)
        time.sleep(1)
        shot("systeme-ancien" if scale == 1 else "systeme-ancien-grand-texte")
        if not box:
            problems.append(f"WebView {version}, texte ×{scale:g} : aucun message n'explique quoi "
                            "mettre à jour")
            continue
        raw = adb("exec-out", "screencap", binary=True)
        found = contrast(raw, box)
        width, height = struct.unpack("<II", raw[:8])
        print(f"message ×{scale:g} : contraste {found:.1f}, cadre {box}, écran {width}×{height}", flush=True)
        if found < 4.5:
            problems.append(f"WebView {version}, texte ×{scale:g} : message illisible (contraste "
                            f"{found:.1f})")
        if box[0] < 0 or box[1] < 0 or box[2] > width or box[3] > height:
            problems.append(f"WebView {version}, texte ×{scale:g} : message hors de l'écran {box}")


def main():
    os.makedirs(OUT, exist_ok=True)
    version = old_webview()
    if APK and version:
        check_old_system(version)
        return
    repeat = int(os.environ.get("KINETIC_REPEAT", "1")) if APK else 1
    for it in range(repeat):
        if _lost[0]:
            break
        if APK:
            print(f"--- installation neuve n° {it + 1}", flush=True)
            install_fresh()
        scale = LARGE_TEXT if repeat > 1 and it == repeat - 1 else 1.0
        if repeat > 1:
            set_text_scale(scale)
        if run_once(it, scale) == "system-kill":
            print(f"--- parcours {it + 1} rejoué (arrêt dû au système ou à la saturation)", flush=True)
            if APK:
                install_fresh()
            if run_once(it, scale) == "system-kill":
                problems.append(f"parcours {it + 1} : rejoué puis de nouveau interrompu par le système "
                                "(services Google Play ou émulateur saturé)")


try:
    main()
except Exception:  # pilote planté : c'est aussi un problème, et le rapport est quand même écrit
    traceback.print_exc()
    problems.append(f"pilote interrompu : {traceback.format_exc().strip().splitlines()[-1][:300]}")
finally:
    if not _lost[0]:
        set_text_scale(1)
    # Une seule lecture lente : machine de GitHub chargée, l'app a continué. Plusieurs : un défaut.
    if len(slow_reads) > 1:
        problems.append("stockage lent plusieurs fois : " + ", ".join(slow_reads))
    print("PROBLÈMES:", json.dumps(problems, ensure_ascii=False), flush=True)
    os.makedirs(OUT, exist_ok=True)
    with open(f"{OUT}/problems.json", "w", encoding="utf-8") as fh:
        json.dump(problems, fh, ensure_ascii=False, indent=2)

sys.exit(1 if problems else 0)
