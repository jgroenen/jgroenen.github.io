// De laptopklep: de achtergrond van de site, helemaal volgeplakt met de stickers
// van de laptop in de kop, als een oude tv met slechte ontvangst. De klep staat
// stil; de inhoud scrollt eroverheen. Stijl: css/stickers.css.
//
// Zuinig getekend:
// - Alle stickers worden één keer getekend in een klein vierkant canvas, dat
//   over het hele venster wordt uitgerekt: vanzelf vaag, en op een breed scherm
//   lekker breed getrokken. Een ander venster rekt gewoon mee. Over het canvas
//   ligt een raster; in elk vakje een sticker met een willekeurige draaiing en
//   plek in de stapel. Elke paginalading een andere klep. Het tikje minder
//   kleur wordt ook één keer in het canvas uitgerekend.
// - De tv-storing tekent het script zelf: het zichtbare canvas is een kopie
//   van het plakvel, in horizontale stroken die een stukje opzij liggen. Twee
//   soorten storing:
//   - trapje: vanaf een paar hoogtes schuift het beeld eronder telkens 1px
//     extra naar links, zoals een haperende beeldlijn die doorwerkt en niet
//     terugcorrigeert;
//   - storingsband: af en toe trekt één band met harde randen een stuk opzij.
// - Sneeuw: één veld zachte ruis, twee keer zo groot als het canvas en één
//   keer gemaakt; twaalf keer per seconde ligt er een willekeurige uitsnede
//   over het beeld. Grove korrel, en hij vervormt mee met de storing.
// Wie minder beweging wil (prefers-reduced-motion) krijgt een stilstaande klep.
// Draait er een algoritme op de laptop in de kop, dan laat de klep dat zien in
// plaats van de stickers (toonBron).

// Het plakvel: een vierkant van zoveel pixels, uitgerekt over het venster
const GROOTTE = 200;
// Afstand tussen de vakjes van het raster, in pixels van het plakvel; kleiner is voller
const VAKJE = 35;
// Schaal van de stickers in het plakvel ten opzichte van de laptop
const SCHAAL = 1.2;
// Hoeveel kleur er overblijft (1 is alles)
const KLEUR = 0.7;

// De stickers, in de maten van de laptop (px bij --s: 1px, zie css/stickers.css).
// vorm: rechthoek (standaard), rond (afgeronde hoeken, r) of cirkel.
// lagen: plaatjes, gecentreerd, b breed met verhouding v (hoogte/breedte); of
// tegels (een patroon van b breed).
const STICKERS = {
    'tiltshift': { w: 50, h: 50, kans: 3, lagen: [{ src: '/img/stickers/tiltshift-sticker.svg', b: 50, v: 0.987 }] },
    'codefornl': { w: 100, h: 22, kans: 3, lagen: [{ src: '/img/stickers/codefornl-sticker.svg', b: 100, v: 0.244 }] },
    'publiccode': { w: 40, h: 40, kans: 3, lagen: [{ src: '/img/stickers/publiccode-sticker.png', b: 40, v: 1 }] },
    'opensourcewerken': { w: 32, h: 32, kans: 3, lagen: [{ src: '/img/stickers/opensourcewerken-sticker.png', b: 32, v: 1.01 }] },
    'hacker-patch': { w: 40, h: 40, kans: 3, lagen: [{ src: '/img/stickers/hacker-patch-sticker.svg', b: 42, v: 1 }] },
    // Doorzichtig plastic: lichte waas, logo, glansstreep
    'opennederland': {
        w: 104, h: 24, kans: 2, vulling: 'rgba(255, 255, 255, .05)', glans: true,
        lagen: [{ src: '/img/stickers/opennederland-sticker.png', b: 92, v: 0.2 }],
    },
    'mastodon': { w: 40, h: 40, kans: 3, vorm: 'cirkel', vulling: '#fff', lagen: [{ src: '/img/stickers/mastodon-sticker.svg', b: 24, v: 1.053 }] },
    'codeberg': { w: 96, h: 30, kans: 3, vorm: 'rond', r: 4, vulling: '#fff', lagen: [{ src: '/img/stickers/codeberg-sticker.svg', b: 84, v: 0.294 }] },
    'forgejo': { w: 40, h: 40, kans: 3, vorm: 'cirkel', vulling: '#fff', lagen: [{ src: '/img/stickers/forgejo-sticker.svg', b: 28, v: 1 }] },
    'voxit': { w: 72, h: 32, kans: 3, vorm: 'rond', r: 4, vulling: '#fff', lagen: [{ src: '/img/stickers/voxit-sticker.svg', b: 62, v: 0.369 }] },
    // Zeldzaam; op de klep stilstaand. De schilfers komen uit css/stickers.css
    'glitter': {
        w: 30, h: 30, kans: 1, max: 6, vorm: 'cirkel', vulling: 'glitter',
        lagen: [
            { tegel: '--glitter-lila', b: 32 },
            { tegel: '--glitter-licht', b: 32 },
            { tegel: '--glitter-holo', b: 32 },
            { src: '/img/stickers/opensourcewerken-glitter-tekst.png', b: 30, v: 1.01 },
        ],
    },
};

// Kleine voorspelbare toevalsgenerator (mulberry32): zelfde seed, zelfde klep
function toeval(seed) {
    return function () {
        seed |= 0;
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function laad(src) {
    return new Promise((klaar) => {
        const img = new Image();
        img.onload = () => klaar(img);
        img.onerror = () => klaar(null);
        img.src = src;
    });
}

// De schilfers van de glittersticker staan als data-URL in css/stickers.css
function glitterTegels() {
    const proef = document.createElement('span');
    proef.className = 'sticker sticker-glitter';
    proef.style.display = 'none';
    document.body.append(proef);
    const stijl = getComputedStyle(proef);
    const tegels = {};
    for (const naam of ['--glitter-lila', '--glitter-licht', '--glitter-holo']) {
        const waarde = stijl.getPropertyValue(naam).trim();
        tegels[naam] = waarde.replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
    }
    proef.remove();
    return tegels;
}

// Een CSS-achtig lineair verloop (hoek in graden, 0 = naar boven) over een vak
function verloop(ctx, hoek, w, h, stops) {
    const a = (hoek * Math.PI) / 180;
    const dx = Math.sin(a), dy = -Math.cos(a);
    const lengte = Math.abs(w * dx) + Math.abs(h * dy);
    const g = ctx.createLinearGradient(-dx * lengte / 2, -dy * lengte / 2, dx * lengte / 2, dy * lengte / 2);
    for (const [plek, kleur] of stops) g.addColorStop(plek, kleur);
    return g;
}

function vormPad(ctx, soort, w, h, s) {
    ctx.beginPath();
    if (soort.vorm === 'cirkel') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (soort.vorm === 'rond') ctx.roundRect(-w / 2, -h / 2, w, h, soort.r * s);
    else ctx.rect(-w / 2, -h / 2, w, h);
}

// Teken één sticker, midden op (x, y), gedraaid, met s canvaspx per laptoppx
function tekenSticker(ctx, soort, plaatjes, x, y, draai, s) {
    const w = soort.w * s, h = soort.h * s;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((draai * Math.PI) / 180);
    vormPad(ctx, soort, w, h, s);
    ctx.clip();
    if (soort.vulling === 'glitter') {
        const g = ctx.createRadialGradient(-0.15 * w, -0.2 * h, 0, -0.15 * w, -0.2 * h, 0.955 * w);
        g.addColorStop(0, '#c9c0dd');
        g.addColorStop(0.5, '#8f82b0');
        g.addColorStop(1, '#645887');
        ctx.fillStyle = g;
        ctx.fillRect(-w / 2, -h / 2, w, h);
    } else if (soort.vulling) {
        ctx.fillStyle = soort.vulling;
        ctx.fillRect(-w / 2, -h / 2, w, h);
    }
    for (const laag of soort.lagen) {
        const img = plaatjes.get(laag.src || laag.tegel);
        if (!img) continue;
        if (laag.tegel) {
            const patroon = ctx.createPattern(img, 'repeat');
            const k = (laag.b * s) / (img.naturalWidth || 32);
            patroon.setTransform(new DOMMatrix().translateSelf(-w / 2, -h / 2).scaleSelf(k));
            ctx.fillStyle = patroon;
            ctx.fillRect(-w / 2, -h / 2, w, h);
        } else {
            const bw = laag.b * s, bh = bw * laag.v;
            ctx.drawImage(img, -bw / 2, -bh / 2, bw, bh);
        }
    }
    if (soort.glans) {
        ctx.fillStyle = verloop(ctx, 160, w, h, [[0, 'rgba(255,255,255,.18)'], [0.35, 'rgba(255,255,255,.04)'], [0.55, 'rgba(255,255,255,0)'], [1, 'rgba(255,255,255,.08)']]);
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = verloop(ctx, 100, w, h, [[0.18, 'rgba(255,255,255,0)'], [0.22, 'rgba(255,255,255,.14)'], [0.3, 'rgba(255,255,255,0)']]);
        ctx.fillRect(-w / 2, -h / 2, w, h);
    }
    ctx.restore();
}

export default async function plakLaptopklep() {
    const klep = document.createElement('div');
    klep.className = 'laptopklep';
    klep.setAttribute('aria-hidden', 'true');
    const scherm = document.createElement('canvas');
    scherm.className = 'laptopklep-beeld';
    klep.append(scherm);
    document.body.prepend(klep);

    const beweging = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const seed = Math.floor(Math.random() * 2 ** 32);
    const namen = Object.keys(STICKERS);
    const totaleKans = namen.reduce((som, naam) => som + STICKERS[naam].kans, 0);

    // Alle plaatjes één keer laden
    const tegels = glitterTegels();
    const bronnen = new Set();
    for (const soort of Object.values(STICKERS)) {
        for (const laag of soort.lagen) bronnen.add(laag.src || laag.tegel);
    }
    const plaatjes = new Map(await Promise.all([...bronnen].map(async (bron) =>
        [bron, await laad(tegels[bron] || bron)])));

    const vel = document.createElement('canvas');
    let breedte = 0, hoogte = 0;
    const sneeuw = document.createElement('canvas');

    // Een veld zachte grijze ruis: grijs rond het midden, licht doorzichtig
    function maakSneeuw() {
        sneeuw.width = breedte * 2;
        sneeuw.height = hoogte * 2;
        const ctx = sneeuw.getContext('2d');
        const data = ctx.createImageData(sneeuw.width, sneeuw.height);
        for (let i = 0; i < data.data.length; i += 4) {
            const grijs = 40 + Math.random() * 176;
            data.data[i] = data.data[i + 1] = data.data[i + 2] = grijs;
            data.data[i + 3] = 46;
        }
        ctx.putImageData(data, 0, 0);
    }

    // De storing: hoogtes (0 tot 1) waar het trapje een stap maakt, en een band
    let trapje = [];
    let band = null;

    // Het plakvel: alle stickers, één keer getekend
    function plak() {
        breedte = hoogte = GROOTTE;
        vel.width = scherm.width = breedte;
        vel.height = scherm.height = hoogte;
        const ctx = vel.getContext('2d');
        const random = toeval(seed);
        const geteld = {};
        const stickers = [];
        for (let y = 0; y < hoogte + VAKJE; y += VAKJE) {
            for (let x = 0; x < breedte + VAKJE; x += VAKJE) {
                const [dx, dy, keuze, draai, stapel] = Array.from({ length: 5 }, random);
                let naam;
                let rest = keuze * totaleKans;
                for (naam of namen) {
                    rest -= STICKERS[naam].kans;
                    if (rest < 0) break;
                }
                if (STICKERS[naam].max && (geteld[naam] || 0) >= STICKERS[naam].max) naam = 'tiltshift';
                geteld[naam] = (geteld[naam] || 0) + 1;
                stickers.push({ naam, x: x + (dx - 0.5) * VAKJE, y: y + (dy - 0.5) * VAKJE, draai: draai * 50 - 25, stapel });
            }
        }
        // Wie later komt, ligt erbovenop
        for (const st of stickers.sort((a, b) => a.stapel - b.stapel)) {
            tekenSticker(ctx, STICKERS[st.naam], plaatjes, st.x, st.y, st.draai, SCHAAL);
        }
        minderKleur(ctx);
        maakSneeuw();
        toon();
    }

    // Een tikje minder kleur: elke pixel een stuk richting zijn grijswaarde
    function minderKleur(ctx) {
        const beeld = ctx.getImageData(0, 0, breedte, hoogte);
        const px = beeld.data;
        for (let i = 0; i < px.length; i += 4) {
            const grijs = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
            px[i] = grijs + KLEUR * (px[i] - grijs);
            px[i + 1] = grijs + KLEUR * (px[i + 1] - grijs);
            px[i + 2] = grijs + KLEUR * (px[i + 2] - grijs);
        }
        ctx.putImageData(beeld, 0, 0);
    }

    // Een ander beeld op de klep, zoals het scherm van de laptop als daar een
    // algoritme draait: bij elke verversing wordt het in het plakvel gekopieerd
    let bron = null;
    function haalBron() {
        if (!bron) return;
        const ctx = vel.getContext('2d');
        ctx.drawImage(bron, 0, 0, breedte, hoogte);
        minderKleur(ctx);
    }

    // Het zichtbare beeld: het plakvel met sneeuw erover, in stroken, elk met
    // zijn eigen verschuiving (in schermpx; positief is naar links)
    function toon() {
        haalBron();
        const ctx = scherm.getContext('2d');
        ctx.clearRect(0, 0, breedte, hoogte);
        const grenzen = new Set([0, hoogte]);
        for (const stap of trapje) grenzen.add(Math.round(stap * hoogte));
        if (band) {
            grenzen.add(Math.round(band.van * hoogte));
            grenzen.add(Math.min(hoogte, Math.round(band.tot * hoogte)));
        }
        const rijen = [...grenzen].sort((a, b) => a - b);
        // Canvaspixels per schermpixel in de breedte (het canvas is uitgerekt)
        const perPx = breedte / (scherm.clientWidth || innerWidth);
        // Een willekeurige uitsnede van het ruisveld
        const rx = Math.floor(Math.random() * breedte);
        const ry = Math.floor(Math.random() * hoogte);
        for (let i = 0; i < rijen.length - 1; i++) {
            const y0 = rijen[i], y1 = rijen[i + 1];
            if (y1 <= y0) continue;
            const midden = (y0 + y1) / 2 / hoogte;
            let opzij = trapje.filter((stap) => stap < midden).length;
            if (band && midden > band.van && midden < band.tot) opzij += band.opzij;
            ctx.drawImage(vel, opzij * perPx, y0, breedte, y1 - y0, 0, y0, breedte, y1 - y0);
            if (beweging) ctx.drawImage(sneeuw, rx + opzij * perPx, ry + y0, breedte, y1 - y0, 0, y0, breedte, y1 - y0);
        }
        klep.classList.add('aan');
    }

    // Om de zoveel tijd een nieuw trapje met 0 tot 3 stappen; vaak even niets
    function nieuwTrapje() {
        const stappen = Math.random() < 0.45 ? 0 : 1 + Math.floor(Math.random() * 3);
        trapje = Array.from({ length: stappen }, Math.random);
        if (!document.hidden) toon();
        setTimeout(nieuwTrapje, 80 + Math.random() * 320);
    }

    // Af en toe een storingsband: een strook die 4 tot 8px links of rechts ligt
    function nieuweBand() {
        if (Math.random() < 0.2) {
            const van = Math.random();
            band = { van, tot: van + 0.03 + Math.random() * 0.12, opzij: (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 4) };
        } else {
            band = null;
        }
        if (!document.hidden) toon();
        setTimeout(nieuweBand, 260);
    }

    plak();
    if (beweging) {
        nieuwTrapje();
        nieuweBand();
        // De sneeuw in een vast ritme, los van de storing
        setInterval(() => {
            if (!document.hidden) toon();
        }, 1000 / 12);
    }

    return {
        // Laat voortaan dit canvas zien in plaats van de stickers. Alleen met
        // beweging: wie minder beweging wil, houdt de stilstaande stickers
        toonBron(canvas) {
            if (beweging) bron = canvas;
        },
    };
}
