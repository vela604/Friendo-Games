# GameHub: Multiplayer Game Platform (Master Plan)

## Instructions for the AI (any new chat)
Read this file, then build ONLY the step I name. Give complete files (no "rest is same"),
keep the names and data shapes below, and keep each file small (split if over ~250 lines).
At the end, list changed files, how to test, and tick the step. Explain to me in Hinglish.

## Product
- Plain HTML, CSS, JavaScript (ES modules), no build step
- Firebase: Anonymous Auth + Realtime Database (modular SDK from CDN), free Spark plan
- UI language: English. Style: premium dark glassmorphism, mobile first, smooth animations
- First game: Number Guess. More games can be added later

## Game rules
1. Host creates a room and gets a 6-character code. Friends join with code + name (2-8 players).
2. Host picks: game, digit length (3-12, e.g. 4, 8, 10), mode, difficulty, repeated digits on/off.
3. Modes (confirmed)
   - Common: everyone sees all guesses live (other guesses help you)
   - Private: you see only your own guesses. Others see your attempt count and, per guess, how many digits are
     correct and misplaced (never the digits), plus "Guessed"
4. Start: a random secret is generated (leading zero allowed) and saved in Firebase.
5. Difficulty
   - Easy: each box is green (right place), yellow (wrong place) or grey (absent)
   - Medium: green boxes are shown; yellow is only a count
   - Hard: only two counts, e.g. "4 correct place, 4 wrong place"
6. Repeated digits: mark greens first; each secret digit can be matched only once.
7. A solver shows as "Guessed". When all finish (or the host ends the round), show results:
   rank by solved, then fewest guesses, then least time.
8. Host controls: start, kick, end round, play again, change settings.

## Security design (no paid Cloud Functions)
- The host's browser creates the secret, checks every guess and writes the feedback.
- Database rules: only the host can read `secrets/{code}` during a round.
- The secret is copied to the room only after the round ends.
- Limits: the host must stay online, and a technical host could peek using dev tools.

## Data shape
rooms/{code}
  meta: {hostId, gameId, status: lobby|playing|finished, createdAt}
  settings: {digits, mode, difficulty, repeats}
  players/{uid}: {name, joinedAt, online, attempts, solved, solvedAt}
  guesses/{uid}/{pushId}: {value, at, result: {marks?, green, yellow}}
  progress/{uid}/{pushId}: {green, yellow}   (host writes; all players read; used by Private mode)
  reveal: secret (after finish)
  kicked/{uid}: true
secrets/{code}: "4821"

## Folder structure
index.html (home)   lobby.html   game.html   results.html   how-to-play.html
css/  theme.css, components.css, pages.css
js/core/  firebase-config.js, firebase.js, room.js, player.js, ui.js
js/games/registry.js
js/games/number-guess/  logic.js, host.js, view.js
database.rules.json   README.md

Adding a game later: new folder in js/games/ plus one entry in registry.js.

## Steps (one per chat)
- [x] 1. Design system (theme.css, components.css) + home page
- [x] 2. Firebase setup guide, config, anonymous login, database rules
- [x] 3. Create room, join by code, player name, online status
- [x] 4. Lobby: live player list, kick, share code
- [x] 5. Host settings + game registry
- [x] 6. Number Guess logic (secret, feedback for all difficulties) + tests
- [x] 7. Game board: digit boxes, keypad, submit, host checking
- [x] 8. Common/Private views, live progress, "Guessed"
- [x] 9. Results, scoreboard, play again
- [x] 10. How-to-play page, animations, sounds, mobile polish
- [x] 11. Bug testing with 2+ devices, rules check
- [ ] 12. Acode: README, GitHub push, hosting (GitHub Pages or Firebase Hosting)

## Progress notes
Step 1 done: index.html, css/theme.css, components.css, pages.css. Buttons are placeholders until Step 3.
Step 2 done: js/core/firebase-config.js, firebase.js (SDK 13.4.0; exports auth, db, signIn, watchConnection), database.rules.json, FIREBASE_SETUP.md.
Notes for Step 3: write rooms/{code}/meta first (separate write), then settings and players.
Players may write only name, joinedAt, online (use update on those paths); host writes attempts/solved.
Max 8 players is checked in client code. Kick = set kicked/{uid} and remove the player.
Step 3 done: js/core/ui.js (toast), player.js (savedName, saveName, trackPresence), room.js (createRoom, joinRoom), js/pages/home.js and lobby.js, lobby.html (stub: code + own status).
Step 4: add live player list, kick, share link (index.html?code=XXXXXX#join) to lobby.
Step 4 done: lobby shows live players, host can remove (kicked/{uid}), copy code, share invite link.
Step 5: add host settings panel (#lobby) + js/games/registry.js; players see settings read-only. Confirm Common/Private meaning first.
Setup status: project runs in Acode terminal at /public/Friendo-games/gamehub.
Firebase project: friendo-games-ce053. Deploy rules with firebase CLI. Local server works.
Step 5 done: js/games/registry.js (GAMES, MODES, DIFFICULTIES, defaultSettings, cleanSettings, describeSettings, maxDigits), js/pages/lobby-settings.js (host panel, read-only for players), lobby.html, rules validate settings. room.js uses registry defaults.
Notes for Step 6: no repeats means max 10 digits (enforced in registry and rules). Private mode needs the progress/ path above (add its rules in Step 8). Read settings from rooms/{code}/settings, game from meta/gameId.
Step 6 done: js/games/number-guess/logic.js (generateSecret, validateGuess, score, feedback, checkGuess, isSolved, rankPlayers), tests/number-guess.test.js, package.json (type module, npm test).
Notes for Step 7: marks letters are g=green, y=yellow, x=grey, -=unknown (Medium). feedback() output is exactly what the host writes to guesses/{uid}/{pushId}/result. Use checkGuess(secret, guess, settings) in host.js; it also returns solved. Private mode: host also writes progress/{uid}/{pushId} = {green, yellow}.
Step 7 done: game.html, js/pages/game.js, lobby-start.js (host Start button, everyone follows to game.html), js/games/number-guess/host.js (startRound, runHost), referee.js (judgeGuess, isRoundOver, tested), view.js (createBoard: slots, keypad, history). Solo start is allowed for testing.
How it works: Start writes secrets/{code}, resets players attempts/solved, sets meta/status=playing and meta/startedAt. The host keeps game.html open; runHost checks each new guess, writes result, players/{uid}/attempts|solved|solvedAt and progress/{uid}/{pushId}. When all players solved, status=finished and reveal=secret.
Notes for Step 8: progress/ is written but has no read rule yet (add one for players). Show other players: Common reads guesses/{all} (rule allows), Private reads progress/ counts + attempts + solved. Host Start button works again after finished (play again is Step 9).
Step 8 done: js/games/number-guess/players-view.js (createPlayersView), game.js shows a Players section, rules: progress/ readable by room players. Common mode reads rooms/{code}/guesses (all digits and colours); Private mode reads progress/ (only counts per guess) plus attempts and "Guessed in N" from players/.
Notes for Step 9: on finished the host could also show everyone guesses (rules block Private reads of other guesses, so results should use the reveal plus counts, or the host copies guesses to results). Use rankPlayers() from logic.js with players/{uid}: solved, attempts, solvedAt. Add host buttons: End round (status=finished, reveal=secret), Play again (startRound). results.html is in the plan.
Step 9 done: js/games/number-guess/results.js (buildResults, formatTime, tested), results-view.js (createResults), host.js endRound(), game.html Results section (shown when status=finished, no separate results.html), game.js host buttons: End round (tap twice), Play again (startRound, all players reload on new startedAt), Change settings (status=lobby, clears reveal and secret). Solvers ranked with rankPlayers(); unsolved players listed last with no rank. Works in Private mode (uses only counts and times).
Notes for Step 10: how-to-play.html page, animations (tiles, podium), sounds, mobile polish. Results live inside game.html.
Step 10 done: how-to-play.html (full guide, linked from the home nav and the home How to play section), js/core/sound.js (play, isMuted, setMuted, bindMute; Web Audio beeps, no files, mute saved in localStorage as gh-muted; tested), sounds in view.js (tap, back, flip, win, error) and game.js (end), speaker button in game.html header, key pop, shake on a rejected guess, tile reveal flip for new results, results rows rise once (results-view.js), viewport-fit=cover and theme-color on all pages, bigger tap targets, safe-area spacing, small-screen spacing in pages.css (Step 10 block).
Notes for Step 11: test with 2+ phones. Check: Common vs Private views, all three difficulties, repeats on/off, kick during a round, host offline then back, End round, Play again, Change settings, a player joining mid-round (rules block name write when status is not lobby), sound on iPhone (needs a tap first), Medium/Hard mark strings, 12 digits layout on a 360px screen.
Step 11 done: tests/rules-sim.js (offline checker for database.rules.json) and tests/rules.test.js (16 scenarios: join, kick, guess, feedback, Common/Private reads, secret, host-only actions, cheating). Rules hardened: guess time must equal server time (max 8 players stays client-side; RTDB rules have no numChildren), no guesses after a player solved, repeats off needs digits up to 10. host.js: a failed check retries after 3 seconds, solvedAt is the time of the guess (not of the check). game.js: the page still opens if the host cannot load the secret. TESTING.md has the 2-device checklist. Deploy rules with: firebase deploy --only database. Two tabs of one browser share one login, so use two browsers or phones.
Notes for Step 12: README.md (what it is, setup, run, deploy), GitHub push, hosting. For GitHub Pages: Firebase Authentication > Settings > Authorized domains must include vela604.github.io. Check firebase-config.js has the real keys (the apiKey is public by design). Pages needs the repo public (or Pro).
Step 13 done (RL AI page): rl.html?game=number-guess (linked from the home nav and the Number Guess card). js/rl/number-guess.js (RL agent for Number Guess: candidate pool with clue-guided sampling + Q-learning over 3 actions deduce/refine/explore; state has green count, yellow count, remaining candidate bucket and turn, keyed per digit length; 5+ digits deduce with real candidate filtering; pure functions, tests/rl.test.js), js/rl/charts.js (canvas line and bar charts), js/rl/store.js (Firebase: shared model merged by transaction, combined totals, history points, session records, per-player leaderboard), js/pages/rl.js (page glue), css/pages.css (RL block), database.rules.json (rl/$gameId rules + tests in tests/rules.test.js). Page order: total AI analysis with charts, training (live, saves every 2.5s and on stop), test with host-like settings (AI plays and shows guesses), leaderboard + recent sessions. Training is chosen per difficulty and repeats; it has no digits slider and trains on every digit length (3 to 12, or 3 to 10 without repeats). Live training shows session time and speed (episodes/sec); each session record stores durationMs and speed and the recent sessions list shows them. Deploy rules with: firebase deploy --only database. To add RL for a new game: new module in js/rl/ and one line in RL_MODULES in js/pages/rl.js.
Game layout fix: game.html is now an app-style screen. The keypad and the guess boxes sit in a bottom dock that never scrolls away (6x2 compact keypad). Above it only the content scrolls, with two tabs: Your guesses and Players. The dock note shows the last result, so you see it even on the Players tab. After you solve, the keypad hides and the note stays. When the round is over the dock hides and Results show. On wide or landscape screens the dock sits on the right. Digit boxes are always one row.
