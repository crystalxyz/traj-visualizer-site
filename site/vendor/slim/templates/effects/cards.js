/* Every card-like block of the templates and the gallery lifts and glows in its own colour; whole panels only glow
   (references/effects.css §3.1b, SlimFx.cards in effects.js). Load after effects.js on every page that shows these
   templates: the gallery, the archetype previews and each template's demo.html. New card types go in one of the two
   lists; a template that knows a card's meaning colour sets --fx-c or data-fx-c on it, otherwise it is found on hover.
   Collection cards take it from their category or kind (Collection's colorBy → Encode.plan → data-fx-c). */
(function () {
  if (!window.SlimFx) return;
  SlimFx.cards({
    cards: [
      // overview, start and collection cards
      ".lift-card", ".fcard", ".s12-card", ".rv-card", ".voice", ".co-card", ".dv-cards > *", ".dv-tile", ".dv-vcard", ".fv-card",
      // archetype previews, leaderboard and compare cards
      ".arch-ix", ".ap-fcard", ".ap-pincard", ".lb-pd-c", ".lb-pd-cards > *", ".lb-d-cards > *", ".c2x-li",
      // KPI tiles
      ".kpi", ".kp-tile", ".ch-kpi", ".dc-kpi", ".ap-kpi", ".fxp-kpi", ".nbk-tile", ".c2-tile", ".pl-tile1",
      // item and detail cards (nebula detail card, review findings, claims, terms)
      ".nbd", ".ev-claim", ".ev-rel-c", ".rd-term", ".rd-qc", ".an-card", ".sy-card", ".cl-card", ".ws-card", ".ll-card", ".pl-pc", ".pl-di", ".pl-ri",
      ".encg-case", ".flp-cmp", ".sqp-cmp", ".fxp-lcard", ".fxp-ref", ".fxc-card", ".fxc-kpi", ".fxc-code",
      // node cards in timelines, sequences, trees and flows
      ".sq-card", ".sq-sp-card", ".fl-n", ".lin-n", ".trg-gcard", ".tr-card",
      // icon, palette and theme swatch cards
      ".icx-card", ".ic-tile", ".sic-tile", ".pal-set", ".nt-card", ".pal-pv", ".thm-card", ".tp", ".nbp-si",
      // code cards
      "pre.pre", ".rd-code", ".kx-code", ".dt-json", ".fv-pre",
    ],
    panels: [".panel", ".ap-blk", ".cmp-g"],
  });
  // the Start page cards, archetype previews and collection cards also lean a little toward the pointer
  const LEAN = ".lift-card, .arch-ix, .co-card";
  addEventListener("pointerover", (e) => { const c = e.target.closest && e.target.closest(LEAN); if (c && !c.classList.contains("lean")) c.classList.add("lean"); }, { passive: true });
})();
