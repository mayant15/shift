# YouTube Pitch Shifter (Firefox)

A tiny Firefox extension that transposes YouTube audio up or down in **semitone**
intervals, *without* changing the playback speed. Made for playing along with
songs on guitar when you don't feel like retuning.

> Except this little note, the entirety of this is AI-generated. It's working for me so far, but no guarantees.

## Install (temporary, for development)

1. Open Firefox and go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select the `manifest.json` file in this folder.
4. Open any YouTube video. A small panel appears in the bottom-right corner.

The add-on stays loaded until you restart Firefox. To make it permanent you'd
need to sign it through addons.mozilla.org (or use Firefox Developer Edition /
Nightly with `xpinstall.signatures.required` set to `false`).

## Usage

- **−** / **+** buttons: shift down / up one semitone.
- **reset**: back to the original pitch.
- **×**: collapse the panel.

Keyboard shortcuts (work anywhere on the page):

- `Alt + ↑` — up a semitone
- `Alt + ↓` — down a semitone
- `Alt + 0` — reset

Range is clamped to ±12 semitones (one octave each way).

## How it works

The extension hooks the YouTube `<video>` element via
`AudioContext.createMediaElementSource()` and routes the audio through a
Jungle-style granular pitch shifter (Chris Wilson's algorithm — two crossfaded,
modulated delay lines). Speed/tempo are preserved; only pitch changes.

Quality is good for ±5 semitones, which covers basically every "tune-down a
half/whole step" scenario. Larger shifts still work but you'll start to hear
mild granular/comb artefacts — that's just the nature of doing real-time pitch
shift in the browser without a full phase vocoder.

## Files

- `manifest.json` – WebExtension manifest (MV2, Gecko)
- `content.js`   – Audio graph + UI, injected into YouTube pages
- `styles.css`   – Panel styling
- `icon.svg`     – Toolbar / about-addons icon
