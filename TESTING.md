# Testing GameHub (Step 11)

## Automatic tests (no phone needed)
Run `npm test`. It checks the game rules, the referee, the results, the sound module and database.rules.json
(join limits, host-only writes, secret safety, Common and Private reads, cheating attempts).
After changing database.rules.json, run `firebase deploy --only database`.

## Before you start
- Use two different browsers or phones. Two tabs of the SAME browser share one anonymous login, so they act as ONE player.
- Phone A is the host. Phone B is a player. A third device is better.
- Keep the host on the game page during a round. It checks every guess.

## Checklist
Tick each line on the devices. Note the room code and settings when something fails.

Lobby
- [ ] Host creates a room, B joins with the code and with the invite link
- [ ] Player list updates live on both. Offline shows after closing a tab
- [ ] Kick: Remove, then Confirm. B is sent away and cannot rejoin with the same code
- [ ] 9th player is refused (room full)
- [ ] Host changes settings, B sees them change live

Round (try each: Easy, Medium, Hard, Common, Private, repeats on and off, 3 digits, 12 digits)
- [ ] Start: both phones open the game page
- [ ] Keypad and keyboard work. With repeats off, a used digit is greyed out
- [ ] Easy shows colours. Medium shows only greens plus a count. Hard shows only counts
- [ ] Common: B sees A's guesses live. Private: B sees only counts, never digits
- [ ] The player cards show "Guessed in N" after a solve
- [ ] 12 digits fit a 360px wide phone. No sideways scrolling

Edge cases
- [ ] Close the host tab, B guesses: it waits on "Checking". Reopen the host: it gets checked
- [ ] Airplane mode on B for 10 seconds, then back: the game continues
- [ ] B reloads the page mid round: guesses and state are still there
- [ ] A new person tries to join after the start: "This game has already started"
- [ ] Everyone solved: results show with the secret, ranks and times
- [ ] End round (tap twice) with one player unsolved: that player shows "Not solved"
- [ ] Play again: both phones restart with a new secret and zero attempts
- [ ] Change settings: both phones return to the lobby, and Start works again
- [ ] Sound button mutes and unmutes. On iPhone, sounds start after the first tap

If something breaks, write down: what you did, what you expected, what happened, device and browser.
