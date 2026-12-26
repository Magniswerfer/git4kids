# How it works

## Why not Git

Git keeps snapshots and works out merges from them, at the moment of merging, with a person standing by. That gives three things kids cannot use: a merge that stops, files with `<<<<<<<` in them, and an order of steps that has to be right (save, add, commit, pull, push).

git4kids keeps *what people did*. A project is a set of changes, and what you see is worked out from the set. Putting two people's work together is putting two sets together, which always has an answer, and the same one on every computer.

## Things, changes, piles

- A file is taken apart into **things**: a line, a block, a sprite, a costume, a variable. Each keeps its identity when it is moved or changed.
- A **change** holds what one save did to them: add, set, move, take away. It also says what its maker had seen at the time, so that everybody can tell "changed after having seen yours" from "changed at the same time".
- A **pile** is all the changes of a project, with its logbook pages, stars and ideas, in one file that is only added to.
- The project on the screen = the changes that are switched on, played in an agreed order.

Switching a step off is itself a change. So is going back, and so is choosing. That is why undo works on everything, for everybody, and why nothing has to be deleted. A switch that has been switched off does not count, and neither does what it did. Redo is exactly that: the Undo is switched off. Notes in the logbook keep all their versions, so taking one out can be undone as well.

**A switch only reaches what its owner had seen.** If Bo is still working on something that Ada switches off, or Thonny still has the old file open and saves it, that work brings the thing back. Otherwise somebody would have written into nothing.

**Find knows everything that was ever there**, and "Get it back" puts it in the project again as new work, in the place it had, without disturbing what came later.

## Steps

The logbook gathers changes into steps a person would recognise: the same person, in the same place, without a long break. A star, a note or a switch ends a step. What was undone on the way is not part of the step, so its switch never brings that back. The step still says what it was after it has been switched off.

Some steps stand on others: a line inside a function needs the function. Before a step is switched off, it says which later steps go out of sight with it. They stay on, and are back the moment it is.

## Ideas

An idea is a strand of changes on top of the project. The project's own changes flow into it as they come. Keeping it adds one change that says "this strand counts now". Putting it away adds none at all. An idea can also begin at an earlier step: then its first change switches off what came later, in the idea only.

Where the idea and the project have both changed the same thing, the idea shows its own, and goes on doing so in the project from the moment it was kept.

What you see in an idea is what you get when it is kept, with one exception: an idea that began at an earlier step. Keeping it adds the idea, and what is newer in the project stays, since nobody asked for that to go. The dialog says so, and offers a tick for the other wish: to leave the newer steps out, so that the project becomes just like the idea.

Keeping says how much of the idea was seen by the one who kept it. A friend may still be working in it, offline or in a window that was left open. If that work goes well with the project it follows the idea in, and otherwise the idea opens again with the work in it. The folder of a finished idea is taken away, but its place is still watched, because an editor makes the folder again when it saves.

## When two people touch the same thing

Most of what stops Git is not a disagreement: two lines added at the same spot, a block moved while somebody else changed a number in it, a file renamed and edited. Here each of these is settled from the things themselves.

What is left is two people setting *the same thing* to *different values* without having seen each other's. Then the newest is used, so the project runs, and the other is kept as a **choice**. "Newest" goes by the clock. Numbers and small settings are only mentioned.

After things are put together, the result is tidied so that it always opens and runs. Two copies of a script that both came from the same place become one, a variable two people both made becomes one, a loop never ends up inside itself. A line that both typed again is one line with two ideas for it, not two lines.

If two ideas wait for one name and the one in use gets another name, the waiting one comes back to its place. Somebody who saves with both side by side has said that they are not two ideas for one place.

## Files from anywhere

`Game (3) FINAL.sb3` arrives from a USB stick. Which version did it grow out of? git4kids compares its parts with every likely moment in the history, takes the closest, and treats the file as work done from there. An exact old copy is recognised, and changes nothing.

The folder of a project knows every version of each file it has shown, because a program may have opened the file at any of those times. What is saved from it counts as work on that version, so an old window never takes newer lines away.

That leaves one hard question. A line is missing from what was saved: did the kid delete it, or was it never in that window? Three things answer it.

- **Scratch files carry a mark** saying which moment they show, put there when git4kids writes the file. Scratch keeps it when it saves.
- **For other files, the disk tells when each was last read.** If nobody has read the newest version, the window must have an older one. If it was read some time after it was put there, somebody has opened it, and the line was deleted. Being read within the first three seconds proves nothing, since backup and virus programs do that too.
- **Otherwise the contents decide**: does the file still have something that only the older version had, or a part of what was new? When it is a toss-up, nothing goes without a word: the screen says that something new is gone and offers it back.

Not every disk keeps the time of last reading, and Windows does it only now and then. git4kids tries it out in each folder, and goes by the contents where it cannot be trusted.

When a project gets a new name, the folder follows once nobody has used it for twelve hours. The old places are remembered as well, together with what they had shown.

Scratch in the browser saves to Downloads. Two games that grew from the same beginning look alike, so a file is only taken in by itself when it holds something that was made in that project. If it merely looks like it, there is a question on the shelf that can wait.

## On the disk

One line per change, each with a check sum, always written at the end and flushed before anybody is told "Saved". On opening, a torn last line is set aside and the rest is read. Pictures and sounds are kept once each, by their contents. With a second place set, each copy can mend the other. The second place may come and go. It is looked for every few seconds, is not held open in between, and is given all that was made while it was away. If it holds something the computer does not have, that is taken in, and so are the "conflict copies" that cloud folders make.

## In step

Each side says which changes it has, by short fingerprints, and gets the ones it lacks. It can stop halfway, happen twice or happen in any order; the result is the same. The same exchange runs with a hub, and with a file on a USB stick.

A hub that cannot be reached stops nothing: the work waits on the computer and goes there later. If the teacher has made a new secret word, writing it once is enough to go on.
