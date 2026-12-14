# Credits

The template's own code and notes are under the MIT licence ([LICENSE](../LICENSE)). The files below are not. Each one keeps its own licence, given here as it stands on the file's own page. Every licence was checked there on 2026-12-10.

## Images

### The left hand

- **Files:** `site/src/media/hand-left-900.webp`, `site/src/media/hand-left-480.webp`
- **Work:** *Studie van een hand* (Study of a hand), an etching by Joannes Bemme after a drawing by David Pièrre Giottino Humbert de Superville, 1813. Rijksmuseum, Amsterdam, RP-P-1878-A-515.
- **Licence:** CC0 1.0, the Rijksmuseum's public domain dedication. No attribution is required; it's given anyway.
- **Source:** https://commons.wikimedia.org/wiki/File:Studie_van_een_hand,_RP-P-1878-A-515.jpg
- **Museum record:** http://hdl.handle.net/10934/RM0001.collect.77726
- **Checked:** on the Commons file page, 2026-12-10: CC0 1.0 Universal, and the record's own rights field reads "Publiek domein".
- **Changed:** cropped, lifted from its paper, recoloured to one warm ink, and faded out at the wrist.

### The right hand

- **Files:** `site/src/media/hand-right-900.webp`, `site/src/media/hand-right-480.webp`
- **Work:** *Goltzius's Right Hand*, Hendrick Goltzius, 1588. Pen and brown ink, drawn in the manner of an engraving. Teylers Museum, Haarlem, N 058.
- **Licence:** public domain. The work's author died in 1617 (PD-old). A faithful photograph of it adds no new copyright (PD-Art).
- **Source:** https://commons.wikimedia.org/wiki/File:Goltzius%27s_right_Hand.jpg
- **Museum record:** https://www.teylersmuseum.nl/nl/collectie/kunst/n-058-goltzius-rechterhand
- **Checked:** on the Commons file page, 2026-12-10: public domain (PD-old-100 and PD-Art), marked with the Public Domain Mark 1.0.
- **Changed:** mirrored so it reaches in from the right, the signature and flourish removed, lifted from its paper, recoloured to one warm ink, the plate lines taken off, and faded out at the cuff.

## Fonts

Both are self-hosted, under the SIL Open Font License 1.1. The licence text sits next to each file in `docs/look/fonts/`.

- **Source Serif 4** (display, regular): Adobe. `OFL-source-serif-4.txt`.
- **Atkinson Hyperlegible Next:** the Braille Institute of America. `OFL-atkinson-hyperlegible-next.txt`.

## Code

### GSAP

- **Files:** `site/vendor/gsap.min.js`, `site/vendor/ScrollTrigger.min.js` (version 3.15.1). The built site copies them to `vendor/`.
- **What it does:** the site's scroll moment (the hero's hands, light and sheet as the page scrolls) and the pill nav. The opening sequence is plain CSS and doesn't need it.
- **Licence:** GSAP's own standard "no charge" licence, https://gsap.com/standard-license. Copyright GreenSock, now part of Webflow. It isn't MIT or any other open-source licence. It allows free use on a site like this one, with each file's header kept as it is. It doesn't allow using GSAP to build a visual animation builder. The headers are unchanged.
- **Without it:** the page shows the same words and pictures with no motion.

### Hairline

The memory-loop figure is drawn with [Hairline](https://github.com/lucasmarkes/hairline) by lucasmarkes, under the MIT licence.

