# git4kids

Version history for kids, for Scratch, blocks and ordinary code. It runs entirely on the kid's own computer, saves by itself all the time, and puts work together without asking. No account, no internet.

It is not Git with a friendlier face. It was designed from what kids need, and it works in another way underneath.

![A Scratch game about a crab on the left page, and its logbook with a switch beside each step on the right page](docs/book.jpg)

## Try it

You need [Node](https://nodejs.org) 22.18 or newer.

```sh
npm install
npm start
```

That builds the screens and opens git4kids in the browser. After the first time, `npm run g4k` is enough. Projects are ordinary folders in `git4kids` in the home folder: open them in Scratch, Thonny or VS Code, save as usual, and every save turns up in the logbook by itself. A project that gets a new name gets a folder with that name, once nobody is using the old one.

The language follows the computer, Danish or English, and can be changed in the settings.

## The idea

**A project is a pile of small changes, and every change has a switch.**

- Everything is saved by itself. There is no "commit" to remember.
- The logbook writes down each step. Beside every step sits a switch. Off takes out *just that step*, and what was made after it stays. If a later step was built on it, git4kids says so first.
- To try something crazy, press **Try an idea**: it gets a tab and a folder of its own. The project is not touched, and the idea keeps up with it by itself. Keep it, or put it away. It is never thrown out.
- **Undo** takes back the last thing you did, whatever it was: some typing, a switch, going back, keeping an idea.
- When two people have worked on the same project, the two piles become one. It is a pile of changes, so that cannot fail.
- If both changed the very same thing, the project **still works**: the newest is used, and a yellow note says that there are two ideas for the same place. Nobody is stopped, and it can be decided whenever they like.

How it works underneath: [docs/how-it-works.md](docs/how-it-works.md).

### How often does a kid get asked something?

`npm run month 6` plays a month for pretend teams: 20 sessions with 25 things done in each, per kid, and counts.

| The team | Saves | Asked, per kid in a month | Put together by itself | Mentioned, per kid |
| --- | ---: | ---: | ---: | ---: |
| Scratch, 2 kids, both online | 5,999 | 0.08 | 99.98% | 1.00 |
| Scratch, 2 kids, offline until the end | 5,999 | 0.08 | 99.98% | 1.00 |
| Scratch, 3 kids, offline until the end | 8,999 | 0.56 | 99.89% | 1.11 |
| Scratch, 2 kids, USB stick once a week | 5,999 | 2.08 | 99.58% | 4.00 |
| Scratch, 2 kids, always in each other's way | 5,999 | 2.75 | 99.45% | 5.67 |
| Python, 2 kids, both online | 5,930 | 0.00 | 100.00% | 0.00 |
| Python, 2 kids, offline until the end | 5,917 | 0.25 | 99.95% | 0.08 |
| Python, 3 kids, offline until the end | 8,856 | 0.78 | 99.84% | 0.33 |
| Python, 2 kids, USB stick once a week | 5,927 | 4.33 | 99.12% | 2.00 |
| Python, 2 kids, always in each other's way | 5,925 | 1.58 | 99.68% | 2.75 |

That is six teams of each kind. Kids who are online, or put their work together after each session, are asked less than once a month. A week apart with only a USB stick, or always working on the very same script, gives between one and a half and four and a half questions a month. None of them stop anybody.

"Asked" is places where two people wanted different things and somebody can pick, whenever they like. "Mentioned" is a small difference, such as 10 steps or 15, that is only noted. The simulator also checks after each month that nothing anybody made has vanished and that every computer shows the same project.

**The habits of the pretend kids are guesses.** How often two kids touch the same script is set by hand (80% of the time they keep to their own corner, and half the sessions are at the very same time). Real classes have to confirm the numbers.

## Nothing gets lost

- The history is one file per project, and it is only ever added to. No button, command or error removes anything from it.
- A change is on the disk before the screen says "Saved". If the power goes halfway through, only the half-written end is repaired; the rest is read as it was.
- Typing is noted in the browser on every key press and handed over about a second later. If the program or the browser dies, it is handed over next time.
- Settings can point to a second place, such as a USB stick or a cloud folder, where everything is kept as well. The stick can be taken out at any time: when it is back, both places get what they lack. If one copy is damaged, it is mended from the other.
- **Find** looks through everything that was ever there, in the project and in every idea, and gets it back with one press.
- Work saved from a window that has been open for a long time never takes newer work away. It lands too when the idea was kept, put away or got a new name in the meantime.
- A step can be switched off while a friend is still working on the same thing. Then the friend's work stays, and the logbook says so.
- Projects can be put away from the shelf, and come back whole.
- Files git4kids does not understand are kept byte for byte.

The tests kill the program while it writes and the browser while somebody types (`npm test`, `npm run test:browser`).

What no program can promise: if the computer itself is lost and there was no second copy and no hub, the work went with it. That is why the settings ask for a second place.

## The logbook

In Danish schools, pupils in *teknologiforståelse* keep a logbook of what they decided and why. Here the logbook is not something beside the project. It **is** the history: the steps write themselves, and the pupils add what they think, as words, pictures, drawings, sound or film.

| In the subject | Here |
| --- | --- |
| "Hvad har I besluttet? Hvorfor besluttede I dette? Hvad var det bedste og sværeste?" ([lesson plan, 6th grade](https://xn--tekforsget-6cb.dk/wp-content/uploads/2020/06/4.-FNs-verdensm%C3%A5l-prototype-6.-kl-SOM-FAG.pdf)) | "Get a question" offers these three word for word |
| Pupils keep a design logbook of what they chose and what they dropped (same plan) | Keeping an idea or putting it away asks "why?" once, and it can be skipped. The answer goes in the logbook |
| "Hvilke fejl viste nye veje?", and pupils record sound, pictures and film and say briefly what they did ([lesson plan, 3rd grade](https://xn--tekforsget-6cb.dk/wp-content/uploads/2020/06/1.-Gakkede-robotter-3.-kl-SOM-FAG.pdf)) | Also among the questions; speak, draw, take a picture or film straight into the logbook |
| Used at least at the start, in the middle and at the end ([lesson plan, 8th grade](https://xn--tekforsget-6cb.dk/wp-content/uploads/2020/09/Digital-adf%C3%A6rdsdesign-8.kl_.-dansk-15.09.20.pdf)) | Chapters, and a quiet reminder when a lot has been made and nothing written |
| Supports the spoken presentation (6th grade) | "Show it to others" turns the logbook into a slide show; it can also be printed |
| Logbook and portfolio as a basis for assessment ([the ministry's guide, 2018](https://stukuvm.dk/media/5q5kzdpa/181221-vejledning-teknologiforstaaelse.pdf)) | On a hub, the teacher reads along and leaves tips |

The [draft curriculum of June 2026](https://uvm.dk/media/n2vc3z2p/260624-fagplan-for-teknologiforstaaelse-valgfag-juni-2026.pdf), meant to take effect in 2027/2028, does not use the word *logbog*. It does ask pupils to give reasons for their choices and to let one round of testing inform the next.

## Everything Git is used for in school

| Git | git4kids |
| --- | --- |
| `commit`, `add`, `stash` | Happens by itself |
| `branch`, `switch` | Try an idea. Each idea has a folder of its own, so there is nothing to switch |
| a branch from an old commit | Try an idea from here, on any step |
| `merge` | Keep it |
| `rebase` | Not needed: an idea follows the project by itself |
| `revert` | Switch the step off |
| `reset` | Go back to here |
| `cherry-pick` | Bring over to the project |
| `diff`, `blame`, `log`, `grep` | Look at a step, who wrote what, the logbook, find |
| `bisect` | When did it break? Web pages, blocks and Scratch are tried on the page, and Python opens in a folder |
| `tag` | Star this moment |
| `clone`, `push`, `pull` | Take it with you, drop a friend's file on the shelf, or a hub |
| fork and pull request | Make my own version, and offer your changes back (on a hub) |

The screens teach the developers' word once, where it belongs. The terminal knows both: `g4k try "flying cat"` and `g4k branch`, `g4k keep` and `g4k merge`. `g4k help` lists them.

On the day somebody has outgrown it, **Take it with you, As a Git repository** gives a real one, with the whole history, the people and the merges.

## The hub

A hub is a place for a class: sharing, showing, feedback, own versions, offers, and a teacher who can read along. It is a separate program in `packages/hub`, and nothing on the kid's computer needs it. See [docs/hub.md](docs/hub.md).

```sh
npm run hub
```

## What it does not do

- Read an existing Git repository's history. Its files can be taken in, but not its past.
- Sit inside Scratch. Scratch does not tell anybody when something changes, so git4kids sees the work each time the kid **saves in Scratch**. With Scratch in the browser, it picks the file up from Downloads.
- Run Python. It is run in Thonny or whatever the kid uses. Web pages, blocks and Scratch projects run on the page.

## For developers

```
packages/core   the pile, putting together, Scratch, Blockly and text; no dependencies on screens or disks
packages/desk   the questions a screen can ask about a project, shared by the program and the hub
packages/app    the program on the kid's computer, and the g4k command
packages/web    the screens
packages/hub    the hub
```

```sh
npm run check          # types
npm test               # engine, folders, server, hub
npm run test:browser   # a real browser and a program that gets killed (needs Playwright)
npm run month          # the table above
```

No licence has been chosen yet, so for now all rights are reserved. Scratch projects are played with [TurboWarp Scaffolding](https://github.com/TurboWarp/scaffolding) (MPL-2.0). Scratch is a project of the Scratch Foundation, which has nothing to do with git4kids.
