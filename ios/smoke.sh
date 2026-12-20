#!/bin/bash
# Exercise playback on clean devices without touching a developer's simulators.
set -euo pipefail
cd "$(dirname "$0")"
bash build.sh simulator

python3 - <<'PY'
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import time

app = Path("out/simulator/iSonexo.app").resolve()
bundle = plistlib.loads((app / "Info.plist").read_bytes())["CFBundleIdentifier"]
screenshots = Path("out/screenshots").resolve()
screenshots.mkdir(parents=True, exist_ok=True)


def simctl(*args, timeout=60):
    return subprocess.check_output(["xcrun", "simctl", *args], timeout=timeout, text=True).strip()


def version(runtime):
    return tuple(map(int, runtime["version"].split(".")))


runtimes = json.loads(simctl("list", "runtimes", "--json"))["runtimes"]
runtimes = sorted((r for r in runtimes if r["isAvailable"] and r["name"].startswith("iOS ")
                   and 16 <= version(r)[0] < 27), key=version)


def select_device(family, preferred):
    for runtime in runtimes:
        choices = [d for d in runtime["supportedDeviceTypes"] if d["name"].startswith(family)]
        if choices:
            for name in preferred:
                for device in choices:
                    if device["name"] == name:
                        return runtime, device
            return runtime, choices[0]
    raise RuntimeError(f"No compatible {family} runtime installed in Xcode")


def smoke(family, preferred):
    runtime, device = select_device(family, preferred)
    print(f'Testing {device["name"]} on {runtime["name"]}', flush=True)
    udid = simctl("create", f"iSonexo-{family}", device["identifier"], runtime["identifier"])
    screenshot = screenshots / f"{family}.png"
    log = screenshots / f"{family}.log"
    try:
        simctl("boot", udid, timeout=100)
        try:
            simctl("bootstatus", udid, timeout=300)
        except subprocess.TimeoutExpired:
            print("Boot check timed out. Testing installation directly.", flush=True)
        simctl("install", udid, app,timeout=120)
        data = Path(simctl("get_app_container", udid, bundle, "data"))
        result = data / "Documents" / "SmokePassed.txt"
        launch = simctl("launch", f"--stderr={log}", udid, bundle, "-iSonexoSmoke", timeout=120)
        pid = int(launch.rsplit(":", 1)[1])
        for _ in range(300):
            os.kill(pid, 0)
            if (data / "Documents" / "Playing.txt").is_file():
                break
            time.sleep(0.2)
        else:
            raise RuntimeError("iSonexo did not start the first audio item")
        # Force a real app switch. The Rust simulator build checks
        # UIApplicationStateBackground at BOTH AVPlayer end notifications.
        # Give the on-device Settings link time to open. Only intervene if
        # UIKit did not deliver the didEnterBackground lifecycle notification.
        for _ in range(25):
            if (data / "Documents" / "Background.txt").is_file():
                break
            time.sleep(1)
        else:
            print("Retrying the app switch from the simulator host",flush=True)
            try:
                simctl("launch", udid, "com.apple.Preferences", timeout=100)
            except subprocess.TimeoutExpired:
                print("Checking app lifecycle after simulator command timeout",flush=True)
        for _ in range(180):
            time.sleep(1)
            os.kill(pid, 0)  # Signal zero checks that this launch is still alive.
            if result.is_file():
                break
        if not result.is_file():
            raise RuntimeError("Timed out waiting for both AVPlayer end events in the background")
        print(f"{family} audio passed: {result.read_text().strip()}", flush=True)
        foreground = simctl("launch", udid, bundle,timeout=150)
        if int(foreground.rsplit(":", 1)[1]) != pid:
            raise RuntimeError("iSonexo was relaunched after background playback")
        for _ in range(65):
            os.kill(pid,0)
            if (data / "Documents" / "Screens.ok").is_file():
                break
            time.sleep(1)
        else:
            raise RuntimeError("Native sheets did not pass launch checks")
        for panel in (data / "Documents").glob("Panel-*.png"):
            shutil.copyfile(panel, screenshots / f"{family}-{panel.name}")
        print("Verified screens:",(data/"Documents"/"Screens.ok").read_text(),flush=True)
        time.sleep(2)
        os.kill(pid, 0)
        print(f"{family} returned with the original process",flush=True)
        try:
            simctl("io", udid, "screenshot", screenshot, timeout=120)
        except (subprocess.TimeoutExpired, subprocess.CalledProcessError) as error:
            print(f"::warning::Optional display capture failed: {error}",flush=True)
        os.kill(pid, 0)
    except Exception:
        try:
            simctl("io", udid, "screenshot", screenshots / f"{family}-failure.png", timeout=15)
        except Exception:
            pass
        for report in sorted((Path.home()/"Library/Logs/DiagnosticReports").glob("iSonexo*.ips"))[-1:]:
            snippet=report.read_text(errors="replace")
            (screenshots/f"{family}-crash.ips").write_text(snippet)
            print(snippet[:2300],file=sys.stderr)
        if log.exists():
            print(log.read_text(errors="replace")[-4000:], file=sys.stderr)
        raise
    finally:
        for action in ("shutdown", "delete"):
            subprocess.run(["xcrun", "simctl", action, udid], timeout=60, check=False)


failed = False
for family, preferred in [
    ("iPhone", ["iPhone 17 Pro", "iPhone 16 Pro", "iPhone 15 Pro", "iPhone 14 Pro"]),
    ("iPad", ["iPad Pro 11-inch (M5)", "iPad Pro 11-inch (M4)", "iPad Air 11-inch (M2)"]),
]:
    if os.getenv("DEVICE_FAMILY",family) != family:
        continue
    try:
        smoke(family, preferred)
    except Exception as error:
        failed = True
        print(f"{family} smoke test failed: {error}", file=sys.stderr)
sys.exit(int(failed))
PY
