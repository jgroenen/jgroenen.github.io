/**
 * Haalt voorbije events weg (de lijst wordt maar eens per dag gebouwd)
 * en houdt er hooguit data-limit over. Weghalen in plaats van verbergen,
 * zodat :last-child-stijlen (zoals de fade) op de juiste kaart vallen.
 * Events die vandaag (ook) plaatsvinden krijgen het label "Vandaag".
 */
export default function initEvents() {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startOfTomorrow = new Date(startOfToday);
    startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);

    for (const list of document.querySelectorAll('[data-events]')) {
        const limit = Number(list.dataset.limit) || Infinity;
        let shown = 0;
        for (const card of list.querySelectorAll('[data-eind]')) {
            if (new Date(card.dataset.eind) < startOfToday || shown >= limit) {
                card.remove();
                continue;
            }
            shown++;
            if (new Date(card.dataset.start) < startOfTomorrow) {
                const kicker = card.querySelector('.card-kicker');
                const label = document.createElement('strong');
                label.className = 'event-today';
                label.textContent = 'Vandaag';
                kicker?.prepend(label, ' · ');
            }
        }
        const empty = list.querySelector('.events-empty');
        if (empty) empty.hidden = shown > 0;
    }
}
