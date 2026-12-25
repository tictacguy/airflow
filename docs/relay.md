# Run your own relay

The relay orders encrypted events, stores them, and passes them on. It cannot read them. The app uses `wss://airflow-net.it` unless you enter another address when you create your identity ("I already have an account").

Everybody in a Space must use the same relay.

```sh
cd relay
RELAY_ORIGIN=wss://relay.example.com docker compose up -d --build
```

It listens on `127.0.0.1:47810`. Put a reverse proxy with TLS in front of it: [nginx.conf](../relay/nginx.conf) is the configuration used on airflow-net.it. `RELAY_ORIGIN` must match the public address, because clients sign it when they log in.

| Variable | Default | |
|---|---|---|
| `RELAY_ORIGIN` | | Public `wss://` address |
| `MAX_DISK_MB` | `20000` | Total space for attachments |
| `TRUST_PROXY` | off | Set to `1` behind a proxy, so that limits apply to the real client address |
| `DATA_DIR` | `data` | SQLite database and attachments |

`GET /health` answers `{"ok":true}`. To back up, stop the container and copy the volume.
