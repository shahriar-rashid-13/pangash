# Track 02 to Track 06

Input for `docs/ISOLATION.md`. Track 02 does not edit that file.

The sandbox Chromium process is started with `--no-sandbox` and `--disable-dev-shm-usage`.

`--no-sandbox` is acceptable because the container is the boundary:

- `cap_drop: [ALL]`
- `security_opt: ["no-new-privileges:true"]`
- `read_only: true`
- tmpfs only for `/tmp` (1024m) and `/home/node` (256m)
- `mem_limit` / `memswap_limit` 2g, `cpus: 2`, `pids_limit: 512`, `shm_size: 1g`
- no volumes, no host mounts, no Docker socket
- `user: "1000:1000"`
- egress proxy denies loopback, RFC1918, link-local, CGNAT, IPv6 ULA, and `*.internal`, except `SANDBOX_ALLOWLIST`

Do not add `privileged: true` or `SYS_ADMIN`. If Chromium fails to start, fix the container image or the tmpfs size. Do not widen capabilities to make the browser sandbox work.
