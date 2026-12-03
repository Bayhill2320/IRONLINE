"""Round 2 boards for the Willamette Design file, generated from the building data in wplans.py."""
import json, html
import wplans as P

D = '/home/claude/wdesign/project'
HEAD = '''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{t}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600&amp;family=Inter:wght@400;500&amp;display=swap" rel="stylesheet">
<style>
body{{margin:0}}
a{{color:#E8772E}}a:hover{{color:#f09456}}
</style>
</helmet>
'''
FOOT = '''</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''
Hs = 'font-family:Barlow Condensed;font-weight:500;letter-spacing:.06em;margin:0'
LAB = 'font:600 11px Inter;letter-spacing:.14em;color:#8c8880;margin:0'
TX = 'font:400 13px/1.55 Inter;color:#c9c5bc;margin:0'
esc = lambda t: html.escape(t, quote=False).replace("'", '&#39;')

def page(w, h, kicker, title, intro, body, name):
    s = HEAD.format(t=title) + f'''<div style="width:{w}px;box-sizing:border-box;padding:56px 64px;background:#14161a;color:#ECEAE4;display:flex;flex-direction:column;gap:28px">
<div style="display:flex;flex-direction:column;gap:6px">
<p style="{LAB};color:#E8772E">{kicker}</p>
<h1 style="{Hs};font-size:60px;font-weight:600">{title}</h1>
<p style="{TX};font-size:15px;max-width:1500px">{intro}</p>
</div>
{body}
</div>
''' + FOOT.format(w=w, h=h)
    open(f'{D}/{name}', 'w').write(s); return len(s)

def key():
    items = [('#5b4a3a', '#2a2018', 'Furniture'), ('#8a877e', '#3a3832', 'Fixtures, appliances'), ('#3a3a36', '#E8772E', 'Loot (orange outline)'), ('#c98a2a', '#5a3a10', 'Left mid-life'),
             ('#b04a34', '#4a1a10', 'Signs of the war'), ('#4d6e6a', '#1e3230', 'Weather and decay'), ('#e0d8c0', '#6a6450', 'Vehicles')]
    sw = ''.join(f'<div style="display:flex;gap:8px;align-items:center"><span style="display:block;width:16px;height:12px;background:{f};border:2px solid {s}"></span><span style="font:400 12px Inter;color:#c9c5bc">{t}</span></div>' for f, s, t in items)
    sw += ''.join(f'<div style="display:flex;gap:8px;align-items:center"><span style="display:block;width:16px;height:4px;background:{c}"></span><span style="font:400 12px Inter;color:#c9c5bc">{t}</span></div>' for c, t in (('#cfc6ae', 'Door'), ('#8fb4c0', 'Window'), ('#d0533a', 'Broken window'), ('#8a6a44', 'Boarded window')))
    return f'<div style="display:flex;flex-wrap:wrap;gap:10px 22px">{sw}</div>'

def story(b): return '<div style="display:flex;flex-direction:column;gap:6px">' + ''.join(f'<p style="{TX}">{esc(t)}</p>' for t in b.story) + '</div>'
def plan(fl, s, label=None): return P.svg(fl, s, label)

# ================================================================================================ Marlow site plan
def marlow_site():
    s = 5; W, H = 360, 210; o = []
    A = o.append
    A(f'<rect width="{W * s}" height="{H * s}" fill="#4f5c37"/>')
    for y in (36, 100, 168):                                                     # Oak St, Main St (Hollis Rd), Mill St
        A(f'<rect x="0" y="{(y - 5) * s}" width="{W * s}" height="{10 * s}" fill="#3d3f42"/>')
    A(f'<rect x="0" y="{(100 - 9) * s}" width="{W * s}" height="{4 * s}" fill="#8d8a82"/><rect x="0" y="{(100 + 5) * s}" width="{W * s}" height="{4 * s}" fill="#8d8a82"/>')   # Main St sidewalks
    for x in (70, 250):                                                          # 1st Ave, 3rd Ave
        A(f'<rect x="{(x - 5) * s}" y="0" width="{10 * s}" height="{H * s}" fill="#3d3f42"/>')
    A(f'<rect x="{(180 - 2.5) * s}" y="0" width="{5 * s}" height="{H * s}" fill="#3d3f42" opacity=".9"/>')  # Hwy 99E crosses Main St (wider)
    A(f'<rect x="{(180 - 6) * s}" y="0" width="{12 * s}" height="{H * s}" fill="#3d3f42"/>')
    # alley behind the north row
    A(f'<rect x="0" y="{59 * s}" width="{W * s}" height="{4 * s}" fill="#6e6656"/>'); A(f'<rect x="0" y="{138 * s}" width="{W * s}" height="{4 * s}" fill="#6e6656"/>')
    north = ['hardware', 'laundro', 'diner', 'tavern', 'bank', 'sheriff', 'grange', 'insure']
    south = ['post', 'pawn', 'feed', 'coffee', 'pharmacy', 'clinic', 'church', 'fire', 'school']
    xs_n = [4, 22, 40, 80, 98, 120, 192, 222]; xs_s = [4, 20, 36, 80, 92, 112, 192, 214, 262]
    labels = []
    for ids, xs, north_side in ((north, xs_n, True), (south, xs_s, False)):
        for bid, x in zip(ids, xs):
            b = P.BY[bid]; fl = b.floors[0]
            k = len(labels) % 3
            if north_side: A(f'<g transform="translate({x * s},{91 * s}) scale(1,-1)">{P.plan_svg(fl, s, labels=False)}</g>'); ly = (91 - fl.h) * s - 6 - k * 14
            else: A(f'<g transform="translate({x * s},{109 * s})">{P.plan_svg(fl, s, labels=False)}</g>'); ly = (109 + fl.h) * s + 14 + k * 14
            labels.append((x * s, ly, b.name))
    # houses: 8 on Oak St (north side, facing the street), 8 on Mill St (south side)
    plans = ['ranch', 'craftsman', 'bungalow']
    hs = {pl: P.house('t_' + pl, '', pl, [])[0].floors[0] for pl in plans}; P.B[:] = [b for b in P.B if not b.id.startswith('t_')]
    for i, x in enumerate((6, 26, 46, 82, 104, 126, 148, 192, 214, 262, 286, 310, 334)):
        fl = hs[plans[i % 3]]; A(f'<g transform="translate({x * s},{29 * s}) scale(1,-1)">{P.plan_svg(fl, s, labels=False)}</g>')
        A(f'<rect x="{(x - 2) * s}" y="{(29 - fl.h - 8) * s}" width="{(fl.w + 4) * s}" height="{(fl.h + 8) * s}" fill="none" stroke="#8a7a5a" stroke-width="1.5" stroke-dasharray="2 3"/>')
    for i, x in enumerate((84, 106, 128, 150, 192, 214, 236, 262, 286, 310, 334)):
        fl = hs[plans[(i + 1) % 3]]; A(f'<g transform="translate({x * s},{175 * s})">{P.plan_svg(fl, s, labels=False)}</g>')
        A(f'<rect x="{(x - 2) * s}" y="{175 * s}" width="{(fl.w + 4) * s}" height="{(fl.h + 8) * s}" fill="none" stroke="#8a7a5a" stroke-width="1.5" stroke-dasharray="2 3"/>')
    # park, checkpoint, wrecks, lots
    A(f'<circle cx="{40 * s}" cy="{150 * s}" r="{14 * s}" fill="#56633c" stroke="#3e5236" stroke-width="10"/><text x="{40 * s}" y="{150 * s + 4}" font-family="Barlow Condensed" font-size="13" fill="#ECEAE4" text-anchor="middle" letter-spacing="1">MARLOW PARK · GAZEBO</text>')
    A(f'<path d="M {170 * s} {96 * s} a {8 * s} {8 * s} 0 0 1 {20 * s} 0" fill="none" stroke="#8a7a54" stroke-width="10"/><text x="{180 * s}" y="{84 * s}" font-family="Barlow Condensed" font-size="12" fill="#d0533a" text-anchor="middle" letter-spacing="1">SANDBAG CHECKPOINT</text>')
    A(f'<rect x="{150 * s}" y="{96 * s}" width="{7 * s}" height="{3 * s}" fill="#4e5440" transform="rotate(-12 {153 * s} {97 * s})"/><text x="{150 * s}" y="{94 * s}" font-family="Barlow Condensed" font-size="11" fill="#c9c5bc">KNOCKED-OUT APC</text>')
    A(f'<rect x="{102 * s}" y="{103 * s}" width="{4.6 * s}" height="{1.8 * s}" fill="#2a2420"/><text x="{98 * s}" y="{102 * s}" font-family="Barlow Condensed" font-size="11" fill="#c9c5bc">BURNED CAR</text>')
    A(f'<rect x="{262 * s}" y="{66 * s}" width="{90 * s}" height="{24 * s}" fill="#6a5a44" stroke="#8a7a5a" stroke-dasharray="4 3"/>')
    for i in range(6): A(f'<rect x="{(266 + i * 14) * s}" y="{70 * s}" width="{10 * s}" height="{4 * s}" fill="#9a7a50" stroke="#4a3a28"/><rect x="{(266 + i * 14) * s}" y="{80 * s}" width="{10 * s}" height="{4 * s}" fill="#9a7a50" stroke="#4a3a28"/>')
    A(f'<text x="{264 * s}" y="{64 * s}" font-family="Barlow Condensed" font-size="12.5" fill="#ECEAE4" letter-spacing=".8" font-weight="600">MARLOW LUMBER · OPEN YARD, STACKS = COVER</text>')
    for x, w in ((136, 34), (230, 12)): A(f'<rect x="{x * s}" y="{112 * s}" width="{w * s}" height="{22 * s}" fill="#5a5650" stroke="#3d3f42"/><text x="{(x + 2) * s}" y="{(112 + 4) * s}" font-family="Barlow Condensed" font-size="11" fill="#c9c5bc" letter-spacing="1">LOT</text>')
    for x, y, t in ((180 + 8, 12, 'HWY 99E ↑ FOB'), (180 + 8, 205, 'HWY 99E ↓ ROADBLOCK'), (4, 98, 'HOLLIS RD ← COVERED BRIDGE'), (300, 98, 'HOLLIS RD → ELEVATOR'), (4, 34, 'OAK ST'), (4, 166, 'MILL ST'), (66, 8, '1ST AVE'), (246, 8, '3RD AVE')):
        A(f'<text x="{x * s}" y="{y * s}" font-family="Barlow Condensed" font-size="13" fill="#ECEAE4" letter-spacing="1.2" font-weight="600">{t}</text>')
    for x, y, t in labels: A(f'<text x="{x}" y="{y}" font-family="Barlow Condensed" font-size="12.5" fill="#ECEAE4" letter-spacing=".8" font-weight="600">{esc(t).upper()}</text>')
    svg = f'<svg viewBox="0 0 {W * s} {H * s}" width="{W * s}" height="{H * s}" role="img" aria-label="Marlow town plan" style="display:block">{P.DEFS}{"".join(o)}</svg>'
    side = f'''<div style="width:420px;display:flex;flex-direction:column;gap:26px">
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">KEY</p>{key()}</div>
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">THE TOWN</p>
<p style="{TX}">Main Street is Hollis Road between 1st and 3rd Avenue, crossed by Hwy 99E. Seventeen storefronts and public buildings face it (the school sits at the east end), with a service alley behind each row. Oak Street (north) and Mill Street (south) hold twenty-four houses in three plans: ranch, craftsman and bungalow, each with a fenced yard.</p>
<p style="{TX}">Every door opens, every room is reachable. The roof fades when you step inside; the awning fades when you walk under it.</p></div>
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">HOW IT FIGHTS</p>
<p style="{TX}">The checkpoint at the 99E crossing splits the street in two. Moving through the alleys and back rooms keeps you off its sightline. The burned car and the APC are the only hard cover on the street itself.</p>
<p style="{TX}">The bank, the Grange and the clinic hold the best loot and the worst exits. Houses are quick, quiet, low-value searches.</p></div>
</div>'''
    body = f'<div style="display:flex;gap:44px;align-items:flex-start"><div style="flex:none">{svg}</div>{side}</div>'
    return page(2400, 1330, 'MARLOW · CONCEPT ROUND 2 · TOWN PLAN', 'Marlow, Main Street', 'The whole town at 1 px = 0.2 m, every building with its rooms. North-side buildings face south onto the street. Detailed plans and stories for each one are on the next board.', body, 'Marlow.dc.html')

def marlow_buildings():
    ids = ['hardware', 'diner', 'bank', 'grange', 'post', 'feed', 'pharmacy', 'church', 'laundro', 'tavern', 'sheriff', 'insure', 'pawn', 'coffee', 'clinic', 'fire', 'school']
    cards = ''
    for bid in ids:
        b = P.BY[bid]; fl = b.floors[0]
        cards += f'''<div style="display:flex;flex-direction:column;gap:10px;padding:18px;border:1px solid rgba(236,234,228,.09)">
<h3 style="{Hs};font-size:22px">{esc(b.name)}</h3>{plan(fl, 15, b.name)}{story(b)}</div>'''
    body = f'''{key()}<div style="display:grid;grid-template-columns:repeat(4, minmax(0, 1fr));gap:22px;align-items:start">{cards}</div>'''
    return page(1900, 3000, 'MARLOW · CONCEPT ROUND 2 · BUILDINGS', 'Seventeen buildings on Main Street', 'Ground-floor plans at 1 px = 6.7 cm, with the furniture, the loot and the story each room tells. The four largest (diner, bank, Grange, church) are the ones you fight through; the rest are quick searches.', body, 'MarlowBuildings.dc.html')

def floor_block(b, s, extra=''):
    fs = ''.join(f'<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB};color:#c9c5bc">{esc(f.name).upper()}</p>{plan(f, s, b.name + " " + f.name)}</div>' for f in b.floors)
    return f'<div style="display:flex;gap:40px;align-items:flex-start;flex-wrap:wrap">{fs}{extra}</div>'

def bank():
    b = P.BY['bank']
    body = f'''<div style="display:flex;gap:56px;align-items:flex-start">{floor_block(b, 32)}
<div style="width:440px;display:flex;flex-direction:column;gap:24px"><div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">KEY</p>{key()}</div>
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">THE STORY</p>{story(b)}</div>
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">HOW IT PLAYS</p>
<p style="{TX}">One stair down, one way out. The basement is dark at any time of day: you need a light, and anyone at the top of the stairs sees it.</p>
<p style="{TX}">Twelve deposit boxes, each a short search. The cash cart is the jackpot. The standing water makes every step loud.</p>
<p style="{TX}">Upstairs, the teller drawers and the manager&#39;s office are quick; the paymaster desk has Coalition scrip and papers for tasks.</p></div></div></div>'''
    return page(1900, 1000, 'MARLOW · CONCEPT ROUND 2 · EXTRA FLOOR', 'First Valley Bank and the vault', 'Both floors at 1 px = 3 cm. The stair in the staff room goes down to a basement corridor, the torch-cut vault, the records room and the plant room.', body, 'Bank.dc.html')

def dahl():
    b = P.BY['dahl']; barn = P.BY['dahlbarn']
    body = f'''<div style="display:flex;gap:56px;align-items:flex-start"><div style="display:flex;flex-direction:column;gap:34px">{floor_block(b, 30)}
<div style="display:flex;flex-direction:column;gap:8px"><h3 style="{Hs};font-size:26px">The barn</h3>{plan(barn.floors[0], 18, 'Dahl barn')}<div style="max-width:440px">{story(barn)}</div></div></div>
<div style="width:440px;display:flex;flex-direction:column;gap:24px"><div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">KEY</p>{key()}</div>
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">THE STORY</p>{story(b)}</div>
<div style="display:flex;flex-direction:column;gap:8px"><p style="{LAB}">THE YARD</p>
<p style="{TX}">A gravel farmyard between the house, the red barn, a machine shed and the silo. A clothesline with sheets gone grey. A dog bowl by the porch: the farm&#39;s stray still comes back here.</p>
<p style="{TX}">Upstairs windows see the whole seed field. The cellar hatch is inside the hall, under the stairs, so nobody outside knows you&#39;re down there.</p></div></div></div>'''
    return page(2000, 1150, 'DAHL FARM · CONCEPT ROUND 2 · EXTRA FLOORS', 'The Dahl farmhouse', 'Three floors at 1 px = 3.3 cm: the ground floor (kitchen, a front room turned aid station, parlour, mudroom), the upstairs bedrooms, and the root cellar.', body, 'Dahl.dc.html')

def outlying():
    ids = ['elevator', 'kiln', 'fob', 'winery', 'gas', 'pruitt', 'orchardhouse', 'vogel']
    cards = ''
    for bid in ids:
        b = P.BY[bid]; fl = b.floors[0]; s = 14 if fl.w > 24 else 20
        cards += f'''<div style="display:flex;flex-direction:column;gap:10px;padding:18px;border:1px solid rgba(236,234,228,.09)">
<h3 style="{Hs};font-size:24px">{esc(b.name)}</h3>{plan(fl, s, b.name)}{story(b)}</div>'''
    body = f'{key()}<div style="display:grid;grid-template-columns:repeat(3, minmax(0, 1fr));gap:24px;align-items:start">{cards}</div>'
    return page(2000, 1640, 'THE VALLEY · CONCEPT ROUND 2 · OUTLYING PLACES', 'Out in the valley', 'The places between the quiet fields. Each one is a reason to cross open ground: the elevator&#39;s view, the kiln&#39;s maze of bales, the FOB&#39;s radio batteries, fuel at the 76.', body, 'Outlying.dc.html')

if __name__ == '__main__':
    for f in (marlow_site, marlow_buildings, bank, dahl, outlying): print(f.__name__, f())

def views():
    V = [('/_blob/ab22a24a6d51848bde85759469a0624b', 'Dahl farmhouse · ground floor · day, overcast', 'You&#39;re inside, so the roof is gone. Front room turned aid station: a blood-stained stretcher on the rug, used tourniquets, an IV stand by the stove. The kitchen table is still set for four; the skillet is on the stove. Bath and mudroom on the right, the stair up and the cellar hatch in the hall. Outside: sheets grey on the line, a gravel yard turning to mud.'),
         ('/_blob/df2ae6e27c05008687fe40568ac29953', 'First Valley Bank · vault basement · any time', 'No windows down here: your weapon light is the only light, and the cone is all you see. The torch-cut vault door and the cutting tanks left beside it, deposit boxes along the walls, standing water in the corridor. The stair back up is bottom right.'),
         ('/_blob/4ac030ec488e4693c623074fdecd3281', 'Hollis covered bridge · east bank · day, overcast', 'Standing inside the bridge, so its roof is faded (orange outline). Every riverbank band from round 1 in place: deep channel, shallows, cobble, mud, a wall of blackberry, then cured grass. Hollis Road runs east; spent brass on the asphalt, two crows on the verge, a Coalition rifleman watching the far end.')]
    rows = ''.join(f'<div style="display:flex;gap:32px;align-items:flex-start"><img src="{u}" alt="{t}" style="display:block;width:1440px;height:810px;image-rendering:pixelated;flex:none"><div style="display:flex;flex-direction:column;gap:10px;width:380px"><h3 style="{Hs};font-size:26px">{t}</h3><p style="{TX}">{d}</p></div></div>' for u, t, d in V)
    body = f'<div style="display:flex;flex-direction:column;gap:40px">{rows}</div>'
    return page(2000, 2900, 'WILLAMETTE · CONCEPT ROUND 2 · IN-GAME VIEWS', 'What it looks like in game', 'Three 1:1 renders from the same building and ground data as the plans, shown at 75% (each is one 1080p screen, 20 × 11 m). The character is the real game sprite at true size.', body, 'Views.dc.html')
