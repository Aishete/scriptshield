#!/usr/bin/env python3
# work/sound.py — soundtrack per brag-plan.md: 90 BPM, beat grid 0.6667s.
# Sub pulse alternating A2/E2 with per-beat thump, offbeat tick hats,
# key drop + fade under the punchline, minimal ticking outro. Pure stdlib.
import math, struct, wave, random
random.seed(1907)

SR = 44100
DUR = 20.0
BEAT = 60.0 / 90.0  # 0.66667
OUT = "/home/archdev/storage/projects/scriptshield/brag-output/work/audio.wav"

def env_attack_decay(t, att=0.01, dec=0.35):
    if t < 0: return 0.0
    if t < att: return t / att
    return math.exp(-(t - att) / dec)

def thump(t):
    # kick-ish low thump every beat, alternating A2/E2 every 4 beats
    m, i = math.modf(t / BEAT)
    beat_idx = int(math.modf(t / BEAT)[1])
    # alternate root every 4 beats: E2 (82.41) for bars 1, A2 (110) bar 2...
    root = 110.0 if (beat_idx // 4) % 2 == 0 else 82.41
    tt = t - beat_idx * BEAT
    s = math.sin(2 * math.pi * root * tt) * env_attack_decay(tt, 0.005, 0.28) * 0.22
    s += math.sin(2 * math.pi * 48.0 * tt) * env_attack_decay(tt, 0.002, 0.09) * 0.30
    return s

def tick(t):
    # offbeat tick: at every half-beat off (beat+0.3333)
    for off in (0.5,):
        pos = t / BEAT
        idx = math.floor(pos)
        tt = (pos - idx - off) * BEAT
        if tt >= 0 and tt < 0.05:
            return (random.random() * 2 - 1) * math.exp(-tt / 0.012) * 0.055
    return 0.0

def drone(t):
    # sub drone; drops a fourth down + fades under punchline/outro
    amp = 0.10 if t < 13.3333 else (0.07 * max(0.0, 1.0 - (t - 13.3333) / 4.0))
    f = 55.0 if t < 13.3333 else 41.2
    return math.sin(2 * math.pi * f * t) * amp

def sweep(t):
    # the toggle SFX: a soft filtered sweep at the scene-2 flip (3.6667)
    tt = t - 3.6667
    if 0.0 <= tt < 0.5:
        f = 600 + 2400 * (tt / 0.5)
        return math.sin(2 * math.pi * f * tt) * math.exp(-tt / 0.4) * 0.12
    return 0.0

frames = []
for n in range(int(SR * DUR)):
    t = n / SR
    # gentle master fade at the very end
    fadeall = min(1.0, t / 0.5) * (1.0 - max(0.0, (t - 19.0) / 1.0))
    v = (thump(t) + tick(t) + drone(t) + sweep(t)) * fadeall
    frames.append(v)

data = b"".join(struct.pack("<f", max(-0.8, min(0.8, s))) for s in frames)
# write as 16-bit stereo-ish (duplicate), standard rate
out = wave.open(OUT, "w")
out.setnchannels(2)
out.setsampwidth(2)
out.setframerate(SR)
import array
buf = array.array("h", (int(max(-0.8, min(0.8, s)) * 32767) for s in frames))
out.writeframes(buf.tobytes() * 2 if False else b"".join(struct.pack("<hh", v, v) for v in buf))
out.close()
print("audio →", OUT, len(frames), "samples /", DUR, "s")
