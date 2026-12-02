# Track 04 status

`/r/{id}` plays the recording video and lists Console, Network, Actions, Info, and Comments. A click on a row seeks the video. Network detail can copy cURL. `/library` lists recordings after the team passphrase.

Checked against recording `HYbXgHdlq0Fxp7CBcWpNn0-2`: title Clock check, status ready, one video element, network rows `GET 200 /` and `GET 200 /favicon.ico`, and the cURL control.

`npm test -w @pangash/web` passed, including clock, step, and cURL tests. `npx tsc -p apps/web --noEmit` passed.

Stage 2 polish is thin: no virtualized 20k list, no resource chart, no comment replies, no light/dark screenshots in `docs/screenshots/`.
