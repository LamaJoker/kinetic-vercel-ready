"""Parcourt Kinetic dans le simulateur iPhone et capture chaque écran.

Usage : python3 tests/ios/drive.py <UDID> <dossier de sortie> [App.app à réinstaller]
(KINETIC_REPEAT=n : n installations neuves de suite, la dernière avec le texte de
l'iPhone agrandi. À chaque écran, l'app dit quels textes on ne lit pas en entier.)

Aucun toucher ni lien : le script dépose un plan (kinetic-autotest.json) dans
le dossier Documents privé de l'application, qui charge la démonstration et
affiche chaque écran (voir apps/web/src/lib/autotest.ts). L'application écrit
l'étape en cours dans kinetic-autotest-step.json ; la capture suit chaque étape.
"""
import json
import re
import os
import subprocess
import sys
import time

UDID, OUT = sys.argv[1], sys.argv[2]
BUNDLE = "com.lamajoker.kinetic"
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
# Texte de l'iPhone (Réglages › Accessibilité) : « Accessibilité, grand », presque le double.
LARGE_TEXT = "accessibility-large"
problems = []
slow_reads = []


def run(*args, check=False):
    proc = subprocess.run(list(args), capture_output=True, text=True)
    if proc.returncode != 0:
        msg = f"{' '.join(args[:4])} : {proc.stderr.strip()[:200]}"
        if check:
            raise RuntimeError(msg)
        problems.append(msg)
    return proc.stdout


def shot(name):
    path = f"{OUT}/{name}.png"
    run("xcrun", "simctl", "io", UDID, "screenshot", path)
    print("capture", path, flush=True)


def set_text_size(size):
    """Taille du texte de l'iPhone ; un simulateur trop ancien ne sait pas la changer."""
    proc = subprocess.run(["xcrun", "simctl", "ui", UDID, "content_size", size],
                          capture_output=True, text=True)
    print(f"texte de l'iPhone : {size}", proc.stderr.strip()[:200], flush=True)
    return proc.returncode == 0


def run_once(it, large=False):
    global problems
    docs = os.path.join(run("xcrun", "simctl", "get_app_container", UDID, BUNDLE, "data", check=True).strip(), "Documents")
    os.makedirs(docs, exist_ok=True)
    step_file = os.path.join(docs, "kinetic-autotest-step.json")
    ack_file = os.path.join(docs, "kinetic-autotest-ack.json")
    with open(os.path.join(docs, "kinetic-autotest.json"), "w") as fh:
        json.dump({"demo": True, "routes": ROUTES, "stepMs": 1500}, fh)

    t0 = time.time()
    run("xcrun", "simctl", "launch", UDID, BUNDLE, check=True)
    time.sleep(3)
    shot(f"{it}-00-demarrage-3s" if it else "00-demarrage-3s")

    seen = 0
    scanner_seen = []
    # Démarrage à froid (première installation, Mac Intel de GitHub : jusqu'à ~270 s avant
    # le premier écran) : 300 s pour le premier écran, puis 480 s pour le parcours.
    start_deadline = time.time() + 300
    deadline = start_deadline + 480
    while time.time() < deadline and (seen or time.time() < start_deadline):
        try:
            with open(step_file) as fh:
                step = json.load(fh)
        except (OSError, ValueError):
            step = None
        if step and step["step"] != seen:
            seen = step["step"]
            if seen == 1:
                deadline = min(deadline, time.time() + 480)
                print(f"premier écran de démo affiché après {time.time() - t0:.1f} s", flush=True)
                try:
                    with open(os.path.join(docs, "kinetic-autotest-demo.json")) as fh:
                        print("chargement de la démo :", fh.read(), flush=True)
                except OSError:
                    print("chargement de la démo : pas de compte rendu", flush=True)
            print(f"étape {seen} {step['route']} : {json.dumps(step.get('diag'), ensure_ascii=False)}", flush=True)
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
            for text in diag.get("illisible") or []:
                problems.append(f"{step['route']}{', texte agrandi' if large else ''} : {text}")
            base = float(diag.get("base") or 0)
            if (base <= 20) if large else (base != 16):
                problems.append(f"{step['route']} : texte de {base:g} px, la taille de l'iPhone "
                                "n'est pas suivie")
            # Scanner de codes-barres (plugin natif KineticBarcode) : doit répondre,
            # « enregistré (caméra absente) » dans le simulateur.
            if "scanner" in diag:
                scanner_seen.append(str(diag["scanner"]))
            if diag.get("reloads"):
                print(f"  rechargements pendant le parcours : {diag['reloads']} (auto il y a {diag.get('rechargementAuto')} ms)", flush=True)
            if step["route"] == "fin":
                # Photo de profil et fiche d'exercice en 3D : préparées par la vue web de l'iPhone.
                print(f"photo de profil : {diag.get('photo')}", flush=True)
                print(f"mannequin 3D : {diag.get('mannequin')}", flush=True)
                # Une page écartée par l'app (parsePlan) décale la dernière étape.
                if seen != STEPS + 1:
                    problems.append(f"{STEPS + 1 - seen} page(s) du parcours jamais ouverte(s)")
                if not str(diag.get("photo")).startswith("gardée"):
                    problems.append(f"photo de profil : {diag.get('photo')}")
                if not str(diag.get("mannequin")).startswith("dessiné"):
                    problems.append(f"mannequin 3D non dessiné : {diag.get('mannequin')}")
                break
            time.sleep(0.8)
            name = re.sub(r"[^\w-]+", "-", step["route"]).strip("-") or "accueil"
            shot(f"{it}-{seen:02d}-{name}" if it else f"{seen:02d}-{name}")
            with open(ack_file, "w") as fh:
                json.dump({"step": seen}, fh)
        time.sleep(0.3)
    else:
        problems.append(f"parcours incomplet : dernière étape {seen}/{STEPS}")

    if not scanner_seen:
        problems.append("scanner de codes-barres : aucun diagnostic reçu (plugin KineticBarcode)")
    elif not scanner_seen[-1].startswith("enregistré"):
        problems.append(f"scanner de codes-barres non enregistré : {scanner_seen[-1][:200]}")
    else:
        print(f"scanner de codes-barres : {scanner_seen[-1]}", flush=True)

    alive = run("xcrun", "simctl", "spawn", UDID, "launchctl", "list")
    if BUNDLE not in alive:
        problems.append("l'application ne tourne plus à la fin du parcours (plantage ?)")

    print(f"parcours {it + 1} complet en {time.time() - t0:.0f} s", flush=True)


APP = sys.argv[3] if len(sys.argv) > 3 else None
REPEAT = int(os.environ.get("KINETIC_REPEAT", "1")) if APP else 1
for it in range(REPEAT):
    if it > 0:
        print(f"--- installation neuve n° {it + 1}", flush=True)
        run("xcrun", "simctl", "terminate", UDID, BUNDLE)
        run("xcrun", "simctl", "uninstall", UDID, BUNDLE, check=True)
        run("xcrun", "simctl", "install", UDID, APP, check=True)
    run_once(it, large=REPEAT > 1 and it == REPEAT - 1 and set_text_size(LARGE_TEXT))
if REPEAT > 1:
    set_text_size("large")  # la taille d'origine

# Une seule lecture lente : machine de GitHub chargée, l'app a continué. Plusieurs : un défaut.
if len(slow_reads) > 1:
    problems.append("stockage lent plusieurs fois : " + ", ".join(slow_reads))
print("PROBLÈMES:", json.dumps(problems, ensure_ascii=False), flush=True)
with open(f"{OUT}/problems.json", "w") as fh:
    json.dump(problems, fh, ensure_ascii=False, indent=2)
