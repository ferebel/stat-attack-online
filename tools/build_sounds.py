"""Make the meme sound clips for the game from the family's two meme packs.

    python3 tools/build_sounds.py /folder/with/memes /folder/with/meme-sound-effects

The Brazilian memes are named like "07 - Olha o Macaco.mp3" and the sound effects like
"07_sound-effect.mp3": a clip is found by its pack and the number at the start of its name.
Each clip is cut (a chosen start/end, then the silence at the ends), levelled to the same
loudness, made mono and small, and written to assets/sounds/KEY.mp3 with no metadata.

js/clips.js lists the clips and, for every moment of the game, which clips can play then and
how well each one fits (3 = perfect, 2 = good, 1 = now and then). The game shuffles them so
every clip of a moment comes up before any of them repeats, the best ones more often.

Needs ffmpeg.
"""
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

# the moments of the game, in the order the sound board shows them
MOMENTS = ["start", "join", "turn", "win", "lose", "draw", "joker", "memeIntro",
           "forninho", "sextou", "calc", "paveLaugh", "paveFlop", "gameWin", "gameLose"]

# key, pack ("br" memes, "fx" sound effects), number, cut (start, end) or None, label, label in Portuguese or None, moments
CLIPS = [
    # --- the Brazilian memes ---
    ("amostradinho", "br", "01", None, "Eu gosto assim, amostradinho", None, "win:3 sextou:1 gameWin:1"),
    ("vou-nada", "br", "02", None, "Vou nada!", None, "lose:3 forninho:1"),
    ("ze-da-manga", "br", "03", None, "Zé da Manga", None, "win:2"),
    ("vozes", "br", "05", (0.0, 3.6), "Vozes da minha cabeça", None, "lose:2 memeIntro:1"),
    ("nao-consegue", "br", "06", None, "Não consegue, né?", None, "lose:3 gameLose:2"),
    ("olha-o-macaco", "br", "07", (0.0, 4.8), "Olha o macaco!", None, "joker:3 memeIntro:2"),
    ("ele-nao-vai", "br", "08", None, "Ele não vai não!", None, "draw:3 lose:1"),
    ("maldito-homem", "br", "09", (0.3, 5.5), "Maldito homem que acredita no homem", None, "lose:3"),
    ("acabou", "br", "10", (0.0, 6.5), "Acabou! (Galvão Bueno)", None, "gameWin:3 gameLose:1"),
    ("eu-quero", "br", "12", None, "Eu quero, eu posso", None, "turn:2 start:2 win:1"),
    ("nossa", "br", "13", None, "Nossa! (Seu Madruga)", None, "draw:2 joker:2 win:1"),
    ("xuxa", "br", "15", None, "Que show da Xuxa é esse?", None, "memeIntro:3 sextou:3"),
    ("dilera-macaco", "br", "18", None, "Macaco! (Dilera)", None, "lose:1"),
    ("machista", "br", "25", None, "Machista!", None, "lose:2"),
    ("bicho-bom", "br", "26", None, "O bicho é bom mesmo", None, "win:3 gameWin:2"),
    ("risadinha", "br", "27", None, "Risadinha de ladrão", None, "joker:2 win:2 paveLaugh:2"),
    ("oruam", "br", "28", None, "Ahn! (Oruam)", None, "win:2 sextou:2 start:1"),
    ("bandido", "br", "29", (0.0, 6.0), "Bandido, miserável, ladrão, assaltante!", None, "forninho:3 lose:2"),
    ("parou", "br", "30", (0.4, 6.7), "Parooou! (Round 6)", None, "draw:3 memeIntro:1"),
    # --- the sound effects ---
    ("oh", "fx", "01", None, "Oh!", None, "joker:2 join:1 draw:1"),
    ("legitness", "fx", "02", None, "That was legitness", None, "win:3"),
    ("okay", "fx", "03", None, "Okay", None, "turn:2 draw:1 calc:1 paveFlop:1"),
    ("tv-theme", "fx", "04", None, "TV theme", "Tema de TV", "calc:2 draw:1 sextou:1"),
    ("oh-my-god", "fx", "05", None, "Oh my God!", None, "win:3"),
    ("goat", "fx", "06", None, "Screaming goat", "Bode gritando", "lose:3 forninho:2"),
    ("wow", "fx", "07", None, "Wow!", None, "win:3 joker:1 gameWin:1"),
    ("who-are-you", "fx", "08", (0.0, 4.6), "Wait a minute… who are you?", "Peraí… quem é você?", "join:3 joker:3"),
    ("sheesh", "fx", "09", (0.0, 4.3), "Sheeesh!", None, "win:3 gameWin:2"),
    ("fbi", "fx", "10", None, "FBI, open up!", None, "memeIntro:3 joker:2 join:1"),
    ("dramatic", "fx", "11", (5.0, 11.0), "Dramatic boom", "Suspense e bum", "start:2 memeIntro:2"),
    ("moments-later", "fx", "12", (6.8, 8.8), "A few moments later", None, "calc:3"),
    ("beeps", "fx", "13", None, "Beeps", "Bipes", "calc:3"),
    ("bruh", "fx", "14", (11.6, 13.6), "Bruh, look at this dude", None, "lose:3 paveFlop:2"),
    ("oh-no", "fx", "15", (0.0, 1.85), "Oh, oh, oh, oh!", None, "lose:2 joker:1 forninho:1 gameLose:1"),
    ("evil-laugh", "fx", "15", (8.5, 12.8), "Evil laugh", "Risada malvada", "joker:2 win:1 paveLaugh:1"),
    ("no-god", "fx", "16", (0.0, 5.5), "No, God, please, no!", None, "gameLose:3 lose:2"),
    ("sad-music", "fx", "17", (0.0, 7.0), "Sad music", "Música triste", "gameLose:3 lose:1"),
    ("crowd", "fx", "18", (0.0, 5.2), "Crowd cheering", "Torcida", "gameWin:3 win:1 start:1 sextou:1"),
    ("do-it", "fx", "19", None, "Do it!", None, "turn:3"),
    ("just-do-it", "fx", "20", None, "Just do it!", None, "turn:3"),
    ("pretty-good", "fx", "21", (0.0, 3.9), "Hello there… that's pretty good", None, "join:2 win:2"),
    ("two-hours", "fx", "22", None, "Two hours later", None, "calc:3"),
    ("his-name", "fx", "23", (0.0, 5.2), "And his name is…", None, "start:3 join:2 gameWin:1"),
    ("nice", "fx", "24", (2.9, 7.6), "Nice!", None, "win:2"),
    ("why-running", "fx", "25", None, "Why are you running?", None, "forninho:3 lose:2"),
    ("drum-roll", "fx", "26", None, "Drum roll", "Rufar de tambores", "joker:3 memeIntro:2 start:1"),
    ("alarm", "fx", "27", None, "Alarm", "Alarme", "turn:1 memeIntro:1"),
    ("burp", "fx", "28", None, "Burp", "Arroto", "lose:2 paveFlop:1"),
    ("easy", "fx", "29", None, "Easy!", None, "win:3 gameWin:1"),
    ("serious", "fx", "30", (7.8, 10.3), "Are you serious?", None, "lose:2 draw:2 paveFlop:1"),
    ("explosion", "fx", "31", None, "Explosion", "Explosão", "joker:1 win:1 forninho:1"),
    ("mission-failed", "fx", "32", None, "Mission failed", None, "lose:3 gameLose:3"),
    ("fatality", "fx", "33", None, "Fatality!", None, "win:2 gameWin:2"),
    ("laugh-track", "fx", "34", (0.0, 4.5), "Laugh track", "Risadas da plateia", "paveLaugh:3 lose:1"),
    ("dun-dun", "fx", "35", (0.0, 5.6), "Dun dun!", None, "memeIntro:2 joker:1 lose:1"),
    ("scratch", "fx", "36", None, "Record scratch", "Disco arranhado", "draw:3 lose:1"),
    ("dj-scratch", "fx", "37", None, "DJ scratch", "Scratch de DJ", "start:2 sextou:2 win:1"),
    ("bam", "fx", "38", None, "Bam!", None, "joker:1 win:1"),
    ("say-what", "fx", "39", None, "Say what? Tasty!", None, "win:2 draw:1"),
    ("tick-tock", "fx", "40", None, "Tick-tock", "Tique-taque", "calc:3"),
    ("falcon-punch", "fx", "41", None, "Falcon punch!", None, "win:2"),
    ("crickets", "fx", "42", (1.4, 5.5), "Crickets", "Grilos", "paveFlop:3 draw:1"),
    ("sting", "fx", "43", None, "Music sting", "Vinheta", "turn:2 memeIntro:1"),
    ("drum-crash", "fx", "44", (0.0, 2.1), "Drum roll and crash", "Tambores e prato", "joker:2 memeIntro:2 start:1"),
    ("sorry-bro", "fx", "45", None, "Sorry, bro", None, "lose:3 gameLose:1"),
    ("shots-fired", "fx", "46", None, "Shots fired!", None, "win:2 joker:1"),
]
TARGET_MEAN_DB = -20.0  # average loudness of every clip
PEAK_LIMIT = 0.79       # about -2 dB
TRIM = ("silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,"
        "areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse")


def mean_volume(path, filters):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", filters + ",volumedetect",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    return float(re.search(r"mean_volume: (-?[\d.]+) dB", out).group(1))


def find(folders, pack, num):
    sep = r" - " if pack == "br" else r"_"
    found = [p for folder in folders for p in folder.iterdir()
             if re.match(rf"{num}{sep}", unicodedata.normalize("NFC", p.name)) and p.suffix.lower() in (".mp3", ".wav", ".m4a")]
    if len(found) != 1:
        sys.exit(f"pack {pack} number {num}: expected one file, found {[p.name for p in found]}")
    return found[0]


def main(folders):
    folders = [Path(f) for f in folders]
    root = Path(__file__).resolve().parent.parent
    out_dir = root / "assets" / "sounds"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.mp3"):
        old.unlink()
    clips, moments = {}, {m: {} for m in MOMENTS}
    for key, pack, num, cut, label, label_pt, fits in CLIPS:
        src = find(folders, pack, num)
        trim = TRIM
        if cut:
            a, b = cut
            fade = min(0.3, (b - a) / 4)
            trim = f"atrim={a}:{b},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={b - a - fade}:d={fade}," + trim
        gain = TARGET_MEAN_DB - mean_volume(src, "aformat=channel_layouts=mono," + trim)
        filters = f"aformat=channel_layouts=mono,{trim},volume={gain:.2f}dB,alimiter=limit={PEAK_LIMIT}:level=false"
        dest = out_dir / f"{key}.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", filters, "-ac", "1", "-ar", "32000",
                        "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1", "-id3v2_version", "0", str(dest)], check=True)
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(dest)],
                                   capture_output=True, text=True).stdout)
        clips[key] = {"file": f"assets/sounds/{key}.mp3", "label": label, **({"labelPt": label_pt} if label_pt else {}),
                      "br": pack == "br", "dur": round(dur, 1)}
        for fit in fits.split():
            moment, weight = fit.split(":")
            if moment not in moments:
                sys.exit(f"{key}: unknown moment {moment}")
            moments[moment][key] = int(weight)
        print(f"{key:15} {dur:4.1f}s {dest.stat().st_size // 1024:3d} KB  gain {gain:+5.1f} dB  {fits:34} <- {src.name}")
    total = sum((out_dir / f"{k}.mp3").stat().st_size for k in clips)
    print(f"{len(clips)} clips, {total // 1024} KB; clips per moment:", {m: len(v) for m, v in moments.items()})
    (root / "js" / "clips.js").write_text(
        "// Made by tools/build_sounds.py: the meme sound clips, and which of them can play at each moment\n"
        "// of the game with how well they fit (3 = perfect, 2 = good, 1 = now and then).\n"
        f"export const CLIPS = {json.dumps(clips, ensure_ascii=False, indent=2)};\n\n"
        f"export const MOMENTS = {json.dumps(moments, ensure_ascii=False, indent=2)};\n")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
