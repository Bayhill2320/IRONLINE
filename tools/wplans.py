"""Willamette buildings as data (metres, local to each building) + an SVG floor-plan renderer.
These definitions are the source for the 0.5 interiors: rooms, walls, doors, windows, stairs, furniture, loot and story props."""
import math

FLOOR = dict(wood='#7a5a3c', lino='#a9a690', tile='#8f9a8c', carpet='#6a5a5e', conc='#77746c', vinyl='#8a8478', dirt='#5a4a38', plank='#6b5238', none='#2a2a2a')
CAT = dict(F=('#5b4a3a', '#2a2018'), X=('#8a877e', '#3a3832'), S=('#c98a2a', '#5a3a10'), W=('#b04a34', '#4a1a10'), D=('#4d6e6a', '#1e3230'), L=('#3a3a36', '#E8772E'), V=('#e0d8c0', '#6a6450'))
# F furniture · X fixtures and appliances · S lived-in story props · W war damage and military · D decay and weather · L loot container · V vehicle/large object

class Floor:
    def __init__(s, name, w, h):
        s.name, s.w, s.h = name, w, h; s.rooms, s.doors, s.wins, s.stairs, s.props, s.holes, s.notes = [], [], [], [], [], [], []
    def room(s, name, x, y, w, h, fl='wood'): s.rooms.append((name, x, y, w, h, fl)); return s
    def door(s, x, y, o='h', l=0.9, ext=False, broken=False): s.doors.append((x, y, o, l, ext, broken)); return s
    def win(s, x, y, o='h', l=1.2, broken=False, boarded=False): s.wins.append((x, y, o, l, broken, boarded)); return s
    def stair(s, x, y, w, h, label='UP'): s.stairs.append((x, y, w, h, label)); return s
    def p(s, cat, x, y, w, h, label='', round_=False): s.props.append((cat, x, y, w, h, label, round_)); return s
    def hole(s, x, y, w, h, label='roof leak'): s.holes.append((x, y, w, h, label)); return s

class Building:
    def __init__(s, id, name, kind, story): s.id, s.name, s.kind, s.story, s.floors = id, name, kind, story, []
    def floor(s, name, w, h): f = Floor(name, w, h); s.floors.append(f); return f

# ------------------------------------------------------------------------------------------------ prop helpers
def bed(f, x, y, dbl=True, rot=False, made=True):
    w, h = (1.5 if dbl else 1.0), 2.0
    if rot: w, h = h, w
    f.p('F', x, y, w, h, ''); f.p('S' if made else 'D', x + .1, y + .1, w - .2, (0.5 if not rot else h - .2) if not rot else h - .2, '')
def table(f, x, y, w=1.6, h=0.9, chairs=4, set_=False):
    f.p('F', x, y, w, h, 'table')
    if set_: f.p('S', x + .2, y + .2, w - .4, h - .4, '')
    for i in range(chairs // 2):
        cx = x + w * (i + .5) / (chairs // 2) - .22; f.p('F', cx, y - .5, .44, .42); f.p('F', cx, y + h + .08, .44, .42)
def sofa(f, x, y, w=2.0, rot=False): f.p('F', x, y, (w if not rot else .9), (.9 if not rot else w), 'sofa')
def counter(f, x, y, w, h, label='counter'): f.p('X', x, y, w, h, label)
def shelf(f, x, y, w, h=.5, label='shelf', loot=True): f.p('L' if loot else 'F', x, y, w, h, label)

B = []
# ======================================================================================================== MARLOW: shops & public
def shopfront(id, name, w, d, story, back=6, office=True, sales_floor='lino'):
    b = Building(id, name, 'shop', story); f = b.floor('Ground', w, d)
    f.room('Sales floor', 0, 0, w, d - back, sales_floor); f.room('Back room', 0, d - back, w - (4 if office else 0), back, 'conc')
    if office: f.room('Office', w - 4, d - back, 4, back - 2.2, 'carpet').room('WC', w - 4, d - 2.2, 4, 2.2, 'tile')
    f.door(w / 2 - .9, 0, 'h', 1.8, ext=True).door(1.2, d - back, 'h', 1.0).door(w - 1.6, d, 'h', 1.0, ext=True)
    if office: f.door(w - 4, d - back + 1, 'v', .9)
    f.win(1, 0, 'h', w / 2 - 2.4, broken=False).win(w / 2 + 1.4, 0, 'h', w / 2 - 2.4)
    B.append(b); return b, f

b, f = shopfront('hardware', 'Marlow Hardware', 14, 22, ['Aisles still stocked with the useless stuff: paint, hinges, garden hose. Everything useful was taken years ago.',
    'A cot and a camp stove in the back room: someone lived here after the evacuation.', 'Rain comes through a skylight smashed by a branch; the paint aisle is a slick of grey.'], sales_floor='conc')
for i in range(4): shelf(f, 1.5, 3 + i * 2.8, 8.5)
counter(f, 10.8, 2, 2.2, 5, 'till'); f.p('L', 11.2, 2.4, .6, .5, 'register')
f.p('F', 1, 17.5, .8, 2, 'cot'); f.p('S', 2.2, 17.6, .6, .5, 'stove'); f.p('S', 3, 19.6, 1.4, .6, 'cans'); shelf(f, 5, 20.8, 4.5, .6, 'parts bins')
f.hole(4, 7.5, 3, 2.2, 'skylight leak'); f.p('D', 4.2, 9.4, 2.6, .8, 'paint spill')
f.p('L', 10.6, 18.8, 1.4, .8, 'safe'); f.p('L', 12.2, 17.6, 1.2, .6, 'desk')

b, f = shopfront('diner', "Ray's Diner", 16, 18, ['Booth tables still set: plates, mugs, napkin holders. A menu on the floor, one stool knocked loose.',
    'The east window is shot out: glass on the sidewalk, brass on the floor, an old drag mark to the door.',
    'The kitchen walk-in stinks even now; the back door is chained, so you leave through the kitchen window.'], back=7, office=False, sales_floor='lino')
counter(f, 4, 6.5, 9, 1.2, 'counter')
for i in range(6): f.p('F', 4.4 + i * 1.45, 5.6, .4, .4, '', True)
for i in range(4): table(f, 1 + i * 3.6, 1.4, 1.2, .7, 4, set_=True)
f.win(15.9, 2, 'v', 3, broken=True); f.p('W', 14, 2, 1.6, 2.6, 'brass + glass'); f.p('D', 9, 9.5, 2, .9, 'drag mark')
counter(f, .5, 11.5, 6, .8, 'grill line'); f.p('X', 7, 11.5, 2.4, 1.4, 'walk-in'); f.p('L', 10, 12, 1.4, .6, 'pantry'); f.p('L', 13.6, 8, 1.6, .5, 'register')

b = Building('bank', 'First Valley Bank', 'bank', ['The lobby was used as a Coalition paymaster post: a field desk, a ledger, a flag still on the wall.',
    'The vault door downstairs was cut with a torch and never finished; the deposit boxes behind it are mostly intact.',
    'Groundwater in the basement: ankle-deep at the bottom of the stairs, and it gets into your boots.'])
f = b.floor('Ground', 16, 20)
f.room('Lobby', 0, 0, 16, 11, 'tile').room('Teller line', 0, 11, 16, 3, 'carpet').room('Manager', 0, 14, 6, 6, 'carpet').room('Loan desk', 6, 14, 5, 6, 'carpet').room('Stair + staff', 11, 14, 5, 6, 'vinyl')
f.door(6.5, 0, 'h', 3, ext=True).door(2, 14, 'h', .9).door(8, 14, 'h', .9).door(12.5, 14, 'h', .9).door(16, 18, 'v', 1.0, ext=True)
f.win(1, 0, 'h', 4.5, boarded=True).win(10.5, 0, 'h', 4.5, broken=True)
counter(f, 1, 11, 14, .7, 'teller counter'); f.p('L', 2, 11.9, .6, .5, 'drawer'); f.p('L', 7.6, 11.9, .6, .5, 'drawer'); f.p('L', 13, 11.9, .6, .5, 'drawer')
f.p('W', 5, 4, 3, 1.4, 'paymaster desk'); f.p('W', 7.2, 7.5, .6, 2.5, 'flag'); f.p('W', 12, 2, 2.4, 1.2, 'sandbags'); f.p('S', 1, 5, .8, 2.2, 'bench')
f.p('L', 1, 18.6, 1.2, .9, 'desk'); f.p('L', 4.3, 15, 1.2, .9, 'filing'); f.stair(12.5, 16, 3, 3.6, 'DOWN')
f = b.floor('Basement · vault', 16, 20)
f.room('Stair landing', 11, 14, 5, 6, 'conc').room('Corridor', 9, 10, 7, 4, 'conc').room('Vault', 0, 0, 9, 14, 'conc').room('Records', 9, 0, 7, 10, 'conc').room('Plant room', 0, 14, 11, 6, 'conc')
f.stair(12.5, 16, 3, 3.6, 'UP').door(9, 11, 'v', 1.2).door(12, 10, 'h', .9).door(8, 14, 'h', .9).door(13, 14, 'h', 1.0)
f.p('W', 8.6, 10.6, .5, 2, 'torch-cut door'); f.p('W', 9.4, 12.2, .8, .6, 'cutting tanks')
for i in range(6): f.p('L', .5 + i * 1.3, .4, 1.1, .6, 'boxes')
for i in range(6): f.p('L', .5 + i * 1.3, 13, 1.1, .6, 'boxes')
f.p('L', 3.5, 7.5, 2, 1.2, 'cash cart'); f.p('D', 9.2, 10.2, 6.6, 3.6, 'standing water'); f.p('D', 11.2, 14.2, 4.6, 1.6, 'water')
for i in range(3): shelf(f, 9.6, 1 + i * 2.8, 5.8, .6, 'archive boxes', loot=True)
f.p('X', 1, 15, 3, 2.4, 'boiler'); f.p('X', 5, 15, 2, 1.2, 'panel'); f.p('D', 6, 17.5, 4, 2, 'mould')
B.append(b)

b, f = shopfront('grange', 'Grange Hall', 18, 26, ['Meeting hall turned militia depot: cots in rows, a map of the valley pinned on the stage curtain.',
    'The kitchen still has the potluck sign-up sheet on the fridge, Year 0, March.', 'Half the roof is tarped. Pigeons roost in the rafters; droppings everywhere.'], back=7)
for i in range(3): f.p('F', 2, 4 + i * 3, 2, .8, 'cot'); f.p('F', 6, 4 + i * 3, 2, .8, 'cot')
f.p('W', 11, 2, 5, 1.4, 'ammo crates'); f.p('L', 11, 4, 1.4, 1, 'locker'); f.p('L', 13, 4, 1.4, 1, 'locker'); f.p('F', 1, 15, 16, 3, 'stage'); f.p('W', 6, 15.2, 6, .4, 'valley map')
f.hole(9, 6, 8, 6, 'tarped roof'); f.p('D', 10, 8, 4, 2, 'droppings'); f.p('S', 1, 22, 1, .6, 'fridge: potluck sheet')

b, f = shopfront('post', 'Marlow Post Office', 12, 16, ['Sorting cases still full of undelivered letters, all postmarked the week of February 14.',
    'PO boxes along the lobby wall: a few still locked, most pried open.'], back=6)
for i in range(8): f.p('L', .5 + i * 1.4, 1.2, 1.2, .4, 'PO boxes')
counter(f, 1, 6, 10, .8, 'counter'); f.p('S', 1, 11, 4, 3, 'sorting cases'); f.p('S', 6, 11, 2, 1.2, 'mail bags')

b, f = shopfront('feed', 'Marlow Feed & Seed', 20, 24, ['Seed sacks split by rats; a drift of grass seed on the floor sprouted, died and sprouted again.',
    'The loading dock faces the lot: a flatbed with a flat tyre, a pallet jack, a forklift with no battery.'], back=8, sales_floor='conc')
for i in range(3): f.p('L', 2, 3 + i * 3.4, 10, 1.2, 'pallet rack')
f.p('D', 13, 6, 4, 3, 'sprouted seed'); f.p('V', 12, 17, 2, 3, 'forklift')

b, f = shopfront('pharmacy', 'Marlow Drug', 14, 20, ["The pharmacy behind the counter was the first thing anyone looted: empty bins, a pried cage, one dropped bottle.",
    'The front is still a drugstore: greeting cards, sunscreen, reading glasses. A wheelchair by the door.'])
for i in range(3): shelf(f, 1.5, 3 + i * 2.6, 7)
counter(f, 9.5, 5, 4, 1, 'Rx counter'); f.p('L', 9.8, 8, 3.6, 2.4, 'pharmacy cage'); f.p('S', 11, 1, .8, .8, 'wheelchair')

b, f = shopfront('church', 'Marlow Community Church', 14, 28, ['Pews pushed into a barricade at the doors; the last people in town sheltered here.',
    'Names written on the wall by the font: who left, when, which way. A child\'s drawing taped beside them.'], back=7, office=True, sales_floor='wood')
for i in range(6): f.p('F', 1.5, 3 + i * 2.6, 4.5, .6, 'pew'); f.p('F', 8, 3 + i * 2.6, 4.5, .6, 'pew')
f.p('W', 4, .6, 6, 1, 'pew barricade'); f.p('S', .2, 10, .4, 5, 'names on the wall')

# the eight smaller storefronts, a lighter touch each
for id, name, w, d, story in (('laundro', 'Suds Laundromat & Barber', 12, 16, ['Washers stand open with mildewed loads still inside. The barber chair faces a shattered mirror.']),
                             ('tavern', 'The Crow Bar', 12, 18, ['Chairs up on the tables as if it closed for the night. A Coalition helmet hangs on the antlers above the bar.']),
                             ('sheriff', 'Sheriff Substation', 12, 16, ['Gun cage open and empty, two holding cells, a radio set wired to a car battery.']),
                             ('insure', 'Valley Insurance / apartments', 10, 16, ['Office below, two flats above (stairs blocked by a fallen ceiling).']),
                             ('pawn', 'Video & Pawn', 10, 16, ['Pawn counter with a smashed glass case; guitars on the wall nobody wanted.']),
                             ('coffee', 'Drip Stop coffee hut', 5, 4, ['Drive-up window, menu board still advertising pumpkin spice.']),
                             ('clinic', 'Valley Family Clinic', 14, 18, ['Exam rooms turned into a field aid station: stained stretchers, an IV stand, triage tags.']),
                             ('fire', 'Marlow Fire Station', 14, 20, ['One engine bay empty, one with an engine on flat tyres. Turnout gear still on the hooks.'])):
    b, f = shopfront(id, name, w, d, story, back=min(6, d / 3), office=w > 8)

b = Building('school', 'Marlow Elementary', 'public', ['The evacuation point. The gym is still full of cots, blankets and a pile of children\'s coats nobody came back for.',
    'Classroom clocks stopped at different times; the alphabet still runs along the walls. A Coalition notice in two languages on the front doors.'])
f = b.floor('Ground', 34, 22)
f.room('Gym · shelter', 0, 0, 14, 22, 'wood').room('Hall', 14, 9, 20, 4, 'vinyl')
for i in range(4): f.room(f'Class {i + 1}', 14 + (i % 2) * 10, 0 if i < 2 else 13, 10, 9, 'vinyl')
f.door(14, 10, 'v', 2).door(34, 10, 'v', 2, ext=True).door(18, 9, 'h', .9).door(28, 9, 'h', .9).door(18, 13, 'h', .9).door(28, 13, 'h', .9).door(5, 22, 'h', 2, ext=True)
for r in range(3):
    for c in range(4): f.p('F', 1 + c * 3.2, 2 + r * 6, 2, .8, 'cot')
f.p('S', 1, 19, 4, 2, 'coats'); f.p('W', 33.4, 9.5, .4, 3, 'notice')
for i in range(4):
    x0, y0 = 14 + (i % 2) * 10, (0 if i < 2 else 13)
    for r in range(2):
        for c in range(3): f.p('F', x0 + 1.5 + c * 2.6, y0 + 3 + r * 2.4, 1.2, .7)
    f.p('L', x0 + 7.6, y0 + .4, 2, .7, 'teacher desk')
B.append(b)

# ======================================================================================================== HOUSES (three plans, used 16 times in town and on farms)
def house(id, name, plan, story):
    b = Building(id, name, 'house', story)
    if plan == 'ranch':
        f = b.floor('Ground', 15, 10)
        f.room('Living', 0, 0, 6, 5.5, 'carpet').room('Kitchen', 6, 0, 4.5, 5.5, 'lino').room('Garage', 10.5, 0, 4.5, 6, 'conc').room('Bed 1', 0, 5.5, 4, 4.5, 'carpet').room('Bath', 4, 5.5, 2.2, 4.5, 'tile').room('Bed 2', 6.2, 5.5, 4.3, 4.5, 'carpet')
        f.door(2, 0, 'h', .9, ext=True).door(6, 2, 'v', .9).door(10.5, 2.5, 'v', .9).door(1.5, 5.5, 'h', .8).door(4.6, 5.5, 'h', .7).door(7.5, 5.5, 'h', .8).door(11.5, 0, 'h', 2.6, ext=True)
        f.win(3.4, 0, 'h', 2).win(7, 0, 'h', 1.4).win(0, 7, 'v', 1.4).win(8, 10, 'h', 1.4)
        sofa(f, .5, .6, 2.4); f.p('F', .6, 3, 1.2, .7, 'tv'); table(f, 7, 3, 1.2, .8, 2, set_=True); counter(f, 6.2, .1, 4, .6, 'counter'); f.p('L', 9.6, .2, .8, .7, 'fridge')
        bed(f, .5, 7.5, rot=True); bed(f, 7, 7.6, False, rot=True, made=False); f.p('V', 11, 1.2, 2.2, 4.4, 'car'); f.p('L', 13.8, 1, .9, 3, 'workbench')
    elif plan == 'craftsman':
        f = b.floor('Ground', 10, 13)
        f.room('Porch', 0, 0, 10, 2, 'plank').room('Front room', 0, 2, 6, 5, 'wood').room('Dining', 6, 2, 4, 5, 'wood').room('Kitchen', 4, 7, 6, 6, 'lino').room('Bed', 0, 7, 4, 4, 'wood').room('Bath', 0, 11, 4, 2, 'tile')
        f.door(2.5, 2, 'h', .9, ext=True).door(6, 4, 'v', .9).door(7, 7, 'h', .9).door(2, 7, 'h', .8).door(1.5, 11, 'h', .7).door(10, 11, 'v', .9, ext=True)
        f.win(.6, 2, 'h', 1.4).win(7, 2, 'h', 1.6, broken=True).win(10, 9, 'v', 1.4).win(0, 8.5, 'v', 1.2, boarded=True)
        f.p('F', 1, .5, 1.6, .6, 'porch swing'); sofa(f, .4, 2.5, 2.2); f.p('S', 3.6, 5.6, 1.6, 1, 'rug, toys'); table(f, 6.6, 3.4, 1.6, .9, 4, set_=True)
        counter(f, 4.2, 12.3, 5.6, .6, 'counter'); f.p('L', 9.2, 7.3, .7, .7, 'pantry'); bed(f, .3, 7.4); f.p('L', 3.1, 9.6, .8, 1.2, 'dresser')
        f.stair(8.4, 8, 1.4, 3, 'UP · attic')
        # the attic: one long low room under the roof, boxes and whatever the family kept
        a = b.floor('Attic', 10, 13)
        a.room('Attic', 1, 2, 9, 11, 'plank').room('Attic stair', 8, 7.5, 2, 4, 'plank')
        a.win(1, 7, 'v', 1.0).win(10, 4, 'v', 1.0, broken=True)
        a.stair(8.4, 8, 1.4, 3, 'DOWN'); a.p('L', 1.4, 2.4, 1.4, .8, 'trunk'); a.p('L', 1.4, 11.6, 1.2, 1, 'boxes'); a.p('F', 4, 2.4, 2.4, .9, 'old mattress')
        a.p('S', 4.4, 9.8, 2.2, 2, 'christmas boxes'); a.p('D', 6.6, 3.4, 1.6, 1.4, 'insulation, droppings')
    else:   # 'bungalow'
        f = b.floor('Ground', 9, 9)
        f.room('Living', 0, 0, 5, 5, 'carpet').room('Kitchen', 5, 0, 4, 5, 'lino').room('Bed', 0, 5, 5, 4, 'carpet').room('Bath', 5, 5, 4, 4, 'tile')
        f.door(2, 0, 'h', .9, ext=True).door(5, 2, 'v', .9).door(2, 5, 'h', .8).door(6, 5, 'h', .7).door(9, 2, 'v', .9, ext=True)
        f.win(3.2, 0, 'h', 1.4).win(0, 6.5, 'v', 1.2).win(6.5, 0, 'h', 1.2)
        sofa(f, .4, .5, 2); counter(f, 5.2, .1, 3.6, .6); f.p('L', 8.2, 1.5, .7, .7, 'fridge'); bed(f, .4, 6.5, rot=True); f.p('L', 7.5, 7.6, 1.2, .6, 'cabinet')
    B.append(b); return b, f

# ======================================================================================================== DAHL FARM
b = Building('dahl', 'Dahl farmhouse', 'house', ['The Dahls left at breakfast: four places set, a skillet on the stove, a calendar on Year 0, February 15, the radio still tuned to the emergency band.',
    'Later a militia medic used the front room as an aid station: a stretcher on two sawhorses, blood-stiff sheets, a box of used tourniquets.',
    'Upstairs the kids\' room is untouched except for the rain: the window has been open for seven years; the carpet under it has gone to moss.',
    'The root cellar is dry and cold: canned peaches, seed potatoes, a shotgun in a feed sack, and a hidden lockbox under the third shelf.'])
f = b.floor('Ground', 14, 12)
f.room('Porch', 0, 0, 14, 2, 'plank').room('Front room · aid station', 0, 2, 7, 5, 'wood').room('Kitchen', 7, 2, 7, 6, 'lino').room('Mudroom', 10, 8, 4, 4, 'vinyl').room('Hall + stair', 4, 7, 3, 5, 'wood').room('Parlour', 0, 7, 4, 5, 'wood').room('Bath', 7, 8, 3, 4, 'tile')
f.door(3, 2, 'h', .9, ext=True).door(7, 4, 'v', .9).door(5, 7, 'h', .9).door(4, 9, 'v', .8).door(10, 10, 'v', .8).door(14, 10, 'v', .9, ext=True).door(8, 8, 'h', .7)
f.win(.8, 2, 'h', 1.6).win(11, 2, 'h', 1.6).win(0, 9, 'v', 1.4, boarded=True).win(14, 4, 'v', 1.4)
f.p('S', 1.2, 3.8, 3, 2, 'rug'); f.p('W', 1, 3, 2.2, .8, 'stretcher'); f.p('W', 3.8, 3, .6, .6, 'tourniquets'); f.p('W', 1, 5, 1.2, .6, 'IV stand + tags'); f.p('S', 5.2, 5.4, 1.4, 1.2, 'wood stove')
table(f, 9, 4.2, 1.8, 1, 4, set_=True); counter(f, 7.2, 2.1, 6.6, .6, 'counter'); f.p('S', 7.4, 2.2, .7, .5, 'skillet'); f.p('L', 13.2, 2.8, .7, .8, 'fridge'); f.p('S', 13.6, 6, .3, .8, 'calendar + radio')
f.p('L', 10.4, 8.4, 1.2, .5, 'coat hooks'); f.p('X', 7.2, 8.3, .8, 1.7, 'tub'); f.p('X', 9.2, 10.8, .6, .7, 'toilet'); f.p('X', 9.2, 8.3, .6, .5, 'sink'); f.p('F', .5, 8, 2, .9, 'piano'); f.p('L', .4, 10.6, 1, .9, 'bureau'); f.stair(4.6, 7.3, 1.4, 3.4, 'UP'); f.stair(5.6, 10.6, 1.2, 1.2, 'CELLAR')
f = b.floor('Upstairs', 14, 12)
f.room('Landing', 4, 7, 3, 5, 'wood').room('Main bedroom', 0, 2, 7, 5, 'wood').room('Kids\' room', 7, 2, 7, 6, 'carpet').room('Sewing room', 0, 7, 4, 5, 'wood').room('Bath', 7, 8, 3, 4, 'tile').room('Linen + attic hatch', 10, 8, 4, 4, 'wood')
f.door(5, 7, 'h', .8).door(7, 5, 'v', .8).door(4, 9, 'v', .8).door(8, 8, 'h', .7).door(10, 10, 'v', .7)
f.win(1, 2, 'h', 1.4).win(9, 2, 'h', 1.4, broken=True).win(0, 9, 'v', 1.2)
bed(f, 1.5, 3); f.p('L', 4.8, 2.4, 1.4, .6, 'dresser'); f.p('L', 5.8, 5.6, 1, 1, 'wardrobe')
bed(f, 7.5, 2.6, False, made=True); bed(f, 12.2, 2.6, False, made=True); f.p('S', 10, 5, 1.6, 1.2, 'toys, drawings'); f.p('D', 8.4, 2.2, 2.4, 1.6, 'moss under window')
f.p('F', .6, 8, 1.4, .7, 'sewing machine'); f.p('L', .5, 10.5, 1.6, 1, 'trunk'); f.stair(4.6, 7.3, 1.4, 3.4, 'DOWN'); f.p('L', 12.6, 10, 1, 1.4, 'linen')
f = b.floor('Root cellar', 14, 12)
f.room('Cellar', 3, 6, 6, 6, 'dirt').room('Cold store', 9, 6, 4, 6, 'dirt')
f.door(9, 8.5, 'v', .8); f.stair(5.6, 10.6, 1.2, 1.2, 'UP')
for i in range(3): shelf(f, 3.2, 6.3 + i * 1.6, 3.2, .4, 'canned food')
f.p('L', 3.4, 11, 1, .6, 'lockbox (hidden)'); f.p('L', 7.6, 6.4, 1.2, .6, 'feed sack: shotgun'); f.p('S', 9.4, 6.4, 3.2, 1.6, 'potato bins'); f.p('S', 9.4, 9, 3.2, 2.4, 'apples, jars')
B.append(b)

b = Building('dahlbarn', 'Dahl barn', 'barn', ['Hay loft up a fixed ladder: the best view of the seed fields short of the elevator.', 'A Coalition truck hidden under hay bales, its fuel tank still half full.'])
f = b.floor('Ground', 24, 14)
f.room('Drive bay', 8, 0, 8, 14, 'dirt').room('Stalls', 0, 0, 8, 14, 'dirt').room('Tack + workshop', 16, 0, 8, 14, 'plank')
f.door(10, 0, 'h', 4, ext=True).door(10, 14, 'h', 4, ext=True).door(8, 6, 'v', 1.2).door(16, 6, 'v', 1.2)
for i in range(4): f.p('F', .4, .6 + i * 3.4, 3.4, 2.8, 'stall')
f.p('V', 9, 3, 2.4, 6, 'truck under hay'); f.p('L', 17, 1, 6, .7, 'tool wall'); f.p('L', 21, 10, 2, 1, 'fuel cans'); f.stair(6, 11, .8, 2.6, 'LADDER')
f = b.floor('Hay loft', 24, 14)     # lofts over the stalls and the workshop, a plank catwalk across the open drive bay
f.room('Hay loft', 0, 0, 8, 14, 'plank').room('Catwalk', 8, 6, 8, 1.4, 'plank').room('Workshop loft', 16, 0, 8, 14, 'plank')
f.win(0, 6, 'v', 2.0).win(24, 6, 'v', 1.4, broken=True)
f.stair(6, 11, .8, 2.6, 'LADDER DOWN')
for i in range(3): f.p('F', .5, .6 + i * 1.6, 3.2, 1.3, 'hay bales')
f.p('W', 1, 5.4, 1.6, 1.8, 'hide in the hay: rifle rest'); f.p('L', 4.4, .6, 1.2, .8, 'crate'); f.p('L', 21.6, 11.8, 1.6, 1, 'footlocker'); f.p('S', 17, 1, 3, 2, 'old tack, harness')
B.append(b)

# ======================================================================================================== OUTLYING POIs
b = Building('elevator', 'Marlow Grain Elevator', 'industrial', ['A stair tower climbs 32 m to the head house; each landing has a window over the fields.',
    'The office still has the grain-price board from the last week of trading.'])
f = b.floor('Ground', 30, 16)
f.room('Bins', 0, 0, 10, 16, 'conc').room('Head house base', 10, 0, 6, 16, 'conc').room('Office', 16, 0, 8, 7, 'vinyl').room('Scale house', 24, 0, 6, 7, 'conc').room('Loading shed', 16, 7, 14, 9, 'conc')
f.door(16, 3, 'v', .9).door(24, 3, 'v', .9).door(30, 3, 'v', .9, ext=True).door(18, 16, 'h', 4, ext=True).door(12, 16, 'h', 1, ext=True)
f.stair(11, 1, 4, 4, 'UP · 32 m'); f.p('L', 17, 1, 2, 1, 'desk'); f.p('S', 23.4, 1, .4, 4, 'price board'); f.p('V', 19, 9, 3, 6, 'grain truck'); f.p('W', 26, 10, 3, 1.4, 'sandbag nest')
f = b.floor('Head house · 32 m', 30, 16)      # the top of the stair tower: windows on every side, a view over the whole valley
f.room('Head house', 10, 0, 6, 9, 'conc')
f.win(10, 6, 'v', 2.2).win(16, 6, 'v', 2.2).win(11, 9, 'h', 3.6, broken=True).win(11.5, 0, 'h', 1.2)
f.stair(11, 1, 4, 4, 'DOWN'); f.p('W', 10.4, 5.4, 1.6, 2.6, 'sniper nest: sandbags'); f.p('L', 14.2, 5.6, 1.4, .9, 'ammo crate'); f.p('X', 13.6, 7.6, 2, 1, 'grain leg machinery')
B.append(b)

b = Building('kiln', 'Hollis hop kiln', 'industrial', ['Two drying floors under the cupolas, slatted, so you see light and shapes through the gaps.',
    'The cooling barn smells of hops even now; burlap bales stacked like a maze.'])
f = b.floor('Ground', 22, 14)
f.room('Kiln room', 0, 0, 12, 14, 'conc').room('Cooling barn', 12, 0, 10, 14, 'plank')
f.door(12, 6, 'v', 2.4).door(4, 14, 'h', 2, ext=True).door(22, 4, 'v', 2.4, ext=True)
f.p('X', 1, 1, 4, 4, 'furnace'); f.p('X', 7, 1, 4, 4, 'furnace')
for i in range(4): f.p('F', 13 + (i % 2) * 4.4, 1 + (i // 2) * 6, 3.8, 4.6, 'hop bales')
f.stair(1, 10, 1.2, 3.4, 'UP · drying floor')
f = b.floor('Drying floor', 22, 14)      # slatted floors over the furnaces
f.room('Drying floor', 0, 0, 12, 14, 'plank')
f.win(0, 5, 'v', 1.4).win(5, 0, 'h', 1.4, broken=True)
f.stair(1, 10, 1.2, 3.4, 'DOWN'); f.p('F', 3, 1, 8, 3, 'hop drying slats'); f.p('F', 3, 5.5, 8, 3, 'hop drying slats'); f.p('L', 9.8, 11.6, 1.6, 1.2, 'burlap sacks'); f.p('S', 3.4, 10, 3, 2, 'rakes, scoops')
B.append(b)

b = Building('fob', 'Old Coalition FOB', 'military', ['Abandoned in a hurry two winters ago: a kettle on a stove, cots, a whiteboard of call signs.',
    'The container office has the patrol schedule and a box of radio batteries.'])
f = b.floor('Inside the wall', 40, 28)
f.room('Yard', 0, 0, 40, 28, 'dirt')
for i, (x, y) in enumerate(((14, 3), (14, 12), (26, 3), (26, 12))): f.p('W', x, y, 9, 6, 'tent'); f.p('L', x + 1, y + 1, 2, .8, 'footlocker')
f.p('X', 30, 22, 8, 2.6, 'container office'); f.p('L', 31, 22.5, 1.4, .8, 'desk'); f.p('W', 2, 3, 9, 9, 'helipad', True); f.p('W', 0, 0, 2, 2, 'tower'); f.p('W', 38, 26, 2, 2, 'tower')
f.p('V', 4, 20, 2.4, 6, 'truck'); f.door(20, 28, 'h', 4, ext=True)
B.append(b)

b = Building('winery', 'Kestrel Hill winery', 'house', ['Tasting room with glasses still on the bar and a guest book from the last harvest.', 'The barrel barn is cool and dark; a few barrels have been tapped and drained by somebody.'])
f = b.floor('Ground', 30, 14)
f.room('Tasting room', 0, 0, 12, 10, 'wood').room('Kitchen', 0, 10, 12, 4, 'tile').room('Barrel barn', 14, 0, 16, 14, 'conc')
f.door(5, 0, 'h', 1.8, ext=True).door(12, 5, 'v', 1.2).door(14, 5, 'v', 2, ext=True).door(22, 14, 'h', 3, ext=True)
counter(f, 2, 6, 8, .8, 'bar'); f.p('S', 2.4, 6.1, 7, .5, 'glasses, guest book')
for r in range(3):
    for c in range(5): f.p('F', 15 + c * 3, 1 + r * 4.4, 2.2, 1.2, 'barrel' if r + c == 0 else '', True)
B.append(b)

b = Building('gas', 'Marlow 76', 'shop', ['Pumps dry; a hand pump rigged to the underground tank still gives a can or two.', 'The shop was cleared out, but the stockroom freezer is locked.'])
f = b.floor('Ground', 14, 10)
f.room('Shop', 0, 0, 10, 10, 'vinyl').room('Stockroom', 10, 0, 4, 10, 'conc')
f.door(4, 0, 'h', 1.8, ext=True).door(10, 7, 'v', .9).door(14, 5, 'v', .9, ext=True)
for i in range(2): shelf(f, 1.5, 3 + i * 2.5, 5)
counter(f, 7, 1, 2.4, 4); f.p('L', 7.4, 1.4, .6, .5, 'register'); f.p('L', 10.6, 6, 3, 1.4, 'locked freezer'); f.p('L', 11, 1, 2.4, .8, 'fuel cans')
B.append(b)

H_ = [house('pruitt', 'Pruitt place', 'craftsman', ['An old couple stayed. Their chairs face the window; the stove is full of ash.']),
      house('orchardhouse', 'Orchard house', 'ranch', ['The orchard manager\'s house: a ledger of nut weights, a pickup in the garage with the keys in it, no battery.']),
      house('vogel', 'Vogel house', 'bungalow', ['Flooded every winter by Muddy Creek; a waterline on the walls at knee height, silt on the floors.'])]

# ======================================================================================================== SVG renderer
def plan_svg(fl, s=20, ox=0, oy=0, title=True, labels=True):
    o = []; A = o.append
    A(f'<g transform="translate({ox},{oy})">')
    for name, x, y, w, h, flr in fl.rooms:
        A(f'<rect x="{x * s}" y="{y * s}" width="{w * s}" height="{h * s}" fill="{FLOOR[flr]}" stroke="#14161a" stroke-width="{max(2, s * .15):.1f}"/>')
    for x, y, w, h, lab in fl.holes:
        A(f'<rect x="{x * s}" y="{y * s}" width="{w * s}" height="{h * s}" fill="url(#leak)" stroke="#4d6e6a" stroke-dasharray="4 3"/>')
    for x, y, w, h, lab in fl.stairs:
        n = max(3, int((h if h > w else w) / .3)); A(f'<rect x="{x * s}" y="{y * s}" width="{w * s}" height="{h * s}" fill="#4a4640" stroke="#14161a"/>')
        for i in range(n):
            if h >= w: yy = y + h * i / n; A(f'<line x1="{x * s}" y1="{yy * s}" x2="{(x + w) * s}" y2="{yy * s}" stroke="#8a857a" stroke-width="1"/>')
            else: xx = x + w * i / n; A(f'<line x1="{xx * s}" y1="{y * s}" x2="{xx * s}" y2="{(y + h) * s}" stroke="#8a857a" stroke-width="1"/>')
        if labels: A(f'<text x="{(x + w / 2) * s}" y="{(y + h / 2) * s + 3}" font-family="Barlow Condensed" font-size="{max(8, s * .42):.0f}" fill="#ECEAE4" text-anchor="middle" font-weight="600">{lab}</text>')
    for cat, x, y, w, h, lab, rnd in fl.props:
        fill, st = CAT[cat]; sw = 2 if cat == 'L' else 1
        if rnd: A(f'<ellipse cx="{(x + w / 2) * s}" cy="{(y + h / 2) * s}" rx="{w * s / 2}" ry="{h * s / 2}" fill="{fill}" stroke="{st}" stroke-width="{sw}"/>')
        else: A(f'<rect x="{x * s}" y="{y * s}" width="{w * s}" height="{h * s}" fill="{fill}" stroke="{st}" stroke-width="{sw}" rx="1"/>')
        if lab and s >= 14 and w * s > 26:
            A(f'<text x="{(x + w / 2) * s}" y="{(y + h / 2) * s + 3}" font-family="Inter" font-size="{min(10, max(7, s * .36)):.0f}" fill="{"#14161a" if cat in "SXV" else "#ECEAE4"}" text-anchor="middle">{lab}</text>')
    for x, y, o_, l, ext, broken in fl.doors:
        if o_ == 'h': A(f'<rect x="{x * s}" y="{y * s - 3}" width="{l * s}" height="6" fill="{"#b04a34" if broken else "#cfc6ae"}"/>'); A(f'<path d="M {x * s} {y * s} A {l * s} {l * s} 0 0 1 {(x + l) * s} {(y + (-l if ext else l) * .0) * s}" fill="none" stroke="rgba(236,234,228,.35)" stroke-width="1"/>')
        else: A(f'<rect x="{x * s - 3}" y="{y * s}" width="6" height="{l * s}" fill="{"#b04a34" if broken else "#cfc6ae"}"/>')
    for x, y, o_, l, broken, boarded in fl.wins:
        col = '#8a6a44' if boarded else ('#d0533a' if broken else '#8fb4c0')
        if o_ == 'h': A(f'<rect x="{x * s}" y="{y * s - 2}" width="{l * s}" height="4" fill="{col}"/>')
        else: A(f'<rect x="{x * s - 2}" y="{y * s}" width="4" height="{l * s}" fill="{col}"/>')
    for name, x, y, w, h, flr in fl.rooms:
        if labels and s * min(w, h) > 40 and name:
            A(f'<text x="{x * s + 5}" y="{y * s + 13}" font-family="Barlow Condensed" font-size="{min(13, max(9, s * .5)):.0f}" letter-spacing=".8" fill="rgba(236,234,228,.8)" font-weight="600">{name.upper()}</text>')
    A('</g>'); return ''.join(o)

DEFS = '<defs><pattern id="leak" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="rgba(77,110,106,.25)"/><rect width="1.5" height="6" fill="rgba(77,110,106,.7)"/></pattern></defs>'
def svg(fl, s, label=None):
    W, H = fl.w * s, fl.h * s
    return f'<svg viewBox="-4 -4 {W + 8} {H + 8}" width="{W + 8:.0f}" height="{H + 8:.0f}" role="img" aria-label="{label or fl.name} floor plan" style="display:block">{DEFS}{plan_svg(fl, s)}</svg>'
BY = {b.id: b for b in B}
