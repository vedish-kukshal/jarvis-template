# Design: the briefing on the light

- **References.** [Sol](https://hellosol.app): the product as one white sheet floating on a sunrise aurora, a large regular-weight serif, and its entrance and scroll timings, measured live. [Interlude](https://interludeapp.net): the product in the middle with engraved hands reaching in from both edges, and one big calm sentence under it whose last line carries the weight. The teardown, with every measured value: [design/teardown.md](design/teardown.md).
- **White `#fffefb`, ink `#2a211b`.** A white page, as on Sol, warmed by a hair. Second ink `#5f5249` (7:1), third ink `#716459` (5.6:1 on white, and 4.5 or more over the aurora, measured), rules `#eee6dc`.
- **Sunrise coral `#c4472b`, the one accent.** It marks the one thing to act on: the one solid button (a pill, white on it at 4.9:1) and today's note in the figure.
- **The aurora.** Light only, never text, never a state: a yellow core `#ffe9a3`, apricot `#ffb47e` and coral pink `#ff9a8f` around it, rose `#f7a8d8` low down, and dusk blue `#a4ceff` lobes at the sheet's lower corners. No lilac: the light never reads as a purple-to-blue wash. It sits behind the sheet, never behind a sentence.
- **Green `#2f7a4d` means done, red `#b42318` means owed or failed.** Nothing else uses either.
- **Type.** Source Serif 4 Display at 400 for every headline, tracked in (-0.03em): no bold, no italic. The hero sentence steps from the third ink to ink instead of changing weight. Atkinson Hyperlegible Next at 500 for the rest, 600 for labels and buttons. Both open licence, self-hosted in `docs/look/fonts`.
- **The pictures.** Two public-domain hands, an 1813 etching and Goltzius's 1588 drawing, lifted from their paper and multiplied onto the page so the light shows through. Where they come from and under what licence: [credits.md](credits.md).
- **Space.** 4 px steps on an 8 px rhythm: 8, 16, 24, 32, 48, 64, 96, 128. Reading text stops at 62 characters.
- **Shape.** One white sheet per screen on the light, radius 16, with a hairline and a long warm shadow. Buttons are pills, 48 px tall.
- **Motion.** One easing family, Sol's measured `cubic-bezier(.22, 1, .36, 1)` (GSAP's `power4.out`).
  - The site's hero comes in all at once, in Sol's measured timings: everything fades over 1 s and travels 28 px over 1.2 s, the hands reaching in from their edges, then the sheet's rows follow 60 ms apart.
  - The page is one day told in scroll. The hero is pinned: the hands draw back, and the sheet turns from session start into session end, one line at a time. The page then dims to night for the recorded run, a second pinned sequence in five steps.
  - The next morning's paper slides up over it. Two more pinned scenes follow: three complaints, each crossed by the vault file that answers it, then the pile of notes, read from and written to. Each section after the run is a sheet laid over the one before. The walkthrough grows to full width, and a night panel rises over the start section to end the page.
  - A frosted pill nav floats in after the hero. Blocks fade, rise and un-blur as they arrive, titles fade up and away before they reach the nav, and links between views use a View Transition.
  - Controls press to 0.97, and hover only where there's a mouse.
  - Reduced motion keeps short fades and moves nothing: the same layout, overlaps and sizes, with nothing pinned or scrubbed. Transform and opacity carry the motion, and the reveals add a small blur.
- **The site** (`npm run site`), the page after setup and the figure page wear the same look.
- **On a phone, the app screens look native.** The setup page has a 44 px frosted top bar whose title collapses in as you scroll, a 49 px tab bar of its steps with the selected one filled, large serif titles and inset grouped lists in the system's own type, with a press of about 100 ms and a step change of 350 ms. The page after setup reads in the system type too. Details: [design/teardown.md](design/teardown.md), section 7.
