"""Builds a signed release and publishes it on GitHub.

    python tools/release.py                    build only
    python tools/release.py --publish NOTES.md build, then create the GitHub release

The version comes from src-tauri/tauri.conf.json. Installed copies find the new
version through latest.json. The signing key lives outside the repository, in
~/.tauri/filedrop.key; without it, installed copies cannot be updated.
"""
import datetime, json, os, pathlib, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPO = "LostGate/filedrop"
HOME = pathlib.Path.home()
version = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))["version"]

# Keep local folder names out of the binary.
remap = {HOME / ".cargo": "cargo", HOME / ".rustup": "rustup", ROOT: "filedrop"}
flags = "\x1f".join(f"--remap-path-prefix={src}={name}" for src, name in remap.items())
env = {
    **os.environ,
    "CARGO_ENCODED_RUSTFLAGS": flags,
    "TAURI_SIGNING_PRIVATE_KEY": (HOME / ".tauri/filedrop.key").read_text().strip(),
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD": os.environ.get("TAURI_SIGNING_PRIVATE_KEY_PASSWORD", ""),
}
args = [a for a in sys.argv[1:] if a.startswith("{")]  # config overrides, for testing
if args:
    version = json.loads(args[0]).get("version", version)
subprocess.run(["npx", "tauri", "build", *(["--config", args[0]] if args else [])], cwd=ROOT, env=env, shell=os.name == "nt", check=True)

out = ROOT / "src-tauri/target/release/bundle/nsis"
setup = out / f"FileDrop_{version}_x64-setup.exe"
if HOME.name.encode() in (ROOT / "src-tauri/target/release/filedrop.exe").read_bytes():
    sys.exit("The binary still contains the local user name.")
latest = out / "latest.json"
latest.write_text(json.dumps({
    "version": version,
    "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "platforms": {"windows-x86_64": {
        "signature": pathlib.Path(f"{setup}.sig").read_text(),
        "url": f"https://github.com/{REPO}/releases/download/v{version}/{setup.name}",
    }},
}, indent=2), encoding="utf-8")
print("ready:", setup)

if "--publish" in sys.argv:
    notes = sys.argv[sys.argv.index("--publish") + 1]
    subprocess.run(["git", "tag", f"v{version}"], cwd=ROOT, check=True)
    subprocess.run(["git", "push", "origin", f"v{version}"], cwd=ROOT, check=True)
    subprocess.run(["gh", "release", "create", f"v{version}", str(setup), str(latest), "--repo", REPO,
                    "--title", f"FileDrop {version}", "--notes-file", notes, "--verify-tag"], cwd=ROOT, check=True)
