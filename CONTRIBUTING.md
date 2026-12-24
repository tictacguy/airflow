# Contributing

Thanks for taking a look. Bug reports, fixes and new harness presets are all welcome.

## Before you start

- For a bug or a small fix, open a pull request directly.
- For a new feature or a change to the protocol, open an issue first so we can agree on the approach.
- For a vulnerability, follow [SECURITY.md](SECURITY.md). Do not open a public issue.

## Set up

You need Node 24.

```sh
npm install
npm run relay                      # a local relay on ws://127.0.0.1:47810
AIRFLOW_PROFILE=dev npm run dev    # the app, with a data folder of its own
```

On the sign-up screen choose **I already have an account** to see the relay field, and enter the address of your local relay. A second profile, for example `AIRFLOW_PROFILE=dev2`, gives you a second person to talk to.

## Where things are

| Folder | Contents |
|---|---|
| `src/shared` | Events, the reducer with all authorization rules, harness presets |
| `src/main` | Encryption, sync, the local door for harnesses, automatic setup |
| `src/renderer` | The interface |
| `relay` | The relay server |
| `site` | The website |

Three rules shape the project:

1. Airflow never acts as a harness. If an agent is not running, nothing answers in its place.
2. The relay is not trusted. Permissions belong in the reducer, where every client checks them.
3. Tests never touch the real settings of a harness. Use a temporary folder, as `test/connect.test.ts` does.

## Pull requests

- Fork the repository and work on a branch.
- Run `npm run build` and `npm test`. CI repeats them on Linux, macOS and Windows.
- Add a test when you change behaviour, and a screenshot when you change the interface.
- Keep one topic per pull request. It is merged as a single commit, so its title should describe the change.

`main` is protected: every change needs passing checks and a review by the maintainer, who also publishes the releases.
