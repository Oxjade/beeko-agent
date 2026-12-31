---
name: adguard
description: Ask AdGuard Home what it blocks and for whom, and switch the blocking off for a few minutes.
---
Use this when the person has AdGuard Home connected and asks about blocked ads, or when a page or an app at home does not work and AdGuard Home may be the reason.
All of it goes through the tool service, with service "AdGuard Home". Paths begin after /control. The sign-in happens by itself. Looking is free, everything else asks the person.

Look
- GET /status: whether it blocks right now, its version, and for how long it is switched off (protection_disabled_duration, in milliseconds).
- GET /stats: how many questions there were, how many were blocked, what is blocked most, and who asks most.
- GET /querylog?limit=20: the last questions. With &search=DOMAIN: only those about this name.
- GET /filtering/check_host?name=DOMAIN: whether this name is blocked, and by which rule.
- GET /filtering/status: the lists, how many rules each has and when they were brought up to date. GET /clients: the devices it knows by name.

"This page does not work"
1. GET /querylog?limit=20 right after the person tried it again. A blocked name of that page or of its app among them is a hint, not a proof.
2. Offer to switch the blocking off for five minutes: POST /protection with {"enabled": false, "duration": 300000}. Always with a duration, so that nobody has to think of switching it on again. It counts for everybody at home, so say that in why.
3. If the page works then, AdGuard Home was the reason. The person can allow that one name in AdGuard Home under Filters, Custom filtering rules. If it does not work, it was something else.

Good to know
- duration is in milliseconds. Without it the blocking stays off.
- Devices remember names for a few minutes. Close the page and open it again before you judge.
- The names that devices ask for are private. Give the numbers, and names only when the person asks for them. Never guess what somebody at home does from them.
- If names are not found on any device at home, AdGuard Home may be down. Then its page does not open either.

Answer
One sentence with the number that was asked for. After a change: that it is off, and until when.
