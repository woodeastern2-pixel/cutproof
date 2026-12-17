#!/usr/bin/env python3
"""Build the demo-video timeline (scene offsets + sentence-level subtitle cues).

Sentence timings inside a scene are estimated by each sentence's share of the
scene's word count, over the measured narration length. Good enough for a
steady TTS read, and exact scene boundaries keep every action in sync.
"""
import json
import re
import subprocess
from pathlib import Path

VIDEO = Path(__file__).resolve().parent
PADS = {"intro": 0.0, "s1": 1.39, "s2": 1.42, "s3": 1.24, "s4": 1.50, "s5": 5.35}
LEAD_IN = 5.0  # intro card length before scene 1


def duration(path: Path) -> float:
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "csv=p=0", str(path),
    ]).decode().strip()
    return round(float(out), 3)


def sentences(path: Path) -> list[str]:
    text = " ".join(path.read_text(encoding="utf-8").split())
    parts = re.split(r"(?<=[.!?])\s+", text)
    return [p.strip() for p in parts if p.strip()]


def words(text: str) -> int:
    return len([w for w in re.split(r"\s+", text) if w])


scenes = []
cursor = 0.0

intro = {"id": "intro", "start": 0.0, "dur": LEAD_IN}
scenes.append(intro)
cursor = LEAD_IN

for idx in range(1, 6):
    sid = f"s{i}" if False else f"s{idx}"
    mp3 = VIDEO / f"vo{idx}.mp3"
    dur = duration(mp3)
    total = round(dur + PADS[sid], 3)
    lines = sentences(VIDEO / f"narration-{idx}.txt")
    counts = [words(l) for l in lines]
    total_words = sum(counts)
    t = cursor
    cues = []
    for line, count in zip(lines, counts):
        span = round(dur * count / total_words, 3)
        cues.append({"text": line, "start": round(t, 3), "end": round(t + span, 3)})
        t += span
    scenes.append({
        "id": sid,
        "start": round(cursor, 3),
        "dur": total,
        "vo": f"vo{idx}.mp3",
        "vo_dur": dur,
        "lines": cues,
    })
    cursor = round(cursor + total, 3)

timeline = {"scenes": scenes, "total": cursor}
(VIDEO / "timeline.json").write_text(json.dumps(timeline, indent=2), encoding="utf-8")

for s in scenes:
    print(f'{s["id"]:6} start={s["start"]:7.2f} dur={s["dur"]:6.2f}')
    for c in s.get("lines", []):
        print(f'    {c["start"]:7.2f}-{c["end"]:7.2f}  {c["text"][:70]}')
print("TOTAL", cursor, f'= {int(cursor // 60)}:{cursor % 60:04.1f}')
