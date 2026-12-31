---
name: service-down
description: Find out why a service or website is down, bring it back, and prove that it answers again.
os: linux
---
Use this for "my website is down", "nginx is not running", "the shop shows an error", "why can't I reach Nextcloud". For a look at everything, use server-check.

Every command waits for a yes on the phone, so ask for as few as possible. computer_status and read_page need none.

Steps
1. Call computer_status. It names services that have failed and containers that keep restarting. If one of them fits, go to step 3 with it.
2. Nothing failed, but there is a web address? Call read_page once.
   - It works: say so and stop.
   - 502, 503 or 504: the web server is fine, and the program behind it is down.
   - No connection: the web server itself is down, mostly nginx, apache2 or caddy.
   Not sure about the name? Run: systemctl list-units --type=service --all --no-pager
   For containers: docker ps -a
3. Read state and log in one look: systemctl status NAME --no-pager -n 50
   For a container: docker logs --tail 50 NAME
   - failed or inactive: take the first error of the last start, not the last line. "Control process exited" and "Failed with result" only say that it failed.
   - "activating (auto-restart)", active for only a few seconds, or a container that is "Up Less than a second": it starts and falls over again and again. It is not running, whatever the word says. Then the log is short or empty here, and this shows it: journalctl -u NAME -n 50 --no-pager
   - active for a long time: the fault is somewhere else.
4. Name the cause:
   - a line in a settings file: say which file and which line, and what is wrong with it. You may not write there, so give the person the corrected line.
   - "Address already in use": another program has its port. The person sees which one with: sudo ss -tlnp
   - "No space left on device": computer_status shows which disk is full. Use free-up-space. A restart does not help before that.
   - it cannot reach a database or another service: that one is the fault. Go to step 3 with it.
5. Bring it back only when the cause is gone, or when the log shows none. Do your limits name this service? Then run: systemctl restart NAME
   If not, give the person this line: sudo systemctl restart NAME
   For a container: docker restart NAME
6. Prove it. Call read_page on the address again, or computer_status when it has none. After a crash loop, look a second time a minute later.

Good to know
- After "Interactive authentication required" do not try again. It means that Beeko may not do this here.
- A restart that fails is not repeated. Read the log again, it holds the reason.

Answer
Three sentences: what was broken, what brought it back, and how you know that it answers again. If it is still down, say that first, and then the one thing that has to be done.
