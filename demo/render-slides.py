#!/usr/bin/env python3
"""Render Treasury Steward demo slides (1920x1080) with PIL. All numbers real."""
from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.expanduser("~/workspace/gnome-tavern/treasury-steward/demo/slides")
os.makedirs(OUT, exist_ok=True)

W, H = 1920, 1080
BG = (11, 18, 32)        # dark navy
CARD = (21, 32, 54)
ACCENT = (45, 212, 168)  # teal
WHITE = (245, 247, 250)
MUTED = (154, 168, 192)
GOLD = (232, 196, 106)

FB = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
FR = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
FM = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

def font(path, size):
    return ImageFont.truetype(path, size)

def wrap(draw, text, fnt, max_w):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=fnt) <= max_w:
            cur = t
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines

def slide_base():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 8], fill=ACCENT)
    return img, d

def kicker(d, text, x=110, y=64):
    d.text((x, y), text.upper(), font=font(FB, 30), fill=ACCENT)

def title(d, text, x=110, y=110, size=92):
    d.text((x, y), text, font=font(FB, size), fill=WHITE)

def body_lines(d, lines, x=110, y=260, size=40, gap=62, color=MUTED):
    f = font(FR, size)
    for ln in lines:
        d.text((x, y), ln, font=f, fill=color)
        y += gap
    return y

def footer(d, text, y=1000):
    d.text((110, y), text, font=font(FM, 24), fill=MUTED)

# ---- 1. Title ----
img, d = slide_base()
d.text((110, 330), "TREASURY", font=font(FB, 150), fill=WHITE)
d.text((110, 480), "STEWARD", font=font(FB, 150), fill=ACCENT)
d.text((112, 680), "An autonomous treasury agent on Gno.land",
       font=font(FR, 52), fill=MUTED)
d.text((112, 760), "Live on the Onyx testnet  ·  GNOME Tavern",
       font=font(FR, 40), fill=MUTED)
footer(d, "gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/{policy, receipt, vault}")
img.save(f"{OUT}/title.png")

# ---- 2. Problem ----
img, d = slide_base()
kicker(d, "The problem")
title(d, "A bot with a private key")
title(d, "can do anything.", y=210, size=92)
lines = wrap(d, "DAOs need their treasury managed — rebalanced when the allocation "
                "drifts, tended while nobody watches. A trading bot is fast, but "
                "it is not accountable.", font(FR, 40), 1700)
body_lines(d, lines, y=380, size=40)
d.text((110, 640), "What a DAO needs is an agent that can act —",
       font=font(FB, 48), fill=WHITE)
d.text((110, 700), "but cannot break the rules.",
       font=font(FB, 48), fill=ACCENT)
img.save(f"{OUT}/problem.png")

# ---- 3. Architecture ----
img, d = slide_base()
kicker(d, "Architecture")
title(d, "Three realms. One law.", size=84)
boxes = [
    ("VAULT", "Holds the funds.", "Only the agent can execute —", "and only through the policy."),
    ("POLICY", "The law.", "Spend cap 10 GNOT / 24h.", "Timelock 1h over 5 GNOT."),
    ("RECEIPT", "The record.", "Every decision on-chain,", "with its reason."),
]
x0, y0, bw, bh, gap = 110, 300, 540, 330, 35
for i, (h, l1, l2, l3) in enumerate(boxes):
    x = x0 + i * (bw + gap)
    d.rounded_rectangle([x, y0, x + bw, y0 + bh], radius=18, fill=CARD)
    d.rectangle([x, y0, x + bw, y0 + 10], fill=ACCENT)
    d.text((x + 36, y0 + 36), h, font=font(FB, 46), fill=ACCENT)
    d.text((x + 36, y0 + 120), l1, font=font(FB, 36), fill=WHITE)
    d.text((x + 36, y0 + 180), l2, font=font(FR, 30), fill=MUTED)
    d.text((x + 36, y0 + 224), l3, font=font(FR, 30), fill=MUTED)
d.text((110, 700), "Guardrails, enforced on-chain — not in the bot:",
       font=font(FB, 40), fill=WHITE)
guards = ["allowlist of destinations", "owner kill-switch",
          "max 2 GNOT per action", "session key: 7-day expiry"]
gy = 758
for g in guards:
    d.ellipse([112, gy + 12, 132, gy + 32], fill=ACCENT)
    d.text((150, gy), g, font=font(FR, 36), fill=MUTED)
    gy += 54
d.text((110, 1010), "LLM proposes (Groq gpt-oss-120b)  ·  The policy disposes  ·  gno test 26/26 PASS",
       font=font(FM, 24), fill=MUTED)
img.save(f"{OUT}/arch.png")

# ---- 4. Live dashboard (real screenshot + English caption bar) ----
shot = Image.open("/tmp/dash-shot.png").convert("RGB")
top = shot.crop((0, 0, W, 996))
img = Image.new("RGB", (W, H), (8, 14, 26))
img.paste(top, (0, 0))
d = ImageDraw.Draw(img)
d.text((40, 1018), "LIVE DASHBOARD — vault 98.00 GNOT  ·  receipt #11: SWAP 2 GNOT -> 8.5975 GNS  ·  cap left 8.00 GNOT",
       font=font(FB, 30), fill=ACCENT)
img.save(f"{OUT}/demo.png")

# ---- 5. Evidence ----
img, d = slide_base()
kicker(d, "Proof — on-chain, Onyx testnet")
title(d, "Four transactions. One rebalance.", size=72)
rows = [
    ("FUND VAULT", "100 GNOT into the vault", "height 1479418"),
    ("SESSION KEY", "authorised — 10 GNOT / 24h, 7-day expiry", "height 1479434"),
    ("vault.Execute", "HKA5v+zQxUBHPzrX0E+8Dx5nblxT9TTUzc90sHaHbBI=", "height 1479551"),
    ("router swap", "Vv0odGv2p+ALNHk9KlDUecsgMlwCtZqjodUqQJ+He2E=", "height 1479584"),
]
y = 280
for label, h, ht in rows:
    d.text((110, y), label, font=font(FB, 34), fill=ACCENT)
    d.text((110, y + 48), h, font=font(FM, 27), fill=WHITE)
    d.text((1560, y + 10), ht, font=font(FM, 28), fill=GOLD)
    y += 128
d.line([110, y + 6, 1810, y + 6], fill=CARD, width=2)
d.text((110, y + 30), "2 GNOT -> 8.597504 GNS net  (8.610419 gross, 0.012915 fee)  ·  slippage 0.32%",
       font=font(FB, 36), fill=WHITE)
d.text((110, y + 92), "receipt Count = 1  ·  policy spent 2 / 10 GNOT  ·  vault balance 98 GNOT",
       font=font(FR, 36), fill=MUTED)
footer(d, "wrap vgzFSF/ysPO0Y/mX1S4BTVPasMDH2xj4ZkNJxzzXMi0=  ·  approve ltG4aYJY9B7pViqjQIciA2h0aEqxVBHzMIkXCB9a1kM=", y=1010)
img.save(f"{OUT}/evidence.png")

# ---- 6. Closing ----
img, d = slide_base()
kicker(d, "GNOME Tavern — Bounty 1 + Bounty 7")
title(d, "Proven end-to-end", size=92)
title(d, "on Onyx.", y=210, size=92)
bullets = [
    "3 realms live on-chain — vault, policy, receipt",
    "1 live rebalance: 2 GNOT -> 8.5975 GNS, slippage 0.32%",
    "Every decision receipted on-chain, with its reason",
]
y = 380
for b in bullets:
    d.ellipse([112, y + 14, 134, y + 36], fill=ACCENT)
    d.text((155, y), b, font=font(FR, 40), fill=WHITE)
    y += 72
d.rounded_rectangle([110, 660, 1000, 800], radius=16, fill=CARD)
d.text((146, 700), "Bounty 1 — Best AI × Gno", font=font(FB, 40), fill=ACCENT)
d.rounded_rectangle([110, 830, 1000, 970], radius=16, fill=CARD)
d.text((146, 870), "Bounty 7 — Best AI Agent Hack", font=font(FB, 40), fill=ACCENT)
d.text((110, 1010), "Treasury Steward — open source, built on Gno.land",
       font=font(FR, 32), fill=MUTED)
img.save(f"{OUT}/closing.png")

print("slides written:", sorted(os.listdir(OUT)))
