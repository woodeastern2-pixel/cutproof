#!/usr/bin/env python3
"""Assemble the CutProof demo video.

partA.webm / partB.webm  ->  trims  ->  concat  ->  subtitle overlays  ->  mp4
Audio: the five narration clips placed on the timeline plus a quiet music bed.

usage: python3 assemble.py <rec_dir> <output.mp4>
"""
import json
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

VIDEO = Path(__file__).resolve().parent
REC = Path(sys.argv[1])
OUT = Path(sys.argv[2])

FPS = 25
W, H = 1920, 1080
SUB_DIR = REC / "subs"
SUB_DIR.mkdir(parents=True, exist_ok=True)

timeline = json.loads((VIDEO / "timeline.json").read_text())
total = timeline["total"]
scenes = {s["id"]: s for s in timeline["scenes"]}

report_a = json.loads((REC / "partA" / "partA-report.json").read_text())
report_b = json.loads((REC / "partB" / "partB-report.json").read_text())


def probe_duration(path: Path) -> float:
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "csv=p=0", str(path),
    ]).decode().strip()
    return float(out)


def find_webm(part: str) -> Path:
    files = sorted((REC / part).glob("*.webm")) if (REC / part).exists() else []
    if not files:
        files = sorted(p for p in REC.glob("*.webm"))
    return files[0]


def first_frame_below(webm: Path, threshold: float, skip: float = 0.0) -> float:
    """Time of the first frame whose average luma drops below a threshold."""
    return first_frame(webm, threshold, skip, above=False)


def first_frame_above(webm: Path, threshold: float, skip: float = 0.0) -> float:
    """Time of the first frame whose average luma rises above a threshold."""
    return first_frame(webm, threshold, skip, above=True)


def first_frame(webm: Path, threshold: float, skip: float, above: bool) -> float:
    out = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(webm), "-vf", "signalstats,metadata=print:file=-",
         "-an", "-f", "null", "-"],
        capture_output=True, text=True,
    )
    cur = None
    for line in (out.stdout + out.stderr).splitlines():
        m = re.search(r"pts_time:([\d.]+)", line)
        if m:
            cur = float(m.group(1))
            continue
        m = re.search(r"lavfi\.signalstats\.YAVG=([\d.]+)", line)
        if m and cur is not None and cur >= skip:
            value = float(m.group(1))
            if (value > threshold) if above else (value < threshold):
                return cur
    return 0.0


webm_a = next((REC / "partA").glob("*.webm"))
webm_b = next((REC / "partB").glob("*.webm"))
webm_c = next((REC / "outro").glob("*.webm"))
dur_a = probe_duration(webm_a)
dur_b = probe_duration(webm_b)
lead_a = first_frame_below(webm_a, 100)
# part B opens on a dark pre-roll page; the first bright frame is the proof page painting.
# A further 1.0 s is trimmed because the browser work in scene 4 (typing, downloads,
# the sign-off round trip) runs slightly behind the narration and the cut lands better
# with the tail pulled forward.
lead_b = first_frame_above(webm_b, 200, skip=0.6) + 3.0
lead_c = first_frame_below(webm_c, 100)
OUTRO_START = 123.2
len_a = scenes["s4"]["start"]
len_b = OUTRO_START - len_a
len_c = total - OUTRO_START
print(f"partA {dur_a:.2f}s lead {lead_a:.2f} -> {len_a:.2f}s")
print(f"partB {dur_b:.2f}s lead {lead_b:.2f} -> {len_b:.2f}s")
print(f"outro lead {lead_c:.2f} -> {len_c:.2f}s")

# ---------------------------------------------------------------- subtitles
FONT_REG = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
FONT_SIZE = 40
LINE_H = 52
MAX_W = 1460
PAD_X, PAD_Y = 30, 18
BOTTOM_MARGIN = 76
# The closing card keeps its own footer line at the very bottom, so scene 5's
# subtitles are lifted to sit in the empty band above it instead of covering it.
SUB_LIFT = {"s5": 70}


def wrap(text: str, font) -> list[str]:
    words = text.split()
    lines, cur = [], ""
    for word in words:
        trial = f"{cur} {word}".strip()
        if font.getlength(trial) <= MAX_W or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


overlays = []
for sid in ["s1", "s2", "s3", "s4", "s5"]:
    for idx, cue in enumerate(scenes[sid]["lines"]):
        font = ImageFont.truetype(FONT_REG, FONT_SIZE)
        lines = wrap(cue["text"], font)
        widths = [font.getlength(line) for line in lines]
        box_w = int(max(widths)) + PAD_X * 2
        box_h = LINE_H * len(lines) + PAD_Y * 2
        img = Image.new("RGBA", (box_w, box_h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)
        draw.rounded_rectangle([0, 0, box_w - 1, box_h - 1], radius=18, fill=(8, 10, 12, 196))
        for i, line in enumerate(lines):
            draw.text((PAD_X, PAD_Y + i * LINE_H + (LINE_H - FONT_SIZE) / 2 - 6), line,
                      font=font, fill=(244, 245, 240, 255))
        path = SUB_DIR / f"{sid}-{idx:02d}.png"
        img.save(path)
        x = (W - box_w) // 2
        y = H - BOTTOM_MARGIN - box_h - SUB_LIFT.get(sid, 0)
        overlays.append({
            "path": path,
            "x": x,
            "y": y,
            "start": cue["start"],
            "end": min(cue["end"], total),
        })

print(f"{len(overlays)} subtitle overlays")

# ---------------------------------------------------------------- audio
vo = [VIDEO / f"vo{i}.mp3" for i in range(1, 6)]
vo_starts = [scenes[f"s{i}"]["start"] for i in range(1, 6)]
inputs = [str(p) for p in vo] + [str(VIDEO / "bed.mp3")]
filters = []
for i, start in enumerate(vo_starts):
    ms = int(round(start * 1000))
    filters.append(
        f"[{i}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
        f"adelay={ms}|{ms},volume=1.0[v{i}]"
    )
bed_idx = len(vo)
# The bed is shorter than the piece, so it is faded out over its own last four
# seconds instead of stopping dead under the closing narration.
bed_dur = probe_duration(VIDEO / "bed.mp3")
bed_fade = min(total - 4, bed_dur - 4)
filters.append(
    f"[{bed_idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
    f"atrim=0:{total:.3f},volume=0.15,afade=t=in:st=0:d=2.5,"
    f"afade=t=out:st={bed_fade:.3f}:d=4[bed]"
)
mix_inputs = "".join(f"[v{i}]" for i in range(len(vo))) + "[bed]"
filters.append(f"{mix_inputs}amix=inputs={len(vo) + 1}:duration=longest:dropout_transition=0:normalize=0[mix]")
filters.append(f"[mix]alimiter=limit=0.95,atrim=0:{total:.3f}[aout]")
mix_path = REC / "mix.wav"
audio_cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
for p in inputs:
    audio_cmd += ["-i", p]
audio_cmd += [
    "-filter_complex", ";".join(filters),
    "-map", "[aout]", "-c:a", "pcm_s16le", "-ar", "48000",
    str(mix_path),
]
print("building audio mix")
subprocess.run(audio_cmd, check=True)

# Two-pass loudnorm: the linear mode keeps narration dynamics and, unlike the
# single-pass dynamic mode, does not pump up the quiet music bed between lines.
probe = subprocess.run(
    ["ffmpeg", "-hide_banner", "-i", str(mix_path),
     "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
    capture_output=True, text=True,
)
blob = probe.stderr[probe.stderr.rfind("{"):]
blob = blob[: blob.rfind("}") + 1]
m = json.loads(blob)
print("measured", {k: m[k] for k in ("input_i", "input_tp", "input_lra", "input_thresh")})
subprocess.run([
    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(mix_path),
    "-af",
    f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}"
    f":measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}"
    f":offset={m['target_offset']}:linear=true,apad=whole_dur={total:.3f}",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    str(REC / "audio.m4a"),
], check=True)

# ---------------------------------------------------------------- video
# part A: straight cut; part B: 1.25x crop-zoom so the certificate page reads
# at full size (its document column sits well inside the 1920 frame).
video_inputs = ["-i", str(webm_a), "-i", str(webm_b), "-i", str(REC / "audio.m4a")]
overlay_chains = []
for i, ov in enumerate(overlays):
    video_inputs += ["-i", str(ov["path"])]

fc = [
    f"[0:v]trim=start={lead_a:.3f}:duration={len_a:.3f},setpts=PTS-STARTPTS,"
    f"scale={W}:{H}:flags=lanczos,fps={FPS},format=yuv420p[vA]",
    f"[1:v]trim=start={lead_b:.3f}:duration={len_b:.3f},setpts=PTS-STARTPTS,"
    f"crop=1536:864:192:108,scale={W}:{H}:flags=lanczos,fps={FPS},format=yuv420p[vB]",
    f"[2:v]trim=start={lead_c:.3f}:duration={len_c:.3f},setpts=PTS-STARTPTS,"
    f"tpad=stop_mode=clone:stop_duration={len_c:.3f},"
    f"scale={W}:{H}:flags=lanczos,fps={FPS},format=yuv420p[vC]",
    "[vA][vB][vC]concat=n=3:v=1:a=0[base]",
]

# The renderer is memory tight: 26 simultaneous overlay inputs make x264 fail to
# allocate. Composite the subtitles in two passes (an intermediate at crf 12 is
# visually lossless) so each pass keeps at most 13 overlay inputs alive.
HALF = 13
pass1_subs = overlays[:HALF]
pass2_subs = overlays[HALF:]

pass1_out = REC / "pass1.mp4"
cmd1 = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(webm_a), "-i", str(webm_b), "-i", str(webm_c)]
for ov in pass1_subs:
    cmd1 += ["-i", str(ov["path"])]
last = "base"
fc1 = list(fc)
for i, ov in enumerate(pass1_subs):
    out = f"p{i}"
    fc1.append(
        f"[{last}][{i + 3}:v]overlay={ov['x']}:{ov['y']}:enable='between(t,{ov['start']:.3f},{ov['end']:.3f})'[{out}]"
    )
    last = out
fc1.append(f"[{last}]format=yuv420p[vo]")
cmd1 += [
    "-filter_complex", ";".join(fc1), "-map", "[vo]",
    "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-pix_fmt", "yuv420p",
    "-threads", "3", "-t", f"{total:.3f}", str(pass1_out),
]
print("pass 1: base + first subtitles")
subprocess.run(cmd1, check=True)

cmd2 = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(pass1_out), "-i", str(REC / "audio.m4a")]
for ov in pass2_subs:
    cmd2 += ["-i", str(ov["path"])]
fc2 = []
last = "0:v"
for i, ov in enumerate(pass2_subs):
    out = f"q{i}"
    fc2.append(
        f"[{'0:v' if i == 0 else last}][{i + 2}:v]overlay={ov['x']}:{ov['y']}:enable='between(t,{ov['start']:.3f},{ov['end']:.3f})'[{out}]"
    )
    last = out
fc2.append(f"[{last}]format=yuv420p[vfinal]")
cmd2 += [
    "-filter_complex", ";".join(fc2),
    "-map", "[vfinal]", "-map", "1:a",
    "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
    "-profile:v", "high", "-level", "4.1", "-g", str(FPS * 2), "-bf", "2", "-threads", "3",
    "-c:a", "aac", "-b:a", "192k",
    "-t", f"{total:.3f}",
    "-movflags", "+faststart",
    str(OUT),
]
print("pass 2: remaining subtitles + audio")
subprocess.run(cmd2, check=True)
print("wrote", OUT)
