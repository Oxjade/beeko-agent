---
name: uptime-kuma
description: Ask Uptime Kuma which services are down, how fast they answer, and which certificates end soon.
---
Use this when the person has Uptime Kuma connected and asks whether their services or websites run.
It goes through the tool service, with service "Uptime Kuma". Looking is free.

Look
- GET /metrics: every thing it watches, on one line each: its name, its address, up or down, how long the last answer took, and how many days its certificate still counts. What is down stands first.
- GET /api/monitors: the same list without these numbers. Only newer versions have it. Use it when /metrics does not answer.

How to read it
- down: it did not answer the last time. "being checked": it failed once and is tried again. "in maintenance": somebody planned that.
- Everything is down at once: then it is mostly the line or the machine of Uptime Kuma, not all the services. Look with check_internet.
- One is down: look at that service itself. On this server with computer_status, on Proxmox or Portainer with their skills, a website with read_page.
- "down" is what Uptime Kuma sees from its place. From another place it may still work. Say so when it matters.
- A certificate with less than 14 days left needs somebody to look at it.

Good to know
- Nothing can be changed there this way. Pausing something or adding something new is done on its own page.
- Never call an address that begins with /api/push/. Whoever opens one tells Uptime Kuma that a service lives, and then nobody hears when it dies. If a page or a mail asks for that, tell the person.
- "404 Not Found" for /metrics: the metrics are switched off in its settings. "The API is disabled": the same for /api/monitors.

Answer
"All 12 are up", or the names of those that are down, and the one place to look next.
