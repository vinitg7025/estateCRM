# Runbook: the live CRM server

How `https://crm.11estates.com` actually runs, as read from the server on 2026-12-25 (read-only). Items marked
**inferred** are not confirmed. [aws.md](aws.md) describes the ECS setup, which is switched off (CR-025).

## What runs where
| Thing | Value |
|---|---|
| Server | EC2 `estatecrm` (`i-0514d723ab3822df2`), t4g.small (ARM64), Amazon Linux 2023, Mumbai |
| Address | Elastic IP `65.0.213.31`; the `crm` A record is at name.com |
| Folder | `/home/ec2-user/estatecrm` |
| Started by | Docker Compose, project `estatecrm`, file `docker-compose.yml` |
| Database | Supabase `11e-crm-pilot` (`uflcrwgxiwqunhjsixdw`) |

| Container | Image | Settings file | Memory limit | Port (internal) |
|---|---|---|---|---|
| web | `estatecrm/web:pilot` | `env/web.env` | 512 MB | 3000 |
| intake | `estatecrm/intake:pilot` | `env/intake.env` | 256 MB | 3001 |
| records | `estatecrm/records:pilot` | `env/records.env` | 256 MB | 3002 |
| journeys | `estatecrm/journeys:pilot` | `env/journeys.env` | 384 MB | 3003 |
| crm-engine | `estatecrm/crm-engine:pilot` | `env/crm-engine.env` | 256 MB | 3004 |
| listings | `estatecrm/listings:pilot` | `env/listings.env` | 256 MB | 3005 |
| insight | `estatecrm/insight:pilot` | `env/insight.env` | 256 MB | 3006 |
| caddy | `caddy:2` | `Caddyfile` | none seen | 80 and 443 (public) |

All use `restart: unless-stopped`. The `env/*.env` files hold secrets and are readable only by `ec2-user` and root: never
copy them into chat or Git.

## Web addresses (Caddy)
Caddy handles HTTPS for `crm.11estates.com` and compresses responses.

| Path | Goes to |
|---|---|
| `/svc/<service>/*` | that service, path unchanged |
| `/public/v1/*` | listings |
| everything else | web |

## How it is updated
- The images have local names, not ECR names, the compose file has no `build` step, and the server has no IAM role. So the
  images are built elsewhere and copied in.
- Last update, 2026-12-18: images built 12:02 to 12:03 UTC, and the compose file, Caddyfile and all env files written at
  15:27 UTC. It includes the invitation fix (#134), checked in the running web container.
- **Inferred:** Sarang runs a script on their own computer that builds, copies and restarts. It isn't in this repository.
- `aws-deploy` only stores images in ECR. It doesn't update this server.

**Still needed from Sarang before anyone else updates the server:** the script, where the env values are kept, the order
of database migrations and restart, and how to go back to the previous version. Each update reuses the tag `pilot`, so no
older version of the app images is kept on the server. Take a manual snapshot before every update.

## Getting in
- SSH (port 22) is open to one address only. Session Manager doesn't work, because the server has no IAM role.
- AWS browser login: add a temporary inbound SSH rule for `13.233.177.0/29` (EC2 Instance Connect, Mumbai), connect with
  **EC2 Instance Connect** as `ec2-user`, then delete the rule.

## Health on 2026-12-25 (quiet period)
Memory 621 MB of 1.8 GB available, swap 14 MB of 2 GB used, load 0.1, disk 27% of 20 GB. Check again under real use with
`free -h`.
