# How it works

## Why not Git

Git keeps snapshots and works out merges from them, at the moment of merging, with a person standing by. That gives three things kids cannot use: a merge that stops, files with `<<<<<<<` in them, and an order of steps that has to be right (save, add, commit, pull, push).

git4kids keeps *what people did*. A project is a set of changes, and what you see is worked out from the set. Putting two people's work together is putting two sets together, which always has an answer, and the same one on every computer.

## Things, changes, piles

- A file is taken apart into **things**: a line, a block, a sprite, a costume, a variable. Each keeps its identity when it is moved or changed.
- A **change** holds what one save did to them: add, set, move, take away. It also says what its maker had seen at the time, so that everybody can tell "changed after having seen yours" from "changed at the same time".
- A **pile** is all the changes of a project, with its logbook pages, stars and try-outs, in one file that is only added to.
- The project on the screen = the changes that are switched on, played in an agreed order.

Switching a step off is itself a change. So is going back, and so is choosing. That is why undo works on everything, for everybody, and why nothing has to be deleted.

## Try-outs

A try-out is a strand of changes on top of the project. The project's own changes flow into it as they come. Keeping it adds one change that says "this strand counts now". Putting it away adds none at all.

## When two people touch the same thing

Most of what stops Git is not a disagreement: two lines added at the same spot, a block moved while somebody else changed a number in it, a file renamed and edited. Here each of these is settled from the things themselves.

What is left is two people setting *the same thing* to *different values* without having seen each other's. Then the newest is used, so the project runs, and the other is kept as a **choice**. Numbers and small settings are only mentioned.

After things are put together, the result is tidied so that it always opens and runs. Two copies of a script that both came from the same place become one, a variable two people both made becomes one, a loop never ends up inside itself.

## Files from anywhere

`Game (3) FINAL.sb3` arrives from a USB stick. Which version did it grow out of? git4kids compares its parts with every likely moment in the history, takes the closest, and treats the file as work done from there. An exact old copy is recognised, and changes nothing.

## On the disk

One line per change, each with a check sum, always written at the end and flushed before anybody is told "Saved". On opening, a torn last line is set aside and the rest is read. Pictures and sounds are kept once each, by their contents. With a second place set, each copy can mend the other.

## In step

Each side says which changes it has, by short fingerprints, and gets the ones it lacks. It can stop halfway, happen twice or happen in any order; the result is the same. The same exchange runs with a hub, and with a file on a USB stick.
