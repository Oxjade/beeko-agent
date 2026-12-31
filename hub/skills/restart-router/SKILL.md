---
name: restart-router
description: Restart the router with a smart plug, without locking anybody out, and check that the line is back.
---
Use this when the person wants the router restarted, or agrees to it because the line is down or slow. It helps when the router hangs. It does not help when the provider has a fault.

First
1. Call check_internet with days 2, then once without days. If the provider does not answer but the router does, say that a restart rarely helps then, and ask whether to try anyway.
2. Find the plug: a service that the person connected, such as "Router plug".
   Or one in Home Assistant: look with home_list.
   If there is none, say so and give the way by hand: unplug the router for 30 seconds, plug it in again, wait 3 minutes.

The one danger
While the router is off, nothing comes through: not the person's phone at home, not the AI service, not you. So nobody could switch the plug on again. Off and on have to be one single order that the plug finishes alone.
- Never switch the plug off on its own, not with service and not in any other way.
- Home Assistant: a script that switches it off, waits and switches it on. Look for one with home_list, for example with the word router. If there is none, tell the person to make one: plug off, wait 10 seconds, plug on.
- A plug with Tasmota: one request does it all. GET /cm?cmnd=Backlog%20Power%20Off%3BDelay%20100%3BPower%20On switches off, waits 10 seconds and switches on. Delay counts in tenths of a second.
- This server does not stand at home, but a machine there has joined: send the same one request from there. run_command with that machine and curl -sS -m 10 "http://PLUG/cm?cmnd=...". Check the line with check_internet and that machine too.
- Any other plug: only when you know from its maker that it has a timer in the same order. If you do not know, do not try. Give the way by hand.

Then
3. Say in one message what will happen: the line is gone for about 3 minutes, calls and downloads end, and Beeko cannot answer in that time either. The card with the exact request comes by itself.
4. After the yes send it once. Never a second time, also when no answer came. The plug may already be at work, and a second order would cut the power again while the router starts.
5. Wait about 3 minutes, then call check_internet. If your line was gone and you only come back later, start with that.

Answer
Only what check_internet shows: "The line is back, 88 Mbit/s", with what it was before. If it is still down after 5 minutes: check that the plug is on, then it is the provider. Never say it is fixed because the plug answered.
