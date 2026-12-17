// Bookmarks: haalt live mijn Mastodon-posts met #bookmark, #bookmarks, #leestip, #kijktip, #tooltip of
// #luistertip op, van al mijn accounts (ACCOUNTS), en toont ze als kaarten in elk element met [data-bookmarks].
// data-bookmarks-limit="3" toont er een paar compact (voor de homepage), met links naar
// /bookmarks/#anker. Op /bookmarks/ zelf krijgt elke kaart een id, zodat /bookmarks/#anker
// er direct naartoe gaat.
//
// Regels voor een post:
// - De eerste link die geen hashtag of mention is, is de bookmark (een gequote post, RE: ..., telt niet).
// - Titel: tekst "tussen aanhalingstekens" aan het begin van de post, anders de titel van de
//   linkkaart, anders iets uit de URL.
// - Soort: #leestip, #kijktip, #luistertip of #tooltip; anders Kijktip voor video, Leestip voor de rest.
// - Samenvatting: de tekst van de post zonder links en zonder de tags hierboven aan begin en eind,
//   of anders de omschrijving van de linkkaart.
// - Afbeelding: die van de linkkaart, anders de eerste afbeelding in de post.

const ACCOUNTS = [
    { instance: "social.codefor.nl", acct: "johan" },
    { instance: "mastodon.social", acct: "jpagroenen" },
    { instance: "mastodon.nl", acct: "jpagroenen" },
];
const TAGS = ["bookmark", "bookmarks", "leestip", "kijktip", "luistertip", "tooltip"];
const SOORTEN = { luistertip: "Luistertip", kijktip: "Kijktip", tooltip: "Tooltip", leestip: "Leestip" };
const KIJKHOSTS = ["youtube.com", "youtu.be", "vimeo.com"];
const PAGINA = "/bookmarks/";

const host = (url) => {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return "";
    }
};

async function json(url) {
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
}

async function postsVan({ instance, acct }) {
    const { id } = await json(`https://${instance}/api/v1/accounts/lookup?acct=${acct}`);
    const perTag = await Promise.all(
        TAGS.map(async (tag) => {
            const posts = [];
            let maxId = "";
            for (;;) {
                const batch = await json(
                    `https://${instance}/api/v1/accounts/${id}/statuses?tagged=${tag}&limit=40${maxId && `&max_id=${maxId}`}`
                );
                posts.push(...batch);
                if (batch.length < 40) return posts;
                maxId = batch[batch.length - 1].id;
            }
        })
    );
    return perTag.flat();
}

function doc(content) {
    const d = new DOMParser().parseFromString(`<div>${content}</div>`, "text/html");
    d.querySelectorAll(".quote-inline").forEach((q) => q.remove());
    return d.body.firstChild;
}

function externeLink(root) {
    const a = [...root.querySelectorAll("a[href]")].find((a) => !/mention|hashtag/.test(a.className));
    return a ? a.href : null;
}

function tekst(root) {
    const r = root.cloneNode(true);
    r.querySelectorAll("a").forEach((a) => {
        a.replaceWith(/mention|hashtag/.test(a.className) ? a.textContent : "");
    });
    r.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    r.querySelectorAll("p").forEach((p) => p.append("\n"));
    const soort = `#(?:${[...TAGS, ...Object.keys(SOORTEN)].join("|")})\\b`;
    let t = r.textContent
        .replace(/[ \t]+/g, " ")
        .replace(/[ \t]+([)\].,;:!?])/g, "$1")
        .replace(/\s*\n\s*/g, "\n")
        .trim()
        .replace(new RegExp(`^(?:${soort}[\\s:–-]*)+`, "i"), "")
        .replace(new RegExp(`(?:\\s*${soort})+\\s*$`, "i"), "")
        .replace(/^[\s:–-]+|[\s:–-]+$/g, "");
    if (!t.replace(/[#@][\w.@-]+/g, "").replace(/[\s:–,-]/g, "")) return "";
    return t;
}

const hoofdletter = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function mastodonPost(url) {
    const delen = new URL(url).pathname.split("/").filter(Boolean);
    if (delen.length === 2 && /^@[^@/]+(@[^@/]+)?$/.test(delen[0]) && /^\d+$/.test(delen[1])) {
        return `Post van ${delen[0].split("@").length === 3 ? delen[0] : `${delen[0]}@${host(url)}`}`;
    }
    return null;
}

function bron(url) {
    const eerste = new URL(url).pathname.split("/")[1] || "";
    const m = eerste.match(/^@[^@/]+@([^@/]+)$/);
    return m ? m[1] : host(url);
}

function titelUitUrl(url) {
    const u = new URL(url);
    const delen = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    for (const d of delen.reverse()) {
        const w = d
            .replace(/\.\w+$/, "")
            .replace(/[-_]+(\d+|[0-9a-f]{8,})$/, "")
            .replace(/[-_]+/g, " ")
            .trim();
        if (w.split(" ").length >= 2) return hoofdletter(w);
    }
    return (host(url) + u.pathname).replace(/\/$/, "");
}

function slug(t) {
    return (
        t
            .normalize("NFKD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 60)
            .replace(/-$/, "") || "bookmark"
    );
}

function bookmark(post) {
    if (post.reblog || post.visibility !== "public") return null;
    const root = doc(post.content);
    const url = externeLink(root);
    if (!url) return null;
    const tags = post.tags.map((t) => t.name.toLowerCase());
    let card = post.card || {};
    if (card.url && host(card.url) !== host(url)) card = {};

    let omschrijving = tekst(root);
    let titel = null;
    const m = omschrijving.match(/^["“„”](.+?)["”“]\s*/s);
    if (m) {
        titel = m[1].trim();
        omschrijving = omschrijving.slice(m[0].length);
    }
    const kaarttitel = (card.title || "").trim();
    titel = titel || (kaarttitel.toLowerCase() !== host(url) && kaarttitel) || mastodonPost(url) || titelUitUrl(url);
    const soort =
        Object.entries(SOORTEN).find(([tag]) => tags.includes(tag))?.[1] ||
        (KIJKHOSTS.includes(host(url)) ? "Kijktip" : "Leestip");
    const media = post.media_attachments.find((a) => a.type === "image");
    return {
        titel,
        soort,
        url,
        bron: bron(url),
        omschrijving: hoofdletter(omschrijving || (card.description || "").trim()),
        afbeelding: card.image || media?.preview_url || null,
        datum: new Date(post.created_at),
        post: post.url,
        tags: post.tags
            .map((t) => t.name)
            .filter((t) => !TAGS.includes(t.toLowerCase()) && !(t.toLowerCase() in SOORTEN)),
    };
}

function el(tag, attrs = {}, ...kinderen) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v != null) e.setAttribute(k, v);
    }
    e.append(...kinderen.filter((k) => k != null && k !== ""));
    return e;
}

const datum = (d) => d.toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });
const extern = { target: "_blank", rel: "noopener" };

function kaart(b, compact) {
    const logo = el(
        "div",
        { class: `card-logo${b.afbeelding ? " card-logo-cover" : ""}` },
        el("img", { src: b.afbeelding || "/img/johan-groenen-tiltshift-image.png", width: 48, height: 48, alt: "", loading: "lazy" })
    );
    if (compact) {
        return el(
            "div",
            { class: "card card-compact" },
            el(
                "div",
                { class: "card-inner" },
                logo,
                el(
                    "div",
                    { class: "card-body" },
                    el("h2", {}, el("span", { class: "card-kicker" }, b.soort), el("br"), el("a", { href: `${PAGINA}#${b.anker}` }, b.titel)),
                    el("p", { class: "card-subtitle" }, b.bron)
                )
            )
        );
    }
    return el(
        "div",
        { class: "card bookmark", id: b.anker },
        el(
            "div",
            { class: "card-inner" },
            logo,
            el(
                "div",
                { class: "card-body" },
                el(
                    "h2",
                    {},
                    el("span", { class: "card-kicker" }, b.soort),
                    el("br"),
                    el("a", { href: b.post, ...extern }, b.titel)
                ),
                el(
                    "p",
                    { class: "card-subtitle" },
                    b.bron,
                    " · ",
                    el("a", { href: b.post, ...extern }, datum(b.datum))
                ),
                b.omschrijving && el("p", { class: "card-quote" }, b.omschrijving),
                b.tags.length ? el("p", { class: "bookmark-tags" }, b.tags.map((t) => `#${t}`).join(" ")) : null
            )
        )
    );
}

let alle;
function ophalen() {
    alle ??= Promise.allSettled(ACCOUNTS.map(postsVan)).then((uitkomsten) => {
        const gezien = new Set();
        const lijst = uitkomsten
            .flatMap((u) => (u.status === "fulfilled" ? u.value : []))
            .filter((p) => !gezien.has(p.url) && gezien.add(p.url))
            .map(bookmark)
            .filter(Boolean)
            .sort((a, b) => b.datum - a.datum);
        const ankers = new Map();
        for (const b of lijst) {
            const basis = slug(b.titel);
            const n = (ankers.get(basis) || 0) + 1;
            ankers.set(basis, n);
            b.anker = n > 1 ? `${basis}-${n}` : basis;
        }
        return { lijst, mislukt: uitkomsten.filter((u) => u.status === "rejected").length };
    });
    return alle;
}

async function toon(houder) {
    const limit = Number(houder.dataset.bookmarksLimit) || 0;
    const status = houder.querySelector(".bookmarks-status");
    try {
        const { lijst, mislukt } = await ophalen();
        const kaarten = (limit ? lijst.slice(0, limit) : lijst).map((b) => kaart(b, limit > 0));
        houder.append(...kaarten);
        if (status) {
            status.textContent = mislukt && !limit ? "Niet alle accounts konden worden geladen; misschien ontbreken er een paar." : "";
            status.hidden = !status.textContent;
        }
        if (!limit && location.hash) {
            const doel = document.getElementById(decodeURIComponent(location.hash.slice(1)));
            if (doel) {
                doel.classList.add("bookmark-doel");
                doel.scrollIntoView({ block: "start" });
            }
        }
    } catch (e) {
        if (status) status.textContent = "De bookmarks konden niet worden geladen.";
        console.error(e);
    }
}

document.querySelectorAll("[data-bookmarks]").forEach(toon);

addEventListener("hashchange", () => {
    document.querySelectorAll(".bookmark-doel").forEach((d) => d.classList.remove("bookmark-doel"));
    document.getElementById(decodeURIComponent(location.hash.slice(1)))?.classList.add("bookmark-doel");
});
