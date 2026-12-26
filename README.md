# PinG

Rhythm table tennis. Hit the ball on the beat: https://drchoi2019.github.io/ping/

| | Backhand | Forehand |
|---|---|---|
| Drive | Q | W |
| Cut | A | S |

Two-key mode: F is backhand, J is forehand. Press on the beat for a drive; hold early and let go on the beat for a cut.

Return a drive with a drive and a cut with a cut. 15 stages, an endless medley, and your own music on a computer.

- `mac/build.sh` builds the Mac app, `android/` is the Android app. Both bundle the same web files.
- `node test/sim.js` checks rhythm and rules with a bot.
- `node release.js 1.2` stamps a new version before a push. The apps then offer the update. `node release.js 1.2 web` updates only the web page.
- Ball sounds are CC0 recordings, see `samples/CREDITS.txt`.
