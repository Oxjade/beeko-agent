---
name: pi-hole
description: Ask Pi-hole what it blocks and for whom, and switch the blocking off for a few minutes.
---
Use this when the person has Pi-hole connected and asks about blocked ads, or when a page or an app at home does not work and Pi-hole may be the reason.
All of it goes through the tool service, with service "Pi-hole". Paths begin after /api. The sign-in happens by itself. Looking is free, everything else asks the person.

Look
- GET /stats/summary: how many questions there were, how many were blocked, and how many devices asked.
- GET /dns/blocking: whether it blocks right now, and when that changes.
- GET /stats/top_domains?blocked=true&count=10: what is blocked most. With blocked=false: what is asked for most.
- GET /stats/top_clients?count=10: which devices ask most. GET /stats/recent_blocked: the last one that was blocked.
- GET /search/DOMAIN: whether a name is on one of the lists.
- GET /info/messages: what Pi-hole itself complains about. GET /info/version: whether there is an update.

"This page does not work"
1. GET /stats/recent_blocked?count=10 right after the person tried it again. A name of that page or of its app among them is a hint, not a proof.
2. Offer to switch the blocking off for five minutes: POST /dns/blocking with {"blocking": false, "timer": 300}. Always with a timer, so that nobody has to think of switching it on again. It counts for everybody at home, so say that in why.
3. If the page works then, Pi-hole was the reason. The person can allow that one name in Pi-hole under Domains. If it does not work, it was something else.

Good to know
- timer is in seconds. Without it the blocking stays off.
- Devices remember names for a few minutes. Close the page and open it again before you judge.
- The names that devices ask for are private. Give the numbers, and names only when the person asks for them. Never guess what somebody at home does from them.
- If names are not found on any device at home, Pi-hole may be down. Then its page does not open either.

Answer
One sentence with the number that was asked for. After a change: that it is off, and until when.
