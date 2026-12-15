"""Make the meme sound clips for the game from the family's audio files.

Each clip is trimmed (silence at the ends, or a chosen start/end), levelled to the same
loudness, made mono and small, and written to assets/sounds/KEY.mp3 with no metadata.
js/clips.js lists them so the game knows which are for winners and which for losers.

    python3 tools/build_sounds.py /folder/with/the/original/mp3s

Needs ffmpeg. The originals are matched by the number at the start of their file name.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

# key, number at the start of the original file name, who hears it, label, cut (start, end) in seconds or None
CLIPS = [
    ("amostradinho", "01", "win", "Eu gosto assim, amostradinho", None),
    ("ze-da-manga", "03", "win", "Zé da Manga", None),
    ("vou-nada", "02", "lose", "Vou nada!", None),
    ("vozes", "05", "lose", "Vozes da minha cabeça", (0.0, 3.6)),
    ("nao-consegue", "06", "lose", "Não consegue, né?", None),
]
TARGET_MEAN_DB = -20.0  # average loudness of every clip
PEAK_LIMIT = 0.79       # about -2 dB


def mean_volume(path, filters):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", filters + ",volumedetect",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.search(r"mean_volume: (-?[\d.]+) dB", out).group(1))


def main(src_dir):
    src = Path(src_dir)
    root = Path(__file__).resolve().parent.parent
    out_dir = root / "assets" / "sounds"
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for key, num, kind, label, cut in CLIPS:
        found = [p for p in src.iterdir() if re.match(rf"(.*-)?{num}_", p.name) and p.suffix.lower() in (".mp3", ".wav", ".m4a")]
        if len(found) != 1:
            sys.exit(f"{key}: expected one file starting with {num}_ in {src}, found {[p.name for p in found]}")
        trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02," \
               "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse"
        if cut:
            a, b = cut
            trim = f"atrim={a}:{b},asetpts=PTS-STARTPTS,afade=t=out:st={b - a - 0.35}:d=0.35," + trim
        gain = TARGET_MEAN_DB - mean_volume(found[0], "aformat=channel_layouts=mono," + trim)
        filters = f"aformat=channel_layouts=mono,{trim},volume={gain:.2f}dB,alimiter=limit={PEAK_LIMIT}:level=false"
        dest = out_dir / f"{key}.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(found[0]), "-af", filters, "-ac", "1", "-ar", "32000",
                        "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1", "-id3v2_version", "0", str(dest)], check=True)
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dest)],
                                   capture_output=True, text=True).stdout)
        manifest[key] = {"file": f"assets/sounds/{key}.mp3", "kind": kind, "label": label}
        print(f"{key:14} {kind:5} {dur:4.1f}s {dest.stat().st_size // 1024:3d} KB  gain {gain:+.1f} dB  <- {found[0].name}")
    (root / "js" / "clips.js").write_text(
        "// Made by tools/build_sounds.py: the family's meme sound clips (who hears them, and their name).\n"
        f"export const CLIPS = {json.dumps(manifest, ensure_ascii=False, indent=2)};\n")


if __name__ == "__main__":
    main(sys.argv[1])
