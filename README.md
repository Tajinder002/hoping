# hoping

Standalone Linux VPS monitoring and optional LXD container creation for [ALPM](https://github.com/atyrolabs/alpm). This repository contains the add-on, agent and tests. Install ALPM separately.

Designed for atyrolabs/alpm commit cf088f1. Requires a running panel with HTTPS and Python 3.8+ on both machines. No Proxmox node is needed for these reports.

1. Extract this ZIP into a separate folder outside the panel. In the ALPM directory containing app.js run python3 /path/to/extracted/install.py with the actual path. Run node --check app.js and restart the panel using your normal service manager (for example pm2 restart alpm).
2. Sign in as admin and visit /admin/standalone directly. Bookmark it. Add a unique name and copy the key privately. Disconnect and add again if lost.
3. Copy only agent.py to the Linux VPS. As a regular user run python3 agent.py in a persistent terminal such as tmux. Enter the panel origin (https://panel.example.com) and paste the key at the hidden prompt. Keep the process running. Restart it manually after reboot.
4. Look for Report accepted and refresh the admin page. The agent sends aggregate utilization and uptime every 31 seconds. No inbound VPS port is needed. IPv6-only guests need an IPv6-reachable panel or working translation. Use a trusted HTTPS certificate and forward Authorization through any reverse proxy. Keep keys out of logs.
5. Disconnect revokes the key and deletes the record. This does not affect the VPS. Disconnect does not cancel launches already sent or remove containers.

Rollback before further ALPM edits by restoring app.js.pre-standalone over app.js, removing standalone.cjs and restarting ALPM. Disconnect hosts first to erase stored records. The separate standalone_hosts SQLite table remains. Upstream upgrades may replace the integration line.

## Enable LXD container creation on a KVM VPS

Use a trusted host with initialized LXD, a working local remote, an Ubuntu image remote, a default profile with a root device named root, a network and storage supporting quotas. Check with `lxc list local:`, `lxc profile show local:default` and `lxc remote list`. The host needs access to the image server too. LXD access is highly privileged. Use a trusted operator account and a trusted panel. Never expose the LXD socket to the internet.

Instead of the monitoring command in step 3, run one agent per host with:

```sh
python3 agent.py --lxd-max 2
```

This example allows launches while fewer than two instances exist in the active local project, counting stopped instances too. Choose the cap based on available resources. This check does not reserve capacity against simultaneous local changes. Without this option the agent only monitors.

Refresh **/admin/standalone** as admin and click **Create LXD container**. Enter a unique lowercase alphanumeric suffix such as demo1. The agent requests an unprivileged Ubuntu 24.04 container called alpm-demo1 with 1 CPU, 512 MiB memory, 256 processes and a 5 GiB root disk. Check the actual quota on your storage backend. These are shared-kernel containers. No individual public IP, login credentials, customer assignment or power controls are provisioned.

The next report picks up the request. Refresh to see results. Reports pause during launch, so the host may temporarily appear offline. Created means launch succeeded, not a live guest health check. For a timeout, failed or unknown result check the agent terminal and `lxc list local:` before creating anything else. Requests already sent are never automatically retried. Each suffix can be used once per host registration. A queued request can run when LXD mode resumes. Disconnecting removes queued requests.

If upgrading from the monitoring ZIP, back up the old standalone.cjs, replace it with this version in the ALPM directory and restart ALPM. Replace agent.py on the host. Skip install.py on an already patched panel.

## Local checks
Run `node test.cjs` (Node 24) and `python3 test_agent.py` (Python 3.8+). These use in-memory SQLite and mocked LXD commands. A live LXD launch and ALPM deployment have not been tested.
